#!/bin/zsh
set -eu
cd "${0:A:h:h}"
export PATH="$PWD/.private:/usr/bin:/bin:/usr/sbin:/sbin"
if [[ ! -x .private/node ]]; then
  echo "Missing local Node 24 executable"
  exit 1
fi
if [[ "${1:-}" == "--check" ]]; then
  exec ./scripts/worker check
fi
echo "Garmin Connect • Prijavi se u zasebnom prozoru. Upis ostaje zaključan."
exec ./scripts/worker resume
