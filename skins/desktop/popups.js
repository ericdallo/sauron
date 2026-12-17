// The desktop's windows under sauron's eye: its bubble (talking to it) and
// its panel (the conversation, and asking it), each a layer-shell surface
// (gtk4-layer-shell, which needs loading before libwayland: LD_PRELOAD)
// showing the desktop's page as sauron serves it (index.html), through
// WebKit (one web process for both), transparent around it, on the screen
// of the bar clicked. Links open in the user's browser, out of this
// service. The page tells the app what it wants
// (window.webkit.messageHandlers.sauron.postMessage); the app calls it back
// (window.desktop, desktop.js), and takes Esc before the page. While sauron
// can't serve it (not up yet, restarting), they try again every few
// seconds, showing nothing meanwhile.

import Gdk from "gi://Gdk?version=4.0";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import LayerShell from "gi://Gtk4LayerShell";
import WebKit from "gi://WebKit?version=6.0";

// Between the bar and a popup, and between a popup and the screen's edges (px).
const GAP = 6;
// How long until a popup asks sauron for its page again, once it couldn't
// have it (s); longer when sauron answered, but not with the page.
const RETRY_S = 2;
const RETRY_ANSWERED_S = 6;

let styled = false;

/** Windows of the desktop's own: transparent, but for what the page draws. */
function style() {
  if (styled) return;
  styled = true;
  const css = new Gtk.CssProvider();
  css.load_from_string("window.sauron-popup { background: transparent; }");
  Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
}

/** The monitor whose logical geometry is `g` ({x, y, width, height}), or null. */
function monitorAt(g) {
  const monitors = Gdk.Display.get_default().get_monitors();
  for (let i = 0; i < monitors.get_n_items(); i++) {
    const m = monitors.get_item(i);
    const r = m.get_geometry();
    if (r.x === g.x && r.y === g.y && r.width === g.width && r.height === g.height) return m;
  }
  return null;
}

/**
 * Moves `pid`, a program just started for a link, into a systemd scope of
 * its own: out of this service's, whose restart (any system switch) would
 * take the browser along.
 */
function scope(pid) {
  const props = [["PIDs", new GLib.Variant("au", [pid])]];
  Gio.DBus.session.call(
    "org.freedesktop.systemd1",
    "/org/freedesktop/systemd1",
    "org.freedesktop.systemd1.Manager",
    "StartTransientUnit",
    new GLib.Variant("(ssa(sv)a(sa(sv)))", [`app-sauron-link-${pid}.scope`, "fail", props, []]),
    null,
    Gio.DBusCallFlags.NONE,
    -1,
    null,
    (bus, result) => {
      try {
        bus.call_finish(result);
      } catch (e) {
        logError(e, "Moving a link's browser out of sauron-desktop");
      }
    },
  );
}

/** Opens `uri` with what the user opens such links with, in a scope of its own (see scope()). */
function openLink(uri) {
  const app = Gio.AppInfo.get_default_for_uri_scheme(GLib.Uri.peek_scheme(uri) ?? "https");
  if (typeof app?.launch_uris_as_manager === "function") {
    try {
      app.launch_uris_as_manager([uri], null, GLib.SpawnFlags.SEARCH_PATH, null, (_app, pid) => scope(pid));
      return;
    } catch (e) {
      logError(e, "Opening a link");
    }
  }
  new Gtk.UriLauncher({ uri }).launch(null, null, null);
}

/**
 * A popup of `app` named `name` (its layer's namespace is sauron-<name>),
 * showing `url`, `width` wide and `height` high to start with; `keyboard`:
 * whether it takes keys once clicked (or shown); `on(message)` for what its
 * page says; `escape()` for Esc pressed in it, before its page sees it,
 * returning whether it did something; `related`: a popup whose web process
 * (WebKit's) it shares, rather than one of its own.
 */
export class Popup {
  constructor(app, { name, url, width, height, keyboard = false, on, escape, related = null }) {
    style();
    this.width = width;
    this.height = height;
    this.window = new Gtk.Window({ application: app, default_width: width, default_height: height });
    this.window.add_css_class("sauron-popup");
    LayerShell.init_for_window(this.window);
    LayerShell.set_namespace(this.window, `sauron-${name}`);
    LayerShell.set_layer(this.window, LayerShell.Layer.TOP);
    LayerShell.set_anchor(this.window, LayerShell.Edge.TOP, true);
    LayerShell.set_anchor(this.window, LayerShell.Edge.LEFT, true);
    LayerShell.set_margin(this.window, LayerShell.Edge.TOP, GAP);
    LayerShell.set_exclusive_zone(this.window, 0);
    this.keyboard = keyboard ? LayerShell.KeyboardMode.ON_DEMAND : LayerShell.KeyboardMode.NONE;
    this.grabbing = false;
    // The monitor it's put on: null, the compositor's pick.
    this.output = null;
    LayerShell.set_keyboard_mode(this.window, this.keyboard);
    if (escape) {
      const keys = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
      keys.connect("key-pressed", (_keys, keyval) => keyval === Gdk.KEY_Escape && Boolean(escape()));
      this.window.add_controller(keys);
    }
    const content = new WebKit.UserContentManager();
    content.register_script_message_handler("sauron", null);
    content.connect("script-message-received::sauron", (_content, value) => {
      try {
        on(JSON.parse(value.to_json(0)));
      } catch (e) {
        logError(e, `sauron-${name}'s page`);
      }
    });
    this.view = new WebKit.WebView(related ? { user_content_manager: content, related_view: related.view } : { user_content_manager: content });
    this.view.set_background_color(new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 0 }));
    // Its page only, nothing else: links open in the browser.
    this.view.connect("decide-policy", (_view, decision, type) => {
      if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION) return false;
      const uri = decision.get_navigation_action().get_request().get_uri();
      if (uri.startsWith(url.split("?")[0])) return false;
      decision.ignore();
      openLink(uri);
      return true;
    });
    // sauron isn't up, or restarts (a system switch restarts this app first):
    // its page again in a moment, rather than WebKit's error page, which
    // would stay. Not when a load was only cut short by another, or by its
    // policy (a link opened in the browser).
    this.view.connect("load-failed", (_view, _event, _uri, error) => {
      const interrupted =
        error.matches(WebKit.NetworkError, WebKit.NetworkError.CANCELLED) ||
        GLib.quark_to_string(error.domain) === "WebKitPolicyError";
      if (interrupted) return false;
      this.retry(RETRY_S);
      return true;
    });
    this.view.connect("load-changed", (_view, event) => {
      if (event !== WebKit.LoadEvent.FINISHED) return;
      const status = this.view.get_main_resource()?.get_response()?.get_status_code();
      if (status && status !== 200) this.retry(RETRY_ANSWERED_S);
    });
    this.view.connect("web-process-terminated", () => this.retry(RETRY_S));
    this.window.set_child(this.view);
    this.url = url;
    this.retrying = 0;
    this.view.load_uri(url);
  }

  /** Its page again in `seconds`, once (the last call wins). */
  retry(seconds) {
    if (this.retrying) GLib.source_remove(this.retrying);
    this.retrying = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
      this.retrying = 0;
      this.view.load_uri(this.url);
      return GLib.SOURCE_REMOVE;
    });
  }

  get shown() {
    return this.window.get_visible();
  }

  /**
   * Under sauron's eye, at `x` on its bar and `width` wide (null: the
   * middle), on the screen of `monitor` (its logical geometry, as the bar
   * says it; null: the compositor's pick).
   */
  place(x, width, monitor) {
    const output = monitor ? monitorAt(monitor) : null;
    if (output !== this.output) {
      this.output = output;
      LayerShell.set_monitor(this.window, output);
    }
    const screen = monitor?.width ?? screenWidth(this.window);
    const left = Math.round((x ?? screen / 2) + width / 2 - this.width / 2);
    const most = Math.max(GAP, screen - this.width - GAP);
    LayerShell.set_margin(this.window, LayerShell.Edge.LEFT, Math.min(most, Math.max(GAP, left)));
  }

  /** `height` high now. */
  resize(height) {
    this.height = height;
    this.window.set_default_size(this.width, height);
  }

  /**
   * Takes the keyboard from whatever has it, while it shows (`on`), or gives
   * it back. Asked for on demand, a layer already shown doesn't get it.
   */
  grab(on) {
    if (this.grabbing === on) return;
    this.grabbing = on;
    LayerShell.set_keyboard_mode(this.window, on ? LayerShell.KeyboardMode.EXCLUSIVE : this.keyboard);
  }

  show() {
    this.window.present();
  }

  hide() {
    this.window.set_visible(false);
  }

  /** Calls the page: `js`, run in it. */
  run(js) {
    this.view.evaluate_javascript(js, -1, null, null, null, null);
  }
}

/** How wide the screen popups show on is (logical px), its first one's if it can't tell. */
export function screenWidth(window) {
  const display = Gdk.Display.get_default();
  const surface = window?.get_surface();
  const monitor = (surface && display.get_monitor_at_surface(surface)) ?? display.get_monitors().get_item(0);
  return monitor?.get_geometry().width ?? 1920;
}
