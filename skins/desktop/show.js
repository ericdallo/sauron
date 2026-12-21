// What the desktop's page shows, out of sauron's state (GET /v1/events): its
// panel's header and conversation, and its bubble while sauron is talked to.
// Pure, tested with `node --test`; desktop.js draws it.

import { CAPTIONS_MS, chat, mode, pipeline, voiceState } from "../shared/view.js";
import { markdown } from "./markdown.js";
import { says } from "./tooltip.js";

/**
 * The panel's header: {name, says, model}: sauron · ready · gpt-6-luna, the
 * AI model it runs on ("" when it doesn't say, or can't be reached).
 */
export function header(state, now, offline = false) {
  const model = !offline && typeof state?.model === "string" ? state.model.trim() : "";
  return { name: state?.name || "sauron", says: says(mode(state, now, offline)), model };
}

const step = (item) => ({ icon: item.icon, label: item.label, detail: item.detail, running: item.running });

/**
 * The panel's conversation, oldest first: each turn {key, said, spoken,
 * live, parts, end} (see view.js chat()), its parts in order: {kind:
 * "steps", steps: [{icon, label, detail, running}]} for the tools it used in
 * a row, {kind: "text", html} for what it wrote, as HTML.
 */
export function conversation(state, history, now, offline = false) {
  return chat(state, history, now, offline).map((t) => {
    const parts = [];
    for (const item of t.items) {
      const last = parts[parts.length - 1];
      if (item.kind === "tool" && last?.kind === "steps") last.steps.push(step(item));
      else if (item.kind === "tool") parts.push({ kind: "steps", steps: [step(item)] });
      else parts.push({ kind: "text", html: markdown(item.text) });
    }
    return { key: t.key, said: t.said, spoken: t.spoken, live: t.live, parts, end: t.end };
  });
}

/** What can be tried, in an empty panel: questions, in sauron's words (its users speak Portuguese). */
export const TRY = [
  "Por que meu computador está lento?",
  "O que está usando mais memória?",
  "Quanto espaço livre tenho no disco?",
  "Vai chover amanhã?",
];

// What the bubble says sauron is doing, by what sauron-voice is doing. Its
// hints speak of the eye: clicking the bubble opens the panel.
const LISTENING = {
  awake: { title: "Listening…", hint: "Talk now · Esc, or the eye, cancels" },
  asked: { title: "Your turn…", hint: "Talk now · Esc, or the eye, cancels" },
  following: { title: "Go on…", hint: "Talk now · Esc, or the eye, cancels" },
  hearing: { title: "Hearing you…", hint: "Click the eye, or pause, to send · Esc cancels" },
};

/**
 * The bubble while sauron is talked to: {title, heard, live, steps, answer
 * (HTML), error, hint}: what it's doing, what it heard (with captions),
 * the steps of its turn (view.js pipeline()), what it answered so far.
 * `asking`: sauron was just asked to listen, its voice not saying so yet.
 */
export function bubbleView(state, now, offline = false, asking = false) {
  const voice = voiceState(state, now);
  const turn = state?.turn && state.turn.conversation === state.voice?.conversation ? state.turn : null;
  const captions = Boolean(state?.captions);
  const heard = state?.heard;
  const listening = LISTENING[voice] ?? (asking ? LISTENING.awake : null);
  if (listening && !(turn && !turn.doneAt)) {
    const recent = captions && heard?.text && now - heard.at < CAPTIONS_MS && (!turn?.doneAt || heard.at > turn.doneAt);
    return { ...listening, heard: recent ? heard.text : "", live: Boolean(recent && !heard.final), steps: [], answer: "", error: "" };
  }
  const m = mode(state, now, offline);
  const text = (turn?.parts ?? [])
    .filter((p) => !p.tool)
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  const over = Boolean(turn?.doneAt);
  const failed = over && turn.ok === false && !turn.stopped;
  // Its answer is all there, but sauron-voice still says it.
  const saying = voice === "answering" || voice === "speaking";
  return {
    title: failed ? "Couldn't answer" : over && !saying ? (turn.stopped ? "Stopped" : "Done") : m.label,
    heard: captions ? (turn?.said ?? turn?.question ?? "") : "",
    live: false,
    steps: turn ? pipeline(turn, offline) : [],
    answer: captions && text ? markdown(text) : "",
    error: failed && captions ? (turn.error ?? "") : "",
    hint: over && !saying ? "Click here for the details" : "Click the eye to stop · Here, the panel",
  };
}

/** The last questions, newest first, without repeats, with captions: for an empty panel. */
export function recent(state, history, max = 5) {
  if (!state?.captions) return [];
  const turns = [...(history ?? []), ...(state.turn ? [state.turn] : [])].reverse();
  const out = [];
  for (const t of turns) {
    const q = String(t.said ?? t.question ?? "").replace(/\s+/g, " ").trim();
    if (q && !out.includes(q)) out.push(q);
    if (out.length >= max) break;
  }
  return out;
}
