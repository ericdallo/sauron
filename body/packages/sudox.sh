#!@shell@
# shellcheck shell=bash
# `sudox` entry point, installed by sudox.nix.
set -euo pipefail

bb=(@babashka@ --config @out@/share/sudox/bb.edn --main sudox.main)

# Line editing and history for the interactive chat.
if [[ "${1:-}" == chat && -t 0 ]]; then
  exec @rlwrap@ -C sudox "${bb[@]}" "$@"
fi

exec "${bb[@]}" "$@"
