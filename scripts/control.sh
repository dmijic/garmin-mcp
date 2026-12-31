#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-status}" in
 status)
 scripts/worker status
 node scripts/probe.mjs
 ;;
 pair|pair-plans)
 printf 'Enter the matching ID from your own consent screen for %s: ' "$1" >&2
 IFS= read -r pair
 printf %s "$pair" | ssh -o BatchMode=yes hostinger "/opt/alt/alt-nodejs24/root/bin/node --no-warnings ~/.garmin-workout-mcp/authorize.mjs $1"
 ;;
 watch-pair)
 printf 'Reference displayed on your own watch: ' >&2
 IFS= read -r pair
 printf %s "$pair" | ssh -o BatchMode=yes hostinger '/opt/alt/alt-nodejs24/root/usr/bin/node --no-warnings ~/.garmin-workout-mcp/watch.mjs approve'
 ;;
 watch-revoke)
 ssh -o BatchMode=yes hostinger '/opt/alt/alt-nodejs24/root/usr/bin/node --no-warnings ~/.garmin-workout-mcp/watch.mjs revoke'
 ;;
 disable)
 scripts/worker stop
 scripts/worker block
 ssh -o BatchMode=yes hostinger 'set -eu; cd ~/.garmin-workout-mcp; umask 077; touch disabled; printf no >enable-plans; printf no >enable-watch; /opt/alt/alt-nodejs24/root/bin/node --no-warnings authorize.mjs revoke'
 ;;
 restore-read)
 ssh -o BatchMode=yes hostinger 'set -eu; cd ~/.garmin-workout-mcp; umask 077; printf no >enable-write; printf no >enable-plans; printf no >enable-watch; if test -f disabled; then /opt/alt/alt-nodejs24/root/bin/node --no-warnings authorize.mjs revoke; mkdir -p backup; mv disabled "backup/disabled-$(date +%s)"; fi'
 ;;
 revoke)
 ssh -o BatchMode=yes hostinger '/opt/alt/alt-nodejs24/root/bin/node --no-warnings ~/.garmin-workout-mcp/authorize.mjs revoke'
 ;;
 *) exit 2;;
esac
