# desktop

sauron on a desktop: its eye on the bar, a bubble under it while you talk
to it, a panel to read the conversation and ask it something, and
notifications. Made for waybar, on any Wayland compositor with layer-shell
(Hyprland, Sway, niri...).

- **Its eye**, on the bar, makes the station's faces (the same moves and
  poses, `../shared/moves.js` and `poses.js`), in the colors your waybar
  style gives what it's doing. Hovering it says what it's doing, its steps
  while it works, what clicking it and the keys do, the last question and
  how much of your subscription's limits is used.
- **Clicking it** talks to sauron: its mic goes on, and what you say next
  needs no name. Click again to send it before you pause, or to stop sauron
  while it answers, what you typed too. Esc stops it listening, what you
  said dropped. Right-click opens the panel, middle-click switches its mic
  off or on.
- **The bubble**, under the eye while you talk to sauron, shows what it
  hears, its steps and its answer, which it also says out loud. It goes
  away a few seconds after. Clicking it opens the panel. While sauron
  listens, it takes the keyboard, for Esc, and gives it back once it's done
  listening, or as soon as you press Esc.
- **The panel**, with a key or a right-click: what sauron is doing and the
  AI model it runs on, the conversation, the
  answers' Markdown (tables, code) shown, the tools sauron used folded, and a
  box to ask it something (Enter sends, Shift+Enter is a new line, Esc
  closes, or first stops sauron listening; its button talks, or stops the
  answer under way). What's asked there is answered for reading, not out
  loud; with sauron away, it stays in the box. Empty, it suggests what to
  try, and what you asked lately. Its links open in your browser.
- **Notifications**: what you asked with the panel closed (rofi, say) comes
  back as one, with the answer; clicking it opens the panel. A question
  under way ends if `sauron-desktop` restarts (a system switch does).
- The popups go on the screen of the eye you clicked (the keys use the
  last one).
- Its voice listens only when asked (sauron-voice's `listen`: `"asked"`):
  nothing is recorded until you click or press its key, and no name wakes
  it, so another sauron in the room doesn't answer for it.

## Setting it up

On NixOS, with sauron's module:

```nix
services.sauron = {
  enable = true;
  user = "alice";
  voice.enable = true;
  skins.desktop = {
    enable = true;
    keys = "Super+S to type · Super+Shift+S to talk";  # for the eye's tooltip
  };
};
```

It runs `sauron-desktop` in your session (a systemd user service, with
`graphical-session.target`; a compositor that doesn't start it, like
Hyprland on its own, starts it with `systemctl --user start
sauron-desktop`), and sets sauron-voice to listen when asked, in the same
conversation as the panel, and the skins to show what's said
(`skin.captions`): a desktop has one user. sauron then knows it lives on
your computer (`place`: `"desktop"`), its prompt saying what it is and who's
logged in (brain/README.md, "The prompt").

In waybar's config, wherever its eye goes:

```jsonc
"modules-left": ["...", "cffi/sauron"],
"cffi/sauron": {
  "module_path": "/run/current-system/sw/lib/waybar/sauron.so",
  "size": 24  // how high its drawing is, in px (a third wider; the eye takes two thirds of its height)
}
```

Its CSS name is `#sauron`, with the class `module`, and classes for what
sauron does (its mode: `idle`, `hearing`, `thinking`, `tool`, `answering`,
`speaking`, `error`, `muted`, `offline`...) and the face it makes
(`pleased`, `sleepy`...). The eye takes its `color`. In Dracula's colors:

```css
#sauron { border-top: 0.1em solid @foreground; }
#sauron.hearing, #sauron.awake, #sauron.asked, #sauron.following, #sauron.pleased { color: @green; border-top-color: @green; }
#sauron.thinking, #sauron.still, #sauron.tool { color: @purple; border-top-color: @purple; }
#sauron.answering, #sauron.speaking { color: @pink; border-top-color: @pink; }
#sauron.error { color: @red; border-top-color: @red; }
#sauron.no-mic, #sauron.login, #sauron.deaf, #sauron.ringing { color: @orange; border-top-color: @orange; }
#sauron.muted, #sauron.offline, #sauron.loading, #sauron.restarting { color: @comment; border-top-color: @comment; }
```

The keys, in Hyprland:

```ini
bind = SUPER, S, exec, sauron-desktop panel
bind = SUPER_SHIFT, S, exec, sauron-desktop talk
```

`sauron-desktop` also takes `mic`, `stop`, `ask TEXT...`, `recent`, `name`
and `quit`, which go to the one running (its service): without it, they say
so. In rofi, `rofi -show sauron -modi sauron:sauron-rofi` asks what you
type, or one of the last questions again. With dunst, a click on a notification
opens the panel when its left click does the action:
`mouse_left_click = do_action, close_current`.

## How it works

- `app.js` (GJS: GTK 4, WebKitGTK, gtk4-layer-shell, libsoup), the
  `sauron-desktop` service, follows sauron through `GET /v1/events` like any
  skin (`sauron.js`), and serves the bar's plugins on
  `$XDG_RUNTIME_DIR/sauron/desktop.sock` (`bar.js`). What a click, a key or
  Esc does, when the bubble shows and what a notification says are in
  `act.js`.
- `eye.js` draws sauron's face as SVG frames, sent only while it moves and
  a bar shows it (20 a second at most), in the color of whatever draws
  them: where its lids are down are holes. `tooltip.js` writes its tooltip.
- `waybar/sauron.c`, a cffi module (waybar's C ABI, GTK 3, librsvg), draws
  the last frame in its CSS color, and tells the app where it is and what
  was clicked. A line each way: from the app `frame <svg>`, `tooltip
  <markup>` (newlines as `\n`, backslashes as `\\`) and `class <names>`; to
  it `at <x> <width> <screen>` and `click <left|middle|right> <x> <width>
  <screen>`, `<screen>` being its screen's logical geometry (`x y width
  height`). Without the app, its eye is closed. The app never waits on a
  plugin: one slow to read gets the latest of each line, and one that
  doesn't read for a few seconds is dropped, and connects again.
- The bubble and the panel are layer-shell windows under the eye showing
  `index.html` (`desktop.js`, drawing what `show.js` says; `markdown.js`
  for answers), which sauron serves at `/desktop/`, in one WebKit web
  process. The page tells the app what it wants through WebKit's message
  handler; what's asked goes through the app, so it goes on with the panel
  closed. Esc reaches the app before the page (`popups.js`); for it, the
  bubble asks for the keyboard exclusively while sauron listens (shown, a
  layer only on demand doesn't get it). A link opens with your browser in
  a systemd scope of its own, so that the service restarting leaves it
  alone.

The package must be built with the system's nixpkgs (the module does): its
windows load the system's GPU drivers, and the plugin loads into the
system's waybar, with its GTK.

## Development

`node --test` in `skins/` covers `eye.js`, `tooltip.js`, `act.js`,
`show.js` and `markdown.js`. To try it, run a sauron with `skin.dir` at
`skins/` and the desktop against it:

```sh
nix build .#sauron-skins   # or with your system's nixpkgs: see above
./result/bin/sauron-desktop --url http://127.0.0.1:8484/
```

then a waybar with the `cffi/sauron` module (`result/lib/waybar/sauron.so`).
`body/tests/fake-llm.clj` answers as OpenAI would, for a sauron without an
account: `providers.openai.baseUrl` at `http://127.0.0.1:9999`, and
`OPENAI_API_KEY=test-key`.
