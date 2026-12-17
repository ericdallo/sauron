# `nix run github:ericdallo/sauron#install -- <user@host>`: installs sauronix on
# a machine over SSH (install.sh).
{ lib
, writeShellApplication
, coreutils
, nix
, nixos-anywhere
, openssh
}:

writeShellApplication {
  name = "sauronix-install";
  runtimeInputs = [ coreutils nix nixos-anywhere openssh ];
  runtimeEnv = {
    # What the machine follows, in its /etc/nixos/flake.nix.
    SAURON_FLAKE = "github:ericdallo/sauron";
    # Its system.stateVersion.
    NIXOS_RELEASE = lib.trivial.release;
  };
  text = builtins.readFile ./install.sh;
  meta.description = "Installs sauronix, a PC dedicated to sauron, on a machine over SSH";
}
