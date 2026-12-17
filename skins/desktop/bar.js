// Where the waybar plugin (waybar/sauron.c) finds the desktop app (app.js,
// GJS): a unix socket, one plugin per bar connected, a line of text each way.
// To them: `frame <svg>`, `tooltip <markup>` (newlines and backslashes
// escaped), `class <names>`, the last of each told to a plugin as it comes.
// From them: `at <x> <width>`, `click <button> <x> <width>`. A plugin
// that doesn't read loses frames rather than holding the app up.

import Gio from "gi://Gio";
import GLib from "gi://GLib";

Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");

const encoder = new TextEncoder();

/** A tooltip's markup on one line: newlines as \n, backslashes as \\. */
export function oneLine(markup) {
  return markup.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
}

/** The socket at `path`: `on(words, client)` for each line a plugin says, split on spaces. */
export class Bar {
  constructor(path, on) {
    this.on = on;
    this.clients = new Set();
    // What each plugin is told first: the last frame, tooltip and classes.
    this.last = new Map();
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
    GLib.unlink(path);
    this.service = new Gio.SocketService();
    this.service.add_address(
      Gio.UnixSocketAddress.new(path),
      Gio.SocketType.STREAM,
      Gio.SocketProtocol.DEFAULT,
      null,
    );
    this.service.connect("incoming", (_service, connection) => {
      this.add(connection);
      return true;
    });
    this.service.start();
  }

  add(connection) {
    const client = {
      connection,
      out: connection.get_output_stream(),
      lines: new Gio.DataInputStream({ base_stream: connection.get_input_stream() }),
    };
    this.clients.add(client);
    for (const line of this.last.values()) this.write(client, line);
    this.read(client);
  }

  async read(client) {
    try {
      for (;;) {
        const [line] = await client.lines.read_line_async(GLib.PRIORITY_DEFAULT, null);
        if (line === null) break;
        this.on(line.trim().split(/\s+/), client);
      }
    } catch {
      // Gone.
    }
    this.drop(client);
  }

  drop(client) {
    if (!this.clients.delete(client)) return;
    try {
      client.connection.close(null);
    } catch {
      // Closed already.
    }
  }

  /** Tells every plugin `kind` (frame, tooltip or class) is now `value`. */
  tell(kind, value) {
    const line = `${kind} ${kind === "tooltip" ? oneLine(value) : value}`;
    if (this.last.get(kind) === line) return;
    this.last.set(kind, line);
    for (const client of this.clients) this.write(client, line);
  }

  /** Writes `line` to `client` if its socket takes it now; a frame waits for none. */
  write(client, line) {
    const bytes = encoder.encode(`${line}\n`);
    try {
      const n = client.out.write_nonblocking(bytes, null);
      // Half of it went: the rest must follow, or the next line breaks.
      if (n > 0 && n < bytes.length) client.out.write_all(bytes.subarray(n), null);
      if (n === 0 && !line.startsWith("frame ")) client.stale = true;
    } catch (e) {
      if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.WOULD_BLOCK)) {
        // Full: frames are dropped; what it shows otherwise is told again later.
        if (!line.startsWith("frame ")) client.stale = true;
        return;
      }
      this.drop(client);
      return;
    }
    if (client.stale && !line.startsWith("frame ")) {
      client.stale = false;
      for (const l of this.last.values()) if (l !== line) this.write(client, l);
    }
  }
}
