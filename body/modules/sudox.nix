{ config, lib, options, pkgs, utils, ... }:

let
  cfg = config.services.sudox;
  json = pkgs.formats.json { };
  configFile = json.generate "sudox.json" cfg.settings;
  # The defaults of brain/src/sudox/config.clj.
  port = cfg.settings.server.port or 8484;
  host = cfg.settings.server.host or "127.0.0.1";
  # Where the CLI (and sudox-voice) find the server: IPv6 addresses go in
  # brackets.
  clientHost =
    if builtins.elem host [ "0.0.0.0" "::" ] then "127.0.0.1"
    else if lib.hasInfix ":" host && !(lib.hasPrefix "[" host) then "[${host}]"
    else host;
  sudoxUrl = "http://${clientHost}:${toString port}";
  packages = import ../packages pkgs;

  # sudox's hands' socket: its user creates it, sudox (in the group) connects.
  handsDir = "/run/sudox-hands";
  handsSocket = "${handsDir}/hands.sock";

  # sudox-music's socket: its user creates it, sudox (in the group) connects.
  musicDir = "/run/sudox-music";
  musicSocket = "${musicDir}/music.sock";

  # sudox's echo canceller (`music.echoCancel`): the music plays into its
  # sink, which goes on to the default speaker, and sudox-voice hears its
  # mic without it. sudox's own voice and earcons don't go through it.
  echoCancel = cfg.music.enable && cfg.music.echoCancel;
  echoMic = "sudox-mic";
  echoSink = "sudox-music-out";
  # sudox-voice can only record from it in the same session.
  voiceEchoCancel = echoCancel && cfg.voice.enable && cfg.voice.user == cfg.music.user;
  # PipeWire's echo-cancel module in a PipeWire process of its own, like
  # PipeWire's filter-chain service: a client of the user's PipeWire. JSON is
  # PipeWire's config language too.
  echoCancelConf = json.generate "sudox-echo-cancel.conf" {
    # Denormal floats flushed to zero on its processing thread: once the
    # music stops, WebRTC's filters decay into them, which the CPU crawls
    # through, and the canceller fell behind for minutes, what sudox-voice
    # hears in pieces (plans/voice.md).
    "context.properties" = { "cpu.zero.denormals" = true; };
    "context.spa-libs" = {
      "audio.convert.*" = "audioconvert/libspa-audioconvert";
      "support.*" = "support/libspa-support";
    };
    "context.modules" = [
      { name = "libpipewire-module-rt"; args = { }; flags = [ "ifexists" "nofail" ]; }
      { name = "libpipewire-module-protocol-native"; }
      { name = "libpipewire-module-client-node"; }
      { name = "libpipewire-module-adapter"; }
      {
        name = "libpipewire-module-echo-cancel";
        args = {
          "library.name" = "aec/libspa-aec-webrtc";
          "monitor.mode" = false;
          # The canceller alone (plans/voice.md). What PipeWire 1.6's WebRTC
          # (webrtc-audio-processing 2, AEC3) reads: its delay estimation
          # and filter length are its own, no longer options.
          "aec.args" = {
            "webrtc.high_pass_filter" = true;
            "webrtc.noise_suppression" = false;
            "webrtc.gain_control" = false;
            "webrtc.mobile_mode" = false;
          };
          # From the default mic, mixed to mono, as sudox-voice hears it.
          "capture.props" = {
            "node.name" = "sudox-echo-cancel-capture";
            "node.description" = "sudox's echo canceller, from the mic";
            "audio.position" = [ "MONO" ];
          };
          # Below any real device: never the session's default mic or
          # speaker, which sudox's own voice plays to.
          "source.props" = {
            "node.name" = echoMic;
            "node.description" = "sudox's mic, without its music";
            "media.class" = "Audio/Source";
            "audio.position" = [ "MONO" ];
            "priority.session" = -1;
          };
          "sink.props" = {
            "node.name" = echoSink;
            "node.description" = "sudox's music, kept out of its mic";
            "media.class" = "Audio/Sink";
            "audio.position" = [ "FL" "FR" ];
            "priority.session" = -1;
          };
          # On to the default speaker.
          "playback.props" = {
            "node.name" = "sudox-echo-cancel-playback";
            "node.description" = "sudox's echo canceller, to the speaker";
            "audio.position" = [ "FL" "FR" ];
          };
        };
      }
    ];
  };

  musicConfigFile = json.generate "sudox-music.json" (lib.recursiveUpdate
    (lib.optionalAttrs echoCancel { audioDevice = "pipewire/${echoSink}"; })
    cfg.music.settings);

  # sudox's runner's socket: its dynamic user creates it, sudox (in the group)
  # connects.
  mcpSocket = "/run/sudox-mcp/mcp.sock";
  mcpPython = lib.findFirst (p: lib.getName p == "python3") null cfg.mcp.packages;

  # How an update goes (`sudox updater`, as root), for sudox to read.
  updateStatus = "/run/sudox-update/status.json";

  # Where sudox listens while someone at it connects something: its page, and
  # what a computer pairing asks (brain/src/sudox/config.clj).
  connectPort = cfg.settings.integrations.port or 8485;

  models = pkgs.callPackage ../packages/voice-models.nix { };
  voiceConfigFile = json.generate "sudox-voice.json" (lib.recursiveUpdate
    ({
      inherit sudoxUrl;
      stt = {
        model = "${cfg.voice.sttModel}";
        partialModel = "${cfg.voice.partialSttModel}";
      };
      tts = {
        engine = cfg.voice.ttsEngine;
        voice = cfg.voice.ttsVoice;
      } // lib.optionalAttrs (cfg.voice.ttsEngine != "piper") {
        model = "${cfg.voice.ttsModel}";
      };
    } // lib.optionalAttrs voiceEchoCancel {
      mic = echoMic;
    } // lib.optionalAttrs cfg.skins.desktop.enable {
      # A desktop's: listening only when clicked (or a key), in the same
      # conversation as what's typed in its panel.
      listen = "asked";
      conversationId = "desktop";
    })
    cfg.voice.settings);
in
{
  imports = [
    (lib.mkRenamedOptionModule [ "services" "sudox" "computers" "openFirewall" ] [ "services" "sudox" "integrations" "openFirewall" ])
  ];

  options.services.sudox = {
    enable = lib.mkEnableOption "sudox, the personal AI assistant (LLM chat server and `sudox` CLI)";

    package = lib.mkOption {
      type = lib.types.package;
      default = packages.sudox;
      defaultText = lib.literalMD "sudox, built from this repo (`body/packages`)";
      description = "The sudox package.";
    };

    user = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "alice";
      description = ''
        The user whose session has the microphone, the speaker and the
        screen: whose user services run sudox-voice, its hands and its skins
        (the default of `voice.user`, `hands.user` and `skins.*.user`).
      '';
    };

    settings = lib.mkOption {
      inherit (json) type;
      default = { };
      example = lib.literalExpression ''
        {
          name = "Jarvis";
          location = { city = "São Paulo"; region = "SP"; country = "BR"; };
          providers.openai.reasoningEffort = "medium";
        }
      '';
      description = ''
        Settings rendered to JSON (lowerCamelCase keys) and deep-merged over
        the app defaults (brain/src/sudox/config.clj, documented in brain/README.md),
        checked when the service starts. Never put API keys here: they would
        end up in the world-readable Nix store. `settings.nrepl.enable` lets any local
        user run code as the service: only turn it on for machines you alone
        use.
      '';
    };

    environmentFile = lib.mkOption {
      # A string on purpose: a path literal would copy the secrets to the store.
      type = lib.types.nullOr lib.types.str;
      default = "/etc/sudox/secrets.env";
      description = ''
        File with the provider's API key (`OPENAI_API_KEY=...`), read by
        systemd when starting the service. It lives only on the
        machine (root-owned, mode 0600), out of git and of the Nix store. The
        service still starts without it, answering with an error that says
        which variable is missing.
      '';
    };

    revision = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      defaultText = lib.literalMD "the revision of sudox's flake, with its module (`nixosModules.default`)";
      example = "fbd2aadd94d1c3ae9adb3aa40b1e600dbdf7fb33";
      description = ''
        The revision of sudox that `package` was built from: what sudox says
        it is, and what an update compares with the latest sudox pushed.
      '';
    };

    integrations.openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = ''
        Whether to open the port where sudox listens while someone at it
        connects something (`settings.integrations.port`): the page a phone
        or computer follows the steps on, and what a computer pairing asks.
        It only listens then, for a few minutes, and the page is behind a
        token only sudox's screen and CLI show.
      '';
    };

    update = {
      enable = lib.mkEnableOption ''
        updating sudox when asked (by voice, on its skin, or with `sudox
        update`): as root, it builds this system from `flake` with its
        `input` at the latest sudox pushed, and switches to it once nobody is
        talking to sudox, going back to the previous system if the new sudox
        doesn't answer. Whoever can push to that input can then run code as
        root here, once someone asks'';

      flake = lib.mkOption {
        type = lib.types.str;
        default = "/etc/nixos";
        example = "/home/alice/nixos";
        description = ''
          The directory of the flake this system is built from. Its owner
          evaluates and builds it (nix won't open someone else's git
          repository as root), and its flake.lock only changes once the new
          system works.
        '';
      };

      host = lib.mkOption {
        type = lib.types.str;
        default = config.networking.hostName;
        defaultText = lib.literalExpression "config.networking.hostName";
        description = "This system in the flake: `nixosConfigurations.<host>`.";
      };

      input = lib.mkOption {
        type = lib.types.str;
        default = "sudox";
        description = "The flake's input that is sudox.";
      };
    };

    backup = {
      enable = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = ''
          Whether to copy sudox's state (its memory, settings, conversations,
          what's connected and its tokens) every day, to `directory`, on this
          machine: a way back from a mistake, not from a lost disk. Only
          root can read the copies.
        '';
      };

      directory = lib.mkOption {
        type = lib.types.str;
        default = "/var/backups/sudox";
        description = "Where the copies go.";
      };

      keep = lib.mkOption {
        type = lib.types.ints.positive;
        default = 7;
        description = "How many copies to keep, the newest.";
      };

      paths = lib.mkOption {
        type = lib.types.listOf lib.types.str;
        default = [ ];
        example = [ "/var/lib/hass" ];
        description = "More to copy with sudox's state: Home Assistant's, say.";
      };

      exclude = lib.mkOption {
        type = lib.types.listOf lib.types.str;
        default = [ ];
        example = [ "/var/lib/hass/home-assistant_v2.db*" ];
        description = ''
          What not to copy of `paths`, as tar patterns: a database written
          all the time, which a copy would catch half written, say.
        '';
      };
    };

    voice = {
      enable = lib.mkEnableOption ''
        sudox-voice, sudox's ears and mouth: it listens to a microphone and
        answers through a speaker, hands-free (voice/ in the repo)'';

      package = lib.mkOption {
        type = lib.types.package;
        default = packages.sudox-voice;
        defaultText = lib.literalMD "sudox-voice, built from this repo (`body/packages`)";
        description = "The sudox-voice package.";
      };

      user = lib.mkOption {
        type = lib.types.nullOr lib.types.str;
        default = cfg.user;
        defaultText = lib.literalExpression "config.services.sudox.user";
        example = "alice";
        description = ''
          The user whose PipeWire session has the microphone and the speaker:
          sudox-voice runs as a systemd user service of theirs. Their systemd
          instance must be running for it to listen: log them in (say, with
          the display manager's auto-login), or set
          `users.users.<name>.linger = true` to start it at boot.
        '';
      };

      sttPrecision = lib.mkOption {
        type = lib.types.enum [ "int8" "fp32" ];
        default = "int8";
        description = ''
          Speech to text: Parakeet in int8, or in fp32, which hears more
          (from afar, through a poor mic) for ~1.3 GB more RAM per Parakeet:
          sudox-voice runs two, with partials. With AVX2, fp32 on 4 threads
          (`settings.stt.threads`) is about as fast as int8 on 2.
        '';
      };

      sttModel = lib.mkOption {
        type = lib.types.path;
        default = if cfg.voice.sttPrecision == "fp32" then models.parakeetFp32 else models.parakeet;
        defaultText = lib.literalMD "Parakeet TDT 0.6B v3, in `sttPrecision` (`body/packages/voice-models.nix`)";
        description = ''
          Speech to text: the directory of a Parakeet TDT model for
          sherpa-onnx, int8 or fp32. The default knows 25 European languages.
        '';
      };

      partialSttModel = lib.mkOption {
        type = lib.types.path;
        default = models.parakeet;
        defaultText = lib.literalMD "Parakeet TDT 0.6B v3, in int8 (`body/packages/voice-models.nix`)";
        description = ''
          Speech to text of partials, what's said so far while someone talks
          (`settings.partialMs`), to hear sudox's name before they're done:
          int8, even with `sttPrecision` fp32, for ~1.3 GB less RAM, as what's
          said to sudox is transcribed again by `sttModel` at its pauses and
          its end.
        '';
      };

      ttsEngine = lib.mkOption {
        type = lib.types.enum [ "pocket" "supertonic" "piper" ];
        default = "pocket";
        description = ''
          Text to speech: Pocket TTS, in a voice cloned from a recording
          (Portuguese only), its speech playing as it's made; Supertonic 3,
          in 31 languages, ~8 times as fast, a sentence at a time; or Piper,
          lighter (~1 GB less than Supertonic) and faster to start speaking
          than Supertonic, but flatter. Pocket TTS takes 0.5 s per second of
          speech on a Core Ultra 7 155H, and ~3 GB of RAM; it wasn't
          measured on slower CPUs, where it may not keep up: sudonix's runs
          Supertonic.
        '';
      };

      ttsModel = lib.mkOption {
        type = lib.types.path;
        default = if cfg.voice.ttsEngine == "supertonic" then models.supertonic else models.pocket;
        defaultText = lib.literalMD ''
          Pocket TTS's Portuguese model with 24 layers, and its voice
          `deep-calm`; with Supertonic, Supertonic 3, its graphs and its ten
          voices (`body/packages/voice-models.nix`)'';
        description = ''
          Pocket TTS: its directory, as `voice/tools/export_pocket.py` makes
          it. Supertonic: its directory, laid out as Supertone/supertonic-3
          on Hugging Face (`onnx/`, `voice_styles/`). Piper has none.
        '';
      };

      ttsVoice = lib.mkOption {
        type = lib.types.str;
        default = {
          pocket = "deep-calm";
          supertonic = "M1";
          piper = "${models.faber}/pt_BR-faber-medium.onnx";
        }.${cfg.voice.ttsEngine};
        defaultText = lib.literalMD ''
          `"deep-calm"`; with Supertonic, `"M1"`; with Piper, its pt_BR
          `faber` voice, medium quality (`body/packages/voice-models.nix`)'';
        example = "F2";
        description = ''
          Pocket TTS: one of its model's voices (in its `voices/`), or a
          voice file (`.npz`, made by `voice/tools/export_pocket.py`).
          Supertonic: one of its voices (F1 to F5, M1 to M5), or a voice
          style file (`.json`). Piper: a voice, its `.onnx` file with the
          `.onnx.json` next to it (https://huggingface.co/rhasspy/piper-voices).
        '';
      };

      settings = lib.mkOption {
        inherit (json) type;
        default = { };
        example = lib.literalExpression ''
          {
            mic = "alsa_input.usb-Focusrite_Scarlett_2i2_4th_Gen-00.HiFi__Mic1__source";
            endSilenceMs = 800;
          }
        '';
        description = ''
          Settings rendered to JSON (lowerCamelCase keys) and merged over
          sudox-voice's defaults (voice/sudox_voice/config.py, documented in
          voice/README.md). `sudoxUrl` points at services.sudox on this machine,
          `stt.model` and `tts.engine`, `tts.voice` and `tts.model` come from
          the options above.
        '';
      };
    };

    hands = {
      enable = lib.mkEnableOption ''
        sudox's hands: the tools that act on the machine (the speaker's volume,
        how the machine is doing, restarting it or sudox, a shell), run by a
        small service of `user`. Whatever that user can do, sudox can,
        through them, without asking (with `sudo`, anything). And so can
        anyone who can run code in sudox (`settings.nrepl.enable`)'';

      sudo = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = ''
          Whether `user` may use sudo without a password, and do what polkit
          guards (restarting services, rebooting, networks...) without being
          asked for one: sudox can then do anything on the machine. Off, it
          can do what `user` could already.
        '';
      };

      user = lib.mkOption {
        type = lib.types.nullOr lib.types.str;
        default = cfg.user;
        defaultText = lib.literalExpression "config.services.sudox.user";
        example = "alice";
        description = ''
          Whose systemd user service runs sudox's commands, in their session:
          the user with the speaker (`voice.user`), for the volume to work.
        '';
      };
    };

    music = {
      enable = lib.mkEnableOption ''
        sudox-music, the player sudox plays music with (mpv and yt-dlp), and
        YouTube Music's search and library (music/ in the repo), run by a
        service of `user`, playing through their session's default sink
        (through `echoCancel`'s canceller): its speaker, or a Bluetooth
        speaker paired with it'';

      package = lib.mkOption {
        type = lib.types.package;
        default = packages.sudox-music;
        defaultText = lib.literalMD "sudox-music, built from this repo (`body/packages`)";
        description = "The sudox-music package.";
      };

      user = lib.mkOption {
        type = lib.types.nullOr lib.types.str;
        default = cfg.user;
        defaultText = lib.literalExpression "config.services.sudox.user";
        example = "alice";
        description = ''
          Whose systemd user service plays the music, in their PipeWire
          session: the user with the speaker (`voice.user`).
        '';
      };

      settings = lib.mkOption {
        inherit (json) type;
        default = { };
        example = lib.literalExpression ''
          {
            duckLevel = 10;
            youtubeMusic.location = "BR";
          }
        '';
        description = ''
          Settings rendered to JSON (lowerCamelCase keys) and merged over
          sudox-music's defaults (music/sudox_music/config.py, documented in
          music/README.md). Its socket is the module's.
        '';
      };

      echoCancel = lib.mkOption {
        type = lib.types.bool;
        default = true;
        description = ''
          Whether sudox keeps its own music out of its mic, so it hears its
          name over it: the music plays into an echo canceller (PipeWire's
          echo-cancel module, with WebRTC's canceller alone, run by a user
          service of `user`, `sudox-echo-cancel`), its sink `sudox-music-out`,
          which plays it on to the default speaker, and sudox-voice records
          from its source `sudox-mic`, the default mic without the music
          (unless `voice.settings.mic` says another). sudox's own voice and
          earcons go straight to the speaker. Without the canceller running,
          both play and record through the defaults.
        '';
      };
    };

    mcp = {
      enable = lib.mkEnableOption ''
        sudox's runner, for MCP servers from npm and PyPI: a service of its
        own, apart from sudox, with a user of its own, the network, a cache
        and a state directory, but no access to sudox's state or anyone's
        home. It installs the servers sudox asks for at run time (with npx
        and uvx), the versions sudox knows pinned'';

      packages = lib.mkOption {
        type = lib.types.listOf lib.types.package;
        default = [ pkgs.nodejs pkgs.uv pkgs.python3 ];
        defaultText = lib.literalExpression "[ pkgs.nodejs pkgs.uv pkgs.python3 ]";
        description = ''
          What servers run with, on the runner's PATH: `npx` and `uvx`, and
          the Python uv uses (the first `python3` here: uv doesn't download
          its own).
        '';
      };
    };

    skins = {
      package = lib.mkOption {
        type = lib.types.package;
        default = packages.sudox-skins;
        defaultText = lib.literalMD "sudox-skins, built from this repo (`body/packages`) with the system's nixpkgs";
        description = ''
          The sudox-skins package: the skins' pages, which sudox serves
          (`settings.skin.dir`) once one is enabled, their windows, and the
          waybar plugin. Built with the system's nixpkgs: its windows load
          the system's GPU drivers, and the plugin the system's GTK, in
          waybar.
        '';
      };

      station = {
        enable = lib.mkEnableOption ''
          the station's skin: a page showing what sudox is up to (what it
          hears, the steps and tools of its turns, what it consumed), for a
          screen next to it, served at sudox's address (skins/station/ in the
          repo). What's said only shows with `settings.skin.captions`'';

        user = lib.mkOption {
          type = lib.types.nullOr lib.types.str;
          default = cfg.user;
          defaultText = lib.literalExpression "config.services.sudox.user";
          example = "alice";
          description = ''
            Whose graphical session shows the station's skin fullscreen as
            soon as it starts (a systemd user service of theirs; on GNOME, it
            closes the overview), turning the screen off once nothing happened
            for a while (`settings.skin.screenOffMinutes`). null: it's only
            served, at sudox's address.
          '';
        };
      };

      desktop = {
        enable = lib.mkEnableOption ''
          the desktop's skin (skins/desktop/ in the repo): sudox's eye on the
          bar (waybar's `cffi/sudox` module, from
          /run/current-system/sw/lib/waybar/sudox.so), a bubble under it while
          sudox is talked to, a panel to read the conversation and ask it
          something, notifications, and `sudox-desktop` and `sudox-rofi` for
          the desktop's keys. A desktop has one user: sudox-voice listens only
          when asked (`voice.settings.listen`), and the skins show what's said
          (`settings.skin.captions`), unless set otherwise'';

        user = lib.mkOption {
          type = lib.types.nullOr lib.types.str;
          default = cfg.user;
          defaultText = lib.literalExpression "config.services.sudox.user";
          example = "alice";
          description = ''
            Whose graphical session runs it: a systemd user service of theirs,
            `sudox-desktop`, started with `graphical-session.target` (or by the
            compositor: `systemctl --user start sudox-desktop`).
          '';
        };

        keys = lib.mkOption {
          type = lib.types.nullOr lib.types.str;
          default = null;
          example = "Super+S to type · Super+Shift+S to talk";
          description = ''
            What the desktop's keys do, as its compositor binds them
            (`sudox-desktop panel`, `sudox-desktop talk`), for the eye's
            tooltip. null: it doesn't say.
          '';
        };
      };
    };
  };

  config = lib.mkMerge [
    {
      assertions = [
        {
          assertion = cfg.voice.enable || cfg.hands.enable || cfg.skins.station.enable || cfg.skins.desktop.enable || cfg.update.enable -> cfg.enable;
          message = "services.sudox.voice, .hands, .skins and .update go with sudox: enable services.sudox.";
        }
        {
          assertion = cfg.skins.desktop.enable -> cfg.skins.desktop.user != null;
          message = "services.sudox.skins.desktop runs in a user's session: set services.sudox.user.";
        }
        {
          assertion = cfg.voice.enable -> cfg.voice.user != null;
          message = "services.sudox.voice runs in a user's session: set services.sudox.user.";
        }
        {
          assertion = cfg.hands.enable -> cfg.hands.user != null;
          message = "services.sudox.hands run in a user's session: set services.sudox.user.";
        }
      ];
    }

    (lib.mkIf cfg.enable {
      environment.systemPackages = [ cfg.package ];
      environment.variables.SUDOX_URL = sudoxUrl;
      networking.firewall.allowedTCPPorts = lib.mkIf cfg.integrations.openFirewall [ connectPort ];

      systemd.services.sudox = {
        description = "sudox, the home voice assistant";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        # ssh and ssh-keygen, for the computers it acts on (sudox.computers);
        # avahi-browse, to find devices on the network through the avahi
        # daemon, which sudonix runs: sudox's firewall doesn't let replies to
        # its own queries in (sudox.mdns).
        path = [ pkgs.openssh pkgs.avahi ];
        environment = lib.mkIf (cfg.revision != null) { SUDOX_REVISION = cfg.revision; };

        serviceConfig = {
          ExecStart = "${lib.getExe cfg.package} serve --config ${configFile}";
          EnvironmentFile = lib.mkIf (cfg.environmentFile != null) "-${cfg.environmentFile}";
          Restart = "on-failure";
          RestartSec = 5;
          # How sudox restarts itself, when asked to (sudox.actions), and how
          # it stops: 128 + SIGTERM, as Java does.
          SuccessExitStatus = "75 143";
          RestartForceExitStatus = 75;

          DynamicUser = true;
          # Named apart from the unit: systemd would otherwise reuse an existing
          # user called sudox, like sudonix's login user (wheel, desktop session).
          User = "sudoxd";
          StateDirectory = "sudox";
          WorkingDirectory = "/var/lib/sudox";

          # Hardening. Audio is sudox-voice's business (services.sudox.voice).
          CapabilityBoundingSet = "";
          LockPersonality = true;
          # Babashka is a native image: no JIT.
          MemoryDenyWriteExecute = true;
          NoNewPrivileges = true;
          PrivateDevices = true;
          PrivateTmp = true;
          ProcSubset = "pid";
          ProtectClock = true;
          ProtectControlGroups = true;
          ProtectHome = true;
          ProtectHostname = true;
          ProtectKernelLogs = true;
          ProtectKernelModules = true;
          ProtectKernelTunables = true;
          ProtectProc = "invisible";
          ProtectSystem = "strict";
          RestrictAddressFamilies = [ "AF_INET" "AF_INET6" "AF_NETLINK" "AF_UNIX" ];
          RestrictNamespaces = true;
          RestrictRealtime = true;
          RestrictSUIDSGID = true;
          SystemCallArchitectures = "native";
          SystemCallFilter = [ "@system-service" ];
          SystemCallErrorNumber = "EPERM";
          UMask = "0077";
        };
      };
    })

    (lib.mkIf (cfg.enable && cfg.backup.enable) {
      # Every day, or once the machine is back on when it was off then, with
      # the CPU and the disk sudox-voice leaves.
      systemd.services.sudox-backup = {
        description = "Copying sudox's state";
        startAt = "daily";
        path = [ pkgs.gnutar pkgs.zstd pkgs.coreutils ];
        serviceConfig = {
          Type = "oneshot";
          Nice = 19;
          IOSchedulingClass = "idle";
          UMask = "0077";
        };
        script =
          let
            members = map (lib.removePrefix "/") ([ "/var/lib/private/sudox" ] ++ cfg.backup.paths);
            excludes = map (p: "--exclude=${lib.removePrefix "/" p}") cfg.backup.exclude;
          in
          ''
            dir=${lib.escapeShellArg cfg.backup.directory}
            install -d -m 0700 "$dir"
            name="sudox-$(date +%Y-%m-%d).tar.zst"
            # A file that changed as it was copied (exit 1) is no failure.
            tar --zstd --create --file "$dir/.$name" --ignore-failed-read --warning=no-file-changed \
              ${lib.escapeShellArgs excludes} --directory / ${lib.escapeShellArgs members} || [ $? -eq 1 ]
            mv "$dir/.$name" "$dir/$name"
            # The newest ones only.
            ls -1t "$dir"/sudox-*.tar.zst | tail -n +${toString (cfg.backup.keep + 1)} | while read -r old; do
              rm -f -- "$old"
            done
          '';
      };
      systemd.timers.sudox-backup.timerConfig = {
        Persistent = true;
        RandomizedDelaySec = "1h";
      };
    })

    (lib.mkIf cfg.voice.enable {
      assertions = [{
        assertion = config.services.pipewire.enable;
        message = "services.sudox.voice records and plays through PipeWire: enable services.pipewire.";
      }];

      environment.systemPackages = [ cfg.voice.package ];
      # Where `sudox-voice turn` finds the service's settings.
      environment.variables.SUDOX_VOICE_CONFIG = "${voiceConfigFile}";

      # A ReSpeaker XVF3800's control interface, for sudox-voice's user, when
      # one is plugged in: its ring shows what sudox-voice does, and its mute
      # button switches sudox's mic (voice/sudox_voice/ring.py).
      services.udev.extraRules = ''
        SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="2886", ATTR{idProduct}=="001a", OWNER="${cfg.voice.user}"
      '';

      # Its speech models make sudox-voice the biggest process on the machine,
      # the one the kernel would kill first once memory runs out: it goes
      # last instead. A user's services can't lower their own score, so the
      # users' service managers start lower, and give their other services
      # the usual one (their own plus 100, by default: see below).
      systemd.services."user@".serviceConfig.OOMScoreAdjust = -500;

      # In the session of the user with the microphone and the speaker.
      systemd.user.services.sudox-voice = {
        description = "sudox-voice, sudox's ears and mouth";
        wantedBy = [ "default.target" ];
        wants = [ "pipewire.service" ] ++ lib.optional voiceEchoCancel "sudox-echo-cancel.service";
        after = [ "pipewire.service" "wireplumber.service" ] ++ lib.optional voiceEchoCancel "sudox-echo-cancel.service";
        unitConfig.ConditionUser = cfg.voice.user;
        serviceConfig = {
          ExecStart = "${lib.getExe cfg.voice.package} --config ${voiceConfigFile} run";
          # Ready once its models are loaded and its mic open; then it says
          # it's alive while it takes what the mic hears, or has nothing to
          # take (its mic off, or none). Stuck, it's killed and started again
          # (voice/sudox_voice/watchdog.py): no core dump of its models.
          Type = "notify";
          TimeoutStartSec = 300;
          WatchdogSec = 60;
          WatchdogSignal = "SIGKILL";
          # Also when the mic goes away (unplugged, say): it picks it up again.
          Restart = "always";
          RestartSec = 5;
          OOMScoreAdjust = -500;
          LockPersonality = true;
          NoNewPrivileges = true;
        };
      };
    })

    # The users' other services get the usual score back (see above):
    # through systemd.user.settings where nixpkgs has it, as it dropped
    # extraConfig then.
    (lib.mkIf cfg.voice.enable (
      if options.systemd.user ? settings then {
        systemd.user.settings.Manager.DefaultOOMScoreAdjust = 200;
      } else {
        systemd.user.extraConfig = ''
          DefaultOOMScoreAdjust=200
        '';
      }
    ))

    (lib.mkIf cfg.hands.enable {
      users.groups.sudox-hands = { };
      systemd.tmpfiles.rules = [ "d ${handsDir} 2750 ${cfg.hands.user} sudox-hands -" ];
      services.sudox.settings.hands.socket = handsSocket;
      systemd.services.sudox.serviceConfig.SupplementaryGroups = [ "sudox-hands" ];

      # In the session of the user with the speaker (PipeWire, Bluetooth).
      systemd.user.services.sudox-hands = {
        description = "sudox's hands, what it does on the machine";
        wantedBy = [ "default.target" ];
        unitConfig.ConditionUser = cfg.hands.user;
        # sudo, the user's programs, and the system's (wpctl, nmcli, systemctl,
        # and the coreutils the default path has).
        environment.PATH = lib.mkForce "/run/wrappers/bin:/etc/profiles/per-user/${cfg.hands.user}/bin:/run/current-system/sw/bin";
        serviceConfig = {
          ExecStart = "${lib.getExe cfg.package} hands --socket ${handsSocket}";
          Restart = "always";
          RestartSec = 5;
          # Unlike sudox-voice, no NoNewPrivileges: shell commands may use sudo.
          LockPersonality = true;
        };
      };
    })

    (lib.mkIf cfg.music.enable {
      assertions = [
        {
          assertion = cfg.enable;
          message = "services.sudox.music goes with sudox: enable services.sudox.";
        }
        {
          assertion = cfg.music.user != null;
          message = "services.sudox.music runs in a user's session: set services.sudox.user.";
        }
      ];

      # `sudox-music --socket ... send '{"command": "status"}'`, to try it.
      environment.systemPackages = [ cfg.music.package ];
      users.groups.sudox-music = { };
      systemd.tmpfiles.rules = [ "d ${musicDir} 2750 ${cfg.music.user} sudox-music -" ];
      services.sudox.settings.music.socket = musicSocket;
      systemd.services.sudox.serviceConfig.SupplementaryGroups = [ "sudox-music" ];

      # In the session of the user with the speaker (PipeWire, Bluetooth).
      systemd.user.services.sudox-music = {
        description = "sudox-music, the player sudox plays music with";
        wantedBy = [ "default.target" ];
        wants = [ "pipewire.service" ] ++ lib.optional echoCancel "sudox-echo-cancel.service";
        after = [ "pipewire.service" "wireplumber.service" ] ++ lib.optional echoCancel "sudox-echo-cancel.service";
        unitConfig.ConditionUser = cfg.music.user;
        serviceConfig = {
          ExecStart = utils.escapeSystemdExecArgs [
            (lib.getExe cfg.music.package)
            "--config"
            musicConfigFile
            "--socket"
            musicSocket
          ];
          Restart = "always";
          RestartSec = 5;
          # sudox-voice, on the same CPU, comes first.
          CPUWeight = 50;
          LockPersonality = true;
          NoNewPrivileges = true;
        };
      };
    })

    (lib.mkIf echoCancel {
      assertions = [{
        assertion = config.services.pipewire.enable;
        message = "services.sudox.music.echoCancel runs in PipeWire: enable services.pipewire, or turn it off.";
      }];

      # In sudox's music user's session only: not in a desktop user's of the
      # same machine. A client of their PipeWire, going and coming with it.
      # Restarted, the streams it carried play and record through the
      # defaults meanwhile, and WirePlumber moves them back once it's there.
      systemd.user.services.sudox-echo-cancel = {
        description = "sudox's echo canceller, its music out of its mic";
        wantedBy = [ "default.target" "pipewire.service" ];
        bindsTo = [ "pipewire.service" ];
        after = [ "pipewire.service" "wireplumber.service" ];
        unitConfig.ConditionUser = cfg.music.user;
        serviceConfig = {
          ExecStart = "${config.services.pipewire.package}/bin/pipewire -c ${echoCancelConf}";
          Restart = "on-failure";
          RestartSec = 2;
          LockPersonality = true;
          NoNewPrivileges = true;
        };
      };
    })

    (lib.mkIf (cfg.hands.enable && cfg.hands.sudo) (
      let
        noPassword = [{
          users = [ cfg.hands.user ];
          commands = [{ command = "ALL"; options = [ "NOPASSWD" ]; }];
        }];
      in
      {
        security.sudo.extraRules = lib.mkIf config.security.sudo.enable noPassword;
        security.sudo-rs.extraRules = lib.mkIf config.security.sudo-rs.enable noPassword;
        # systemctl, reboot, nmcli... without sudo too.
        security.polkit.enable = true;
        security.polkit.extraConfig = ''
          polkit.addRule(function (action, subject) {
            if (subject.user == ${builtins.toJSON cfg.hands.user}) return polkit.Result.YES;
          });
        '';
      }
    ))

    (lib.mkIf cfg.update.enable {
      services.sudox.settings.update.status = updateStatus;

      # Updates build on the machine sudox talks on, in nix-daemon: they get
      # the CPU and the disk sudox-voice leaves, and go first when memory
      # runs out.
      nix.daemonCPUSchedPolicy = lib.mkDefault "idle";
      nix.daemonIOSchedClass = lib.mkDefault "idle";
      systemd.services.nix-daemon.serviceConfig.OOMScoreAdjust = lib.mkDefault 500;

      # Started by sudox's hands when someone asks (polkit lets them, below),
      # or by hand: sudo systemctl start sudox-update.
      systemd.services.sudox-update = {
        description = "Updating sudox to the latest pushed";
        # It's what switches the system: switching mustn't stop it.
        restartIfChanged = false;
        unitConfig.X-StopOnRemoval = false;
        path = [ config.nix.package config.systemd.package pkgs.coreutils pkgs.git pkgs.util-linux ];
        environment = {
          SUDOX_URL = sudoxUrl;
        } // lib.optionalAttrs (cfg.revision != null) { SUDOX_REVISION = cfg.revision; };
        serviceConfig = {
          Type = "oneshot";
          ExecStart = utils.escapeSystemdExecArgs [
            (lib.getExe cfg.package)
            "updater"
            "--flake"
            cfg.update.flake
            "--host"
            cfg.update.host
            "--input"
            cfg.update.input
            "--status"
            updateStatus
          ];
          # What it says stays there once it's done, for sudox to read.
          RuntimeDirectory = "sudox-update";
          RuntimeDirectoryMode = "0755";
          RuntimeDirectoryPreserve = true;
          # sudox-voice, on the same CPU, comes first.
          Nice = 10;
          IOSchedulingClass = "idle";
        };
      };
    })

    (lib.mkIf (cfg.update.enable && cfg.hands.enable) {
      # With sudo or not.
      security.polkit.enable = true;
      security.polkit.extraConfig = ''
        polkit.addRule(function (action, subject) {
          if (action.id == "org.freedesktop.systemd1.manage-units" &&
              action.lookup("unit") == "sudox-update.service" &&
              action.lookup("verb") == "start" &&
              subject.user == ${builtins.toJSON cfg.hands.user}) return polkit.Result.YES;
        });
      '';
    })

    (lib.mkIf cfg.mcp.enable {
      assertions = [{
        assertion = cfg.enable;
        message = "services.sudox.mcp goes with sudox: enable services.sudox.";
      }];

      users.groups.sudox-mcp = { };
      services.sudox.settings.integrations.runner = mcpSocket;
      systemd.services.sudox.serviceConfig.SupplementaryGroups = [ "sudox-mcp" ];

      systemd.services.sudox-mcp = {
        description = "sudox's runner, for MCP servers from npm and PyPI";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        path = cfg.mcp.packages;
        environment = {
          HOME = "/var/lib/sudox-mcp";
          XDG_CACHE_HOME = "/var/cache/sudox-mcp";
          npm_config_cache = "/var/cache/sudox-mcp/npm";
          UV_CACHE_DIR = "/var/cache/sudox-mcp/uv";
          UV_TOOL_DIR = "/var/lib/sudox-mcp/uv-tools";
          UV_PYTHON_DOWNLOADS = "never";
        } // lib.optionalAttrs (mcpPython != null) {
          UV_PYTHON = "${mcpPython}/bin/python3";
        };

        serviceConfig = {
          ExecStart = "${lib.getExe cfg.package} mcp --socket ${mcpSocket}";
          Restart = "on-failure";
          RestartSec = 5;

          DynamicUser = true;
          # Named apart from its group: systemd won't make a dynamic user
          # named like a static group.
          User = "sudox-mcpd";
          # Static, for sudox to be in it.
          Group = "sudox-mcp";
          RuntimeDirectory = "sudox-mcp";
          RuntimeDirectoryMode = "0750";
          StateDirectory = "sudox-mcp";
          CacheDirectory = "sudox-mcp";
          WorkingDirectory = "/var/lib/sudox-mcp";

          # Hardening: sudox's, but Node's JIT needs memory that's writable
          # and executable, and it reads /proc's CPUs and memory.
          CapabilityBoundingSet = "";
          LockPersonality = true;
          NoNewPrivileges = true;
          PrivateDevices = true;
          PrivateTmp = true;
          ProtectClock = true;
          ProtectControlGroups = true;
          ProtectHome = true;
          ProtectHostname = true;
          ProtectKernelLogs = true;
          ProtectKernelModules = true;
          ProtectKernelTunables = true;
          ProtectProc = "invisible";
          ProtectSystem = "strict";
          RestrictAddressFamilies = [ "AF_INET" "AF_INET6" "AF_NETLINK" "AF_UNIX" ];
          RestrictNamespaces = true;
          RestrictRealtime = true;
          RestrictSUIDSGID = true;
          SystemCallArchitectures = "native";
          SystemCallFilter = [ "@system-service" ];
          SystemCallErrorNumber = "EPERM";
          UMask = "0077";
        };
      };
    })

    (lib.mkIf (cfg.skins.station.enable || cfg.skins.desktop.enable) {
      services.sudox.settings.skin.dir = lib.mkDefault "${cfg.skins.package}/share/sudox-skins";
    })

    (lib.mkIf cfg.skins.desktop.enable {
      # sudox-desktop, sudox-rofi, and the waybar plugin at a path that stays.
      environment.systemPackages = [ cfg.skins.package ];
      environment.pathsToLink = [ "/lib/waybar" ];
      services.sudox.settings.skin.captions = lib.mkDefault true;

      systemd.user.services.sudox-desktop = {
        description = "sudox on the desktop: its eye on the bar, its bubble and its panel";
        wantedBy = [ "graphical-session.target" ];
        partOf = [ "graphical-session.target" ];
        after = [ "graphical-session.target" ];
        unitConfig.ConditionUser = cfg.skins.desktop.user;
        serviceConfig = {
          ExecStart = "${cfg.skins.package}/bin/sudox-desktop --url ${sudoxUrl}"
            + lib.optionalString (cfg.skins.desktop.keys != null) " --keys ${lib.escapeShellArg cfg.skins.desktop.keys}";
          Restart = "on-failure";
          RestartSec = 2;
          LockPersonality = true;
          NoNewPrivileges = true;
        };
      };
    })

    (lib.mkIf (cfg.skins.station.enable && cfg.skins.station.user != null) {
      environment.systemPackages = [ cfg.skins.package ];

      # As soon as the user's graphical session starts.
      systemd.user.services.sudox-station = {
        description = "sudox's station skin, fullscreen";
        wantedBy = [ "graphical-session.target" ];
        partOf = [ "graphical-session.target" ];
        after = [ "graphical-session.target" ];
        unitConfig.ConditionUser = cfg.skins.station.user;
        serviceConfig = {
          ExecStart = "${cfg.skins.package}/bin/sudox-station ${sudoxUrl}";
          # Closed on purpose (Ctrl+Q), it stays closed until the next login.
          Restart = "on-failure";
          RestartSec = 2;
          # sudox-voice, on the same CPU, comes first.
          Nice = 10;
          CPUWeight = 20;
          LockPersonality = true;
          NoNewPrivileges = true;
        };
      };
    })
  ];
}
