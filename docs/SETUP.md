# Self-hosting from a fresh checkout

Use a dedicated site and a private operating-system account per installation. This guide covers version 0.3.0. If a server already has state, use [Operations](OPERATIONS_RUNBOOK.md) for upgrades. Never regenerate an owner or replace an existing database.

## 1. Check prerequisites

- Node.js 24 and npm on the build machine and server, Python 3 for bundling, SSH with a verified host key for owner approval, and persistent storage outside the website.
- One public HTTPS origin under your control. Use a lowercase hostname without a port, path or trailing slash. The example `https://fitness.example.org` is a placeholder.
- Your own [Garmin Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) key for recorded data. Consult the [FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) for permitted uses. Private plans use the FIT catalogue and local database independently of health reads.
- A client with support for authenticated remote MCP. For ChatGPT check [custom MCP support](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [OAuth requirements](https://developers.openai.com/plugins/build/auth). Features can vary by workspace. Plan edits need an enabled write action.
- A [compatible watch and SDK](CONNECT_IQ.md) only for the watch portion. Neither Chrome automation nor a background Mac worker is required.

## 2. Verify and package the public source

Use [the quick start](../README.md#quick-start-with-synthetic-data) first. Then run these commands from the repository root.

```sh
npm run build
npm audit
python3 scripts/pack.py
unzip -l releases/garmin-mcp-0.3.0.zip
```

Packaging replaces a ZIP with the same version name. Preserve each prior release by checksum before rebuilding. The server archive contains source, package metadata and LICENSE. The watch, local tests and SSH controls stay outside this ZIP.

## 3. Initialize private storage once

Run the following on the **server** as the application owner. Replace the example origin first. The example intentionally stops when the directory already exists. The server and SSH control scripts must resolve the same private home.

```sh
set -eu
umask 077
export GARMIN_HOME="$HOME/.garmin-workout-mcp"
mkdir -m 700 "$GARMIN_HOME"
node --input-type=module <<'JS'
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const origin = 'https://fitness.example.org'
const owner = randomBytes(16).toString('hex')
const files = {
  'config.json': JSON.stringify({ origin, owner }),
  'state.sqlite': '',
  'enable-write': 'no',
  'enable-plans': 'no',
  'enable-watch': 'no'
}
for (const [file, value] of Object.entries(files)) {
  writeFileSync(join(process.env.GARMIN_HOME, file), value, { flag: 'wx', mode: 0o600 })
}
JS
```

Store the Personal API key as the complete contents of the private file `garmin`, mode 0600. Use a secret manager or masked local input over SSH. Never type a key as an argument or paste it into a chat. On macOS, `scripts/key.swift` can populate a local Keychain entry. It does not configure the server by itself.

For a **new** server with verified SSH access, this local Python example prompts without echo. Run in an interactive terminal. The remote command refuses to overwrite an existing file. Replace the SSH alias if necessary.

```sh
python3 - <<'PY'
import getpass, subprocess, warnings
warnings.simplefilter('error', getpass.GetPassWarning)
key = getpass.getpass('Personal API key: ').strip()
if not 16 <= len(key) < 8192 or '://' in key or not all(32 < ord(c) < 127 for c in key):
    raise SystemExit('Invalid input')
subprocess.run(['ssh', '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
                'hostinger', 'set -euC; umask 077; cd ~/.garmin-workout-mcp; cat >garmin'],
               input=key.encode(), check=True)
PY
```

Copy the two reviewed owner scripts from the checkout over SSH. On a new installation run the following locally.

```sh
scp scripts/authorize.mjs scripts/watch.mjs hostinger:.garmin-workout-mcp/
ssh hostinger 'cd ~/.garmin-workout-mcp && chmod 600 authorize.mjs watch.mjs && node --version'
```

The bundled `scripts/control.sh` uses an SSH alias called `hostinger` and fixed Hostinger Node paths. Verify your host, private home and executable paths before calling it. On other hosts you can use the equivalent commands below. Approval commands expect the reference from your **own current** approval screen on standard input. Run only the matching command. Never use approval references received from strangers.

| Request | Command on the private host, from the private directory |
|---|---|
| Read consent | `node authorize.mjs pair` |
| Read and private plan consent | `node authorize.mjs pair-plans` |
| Watch pairing | `node watch.mjs approve` |
| Lost watch | `node watch.mjs revoke` |

For the first three commands enter the reference then end standard input, for example with Enter and Ctrl-D in a terminal. No permanent SSH access is delegated to the watch or to ChatGPT.

## 4. Start and check the service

Hostinger reference settings are Express, Node 24, npm, build script `build` and entry `server.js`. For a separate server extract the archive to a dedicated application directory, run `npm ci --ignore-scripts` with build dependencies, `npm run build` and `npm start` under a process manager. The default listener is `127.0.0.1:3310`. Set `PORT` through the process environment if needed. No .env file is loaded automatically. Hostinger's recognized build directory layout selects the account's private home automatically.

Terminate TLS on a trusted proxy. Preserve Host and Authorization, replace incoming forwarded-protocol values with `X-Forwarded-Proto: https` and route the whole origin to the application. OAuth discovery, callbacks and watch routes live outside `/mcp`. Disable request body, query string, cookie and authorization logging. Keep the loopback listener private.

```sh
base=https://fitness.example.org
curl -fsS "$base/healthz"
curl -fsS "$base/.well-known/oauth-protected-resource/mcp"
curl -fsS "$base/.well-known/oauth-authorization-server"
curl -sS -o /dev/null -w '%{http_code}\n' "$base/mcp"
curl -sS -o /dev/null -w '%{http_code}\n' "$base/watch/latest"
```

Expect healthy JSON and public discovery documents with your origin and MCP resource. The two unauthenticated checks should both return 401. A healthy process alone proves neither valid Garmin access nor a working watch.

## 5. Connect ChatGPT

1. Configure a private MCP connection to your origin plus `/mcp`. Use the fixed public client `workout-chatgpt`, client authentication method `none` and authorization code with S256 PKCE. The exact allowed redirect is `https://chatgpt.com/connector_platform_oauth_redirect`. If the callback differs, stop and review the client registration. Do not use wildcard redirects.
2. Start with `training.read`. Match the origin, client and scope on the approval screen. Run `scripts/control.sh pair` on your trusted computer, paste the displayed reference at the prompt and approve in the browser within 90 seconds. The form itself lasts five minutes.
3. Refresh tools. Ask for `get_status` and then, if authorized, today's daily summary. A configured key is only confirmed by a successful upstream request. If the optional worker is offline, normal reads still work.
4. To opt into private plans, set the private server file `enable-plans` to `yes`. Keep `enable-write` at `no`. Refresh the same connector and request `get_strength_plan` with no arguments. Reconnect if prompted. Verify the form explicitly includes private plan access and use `scripts/control.sh pair-plans`. Old read-only grants cannot save plans.
5. Read the plan list, pick an unused slot and preview one synthetic block. Save only after reviewing and confirming. Reread the slot. The most recent save becomes available to the paired watch.

## 6. Pair and verify the watch

Create ignored `.private/site.json` on your development machine, containing only `{"origin":"https://fitness.example.org"}` with your own origin. Keep the directory mode 0700 and file mode 0600. Follow [Connect IQ installation](CONNECT_IQ.md). The builder embeds the origin. Rebuild when it changes.

Verify each boundary separately using the [test checklist](TESTING.md). Back up the private configuration, signing key and SQLite state before upgrades. See [Operations](OPERATIONS_RUNBOOK.md) for rollback and revocation. Never upload a private home or the generated binary to a public issue or fork.
