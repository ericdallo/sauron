#!/usr/bin/env bash
# sauron in rofi, as a script mode: rofi -show sauron -modi sauron:sauron-rofi
# It lists the last questions, to ask again; what's picked, or typed, goes to
# sauron through sauron-desktop, whose notification says the answer (its panel
# shows it all).
set -euo pipefail

desktop=@desktop@

if [ $# -eq 0 ]; then
  # Its prompt: what sauron is called (the `name` setting).
  name=$("$desktop" name 2>/dev/null) || name=sauron
  printf '\0prompt\x1f%s\n' "$name"
  "$desktop" recent 2>/dev/null || true
  exit 0
fi
"$desktop" ask "$*" >/dev/null 2>&1 || true
