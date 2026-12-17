# desktop

sudox on a desktop: its eye on the bar, a bubble under it while you talk
to it, a panel to read the conversation and ask it something, and
notifications. Made for waybar, on any Wayland compositor with layer-shell
(Hyprland, Sway, niri...).

- **Its eye**, on the bar, makes the station's faces (the same moves and
  poses, `../shared/moves.js` and `poses.js`), in the colors your waybar
  style gives what it's doing. Hovering it says what it's doing, its steps
  while it works, what clicking it and the keys do, the last question and
  how much of your subscription's limits is used.
- **Clicking it** talks to sudox: its mic goes on, and what you say next
  needs no name. Click again to send it before you pause, or to stop sudox
  while it answers. Right-click opens the panel, middle-click switches its
  mic off or on.
- **The bubble**, under the eye while you talk to sudox, shows what it
  hears, its steps and its answer, which it also says out loud. It goes
  away a few seconds after. Clicking it opens the panel.
- **The panel**, with a key or a right-click: the conversation, the
  answers' Markdown (tables, code) shown, the tools sudox used folded, and a
  box to ask it something (Enter sends, Shift+Enter is a new line, Esc
  closes). What's asked there is answered for reading, not out loud. Empty,
  it suggests what to try, and what you asked lately.
- **Notifications**: what you asked with the panel closed (rofi, say) comes
  back as one, with the answer; clicking it opens the panel.
- Its voice listens only when asked (sudox-voice's `listen`: `"asked"`):
  nothing is recorded until you click or press its key, and no name wakes
  it, so another sudox in the room doesn't answer for it.

## Setting it up

On NixOS, with sudox's module:

```nix
services.sudox = {
  enable = true;
  user = "alice";
  voice.enable = true;
  skins.desktop = {
    enable = true;
    keys = "Super+S to type · Super+Shift+S to talk";  # for the eye's tooltip
  };
};
```

It runs `sudox-desktop` in your session (a systemd user service, with
`graphical-session.target`; a compositor that doesn't start it, like
Hyprland on its own, starts it with `systemctl --user start
sudox-desktop`), and sets sudox-voice to listen when asked, in the same
conversation as the panel, and the skins to show what's said
(`skin.captions`): a desktop has one user.

In waybar's config, wherever its eye goes:

```jsonc
"modules-left": ["...", "cffi/sudox"],
"cffi/sudox": {
  "module_path": "/run/current-system/sw/lib/waybar/sudox.so",
  "size": 24  // its eye, in px
}
```

Its CSS name is `#sudox`, with the class `module`, and classes for what
sudox does (its mode: `idle`, `hearing`, `thinking`, `tool`, `answering`,
`speaking`, `error`, `muted`, `offline`...) and the face it makes
(`pleased`, `sleepy`...). The eye takes its `color`. In Dracula's colors:

```css
#sudox { border-top: 0.1em solid @foreground; }
#sudox.hearing, #sudox.awake, #sudox.asked, #sudox.following, #sudox.pleased { color: @green; border-top-color: @green; }
#sudox.thinking, #sudox.still, #sudox.tool { color: @purple; border-top-color: @purple; }
#sudox.answering, #sudox.speaking { color: @pink; border-top-color: @pink; }
#sudox.error { color: @red; border-top-color: @red; }
#sudox.no-mic, #sudox.login, #sudox.deaf, #sudox.ringing { color: @orange; border-top-color: @orange; }
#sudox.muted, #sudox.offline, #sudox.loading, #sudox.restarting { color: @comment; border-top-color: @comment; }
```

The keys, in Hyprland:

```ini
bind = SUPER, S, exec, sudox-desktop panel
bind = SUPER_SHIFT, S, exec, sudox-desktop talk
```

`sudox-desktop` also takes `mic`, `stop`, `ask TEXT...` and `recent`.
In rofi, `rofi -show sudox -modi sudox:sudox-rofi` asks what you type, or
one of the last questions again. With dunst, a click on a notification
opens the panel when its left click does the action:
`mouse_left_click = do_action, close_current`.

## How it works

- `app.js` (GJS: GTK 4, WebKitGTK, gtk4-layer-shell, libsoup), the
  `sudox-desktop` service, follows sudox through `GET /v1/events` like any
  skin (`sudox.js`), and serves the bar's plugins on
  `$XDG_RUNTIME_DIR/sudox/desktop.sock` (`bar.js`). What a click or a key
  does, when the bubble shows and what a notification says are in `act.js`.
- `eye.js` draws sudox's face as SVG frames, sent only while it moves (30
  a second at most), in the color of whatever draws them: its lids, its
  glint and the gaps of its ring are holes. `tooltip.js` writes its tooltip.
- `waybar/sudox.c`, a cffi module (waybar's C ABI, GTK 3, librsvg), draws
  the last frame in its CSS color, and tells the app where it is and what
  was clicked. A line each way: from the app `frame <svg>`, `tooltip
  <markup>` (newlines as `\n`) and `class <names>`; to it `at <x> <width>`
  and `click <left|middle|right> <x> <width>`. Without the app, its eye is
  closed.
- The bubble and the panel are layer-shell windows under the eye showing
  `index.html` (`desktop.js`, drawing what `show.js` says; `markdown.js`
  for answers), which sudox serves at `/desktop/`. The page tells the app
  what it wants through WebKit's message handler; what's asked goes through
  the app, so it goes on with the panel closed.

The package must be built with the system's nixpkgs (the module does): its
windows load the system's GPU drivers, and the plugin loads into the
system's waybar, with its GTK.

## Development

`node --test` in `skins/` covers `eye.js`, `tooltip.js`, `act.js`,
`show.js` and `markdown.js`. To try it, run a sudox with `skin.dir` at
`skins/` and the desktop against it:

```sh
nix build .#sudox-skins   # or with your system's nixpkgs: see above
./result/bin/sudox-desktop --url http://127.0.0.1:8484/
```

then a waybar with the `cffi/sudox` module (`result/lib/waybar/sudox.so`).
`body/tests/fake-llm.clj` answers as OpenAI would, for a sudox without an
account: `providers.openai.baseUrl` at `http://127.0.0.1:9999`, and
`OPENAI_API_KEY=test-key`.
