# station

The station's skin: a page showing what sauron is up to, for a screen next to it.

- Nearly a third of the screen takes a color, and sauron's face, an eye on
  top of its tower, fire at the tower's foot, for what it's doing: at rest,
  dark, its eye of fire; hearing you; called, orange; thinking, violet, its
  eye searching from side to side with its beam; using a tool; speaking,
  gold; waiting a moment after its answer for more from you (no need to
  call it then); its mic off; restarting; red when something went wrong;
  bone white when someone has to do something (a microphone, a login, a
  timer going off). Big enough to read from across the room. It looks
  pleased when a turn went well, dozes when nobody talked to it for a
  while, and gets sleepy at night, when the screen goes dark. The fire
  goes with it: lower when something's wrong, embers with its mic off,
  nearly out asleep, catching again when it's back, flaring when it's
  called, swaying while it's busy, pulsing while it speaks. With a
  ReSpeaker XVF3800 as its mic, it looks at whoever talks to it, as the
  ReSpeaker hears where they are.
- The time, and the steps of the last turn with how long each took.
- Under the time, how an update goes while it does, and how it went.
- The last turns, as a chat: with captions, what you say as you say it,
  its answer as it comes, and the tools it uses in between, with what (a
  search, a command); without, only which tools it used, and how long each
  turn took. It keeps to the latest, but you can scroll back, and a button
  (or leaving it alone a while) brings it back. Once sauron forgets the
  conversation, 10 minutes after its last turn (`conversationTtlMinutes`)
  if nobody talks to it, the chat is empty again.
- While sauron's player plays, or is paused, a bar under the rest, in place
  of the steps of the last turn: the song's picture (YouTube Music's, from
  Google: the page lets in pictures from https), the song and its artist,
  its time (counted on by the skin between sauron's updates) with a line
  filling up, and its buttons. Hidden while a card shows, under the sheets.
- When the model looked up the weather, a card for a minute and a half,
  in place of the steps of the last turn: where, now (big, with its icon),
  and today, tomorrow and the day after (highs, lows, the chance of rain).
- The timers, alarms and reminders set, on a line under the time: a timer
  counting down, the others at their time (with the day when it isn't
  today), labeled with captions. One going off turns sauron bone white, its
  eye shaking with the timer as its pupil, and keeps the screen on until
  it's stopped.
- When a turn failed, why, in words, even without captions: no internet,
  the AI too slow, busy or out of its limits, signed out, or its own
  failure (the turn's `reason`, as sauron says it without its message).
- In its actions, what it costs: how much of the subscription's limits is
  used, or what the API key spent.
- Connecting something (signing in to ChatGPT, adding a computer), a card:
  the link to sauron's page for it, and its QR code (sauron makes them, `GET
  /v1/qr`), what to do now, a code to enter or to compare, Allow and Deny,
  Cancel, and then how it went. With nothing to pay with, it shows how to
  sign in by itself: a code to enter on a phone or computer, and what
  ChatGPT has to allow once per account.
- The same card when sauron asks something of whoever is at it: whether to
  go ahead with a tool that asks first (Allow, Deny), what an MCP server
  needs in the middle of a call (a form, on sauron's page, behind the link
  and QR code), or a page a server wants opened (its QR code, then Done).
  Only when nothing else is on the card.
- An MCP server's tools (`<server>__<tool>`) show as the tool in words,
  with the server when it fits: "Create issue · github". `lights`, sauron's
  own tool for them, shows as "Seeing to the lights", with a bulb, and
  `music` as "Seeing to the music", with a note.

## Touching it

On a touch screen, or with a mouse:

- Touching sauron's face talks to it, no name needed. While it answers, it
  stops it, and pauses the music. With its mic off, it turns it on and
  listens. While a timer goes off, it stops it, as its Stop under the time
  does.
- The button by the clock opens its actions: the volume (of the speaker
  sauron speaks on), the mic, its speakers, its Wi-Fi, a new conversation,
  its integrations (signing in to ChatGPT or out of it,
  adding a computer, forgetting one, connecting YouTube Music with a code
  entered at Google's page, connecting an MCP server, with how
  many tools it has, whether you added it, which sauron didn't check, and
  whether it's in the cloud), updating sauron, restarting it or the
  machine, and turning the machine off. Those that can't be undone take a
  second tap. They close by themselves after a while. Its version is at
  the bottom.
- The music's bar: previous, play or pause, next, and the volume down or
  up by 10. On a laptop's speaker, sauron can't hear its name over its own
  music, so this is where it's controlled while it plays. Its list button
  (or Music, in the actions, once sauron's player answers) opens what to
  play: liked songs, shuffled or not, then your playlists, asked of sauron
  as it opens (`GET /v1/music/library`). Without your YouTube Music
  account, it says so, with the entry connecting it. Tapping one plays it
  and closes it. What fails shows in red, for a moment.
- Wi-Fi, in the actions (with sauron's hands), opens the networks the
  machine sees, the one it's on first, asked of sauron as it opens (`POST
  /v1/actions/wifi`). Tapping a saved or open one joins it; a protected one
  asks its password first, typed on a keyboard of the skin's own (letters,
  digits and every symbol, shown or as dots; a physical keyboard types too),
  as the screen may have none. A saved password that stops working asks for
  it again. The password only goes to sauron, to join the network.
- Speakers, in the actions, opens which ones the music and sauron's voice
  play on, asked of sauron as it opens (`POST /v1/actions/speakers`): the
  music on one (the session's default), sauron's voice with it, or on
  another (a Bluetooth speaker for the music, say, and the machine's own
  for sauron). Picking one, it stays open, showing it picked. A speaker
  picked for sauron's voice that isn't there now shows, greyed out: sauron
  speaks with the music meanwhile.
- Adding a computer, it shows what to run on it (`curl ... | bash`: nothing
  to install there), then the code of the one asking, to allow it if it's
  the same as on the computer, or not.

They go through the brain's actions (`POST /v1/actions/<name>`), its
API for what's connected (`/v1/connect`, `/v1/connections`), and its
music's (`/v1/music`).

## Running it

The [brain](../../brain/README.md) serves it at `http://127.0.0.1:8484/station/`
(where `/` sends), from `skin.dir`. The page follows it through `GET
/v1/events`.

On NixOS, `services.sauron.skins.station.enable` also opens it fullscreen when
`services.sauron.user` logs in, in a window of its own (`kiosk.js`,
`sauron-station`, GTK and WebKit) that keeps the screen on while something
happens ([its screen](#its-screen)). F11 toggles fullscreen, Ctrl+R reloads,
and Ctrl+Q closes it until the next login. When the GPU hangs and the
kernel resets it (i915 says so), the window can't draw anymore: it exits,
and its service starts it again. With
`services.sauron.skins.station.user = null`, it's only served.

To see it from another machine, `ssh -L 8484:127.0.0.1:8484 <server>` and
open `http://localhost:8484/`.

`skin.captions` is off by default, since anyone who can reach sauron could
watch what's said, and what its tools are used with. sauronix turns it on:
sauron is its only user, and whoever is in the room hears it anyway.

## Its screen

To save energy, the window turns the screen off once nothing happened for
10 minutes (`skin.screenOffMinutes`; `null` keeps it on). It stays on
while someone talks to sauron, while a timer goes off, while a card waits
for someone, and while sauron restarts, but not for sauron's music. It's back on as soon as sauron
hears its name, when sauron answers anything (the CLI's questions too),
something connects or updates, sauron restarts, or someone touches it,
clicks or presses a key: that touch only wakes it, and does nothing else.

The page decides (`screenOn`, in `view.js`) and tells the window, which
turns the screen off with GNOME's power saving, or with wlroots
compositors, like cage, by turning their output off (`wlr-randr`): the
screen gets no signal then, as with power saving. Its own speakers (HDMI,
DisplayPort) would go quiet with it, so while sauron speaks through them
(the speaker picked for its voice), the screen goes dark instead: black
but for a dim clock, the signal kept, the music and sauron's voice heard
(`screenDark`). A touch then only wakes it. `skin.screenOff` says how it
goes: `"auto"` (that way), `"dark"` (always), `"dim"` (sauron as ever,
dimmed, its signal kept: `screenDim`; touches work as usual), or `"off"`
(always off, its speakers quiet until it's back, the sound saying sauron
heard its name mostly lost). Dark or dim, an LCD's backlight shines as
bright, so they save next to nothing: only less light in the room.
Elsewhere, and in a browser, it stays on. GNOME may ignore a laptop's own touch screen while
it's off, and with cage, a mouse moved while it's off can stray from the
window: a key, or sauron, still wakes it.

## Development

Plain HTML, CSS and JS, with no build and no dependencies. `view.js`
(in `../shared`, with sauron's face) decides what to show and is tested with
`node --test`, `station.js` draws it, `face.js` draws sauron's face and
makes it move, and `tower.js` draws the tower around its eye, its fire and
its beam, which `station.css` moves by state.

Sizes go by the screen (vmin), but on a small one, like a 7" one at
800x480, the smallest text and the buttons keep to a least size in px
(`--tiny`, `--small` and `--finger`, in `station.css`).

Point a local sauron's `skin.dir` at `skins` and open
`http://localhost:8484/`. The fonts come with the Nix package; without them
it falls back to the system's.

It shares a small CPU with sauron-voice, so it only moves while something
happens (at rest, the face only blinks or looks around now and then, and a
tongue of fire licks up), keeps still while someone talks to sauron, and
only animates transform and opacity: the fire's tongues, its rows and the
beam are elements of their own, which the compositor moves.
The sheets (actions, music) slide in and fade, and that's all: the music's
time changes once a second, as text, and no bar moves with it.
