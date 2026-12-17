# body

What sauron runs on, all in Nix: how it's built, a NixOS module to run it on
any machine, and sauronix, a PC set up just for it.

```
packages/        how sauron, sauron-voice, sauron-music and sauron-skins are built, and the speech models
modules/sauron.nix services.sauron, for any NixOS machine
modules/computer.nix  services.sauron.computer, for a computer sauron acts on
sauronix/         sauronix
install/         the sauronix installer
tests/           VM tests (make check-vm)
```

## sauronix

A PC that only runs sauron: NixOS with a GNOME desktop where `sauron` is logged
in at boot, its voice listening and its station skin fullscreen. It answers SSH as
`sauronix.local`, and every sauronix is the same ([`sauronix/`](sauronix)):

- It never sleeps, and the power button shuts it down cleanly.
- Its screen goes off once nothing happened for 10 minutes, and back on
  when sauron is talked to or the screen touched
  ([its screen](../skins/station/README.md#its-screen)).
- SSH with keys only. The `sauron` user has no password and doesn't need one
  for sudo, so the screen never locks.
- Ethernet or Wi-Fi, and Bluetooth for speakers.
- Super opens GNOME's overview, for Settings or Firefox.
- Old generations are cleaned up weekly.

What's particular to one machine lives on it, in `/etc/nixos`, and never in
this repo:

```
flake.nix     nixosConfigurations.sauronix = sauron.lib.sauronix { modules = [ ./machine.nix ]; }
machine.nix   its disk (sauronix.disk), SSH keys, time zone, and anything else NixOS
facter.json   its hardware, as nixos-facter saw it
```

With `sauronix.desktop.enable = false;` in `machine.nix` it's headless: no
desktop, and the skin is only served. Set up Wi-Fi, Bluetooth and sound over
SSH then (`nmtui`, `bluetoothctl`, `wpctl`).

Secrets stay out of `/etc/nixos`, which ends up in the world-readable Nix
store: the API key goes in `/etc/sauron/secrets.env`, the subscription's
tokens in `/var/lib/sauron`.

## Installing

Any x86_64 PC with UEFI and 4 GB of RAM. One of its disks gets erased.

1. Boot it into the [NixOS installer](https://nixos.org/download/#nixos-iso),
   get it online (`nmtui` for Wi-Fi), and give it a password with `passwd`.
   If it already runs Linux, with SSH as root or a user with sudo, and is on
   Ethernet, skip this.
2. From any computer with [Nix](https://nixos.org/download/):

   ```sh
   nix run github:ericdallo/sauron#install -- nixos@<its address>
   ```

   It asks which disk to erase, a Wi-Fi network and an OpenAI API key (both
   optional), then installs it with
   [nixos-anywhere](https://github.com/nix-community/nixos-anywhere) and
   reboots. You log in as `sauron` with your SSH keys.
3. Say "Sauron, will it rain tomorrow?"

Without an API key, it offers to sign in to a ChatGPT subscription at the
end, with a code entered on any phone or computer; its screen shows one too.
ChatGPT has to allow that once per account, on its website (its app doesn't
have it): in Settings, Security and login, turn on "Enable device code
sign-in for Codex, Excel, PowerPoint, and Word". From a checkout,
`make install-sauronix TARGET=nixos@<address>` installs the checkout's sauron
instead.

## Day to day

From a checkout:

- `make deploy` builds sauronix's own config with the checkout as sauron, and
  switches to it over SSH. Use `SERVER=sauron@<ip>` if `sauronix.local` doesn't
  resolve.
- `make login` prints a code to sign it in to a ChatGPT subscription with, on
  any phone or computer. Its screen shows one too, while it has nothing to
  pay with.
- `make vm` boots a made-up sauronix ([`example.nix`](sauronix/example.nix)) in
  a VM.

On sauronix:

- To update sauron, ask it, tap Update on its screen, or run `sauron update`
  ([Updating](#updating)).
- After changing `/etc/nixos/machine.nix`, `sudo nixos-rebuild switch`. To
  undo, `sudo nixos-rebuild switch --rollback`.
- `journalctl -u sauron -f` shows the brain's log, and
  `journalctl --user -u sauron-voice -f` the voice's. Neither has what was said.
  `journalctl --user -u sauron-music -f` shows the player's, without what it
  played. sauron-voice tells systemd it's alive while it takes what its mic
  hears: stuck a minute, it's started again.
- sauron's state (its memory, settings, conversations, what's connected and
  its tokens) is copied every day to `/var/backups/sauron`, for root only, the
  last 7 kept (`services.sauron.backup`): a way back from a mistake, not from a
  lost disk. To go back to one, stop sauron and unpack it as root: `sudo
  systemctl stop sauron && sudo tar --zstd -xf /var/backups/sauron/sauron-<date>.tar.zst
  -C / && sudo systemctl start sauron`. More can be copied with it:

  ```nix
  services.sauron.backup = {
    paths = [ "/var/lib/hass" ];                         # Home Assistant's
    exclude = [ "/var/lib/hass/home-assistant_v2.db*" ]; # its history, written all the time
  };
  ```
- Wi-Fi, in the actions on its screen, joins another network, its password
  typed there; what it saves works with any Wi-Fi dongle, on any port. A
  profile made in GNOME only works on the USB port the dongle was in.
  `sudo nmcli connection modify <name> connection.interface-name ""` makes
  it work on any.

To add an API key, kept out of git and the Nix store:

```sh
read -rs KEY && printf 'OPENAI_API_KEY=%s\n' "$KEY" | ssh sauron@sauronix.local \
  'sudo install -D -m 600 /dev/stdin /etc/sauron/secrets.env && sudo systemctl restart sauron'
```

## Updating

sauron updates itself when asked, by voice, on its screen, or with `sauron
update` (`services.sauron.update`, on in sauronix). It builds the system from
its flake with sauron's input at the latest sauron pushed, as the flake's owner,
switches to it once nobody is talking to sauron, and goes back to the previous
system if the new sauron doesn't answer, or sauron-voice, there before, doesn't
come back. Only then does the flake get the new lock. On another machine:

```nix
services.sauron.update = {
  enable = true;
  flake = "/home/alice/nixos"; # its flake, a repository of alice's, say
  host = "my-machine";         # its nixosConfigurations.<host>; default: the host name
};
```

A machine running sauron in a specialisation stays in it. The new lock isn't
committed anywhere. Whoever can push to sauron's input can run code as root
there, once someone asks for an update.

By hand, on sauronix: `sudo nix flake update --flake /etc/nixos`, then
`sudo nixos-rebuild switch`.

## On a desktop

sauron also runs on the computer you work on, a sauron of its own
(`services.sauron.skins.desktop`): its eye on waybar, a panel to ask it
something, and its voice listening only when you click the eye or press a
key, so another sauron in the room doesn't answer for it. See
[desktop](../skins/desktop/README.md). It knows it lives there, not in a
home: its prompt is the desktop's (`settings.place`), with what the computer
is and who's logged in. Its hands run as you: with
`services.sauron.hands`, sauron can do on the machine whatever you can.

## Computers

sauron can act on your other computers ([Computers](../brain/README.md#computers)),
with nothing of sauron installed there: let one pair at sauron (Add a computer,
on its screen), and on the computer, as the user sauron acts as, run what its
screen says, `curl -fsS <sauronix's address>:8485 | bash`. It takes an SSH
server running there. On a NixOS one, with sauron's flake as an input:

```nix
imports = [ sauron.nixosModules.computer ];
services.sauron.computer = {
  enable = true;
  user = "alice"; # who sauron acts as there
};
```

That turns its SSH server on, and lets alice suspend it and turn it off from
anywhere, through polkit (`power = false` doesn't).

sauron listens for it on port 8485, opened in its firewall
(`services.sauron.integrations.openFirewall`), only while someone at it
connects something: it serves what pairs a computer there, and the page a
phone follows the steps of a sign-in on, or fills in what an MCP server
needs. Signing in to Home Assistant comes straight back there too, from its
own page.

## Home Assistant

sauron finds a [Home Assistant](../brain/README.md#home-assistant) on the
network with `avahi-browse`, on its service's path: through sauronix's avahi
daemon, as the firewall wouldn't let the replies to sauron's own queries in.
Without avahi, it asks itself, and the firewall may drop the answers. Its
sign-in comes back to sauron's port 8485 on the network
(`services.sauron.integrations.openFirewall`).

## MCP servers

sauron runs [MCP servers](../brain/README.md#mcp-servers) from npm and PyPI
through its runner (`sauron mcp`, `services.sauron.mcp`, on in sauronix), a
service of its own, `sauron-mcp`. It's apart from sauron for two reasons:
Node's JIT needs memory that's writable and executable, which sauron's
sandbox forbids, and code fetched at run time shouldn't share a user or
files with sauron's tokens.

```nix
services.sauron.mcp.enable = true;
```

It has sauron's sandbox but for that memory: a dynamic user, the network, a
cache in `/var/cache/sauron-mcp` and a state directory in
`/var/lib/sauron-mcp`, and no access to sauron's state or anyone's home. It
installs the versions sauron asks for with `npx` and `uvx`, from
`services.sauron.mcp.packages` (Node, uv and Python by default: uv uses that
Python rather than downloading its own). sauron reaches it on
`/run/sauron-mcp/mcp.sock`, through the `sauron-mcp` group. Some packages
bring prebuilt binaries, which expect a standard Linux loader that NixOS
doesn't have: sauronix turns on `programs.nix-ld` for them.

## Music

sauron plays [music](../brain/README.md#music) with sauron-music
([`music/`](../music/README.md)), a service in the session of the user with
the speaker (`services.sauron.music.user`, `services.sauron.user` by default),
like the voice, playing through that session's default sink (through its
echo canceller, below). sauron reaches
it on `/run/sauron-music/music.sock`, through the `sauron-music` group. It's on
in sauronix; on another machine:

```nix
services.sauron.music = {
  enable = true;
  settings.youtubeMusic.location = "BR"; # what YouTube Music finds; the rest in music/README.md
};
```

### Echo cancellation

sauron's music comes out of the speaker next to its mic, and would drown its
name. So it plays into an echo canceller (`services.sauron.music.echoCancel`,
on by default): PipeWire's echo-cancel module, WebRTC's canceller alone (a
high-pass filter, no noise suppression or gain control), in a PipeWire
process of its own, a user service of sauron's music user
(`sauron-echo-cancel`), so only sauron's session has it, not a desktop user's
on the same machine. It makes two nodes there:

- `sauron-music-out`, a sink: sauron-music plays into it (its `audioDevice`,
  `pipewire/sauron-music-out`), and it plays on to the default speaker.
  What goes in is what's taken out of the mic.
- `sauron-mic`, a source: the default mic, mixed to mono, without the music.
  sauron-voice records from it, unless `services.sauron.voice.settings.mic`
  names another.

Only the music goes through it. sauron's own voice and earcons go straight
to the speaker: tried on them, the canceller lowered sauron's echo by ~11 dB
but the speaker beside the mic clipped it, and it ate the words of someone
talking over sauron, calling it included
([plans/voice.md](../plans/voice.md#interruptions)). So while they play,
sauron-voice only hears what's louder than their echo
([voice/](../voice/README.md)). Both nodes rank below any real device, so
they never become the session's defaults (don't pick them in GNOME's sound
settings).
sauron also tells sauron-voice when its music plays, to listen for its name in
short windows over it, and ducks the music once it heard it. The
canceller's thread flushes denormal floats to zero: once the music paused,
WebRTC's filters decayed into them, the canceller fell behind for minutes,
and sauron-voice heard in pieces, missing sauron's name.

If the canceller isn't running (restarting, or failed), WirePlumber plays
and records through the defaults instead, and moves both streams back once
it's there. `journalctl --user -u sauron-echo-cancel` as sauron shows its
logs, `wpctl status` its nodes.

To play on a Bluetooth speaker, pair it with the machine (GNOME's
Bluetooth settings, or `bluetoothctl` over SSH), then pick it for the
music in Speakers, in the skin's actions (it becomes the session's
default sink, as with `wpctl set-default <id>` as sauron): sauron plays there.
sauron-voice speaks there too, unless another speaker is picked there for
its voice (the machine's own, say), or `services.sauron.voice.settings.speaker`
pins one. Both picks stay across restarts.

## Audio

sauron-voice uses the default mic and speaker of sauron's session. USB audio
comes first when plugged in, then Bluetooth and the built-in audio. Pick
another in Speakers, in the skin's actions (one for the music, the
default, and maybe another for sauron's voice), in GNOME's sound settings, or
with `wpctl set-default <id>` as sauron. To pin one by name, set
`services.sauron.voice.settings.mic` or `.speaker` in `machine.nix`. A
screen's own speakers only play while the screen is on
([its screen](../skins/station/README.md#its-screen)).

`sauron-voice listen`, as sauron, shows what the mic hears and how loud. From
where you usually talk, speech should peak between -30 and -10 dBFS, and
never reach 0, where it clips. `wpctl set-volume @DEFAULT_SOURCE@ 80%` sets
the mic's volume.

## Picking hardware

- The mic matters most. Mics that clean up the sound themselves, as most
  speakerphones and conference mics do, mute what they take for noise:
  words lose their start, and sauron misses its name even from up close.
  Plain mics do better. Try one with `sauron-voice listen` before settling.
- A ReSpeaker XVF3800 (Seeed's USB mic array) cleans the sound up too, but
  for speech recognition: the station hears its name through one, from how
  far not measured yet. sauron then gets a ring showing what it does, and a
  mute button for its mic ([voice/](../voice/README.md#a-respeakers-ring)).
  With a speaker on it, its own echo canceller should take sauron's voice out
  of what it hears.
- Keep the speaker away from the mic. While sauron speaks, saying its name
  only stops it if you reach the mic louder than its voice does: on a
  laptop at full volume, its speaker beside its mics, never. And the sound
  saying it heard its name plays while you're still talking: if it reaches
  the mic louder than you, it covers your words.
- Bluetooth speakers add about 0.3 s before sauron is heard.
- A CPU with AVX2 makes speech 3 to 6 times faster. Without it, Parakeet
  takes about 0.9 s to write down what you said, and Supertonic 0.5 s per
  second of speech. sauronix speaks with Supertonic: sauron's default voice,
  Pocket TTS's deep-calm, was only measured on a Core Ultra 7 155H (0.5 s
  per second of speech, ~3 GB of RAM). On a CPU as fast, set
  `services.sauron.voice.ttsEngine = "pocket"` in `machine.nix`.
- 8 GB of RAM leaves room: sauron-voice takes 2 to 4 GB. With a few GB more,
  `services.sauron.voice.sttPrecision = "fp32"` hears better, from afar most
  of all. Give it 4 threads (`services.sauron.voice.settings.stt.threads = 4`)
  to keep it as fast. What's said so far while someone talks stays int8
  (`partialSttModel`).
- No Wi-Fi? A USB dongle works.
