// The desktop's page, in its bubble or its panel (?view=bubble or panel: the
// windows of app.js): watches what sauron is up to (GET /v1/events) and
// draws what show.js says, with sauron's face (face.js). It asks the desktop
// app through window.webkit.messageHandlers.sauron (asking sauron, closing,
// opening the panel, its height), and is called back (window.desktop). In a
// browser, it shows the panel and asks sauron itself.

import { Face } from "../shared/face.js";
import { ICONS } from "../shared/icons.js";
import { activeTurn, face, isNight, mode, timeFormats, voiceState } from "../shared/view.js";
import { click } from "./act.js";
import { escape } from "./markdown.js";
import { bubbleView, conversation, header, recent, TRY } from "./show.js";

// The event types sauron sends: see brain/src/sauron/events.clj.
const EVENTS = ["snapshot", "voice", "turn", "tool", "tool-detail", "text", "done", "failed", "status"].concat([
  "usage",
  "restarting",
  "mic",
  "speaker",
  "volume",
  "stop",
  "forgot",
  "update",
  "connect",
  "music",
  "weather",
  "timers",
]);
// How close to its end the chat is still at its end, in pixels.
const END_PX = 24;
// What the voice says while it listens to someone.
const LISTENING = ["awake", "asked", "following", "hearing"];
// What's typed and not sent yet, kept across reloads (sauron restarting).
const DRAFT = "draft";
// What the panel's last line says, unless something went wrong.
const HINT = "Enter sends · Shift+Enter new line · Esc closes";
// How long it says what went wrong there.
const WARN_MS = 6000;

const view = new URLSearchParams(location.search).get("view") === "bubble" ? "bubble" : "panel";
const app = window.webkit?.messageHandlers?.sauron ?? null;
const $ = (id) => document.getElementById(id);
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.tool}</svg>`;

let state = null;
let history = [];
let offline = true;
let lost = false;
let skew = 0;
let following = true;
// The app was asked to listen, until then (this page's clock): see window.desktop.
let askingUntil = 0;
// What the bubble last drew of its steps and answer: what the page has
// isn't what it was given (its markup serialized again).
let drawnSteps = null;
let drawnAnswer = null;
let warning = 0;
const now = () => Date.now() + skew;
const rendered = new Map();
const opened = new Set();
const formats = new Map();
const avatar = new Face($(view === "bubble" ? "bubble-avatar" : "panel-avatar"));

/** Asks the desktop app `message`; in a browser, sauron itself. */
function tell(message) {
  if (app) {
    app.postMessage(message);
    return;
  }
  const post = (path, body) =>
    fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (message.type === "ask") {
    post("/v1/chat", { message: message.text, conversationId: "desktop", written: true }).catch(() => {});
  }
  if (message.type === "act") post(`/v1/actions/${message.name}`, message.body ?? {}).catch(() => {});
  if (message.type === "talk") post("/v1/actions/listen", {}).catch(() => {});
}

function hourAt(timezone, t) {
  if (!formats.has(timezone)) formats.set(timezone, timeFormats(timezone));
  return Number(formats.get(timezone).hour.format(t));
}

function draw() {
  // Hidden, there's nothing to draw: it draws again once shown (visibilitychange).
  if (document.hidden) return;
  const t = now();
  const s = state ? { ...state, history } : null;
  const m = mode(s, t, offline);
  const f = face(m, s, t, s ? isNight(hourAt(s.timezone, t)) : false);
  document.body.dataset.mode = m.mode;
  document.body.classList.toggle("pleased", f.state === "pleased");
  avatar.set(f.state, f.icon, f.look);
  document.title = header(s, t, offline).name;
  if (view === "bubble") drawBubble(s, t);
  else drawPanel(s, t);
}

function drawPanel(s, t) {
  const h = header(s, t, offline);
  $("name").textContent = h.name;
  $("panel").setAttribute("aria-label", h.name);
  $("says").textContent = h.says;
  $("model").textContent = h.model;
  $("model-part").hidden = !h.model;
  $("input").placeholder = `Ask ${h.name}, or tell it to do something…`;
  $("input").setAttribute("aria-label", $("input").placeholder);
  drawMic(s, t);
  const turns = s ? conversation(s, history, t, offline) : [];
  $("chat").hidden = turns.length === 0;
  $("empty").hidden = turns.length > 0;
  if (turns.length) drawChat(turns);
  else drawEmpty(s);
}

/**
 * The button by the box: what clicking sauron's eye does (act.js click()),
 * green while sauron listens, a square while a turn is under way, which it
 * stops.
 */
function drawMic(s, t) {
  const mic = $("mic");
  const action = click("left", s, t, offline)?.action;
  const stops = action === "stop" && Boolean(activeTurn(s));
  mic.classList.toggle("on", !offline && LISTENING.includes(voiceState(s, t)));
  const shape = stops ? "stop" : "voice";
  if (mic.dataset.icon !== shape) {
    mic.dataset.icon = shape;
    mic.innerHTML = icon(shape);
  }
  const label = { send: "Send what you said", stop: stops ? "Stop" : "Stop listening" }[action] ?? "Talk";
  mic.title = label;
  mic.setAttribute("aria-label", label);
}

/** A turn of the chat, as HTML. */
function turnHtml(t) {
  const how = t.spoken ? '<span class="how">said</span>' : "";
  const said = t.said ? `<div class="said${t.live ? " live" : ""}">${escape(t.said)}${how}</div>` : "";
  const parts = t.parts
    .map((p, i) => {
      if (p.kind === "text") return `<div class="text">${p.html}</div>`;
      const running = p.steps.find((x) => x.running);
      const n = p.steps.length;
      const summary = running ? `${escape(running.label)}…` : `${n} ${n === 1 ? "step" : "steps"}`;
      const steps = p.steps
        .map(
          (x) =>
            `<li class="tool${x.running ? " running" : ""}">${icon(x.icon)}<span>${escape(x.label)}</span>${x.detail ? `<code>${escape(x.detail)}</code>` : ""}</li>`,
        )
        .join("");
      const open = opened.has(`${t.key}:${i}`) ? " open" : "";
      return `<details class="steps" data-i="${i}"${open}><summary>${summary}</summary><ol>${steps}</ol></details>`;
    })
    .join("");
  const end =
    t.end && t.end.status !== "done"
      ? `<div class="end ${t.end.status}">${t.end.status === "failed" ? escape(t.end.error || "Couldn't answer") : "Stopped"}</div>`
      : "";
  return said + parts + end;
}

function drawChat(turns) {
  const chat = $("chat");
  const keys = new Set(turns.map((t) => t.key));
  for (const el of [...chat.children]) {
    if (keys.has(el.dataset.key)) continue;
    rendered.delete(el.dataset.key);
    el.remove();
  }
  let before = null;
  for (const t of turns) {
    let el = [...chat.children].find((c) => c.dataset.key === t.key);
    if (!el) {
      el = document.createElement("li");
      el.className = "turn";
      el.dataset.key = t.key;
      chat.insertBefore(el, before ? before.nextSibling : chat.firstChild);
    }
    const html = turnHtml(t);
    if (rendered.get(t.key) !== html) {
      el.innerHTML = html;
      rendered.set(t.key, html);
    }
    before = el;
  }
  if (following) chat.scrollTop = chat.scrollHeight;
}

function drawEmpty(s) {
  const tries = $("try");
  if (!tries.childElementCount) {
    for (const q of TRY) tries.append(question(q));
  }
  const last = recent(s, history);
  $("recent-title").hidden = last.length === 0;
  const list = $("recent");
  const shown = [...list.querySelectorAll("button")].map((b) => b.textContent);
  if (shown.join("\n") === last.join("\n")) return;
  list.replaceChildren(
    ...last.map((q) => {
      const li = document.createElement("li");
      li.append(question(q));
      return li;
    }),
  );
}

/** A button asking `q` again. */
function question(q) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = q;
  b.addEventListener("click", () => ask(q));
  return b;
}

/** Asks sauron `text`, unless it can't be reached (the box says so): whether it did. */
function ask(text) {
  const q = String(text ?? "").trim();
  if (!q) return false;
  if (offline) {
    refuse();
    return false;
  }
  following = true;
  tell({ type: "ask", text: q });
  return true;
}

/** The box shakes, red: what was typed couldn't go. */
function refuse() {
  const form = $("ask");
  form.classList.remove("refused");
  // Its animation starts again.
  void form.offsetWidth;
  form.classList.add("refused");
}

/** The panel's last line says `text` for a while, in red. */
function warn(text) {
  const hint = $("hint");
  hint.textContent = text;
  hint.classList.add("error");
  clearTimeout(warning);
  warning = setTimeout(() => {
    hint.textContent = HINT;
    hint.classList.remove("error");
  }, WARN_MS);
}

function drawBubble(s, t) {
  const b = bubbleView(s, t, offline, Date.now() < askingUntil);
  $("bubble-title").textContent = b.title;
  $("bubble-heard").textContent = b.heard;
  $("bubble-heard").classList.toggle("live", b.live);
  const steps = b.steps.map((x) => `<li class="${x.status}">${icon(x.icon)}${escape(x.label)}</li>`).join("");
  if (steps !== drawnSteps) $("bubble-steps").innerHTML = drawnSteps = steps;
  if (b.answer !== drawnAnswer) $("bubble-answer").innerHTML = drawnAnswer = b.answer;
  $("bubble-error").textContent = b.error;
  $("bubble-hint").textContent = b.hint;
}

function grow() {
  const input = $("input");
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
}

function receive(event) {
  const { state: next } = JSON.parse(event.data);
  state = next;
  if (next.history) history = next.history;
  skew = next.now - Date.now();
  offline = false;
  draw();
}

function connect() {
  const source = new EventSource("/v1/events");
  for (const type of EVENTS) source.addEventListener(type, receive);
  // Back after sauron restarted (updated, say): the page may be new too.
  source.onopen = () => {
    if (lost) location.reload();
  };
  source.onerror = () => {
    lost = true;
    offline = true;
    draw();
    if (source.readyState === EventSource.CLOSED) setTimeout(connect, 5000);
  };
}

if (view === "bubble") {
  $("bubble").hidden = false;
  $("bubble").addEventListener("click", () => tell({ type: "open" }));
  // No browser menu on it: the panel, as the eye's right click.
  $("bubble").addEventListener("contextmenu", (e) => {
    e.preventDefault();
    tell({ type: "open" });
  });
  // The window is as high as what it says.
  let height = 0;
  new ResizeObserver(() => {
    const h = Math.ceil($("bubble").getBoundingClientRect().height);
    if (h !== height) tell({ type: "height", height: (height = h) });
  }).observe($("bubble"));
} else {
  $("panel").hidden = false;
  $("new").innerHTML = icon("plus");
  $("close").innerHTML = icon("close");
  $("new").addEventListener("click", () => tell({ type: "act", name: "new-conversation" }));
  $("close").addEventListener("click", () => tell({ type: "close" }));
  $("mic").addEventListener("click", () => tell({ type: "talk" }));
  $("ask").addEventListener("submit", (e) => e.preventDefault());
  const input = $("input");
  input.value = sessionStorage.getItem(DRAFT) ?? "";
  grow();
  input.addEventListener("input", () => {
    grow();
    sessionStorage.setItem(DRAFT, input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (!ask(input.value)) return;
    input.value = "";
    sessionStorage.removeItem(DRAFT);
    grow();
  });
  // Shown already, after a reload: its box takes the keys again.
  if (!document.hidden) input.focus();
  // Esc is the app's: it stops sauron listening, or closes the panel.
  const chat = $("chat");
  chat.addEventListener("scroll", () => {
    following = chat.scrollHeight - chat.scrollTop - chat.clientHeight <= END_PX;
  });
  chat.addEventListener(
    "toggle",
    (e) => {
      const key = e.target.closest(".turn")?.dataset.key;
      const id = `${key}:${e.target.dataset.i}`;
      if (e.target.open) opened.add(id);
      else opened.delete(id);
      rendered.delete(key);
      // What was opened stays in view: the end isn't followed until it's back there.
      following = false;
    },
    true,
  );
}

// Called by the desktop app.
window.desktop = {
  opened() {
    following = true;
    draw();
    $("input")?.focus();
    const chat = $("chat");
    if (chat) chat.scrollTop = chat.scrollHeight;
  },
  /** sauron was asked to listen: the bubble says so at once, for `ms` at most, before its voice does. */
  asking(ms) {
    askingUntil = Date.now() + ms;
    draw();
  },
  /** `text`, asked here, couldn't be (`error`): back in the box, unless something else is there, and why. */
  failed(text, error) {
    const input = $("input");
    if (!input) return;
    if (!input.value.trim()) {
      input.value = text;
      sessionStorage.setItem(DRAFT, text);
      grow();
    }
    warn(error || "It couldn't be asked");
  },
};

document.addEventListener("visibilitychange", draw);
connect();
draw();
setInterval(draw, 1000);
