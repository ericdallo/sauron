// sauron's HTTP API, as the desktop app (app.js, GJS) uses it, with libsoup:
// what it's up to (GET /v1/events, server-sent events, watched for good,
// coming back after it's gone), its actions (POST /v1/actions/<name>), and
// asking it something (POST /v1/chat, read to its end: the turn goes on
// whatever shows it).

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Soup from "gi://Soup?version=3.0";

Gio._promisify(Soup.Session.prototype, "send_async", "send_finish");
Gio._promisify(Soup.Session.prototype, "send_and_read_async", "send_and_read_finish");
Gio._promisify(Gio.DataInputStream.prototype, "read_line_async", "read_line_finish_utf8");

// sauron says something at least every 15 s while it's watched: silent longer, it's gone.
const SILENT_S = 45;
// How long to wait before watching again, at first and at most.
const RETRY_MS = [1_000, 10_000];
// How long an action may take, in s.
const ACT_S = 10;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Closes `stream`, whatever state it's in. */
function close(stream) {
  try {
    stream.close(null);
  } catch {
    // Closed already, or its connection gone.
  }
}

/** Reads server-sent events from `stream` until it ends: `on(type, data)` for each. Closes it. */
async function readEvents(stream, on, cancellable) {
  const lines = new Gio.DataInputStream({ base_stream: stream, close_base_stream: true });
  let type = "message";
  let data = [];
  try {
    for (;;) {
      const [line] = await lines.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
      if (line === null) return;
      if (line === "") {
        if (data.length) on(type, data.join("\n"));
        type = "message";
        data = [];
      } else if (!line.startsWith(":")) {
        const at = line.indexOf(":");
        const field = at < 0 ? line : line.slice(0, at);
        const value = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "");
        if (field === "event") type = value;
        else if (field === "data") data.push(value);
      }
    }
  } finally {
    close(lines);
  }
}

/** Why sauron couldn't be asked: before its turn started (`early`), or once it had. */
function failure(message, early) {
  return Object.assign(new Error(message), { early });
}

/** sauron at `base` (http://127.0.0.1:8484/). */
export class Sauron {
  constructor(base) {
    this.base = base.replace(/\/?$/, "/");
    this.watching = new Soup.Session({ timeout: SILENT_S });
    // Questions take as long as their answers: actions go on a session of
    // their own, as libsoup keeps two connections to a host, which two
    // questions under way would hold, and stopping them would wait.
    this.asking = new Soup.Session({ timeout: 0 });
    this.acting = new Soup.Session({ timeout: ACT_S });
  }

  url(path) {
    return `${this.base}${path.replace(/^\//, "")}`;
  }

  message(method, path, body) {
    const msg = Soup.Message.new(method, this.url(path));
    if (body !== undefined) {
      msg.set_request_body_from_bytes("application/json", new GLib.Bytes(encoder.encode(JSON.stringify(body))));
    }
    return msg;
  }

  /** Asks sauron `name` (one of its actions) with `body`: what it answers, or throws why it can't. */
  async act(name, body = {}) {
    const msg = this.message("POST", `/v1/actions/${name}`, body);
    const bytes = await this.acting.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null);
    const text = decoder.decode(bytes.get_data() ?? new Uint8Array());
    const json = text ? JSON.parse(text) : {};
    if (msg.get_status() >= 400) throw new Error(json.error ?? `sauron answered ${msg.get_status()}`);
    return json;
  }

  /**
   * Asks sauron `text` in `conversation`, until its answer is all there:
   * whatever goes on shows through its events. Its answer is written: read
   * on a screen, not aloud. Resolves to {answer}, with `stopped` once
   * stopped (sauron's stop action). Throws why it couldn't, `early` when
   * its turn didn't start.
   */
  async ask(text, conversation) {
    const msg = this.message("POST", "/v1/chat", { message: text, conversationId: conversation, written: true });
    msg.get_request_headers().append("Accept", "text/event-stream");
    let stream;
    try {
      stream = await this.asking.send_async(msg, GLib.PRIORITY_DEFAULT, null);
    } catch (e) {
      throw failure(e.message, true);
    }
    if (msg.get_status() >= 400) {
      const lines = new Gio.DataInputStream({ base_stream: stream, close_base_stream: true });
      let error = `sauron answered ${msg.get_status()}`;
      try {
        const [body] = await lines.read_line_async(GLib.PRIORITY_DEFAULT, null);
        error = JSON.parse(body ?? "{}").error ?? error;
      } catch {
        // Not JSON, or nothing: its status says it.
      } finally {
        close(lines);
      }
      throw failure(error, true);
    }
    let answer = "";
    let error = null;
    let stopped = false;
    let done = false;
    await readEvents(
      stream,
      (type, data) => {
        const d = JSON.parse(data);
        if (type === "text") answer += d.text ?? "";
        else if (type === "done") done = true;
        else if (type === "error" && d.stopped) stopped = true;
        else if (type === "error") error = d.error ?? "Something went wrong.";
      },
      null,
    );
    if (error) throw failure(error, false);
    if (stopped) return { answer, stopped };
    // Its stream ended before its answer did: sauron went away meanwhile.
    if (!done) throw failure("The answer was cut off.", false);
    return { answer };
  }

  /**
   * Watches what sauron is up to, for good: `on(type, data)` for each event
   * (data: its JSON, parsed), `gone()` whenever it can't be reached.
   */
  async watch(on, gone) {
    let wait = RETRY_MS[0];
    for (;;) {
      try {
        const msg = this.message("GET", "/v1/events");
        msg.get_request_headers().append("Accept", "text/event-stream");
        const stream = await this.watching.send_async(msg, GLib.PRIORITY_DEFAULT, null);
        if (msg.get_status() !== 200) throw new Error(`sauron answered ${msg.get_status()}`);
        await readEvents(
          stream,
          (type, data) => {
            wait = RETRY_MS[0];
            on(type, JSON.parse(data));
          },
          null,
        );
      } catch (e) {
        if (!(e instanceof GLib.Error)) logError(e, "Watching sauron");
      }
      gone();
      await new Promise((resolve) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, wait, () => resolve() ?? GLib.SOURCE_REMOVE));
      wait = Math.min(wait * 2, RETRY_MS[1]);
    }
  }
}
