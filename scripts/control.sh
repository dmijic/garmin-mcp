#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-status}" in
 status)
 scripts/worker status
 node scripts/probe.mjs
 ;;
 pair)
 printf 'Read-only pairing ID shown on your own OAuth screen: ' >&2
 IFS= read -r pair
 printf %s "$pair" | ssh -o BatchMode=yes hostinger '/opt/alt/alt-nodejs24/root/bin/node --no-warnings ~/.garmin-workout-mcp/authorize.mjs pair'
 ;;
 disable)
 scripts/worker stop
 scripts/worker block
 ssh -o BatchMode=yes hostinger 'set -eu; cd ~/.garmin-workout-mcp; umask 077; touch disabled; /opt/alt/alt-nodejs24/root/bin/node --no-warnings authorize.mjs revoke'
 ;;
 restore-read)
 ssh -o BatchMode=yes hostinger 'set -eu; cd ~/.garmin-workout-mcp; umask 077; printf no >enable-write; if test -f disabled; then mv disabled "backup/disabled-$(date +%s)"; fi'
 ;;
 revoke)
 ssh -o BatchMode=yes hostinger '/opt/alt/alt-nodejs24/root/bin/node --no-warnings ~/.garmin-workout-mcp/authorize.mjs revoke'
 ;;
 *) exit 2;;
esac
