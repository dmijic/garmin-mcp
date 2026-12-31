# Operations

For a new server use [the self-hosting guide](SETUP.md) first. Use this runbook to maintain an installation. The supervised worker is optional. Its provisioning and browser procedures are unnecessary for ordinary reads and private plans.

## Private installation

Use one dedicated HTTPS website with Node.js 24 and a reverse proxy that preserves Host and Authorization and sets X-Forwarded-Proto to https. Set the SSH alias hostinger to your verified account. The control scripts assume the Hostinger Node 24 binary and the default private path. Review both before use.

On the server, create ~/.garmin-workout-mcp with mode 0700 under umask 077. Keep every file there at 0600. Create config.json with an origin such as https://fitness.example.org and an owner generated once using 16 random bytes encoded in hexadecimal. Use a fresh owner for every installation. Precreate state.sqlite. Copy scripts/authorize.mjs into the private directory over SSH. Supply the official Personal key in the private file garmin by secret-manager pipe over SSH. Never use a shell argument or webroot file. The server reads this file on demand. Leave enable-write absent or set to no.

On macOS, scripts/key.swift provides masked Keychain entry for a new installation. Compile with swiftc. To rotate, create the replacement in Garmin, verify the new protected entry and transfer through an encrypted pipe to a private 0600 staging file. Atomically rename only after verifying it, run the probe, then revoke the old key via Garmin. Never print Keychain output.

Build with the development checks. Upload the reviewed ZIP to the dedicated Node application, choose Express, Node 24, npm, build script build, entry server.js. No environment secrets belong in the upload. Check /healthz, both discovery documents, the /mcp 401 challenge, and an authenticated probe after restart.

Locally create .private with mode 0700. Store only the matching HTTPS origin in .private/site.json as a JSON object with the origin property.

### Optional supervised worker only

Skip this section for the watch app. Use a trusted Node 24 executable for the worker. On APFS, clone it during first installation. Refresh the private executable after upgrading Node. Keep it outside Git and release archives.

```sh
umask 077
mkdir -p .private
test ! -e .private/node && cp -c "$(node -p process.execPath)" .private/node
swiftc scripts/worker-key.swift -o .private/worker-key
.private/worker-key provision
node scripts/probe.mjs
```

Provision installs only a credential digest on the server. To rotate, stop the worker, provision a new Keychain account by updating the worker helper account name and recompiling, then provision again. The old digest no longer authenticates.

## Pair ChatGPT

In Plugins, add a custom MCP with the full HTTPS /mcp endpoint. Choose OAuth, user-defined client workout-chatgpt, method none, PKCE S256 and training.read. Confirm the discovered resource and exact callback https://chatgpt.com/connector_platform_oauth_redirect. Start connecting, verify the origin, and run `scripts/control.sh pair` locally. Enter the pairing identifier from your own current consent screen. Approve on that screen within 90 seconds. Never approve a request initiated elsewhere. Repeat after family expiry.

## Local checkout and launchers

The canonical Git checkout is `~/Dev/garmin-mcp`. Start an offline check from any directory with `~/Dev/garmin-mcp/scripts/resume.command --check`. It validates the runtime and project paths without logging in, opening Chrome, provisioning credentials or starting the worker. The standard launcher still resumes the supervised worker.

The Keychain service remains `garmin-workout-mcp` with accounts `garmin-personal` and `mac-worker-v1`. The dedicated profile stays under `~/Library/Application Support/garmin-workout-mcp`. Hostinger keeps `~/.garmin-workout-mcp`. Preserve these identifiers during checkout moves. Never rerun provision just because the checkout moved. Existing connections use the same OAuth clients and Garmin Workout name.

## Control and recovery

| Command | Effect |
| --- | --- |
| `scripts/control.sh pair` | Approve a matching read-only form before the browser confirmation |
| `scripts/control.sh pair-plans` | Approve a matching read and private plan form before the browser confirmation |
| `scripts/control.sh watch-pair` | Match a pairing reference on your watch within five minutes |
| `scripts/control.sh watch-revoke` | Invalidate device access and outstanding pairing requests without changing OAuth |
| `scripts/control.sh status` | Worker state and live read probe using a separate short-lived client |
| `scripts/worker resume` | Foreground worker with dedicated Chrome profile, also available via scripts/resume.command |
| `scripts/worker status` | Local process and most recent heartbeat |
| `scripts/worker stop` | Stop the dedicated process |
| `scripts/worker block` | Set both write flags to no |
| `scripts/control.sh revoke` | Revoke this installation's OAuth grants, including ChatGPT |
| `scripts/control.sh disable` | Stop the worker, block writes, disable service and revoke grants |
| `scripts/control.sh restore-read` | Restore read-only routing, then pair again if revoked |

For a supervised worker restart use resume. There is no daemon, inbound worker port or public tunnel. Login and MFA are performed by the owner. The current build stops at unbound after login until a supervised bootstrap verifies the controls. Avoid creating a second copy if a save was attempted.

Keep a private copy of config.json and the matching administrator script, plus the previous verified release ZIP. Keep API credentials in Keychain. Preserve the live SQLite database and local attempt markers during code rollback. Do not restore stale OAuth or job state. If necessary disable the installation, deploy the previous reviewed ZIP to the same website, verify its storage compatibility, restore read-only routing, pair again and run the probe. Leave it disabled if results are uncertain. A service rollback does not revert Garmin data.

## Version 0.3.0 upgrade and recovery

1. Verify the deployment target, back up configuration, flags, administrator scripts and a consistent SQLite snapshot outside the webroot. Check the backup using SQLite integrity_check. Retain the previous ZIP by checksum. The public bundle now includes LICENSE, so do not equate different builds solely by version number.
2. Run [development checks](DEVELOPMENT.md). Inspect the archive and keep the live private home in place. Deploy the reviewed server ZIP, update private authorize.mjs and watch.mjs separately, and keep enable-write off. Preserve existing consent scopes, owner and issuer, jobs, watch state and worker credentials. The new tables are additive.
3. Validate discovery, authorization, read-only access and state counts. Opt into private plans and watch access only with the owner's explicit approval. Use [the pairing procedure](CONNECT_IQ.md). The live read probe tests the local client. Verify ChatGPT separately.
4. Preserve backups and stop on unexpected state changes. Follow [rollback and revocation](CONNECT_IQ.md#recovery). Disabling a feature flag pauses access. Revoke compromised grants separately. Do not overwrite active state with an old backup.

## Historical 0.2.0 read-only upgrade

1. Confirm the current release and hash. Record counts of active grants and pending jobs without logging their payloads. Back up config.json, authorize.mjs, enable-write and worker.sha256 to a private 0700 directory under the private home. Use Node SQLite backup on a live database and check integrity on the copy. Keep the key separately in the existing credential store. Retain the previous verified ZIP.
2. Run the development checks. Inspect the 19 source entries. Use only this application's existing Node 24 build. Preserve the private home, issuer, audience, owner, OAuth client IDs, redirect URIs, database and both write flags.
3. Older grants can use only the five legacy tools. Prefer a new approval for expanded reads. An explicitly authorized in-place upgrade can mark only the verified owner's single active read-only ChatGPT family with readVersion 2 in a transaction. Verify issuer, audience, subject, redirect URI, scope and exactly one active family first. Never broaden another grant, extend expiry or restore a consumed token. Refresh the existing ChatGPT tool list. Do not duplicate the connector.
4. Verify HTTPS, /healthz, both discovery documents, the unauthenticated challenge, authenticated initialization, the tool list, legacy tools, real reads, the worker state and a second check after restart. Check adjacent applications independently. Match the private read_audit client, UTC millisecond start, tool, mode and status with the completed response. Audit rows age out after 24 hours on a subsequent read. The server alone cannot distinguish a scheduled task from an interactive ChatGPT call.
5. On regression redeploy the previous reviewed ZIP to the same application, preserve live SQLite and private files, recheck discovery and the previous tool count with that release's probe. The additional audit table is additive. Do not replay old snapshots, jobs or credentials. Refresh the existing ChatGPT tools again. Restore configuration from backup only when verified damaged. Investigate any database recovery offline to prevent reactivating old grants.

### Optional private settings

A private read-settings.json beside config.json can override the following defaults. Validate before restart. Do not add credentials. Leave existing installations at defaults unless there is an operational reason to change them.

| Key | Default | Bounds |
|---|---:|---|
| live_s | 90 | 5–600 |
| history_s | 900 | 60–86400 |
| fit_s | 1800 | 60–86400 |
| stale_minutes | 30 | 5–120 |
| recent_minutes | 60 | 10–180 |
| break_minutes | 60 | 30–120 |

There is no persistent health cache. Restart clears cached responses and step history. Identical pending calls share one fetch. Cache keys are credential-specific. Limits per process are 128 entries, 12 MiB of serialized data, 1 MiB per cached response, three simultaneous operations and 20 queued. FIT caches only normalized fields. History may lag manual edits until expiry. No raw file is written. Limits are 3 MiB JSON, 8 MiB FIT or single FIT ZIP, 65,000 messages, 5 seconds in an isolated decoder, 8.5 seconds per HTTP request, 16 upstream calls and 21 seconds per extended read. The structured response cap is 45 KiB before the MCP text copy. On 429 honor Retry-After or wait one minute. Transient errors have one retry with jitter. Access denial does not trigger a retry loop.

## Supervised A/B test

This is a one-time operator procedure for a separately approved synthetic workout. Keep both write flags off outside the short window and the automatic local worker stopped throughout. Do not run provision. Never move a Garmin browser session to the server.

1. Back up the private server configuration and live SQLite state, check integrity and confirm no pending jobs, prior sends, pre-existing write grants or naming collisions. Stop on uncertainty. Use only a signed-in official browser tab and the single verified watch. Check the account and device links without logging their values.
2. Keep private evidence under the existing macOS application support directory in a 0700 subdirectory named ab- followed by the four-character suffix from .private/test-name. Use 0600 files. Record an exclusive creation marker before the first save. In Connect use individual exercise steps with timed rests only between them. The title may use a pencil control beside the sport name. If the editor gives a default title, reopen and rename that same ID. Never start creation again after a save attempt.
3. Reopen A, check one copy, and record snapshot-A.json using the strict input in scripts/bind-test.mjs. Bind the account and watch to this test by separately hashing the JSON arrays of supervised-v1, role (profile or watch), workout ID as a string, name and the exact visible link href with SHA-256. Hash the concatenated lowercase hex results in profile then watch order. Store only this combined digest in binding. Send A once, record the acceptance and obtain a physical check before the second binding stage.
4. Via owner SSH from the existing Node application root run the reviewed scripts/bind-test.mjs as an ES module with private JSON on stdin. Supply origin, binding, snapshot and stage snapshot, then stage physical only after owner confirmation. Keep its JSON results with origin and binding in snapshot-pin.json and physical-pin.json respectively. A confirmed-A file records the owner-confirmed observation. Keep all private values out of command lines and logs. A partial database or pin update must be reconciled in place.
5. Compile the supervised helper locally with `swiftc scripts/worker-key.swift -o .private/supervised-key`. Confirm that unsaved edits do not affect a separate read before staging B. Before each operation recompute the binding from the active UI and save it in current-apply or current-send. Compare the exact prior revision, ensure one account and one compatible watch. Stop if anything differs. Validate the unsaved B or device dialog before starting the timer.
6. Run `node scripts/supervised.mjs client apply` from the repository root. Act once immediately after authorization while the terminal is connected, before the UTC deadline. After reopening the same ID, write the checked observation to apply-receipt in the private directory. Include binding, id, name, the observed sequence of five normalized steps from scripts/guard.mjs and observed set to reopened_same_id. Confirm the job and replay. Repeat the separate process for `node scripts/supervised.mjs client send` using send-receipt and accepted_once only after explicit UI acceptance. The script never clicks in a browser. Do not prepare receipts in advance.
7. Check `node scripts/supervised.mjs status` for local evidence. Confirm the remote flag reads no and check the queue, live write grants and connector independently. Ctrl-C stops supervision. The remote shell restores the flag on normal exit or a read timeout of 85 seconds. After any interruption verify closure and use `scripts/worker block` if needed. Preserve uncertain attempts and credentials. Do not clear the queue or replay a send. Check Connect and the watch separately. Keep B after success. No release rollback is necessary for the local scripts. A rollback must preserve the pin, jobs and grants and must never implicitly revert a Garmin workout.

## Optional private plans

Use [Connect IQ setup and rollback](CONNECT_IQ.md) for private plans. Keep the existing read-only pairing process for read clients. The emergency disable and restore-read commands also turn off plan and watch access. Global revocation clears previews and device access. Routine watch revocation is independent of OAuth.
