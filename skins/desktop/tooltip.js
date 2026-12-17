// What hovering sauron's eye on the bar says: its tooltip, in Pango markup
// (waybar's), out of sauron's state (GET /v1/events) like everything else
// the skins show (../shared/view.js). What sauron is doing, and then: while
// it's on a turn, its steps so far; otherwise what clicking and the keys do,
// the last question and when, and how much of its subscription's limits is
// used (or what its API key spent). Pure, tested with `node --test`.

import { activeTurn, mode, pipeline, usage } from "../shared/view.js";

/** `s` safe in Pango markup. */
export function escape(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const dim = (s) => `<span alpha="60%">${s}</span>`;

// What it's doing, as the bar says it, by mode() where the station's words
// don't fit a desktop (it listens when asked: no name to say, nothing to
// tap).
const SAYS = {
  idle: "ready",
  awake: "listening",
  asked: "listening",
  following: "listening",
  muted: "mic off",
  offline: "offline",
};

// Under it, what helps, by mode().
const HELPS = {
  muted: "Middle-click to turn it on",
  offline: "waiting for sauron",
  login: "sauron login, or an API key",
  "no-mic": "plug one in",
  deaf: "its voice isn't running",
};

/** How long ago `ms` was, roughly: just now, 12 min ago, 3 h ago, 2 d ago. */
export function ago(ms) {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  return `${Math.floor(min / 1440)} d ago`;
}

/** `s` cut to `max` characters, with an ellipsis. */
function short(s, max = 60) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** The last turn over: the one sauron has, or the last of its history; or null. */
function lastTurn(state) {
  if (state?.turn?.doneAt) return state.turn;
  const history = state?.history ?? [];
  return history.length ? history[history.length - 1] : null;
}

/** How much of the subscription's limits is used, or what the API key spent: a line, or null. */
function spent(state, now) {
  const u = usage(state?.usage, now);
  if (u?.kind === "subscription") {
    const used = u.windows.map((w) => `${w.percent}% of ${w.label}`).join(" · ");
    return used ? `${u.title} · ${used}` : u.title;
  }
  if (u?.kind === "api-key") return `API key · ${u.today} today · ${u.month} this month`;
  return null;
}

/** What sauron is doing (a mode()), in a few words, as the desktop says it: ready, running a command... */
export function says(m) {
  return SAYS[m.mode] ?? m.label.charAt(0).toLowerCase() + m.label.slice(1);
}

/**
 * sauron's eye's tooltip at `now`, out of its `state` (null before it said
 * anything; `offline`: it can't be reached). `keys`: what the desktop's keys
 * do, as its compositor has them, or null.
 */
export function tooltip(state, now, { offline = false, keys = null } = {}) {
  const m = mode(state, now, offline);
  const name = escape(state?.name || "sauron");
  const lines = [`<b>${name}</b> · ${escape(says(m))}`];
  const help = HELPS[m.mode] ?? (m.mode === "error" || m.mode === "restarting" ? m.detail : "");
  if (help) lines.push(dim(escape(help)));
  if (m.mode === "offline" || m.mode === "restarting") return lines.join("\n");
  const turn = activeTurn(state);
  if (turn && !offline) {
    for (const step of pipeline(turn)) {
      const mark = step.status === "active" ? "…" : step.status === "failed" ? "✗" : "✓";
      lines.push(`${mark} ${escape(step.label)} ${dim(escape(step.offset))}`);
    }
    lines.push(dim("Click to stop · Right-click to open"));
    return lines.join("\n");
  }
  lines.push(dim(m.mode === "ringing" ? "Click to stop" : "Click to talk · Right-click to open · Middle-click mic"));
  if (keys) lines.push(dim(escape(keys)));
  const last = lastTurn(state);
  if (last?.doneAt) {
    const asked = state.captions ? short(last.said ?? last.question) : "";
    lines.push(asked ? `Last: “${escape(asked)}” ${dim(ago(now - last.doneAt))}` : `Last turn ${dim(ago(now - last.doneAt))}`);
  }
  const money = spent(state, now);
  if (money) lines.push(dim(escape(money)));
  return lines.join("\n");
}

// The CSS classes of the eye, by mode(), for its colors: the user's waybar
// style says them (see README.md).
/** The eye's CSS classes at `now`: what it's doing (mode()), and the face it makes (view.js face()). */
export function classes(m, f) {
  return [...new Set([m.mode, f.state].filter(Boolean))].join(" ");
}
