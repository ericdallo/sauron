import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bubble, click, esc, LINGER_MS, notice, plain } from "../desktop/act.js";
import { bubbleView, conversation, header, recent } from "../desktop/show.js";

const now = 1_800_000_000_000;

function state(extra = {}) {
  return {
    name: "sauron",
    auth: "subscription",
    actions: ["listen", "stop", "mic", "send"],
    startedAt: now - 3_600_000,
    voice: { state: "listening", since: now - 600_000, seen: now - 2_000, conversation: "desktop" },
    mic: "on",
    captions: true,
    ...extra,
  };
}

const voice = (s) => ({ state: s, since: now - 1_000, seen: now - 500, conversation: "desktop" });

describe("clicking sauron's eye", () => {
  it("left talks to it, again sends what was said, or stops it", () => {
    assert.deepEqual(click("left", state(), now), { action: "listen" });
    assert.deepEqual(click("left", state({ voice: voice("awake") }), now), { action: "stop" });
    assert.deepEqual(click("left", state({ voice: voice("hearing") }), now), { action: "send" });
    assert.deepEqual(click("left", state({ voice: voice("hearing"), actions: ["listen", "stop"] }), now), { action: "stop" });
    assert.deepEqual(click("left", state({ voice: voice("speaking") }), now), { action: "stop" });
    assert.deepEqual(click("left", state({ mic: "off", voice: voice("muted") }), now), { action: "listen" });
  });

  it("middle switches its mic, right opens its panel", () => {
    assert.deepEqual(click("middle", state(), now), { action: "mic", body: { on: false } });
    assert.deepEqual(click("middle", state({ mic: "off" }), now), { action: "mic", body: { on: true } });
    assert.deepEqual(click("right", null, now, true), { panel: true });
  });

  it("does nothing while sauron can't be reached, or without its voice", () => {
    assert.equal(click("left", state(), now, true), null);
    assert.equal(click("left", state({ voice: undefined }), now), null);
  });
});

describe("Esc", () => {
  it("stops sauron listening, what was said so far dropped", () => {
    for (const s of ["awake", "asked", "following", "hearing"]) {
      assert.deepEqual(esc(state({ voice: voice(s) }), now), { action: "stop" }, s);
    }
  });

  it("also once just asked to listen, before its voice says it does", () => {
    assert.equal(esc(state(), now), null);
    assert.deepEqual(esc(state(), now, { asking: true }), { action: "stop" });
  });

  it("leaves the rest alone: sauron answering, or nothing going on (the panel closes then)", () => {
    for (const s of ["listening", "answering", "speaking", "muted"]) assert.equal(esc(state({ voice: voice(s) }), now), null, s);
    assert.equal(esc(state({ voice: { ...voice("hearing"), seen: now - 60_000 } }), now), null, "a voice not heard of lately");
  });

  it("does nothing while sauron can't be reached, or can't stop", () => {
    assert.equal(esc(state({ voice: voice("hearing") }), now, { offline: true, asking: true }), null);
    assert.equal(esc(null, now, { asking: true }), null);
    assert.equal(esc(state({ voice: voice("hearing"), actions: ["listen"] }), now), null);
  });
});

describe("the bubble", () => {
  it("shows while sauron's voice is talked to, and a moment after", () => {
    assert.equal(bubble(state(), now), false);
    for (const s of ["awake", "hearing", "speaking"]) assert.equal(bubble(state({ voice: voice(s) }), now), true, s);
    const turn = { conversation: "desktop", n: 2, steps: [{ step: "heard", at: now - 2000 }], said: "oi" };
    assert.equal(bubble(state({ turn }), now), true, "its turn under way");
    const done = { ...turn, doneAt: now - 1000, ok: true };
    assert.equal(bubble(state({ turn: done }), now), true);
    assert.equal(bubble(state({ turn: done }), now + LINGER_MS), false);
    assert.equal(bubble(state({ turn: { ...turn, conversation: "default" } }), now), false, "not a typed turn");
  });

  it("says what it heard, then what sauron does and answers", () => {
    const heard = { text: "por que meu", final: false, at: now - 200 };
    assert.deepEqual(bubbleView(state({ voice: voice("hearing"), heard }), now), {
      title: "Hearing you…",
      hint: "Click again, or pause, to send · Esc cancels",
      heard: "por que meu",
      live: true,
      steps: [],
      answer: "",
      error: "",
    });
    const turn = {
      conversation: "desktop",
      n: 3,
      said: "por que meu computador está lento?",
      steps: [
        { step: "heard", at: now - 3000 },
        { step: "tool", name: "shell", at: now - 1000 },
      ],
      parts: [{ tool: "shell", at: now - 1000 }],
    };
    const working = bubbleView(state({ voice: voice("answering"), turn }), now);
    assert.equal(working.title, "Running a command");
    assert.equal(working.heard, "por que meu computador está lento?");
    assert.deepEqual(working.steps.map((s) => s.status), ["done", "active"]);
    const done = { ...turn, parts: [...turn.parts, { text: "O **Chrome** usa 4 GB." }], doneAt: now - 100, ok: true };
    const saying = bubbleView(state({ voice: voice("speaking"), turn: done }), now);
    assert.equal(saying.title, "Speaking", "the answer's there, still said");
    assert.equal(saying.hint, "Click to stop · Right-click opens the panel");
    const over = bubbleView(state({ turn: done }), now);
    assert.equal(over.title, "Done");
    assert.equal(over.answer, "<p>O <strong>Chrome</strong> usa 4 GB.</p>");
    assert.equal(over.hint, "Details in the panel · Right-click");
  });
});

describe("the panel", () => {
  it("says what sauron is doing", () => {
    assert.deepEqual(header(state(), now), { name: "sauron", says: "ready" });
    assert.deepEqual(header(null, now, true), { name: "sauron", says: "offline" });
  });

  it("shows the conversation, the tools used in a row together, the answer as HTML", () => {
    const turn = {
      conversation: "desktop",
      n: 1,
      question: "memória?",
      steps: [{ step: "thinking", at: now - 3000 }],
      parts: [
        { tool: "system_status", at: now - 2500, doneAt: now - 2400 },
        { tool: "shell", at: now - 2300, doneAt: now - 2000, detail: "ps aux --sort=-rss" },
        { text: "| App | RAM |\n|---|---|\n| Chrome | 4 GB |" },
      ],
      doneAt: now - 1000,
      ok: true,
    };
    const [t] = conversation(state({ turn }), [], now);
    assert.equal(t.said, "memória?");
    assert.equal(t.spoken, false);
    assert.deepEqual(t.parts.map((p) => p.kind), ["steps", "text"]);
    assert.deepEqual(t.parts[0].steps.map((s) => [s.label, s.detail]), [
      ["Checked the machine", ""],
      ["Ran a command", "ps aux --sort=-rss"],
    ]);
    assert.match(t.parts[1].html, /^<table>/);
    assert.deepEqual(t.end, { status: "done", took: "2.0 s", error: "" });
  });

  it("lists the last questions, without repeats, with captions only", () => {
    const history = [
      { conversation: "desktop", n: 1, question: "a", doneAt: 1 },
      { conversation: "desktop", n: 2, said: "b", doneAt: 2 },
      { conversation: "desktop", n: 3, question: "a", doneAt: 3 },
    ];
    assert.deepEqual(recent(state(), history), ["a", "b"]);
    assert.deepEqual(recent(state({ captions: false }), history), []);
  });
});

describe("notifications", () => {
  const turn = { conversation: "desktop", n: 1, question: "Vai chover amanhã?", doneAt: now, ok: true, parts: [{ text: "Não: **10%** de chance." }] };

  it("say the answer, and how to see it all", () => {
    assert.deepEqual(notice(turn, "sauron", true), {
      summary: "Vai chover amanhã?",
      body: "Não: 10% de chance.\nClick to open it in the panel",
      urgency: "normal",
    });
    assert.deepEqual(notice(turn, "sauron", false), { summary: "sauron answered", body: "Click to open it in the panel", urgency: "normal" });
  });

  it("say what went wrong, and nothing once stopped", () => {
    assert.deepEqual(notice({ ...turn, ok: false, error: "No internet." }, "sauron", true), {
      summary: "sauron couldn't answer",
      body: "No internet.\nClick to open it in the panel",
      urgency: "critical",
    });
    assert.equal(notice({ ...turn, ok: false, stopped: true }, "sauron", true), null);
  });

  it("read the answer without markdown's marks", () => {
    assert.equal(plain({ parts: [{ text: "# Title\n- **a** [link](https://x.y)\n```\ncode\n```" }] }), "Title - a link");
  });
});
