// The station's tower, Barad-dûr's way, behind sauron's eye in its block:
// two prongs curving in around the eye, a neck under it, a body in tiers
// down to the block's foot, and fire there, a row of tongues behind the
// tower and a row in front; while sauron thinks, the Eye's beam, turning as
// it looks. All in tints of the block, the block with a little of its ink
// (station.css). What the fire does by state is station.css's
// (data-state): higher or lower, swaying while sauron is busy (never while
// someone talks to it: sauron-voice needs the CPU then), flaring when it's
// called, pulsing while it speaks, catching from the ground once it's awake,
// a tongue licking up now and then at rest. Each tongue, each row and the
// beam are elements of their own, moved by transform and opacity alone, by
// the compositor: the tower itself never moves, and is drawn again only
// when the block or the eye change size.

// The fire at the tower's foot, for a block 400 wide (scaled to its width):
// a row behind the tower and a row in front, each tongue [x, height, half
// width, how far its tip curls to the side].
const BACK = [
  [20, 150, 46, -16],
  [100, 205, 52, 18],
  [190, 170, 50, -18],
  [280, 215, 54, 20],
  [370, 160, 48, 18],
];
const FRONT = [
  [-10, 90, 40, 12],
  [62, 120, 44, -14],
  [148, 100, 42, 14],
  [236, 130, 46, -16],
  [326, 105, 42, 14],
  [410, 95, 40, -12],
];
// How high the fire is, for the block's width.
const FIRE = 0.8;
// How far a tongue goes on under the block's foot: swaying, it never leaves
// a gap there.
const FOOT = 40;
// The beam, from the eye: a little longer than the block is high, 13° to
// each side of its middle.
const BEAM_LENGTH = 1.1;
const BEAM_SPREAD = 13;
// How far the beam turns for each px the eye looks to the side, and at most
// (degrees): it sweeps as the eye searches.
const BEAM_PER_PX = 4;
const BEAM_MOST = 72;
// The states with the beam out.
const BEAMING = ["thinking", "still"];
// The states it sleeps in: from them, awake, the fire catches.
const ASLEEP = ["loading", "offline"];
// The states at rest, when a tongue licks up now and then, every so often (ms).
const RESTING = ["idle", "pleased", "sleepy"];
const LICKS = [2600, 6500];
const LICK = [
  { transform: "none" },
  { transform: "scaleY(1.08) rotate(2deg)", offset: 0.4 },
  { transform: "rotate(-1.5deg)", offset: 0.75 },
  { transform: "none" },
];
// How long the fire takes to catch, its last tongue included.
const IGNITE_MS = 1700;
// The face's drawing (face.js): its viewBox, the eye in it, the almond's half width.
const FACE = { width: 200, height: 212, eyeX: 100, eyeY: 112, almond: 84 };

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * A tongue of fire, its foot's middle at 0,0, `h` high and `w` half wide
 * there, its tip curling `c` to the side (to the left when negative), going
 * FOOT on down.
 */
export function tongue(h, w, c) {
  const s = c >= 0 ? 1 : -1;
  const p = (x, y) => `${r1(x * s)} ${r1(y)}`;
  const cc = Math.abs(c);
  return (
    `M${p(-w, FOOT)}L${p(-w, 0)}C${p(-w * 1.06, -h * 0.4)} ${p(-w * 0.55 + cc * 0.2, -h * 0.72)} ${p(cc, -h)}` +
    `C${p(cc * 0.35 + w * 0.15, -h * 0.8)} ${p(w * 0.95, -h * 0.62)} ${p(w * 0.92, -h * 0.34)}` +
    `C${p(w * 0.9, -h * 0.18)} ${p(w, -h * 0.08)} ${p(w, 0)}L${p(w, FOOT)}Z`
  );
}

/** A smooth way through `points` (Catmull-Rom), as cubic Béziers: "C..." each, from the first. */
function through(points) {
  let d = "";
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d;
}

/**
 * The tower's outline, `e` the eye's half width, the eye at `cx`, `ey`: two
 * prongs curving in around the eye, clear of it, a neck under it, then a
 * body in tiers down past `h`, wider and wider, a small spike on each ledge
 * and a big one at its edge.
 */
export function towerPath(cx, ey, e, h) {
  const right = (dx, y) => [cx + dx, y];
  const left = (dx, y) => [cx - dx, y];
  const inner = (side) => [
    side(0, ey + 0.8 * e),
    side(0.48 * e, ey + 0.74 * e),
    side(0.95 * e, ey + 0.44 * e),
    side(1.15 * e, ey - 0.06 * e),
    side(1.12 * e, ey - 0.62 * e),
    side(0.94 * e, ey - 1.26 * e),
  ];
  const outer = (side) => [
    side(0.94 * e, ey - 1.26 * e),
    side(1.34 * e, ey - 0.72 * e),
    side(1.48 * e, ey - 0.02 * e),
    side(1.28 * e, ey + 0.66 * e),
    side(0.78 * e, ey + 1.06 * e),
    side(0.5 * e, ey + 1.28 * e),
  ];
  const top = ey + 1.28 * e;
  const span = h - top;
  const neck = 0.5 * e;
  // Its tiers: [how far down, half width / the neck's].
  const tiers = [
    [0.16, 1.5],
    [0.4, 2.1],
    [0.64, 2.85],
    [0.86, 3.6],
  ];
  const body = (side) => {
    const points = [side(neck, top + span * 0.02)];
    let wide = neck;
    for (const [at, k] of tiers) {
      const y = top + span * at;
      const w = neck * k;
      points.push(side(wide, y), side(wide + (w - wide) * 0.45, y - 0.16 * e), side(wide + (w - wide) * 0.6, y));
      points.push(side(w + 0.14 * e, y - 0.36 * e), side(w, y + 0.05 * e));
      wide = w;
    }
    points.push(side(wide, h - span * 0.03), side(wide * 1.12, h + 6));
    return points;
  };
  const pt = (p) => `${r1(p[0])} ${r1(p[1])}`;
  const [ri, ro, li, lo] = [inner(right), outer(right), inner(left).reverse(), outer(left).reverse()];
  return (
    `M${pt(ri[0])}${through(ri)}${through(ro)}${body(right)
      .map((p) => `L${pt(p)}`)
      .join("")}` +
    `${body(left)
      .reverse()
      .map((p) => `L${pt(p)}`)
      .join("")}L${pt(lo[0])}${through(lo)}${through(li)}Z`
  );
}

/**
 * Where everything goes in a block `w` by `h` (px), its eye at `cx`, `ey`,
 * `e` its half width: the tower's outline; the beam, its box (its top's
 * middle at the eye) and its outline in it; each tongue of fire, its row
 * (back or front), its box (its foot at the block's), its outline in it,
 * and how it sways: its time, how far into it it starts, and how long it
 * waits to catch.
 */
export function scene({ w, h, cx, ey, e }) {
  const k = w / 400;
  const length = BEAM_LENGTH * h;
  const half = Math.tan((BEAM_SPREAD * Math.PI) / 180) * length;
  const tongues = [
    ...BACK.map((t) => ["back", ...t]),
    ...FRONT.map((t) => ["front", ...t]),
  ].map(([row, x, high, wide, curl], i) => {
    const [tall, hw, c] = [high * FIRE * k, wide * k, curl * FIRE * k];
    const box = Math.max(1.06 * hw, Math.abs(c)) + 2;
    return {
      row,
      left: r1(x * k - box),
      top: r1(h - tall),
      width: r1(2 * box),
      height: r1(tall + FOOT),
      viewBox: `${r1(-box)} ${r1(-tall)} ${r1(2 * box)} ${r1(tall + FOOT)}`,
      d: tongue(tall, hw, c),
      foot: r1(tall),
      dur: `${(1.5 + ((i * 37) % 9) / 10).toFixed(1)}s`,
      delay: `${(-((i * 53) % 11) / 10).toFixed(1)}s`,
      ignite: `${((i % 6) * 0.09).toFixed(2)}s`,
    };
  });
  return {
    tower: towerPath(cx, ey, e, h),
    beam: {
      left: r1(cx - half),
      top: r1(ey),
      width: r1(2 * half),
      height: r1(length),
      d: `M${r1(half)} 0L0 ${r1(length)}L${r1(2 * half)} ${r1(length)}Z`,
    },
    tongues,
  };
}

/** How far the beam turns (degrees) as the eye looks `x` px to the right: its far end that way. */
export function beamAngle(x) {
  return Math.max(-BEAM_MOST, Math.min(BEAM_MOST, -BEAM_PER_PX * x)) || 0;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** An SVG drawing `d` in `viewBox`, stretched to whatever holds it. */
function drawing(viewBox, d, className = null) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("preserveAspectRatio", "none");
  if (className) svg.setAttribute("class", className);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

/**
 * An element of the tower, `className`, at `box` (px), drawing `d` in
 * `viewBox`. Placed through the CSSOM: the skins' pages allow no style
 * attributes (sauron.skin's Content-Security-Policy).
 */
function piece(className, box, viewBox, d) {
  const el = document.createElement("div");
  el.className = className;
  Object.assign(el.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  el.append(drawing(viewBox, d));
  return el;
}

/**
 * The tower in `el` (an element filling sauron's block), around the eye of
 * the face in `avatar` (face.js's), set to a state at a time (the face's),
 * its beam turned as the eye looks (look()).
 */
export class Tower {
  constructor(el, avatar) {
    this.el = el;
    this.avatar = avatar;
    this.quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.state = null;
    this.x = 0;
    this.size = "";
    this.igniting = null;
    new ResizeObserver(() => this.draw()).observe(el);
    new ResizeObserver(() => this.draw()).observe(avatar);
    if (!this.quiet) this.licks();
  }

  /** The face's state: what the fire does (station.css), catching once it's awake. */
  set(state) {
    if (state === this.state) return;
    const woke = ASLEEP.includes(this.state) && !ASLEEP.includes(state);
    this.state = state;
    this.el.dataset.state = state;
    if (BEAMING.includes(state)) this.turn();
    if (woke && !this.quiet) {
      clearTimeout(this.igniting);
      this.el.classList.add("ignite");
      this.igniting = setTimeout(() => this.el.classList.remove("ignite"), IGNITE_MS);
    }
  }

  /** The eye looks `x` px to the right: with the beam out, it turns there. */
  look(x) {
    this.x = x;
    if (BEAMING.includes(this.state)) this.turn();
  }

  turn() {
    this.el.querySelector(".beam")?.style.setProperty("--beam", `${beamAngle(this.x)}deg`);
  }

  /** Draws it again for where the eye is now in its block, when that changed. */
  draw() {
    const face = this.avatar.querySelector(".face");
    if (!face) return;
    const block = this.el.getBoundingClientRect();
    const at = face.getBoundingClientRect();
    if (!block.width || !block.height || !at.width || !at.height) return;
    const scale = Math.min(at.width / FACE.width, at.height / FACE.height);
    const cx = at.left - block.left + at.width / 2 + (FACE.eyeX - FACE.width / 2) * scale;
    const ey = at.top - block.top + (at.height - FACE.height * scale) / 2 + FACE.eyeY * scale;
    const where = { w: r1(block.width), h: r1(block.height), cx: r1(cx), ey: r1(ey), e: r1(FACE.almond * scale) };
    const size = JSON.stringify(where);
    if (size === this.size) return;
    this.size = size;
    const s = scene(where);
    const row = (name) => {
      const el = document.createElement("div");
      el.className = `row ${name}`;
      for (const t of s.tongues.filter((t) => t.row === name)) {
        const tongue = piece("tongue", t, t.viewBox, t.d);
        tongue.style.transformOrigin = `50% ${t.foot}px`;
        tongue.style.setProperty("--dur", t.dur);
        tongue.style.setProperty("--delay", t.delay);
        tongue.style.setProperty("--ignite", t.ignite);
        el.append(tongue);
      }
      return el;
    };
    this.el.replaceChildren(
      row("back"),
      piece("beam", s.beam, `0 0 ${s.beam.width} ${s.beam.height}`, s.beam.d),
      drawing(`0 0 ${where.w} ${where.h}`, s.tower, "body"),
      row("front"),
    );
    if (BEAMING.includes(this.state)) this.turn();
  }

  /** At rest, a tongue licks up now and then. */
  licks() {
    setTimeout(
      () => {
        const all = this.el.querySelectorAll(".tongue");
        if (RESTING.includes(this.state) && all.length) {
          const one = all[Math.floor(Math.random() * all.length)];
          one.animate(LICK, { duration: 1100, easing: "ease-in-out", composite: "add" });
        }
        this.licks();
      },
      LICKS[0] + Math.random() * (LICKS[1] - LICKS[0]),
    );
  }
}
