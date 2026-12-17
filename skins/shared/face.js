// sauron's face in a page: Lid, a ring with a pupil and soft, arched lids, on
// its block of color. Each of its states is a pose of the same parts
// (face.css); this draws it once, makes it do what it does in each state
// (moves.js, shared with the desktop's eye), and plays what goes on the way
// from one to the next (view.js says which). Only transform and opacity
// move: at rest, short things now and then (blinks, glances); loops only
// while something happens. With reduced motion, only its pose changes.

import { ICONS } from "./icons.js";
import { act, BLINK, blinking, GAZE, MOVES, rand, SWAP_MS } from "./moves.js";
import { reaction } from "./view.js";

// viewBox -100 -112 200 212, the eye at 0,0: a ring and the cuts that turn on
// it, a pupil with its glint, an icon in its place, and two lids, each an
// outer group posed by state and an inner one for blinks. Their covers, of
// the block's color, are clipped a little past the ring (no hint of it shows
// above them), their lines right at it. One on the page: fixed ids.
const SVG = `<svg class="face" viewBox="-100 -112 200 212">
  <defs><clipPath id="face-cover"><circle r="64"/></clipPath><clipPath id="face-line"><circle r="62.5"/></clipPath></defs>
  <g class="head"><g class="fx"><g class="talk"><g class="eye">
    <g class="look"><g class="pupil"><circle class="dot" r="23"/><circle class="glint" cx="9" cy="-9" r="7"/></g></g>
    <g class="sym"><g transform="scale(2.3) translate(-12 -12)"></g></g>
    <circle class="ring" r="56"/><circle class="cuts" r="56"/>
    <g clip-path="url(#face-cover)">
      <g class="lidT"><g class="blinkT"><path class="cover" d="M-90 -260H90V-36Q0 -96 -90 -36Z"/></g></g>
      <g class="lidB"><path class="cover" d="M-90 280H90V100Q0 30 -90 100Z"/></g>
    </g>
    <g clip-path="url(#face-line)">
      <g class="lidT"><g class="blinkT"><path class="line" d="M-90 -36Q0 -96 90 -36"/></g></g>
      <g class="lidB"><path class="line" d="M-90 100Q0 30 90 100"/></g>
    </g>
  </g></g></g></g>
</svg>`;

/** sauron's face, drawn in `slot`, set to a state at a time. */
export class Face {
  constructor(slot) {
    slot.innerHTML = SVG;
    this.svg = slot.querySelector("svg");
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
