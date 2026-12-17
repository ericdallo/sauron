// The desktop's notifications (org.freedesktop.Notifications, over the
// session's D-Bus: dunst, mako, GNOME...): one at a time, the next replacing
// the last, clicking it (its default action) calling back.

import Gio from "gi://Gio";
import GLib from "gi://GLib";

const NAME = "org.freedesktop.Notifications";
const PATH = "/org/freedesktop/Notifications";

/** Notifications from `app`, with `icon` (a file's path), `opened()` when one is clicked. */
export class Notifier {
  constructor(app, icon, opened) {
    this.app = app;
    this.icon = icon;
    this.id = 0;
    this.bus = Gio.DBus.session;
    this.bus.signal_subscribe(NAME, NAME, "ActionInvoked", PATH, null, Gio.DBusSignalFlags.NONE, (...args) => {
      const [id, action] = args[5].deepUnpack();
      if (id === this.id && action === "default") opened();
    });
  }

  /** Shows {summary, body, urgency: normal or critical}, in place of the last one. */
  show({ summary, body, urgency = "normal" }) {
    const params = new GLib.Variant("(susssasa{sv}i)", [
      this.app,
      this.id,
      this.icon ?? "",
      summary,
      body,
      ["default", "Open"],
      { urgency: new GLib.Variant("y", urgency === "critical" ? 2 : 1) },
      -1,
    ]);
    this.bus.call(NAME, PATH, NAME, "Notify", params, new GLib.VariantType("(u)"), Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
      try {
        [this.id] = bus.call_finish(result).deepUnpack();
      } catch (e) {
        logError(e, "Notifying");
      }
    });
  }
}
