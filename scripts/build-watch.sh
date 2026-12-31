#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
ciq="$HOME/Library/Application Support/garmin-workout-mcp/ciq"
sdk=${CIQ_SDK:-"$ciq/sdk"}
out="$PWD/.private/ciq/build"
mkdir -p "$out" "$ciq"
key="$ciq/developer.der"
if [ ! -e "$key" ]; then
  (set -C; openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 2>/dev/null | openssl pkcs8 -topk8 -inform PEM -outform DER -nocrypt > "$key")
fi
test -s "$key"
node --input-type=module <<'JS'
import fs from "node:fs";
const {origin}=JSON.parse(fs.readFileSync(".private/site.json"));
if(!/^https:\/\/[a-z0-9.-]+$/.test(origin))throw Error("origin");
fs.writeFileSync(".private/ciq/build/Site.mc", "const SERVER = "+JSON.stringify(origin)+";\n");
JS
cat >"$out/monkey.jungle" <<'JUNGLE'
project.manifest = ../../../watch/manifest.xml
base.sourcePath = ../../../watch/source;Site.mc
base.resourcePath = ../../../watch/resources
JUNGLE
"$sdk/bin/monkeyc" -f "$out/monkey.jungle" -d fenix6xpro -o "$out/Plan.prg" -y "$key" -r -w -l 1
