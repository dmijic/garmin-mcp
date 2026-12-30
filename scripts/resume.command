#!/bin/zsh
set -eu
cd "${0:A:h:h}"
export PATH="$PWD/.private:/usr/bin:/bin:/usr/sbin:/sbin"
if [[ ! -x .private/node ]]; then
  echo "Missing local Node 24 link"
  exit 1
fi
echo "Garmin Connect • Prijavi se u zasebnom prozoru. Upis ostaje zaključan."
exec ./scripts/worker resume
