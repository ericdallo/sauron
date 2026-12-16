import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { BEHIND_ICON, ICONIC, MOVE, PARTS, PEEK, POSES, SHUT, SLOW, SPIN_MS, SPINNING } from "../shared/poses.js";

// face.css's rules, as [selectors, {property: value}], but its keyframes.
const css = readFileSync(new URL("../shared/face.css", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
  .replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => [
  selectors.split(",").map((s) => s.trim()),
  Object.fromEntries(
    body
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]),
  ),
]);

/** The states whose `part` (a selector after the state's, or "" for the face itself) a rule gives `property`, with its values. */
function byState(part, property) {
  const found = {};
  for (const [selectors, decls] of rules) {
    if (!(property in decls)) continue;
    for (const s of selectors) {
      const m = s.match(/^\.face\[data-state="([a-z-]+)"\](.*)$/);
      if (m && m[2].trim() === part) found[m[1]] = decls[property];
    }
  }
  return found;
}

const NAMES = { "--lid": "lid", "--tilt": "tilt", "--smile": "smile", "--pupil": "pupil", "--head": "head", "--rest-y": "restY", "--dim": "dim" };

describe("poses.js", () => {
  it("has face.css's poses", () => {
    const poses = {};
    for (const [selectors, decls] of rules) {
      for (const s of selectors) {
        const m = s.match(/^\.face\[data-state="([a-z-]+)"\]$/);
        if (!m) continue;
        for (const [prop, value] of Object.entries(decls)) {
          if (!NAMES[prop]) continue;
          const peeking = value.match(/^calc\((-?[\d.]+)px - var\(--peek, 0\) \* ([\d.]+)px\)$/);
          if (peeking) assert.equal(Number(peeking[2]), PEEK, `${m[1]}'s peek`);
          (poses[m[1]] ??= {})[NAMES[prop]] = Number.parseFloat(peeking ? peeking[1] : value);
        }
      }
    }
    assert.deepEqual(poses, POSES);
  });

  it("has the states whose pupil is an icon, the cuts turning, and the eye shut", () => {
    assert.deepEqual(Object.keys(byState(".sym", "opacity")).sort(), [...ICONIC].sort());
    for (const state of ICONIC) assert.equal(byState(".pupil", "--pupil")[state], String(BEHIND_ICON));
    assert.deepEqual(Object.keys(byState(".cuts", "animation-play-state")).sort(), [...SPINNING].sort());
    const spin = rules.find(([s]) => s.includes(".face .cuts"))[1].animation;
    assert.match(spin, new RegExp(`^spin ${SPIN_MS / 1000}s linear infinite paused$`));
    const shut = byState(".lidT .line", "opacity");
    assert.deepEqual(byState(".pupil", "opacity").offline, "0");
    assert.deepEqual(
      Object.fromEntries(Object.entries(shut).map(([k, v]) => [k, v === "0" ? 0 : v.includes("--peek") ? "peek" : v])),
      SHUT,
    );
  });

  it("has how parts move", () => {
    const all = rules.find(([s]) => s.includes(".face *"))[1].transition.replace(/\s+/g, " ");
    assert.equal(
      all,
      `transform ${MOVE.transform[0] / 1000}s ${MOVE.transform[1]}, opacity ${MOVE.opacity[0] / 1000}s ${MOVE.opacity[1]}`,
    );
    const look = rules.find(([s]) => s.includes(".face .look"))[1];
    assert.equal(look["transition-duration"], `${PARTS.look.transform[0] / 1000}s`);
    const talk = rules.find(([s]) => s.includes(".face .talk"))[1];
    assert.equal(talk["transition-duration"], `${PARTS.talk.transform[0] / 1000}s`);
    assert.equal(talk["transition-timing-function"], PARTS.talk.transform[1]);
    // Slower to some states: each part's time, and its easing when it says.
    const slow = {};
    for (const [selectors, decls] of rules) {
      const duration = decls["transition-duration"];
      if (!duration) continue;
      for (const s of selectors) {
        const m = s.match(/^\.face\[data-state="([a-z-]+)"\] \.(lidT|eye|head|pupil)$/);
        if (!m) continue;
        const ms = Number.parseFloat(duration) * 1000;
        const ease = decls["transition-timing-function"];
        (slow[m[1]] ??= {})[m[2]] = {
          transform: [ms, ease ?? MOVE.transform[1]],
          opacity: [ms, ease ?? MOVE.opacity[1]],
        };
      }
    }
    assert.deepEqual(slow, SLOW);
  });
});
