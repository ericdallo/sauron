{
  description = "sauron, a personal AI assistant for Linux, and sauronix, a PC dedicated to it";

  inputs = {
    # Stable, for a server. Bump with `nix flake update`.
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    # Formats the disk when installing a sauronix.
    disko = {
      url = "github:nix-community/disko/latest";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, disko }:
    let
      inherit (nixpkgs) lib;
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      # The installer also runs on Macs.
      forInstallerSystems = f: lib.genAttrs (systems ++ [ "aarch64-darwin" ]) (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = lib.recursiveUpdate
        (forAllSystems (pkgs: import ./body/packages pkgs // {
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.sauron;
        }))
        # `nix run github:ericdallo/sauron#install -- <user@host>`: installs
        # sauronix on a machine, see body/README.md.
        (forInstallerSystems (pkgs: {
          install = pkgs.callPackage ./body/install { };
        }));

      overlays.default = final: _prev: import ./body/packages final;

      # services.sauron, running this flake's packages unless set otherwise.
      nixosModules.default = { pkgs, ... }:
        let
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          imports = [ ./body/modules/sauron.nix ];
          services.sauron.revision = lib.mkDefault (self.rev or self.dirtyRev or null);
          services.sauron.package = lib.mkDefault packages.sauron;
          services.sauron.voice.package = lib.mkDefault packages.sauron-voice;
          services.sauron.music.package = lib.mkDefault packages.sauron-music;
          # The skins' windows load the system's GPU drivers and the waybar
          # plugin loads into the system's waybar: built with the system's
          # nixpkgs, the module's default.
        };

      # A computer sauron acts on, once paired with it: see body/README.md.
      nixosModules.computer = ./body/modules/computer.nix;

      # sauronix, a PC dedicated to sauron: see body/README.md.
      nixosModules.sauronix = {
        imports = [ disko.nixosModules.disko self.nixosModules.default ./body/sauronix ];
      };

      # A sauronix, with the modules saying what's particular to the machine:
      # its /etc/nixos/flake.nix has
      #   nixosConfigurations.sauronix = sauron.lib.sauronix { modules = [ ./machine.nix ]; };
      lib.sauronix = { modules ? [ ] }: lib.nixosSystem {
        modules = [ self.nixosModules.sauronix ] ++ modules;
      };

      # A made-up sauronix, for `make build` and `make vm`: not one to deploy.
      nixosConfigurations.example = self.lib.sauronix {
        modules = [ ./body/sauronix/example.nix ];
      };

      checks = forAllSystems (pkgs: {
        # Building the packages runs the unit tests (and shellcheck, for the
        # installer).
        inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) sauron sauron-voice sauron-music sauron-skins install;
        # The NixOS module in a minimal VM, against a fake OpenAI.
        module = import ./body/tests/module.nix {
          inherit pkgs;
          module = self.nixosModules.default;
        };
        # Its Wi-Fi, against simulated radios.
        wifi = import ./body/tests/wifi.nix {
          inherit pkgs;
          module = self.nixosModules.default;
        };
      } // lib.optionalAttrs (pkgs.stdenv.hostPlatform.system == "x86_64-linux") {
        # A sauronix in a VM, with its desktop and headless.
        sauronix = import ./body/tests/sauronix.nix {
          inherit pkgs;
          modules = [ self.nixosModules.sauronix ./body/sauronix/example.nix ];
        };
        # Its disk, formatted over what an older system left.
        disk = import ./body/tests/disk.nix {
          inherit pkgs;
          diskoScript = (self.lib.sauronix {
            modules = [ ./body/sauronix/example.nix { sauronix.disk = lib.mkForce "/dev/vdb"; } ];
          }).config.system.build.diskoScript;
        };
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          # qrencode: the brain's tests check its QR codes against it.
          packages = with pkgs; [ babashka clj-kondo nodejs-slim python3 qrencode ruff shellcheck ];
        };
      });
    };
}
