# A sudonix in a VM, against a fake OpenAI: what the machine adds to sudox,
# like SSH with keys only, never sleeping and logging sudox in at boot for
# sudox-voice, with sudox's skin on the screen; and a headless one. sudox and
# sudox-voice themselves are covered by module.nix.
# Run: nix build .#checks.x86_64-linux.sudonix -L
{ pkgs, modules }:

let
  vm = { pkgs, ... }: {
    imports = modules;

    services.sudox.settings = {
      name = "Test";
      providers.openai.baseUrl = "http://127.0.0.1:9999";
      # On while the screen is read: the screen's subtest turns it off.
      skin.screenOffMinutes = null;
    };

    # The VM has no sound card: a virtual mic, recording silence.
    services.sudox.voice.settings.mic = "null-mic";
    # Lighter than Supertonic, by ~1 GB: sudox-voice's voice is module.nix's
    # business.
    services.sudox.voice.ttsEngine = "piper";
    services.pipewire.extraConfig.pipewire."90-null-mic"."context.objects" = [{
      factory = "adapter";
      args = {
        "factory.name" = "support.null-audio-sink";
        "node.name" = "null-mic";
        "media.class" = "Audio/Source/Virtual";
        "audio.position" = "MONO";
      };
    }];

    systemd.services.fake-llm = {
      wantedBy = [ "multi-user.target" ];
      serviceConfig.ExecStart = "${pkgs.babashka-unwrapped}/bin/bb ${./fake-llm.clj}";
    };
  };
  # A song for sudox-music to play offline, for the skin to show: a quiet tone.
  song = pkgs.runCommand "song.flac" { nativeBuildInputs = [ pkgs.sox ]; } ''
    sox -n -r 44100 -c 2 -t flac $out synth 600 sine 440 vol 0.1
  '';
  # A drop-in starting a node's sudox again, its screen off once nothing
  # happened for 12 s, rather than never (vm).
  quick = { services, ... }:
    let settings = pkgs.lib.recursiveUpdate services.sudox.settings { skin.screenOffMinutes = 0.2; };
    in pkgs.writeText "sudox-quick.conf" ''
      [Service]
      ExecStart=
      ExecStart=${pkgs.lib.getExe services.sudox.package} serve --config ${(pkgs.formats.json { }).generate "sudox.json" settings}
    '';
in
pkgs.testers.runNixOSTest {
  name = "sudonix";
  # To read sudox's skin off the screen.
  enableOCR = true;

  # machine.nix sets nixpkgs.hostPlatform.
  node.pkgsReadOnly = false;

  # Host names: the test driver would name them after the nodes, as a default
  # just like sudonix's own.
  nodes.machine = {
    imports = [ vm ];
    networking.hostName = "sudonix";
    # Room for the GNOME session and the speech models, partials' too.
    virtualisation.memorySize = 5120;
    virtualisation.cores = 2;
  };

  nodes.headless = {
    imports = [ vm ];
    networking.hostName = "sudonix-headless";
    sudonix.desktop.enable = false;
    # Room for the speech models, partials' too.
    virtualisation.memorySize = 4096;
    virtualisation.cores = 2;
  };

  testScript = { nodes, ... }: ''
    import json
    import shlex

    start_all()
    machine.wait_for_unit("multi-user.target")
    machine.wait_for_unit("fake-llm.service")
    machine.wait_for_unit("sudox.service")
    machine.wait_for_open_port(9999)
    machine.wait_for_open_port(8484)

    with subtest("ssh with keys only, mDNS, and it never suspends nor locks"):
        machine.wait_for_unit("sshd.service")
        machine.succeed("grep -qx 'PasswordAuthentication no' /etc/ssh/sshd_config")
        # No password to guess: sudox has none.
        status = machine.succeed("passwd -S sudox").split()[1]
        assert status in ("L", "NP"), status
        machine.wait_for_unit("avahi-daemon.service")
        machine.succeed("systemd-analyze cat-config systemd/sleep.conf | grep -q '^AllowSuspend=no'")
        out = machine.succeed(
            "busctl call org.freedesktop.login1 /org/freedesktop/login1 org.freedesktop.login1.Manager CanSuspend"
        )
        assert '"yes"' not in out, out
        # Nor does sudox's GNOME session try to (for good: the settings are
        # locked), and the power button powers off.
        power = "/org/gnome/settings-daemon/plugins/power/"
        locks = machine.succeed(f"su - sudox -c 'dconf list-locks {power}'").split()
        for key, value in (
            ("sleep-inactive-ac-type", "'nothing'"),
            ("sleep-inactive-battery-type", "'nothing'"),
            ("power-button-action", "'interactive'"),
        ):
            out = machine.succeed(f"su - sudox -c 'dconf read {power}{key}'").strip()
            assert out == value, f"{key}: {out}"
            assert power + key in locks, locks
        # Nor does its screen lock, for good too: sudox has no password to
        # unlock it with.
        desktop = "/org/gnome/desktop/"
        locks = machine.succeed(f"su - sudox -c 'dconf list-locks {desktop}'").split()
        for key, value in (("screensaver/lock-enabled", "false"), ("lockdown/disable-lock-screen", "true")):
            out = machine.succeed(f"su - sudox -c 'dconf read {desktop}{key}'").strip()
            assert out == value, f"{key}: {out}"
            assert desktop + key in locks, locks

    with subtest("sudox answers the login user, with the key from the secrets file"):
        machine.succeed(
            "install -D -m 600 /dev/null /etc/sudox/secrets.env",
            "echo OPENAI_API_KEY=test-key > /etc/sudox/secrets.env",
            "systemctl restart sudox",
        )
        machine.wait_for_open_port(8484)
        out = machine.succeed("su - sudox -c 'sudox ask hi'").strip()
        assert out == "messages=1 key=test-key name=ok", out

    with subtest("sudox runs as its own user, with the API only on localhost and no nREPL"):
        pid = machine.succeed("systemctl show -p MainPID --value sudox").strip()
        service_uid = machine.succeed(f"ps -o uid= -p {pid}").strip()
        assert service_uid != machine.succeed("id -u sudox").strip(), service_uid
        # Java's sockets show IPv4 binds as [::ffff:127.0.0.1].
        sockets = machine.succeed("ss -ltnH 'sport = :8484'").strip().splitlines()
        assert sockets and all("127.0.0.1" in s for s in sockets), sockets
        machine.fail("ss -ltnH 'sport = :1667' | grep -q .")

    with subtest("sudox is logged in at boot, and sudox-voice listens in its session"):
        machine.wait_until_succeeds("loginctl list-sessions --no-legend | grep -q 'sudox *seat0'")
        machine.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-voice.service")
        machine.wait_until_succeeds("journalctl -o cat _SYSTEMD_USER_UNIT=sudox-voice.service | grep -qx 'INFO listening'")
        restarts = machine.succeed("systemctl --user -M sudox@ show -p NRestarts --value sudox-voice.service").strip()
        assert restarts == "0", restarts

    with subtest("sudox's hands wait in the same session, for sudox only"):
        machine.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-hands.service")
        machine.wait_until_succeeds("test -S /run/sudox-hands/hands.sock")
        machine.succeed("stat -c '%a %U %G' /run/sudox-hands/hands.sock | grep -qx '660 sudox sudox-hands'")

    with subtest("sudox's music player waits in the same session, for sudox only"):
        machine.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-music.service")
        machine.wait_until_succeeds("test -S /run/sudox-music/music.sock")
        machine.succeed("stat -c '%a %U %G' /run/sudox-music/music.sock | grep -qx '660 sudox sudox-music'")
        out = machine.succeed("su - sudox -c 'sudox music'").strip()
        assert out.startswith("Nothing is playing"), out

    with subtest("sudox's skin fills the screen once logged in, over the overview, keeping it on"):
        machine.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-station.service")
        session = "su - sudox -c 'DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus gdbus call --session {}'"
        machine.wait_until_succeeds(
            session.format(
                "--dest org.gnome.Shell --object-path /org/gnome/Shell"
                " --method org.freedesktop.DBus.Properties.Get org.gnome.Shell OverviewActive"
            )
            + " | grep -qx '(<false>,)'"
        )
        out = machine.succeed(
            session.format(
                "--dest org.gnome.SessionManager --object-path /org/gnome/SessionManager"
                " --method org.gnome.SessionManager.IsInhibited 8"
            )
        ).strip()
        assert out == "(true,)", out

    with subtest("sudox's skin shows what sudox-voice does, and a turn as it comes, with captions"):
        # The VM has no GPU: the skin is drawn on the CPU. Once it faded in
        # (see below).
        machine.sleep(3)
        machine.wait_for_text("Listening", timeout=120)
        machine.succeed("su - sudox -c 'sudox ask --new hi'")
        # Once the skin drew it, faded in: OCR of a frame mid-fade can take
        # tesseract many minutes.
        machine.sleep(2)
        machine.wait_for_text("key=test-key", timeout=60)

    with subtest("sudox's skin shows what sudox's player plays, with its controls"):
        play = {"command": "play", "items": [{"url": "file://${song}", "title": "Tone", "artist": "Sox"}]}
        command = "sudox-music --socket /run/sudox-music/music.sock send " + shlex.quote(json.dumps(play))
        machine.succeed(f"su - sudox -c {shlex.quote(command)}")
        # sudox looks at once, when asked what plays.
        machine.wait_until_succeeds("su - sudox -c 'sudox music' | grep -q '^Playing Tone by Sox'")
        # Once the skin drew its bar: OCR of a frame mid-change can take
        # tesseract many minutes too.
        machine.sleep(3)
        machine.wait_for_text("Tone", timeout=60)
        # To look at, in the test's output.
        machine.screenshot("skin")

    with subtest("sudox's skin turns the screen off once nothing happens, and on for sudox, or a key"):
        # Mutter's power save mode: 0 on, 3 off.
        power = session.format(
            "--dest org.gnome.Mutter.DisplayConfig --object-path /org/gnome/Mutter/DisplayConfig"
            " --method org.freedesktop.DBus.Properties.Get org.gnome.Mutter.DisplayConfig PowerSaveMode"
        )

        def screen(mode):
            return f"{power} | grep -qx '(<{mode}>,)'"

        machine.succeed(screen(0))
        machine.succeed(
            "journalctl -o cat _SYSTEMD_USER_UNIT=sudox-station.service"
            " | grep -qx 'Turning the screen off when nothing happens, with GNOME'"
        )
        machine.succeed(
            "install -D -m 644 ${quick nodes.machine} /run/systemd/system/sudox.service.d/quick.conf",
            "systemctl daemon-reload",
            "systemctl restart sudox",
        )
        machine.wait_for_open_port(8484)
        machine.wait_until_succeeds(screen(3), timeout=120)
        # sudox answering something turns it on, for a while.
        machine.succeed("su - sudox -c 'sudox ask hi'")
        machine.wait_until_succeeds(screen(0), timeout=30)
        machine.wait_until_succeeds(screen(3), timeout=120)
        # A key only wakes it.
        machine.send_key("shift")
        machine.wait_until_succeeds(screen(0), timeout=30)

    with subtest("headless: no desktop, and sudox's session starts at boot, with sudox-voice listening"):
        headless.wait_for_unit("multi-user.target")
        headless.fail("systemctl is-active display-manager.service")
        headless.wait_until_succeeds("loginctl show-user sudox -p Linger | grep -qx Linger=yes")
        headless.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-voice.service")
        headless.wait_until_succeeds("journalctl -o cat _SYSTEMD_USER_UNIT=sudox-voice.service | grep -qx 'INFO listening'")
        headless.wait_until_succeeds("systemctl --user -M sudox@ is-active sudox-music.service")

    with subtest("headless: sudox's skin is served, for a screen elsewhere"):
        headless.wait_for_open_port(8484)
        # Whole, first: grep -q stops reading at the first match, failing curl.
        headless.succeed("curl -sfL -o /tmp/index.html http://127.0.0.1:8484/ && grep -q station.js /tmp/index.html")
        headless.fail("systemctl --user -M sudox@ is-active sudox-station.service")
  '';
}
