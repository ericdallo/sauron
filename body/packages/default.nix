# sauron's packages, built with `pkgs`: the flake's packages and overlay, and
# the NixOS module's defaults.
pkgs: {
  sauron = pkgs.callPackage ./sauron.nix { };
  sauron-voice = pkgs.callPackage ./sauron-voice.nix { };
  sauron-music = pkgs.callPackage ./sauron-music.nix { };
  sauron-skins = pkgs.callPackage ./sauron-skins.nix { };
}
