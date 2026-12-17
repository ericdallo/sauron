#!/usr/bin/env bash
# sudox in rofi, as a script mode: rofi -show sudox -modi sudox:sudox-rofi
# It lists the last questions, to ask again; what's picked, or typed, goes to
# sudox through sudox-desktop, whose notification says the answer (its panel
# shows it all).
set -euo pipefail

desktop=@desktop@

if [ $# -eq 0 ]; then
  printf '\0prompt\x1fsudox\n'
  "$desktop" recent 2>/dev/null || true
  exit 0
fi
"$desktop" ask "$*" >/dev/null 2>&1 || true
