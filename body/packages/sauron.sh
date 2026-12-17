#!@shell@
# shellcheck shell=bash
# `sauron` entry point, installed by sauron.nix.
set -euo pipefail

bb=(@babashka@ --config @out@/share/sauron/bb.edn --main sauron.main)

# Line editing and history for the interactive chat.
if [[ "${1:-}" == chat && -t 0 ]]; then
  exec @rlwrap@ -C sauron "${bb[@]}" "$@"
fi

exec "${bb[@]}" "$@"
