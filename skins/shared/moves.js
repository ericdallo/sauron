// What sauron's face does besides its pose, for every face drawing it: in a
// page (face.js: CSS transitions and the Web Animations API) and on a
// desktop's bar (../desktop/eye.js: frames of SVG). Each face has the same
// small interface: gaze(x, y), prop(name, value) for --talk, --relax and
// --peek, later(ms, f) and loop(min, max, f), which stop when its state
// changes, play(selector, frames, ms, easing) and react(...) on its .blinkT
// (the upper lid, blinking) and .fx (the whole eye), and in a page its .halo
// (a ring calling someone: the bar has none), blink(ms), and state, look,
// quiet and busy. At rest, short things now and then (blinks, glances);
// loops only while something happens.

// How far down the upper lid goes to close the eye, whatever its pose.
export const CLOSED = 100;
// When, in a 260 ms blink, the pupil is out of sight: it swaps with an icon
// then.
export const SWAP_MS = 125;

// The upper lid going down and back.
export const BLINK = [
  { transform: "translateY(0)" },
  { transform: `translateY(${CLOSED}px)`, offset: 0.45 },
  { transform: "translateY(0)" },
];

export const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

// How it blinks by state: every so often (ms), how long a blink takes (ms),
// how often twice in a row. It doesn't in the others: it's busy (a tool,
// speaking), dozing, its eye is closed, or something else.
export const BLINKS = {
  idle: { every: [2400, 6500], ms: 210, twice: 0.25 },
  pleased: { every: [2400, 6500], ms: 210, twice: 0.25 },
  sleepy: { every: [5000, 10000], ms: 400, twice: 0.1 },
  hearing: { every: [2400, 6500], ms: 210, twice: 0.25 },
  awake: { every: [2400, 6500], ms: 210, twice: 0.25 },
  asked: { every: [2400, 6500], ms: 210, twice: 0.25 },
  following: { every: [2400, 6500], ms: 210, twice: 0.25 },
  thinking: { every: [2400, 6500], ms: 210, twice: 0.25 },
  still: { every: [2000, 4500], ms: 240, twice: 0.3 },
  writing: { every: [3000, 7000], ms: 210, twice: 0.1 },
  deaf: { every: [1800, 4200], ms: 190, twice: 0.4 },
  login: { every: [2400, 6500], ms: 210, twice: 0.25 },
  muted: { every: [4000, 9000], ms: 300, twice: 0.1 },
};

// Where it looks by state, [x, y]; straight ahead in the others.
export const GAZE = {
  hearing: [0, -2],
  awake: [0, -3],
  asked: [5, -4],
  following: [0, -3],
  pleased: [0, -4],
  error: [-4, 10],
  loading: [0, 4],
  offline: [0, 8],
};

/**
 * Blinks now and then, as its state does (BLINKS), but while a reaction
 * plays (face.busy), for good: `after(ms, f)` calls `f` in `ms`, `now()`
 * tells the time face.busy is in.
 */
export function blinking(face, after, now) {
  const [min, max] = BLINKS[face.state]?.every ?? [2400, 6500];
  after(rand(min, max), () => {
    const how = BLINKS[face.state];
    if (how && now() > face.busy) {
      face.blink(how.ms);
      if (Math.random() < how.twice) after(how.ms + 90, () => face.blink(how.ms));
    }
    blinking(face, after, now);
  });
}

/** What it does in `state`, besides its pose: it looks where it does, and at who talks to sauron. */
export function act(face, state) {
  const [x, y] = GAZE[state] ?? [0, 0];
  face.gaze(x + face.look, y);
  if (face.quiet) return;
  switch (state) {
    case "idle":
      face.loop(3000, 7500, () => glance(face, 13));
      face.loop(7000, 13000, () => relax(face, 12));
      break;
    case "sleepy":
      face.loop(8000, 15000, () => glance(face, 8));
      face.loop(9000, 16000, () => relax(face, 14));
      break;
    case "dozing":
      face.loop(6000, 12000, () => MOVES["nod-off"](face));
      break;
    case "deaf":
      face.loop(3500, 7000, () => glance(face, 14));
      call(face);
      break;
    case "no-mic":
    case "login":
      call(face);
      break;
    case "thinking":
      sway(face, 17, -6, 1500, 2300);
      break;
    case "still":
      sway(face, 20, -8, 2000, 2900);
      break;
    case "writing":
      write(face);
      break;
    case "speaking":
      talk(face);
      break;
    case "loading":
      peeks(face);
      break;
    case "ringing":
      jingle(face);
      face.loop(1500, 2000, () => jingle(face));
      break;
  }
}

/** A timer going off: it shakes like an alarm clock, a ring going out. */
function jingle(face) {
  face.react(".fx", JINGLE, 640);
  face.play(".halo", HALO, 1200);
}

/** Someone's needed: a ring goes out from the eye now and then, calling them. */
function call(face) {
  const ring = () => face.play(".halo", HALO, 1800);
  face.later(400, ring);
  face.loop(3000, 4500, ring);
}

/** Looks somewhere for a moment, `d` away, then back. */
function glance(face, d) {
  const [x, y] = pick([
    [-d, 0],
    [d, 0],
    [-d, -d / 2],
    [d, d / 3],
    [0, -d / 2],
  ]);
  face.gaze(x, y);
  face.later(rand(700, 1700), () => face.gaze(0, 0));
}

/** Searches from one side to the other, again and again: slowly, as its state makes it look (face.css). */
function sway(face, x, y, min, max) {
  let side = 1;
  face.gaze(x, y);
  face.loop(min, max, () => {
    side = -side;
    face.gaze(side * x, y);
  });
}

/** Resting, its lid sinks `px` for a while. */
function relax(face, px) {
  face.prop("--relax", `${px}px`);
  face.later(rand(1200, 2200), () => face.prop("--relax", "0px"));
}

/** Writing: it reads what it writes, at its right, a line at a time. */
function write(face) {
  let i = 0;
  const step = () => {
    face.gaze(10 + (i % 3) * 7, -2 + (Math.floor(i / 3) % 3) * 5);
    i++;
  };
  step();
  face.loop(380, 560, step);
}

/** Speaking: --talk keeps changing, and the eye swells with it, its slit opening and closing. */
function talk(face) {
  const go = () => face.prop("--talk", rand(0, 1).toFixed(2));
  go();
  face.loop(110, 170, go);
}

/** Waking up: asleep, it opens its eye for a moment now and then. */
function peeks(face) {
  const peek = () => {
    face.prop("--peek", "1");
    face.later(rand(1000, 1600), () => face.prop("--peek", "0"));
  };
  face.later(700, peek);
  face.loop(3000, 4600, peek);
}

// Dozing: its lid sinks slowly, its head with it, until it catches itself.
const SINK = [
  { transform: "translateY(0)", easing: "ease-in" },
  { transform: "translateY(20px)", offset: 0.8, easing: "cubic-bezier(0.3, 1.4, 0.5, 1)" },
  { transform: "translateY(0)" },
];
const DIP = [
  { transform: "translateY(0)", easing: "ease-in" },
  { transform: "translateY(3.5px)", offset: 0.8, easing: "cubic-bezier(0.3, 1.4, 0.5, 1)" },
  { transform: "translateY(0)" },
];
// Called: a quick squash and stretch.
const POP = [
  { transform: "scale(1)" },
  { transform: "scale(1.06, 0.9)", offset: 0.22 },
  { transform: "scale(0.97, 1.06)", offset: 0.55 },
  { transform: "scale(1)" },
];
// Something failed: it flinches. Its moves are small: it sits on a tower.
const FLINCH = [
  { transform: "translate(0, 0) scale(1, 1)" },
  { transform: "translate(-3.5px, 1.5px) scale(1.07, 0.86)", offset: 0.18 },
  { transform: "translate(3px, 0) scale(0.97, 1.03)", offset: 0.4 },
  { transform: "translate(-2px, 0) scale(1, 1)", offset: 0.6 },
  { transform: "translate(1px, 0) scale(1, 1)", offset: 0.8 },
  { transform: "translate(0, 0) scale(1, 1)" },
];
// It went well: a little hop.
const HOP = [
  { transform: "translateY(0) scale(1, 1)" },
  { transform: "translateY(1.5px) scale(1.05, 0.93)", offset: 0.16 },
  { transform: "translateY(-5.5px) scale(0.97, 1.04)", offset: 0.46 },
  { transform: "translateY(1px) scale(1.03, 0.97)", offset: 0.76 },
  { transform: "translateY(0) scale(1, 1)" },
];
// A timer going off: it shakes like an alarm clock.
const JINGLE = [
  { transform: "rotate(0deg)" },
  { transform: "rotate(-8deg)", offset: 0.12 },
  { transform: "rotate(7deg)", offset: 0.3 },
  { transform: "rotate(-6deg)", offset: 0.48 },
  { transform: "rotate(4deg)", offset: 0.66 },
  { transform: "rotate(-2deg)", offset: 0.84 },
  { transform: "rotate(0deg)" },
];
// Touched: pressed in, and back.
const POKE = [
  { transform: "scale(1)" },
  { transform: "scale(0.92)", offset: 0.3 },
  { transform: "scale(1)" },
];
// Got it: a nod.
const NOD = [
  { transform: "translateY(0)" },
  { transform: "translateY(4.5px)", offset: 0.4 },
  { transform: "translateY(-1px)", offset: 0.75 },
  { transform: "translateY(0)" },
];
// Someone's needed: a ring goes out from the eye, fading.
const HALO = [
  { transform: "scale(0.84)", opacity: 0.75 },
  { transform: "scale(1.12)", opacity: 0 },
];
// Back: it tries to open its eye, gives up, then opens it (the upper lid, from
// closed).
const WAKE = [
  { transform: `translateY(${CLOSED}px)` },
  { transform: `translateY(${CLOSED}px)`, offset: 0.25 },
  { transform: `translateY(${CLOSED * 0.45}px)`, offset: 0.45 },
  { transform: `translateY(${CLOSED * 0.85}px)`, offset: 0.58 },
  { transform: `translateY(${CLOSED * 0.85}px)`, offset: 0.7 },
  { transform: "translateY(0)" },
];

// What plays on the way to a state (view.js's reaction()), nodding off while
// it dozes, a look at the clock (up and right) on the hour, and a squash when
// touched.
export const MOVES = {
  poke: (face) => face.react(".fx", POKE, 240),
  pop: (face) => face.react(".fx", POP, 460),
  flinch: (face) => face.react(".fx", FLINCH, 480),
  hop: (face) => face.react(".fx", HOP, 560),
  nod: (face) => face.react(".fx", NOD, 520, "ease-in-out"),
  wake: (face) => face.react(".blinkT", WAKE, 1700, "ease-in-out"),
  "never-mind": (face) => {
    face.react(".blinkT", BLINK, 420, "ease-in-out");
    face.gaze(-12, 7);
    face.later(1000, () => face.gaze(0, 0));
  },
  "nod-off": (face) => {
    face.react(".blinkT", SINK, 2600, "linear");
    face.play(".fx", DIP, 2600, "linear");
  },
  clock: (face) => {
    face.gaze(17, -15);
    face.later(1400, () => face.gaze(0, 0));
  },
};
