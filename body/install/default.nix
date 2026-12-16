# `nix run github:ericdallo/sudox#install -- <user@host>`: installs sudonix on
# a machine over SSH (install.sh).
{ lib
, writeShellApplication
, coreutils
, nix
, nixos-anywhere
, openssh
}:

writeShellApplication {
  name = "sudonix-install";
  runtimeInputs = [ coreutils nix nixos-anywhere openssh ];
  runtimeEnv = {
    # What the machine follows, in its /etc/nixos/flake.nix.
    SUDOX_FLAKE = "github:ericdallo/sudox";
    # Its system.stateVersion.
    NIXOS_RELEASE = lib.trivial.release;
  };
  text = builtins.readFile ./install.sh;
  meta.description = "Installs sudonix, a PC dedicated to sudox, on a machine over SSH";
}
