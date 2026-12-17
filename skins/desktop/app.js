// sauron-desktop: sauron on a desktop, in the user's session (GJS): its eye on
// the bar (the waybar plugin, waybar/sauron.c, drawing eye.js's frames, with
// tooltip.js's tooltip), a bubble under it while sauron is talked to, a panel
// to read the conversation and ask it something (index.html, which sauron
// serves), notifications, and what its keys ask (act.js). It follows sauron
// through GET /v1/events like any skin, and asks through its HTTP API.
//
//   sauron-desktop [--url URL] [--keys TEXT]  runs it (its user service does)
//   sauron-desktop talk|panel|mic|stop        what clicking it, or a key, asks
//   sauron-desktop ask TEXT...                asks sauron: the answer comes as a notification
//   sauron-desktop recent                     the last questions, a line each (for rofi)
//   sauron-desktop quit
//
// URL is sauron's (http://127.0.0.1:8484/, or SAURON_URL); TEXT, what the
// desktop's keys do, for the eye's tooltip. Run with `gjs -m app.js`; once
// it runs, the commands go to it (GApplication).

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import System from "system";

import { activeTurn, face, isNight, mode, timeFormats } from "../shared/view.js";
import { bubble, click, esc, notice } from "./act.js";
import { Bar } from "./bar.js";
import { Eye } from "./eye.js";
import { Sauron } from "./sauron.js";
import { classes, tooltip } from "./tooltip.js";

const ID = "io.github.ericdallo.sauron.Desktop";
// The conversation what's asked from the desktop goes to.
const CONVERSATION = "desktop";
// A frame every so often, while the eye moves.
const FRAME_MS = 33;
// After a click asking sauron to listen, the bubble shows this long before
// sauron-voice says it does.
const EAGER_MS = 4_000;
const BUBBLE = { width: 380, height: 140 };
const PANEL = { width: 520, height: 680 };
// How many questions `recent` says.
const RECENT = 10;

/** The value after `flag` in `args`, or null. */
function option(args, flag) {
  const at = args.indexOf(flag);
  return at >= 0 && at + 1 < args.length ? args[at + 1] : null;
}

/** `args` without the options (and their values). */
function words(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url" || args[i] === "--keys") i++;
    else out.push(args[i]);
  }
  return out;
}

const monotonic = () => GLib.get_monotonic_time() / 1000;

/** GLib's timers, as eye.js takes them: cancelling one that went off does nothing. */
function timers() {
  const pending = new Set();
  return {
    after(ms, f) {
      const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(0, Math.round(ms)), () => {
        pending.delete(id);
        f();
        return GLib.SOURCE_REMOVE;
      });
      pending.add(id);
      return id;
    },
    cancel(id) {
      if (pending.delete(id)) GLib.source_remove(id);
    },
  };
}

class Desktop {
  constructor(app, url, keys) {
    this.app = app;
    this.keys = keys;
    this.sauron = new Sauron(url);
    this.state = null;
    this.history = [];
    this.offline = true;
    this.skew = 0;
    this.talkingUntil = 0;
    // Questions asked from here whose turns haven't started, and turns of theirs.
    this.pending = 0;
    this.mine = new Set();
    this.formats = new Map();
    this.hour = null;
    this.frames = 0;
    this.at = null;

    this.bar = new Bar(GLib.build_filenamev([GLib.get_user_runtime_dir(), "sauron", "desktop.sock"]), (w) => this.heard(w));
    this.eye = new Eye({ now: monotonic, ...timers(), onchange: () => this.animate() });
    this.update();
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
      this.update();
      return GLib.SOURCE_CONTINUE;
    });
    this.windows(url).catch((e) => logError(e, "Opening sauron's windows"));
    this.sauron.watch(
      (type, data) => this.received(type, data),
      () => {
        this.offline = true;
        this.update();
      },
    );
  }

  /** The bubble, the panel and notifications: WebKit and layer-shell load only here. */
  async windows(url) {
    const { Popup, screenWidth } = await import("./popups.js");
    const { Notifier } = await import("./notify.js");
    this.screenWidth = screenWidth;
    const page = `${url.replace(/\/?$/, "/")}desktop/`;
    const escape = () => this.escaped();
    this.panel = new Popup(this.app, { name: "panel", url: `${page}?view=panel`, ...PANEL, keyboard: true, escape, on: (m) => this.said(m) });
    this.bubbleWindow = new Popup(this.app, { name: "bubble", url: `${page}?view=bubble`, ...BUBBLE, escape, on: (m) => this.said(m) });
    const icon = GLib.build_filenamev([GLib.get_user_runtime_dir(), "sauron", "eye.svg"]);
    const still = new Eye({ now: () => 0, after: () => 0, cancel: () => {}, quiet: true });
    still.set("idle");
    GLib.file_set_contents(icon, still.svg(0, { color: "#ff6b1a" }));
    this.notifier = new Notifier("sauron", icon, () => this.openPanel());
    this.update();
  }

  now() {
    return Date.now() + this.skew;
  }

  /** sauron's state with its history, as the skins take it; null before it said anything. */
  view() {
    return this.state ? { ...this.state, history: this.history } : null;
  }

  received(type, { event, state }) {
    this.state = state;
    if (state.history) this.history = state.history;
    this.skew = state.now - Date.now();
    this.offline = false;
    if (type === "turn" && event?.conversation === CONVERSATION && this.pending > 0) {
      this.pending--;
      this.mine.add(`${event.conversation}:${event.n}`);
    }
    if ((type === "done" || type === "failed") && this.mine.delete(`${event?.conversation}:${event?.n}`)) {
      this.answered(state.turn);
    }
    this.update();
  }

  /** A turn asked from here is over: said in a notification, unless the panel shows it. */
  answered(turn) {
    if (this.panel?.shown) return;
    const n = notice(turn, this.state?.name || "sauron", Boolean(this.state?.captions));
    if (n) this.notifier?.show(n);
  }

  update() {
    const t = this.now();
    const s = this.view();
    const m = mode(s, t, this.offline);
    const f = face(m, s, t, s ? isNight(this.hourAt(s.timezone, t)) : false);
    this.eye.set(f.state, f.icon, f.look);
    const hour = s ? this.hourAt(s.timezone, t) : null;
    if (this.hour !== null && hour !== this.hour) this.eye.lookAtClock();
    this.hour = hour;
    this.bar.tell("class", classes(m, f));
    this.bar.tell("tooltip", tooltip(s, t, { offline: this.offline, keys: this.keys }));
    const asking = this.asking(s);
    this.showBubble(bubble(s, t, this.offline) || asking, Boolean(esc(s, t, { offline: this.offline, asking })));
  }

  /** Whether sauron was just asked to listen from here, and its voice may not have said it does. */
  asking(state) {
    return monotonic() < this.talkingUntil && !activeTurn(state);
  }

  /** The hour at `t` (0 to 23) in sauron's time zone. */
  hourAt(timezone, t) {
    if (!this.formats.has(timezone)) this.formats.set(timezone, timeFormats(timezone));
    return Number(this.formats.get(timezone).hour.format(t));
  }

  /** Frames for the bar while the eye moves. */
  animate() {
    if (this.frames) return;
    this.frames = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FRAME_MS, () => {
      const t = monotonic();
      this.bar.tell("frame", this.eye.svg(t));
      if (this.eye.moving(t)) return GLib.SOURCE_CONTINUE;
      this.frames = 0;
      return GLib.SOURCE_REMOVE;
    });
  }

  /** What a plugin said: where the eye is, or what was clicked. */
  heard([what, ...rest]) {
    const [a, b, c] = rest;
    if (what === "at") this.at = { x: Number(a), width: Number(b) };
    if (what === "click") {
      this.at = { x: Number(b), width: Number(c) };
      this.clicked(a);
    }
  }

  /** Clicked with `button` (left, middle, right), or its key. */
  clicked(button) {
    const what = click(button, this.view(), this.now(), this.offline);
    if (!what) return;
    if (what.panel) {
      this.togglePanel();
      return;
    }
    if (what.action === "listen") {
      this.eye.poke();
      this.talkingUntil = monotonic() + EAGER_MS;
      this.update();
    }
    this.act(what.action, what.body);
  }

  act(name, body) {
    this.sauron.act(name, body).catch((e) => this.notifier?.show({ summary: "sauron couldn't do it", body: e.message, urgency: "critical" }));
  }

  /** Esc, in the bubble or the panel: sauron stops listening, when it does, dropping what was said; else the panel closes. */
  escaped() {
    const s = this.view();
    const what = esc(s, this.now(), { offline: this.offline, asking: this.asking(s) });
    if (what) {
      this.talkingUntil = 0;
      this.act(what.action, {});
    } else this.panel?.hide();
    this.update();
    return true;
  }

  /** Asks sauron `text`: the panel shows it, or a notification its answer. */
  ask(text) {
    const question = String(text ?? "").trim();
    if (!question) return;
    this.pending++;
    this.sauron.ask(question, CONVERSATION).catch((e) => {
      // Failed before its turn started: no event will say so.
      if (this.pending > 0) {
        this.pending--;
        if (!this.panel?.shown) this.notifier?.show({ summary: `${this.state?.name || "sauron"} couldn't answer`, body: e.message, urgency: "critical" });
      }
    });
  }

  /** What a popup's page said. */
  said(message) {
    switch (message?.type) {
      case "close":
        this.panel?.hide();
        break;
      case "open":
        this.openPanel();
        break;
      case "talk":
        this.clicked("left");
        break;
      case "ask":
        this.ask(message.text);
        break;
      case "act":
        this.act(message.name, message.body ?? {});
        break;
      case "height":
        this.bubbleWindow?.resize(Math.max(40, Math.min(480, Math.round(message.height))));
        break;
    }
  }

  place(popup) {
    const screen = this.screenWidth(popup.window);
    popup.place(this.at?.x ?? screen / 2, this.at?.width ?? 0, screen);
  }

  openPanel() {
    if (!this.panel) return;
    // Gone first, with the keyboard it may have.
    this.showBubble(false);
    this.place(this.panel);
    this.panel.show();
    this.panel.run("window.desktop?.opened()");
    this.update();
  }

  togglePanel() {
    if (this.panel?.shown) this.panel.hide();
    else this.openPanel();
    this.update();
  }

  /** The bubble shows (`on`), unless the panel does, with the keyboard while Esc would stop sauron listening (`grab`). */
  showBubble(on, grab = false) {
    const b = this.bubbleWindow;
    if (!b) return;
    const show = on && !this.panel?.shown;
    b.grab(show && grab);
    if (show && !b.shown) {
      this.place(b);
      b.show();
    } else if (!show && b.shown) b.hide();
  }

  /** The last questions, newest first, a line each: only with captions. */
  recent() {
    if (!this.state?.captions) return "";
    const turns = [...this.history, ...(this.state.turn ? [this.state.turn] : [])].reverse();
    const seen = new Set();
    for (const t of turns) {
      const q = String(t.said ?? t.question ?? "").replace(/\s+/g, " ").trim();
      if (q) seen.add(q);
    }
    return [...seen].slice(0, RECENT).join("\n");
  }

  /** A command, from its CLI: its exit status. */
  command([name, ...rest], cmdline) {
    switch (name) {
      case undefined:
        return 0;
      case "talk":
        this.clicked("left");
        return 0;
      case "panel":
        this.togglePanel();
        return 0;
      case "mic":
        this.clicked("middle");
        return 0;
      case "stop":
        this.act("stop", {});
        return 0;
      case "ask":
        this.ask(rest.join(" "));
        return 0;
      case "recent": {
        const lines = this.recent();
        if (lines) cmdline.print_literal(`${lines}\n`);
        return 0;
      }
      case "quit":
        this.app.quit();
        return 0;
      default:
        cmdline.printerr_literal(`Unknown command: ${name}\n`);
        return 2;
    }
  }
}

const app = new Gtk.Application({ application_id: ID, flags: Gio.ApplicationFlags.HANDLES_COMMAND_LINE });
let desktop = null;
app.connect("command-line", (_app, cmdline) => {
  const args = cmdline.get_arguments().slice(1);
  if (!desktop) {
    const url = option(args, "--url") ?? GLib.getenv("SAURON_URL") ?? "http://127.0.0.1:8484/";
    desktop = new Desktop(app, url, option(args, "--keys"));
    app.hold();
  }
  const status = desktop.command(words(args), cmdline);
  // Done now, not once the garbage collector says so: the command waits until then.
  cmdline.set_exit_status(status);
  cmdline.done();
  return status;
});
await app.runAsync([System.programInvocationName, ...ARGV]);
