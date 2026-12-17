{ lib
, stdenvNoCC
, babashka-unwrapped
, curl
, qrencode
, rlwrap
, runtimeShell
, shellcheck
}:

stdenvNoCC.mkDerivation {
  pname = "sauron";
  version = "0.1.0";

  src = lib.fileset.toSource {
    root = ../../brain;
    fileset = lib.fileset.unions [ ../../brain/bb.edn ../../brain/resources ../../brain/src ../../brain/test ];
  };

  # The app only uses libraries built into babashka, so the plain native
  # binary is enough (the `babashka` wrapper would pull a JDK for `bb clojure`).
  # curl: the tests pair computers as they do, with computer.sh. qrencode:
  # they check sauron's QR codes against its.
  nativeCheckInputs = [ babashka-unwrapped curl qrencode shellcheck ];

  # The suite includes HTTP round-trips against fake LLM servers on loopback,
  # which the build sandbox allows.
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    shellcheck resources/sauron/*.sh
    HOME="$TMPDIR" bb test
    runHook postCheck
  '';

  # computer.sh is served to other computers as it is: its #!/usr/bin/env
  # bash stays.
  dontPatchShebangs = true;

  installPhase = ''
    runHook preInstall
    mkdir -p $out/share/sauron $out/bin
    cp -r bb.edn resources src $out/share/sauron/
    substitute ${./sauron.sh} $out/bin/sauron \
      --subst-var-by shell ${runtimeShell} \
      --subst-var-by babashka ${lib.getExe babashka-unwrapped} \
      --subst-var-by rlwrap ${lib.getExe rlwrap} \
      --subst-var out
    chmod +x $out/bin/sauron
    runHook postInstall
  '';

  meta = {
    description = "Home voice assistant: LLM chat server and CLI";
    license = lib.licenses.asl20;
    mainProgram = "sauron";
    platforms = lib.platforms.linux;
  };
}
