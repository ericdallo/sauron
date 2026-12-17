import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ago, classes, escape, tooltip } from "../desktop/tooltip.js";
import { face, mode } from "../shared/view.js";

const now = 1_800_000_000_000;
const KEYS = "Super+S to type · Super+Shift+S to talk";

function state(extra = {}) {
  return {
    name: "sauron",
    auth: "subscription",
    actions: ["listen", "stop", "mic"],
    startedAt: now - 3_600_000,
    voice: { state: "listening", since: now - 600_000, seen: now - 2_000, conversation: "voice" },
    mic: "on",
    captions: true,
    history: [],
    usage: {
      auth: "subscription",
      quota: {
        plan: "plus",
        windows: [
          { id: "primary", label: "5h", usedPercent: 23.4, resetsAt: now / 1000 + 3600 },
          { id: "secondary", label: "7d", usedPercent: 41, resetsAt: now / 1000 + 86400 },
        ],
      },
    },
    ...extra,
  };
}

describe("tooltip", () => {
  it("at rest: what clicking and the keys do, the last question, and the subscription's use", () => {
    const turn = {
      conversation: "desktop",
      n: 3,
      question: "por que a memória está <alta>?",
      steps: [{ step: "thinking", at: now - 720_000 }],
      doneAt: now - 718_000,
      ok: true,
    };
    const lines = tooltip(state({ turn }), now, { keys: KEYS }).split("\n");
    assert.deepEqual(lines, [
      "<b>sauron</b> · ready",
      '<span alpha="60%">Click to talk · Right-click to open · Middle-click mic</span>',
      `<span alpha="60%">${KEYS}</span>`,
      'Last: “por que a memória está &lt;alta&gt;?” <span alpha="60%">11 min ago</span>',
      '<span alpha="60%">ChatGPT Plus · 23% of 5h · 41% of 7d</span>',
    ]);
  });

  it("without captions, not what was asked", () => {
    const turn = { conversation: "desktop", n: 1, question: "x", steps: [], doneAt: now - 30_000, ok: true };
    const text = tooltip(state({ turn, captions: false }), now);
    assert.match(text, /Last turn <span alpha="60%">just now<\/span>/);
    assert.doesNotMatch(text, /“/);
  });

  it("on a turn: its steps so far, and that clicking stops it", () => {
    const turn = {
      conversation: "desktop",
      n: 4,
      question: "q",
      steps: [
        { step: "heard", at: now - 3_000 },
        { step: "thinking", at: now - 2_600 },
        { step: "tool", name: "shell", at: now - 1_400 },
      ],
    };
    const lines = tooltip(state({ turn }), now).split("\n");
    assert.deepEqual(lines, [
      "<b>sauron</b> · running a command",
      '✓ Heard <span alpha="60%">+0.0 s</span>',
      '✓ Thinking <span alpha="60%">+0.4 s</span>',
      '… Shell <span alpha="60%">+1.6 s</span>',
      '<span alpha="60%">Click to stop · Right-click to open</span>',
    ]);
  });

  it("says what's wrong, and how to turn its mic on", () => {
    const failed = { conversation: "d", n: 1, question: "q", steps: [{ step: "thinking", at: now - 3_000 }], doneAt: now - 1_000, ok: false, reason: "offline" };
    assert.match(tooltip(state({ turn: failed }), now), /^<b>sauron<\/b> · something went wrong\n<span alpha="60%">no internet: is the network up\?<\/span>/);
    assert.match(tooltip(state({ mic: "off" }), now), /^<b>sauron<\/b> · mic off\n<span alpha="60%">Middle-click to turn it on<\/span>/);
  });

  it("offline: only that it waits for sauron", () => {
    assert.equal(tooltip(null, now, { offline: true }), '<b>sauron</b> · offline\n<span alpha="60%">waiting for sauron</span>');
  });
});

describe("the rest", () => {
  it("escapes markup", () => {
    assert.equal(escape("a & <b>"), "a &amp; &lt;b&gt;");
  });

  it("says how long ago", () => {
    assert.equal(ago(10_000), "just now");
    assert.equal(ago(5 * 60_000), "5 min ago");
    assert.equal(ago(3 * 3_600_000), "3 h ago");
    assert.equal(ago(50 * 3_600_000), "2 d ago");
  });

  it("gives the eye's classes: its mode and its face", () => {
    const s = state();
    const m = mode(s, now);
    assert.equal(classes(m, face(m, s, now)), "idle");
    const turn = { conversation: "d", n: 1, question: "q", steps: [{ step: "tool", name: "web_search", at: now - 100 }] };
    const t = state({ turn });
    const tm = mode(t, now);
    assert.equal(classes(tm, face(tm, t, now)), "tool");
    const done = { ...turn, doneAt: now - 500, ok: true };
    const p = state({ turn: done });
    const pm = mode(p, now);
    assert.equal(classes(pm, face(pm, p, now)), "idle pleased");
  });
});
