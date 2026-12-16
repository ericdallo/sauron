# sudox's packages, built with `pkgs`: the flake's packages and overlay, and
# the NixOS module's defaults.
pkgs: {
  sudox = pkgs.callPackage ./sudox.nix { };
  sudox-voice = pkgs.callPackage ./sudox-voice.nix { };
  sudox-music = pkgs.callPackage ./sudox-music.nix { };
  sudox-skins = pkgs.callPackage ./sudox-skins.nix { };
}
