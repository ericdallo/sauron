// sauron's face in a page: an eye, an almond with a slit for a pupil, and
// soft, arched lids, on its block of color. Each of its states is a pose of
// the same parts (face.css); this draws it once, makes it do what it does in
// each state (moves.js, shared with the desktop's eye), and plays what goes
// on the way from one to the next (view.js says which). Only transform and
// opacity move: at rest, short things now and then (blinks, glances); loops
// only while something happens. With reduced motion, only its pose changes.

import { ICONS } from "./icons.js";
import { act, BLINK, blinking, GAZE, MOVES, rand, SWAP_MS } from "./moves.js";
import { reaction } from "./view.js";

/** The eye's almond, its outline's middle: 84 half wide, 40.5 half high, its outline 13 wide. */
export const ALMOND = "M-84 0C-52-54 52-54 84 0C52 54-52 54-84 0Z";
/** The pupil, a slit, clipped to the almond. */
export const SLIT = "M0-38C12-15 12 15 0 38C-12 15-12-15 0-38Z";
/**
 * The lids' covers and lines, open: the upper one's line arched 51 over
 * the eye's middle (the almond's outline ends 47 over it), the lower one's
 * 50 under it.
 */
export const COVER_T = "M-100 -260H100V-22Q0 -80 -100 -22Z";
export const COVER_B = "M-100 280H100V74Q0 26 -100 74Z";
export const LINE_T = "M-100 -22Q0 -80 100 -22";
export const LINE_B = "M-100 74Q0 26 100 74";

/**
 * The almond, `by` out of its outline's middle, its tips round as its
 * outline's are: what its lids are clipped to, just past its outline's edge
 * (6.5 out) for their covers (no hairline of the outline shows by them),
 * just short of it for their lines (none sticks out of it). Each half is
 * three cubics, from points of the true curve to the next, along it.
 */
function around(by) {
  // Its upper half at t: ALMOND's first cubic, out along its normal.
  const at = (t) => {
    const u = 1 - t;
    const [x, y] = [-84 * u ** 3 - 156 * u * u * t + 156 * u * t * t + 84 * t ** 3, -162 * u * t];
    const [dx, dy] = [96 * u * u + 624 * u * t + 96 * t * t, -162 * (u - t)];
    const l = Math.hypot(dx, dy);
    return [x + (dy / l) * by, y - (dx / l) * by];
  };
  // Which way, and how fast, it goes at t.
  const along = (t) => {
    const [from, to] = [Math.max(0, t - 1e-5), Math.min(1, t + 1e-5)];
    const [a, b] = [at(from), at(to)];
    return [(b[0] - a[0]) / (to - from), (b[1] - a[1]) / (to - from)];
  };
  const pt = ([x, y], flip = 1) => `${Math.round(x * 10) / 10} ${Math.round(y * flip * 10) / 10}`;
  const cubics = [0, 1, 2].map((i) => {
    const [ta, tb] = [i / 3, (i + 1) / 3];
    const [a, b, da, db] = [at(ta), at(tb), along(ta), along(tb)];
    const k = (tb - ta) / 3;
    return { a, b, c1: [a[0] + da[0] * k, a[1] + da[1] * k], c2: [b[0] - db[0] * k, b[1] - db[1] * k] };
  });
  const upper = cubics.map((c) => `C${pt(c.c1)} ${pt(c.c2)} ${pt(c.b)}`).join("");
  // The lower half, the upper one upside down, from its right tip back.
  const lower = [...cubics]
    .reverse()
    .map((c) => `C${pt(c.c2, -1)} ${pt(c.c1, -1)} ${pt(c.a, -1)}`)
    .join("");
  return `M${pt(at(0))}${upper}A${by} ${by} 0 0 1 ${pt(at(1), -1)}${lower}A${by} ${by} 0 0 1 ${pt(at(0))}Z`;
}

/** What the lids' covers are clipped to, and their lines. */
export const PAST_EDGE = around(9);
export const EDGE = around(6.2);

// viewBox -100 -112 200 212, the eye at 0,0: a ring going out from it when
// someone's needed (past the viewBox), the almond, filled with the block's
// color (nothing behind it shows through), its slit (clipped to it), an
// icon in its place, and two lids, each an outer group posed by state and an
// inner one for blinks. Their covers, of the block's color too, hide the
// almond's outline where they're down, and their lines don't stick out of
// it. One on the page: fixed ids.
const SVG = `<svg class="face" viewBox="-100 -112 200 212">
  <defs>
    <clipPath id="face-in"><path d="${ALMOND}"/></clipPath>
    <clipPath id="face-past"><path d="${PAST_EDGE}"/></clipPath>
    <clipPath id="face-edge"><path d="${EDGE}"/></clipPath>
  </defs>
  <circle class="halo" r="112"/>
  <g class="head"><g class="fx"><g class="talk"><g class="eye">
    <path class="iris" d="${ALMOND}"/>
    <g clip-path="url(#face-in)"><g class="look"><g class="pupil"><path class="dot" d="${SLIT}"/></g></g></g>
    <g class="sym"><g transform="scale(2.1) translate(-12 -12)"></g></g>
    <path class="ring" d="${ALMOND}"/>
    <g clip-path="url(#face-past)">
      <g class="lidT"><g class="blinkT"><path class="cover" d="${COVER_T}"/></g></g>
      <g class="lidB"><path class="cover" d="${COVER_B}"/></g>
    </g>
    <g clip-path="url(#face-edge)">
      <g class="lidT"><g class="blinkT"><path class="line" d="${LINE_T}"/></g></g>
      <g class="lidB"><path class="line" d="${LINE_B}"/></g>
    </g>
  </g></g></g></g>
</svg>`;

/** sauron's face, drawn in `slot`, set to a state at a time; `ongaze(x, y)` hears where it looks. */
export class Face {
  constructor(slot, { ongaze = () => {} } = {}) {
    slot.innerHTML = SVG;
    this.svg = slot.querySelector("svg");
    this.ongaze = ongaze;
    this.quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.timers = [];
    this.state = null;
    this.icon = null;
    // How far it looks to the right, at who talks to sauron (px).
    this.look = 0;
    // Until when a reaction plays (performance.now()): no blinks meanwhile.
    this.busy = 0;
    if (!this.quiet) this.blinks();
  }

  /**
   * Goes to `state` (view.js's face()), its pupil turned into `icon` if any,
   * looking `look` px to the right (at who talks to sauron), with what plays
   * on the way. The pupil and an icon swap behind a blink.
   */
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

  /** Touched: a quick squash, before sauron does what that asks. */
  poke() {
    MOVES.poke(this);
  }

  /** Its state's pose, and what it does there. `swap`: the pupil and the icon change at once. */
  pose(swap) {
    if (swap) this.svg.classList.add("swap");
    if (this.icon) this.svg.querySelector(".sym g").innerHTML = ICONS[this.icon] ?? ICONS.tool;
    this.svg.dataset.state = this.state;
    act(this, this.state);
    if (swap) {
      // Its styles worked out now, without transitions; then they're back.
      void getComputedStyle(this.svg.querySelector(".pupil")).opacity;
      this.svg.classList.remove("swap");
    }
  }

  /** Stops what the last state was doing: it settles back. */
  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    for (const prop of ["--talk", "--relax", "--peek"]) this.svg.style.removeProperty(prop);
  }

  /** Calls `f` in `ms`, unless the state changed by then. */
  later(ms, f) {
    if (!this.quiet) this.timers.push(setTimeout(f, ms));
  }

  /** Calls `f` every `min` to `max` ms, while in this state. */
  loop(min, max, f) {
    const go = () =>
      this.later(rand(min, max), () => {
        f();
        go();
      });
    go();
  }

  prop(name, value) {
    this.svg.style.setProperty(name, value);
  }

  gaze(x, y) {
    this.prop("--gx", `${x}px`);
    this.prop("--gy", `${y}px`);
    this.ongaze(x, y);
  }

  /** Plays a one-off animation on what `selector` finds, `ms` long. */
  play(selector, frames, ms, easing = "ease-out") {
    if (this.quiet) return;
    for (const el of this.svg.querySelectorAll(selector)) el.animate(frames, { duration: ms, easing });
  }

  /** A reaction: it plays, and it doesn't blink until it's over. */
  react(selector, frames, ms, easing) {
    this.busy = performance.now() + ms;
    this.play(selector, frames, ms, easing);
  }

  blink(ms = 210) {
    this.play(".blinkT", BLINK, ms, "ease-in-out");
  }

  /** Blinks now and then, as its state does, but while a reaction plays. */
  blinks() {
    blinking(
      this,
      (ms, f) => setTimeout(f, ms),
      () => performance.now(),
    );
  }
}
