NIX := nix --experimental-features 'nix-command flakes'
SERVER ?= sauron@sauronix.local

.PHONY: test lint check check-vm build vm install-sauronix deploy login

# Unit tests, no Nix needed: the brain's (Babashka), the voice's and the
# music player's (Python, standard library only), the skins' and the relay
# page's (Node, no dependencies).
test:
	cd brain && bb test
	cd voice && python3 -m unittest discover -s tests
	cd music && python3 -m unittest discover -s tests
	cd skins && node --test
	cd pages && node --test

# clj-kondo, ruff and node --check (all in `nix develop`).
lint:
	cd brain && clj-kondo --lint src test
	cd voice && ruff check . && ruff format --check .
	cd music && ruff check . && ruff format --check .
	cd skins && for f in shared/*.js station/*.js desktop/*.js test/*.js; do node --check "$$f" || exit 1; done
	cd pages && for f in oauth/callback/*.js test/*.js; do node --check "$$f" || exit 1; done

# The package builds, which run the unit tests in the sandbox (and
# shellcheck, for the installer).
check:
	system=$$($(NIX) eval --impure --raw --expr builtins.currentSystem) && \
	$(NIX) build --no-link -L ".#checks.$$system.sauron" ".#checks.$$system.sauron-voice" \
	  ".#checks.$$system.sauron-music" ".#checks.$$system.sauron-skins" ".#checks.$$system.install"

# The VM tests, one at a time (each takes 4 to 7 GB of RAM; `nix flake check`
# runs everything at once): the NixOS module, its Wi-Fi, sauronix, and
# sauronix's disk.
check-vm:
	system=$$($(NIX) eval --impure --raw --expr builtins.currentSystem) && \
	for check in module wifi sauronix disk; do $(NIX) build --no-link -L ".#checks.$$system.$$check" || exit 1; done

# A made-up sauronix's system closure (body/sauronix/example.nix).
build:
	$(NIX) build '.#nixosConfigurations.example.config.system.build.toplevel'

# The made-up sauronix in a local VM: console login sauron/sauron, ssh -p 2222 sauron@localhost.
vm:
	$(NIX) build '.#nixosConfigurations.example.config.system.build.vm'
	QEMU_OPTS="-cpu host -smp 2 -m 4096M -machine type=q35,accel=kvm" ./result/bin/run-sauronix-vm

# Installs sauronix on TARGET (user@host: a NixOS installer, or any Linux) with
# this checkout as sauron, ERASING one of its disks: it asks which, and before.
# See body/README.md.
install-sauronix:
	@test -n "$(TARGET)" || { echo "Usage: make install-sauronix TARGET=<user@host>" >&2; exit 2; }
	$(NIX) run '.#install' -- --sauron 'git+file://$(CURDIR)' $(TARGET)

# Builds the server's own config (its /etc/nixos: machine.nix, facter.json)
# here, with this checkout as sauron, and switches the server to it over SSH;
# the server fetches what it can from the binary cache itself. Extra ssh
# options go in NIX_SSHOPTS.
deploy:
	@ssh $(NIX_SSHOPTS) $(SERVER) test -f /etc/nixos/flake.nix || { \
	  echo "$(SERVER) has no /etc/nixos/flake.nix: only machines set up by the installer can be deployed to (body/README.md)." >&2; \
	  exit 1; }
	@dir=$$(mktemp -d); trap 'rm -rf "$$dir"' EXIT; \
	ssh $(NIX_SSHOPTS) $(SERVER) tar -C /etc/nixos -cf - . | tar -C "$$dir" -xf - && \
	nixos-rebuild switch --flake "path:$$dir#sauronix" --override-input sauron "git+file://$(CURDIR)" \
	  --target-host $(SERVER) --sudo --use-substitutes

# Signs sauron in to your ChatGPT subscription: it prints a code to enter on any
# phone or computer.
login:
	ssh $(NIX_SSHOPTS) -t $(SERVER) sauron login
