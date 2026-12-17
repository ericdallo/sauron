// sauron's face on a desktop's bar: the same face as in a page (face.js),
// doing the same (../shared/moves.js) in the same poses (../shared/poses.js),
// but drawn as frames of SVG for the waybar plugin (waybar/sauron.c), which
// draws them in its text's color: its lids, its glint and the gaps of its
// ring are holes (masks), so it needs no background color. Its parts move
// as face.css makes them (transitions, with their easings), and play what
// moves.js plays as the Web Animations API would. Times come from `now()`
// and `after()`: the desktop's clock and timers, or a test's. Frames are only
// needed while something moves (moving()).

import { ICONS } from "../shared/icons.js";
import { act, BLINK, blinking, GAZE, MOVES, SWAP_MS } from "../shared/moves.js";
import { BEHIND_ICON, ICONIC, MOVE, PARTS, PEEK, pose, SHUT, SLOW, SPIN_MS, SPINNING } from "../shared/poses.js";
import { reaction } from "../shared/view.js";

/** How much of the face a frame shows, in its units: the eye, and room for it to move. */
export const VIEW_BOX = "-76 -76 152 152";

const NAMED = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};
const easings = new Map();

/** The easing function CSS calls `name` (linear, ease, ease-in-out, cubic-bezier(...)): progress to progress. */
export function easing(name = "linear") {
  if (!easings.has(name)) {
    const m = /^cubic-bezier\(([^)]+)\)$/.exec(name);
    const p = m ? m[1].split(",").map(Number) : NAMED[name];
    easings.set(name, p ? bezier(...p) : (t) => t);
  }
  return easings.get(name);
}

/** A cubic Bézier easing, as CSS solves it: the curve's y where its x is the progress. */
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const x = (t) => ((ax * t + bx) * t + cx) * t;
  const y = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let t = p;
    for (let i = 0; i < 8; i++) {
      const e = x(t) - p;
      if (Math.abs(e) < 1e-7) return y(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-7) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = p;
    while (hi - lo > 1e-7) {
      if (x(t) < p) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return y(t);
  };
}

/** A transform as moves.js writes them ("translate(-7px, 3px) scale(1.07, 0.86)"): {tx, ty, sx, sy, r}. */
export function parseTransform(s) {
  const t = { tx: 0, ty: 0, sx: 1, sy: 1, r: 0 };
  for (const [, fn, args] of String(s).matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const v = args.split(",").map((a) => Number.parseFloat(a));
    if (fn === "translate") [t.tx, t.ty] = [v[0], v[1] ?? 0];
    else if (fn === "translateX") t.tx = v[0];
    else if (fn === "translateY") t.ty = v[0];
    else if (fn === "scale") [t.sx, t.sy] = [v[0], v[1] ?? v[0]];
    else if (fn === "rotate") t.r = v[0];
  }
  return t;
}

const parsed = new WeakMap();

/**
 * Web Animations keyframes as [{at, t, ease}]: offsets spaced out as the
 * API does those missing, transforms parsed, each one's easing to the next.
 */
export function keyframes(frames) {
  if (parsed.has(frames)) return parsed.get(frames);
  const at = frames.map((f) => f.offset);
  at[0] ??= 0;
  at[at.length - 1] ??= 1;
  for (let i = 1; i < at.length - 1; i++) {
    if (at[i] !== undefined) continue;
    let j = i;
    while (at[j] === undefined) j++;
    for (let k = i; k < j; k++) at[k] = at[i - 1] + ((at[j] - at[i - 1]) * (k - i + 1)) / (j - i + 1);
  }
  const out = frames.map((f, i) => ({ at: at[i], t: parseTransform(f.transform), ease: easing(f.easing ?? "linear") }));
  parsed.set(frames, out);
  return out;
}

const mix = (a, b, q) => a + (b - a) * q;

/** Where keyframes `kf` are at progress `p` (0 to 1). */
export function sample(kf, p) {
  let i = 0;
  while (i < kf.length - 2 && p > kf[i + 1].at) i++;
  const [a, b] = [kf[i], kf[i + 1]];
  const span = b.at - a.at;
  const q = span > 0 ? a.ease(Math.min(1, Math.max(0, (p - a.at) / span))) : 1;
  return {
    tx: mix(a.t.tx, b.t.tx, q),
    ty: mix(a.t.ty, b.t.ty, q),
    sx: mix(a.t.sx, b.t.sx, q),
    sy: mix(a.t.sy, b.t.sy, q),
    r: mix(a.t.r, b.t.r, q),
  };
}

/** A number on its way to another, as a CSS transition takes it there. */
class Tween {
  constructor(value) {
    this.from = value;
    this.to = value;
    this.start = 0;
    this.ms = 0;
    this.ease = easing();
  }

  value(now) {
    if (this.ms <= 0 || now >= this.start + this.ms) return this.to;
    return mix(this.from, this.to, this.ease(Math.max(0, (now - this.start) / this.ms)));
  }

  /** Goes to `to` from where it is at `now`, in `ms`; whether it had somewhere to go. */
  go(to, now, ms, ease) {
    if (to === this.to) return false;
    this.from = this.value(now);
    this.to = to;
    this.start = now;
    this.ms = ms;
    this.ease = ease;
    return true;
  }

  moving(now) {
    return this.ms > 0 && now < this.start + this.ms;
  }
}

// Each part's moving numbers: "<part>.<what>", what being o (its opacity)
// or what its transform has.
const PARTS_OF = [
  "lidT.ty",
  "lidT.rot",
  "line.o",
  "lidB.ty",
  "head.rot",
  "eye.o",
  "look.x",
  "look.y",
  "talk.k",
  "pupil.s",
  "pupil.o",
  "sym.s",
  "sym.o",
  "cuts.o",
];

// What the props moves.js sets (--talk, --relax, --peek) are called here.
const PROPS = { "--talk": "talk", "--relax": "relax", "--peek": "peek" };

const DOT =
  "M-23 0A23 23 0 1 0 23 0A23 23 0 1 0 -23 0ZM2 -9A7 7 0 1 0 16 -9A7 7 0 1 0 2 -9Z";
const COVER_T = "M-90 -260H90V-36Q0 -96 -90 -36Z";
const COVER_B = "M-90 280H90V100Q0 30 -90 100Z";
const LINE_T = "M-90 -36Q0 -96 90 -36";
const LINE_B = "M-90 100Q0 30 90 100";

const n = (x) => {
  const r = Math.round(x * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};
const near = (a, b) => Math.abs(a - b) < 0.005;

/** sauron's face as frames of SVG, set to a state at a time (see face.js's Face). */
export class Eye {
  /**
   * `now()`: the time, in ms; `after(ms, f)` calls `f` in `ms` and gives what
   * `cancel` takes; `quiet`: no moves, poses at once (reduced motion);
   * `onchange()`: something started moving, frames are needed.
   */
  constructor({
    now = () => Date.now(),
    after = (ms, f) => setTimeout(f, ms),
    cancel = (id) => clearTimeout(id),
    quiet = false,
    onchange = () => {},
  } = {}) {
    Object.assign(this, { now, after, cancel, quiet, onchange });
    this.timers = [];
    this.state = null;
    this.icon = null;
    // The state whose pose it has, and the icon its pupil turns into: while
    // the pupil and an icon swap, behind a blink, still the last.
    this.posed = null;
    this.symbol = null;
    this.look = 0;
    this.busy = 0;
    this.props = { talk: 0, relax: 0, peek: 0 };
    this.gx = 0;
    this.gy = 0;
    this.tweens = Object.fromEntries(PARTS_OF.map((k) => [k, new Tween(0)]));
    this.retarget(true);
    this.animations = [];
    // The angle of the ring's gaps, turning only in some states.
    this.spun = 0;
    this.spinSince = null;
    if (!quiet) blinking(this, this.after, this.now);
  }

  /** Goes to `state` (view.js's face()), its pupil turned into `icon` if any, looking `look` to the right. */
  set(state, icon = null, look = 0) {
    if (state === this.state && icon === this.icon) {
      if (look !== this.look) {
        this.look = look;
        const [x, y] = GAZE[state] ?? [0, 0];
        this.gaze(x + look, y);
      }
      return;
    }
    const move = this.quiet ? null : reaction(this.state, state, this.icon, icon);
    this.state = state;
    this.icon = icon;
    this.look = look;
    this.stop();
    if (move === "swap") {
      this.react(".blinkT", BLINK, 260, "ease-in-out");
      this.later(SWAP_MS, () => this.pose(true));
    } else {
      this.pose(false);
      if (move) MOVES[move](this);
    }
  }

  /** A look at the clock, on the hour, when it's resting. */
  lookAtClock() {
    if (!this.quiet && (this.state === "idle" || this.state === "sleepy")) MOVES.clock(this);
  }

  /** Clicked: a quick squash, before sauron does what that asks. */
  poke() {
    MOVES.poke(this);
  }

  /** Its state's pose, and what it does there. `swap`: the pupil and the icon change at once. */
  pose(swap) {
    const now = this.now();
    const spins = SPINNING.includes(this.state);
    if (spins && this.spinSince === null) this.spinSince = now;
    if (!spins && this.spinSince !== null) {
      this.spun = this.angle(now);
      this.spinSince = null;
    }
    this.posed = this.state;
    if (this.icon) this.symbol = this.icon;
    this.retarget(false, swap);
    act(this, this.state);
  }

  /** Stops what the last state was doing: it settles back. */
  stop() {
    this.timers.forEach((t) => this.cancel(t));
    this.timers = [];
    this.props = { talk: 0, relax: 0, peek: 0 };
    this.retarget();
  }

  /** Calls `f` in `ms`, unless the state changed by then. */
  later(ms, f) {
    if (!this.quiet) this.timers.push(this.after(ms, f));
  }

  /** Calls `f` every `min` to `max` ms, while in this state. */
  loop(min, max, f) {
    const go = () =>
      this.later(min + Math.random() * (max - min), () => {
        f();
        go();
      });
    go();
  }

  prop(name, value) {
    if (!PROPS[name]) return;
    this.props = { ...this.props, [PROPS[name]]: Number.parseFloat(value) || 0 };
    this.retarget();
  }

  gaze(x, y) {
    this.gx = x;
    this.gy = y;
    this.retarget();
  }

  /** Plays a one-off animation on its .fx or .blinkT, `ms` long. */
  play(selector, frames, ms, ease = "ease-out") {
    if (this.quiet) return;
    const target = { ".fx": "fx", ".blinkT": "blinkT" }[selector];
    if (!target) return;
    this.animations.push({ target, kf: keyframes(frames), start: this.now(), ms, ease: easing(ease) });
    this.onchange();
  }

  /** A reaction: it plays, and it doesn't blink until it's over. */
  react(selector, frames, ms, ease) {
    this.busy = this.now() + ms;
    this.play(selector, frames, ms, ease);
  }

  blink(ms = 210) {
    this.play(".blinkT", BLINK, ms, "ease-in-out");
  }

  /** Where each part is going, for its pose, where it looks and its props. */
  targets() {
    const p = pose(this.posed);
    const iconic = ICONIC.includes(this.posed);
    const shut = SHUT[this.posed];
    const { talk, relax, peek } = this.props;
    const open = shut === undefined ? 1 : shut === "peek" ? peek : shut;
    return {
      "lidT.ty": (this.posed === "loading" ? p.lid - peek * PEEK : p.lid) + relax,
      "lidT.rot": p.tilt,
      "line.o": open,
      "lidB.ty": p.smile - relax * 0.5,
      "head.rot": p.head,
      "eye.o": p.dim,
      "look.x": this.gx,
      "look.y": this.gy + p.restY,
      "talk.k": talk,
      "pupil.s": iconic ? BEHIND_ICON : p.pupil,
      "pupil.o": iconic ? 0 : open,
      "sym.s": iconic ? 1 : 0.5,
      "sym.o": iconic ? 1 : 0,
      "cuts.o": SPINNING.includes(this.posed) ? 1 : 0,
    };
  }

  /** How long `part` takes to change its `kind` (transform or opacity) now: [ms, easing]. */
  timing(part, kind) {
    if (PARTS[part]) return PARTS[part][kind];
    const slow = SLOW[this.posed]?.[part === "line" ? "lidT" : part];
    return slow?.[kind] ?? MOVE[kind];
  }

  /** Sets each part going where it goes now: at once when `instant`, the pupil and icon too when `swap`. */
  retarget(instant = false, swap = false) {
    const now = this.now();
    let moved = false;
    for (const [key, to] of Object.entries(this.targets())) {
      const part = key.slice(0, key.indexOf("."));
      const [ms, ease] = this.timing(part, key.endsWith(".o") ? "opacity" : "transform");
      const at = instant || this.quiet || (swap && (part === "pupil" || part === "sym")) ? 0 : ms;
      moved = this.tweens[key].go(to, now, at, easing(ease)) || moved;
    }
    if (moved) this.onchange();
  }

  /** The angle of the ring's gaps at `now`. */
  angle(now) {
    return this.spinSince === null ? this.spun : this.spun + ((now - this.spinSince) / SPIN_MS) * 360;
  }

  /** The transform an animation gives `target` at `now`, the last one started winning, or null. */
  animated(target, now) {
    this.animations = this.animations.filter((a) => now < a.start + a.ms);
    const a = this.animations.findLast((x) => x.target === target && now >= x.start);
    return a ? sample(a.kf, a.ease((now - a.start) / a.ms)) : null;
  }

  /** Whether frames are needed at `now`: something moves. */
  moving(now = this.now()) {
    if (this.spinSince !== null) return true;
    if (this.animations.some((a) => now < a.start + a.ms)) return true;
    return Object.values(this.tweens).some((t) => t.moving(now));
  }

  /** The face at `now`, as an SVG document drawn in `color` (by default, the color of whoever draws it). */
  svg(now = this.now(), { color = null, viewBox = VIEW_BOX } = {}) {
    const v = (key) => this.tweens[key].value(now);
    const fx = this.animated("fx", now);
    const blink = this.animated("blinkT", now);
    const lidT = `translate(0 ${n(v("lidT.ty"))})${near(v("lidT.rot"), 0) ? "" : ` rotate(${n(v("lidT.rot"))} 0 -66)`}`;
    const blinkT = blink && !near(blink.ty, 0) ? ` transform="translate(0 ${n(blink.ty)})"` : "";
    const lidB = `translate(0 ${n(v("lidB.ty"))})`;
    const cuts = v("cuts.o");
    const ringMask = cuts > 0.005
      ? `<mask id="r" maskUnits="userSpaceOnUse" x="-80" y="-80" width="160" height="160"><rect x="-80" y="-80" width="160" height="160" fill="#fff"/><circle r="56" fill="none" stroke="#000" stroke-width="15" stroke-dasharray="8 27.19" stroke-opacity="${n(cuts)}" transform="rotate(${n(this.angle(now) % 360)})"/></mask>`
      : "";
    const sym = v("sym.o") > 0.005 && this.symbol
      ? `<g transform="scale(${n(v("sym.s"))})" opacity="${n(v("sym.o"))}" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><g transform="scale(2.3) translate(-12 -12)">${ICONS[this.symbol] ?? ICONS.tool}</g></g>`
      : "";
    const pupil = v("pupil.o") > 0.005
      ? `<g transform="translate(${n(v("look.x"))} ${n(v("look.y"))})"><g transform="scale(${n(v("pupil.s"))})" opacity="${n(v("pupil.o"))}"><path fill-rule="evenodd" stroke="none" d="${DOT}"/></g></g>`
      : "";
    const line = v("line.o");
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${color ? ` color="${color}"` : ""}>`,
      `<defs><clipPath id="c"><circle r="64"/></clipPath><clipPath id="l"><circle r="62.5"/></clipPath>`,
      `<mask id="m" maskUnits="userSpaceOnUse" x="-300" y="-300" width="600" height="600"><rect x="-300" y="-300" width="600" height="600" fill="#fff"/>`,
      `<g clip-path="url(#c)"><g transform="${lidT}"><g${blinkT}><path d="${COVER_T}"/></g></g><g transform="${lidB}"><path d="${COVER_B}"/></g></g></mask>`,
      `${ringMask}</defs>`,
      `<g${near(v("head.rot"), 0) ? "" : ` transform="rotate(${n(v("head.rot"))} 0 80)"`}>`,
      `<g${fx ? ` transform="${transform(fx)}"` : ""}>`,
      `<g${near(v("talk.k"), 0) ? "" : ` transform="translate(0 ${n(-5 * v("talk.k"))}) scale(1 ${n(1 - 0.05 * v("talk.k"))})"`}>`,
      `<g opacity="${n(v("eye.o"))}" fill="currentColor" stroke="currentColor">`,
      `<g mask="url(#m)">${pupil}${sym}<circle r="56" fill="none" stroke-width="13"${ringMask ? ' mask="url(#r)"' : ""}/></g>`,
      `<g clip-path="url(#l)" fill="none" stroke-width="13" stroke-linecap="round">`,
      line > 0.005 ? `<g transform="${lidT}"><g${blinkT}><path d="${LINE_T}" opacity="${n(line)}"/></g></g>` : "",
      `<g transform="${lidB}"><path d="${LINE_B}"/></g></g>`,
      `</g></g></g></g></svg>`,
    ].join("");
  }
}

/** An animated transform, as SVG writes it. */
function transform({ tx, ty, sx, sy, r }) {
  const parts = [];
  if (!near(tx, 0) || !near(ty, 0)) parts.push(`translate(${n(tx)} ${n(ty)})`);
  if (!near(r, 0)) parts.push(`rotate(${n(r)})`);
  if (!near(sx, 1) || !near(sy, 1)) parts.push(`scale(${n(sx)} ${n(sy)})`);
  return parts.join(" ") || "translate(0 0)";
}
