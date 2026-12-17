// What sauron's desktop does, out of sauron's state (GET /v1/events): what a
// click on its eye or a key asks, when the bubble under the eye shows, and
// what a notification says once a turn asked from the desktop is over with
// its panel closed. Pure, tested with `node --test`; app.js does it.

import { tap, voiceState } from "../shared/view.js";

// What sauron-voice says while someone talks to sauron, from when it's asked
// to listen until its answer is said.
const TALKING = ["awake", "hearing", "asked", "following", "answering", "speaking"];

/** How long the bubble stays once a spoken turn is over. */
export const LINGER_MS = 8_000;

const can = (state, action) => (state?.actions ?? []).includes(action);

/**
 * What clicking sauron's eye with `button` (left, middle or right) does:
 * {panel: true} (right: its panel opens or closes), {action, body} (one of
 * sauron's, POST /v1/actions/<action>), or null. Left talks to it (listen),
 * and again sends what was said so far (send) or stops it; middle switches
 * its mic. `offline`: sauron can't be reached.
 */
export function click(button, state, now, offline = false) {
  if (button === "right") return { panel: true };
  if (offline || !state) return null;
  if (button === "middle") return can(state, "mic") ? { action: "mic", body: { on: state.mic === "off" } } : null;
  if (button !== "left") return null;
  if (voiceState(state, now) === "hearing" && can(state, "send")) return { action: "send" };
  const t = tap(state, now, offline);
  return t ? { action: t.action } : null;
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

/** A turn's answer, as plain text: its words, without markdown's marks. */
export function plain(turn) {
  const text = (turn?.parts ?? [])
    .filter((p) => !p.tool)
    .map((p) => p.text ?? "")
    .join("");
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/[*_`#>|]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * What to tell once `turn`, asked from the desktop, is over and its panel
 * closed: {summary, body, urgency} (plain text: the notification server may
 * not take markup), or null for a turn stopped. `captions`: whether sauron
 * tells what was said, and answered.
 */
export function notice(turn, name, captions) {
  if (!turn?.doneAt || turn.stopped) return null;
  const open = "Click to open it in the panel";
  if (turn.ok === false) {
    return { summary: `${name} couldn't answer`, body: [captions ? turn.error : "", open].filter(Boolean).join("\n"), urgency: "critical" };
  }
  const answer = captions ? short(plain(turn), 240) : "";
  const asked = captions ? short(turn.question, 80) : "";
  return { summary: asked || `${name} answered`, body: [answer, open].filter(Boolean).join("\n"), urgency: "normal" };
}
