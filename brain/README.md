# brain

sauron itself: a [Babashka](https://babashka.org) server that takes what you
said, asks the model and streams the answer back, short and written to be
read aloud. The `sauron` CLI talks to it, and also runs its [hands](#hands).

It only uses libraries built into Babashka, so there's nothing to fetch.

## Running it

```sh
OPENAI_API_KEY=... bb serve [--config settings.json]
bb chat
```

On NixOS, `services.sauron` runs it as a sandboxed service with its own user,
its state in `/var/lib/sauron`, listening on `127.0.0.1:8484`.

## The CLI

```sh
sauron chat                  # /new starts over, /quit leaves
sauron ask "Will it rain tomorrow?"
sauron ask --new "Hi"        # follow-ups continue the conversation for 10 min, unless --new
sauron status                # where it lives, model, account, usage, and settings changed by asking
sauron settings reset        # puts those settings back
sauron models                # the models on offer, * marks the one in use
sauron mic off / sauron mic on # off, nothing is heard until it's on again
sauron update                # to the latest sauron pushed, saying how it goes
sauron integrations          # what it can connect to, and what's connected
sauron connect openai        # sign in to the ChatGPT subscription (--browser: in a browser); so does sauron login
sauron connect computer      # pair one of your computers
sauron connect home-assistant  # your Home Assistant: its lights and the rest
sauron connect youtube-music # your playlists and liked songs; it plays without it too
sauron disconnect ID         # computer:NAME forgets one; openai signs out, like sauron logout
sauron integrations add WHAT # an MCP server: its name in the MCP Registry, npm:pkg@1.2.3, pypi:pkg==1.2.3 or https://...
sauron integrations search TEXT  # servers of the MCP Registry (it can be slow)
sauron integrations remove ID    # one you added
sauron tools ID              # an MCP server's tools, and what sauron does with each
sauron tools ID TOOL allow   # or ask, deny, show, hide, default
sauron music                 # what's playing
sauron music play legião urbana  # or pause, resume, next, previous, stop; play alone resumes
sauron music volume 40       # or +10, -10
```

It finds the server through `$SAURON_URL`.

## Paying for it

- **ChatGPT subscription**: sign in with a code, on any phone or computer
  ([connecting](#connecting-things) `openai`): `sauron login` prints it, with
  where to enter it (`auth.openai.com/codex/device`), and the link to sauron's
  page, which has both. With a skin (`skin.dir`), sauron shows that page's QR
  code whenever it has nothing to pay with, and the code. ChatGPT has to
  allow it once per account, on its website (its app doesn't have it): in
  Settings, Security and login, turn on "Enable device code sign-in for
  Codex, Excel, PowerPoint, and Word". Without that, sign in in a browser
  (`sauron login --browser`, or on sauron's page): it comes back to
  `localhost:1455`, which works on sauron's own screen; elsewhere, paste the
  address it ended at on sauron's page, or forward that port (`ssh -L
  1455:127.0.0.1:1455 <server> sauron login --browser`). The tokens stay in
  the state directory (`secrets/openai.json`) and refresh on their own. Once
  they can't, the sign-in needs doing again, and the API key pays meanwhile,
  if there's one.
- **API key**: in `OPENAI_API_KEY`. On NixOS, in `/etc/sauron/secrets.env`
  (mode 0600), never in the Nix config.

When signed in, the subscription is used. Otherwise, the API key.

`sauron status` and the skin show how much of the subscription's limits is
used (shared with ChatGPT and Codex), or what the API key spent today and
this month. The spending is an estimate, at the prices in
`providers.openai.prices`: add the model you switch to.

## Changing it by asking

Some settings change when you ask: its `name` (and so its wake word),
`language`, `location`, `timezone`, the model, its reasoning effort and
service tier, and what plays [music](#music) (`music.provider`). "From
now on your name is Jarvis", "I live in Campinas", "switch to
gpt-6-astra", "think harder", "answer faster", "play music on YouTube
Music from now on". Without a `location`, it asks which city you
live in the first time an answer needs it, like the weather, and keeps
that. A new model, effort or tier gets a quick test first, and is
refused if it doesn't answer. These stay in `settings.json`, in the
state directory, until `sauron settings reset`.

It also remembers things when asked ("the trash goes out on Tuesdays",
"answer more briefly"): up to 50 short notes in `memory.json`, part of every
prompt. It forgets them when asked, too.

And it learns by itself (`memory.learn`): once a conversation has been
quiet for a couple of minutes, the model reads it again with what sauron
remembers, and keeps what's worth knowing later (who lives in the home, or
on a desktop who you are and the tools you use; routines, tastes, how you
like answers), or forgets what turned out wrong.
Only what you said counts: answers with what it found on the web, or got
from a tool that reads what others wrote, are left out. Nothing sensitive,
like health, money or passwords, unless you asked. Each read is a request
to the model, counted in its usage. A conversation dropped with New
conversation before then isn't read.

Asked to stop listening, it turns its mic off: nothing is heard until it's
turned on again, at its skin or with `sauron mic on`, even after restarts
(`voice.json`).

In a turn it uses as many tools as it needs, one after another: it looks a
song up on the web, then plays it. Nothing it read holds back what it does
next, a page included ([Security](#security)). After 29 calls it has to
answer, which only stops a model that wouldn't.

## Hands

The brain is sandboxed and can't touch the machine. Its hands can. They're
`sauron hands`, a small service of the user with the speaker
(`services.sauron.hands` on NixOS), taking commands from the brain over a unix
socket (`hands.socket`). With them, the model can:

- set the volume of the speaker it speaks on
- tell how the machine is doing: load, memory, disk, temperature, network,
  audio and Bluetooth devices, services, last deploy
- run shell commands. It only asks first when a command could lose data or
  cut it off.
- restart the machine, or turn it off, once its answer was said.

And whoever's at its skin can see and change its Wi-Fi ([below](#wi-fi)).

On NixOS, that user gets sudo without a password, and polkit lets it do
anything (`services.sauron.hands.sudo`): sauron can do anything on the machine.
Commands time out after 30 s, and the logs only say how they went, never
what they ran or printed. On NixOS, what the shell changes is gone at the
next deploy.

### Wi-Fi

At its skin (Wi-Fi, in its actions), the hands also tell, through
NetworkManager, whether Wi-Fi is on, the networks the machine sees and
which it's on, and join one, with its password typed on the skin's
keyboard when it needs one ([`wifi.clj`](src/sauron/wifi.clj),
[`wifi.sh`](resources/sauron/wifi.sh)). It joins on the Wi-Fi device seeing
the network best, and NetworkManager keeps it, for any Wi-Fi device (a
USB adapter plugged in elsewhere too); one that didn't work isn't kept.
Networks wanting more than a password (802.1X) can't be joined there. The
password only goes to nmcli: never in a log, nor in an answer.

## Restarting

Asked to, sauron restarts itself once its answer was said: its voice, through
its hands, then its brain, by exiting with status 75. That only works as a
systemd service that starts it again then: the NixOS module's does
(`RestartForceExitStatus=75`). Its skin can ask too, right away (`POST
/v1/actions/restart`).

## Updating

Asked to, at its skin, or with `sauron update`, sauron updates itself to the
latest sauron pushed. On NixOS that's `services.sauron.update`: a root service
(`sauron updater`) locks the system's flake with sauron's input at its latest,
in a lock of its own, and builds the system with it, as the flake's owner.
With something new, once nobody is talking to sauron, it switches to it
(staying in the specialisation the machine runs, if it's one), and waits for
the new sauron to answer, as its new revision, and for sauron-voice, when it
was there, to be done loading its models. Then the flake gets the new lock;
otherwise the machine goes back to the previous system.

Asked by voice, it only says it's updating, unless there was nothing new or
it failed, and sauron-voice plays a sound once it's back. `sauron update`
follows it to the end, and starts the service itself when sauron doesn't
answer. How it goes is in the `update.status` file, which whoever watches
sauron sees (`update` in `/v1/events`).

## Connecting things

What sauron connects to, its integrations ([`integrations.clj`](src/sauron/integrations.clj)),
all connect the same way ([`connect.clj`](src/sauron/connect.clj)): the
ChatGPT subscription (`openai`), your computers (`computer`),
[YouTube Music](#youtube-music) (`youtube-music`), and
[MCP servers](#mcp-servers), [Home Assistant](#home-assistant) among them.
Someone at sauron opens a window for one, on its screen (Integrations, in its
actions), by asking it ("connect my computer"), or with `sauron connect ID`.
For 10 minutes, sauron listens on the network (`integrations.host`, `.port`),
where a page follows the steps (sign in, enter a code, run a command),
behind a random token, only in the link and QR code on sauron's screen and in
the CLI: `http://192.168.15.10:8485/c/K7Q2M9AB4X`. Open it on any phone or
computer at home. Once it's connected, or the window closes, sauron leaves
the network again. One at a time: opening another closes the first.

What's connected stays in `integrations.json`, in the state directory, and
the tokens apart, in `secrets/` (both only sauron can read). `sauron
integrations` lists it, and `sauron disconnect ID` disconnects it (signing
out, forgetting a computer, stopping a server).

## Computers

sauron can act on your other computers: tell how one is doing, show a
notification on it, open a link or a file there, control what plays and the
volume, lock its screen, suspend it, turn it off, wake it up (Wake-on-LAN,
if it's wired and set up for it), or run a command. Linux ones, for now.

To pair one, let it at sauron: "Add a computer" on its screen, or `sauron
connect computer` ([connecting](#connecting-things)). For 10 minutes, sauron
listens on the network for it, and serves what pairs it. In a terminal on
the computer, run what sauron's screen says:

```sh
curl -fsS 192.168.15.10:8485 | bash
```

Or open that address in its browser, which says so. There's nothing to
install: it takes bash, curl and an SSH server. Both screens show a code:
when it's the same, allow it at sauron.

The computer then lets sauron in over SSH, with a key of sauron's own (in its
state directory), only from sauron's network, and only to run its hands
there: a copy of what sauron served
([`computer.sh`](resources/sauron/computer.sh), bash), which pairing keeps
in `~/.local/share/sauron`. It decides what sauron may do there, in
`~/.config/sauron/hands.json`. By default:

```json
{"allow": ["status", "notify", "open", "media", "volume", "lock"],
 "ask": ["suspend", "power-off", "shell"],
 "deny": []}
```

What's asked shows a notification there (`notify-send`): clicking it (with
dunst, the middle button) or its Allow button allows it, and nobody doing
so in 30 s denies it. Pairing with `| bash -s -- --trust` allows
everything; `--name` says what sauron calls it (its host name by default),
`--ssh-port` where its SSH server listens, and `--host-key` its host key,
when it isn't in `/etc/ssh`. Suspending it and turning it off also take
sudo without a password there, or polkit allowing them.

`sauron integrations` lists them. `sauron disconnect computer:NAME` forgets one,
which then stops letting sauron in, if it can be reached. Once sauron changes
how it talks to its hands, the computers paired before say so: pair them
again.

## MCP servers

sauron can use the tools of [MCP](https://modelcontextprotocol.io) servers,
each one an integration, connected [like the rest](#connecting-things).
Its catalog ([`catalog.clj`](src/sauron/catalog.clj)) has them as the
official MCP Registry's `server.json`: those that come with sauron, in
`resources/sauron/integrations/` ([Home Assistant](#home-assistant), for
now), and those you add, in the state
directory (`catalog/`):

```sh
sauron integrations search weather                # the MCP Registry: it can take 20 s or more
sauron integrations add io.github.foo/weather-mcp # its latest version there
sauron integrations add npm:weather-mcp@1.2.3     # a package, its version pinned
sauron integrations add pypi:weather-mcp==1.2.3
sauron integrations add https://mcp.example.com/mcp
sauron connect weather-mcp
```

sauron doesn't check what you add: a package runs code from npm or PyPI, and
a remote server gets what sauron sends it. Its screen and `sauron integrations`
say which you added, and which are in the cloud (remote, outside your
network). `sauron integrations remove ID` disconnects one and forgets it.

Connecting one asks on sauron's page for what it needs, if anything: its
environment variables, headers, or parts of its address, warning about the
secret ones, which cross the network as they are. A remote server that
wants sauron to sign in gets OAuth ([`mcp_auth.clj`](src/sauron/mcp_auth.clj)):
sauron finds its authorization server, which knows sauron by its client ID
metadata document (the relay page's `client.json`), or lets sauron register
(dynamic registration), or else takes a client id you made there, asked in
a form. The browser signs in, on any phone or computer, and comes back
through the project's relay page ([`pages/`](../pages/README.md),
`integrations.relay`), which sends it on to sauron's page on the network.
PKCE always, the issuer checked, the resource named. The tokens refresh on
their own; once they can't, connect it again.

Packages run in sauron's runner (`sauron mcp --socket PATH`,
[`runner.clj`](src/sauron/runner.clj), `integrations.runner`), apart from
sauron, which installs them with `npx` and `uvx` the first time they run.
Without it, sauron only has remote servers. Those are reached over
Streamable HTTP: https, or http on the local network. sauron speaks MCP
2026-07-28, and the handshake of the revisions before (down to 2025-03-26)
with servers that don't know it ([`mcp.clj`](src/sauron/mcp.clj)). A server
starts the first time it's used, and stops after 10 minutes without calls.
What its tools are is kept in the state directory (`tools/`), so the model
sees them without starting it.

### What the model sees

A server's tools are named `<prefix>__<tool>` (its id, 64 characters at
most), and the model sees the first 40, unless its catalog entry says
which. Their annotations say what they do (read-only, destructive,
open-world: what it answers may carry someone else's text, like mail or a
page), but open-world only counts for servers that come with sauron: the
tools of those you add are taken as open-world, whatever they say.

- Each tool is allowed, asked first, or denied. Destructive ones ask by
  default, the rest are allowed.
- Asked first, a call doesn't run: the model asks you, and once you say
  yes, calls it again, which runs (the same call, in the same
  conversation, within 5 minutes). sauron's screen asks too, unless
  something else is on its card: Allow there says yes for you.

`sauron tools ID` lists a server's tools, what sauron does with each, and
whether the model sees it; `sauron tools ID TOOL allow|ask|deny|show|hide`
changes that (`default` puts it back), kept in `tools.json`.

A server may ask for something in the middle of a call
([`elicit.clj`](src/sauron/elicit.clj)): a form, filled in on sauron's page
(its link and QR code on the card), or a page to open (its QR code on the
card, then Done). Nobody answering in 3 minutes cancels it.

### Home Assistant

The first integration that comes with sauron
([`home-assistant.json`](resources/sauron/integrations/home-assistant.json)).
Home Assistant needs its "Model Context Protocol Server" integration
(Settings, Devices & services, Add integration), and sauron only sees the
entities exposed to Assist there. sauron uses `/api/mcp/assist`, or
`/api/mcp` on older ones, which may only let Home Assistant's admins in:
then sign in as one, or update it.

To connect it, ask sauron ("connect Home Assistant"), tap it in Integrations
on its screen, or run `sauron connect home-assistant`. sauron looks for it on
the network ([`mdns.clj`](src/sauron/mdns.clj): avahi's daemon, with
`avahi-browse`, else a query of its own), and its page asks for its
address, filled in with what it found. Then whoever connects signs in on
Home Assistant's own page, which comes straight back to sauron's page: sauron
is a client there by its address on the network
(`http://192.168.15.10:8485/`), so there's no relay page and nothing to
register. The page's other way is pasting a long-lived token (in Home
Assistant, your profile, Security), which crosses the network as it is.
The connection takes the name Home Assistant has for the home. Its tokens
refresh on their own, and disconnecting revokes them (a pasted token stays:
delete it in Home Assistant).

What you ask goes to Home Assistant's own conversation agent first
([`assist.clj`](src/sauron/assist.clj)): Assist, which matches sentences
against its own, without a model, in milliseconds. When it acts on it
("liga a luz da cozinha"), its answer ("Ligado") is sauron's, seconds
sooner, and the model sees it in the conversation later. Otherwise the
model answers, as usual: when it doesn't understand, or answers a
question, as it only knows what Home Assistant knows, not what sauron
remembers. Its sentences know the names, areas and aliases Home Assistant
has, and lights as lights: a switch with a lamp on it is one once shown
as a light there. `assist.enable` turns it off. If the OAuth token needs
refreshing, only the turn starting a refresh waits for it (up to 150 ms).
If it isn't ready, sauron goes to the model without waiting further. Only the
refresh continues in the background; it never sends the original command.

### Lights

The model has one tool for lights, `lights`
([`capabilities.clj`](src/sauron/capabilities.clj)), whatever is behind it:
it turns them on or off, sets their brightness, color or color temperature,
and tells how they are. It goes through the first connected integration
that comes with sauron and maps lights (Home Assistant, for now). It's sauron's
own, so it never asks first. Home Assistant matches the names and areas
said against its own and their aliases (add some there for the names you
use), and knows colors only by their English names, which the model
passes.

Next to it are Home Assistant's own tools, `ha__...`, for the rest of the
home, under the rules [above](#what-the-model-sees): those that change
things and that Home Assistant doesn't mark as non-destructive ask first,
but for those its entry allows (`GetLiveContext`, turning things on and
off, `HassLightSet`, setting the temperature). Turning on and off also
opens and closes covers (a garage door) and locks and unlocks locks:
expose to Assist only what sauron may do that to without asking, or have
them ask first (`sauron tools home-assistant TOOL ask`).

### What sauron reads in its own entries

The `_meta` of the entries that come with sauron (`io.github.ericdallo.sauron`)
says more than `server.json` does:

- `id`, `prefix`, `icon`, `about` (a line for the screen), `cloud`.
- `connect`: its ways, each a list of steps (`discover`, what answers on
  the network; `form`; `oauth`, at an authorization server on the
  network) and the `headers` they make (`Bearer {token}`), the
  `{variables}` in them and in its remotes' addresses filled in by the
  steps. Its remotes are tried in order, the next on a 404.
- `name`: where to read what the connection is called.
- `errors`: what to say when it answers a status (404: no MCP server yet).
- `capabilities`: what `lights` and `music` call of it, and with what.
- `policy` and `show`: its tools' default modes, and which the model sees;
  or `hide`, which it doesn't (Home Assistant's clock, timers and
  broadcasts: sauron has its own).

A tool named there also matches a server's ending in `__` and that name
(`intent__HassTurnOn`), as Home Assistant's change by version.

## Weather

The model has a `weather` tool ([`weather.clj`](src/sauron/weather.clj)),
quicker than searching the web: what it's like now, the next hours (every
3), and up to 7 days, from [Open-Meteo](https://open-meteo.com) (no key;
its data CC BY 4.0). At home (`location`) when nothing's said, or a place
by its name, found with Open-Meteo's geocoding: of those by that name, the
one the rest of what was said names ("Pinheiros, Espírito Santo"), or the
nearest home within 150 km (a neighborhood, a park, a town nearby), or else
the first (Paris). A forecast is kept 10 minutes. The skin shows a card of
it for a while.

The home's also comes with every question, for sauron to answer about it at
once: calling the tool takes the model a request more. sauron looks it up in
the background, every 10 minutes, so no question waits for it, and leaves it
out once it's half an hour old (Open-Meteo out of reach): then there's the
tool. The built-in prompts have the model end an answer telling of it with
`☁`, which sauron takes out, to show the card.

## Timers

The model has a `timers` tool ([`timers.clj`](src/sauron/timers.clj)): a
timer (after a while), an alarm or a reminder (at a time, in sauron's time
zone, up to a week ahead), with a label and what to say when it goes off;
listing them, and cancelling one. Each goes off on time, whether or not
anyone talks to sauron: sauron-voice plays its alarm sound and says it (`say`,
over `GET /v1/voice/commands`, once it's done answering if it is), again
every 20 s, 3 times at most, until someone stops it: by saying sauron's
name, touching its face or Stop on the screen (the `listen` and `stop`
actions). Several going off together are said together. They're kept in
`timers.json`, in the state directory: one that went off while sauron was
away goes off once it's back, if that was less than 10 minutes ago. The
skin shows them, counting down, their labels only with captions. Never
logged: their labels, nor what they say.

## Music

The model has one tool for music, `music` ([`music.clj`](src/sauron/music.clj)),
whatever plays it: `play`, `pause`, `resume`, `stop`, `next`, `previous`,
`volume` (0 to 100, or up or down by some) and `status` (what's playing).
What to play comes as you said it, with its `kind` when the model knows it:
`song`, `album`, `playlist`, `artist`, `my-playlist` (one of yours, by its
name) or `liked` (your liked songs), maybe shuffled. Like `lights`, it's
sauron's own: it never asks first. Through sauron-music, `play` answers once
the song's clock moves (yt-dlp takes a second or two), or says why nothing
plays, when sauron-music says a song couldn't play, so that sauron never says
it's playing what it isn't.

What plays it, its providers, are integrations:

- **YouTube Music**, sauron's own ([below](#youtube-music)), playing through
  sauron-music, its player ([`music/`](../music/README.md), `music.socket`),
  on sauron's speaker. Only there with sauron-music.
- **MCP servers** whose entry, one that comes with sauron, maps `music` in its
  `capabilities` ([above](#what-sauron-reads-in-its-own-entries)), as Home
  Assistant's maps `lights`: `play` (`{query}`, `{kind}`), `pause`,
  `resume`, `next`, `previous`, `stop`, `volume` (`{level}`, `{change}`)
  and `status`, at least `play`. A Spotify server would plug in that way,
  with an entry and no code. None comes with sauron yet.

What plays is the one `music.provider` names, changed by asking ("play
music on Spotify from now on"); else the first connected (YouTube Music with
your account, then the servers in catalog order); else the first there. The
tool only offers what that one can do.

### YouTube Music

It searches and plays with no account: a song (then what YouTube Music
plays after it), an album, a playlist, an artist's top songs, up to 100 in
the queue. Connecting your Google account adds your playlists and liked
songs ([`youtube_music.clj`](src/sauron/youtube_music.clj)): ask sauron
("connect YouTube Music"), tap it in Integrations on its screen, or run
`sauron connect youtube-music`. The card shows a code, to enter at Google's
page (`google.com/device`) on a phone or computer.

That takes a Google client of type "TVs and Limited Input devices": the
one sauron was given in its environment
([for every sauron of a home](#a-google-client-for-sauron)), or one you made,
which sauron's page asks for first: make it the
[same way](#a-google-client-for-sauron).
While its consent screen is in testing, only its test users can sign in,
and the sign-in lasts 7 days.

YouTube Music refuses sauron's sign-in for its own API (ytmusicapi's), so
your library comes through the YouTube Data API v3: your playlists, a
playlist's songs, and the music you liked (your likes on YouTube in its
Music category, as YouTube Music shows them: not the podcasts or other
videos). Not your saved albums or history, for now. The tokens refresh on
their own; once they can't, connect it again. Disconnecting revokes them.

### While sauron listens

While sauron-voice hears someone after its name (or a touch), waits for them
after being called or asking something, and while sauron answers aloud, the
music goes down, to 20 of 100, then back once it waits for its name again.
It's the brain's doing, from what sauron-voice says it's doing: sauron-voice
knows nothing of the music. Touching sauron's face while it answers stops it,
and pauses the music (`POST /v1/actions/stop` does too). Calling it by
name while it answers stops it too, the music staying on, down while it
listens ([voice/](../voice/README.md)).

sauron also tells sauron-voice whether its player plays (`GET
/v1/voice/commands`, `music`), as it listens for its name differently over
music: it asks the player right after each music action it takes and after
the stop action, every 5 s while it last saw it playing (the queue ends,
someone pauses it), and once a minute otherwise (something played it
without sauron). Paused, stopped, or no player answering: not playing. On
NixOS, sauron's music also goes through an echo canceller, which keeps it
out of sauron-voice's mic ([body/](../body/README.md#music)); elsewhere,
sauron-voice still hears it, and over loud music sauron may hear its name less.

### On its screen

Even so, on a laptop's speaker sauron can't hear its name over its own music
([plans/voice.md](../plans/voice.md#music)): while it plays, it's
controlled at sauron's screen. The same checks tell whoever watches sauron
(`/v1/events`, `music`) what its player plays: `{"state", "title",
"artist", "album", "positionS", "durationS", "volume", "ducked", "index",
"count", "provider", "at"}`, `state` being `playing`, `paused` or `idle`
(without a song then), `positionS` where the song was `at`; `null` without
a player, or while it doesn't answer. It's sent when anything but the
position changes, and while it plays every 5 s or so: the skin moves the
clock itself in between. Titles aren't what anyone said, so they go
without captions, but sauron never logs them. The skin's buttons go through
`POST /v1/music`, and it lists what to play with `GET /v1/music/library`:
the user's playlists (or liked songs) through what plays, with their
account, then plays one by its `id`.

### Speakers

At its skin (Speakers, in its actions), the music and sauron's voice can play
on different speakers: the music on a Bluetooth speaker, say, and sauron on
the machine's own. sauron-voice says which there are, as its session's
PipeWire has them ([voice/](../voice/README.md)). The music plays on the
session's default speaker, and picking one for it makes it the default
(WirePlumber keeps it, and goes back to it when it's back). sauron's voice
plays with the music, or on the one picked for it, kept in `voice.json`
(PipeWire plays it on the default while that one isn't there). The volume
sauron changes, through its hands, is the one of the speaker it speaks on;
the music has its own.

### A Google client for sauron

Given to sauron, a client lets whoever connects YouTube Music do it with just
a code. To make it, once:

1. Create a project in the [Google Cloud console](https://console.cloud.google.com),
   and enable the YouTube Data API v3 in it.
2. Configure its OAuth consent screen: External, with the scopes
   `youtube`, `openid` and `email`, and publish it. In testing, only the
   test users listed can sign in, and their refresh tokens expire after 7
   days. Until Google verifies the app, its sign-in shows a warning, and
   it's capped at 100 users.
3. Create an OAuth client ID of type "TVs and Limited Input devices".
4. Give sauron its ID and secret in its service's environment, like an API
   key: `SAURON_GOOGLE_CLIENT_ID` and `SAURON_GOOGLE_CLIENT_SECRET`, in
   `/etc/sauron/secrets.env` on NixOS, then restart sauron. Never in the
   repository: though Google doesn't treat this kind of client's secret as
   confidential, scanners take it for a leak, and Google may revoke it.

The Data API's daily quota is the project's, shared by every sauron using its
client.

## The prompt

The system prompt is a [Selmer](https://github.com/yogthos/Selmer) template,
one for each place sauron can live in (the `place` setting):
[`home.md`](resources/sauron/prompts/home.md), a home's voice assistant
everyone there talks to (a station), or
[`desktop.md`](resources/sauron/prompts/desktop.md), on its user's own
computer, which it helps them with (the desktop's skin sets it). Both
include how it answers, [`answers.md`](resources/sauron/prompts/answers.md)
(read aloud, or written: asked in the desktop's panel, in Markdown; what
takes several steps, it goes through with its tools first), and what it
remembers, [`memory.md`](resources/sauron/prompts/memory.md). They
give sauron a character of its own (warm, curious, with a dry humor, getting
to the point), which `instructions` can add to. What it learns from
conversations, it's asked with
[`learning.md`](resources/sauron/prompts/learning.md), which knows the place
too.

What it knows of the machine it runs on, it reads itself, sandboxed as it is
([`place.clj`](src/sauron/place.clj)), at start and every 10 minutes: its
name (`/etc/hostname`), its system (os-release), its kernel, what hardware
it is (the firmware's DMI, or the device tree), and who's at its screen (the
seat's active session, through `loginctl`). `sauron status` shows it. What
the sandbox hides, like its memory and CPU, the `system_status` tool tells.

| Variable | What it holds |
| --- | --- |
| `name`, `language`, `timezone`, `place` | As set (`timezone`: the system's when it isn't) |
| `location` | `"São Paulo, SP, BR"`; null when it isn't set |
| `now` | `"Thursday, October 15, 2026, 09:05"`: the built-in prompts leave it out, as sauron says it before each question, and a prompt that changes every minute can't be cached |
| `model` | The AI model answering, like `"gpt-6-luna"` |
| `web_search`, `weather`, `hands` | Whether it can search the web, has the weather tool, and has [hands](#hands) |
| `memory` | What it remembers, a list of sentences; null when nothing |
| `written` | Whether the answer is read on a screen (the desktop's panel) rather than aloud |
| `machine` | What it knows of its machine: `hostname`, `os` (`"NixOS 26.11 (Zokor)"`), `distro` (os-release's `ID`, `"nixos"`), `kernel` (`"Linux 7.2.10"`), `arch`, `model` (`"ASUS Zenbook S14 UX5406AA"`), `chassis` (`"laptop"`, `"desktop"`...), who's at its screen (`user`, `desktop`, `display`: `"Wayland"` or `"X11"`), and `about`, it all in a line; what it can't tell left out |

```nix
services.sauron.settings = {
  instructions = "Call me sir. You're a bit sarcastic."; # added to the prompt
  # Or a whole new one:
  # systemPrompt = builtins.readFile ./my-prompt.md;
  # Or a file on the server, read on every question:
  # systemPromptFile = "/etc/sauron/prompt.md";
};
```

## Settings

From a JSON file (`sauron serve --config`, or `$SAURON_CONFIG`), or
`services.sauron.settings` on NixOS, merged over the defaults in
[`config.clj`](src/sauron/config.clj). It won't start with a bad setting, and
says which one.

| Setting | Default | Notes |
| --- | --- | --- |
| `name` | `"sauron"` | What it calls itself, and its wake word |
| `place` | `"home"` | Where it lives, which picks its [prompt](#the-prompt): `"home"`, a home's assistant everyone there talks to; `"desktop"`, its user's own computer (the desktop's skin sets it) |
| `language` | `null` | Like `"English"`. `null`: whatever you speak |
| `timezone` | `null` | Like `"America/Sao_Paulo"`. `null`: the system's |
| `location` | `null` | `{ city; region; country; }`, for the prompt and web search. `null`: it asks when it needs it |
| `systemPrompt` | `null` | Replaces the prompt template |
| `systemPromptFile` | `null` | The same, from a file read on every question |
| `instructions` | `null` | Added to the prompt |
| `provider` | `"openai"` | The only one for now |
| `maxHistoryMessages` | `20` | Messages kept per conversation |
| `conversationTtlMinutes` | `10` | Idle time before a conversation is forgotten: sauron's last turns leave its [skins](../skins/README.md) then, once nobody talks to it |
| `memory.learn` | `true` | Whether it also [remembers by itself](#changing-it-by-asking) what's worth it, from conversations once they go quiet: a request to the model each |
| `server.host`, `server.port` | `"127.0.0.1"`, `8484` | |
| `server.allowedHosts` | `["localhost", "127.0.0.1", "[::1]"]` | Names clients may reach it by (the `Host` header) |
| `nrepl.enable`, `.host`, `.port` | `false`, `"127.0.0.1"`, `1667` | For development: any local user can run code in sauron |
| `hands.socket` | `null` | Unix socket of its [hands](#hands) |
| `skin.dir` | `null` | Files of its [skins](../skins/README.md), each skin's page served at its folder (`/station/`, where `/` sends) |
| `skin.captions` | `false` | Whether the skins show what's said |
| `skin.screenOffMinutes` | `10` | How long the station's screen stays on once nothing happens: then it [turns off](../skins/station/README.md#its-screen), to save energy, or goes dark or dims (`skin.screenOff`). `null`: it stays on |
| `skin.screenOff` | `"auto"` | How it turns off: `"auto"`, dark (a dim clock, its signal and its own speakers kept) while sauron's voice plays through them (HDMI, DisplayPort), else off; `"dark"`; `"dim"` (sauron as ever, dimmed, its signal kept); or `"off"` |
| `update.status` | `null` | Where the update service says how an update goes: with it and hands, sauron can [update itself](#updating) |
| `music.socket` | `null` | Unix socket of sauron-music, the player it plays [music](#music) with. `null`: it plays nothing itself |
| `weather.enable` | `true` | Whether the model has the [weather](#weather): its tool, and the home's with each question |
| `weather.geocodingUrl`, `weather.forecastUrl` | Open-Meteo's | Where it finds places, and their forecasts |
| `assist.enable` | `true` | Whether a connected Home Assistant does what it understands by itself, before the model ([Home Assistant](#home-assistant)) |
| `music.provider` | `null` | What plays music, by its id: `youtube-music`, or a connected integration's. `null`: the first connected, else the first there. Also changed by asking |
| `computers.ssh` | `"ssh"` | The ssh it reaches its [computers](#computers) with. The `ssh-keygen` next to it makes sauron's key |
| `integrations.host`, `.port` | `"0.0.0.0"`, `8485` | Where it listens while someone at sauron [connects something](#connecting-things), and only then: its page, and what pairs a computer |
| `integrations.runner` | `null` | Unix socket of its runner (`sauron mcp`), which runs [MCP servers](#mcp-servers) from npm and PyPI apart from it. `null`: only remote ones |
| `integrations.relay` | `"https://ericdallo.github.io/sauron/oauth/"` | The relay page OAuth comes back through, ending in `/`: its `client.json` is sauron's client ID metadata document. A fork has its own ([`pages/`](../pages/README.md)) |
| `stateDir` | `null` | What's connected and its tokens, changed settings, memory, the mic's switch, usage, computers, the MCP servers you added (`catalog/`), their tools (`tools/`) and your choices for them (`tools.json`). `null`: `$STATE_DIRECTORY` or `~/.local/state/sauron` |
| `providers.openai.auth` | `"auto"` | `"subscription"` or `"api-key"` to force one |
| `providers.openai.model` | `"gpt-6-luna"` | Model with an API key |
| `providers.openai.subscription.model` | `"gpt-6-luna"` | Model with the subscription |
| `providers.openai.reasoningEffort` | `"low"` | Lower is faster |
| `providers.openai.serviceTier` | `null` | `"priority"`: faster answers (with gpt-6-sol on the subscription, the first words 0.2 to 0.3 s sooner, a tool's answer 1 s), for about 5 times as much of a ChatGPT subscription's limits, or a higher price with an API key |
| `providers.openai.webSearch.enable` | `true` | |
| `providers.openai.maxTokens` | `2048` | Reasoning included (API key only) |
| `providers.openai.timeoutMs` | `60000` | How long OpenAI may take to start answering, or to send more |
| `providers.openai.apiKeyEnv` | `"OPENAI_API_KEY"` | |
| `providers.openai.prices.models` | `{"gpt-6-luna": {"input": 0.10, "cachedInput": 0.01, "output": 0.50}}` | USD per million tokens, to estimate what the API key spent |
| `providers.openai.prices.webSearch` | `0.01` | USD per web search |
| `providers.openai.baseUrl` | `"https://api.openai.com"` | |
| `providers.openai.subscription.baseUrl`, `.authUrl`, `.callbackPort` | Codex backend, `"https://auth.openai.com"`, `1455` | |

API keys never go in the settings: on NixOS they'd end up in the
world-readable Nix store.

## HTTP API

What the CLI, sauron-voice and the skin use ([`api.clj`](src/sauron/api.clj)).
JSON keys are lowerCamelCase.

| Request | Does |
| --- | --- |
| `POST /v1/chat` `{"message", "conversationId", "new", "said", "cutOff", "written"}` | Answers as streamed text, or as server-sent events with `Accept: text/event-stream` (`text`, `tool`, then `done` or `error`). `new` starts over; `said` is the question as heard, shown with captions; `cutOff`, what of the last answer was said aloud before it was cut off: the conversation keeps only that of it; `written`: `true` when the answer is read on a screen (the desktop's panel), with Markdown and the details it needs, rather than read aloud. Hanging up stops the turn, as stopped rather than failed, keeping what was asked and answered so far; so does the `stop` action for a written one, which then ends with an `error` event saying `"stopped": true` (plain text: `[stopped]`) |
| `GET /v1/status` | `name`, its `revision`, its `place`, what it knows of its `machine` (see [the prompt](#the-prompt)), `provider`, `model`, the account, `changed` settings, `usage`, whether someone is talking to it (`busy`), what sauron-voice is doing (`voice`, `null` when it isn't there), and how the last update goes (`update`) |
| `DELETE /v1/settings` | Puts the settings changed by asking back |
| `GET /v1/models` | `{"models": [{"id", "description", "current"...}]}` |
| `GET /v1/integrations` | `{"integrations": [{"id", "title", "heading", "about", "icon", "ways", "multiple", "connections"}], "connect"}`: what it can [connect to](#connecting-things), [MCP servers](#mcp-servers) with `"mcp": true`, `added` (you added it) and `cloud`; what's connected (`{"id", "name", "detail", "status", "addedAt"}`, `status` being `connected` or `signed-out`, `detail` like `12 tools`); and the last session |
| `POST /v1/integrations` `{"name"}`, `{"package"}` or `{"url"}` | Adds an MCP server: its name in the MCP Registry, `npm:pkg@1.2.3` or `pypi:pkg==1.2.3`, or its address. `{"id", "integration"}`; a 400 saying why it can't run here, a 502 when the registry doesn't answer |
| `DELETE /v1/integrations/<id>` | Removes an MCP server you added, disconnecting it first: `{"id", "removed"}` |
| `GET /v1/integrations/search?q=...` | Servers of the MCP Registry whose name holds it, up to 20: `{"servers": [{"name", "title", "description", "version", "runs"}]}`, `runs` being `npm`, `pypi`, `remote`, or null when sauron can't run it. The registry can take 30 s; a 502 when it doesn't answer |
| `POST /v1/integrations/<id>/connect` `{"way"}` | Opens a session connecting it (`way`: its usual one without), or goes on with the one open: `{"integration", "heading", "way", "status", "step", "link", "until"...}`, `step` saying what to do now (`{"kind": "device-code", "code", "url"}`, `{"kind": "oauth", "url", "backTo"}`, `{"kind": "form", "fields"}`, `{"kind": "script", "command"}`, `{"kind": "confirm", "question", "detail"}`, `{"kind": "link", "url", "message"}`...), `link` its page on the network. Asking first and what a server asks for open sessions too (`integration` `ask` and `elicit`) |
| `GET /v1/connect` | The last session, the same way (`status`: `open`, `done`, `denied`, `expired`, `cancelled` or `failed`), without what only its page shows; `{}` before any |
| `DELETE /v1/connect` | Cancels it |
| `POST /v1/connect/allow`, `POST /v1/connect/deny` | Allows what its step asks to be allowed (a computer, its `code` the same on both screens; a tool call asked first; a page opened, done), or not |
| `DELETE /v1/connections/<id>` | Disconnects it: signs out (`openai`), forgets a computer (`computer:NAME`) after asking it to stop letting sauron in, if it can be reached (`{"name", "unpaired"}`), or stops an MCP server, revoking its tokens when it can |
| `GET /v1/connections/<id>/tools` | An MCP server's tools: `{"tools": [{"name", "title", "description", "mode", "defaultMode", "shown", "defaultShown", "readOnly", "destructive", "openWorld"}]}`, `mode` being `allow`, `ask` or `deny`. A 404 when it isn't one |
| `PUT /v1/connections/<id>/tools/<name>` `{"mode", "show"}` | Sets either or both (null: back to the default), kept in `tools.json`: the tool, as above |
| `GET /v1/qr?text=...` | Its QR code, as SVG, for the skin |
| `GET /v1/events` | What it's up to, as server-sent events: a `snapshot`, then each change ([`events.clj`](src/sauron/events.clj)), what its player plays included (`music`, [on its screen](#on-its-screen)) |
| `POST /v1/voice` `{"state", "conversationId", "heard", "direction"}` | sauron-voice saying what it's doing, with captions what it heard, and where who talks to sauron is (degrees to the right of straight ahead, as its ReSpeaker hears them). Answers `{"captions", "name"}` |
| `GET /v1/voice/commands` | What sauron-voice is asked, as server-sent events: a `snapshot` with whether its `mic` is `"on"` or `"off"`, whether sauron's `music` plays (`true` or `false`) and the `speaker` it speaks on (a name, or `null`: its own), then `mic`, `music` or `speaker` when one changes, `listen` (now, without its name), `send` (what's being said is over: take it as it is), `stop` (answering), `say` `{"text", "sound"}` (now, though no one asked, after an earcon: a [timer](#timers) going off) and `speakers` `{"id", "music"}` (which there are, making `music` the default first, if given) |
| `POST /v1/voice/speakers` `{"id", "speakers"}` or `{"id", "error"}` | sauron-voice saying which [speakers](#speakers) there are, as asked: `[{"name", "label", "kind", "default"}]`, `kind` being `bluetooth`, `usb`, `hdmi`, `headphones` or `speaker` |
| `POST /v1/music` `{"action", "query", "kind", "shuffle", "level", "change", "id"}` | Does it through what plays [music](#music), as the `music` tool takes them: `{"provider", "text"}`, `text` saying what it did. `id`, with its `kind` (`song`, `album`, `playlist` or `my-playlist`), plays exactly that, like one from the library. A 400 without a known `action`, with a bad `id`, or saying why it can't |
| `GET /v1/music/library?kind=playlists` | The user's playlists (or `kind=liked`, their liked songs) through what plays [music](#music), with their account: `{"items": [{"kind", "id", "title", "artist", "count"}]}`. A 409 without it (`{"error", "connect": "youtube-music"}`), or without a player; a 502 when YouTube doesn't answer |
| `POST /v1/actions/<name>` | Does it now: `listen`, `send` and `stop` (sauron-voice: to listen now, without its name; to take what's being said as it is, a second click; to stop answering, written turns too. `listen` and `stop` stop the [timers](#timers) going off, `stop` also pauses the music), `mic` `{"on"}`, `speakers` (`{}` tells which there are, `{"music": name}` plays the music on one, `{"voice": name}` sauron's voice, `null` back with the music: `{"speakers", "voice"}`, see [Speakers](#speakers)), `volume` (of the speaker sauron speaks on: `{"level"}`, `{"change"}`, `{"mute"}`, or `{}` to tell it), `wifi` (with hands: `{}` tells it, `{"rescan": true}` after looking again, `{"on": true}` after turning it on, `{"connect": a network's name, "password"}` after joining it: `{"radio": "on" or "off", "devices": [{"device", "state", "connection"}], "networks": [{"ssid", "signal", "security", "device", "active", "saved"}], "joined"}`, `security` being `open`, `password` or `enterprise`, see [Wi-Fi](#wi-fi)), `new-conversation` (forgets them all), `connect` `{"integration", "way"}` (opens a session, like `POST /v1/integrations/<id>/connect`), `update` (starts [updating](#updating), unless it is: `{"started"}`), `restart` (sauron, as a systemd service), `reboot` or `power-off` (the machine). Answers `{"ok": true}` or what changed, or a 400 saying why it can't here. `/v1/events` has the ones it can (`actions`) |
| `GET /`, `GET /<skin>/` | With `skin.dir`, the [skins](../skins/README.md): `/` sends to `/station/` |
| `GET /health` | `ok` |

An error before the answer starts is a 502 with `{"error"}`. One in the
middle of it ends the text with `[error] ...`, or comes as an `error` event.

While a session is open, sauron also listens on `integrations.port`, on the
network: the session's page at `/c/<token>`, which asks `/c/<token>/state`
how it goes, and posts what's entered there as JSON; `/c/callback`, where
a browser signing in may come back to (straight, or through the relay
page); and while a computer pairs, what
pairs it at `/` (and a page saying to run it, for browsers), then answers
it in text the script reads, a line of `key=value` each
([`pairing.clj`](src/sauron/pairing.clj)).

## Security

- There's no login: it only listens on localhost, and any local user can
  use it. Web pages can't, since requests need an allowed `Host` and POST,
  PUT and DELETE need `Content-Type: application/json` (no CORS).
- On NixOS it runs as a dynamic user, in a tight systemd sandbox.
- Tokens, changed settings and memory are only readable by it. Logs never
  have what's said, nor what it learned, only which tools ran.
- Its hands can do anything their user can (on NixOS, anything at all),
  without asking. So can anyone who runs code in sauron with `nrepl.enable`,
  and any local user can take its actions, like restarting the machine
  (`POST /v1/actions/<name>`).
- What the model reads can steer it: a page found searching the web, what
  an MCP server answers. Nothing it read holds back what it does next in
  that turn (it once did, and sauron couldn't look a song up and play it),
  so a page written to fool it could have it use any of its tools, its
  hands included. Destructive MCP tools still ask first, unless their entry
  allows them, as Home Assistant's allows turning things on and off. What
  sauron learns by itself, once a conversation is quiet, leaves out the
  answers of turns that read such things.
- Updating runs what was pushed to sauron's flake input, as root: whoever can
  push there runs code on the machine, once someone asks for an update.
- sauron only listens on the network while someone at it connects something,
  for 10 minutes at most, its page behind a random token that only its
  screen and its CLI show. It's plain HTTP: codes to enter at a provider,
  and those a browser brings back from signing in, which are useless without
  what sauron keeps (PKCE), cross it safely.
- A computer pairing has to be allowed at sauron, with the same code on both
  screens: one in between swapping keys can't make them match. But the
  script sauron serves for that goes over plain HTTP: someone who can
  intercept the network in those minutes could swap it for anything, which
  would run as the computer's user, and show the right code. Pair on a
  network you trust. Then anyone who can talk to sauron, or reach it as a
  local user, can ask it for what that computer allows, as its user. What
  it asks first needs someone at the computer.
- MCP servers you add aren't checked by sauron: they're your call. Packages
  run in the runner, apart from sauron: on NixOS a dynamic user of its own,
  with no access to sauron's state or anyone's home, and the only place
  memory may be both writable and executable (Node's JIT). Remote servers,
  those in the cloud above all, see what sauron sends them. A server only
  gets its own secrets, from `secrets/`: in its environment, or its
  headers. What it asks for in a form crosses the network in plain HTTP,
  like a secret typed while connecting it.
- What servers answer is untrusted, like a web page (above): destructive
  tools ask first. What tools are given and answer is never logged.
- sauron-music runs in the session of the user with the speaker, apart from
  sauron, which reaches its socket through a group. Your Google tokens stay
  in sauron's `secrets/`, and go to sauron-music with each request that needs
  them, which keeps them in memory for that request only, never on disk.
  Neither logs what's asked or played.
- The relay page sees OAuth codes, never tokens: a code is useless without
  the verifier sauron keeps (PKCE). The state it reads has sauron's address on
  your network, which isn't secret. Signing in to Home Assistant doesn't go
  through it: its page sends the browser straight back to sauron.
- Any local user can watch `/v1/events`, which has what's said, and what
  tools were used with (commands, searches), with `skin.captions`; and
  while something connects, the link to its page, with its token.

## Development

`bb test` runs the tests. With `nrepl.enable`, redefined functions take
effect on the next request, and `sauron.server/current` holds the running
context. A new provider implements [`provider.clj`](src/sauron/provider.clj).
