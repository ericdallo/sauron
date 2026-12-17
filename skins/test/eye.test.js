import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { easing, Eye, keyframes, parseTransform, sample } from "../desktop/eye.js";
import { SLIT } from "../shared/face.js";
import { BLINK, CLOSED } from "../shared/moves.js";

/** A clock whose timers run as it's moved on. */
function clock() {
  let t = 1000;
  let timers = [];
  let id = 0;
  return {
    now: () => t,
    after(ms, f) {
      timers.push({ at: t + ms, f, id: ++id });
      return id;
    },
    cancel(i) {
      timers = timers.filter((x) => x.id !== i);
    },
    pending: () => timers.length,
    advance(ms) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        if (!timers.length || timers[0].at > end) break;
        const next = timers.shift();
        t = next.at;
        next.f();
      }
      t = end;
    },
  };
}

/** Whether `svg`'s tags close as they open. */
function wellFormed(svg) {
  const open = [];
  for (const [, close, name, self] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    if (self) continue;
    if (!close) open.push(name);
    else if (open.pop() !== name) return false;
  }
  return open.length === 0;
}

describe("easing", () => {
  it("is CSS's", () => {
    for (const name of ["linear", "ease", "ease-in", "ease-out", "ease-in-out", "cubic-bezier(0.3, 1.2, 0.5, 1)"]) {
      assert.equal(easing(name)(0), 0, name);
      assert.equal(easing(name)(1), 1, name);
    }
    assert.equal(easing("linear")(0.3), 0.3);
    assert.ok(Math.abs(easing("ease")(0.5) - 0.8024) < 0.001);
    assert.ok(Math.abs(easing("ease-in-out")(0.5) - 0.5) < 0.001);
    // The face's bounce goes a little past where it goes.
    const bounce = easing("cubic-bezier(0.3, 1.2, 0.5, 1)");
    assert.ok([0.5, 0.6, 0.7, 0.8].some((p) => bounce(p) > 1));
  });
});

describe("transforms and keyframes", () => {
  it("reads moves.js's transforms", () => {
    assert.deepEqual(parseTransform("translateY(130px)"), { tx: 0, ty: 130, sx: 1, sy: 1, r: 0 });
    assert.deepEqual(parseTransform("translate(-7px, 3px) scale(1.07, 0.86)"), { tx: -7, ty: 3, sx: 1.07, sy: 0.86, r: 0 });
    assert.deepEqual(parseTransform("scale(0.92)"), { tx: 0, ty: 0, sx: 0.92, sy: 0.92, r: 0 });
    assert.deepEqual(parseTransform("rotate(-8deg)"), { tx: 0, ty: 0, sx: 1, sy: 1, r: -8 });
  });

  it("spaces out the offsets missing, as the Web Animations API does", () => {
    assert.deepEqual(
      keyframes(BLINK).map((k) => k.at),
      [0, 0.45, 1],
    );
    const frames = [{ transform: "scale(1)" }, { transform: "scale(2)" }, { transform: "scale(3)" }, { transform: "scale(4)", offset: 0.9 }, { transform: "scale(1)" }];
    assert.deepEqual(
      keyframes(frames).map((k) => Number(k.at.toFixed(2))),
      [0, 0.3, 0.6, 0.9, 1],
    );
  });

  it("samples between keyframes", () => {
    const kf = keyframes(BLINK);
    assert.equal(sample(kf, 0).ty, 0);
    assert.equal(sample(kf, 0.45).ty, CLOSED);
    assert.equal(sample(kf, 1).ty, 0);
    assert.ok(Math.abs(sample(kf, 0.225).ty - CLOSED / 2) < 0.001);
  });
});

describe("Eye", () => {
  it("goes to a state's pose as face.css does, and stops moving there", () => {
    const c = clock();
    const eye = new Eye({ ...c, quiet: false });
    eye.set("offline");
    assert.ok(eye.moving(c.now()));
    c.advance(1300);
    const svg = eye.svg();
    assert.ok(wellFormed(svg), svg);
    // Its upper lid halfway, its pupil and the lid's line gone, dimmed.
    assert.match(svg, /<g transform="translate\(0 46\)">/);
    assert.ok(!svg.includes(SLIT));
    assert.match(svg, /opacity="0.55"/);
    assert.equal(eye.moving(c.now()), false);
  });

  it("searches from side to side while it thinks, slowly, as face.css has it", () => {
    const c = clock();
    const eye = new Eye({ ...c });
    eye.set("thinking");
    const x = () => Number(/<g transform="translate\(([-\d.]+) [-\d.]+\)"><g transform="scale/.exec(eye.svg())[1]);
    c.advance(360);
    // Elsewhere it would be there by now (360 ms): thinking, it takes 1.3 s.
    assert.ok(x() > 0 && x() < 10, `on its way: ${x()}`);
    c.advance(1000);
    assert.equal(x(), 17);
    c.advance(2400);
    assert.ok(x() < 17, "and back the other way");
  });

  it("opens and closes its slit while it speaks, and swells", () => {
    const eye = new Eye({ ...clock(), quiet: true });
    eye.set("awake");
    // As wide as its pose says when it doesn't speak.
    assert.ok(Math.abs(eye.targets()["pupil.sx"] - 1.3 * 1.3) < 1e-9);
    assert.equal(eye.targets()["talk.k"], 0);
    eye.set("speaking");
    eye.prop("--talk", "1");
    assert.ok(Math.abs(eye.targets()["pupil.sx"] - 0.82) < 1e-9);
    assert.equal(eye.targets()["talk.k"], 1);
    assert.match(eye.svg(), /<g transform="scale\(1\.0\d*\)"><g opacity/);
    eye.prop("--talk", "0");
    assert.ok(Math.abs(eye.targets()["pupil.sx"] - 1.12) < 1e-9);
  });

  it("swaps its pupil for an icon behind a blink", () => {
    const c = clock();
    const eye = new Eye({ ...c });
    eye.set("thinking");
    c.advance(1000);
    eye.set("tool", "shell");
    c.advance(60);
    assert.doesNotMatch(eye.svg(), /<rect x="3" y="5"/, "not yet: its lid is coming down");
    c.advance(200);
    const svg = eye.svg();
    assert.match(svg, /<rect x="3" y="5"/);
    assert.ok(!svg.includes(SLIT), "and its pupil is gone at once");
  });

  it("says when it starts moving, for frames to be drawn", () => {
    const c = clock();
    let changes = 0;
    const eye = new Eye({ ...c, onchange: () => changes++ });
    const before = changes;
    eye.set("hearing");
    assert.ok(changes > before);
    c.advance(1000);
    assert.equal(eye.moving(c.now()), false);
    const again = changes;
    eye.blink();
    assert.ok(changes > again);
    assert.ok(eye.moving(c.now()));
  });

  it("stops what a state was doing when it changes", () => {
    const c = clock();
    const eye = new Eye({ ...c });
    eye.set("speaking");
    c.advance(500);
    assert.ok(eye.timers.length > 0);
    eye.set("idle");
    // Speaking's swell settles.
    c.advance(400);
    assert.doesNotMatch(eye.svg(), /<g transform="scale\(1\.0\d*\)"><g opacity/);
    assert.equal(eye.props.talk, null);
  });

  it("without motion, takes its pose at once, and does nothing else", () => {
    const c = clock();
    const eye = new Eye({ ...c, quiet: true });
    eye.set("error");
    assert.equal(eye.moving(c.now()), false);
    assert.equal(c.pending(), 0);
    assert.match(eye.svg(), /rotate\(-12 0 -51\)/);
  });

  it("is drawn in its text's color, or one given", () => {
    const eye = new Eye({ ...clock(), quiet: true });
    eye.set("idle");
    assert.match(eye.svg(), /fill="currentColor" stroke="currentColor"/);
    assert.match(eye.svg(undefined, { color: "#50fa7b" }), /^<svg [^>]*color="#50fa7b"/);
  });

  it("sleeps on the bar as the plugin draws it without the app (its OFFLINE frame)", () => {
    const c = readFileSync(new URL("../desktop/waybar/sauron.c", import.meta.url), "utf8");
    const literal = /static const char OFFLINE\[\] =([\s\S]*?);\n/.exec(c)[1];
    const offline = [...literal.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, s]) => s.replace(/\\(.)/g, "$1")).join("");
    const eye = new Eye({ ...clock(), quiet: true });
    eye.set("offline");
    assert.equal(offline, eye.svg(0), "redo sauron.c's OFFLINE from eye.js's offline pose");
  });
});
