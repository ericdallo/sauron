// sauron's face's poses as data, for faces that don't draw with CSS (the
// desktop's eye, ../desktop/eye.js): what face.css says, which
// test/poses.test.js keeps them to. Lengths in the face's units (its
// viewBox: px in face.css), angles in degrees, times in ms.

/** A pose's parts when it doesn't say: its lids open, its pupil as it is, straight ahead. */
export const REST = { lid: 0, tilt: 0, smile: 0, pupil: 1, head: 0, restY: 0, dim: 1 };

/**
 * Each state's pose (face.css, .face[data-state]): `lid`, how far down the
 * upper lid is; `tilt`, its slant; `smile`, how far up the lower lid is
 * (negative); `pupil`, its size; `head`, a tilt; `restY`, how far down it
 * looks; `dim`, the eye's opacity.
 */
export const POSES = {
  idle: { lid: 3 },
  pleased: { lid: 4, smile: -24, head: -2 },
  sleepy: { lid: 20, smile: -3, pupil: 0.95, restY: 4 },
  dozing: { lid: 32, pupil: 0.9, head: 3, restY: 7 },
  hearing: { lid: 3, pupil: 1.12, head: -2 },
  awake: { pupil: 1.3 },
  following: { lid: 3, smile: -13, pupil: 1.15, head: -2 },
  asked: { lid: 11, tilt: -8, pupil: 1.22, head: -3 },
  thinking: { lid: 21, tilt: 6, pupil: 0.9, head: 2 },
  still: { lid: 27, tilt: 10, smile: -7, pupil: 0.85, head: 3 },
  tool: { lid: 18, tilt: -3, smile: -6 },
  writing: { lid: 11, smile: -8, pupil: 0.95, head: 2 },
  speaking: { smile: -27 },
  error: { lid: 15, tilt: -12, smile: -7, pupil: 0.75 },
  "no-mic": { lid: 21, tilt: 8, head: 3 },
  muted: { lid: 25, smile: -3, restY: 3 },
  deaf: { lid: 6, smile: -3, pupil: 0.62, head: -2 },
  ringing: { lid: 1, smile: -4 },
  login: { lid: 15, tilt: 9, smile: -4, head: 3 },
  // Its lid goes up PEEK as it peeks (--peek, 0 to 1).
  loading: { lid: 46, restY: 4 },
  offline: { lid: 46, dim: 0.55 },
};

/** How far up the lid goes while it peeks, waking up (loading). */
export const PEEK = 25;

/** The states whose pupil is an icon: it's small and gone then. */
export const ICONIC = ["tool", "no-mic", "muted", "login", "ringing"];

/** How small the pupil gets behind an icon. */
export const BEHIND_ICON = 0.3;

/**
 * The states whose upper lid's line and pupil are gone: asleep (0), or
 * waking up, as it peeks ("peek").
 */
export const SHUT = { offline: 0, loading: "peek" };

// How parts move from a pose to the next: a transform, an opacity.
const BOUNCE = "cubic-bezier(0.3, 1.2, 0.5, 1)";
export const MOVE = { transform: [420, BOUNCE], opacity: [300, "ease"] };

/** Parts moving otherwise, whatever the state: [ms, easing] for both their transform and opacity. */
export const PARTS = {
  look: { transform: [360, BOUNCE], opacity: [360, "ease"] },
  talk: { transform: [130, "ease-out"], opacity: [130, "ease-out"] },
};

/**
 * Parts moving slower in some states, or on the way to them: its upper lid
 * (lidT, its line with it), its head, the eye, its pupil, where it looks
 * (searching from side to side, thinking).
 */
export const SLOW = {
  thinking: { look: { transform: [1300, "ease-in-out"], opacity: [1300, "ease-in-out"] } },
  still: { look: { transform: [1700, "ease-in-out"], opacity: [1700, "ease-in-out"] } },
  loading: {
    lidT: { transform: [900, BOUNCE], opacity: [900, "ease"] },
    pupil: { transform: [900, BOUNCE], opacity: [900, "ease"] },
  },
  offline: {
    lidT: { transform: [1200, BOUNCE], opacity: [1200, "ease"] },
    eye: { transform: [1200, BOUNCE], opacity: [1200, "ease"] },
    pupil: { transform: [1200, BOUNCE], opacity: [1200, "ease"] },
  },
  sleepy: { lidT: { transform: [1200, "ease-in-out"], opacity: [1200, "ease-in-out"] } },
  dozing: {
    lidT: { transform: [1200, "ease-in-out"], opacity: [1200, "ease-in-out"] },
    head: { transform: [1200, "ease-in-out"], opacity: [1200, "ease-in-out"] },
  },
};

/** `state`'s pose, whole. */
export function pose(state) {
  return { ...REST, ...(POSES[state] ?? {}) };
}
