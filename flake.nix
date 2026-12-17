{
  description = "sudox, a personal AI assistant for Linux, and sudonix, a PC dedicated to it";

  inputs = {
    # Stable, for a server. Bump with `nix flake update`.
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    # Formats the disk when installing a sudonix.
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
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.sudox;
        }))
        # `nix run github:ericdallo/sudox#install -- <user@host>`: installs
        # sudonix on a machine, see body/README.md.
        (forInstallerSystems (pkgs: {
          install = pkgs.callPackage ./body/install { };
        }));

      overlays.default = final: _prev: import ./body/packages final;

      # services.sudox, running this flake's packages unless set otherwise.
      nixosModules.default = { pkgs, ... }:
        let
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          imports = [ ./body/modules/sudox.nix ];
          services.sudox.revision = lib.mkDefault (self.rev or self.dirtyRev or null);
          services.sudox.package = lib.mkDefault packages.sudox;
          services.sudox.voice.package = lib.mkDefault packages.sudox-voice;
          services.sudox.music.package = lib.mkDefault packages.sudox-music;
          # The skins' windows load the system's GPU drivers and the waybar
          # plugin loads into the system's waybar: built with the system's
          # nixpkgs, the module's default.
        };

      # A computer sudox acts on, once paired with it: see body/README.md.
      nixosModules.computer = ./body/modules/computer.nix;

      # sudonix, a PC dedicated to sudox: see body/README.md.
      nixosModules.sudonix = {
        imports = [ disko.nixosModules.disko self.nixosModules.default ./body/sudonix ];
      };

      # A sudonix, with the modules saying what's particular to the machine:
      # its /etc/nixos/flake.nix has
      #   nixosConfigurations.sudonix = sudox.lib.sudonix { modules = [ ./machine.nix ]; };
      lib.sudonix = { modules ? [ ] }: lib.nixosSystem {
        modules = [ self.nixosModules.sudonix ] ++ modules;
      };

      # A made-up sudonix, for `make build` and `make vm`: not one to deploy.
      nixosConfigurations.example = self.lib.sudonix {
        modules = [ ./body/sudonix/example.nix ];
      };

      checks = forAllSystems (pkgs: {
        # Building the packages runs the unit tests (and shellcheck, for the
        # installer).
        inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) sudox sudox-voice sudox-music sudox-skins install;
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
        # A sudonix in a VM, with its desktop and headless.
        sudonix = import ./body/tests/sudonix.nix {
          inherit pkgs;
          modules = [ self.nixosModules.sudonix ./body/sudonix/example.nix ];
        };
        # Its disk, formatted over what an older system left.
        disk = import ./body/tests/disk.nix {
          inherit pkgs;
          diskoScript = (self.lib.sudonix {
            modules = [ ./body/sudonix/example.nix { sudonix.disk = lib.mkForce "/dev/vdb"; } ];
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
