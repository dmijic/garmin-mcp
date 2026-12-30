# Operations

## Private installation

Use one dedicated HTTPS website with Node.js 24 and a reverse proxy that preserves Host and Authorization and sets X-Forwarded-Proto to https. Set the SSH alias hostinger to your verified account. The control scripts assume the Hostinger Node 24 binary and the default private path. Review both before use.

On the server, create ~/.garmin-workout-mcp with mode 0700 under umask 077. Keep every file there at 0600. Create config.json with an origin such as https://fitness.example.org and an owner generated once using 16 random bytes encoded in hexadecimal. Use a fresh owner for every installation. Precreate state.sqlite. Copy scripts/authorize.mjs into the private directory over SSH. Supply the official Personal key in the private file garmin by secret-manager pipe over SSH. Never use a shell argument or webroot file. The server reads this file on demand. Leave enable-write absent or set to no.

On macOS, scripts/key.swift provides masked Keychain entry for a new installation. Compile with swiftc. To rotate, create the replacement in Garmin, verify the new protected entry and transfer through an encrypted pipe to a private 0600 staging file. Atomically rename only after verifying it, run the probe, then revoke the old key via Garmin. Never print Keychain output.

Build with the development checks. Upload the reviewed ZIP to the dedicated Node application, choose Express, Node 24, npm, build script build, entry server.js. No environment secrets belong in the upload. Check /healthz, both discovery documents, the /mcp 401 challenge, and an authenticated probe after restart.

Locally create .private with mode 0700. Store only the matching HTTPS origin in .private/site.json as a JSON object with the origin property. Use a trusted Node 24 binary for the private worker link.

```sh
umask 077
mkdir -p .private
ln -s "$(command -v node)" .private/node
swiftc scripts/worker-key.swift -o .private/worker-key
.private/worker-key provision
node scripts/probe.mjs
```

Provision installs only a credential digest on the server. To rotate, stop the worker, provision a new Keychain account by updating the worker helper account name and recompiling, then provision again. The old digest no longer authenticates.

## Pair ChatGPT

In Plugins, add a custom MCP with the full HTTPS /mcp endpoint. Choose OAuth, user-defined client workout-chatgpt, method none, PKCE S256 and training.read. Confirm the discovered resource and exact callback https://chatgpt.com/connector_platform_oauth_redirect. Start connecting, verify the origin, and run `scripts/control.sh pair` locally. Enter the pairing identifier from your own current consent screen. Approve on that screen within 90 seconds. Never approve a request initiated elsewhere. Repeat after family expiry.

## Control and recovery

| Command | Effect |
| --- | --- |
| `scripts/control.sh status` | Worker state and live read probe using a separate short-lived client |
| `scripts/worker resume` | Foreground worker with dedicated Chrome profile, also available via scripts/resume.command |
| `scripts/worker status` | Local process and most recent heartbeat |
| `scripts/worker stop` | Stop the dedicated process |
| `scripts/worker block` | Set both write flags to no |
| `scripts/control.sh revoke` | Revoke this installation's OAuth grants, including ChatGPT |
| `scripts/control.sh disable` | Stop the worker, block writes, disable service and revoke grants |
| `scripts/control.sh restore-read` | Restore read-only routing, then pair again if revoked |

After restart use resume. There is no daemon, inbound worker port or public tunnel. Login and MFA are performed by the owner. The current build stops at unbound after login until a supervised bootstrap verifies the controls. Avoid creating a second copy if a save was attempted.

Keep a private copy of config.json and the matching administrator script, plus the previous verified release ZIP. Keep API credentials in Keychain. Preserve the live SQLite database and local attempt markers during code rollback. Do not restore stale OAuth or job state. If necessary disable the installation, deploy the previous reviewed ZIP to the same website, verify its storage compatibility, restore read-only routing, pair again and run the probe. Leave it disabled if results are uncertain. A service rollback does not revert Garmin data.
