// What sauron's desktop does, out of sauron's state (GET /v1/events): what a
// click on its eye or a key asks, what Esc does, when the bubble under the
// eye shows, and what a notification says once a turn asked from the
// desktop is over with its panel closed. Pure, tested with `node --test`;
// app.js does it.

import { activeTurn, tap, voiceState } from "../shared/view.js";

// What sauron-voice says while someone talks to sauron, from when it's asked
// to listen until its answer is said.
const TALKING = ["awake", "hearing", "asked", "following", "answering", "speaking"];
// What it says while it listens, until what's said is taken.
const LISTENING = ["awake", "asked", "following", "hearing"];

/** How long the bubble stays once a spoken turn is over. */
export const LINGER_MS = 8_000;

const can = (state, action) => (state?.actions ?? []).includes(action);

/**
 * What clicking sauron's eye with `button` (left, middle or right) does:
 * {panel: true} (right: its panel opens or closes), {action, body} (one of
 * sauron's, POST /v1/actions/<action>), or null. Left talks to it (listen),
 * and again sends what was said so far (send) or stops it, a turn under way
 * too (typed ones, their voice idle meanwhile); middle switches its mic.
 * `offline`: sauron can't be reached. The panel's button does what left
 * does.
 */
export function click(button, state, now, offline = false) {
  if (button === "right") return { panel: true };
  if (offline || !state) return null;
  if (button === "middle") return can(state, "mic") ? { action: "mic", body: { on: state.mic === "off" } } : null;
  if (button !== "left") return null;
  if (voiceState(state, now) === "hearing" && can(state, "send")) return { action: "send" };
  if (activeTurn(state) && can(state, "stop")) return { action: "stop" };
  const t = tap(state, now, offline);
  return t ? { action: t.action } : null;
}

/**
 * What Esc does in the bubble or the panel: {action: "stop"} (POST
 * /v1/actions/stop) while sauron listens to someone, or was just asked to
 * (`asking`: a click a moment ago, before sauron-voice says it listens),
 * what they said so far dropped; null otherwise (the panel closes then).
 * The bubble takes the keyboard for it meanwhile. `offline`: sauron can't
 * be reached.
 */
export function esc(state, now, { offline = false, asking = false } = {}) {
  if (offline || !can(state, "stop")) return null;
  return asking || LISTENING.includes(voiceState(state, now)) ? { action: "stop" } : null;
}

/**
 * Whether the bubble under the eye shows: while sauron's voice listens to
 * someone, thinks and answers them, and for LINGER_MS once that turn is
 * over.
 */
export function bubble(state, now, offline = false) {
  if (offline || !state) return false;
  if (TALKING.includes(voiceState(state, now))) return true;
  const turn = state.turn;
  if (!turn || turn.conversation !== state.voice?.conversation) return false;
  if (!turn.doneAt) return true;
  return now - Math.max(turn.doneAt, turn.spokenAt ?? 0) < LINGER_MS;
}

/** `s` cut to `max` characters, with an ellipsis. */
function short(s, max) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** An answer (Markdown) as plain text: its words, without markdown's marks, its addresses as they are. */
export function plain(answer) {
  const urls = [];
  return String(answer ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/\[([^\]]+)\]\((?:[^\s()]|\([^\s()]*\))+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, (url) => `\u0000${urls.push(url) - 1}\u0000`)
    .replace(/^\s{0,3}(#{1,6}|>)\s?/gm, "")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|\W)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, "$1$2")
    .replace(/[`|]/g, " ")
    .replace(/\u0000(\d+)\u0000/g, (_, i) => urls[Number(i)])
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * What to tell once a question asked from the desktop is over, its panel
 * closed, from what asking it got: {question, answer}, {question, error}
 * or {question, stopped}. {summary, body, urgency} (plain text: the
 * notification server may not take markup), or null once stopped.
 * `captions`: whether sauron tells what was said, and answered.
 */
export function notice({ question, answer, error, stopped } = {}, name, captions) {
  if (stopped) return null;
  const open = "Click to open it in the panel";
  if (error !== undefined) {
    return { summary: `${name} couldn't answer`, body: [captions ? error : "", open].filter(Boolean).join("\n"), urgency: "critical" };
  }
  const said = captions ? short(plain(answer), 240) : "";
  const asked = captions ? short(question, 80) : "";
  return { summary: asked || `${name} answered`, body: [said, open].filter(Boolean).join("\n"), urgency: "normal" };
}
