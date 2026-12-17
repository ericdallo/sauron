// Where the waybar plugin (waybar/sauron.c) finds the desktop app (app.js,
// GJS): a unix socket, one plugin per bar connected, a line of text each way.
// To them: `frame <svg>`, `tooltip <markup>` (newlines and backslashes
// escaped), `class <names>`, the last of each told to a plugin as it comes.
// From them: `at <x> <width> [<monitor x> <y> <width> <height>]` and `click
// <button> <x> <width> [<monitor...>]`. Writes never wait: a plugin slow to
// read gets the latest line of each kind once it does, the rest skipped,
// and one that doesn't read for a while is dropped (it connects again).

import Gio from "gi://Gio";
import GLib from "gi://GLib";

Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");

const encoder = new TextEncoder();

// How long a plugin may take to read what it's told before it's dropped.
const STUCK_MS = 5_000;

/** A tooltip's markup on one line: newlines as \n, backslashes as \\. */
export function oneLine(markup) {
  return markup.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
}

/**
 * The socket at `path`: `on(words, client)` for each line a plugin says,
 * split on spaces; `added(client)` once one connects.
 */
export class Bar {
  constructor(path, on, added = () => {}) {
    this.on = on;
    this.added = added;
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
      // What it's still to be told, the latest line of each kind; whether
      // a write is under way, and since when (its timer).
      queue: new Map(this.last),
      writing: false,
      stuck: 0,
      cancel: new Gio.Cancellable(),
      // Where its eye is: see app.js.
      at: null,
    };
    this.clients.add(client);
    this.flush(client);
    this.read(client);
    this.added(client);
  }

  async read(client) {
    try {
      for (;;) {
        const [line] = await client.lines.read_line_async(GLib.PRIORITY_DEFAULT, client.cancel);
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
    client.cancel.cancel();
    if (client.stuck) GLib.source_remove(client.stuck);
    client.stuck = 0;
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
    for (const client of this.clients) {
      client.queue.set(kind, line);
      this.flush(client);
    }
  }

  /** Writes what `client` is to be told, a write at a time: what comes meanwhile waits. */
  flush(client) {
    if (client.writing || !client.queue.size || !this.clients.has(client)) return;
    const bytes = encoder.encode([...client.queue.values()].map((line) => `${line}\n`).join(""));
    client.queue.clear();
    client.writing = true;
    // Not read in a while: waybar is stopped, or stuck. It connects again.
    client.stuck = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STUCK_MS, () => {
      client.stuck = 0;
      this.drop(client);
      return GLib.SOURCE_REMOVE;
    });
    this.send(client, bytes);
  }

  /** Writes `bytes` to `client`, all of them, without waiting; then what came meanwhile. */
  send(client, bytes) {
    client.out.write_bytes_async(new GLib.Bytes(bytes), GLib.PRIORITY_DEFAULT, client.cancel, (out, result) => {
      let n;
      try {
        n = out.write_bytes_finish(result);
      } catch {
        this.drop(client);
        return;
      }
      if (n < bytes.length) {
        this.send(client, bytes.subarray(n));
        return;
      }
      if (client.stuck) GLib.source_remove(client.stuck);
      client.stuck = 0;
      client.writing = false;
      this.flush(client);
    });
  }
}
