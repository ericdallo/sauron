import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { beamAngle, scene, tongue, towerPath } from "../station/tower.js";

/** The points of path `d`, its anchors and control points alike, as [x, y]. */
function points(d) {
  const numbers = d.match(/-?[\d.]+/g).map(Number);
  return numbers.flatMap((n, i) => (i % 2 ? [] : [[n, numbers[i + 1]]]));
}

// A station's block, 1280x800, its eye where the face puts it.
const BLOCK = { w: 384, h: 800, cx: 192, ey: 345, e: 77 };

describe("the tower", () => {
  it("stands around the eye, clear of it, and on down past the block's foot", () => {
    const d = towerPath(BLOCK.cx, BLOCK.ey, BLOCK.e, BLOCK.h);
    assert.match(d, /^M[^Z]+Z$/);
    const all = points(d);
    // Outside the almond, a little bigger: 91 by 47 for an almond 84 wide (face.js).
    for (const [x, y] of all) {
      const far = ((x - BLOCK.cx) / (BLOCK.e * (91 / 84))) ** 2 + ((y - BLOCK.ey) / (BLOCK.e * (47 / 84))) ** 2;
      assert.ok(far > 1, `${x},${y} is on the eye`);
    }
    // Its prongs rise over the eye, and its foot is under the block's.
    assert.ok(Math.min(...all.map(([, y]) => y)) < BLOCK.ey - BLOCK.e);
    assert.ok(Math.max(...all.map(([, y]) => y)) > BLOCK.h);
  });

  it("is the same on both sides", () => {
    const all = points(towerPath(BLOCK.cx, BLOCK.ey, BLOCK.e, BLOCK.h));
    for (const [x, y] of all) {
      assert.ok(
        all.some(([x2, y2]) => Math.abs(x2 - (2 * BLOCK.cx - x)) < 0.15 && Math.abs(y2 - y) < 0.15),
        `${x},${y} has no twin`,
      );
    }
  });
});

describe("its fire", () => {
  it("has a row behind the tower and a row in front, each tongue's foot at the block's", () => {
    const { tongues } = scene(BLOCK);
    assert.equal(tongues.filter((t) => t.row === "back").length, 5);
    assert.equal(tongues.filter((t) => t.row === "front").length, 6);
    for (const t of tongues) {
      assert.ok(Math.abs(t.top + t.foot - BLOCK.h) < 0.11, "its foot at the block's");
      assert.ok(t.height > t.foot, "and on under it");
      assert.ok(t.foot > 40 && t.foot < BLOCK.h / 4, `${t.foot} high`);
      assert.equal(t.viewBox.split(" ").length, 4);
    }
    // Spread across the block's width.
    const middles = tongues.map((t) => t.left + t.width / 2);
    assert.ok(Math.min(...middles) <= 0 && Math.max(...middles) >= BLOCK.w);
  });

  it("curls its tongues either way", () => {
    const right = points(tongue(100, 40, 20));
    const left = points(tongue(100, 40, -20));
    assert.deepEqual(
      left.map(([x, y]) => [Math.abs(x), y]),
      right.map(([x, y]) => [Math.abs(x), y]),
    );
    // Its tip, the highest point, to the side it curls to.
    const tip = (ps) => ps.reduce((a, b) => (b[1] < a[1] ? b : a));
    assert.deepEqual(tip(right), [20, -100]);
    assert.deepEqual(tip(left), [-20, -100]);
  });
});

describe("its beam", () => {
  it("comes out of the eye", () => {
    const { beam } = scene(BLOCK);
    assert.ok(Math.abs(beam.left + beam.width / 2 - BLOCK.cx) < 0.11);
    assert.equal(beam.top, BLOCK.ey);
    assert.ok(beam.height > BLOCK.h);
  });

  it("turns as the eye looks, its far end the same way, so far", () => {
    assert.equal(beamAngle(0), 0);
    assert.ok(beamAngle(17) < 0, "rotate() turns its far end left when positive");
    assert.equal(beamAngle(-17), 68);
    assert.equal(beamAngle(40), -72);
  });
});
