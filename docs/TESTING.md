# Verification

Run `npm test` for synthetic tests. They cover discovery, PKCE failure, resource and origin checks, refresh replay, revocation, strict inputs, owner pairing, scope separation, fixture rollback, locking, competing claims, offline and expired jobs, unknown dispatch, nested sets, kg/lb validation and emergency shutdown. The worker tests exercise the guard and queue. They do not establish that the current Garmin DOM matches the experimental controls.

Run `node scripts/probe.mjs` only with your own configured server. It validates OAuth, initialization, 15 read tools, proof correlation, the workout gate, preview, presence of recorded metrics and revocation. Full activity payloads and OAuth credentials must never be logged.

A private test installation has completed an authenticated read, ChatGPT status and preview, and a delayed Dot status call with a distinct audit proof. The supervised binding tests cover a mismatched account or device binding, missing A confirmation, replacement IDs, repetitions, rest, weight and the distinction between a reload and an accepted dispatch. Record live save, dispatch, device and duplicate evidence separately outside Git. No public fixtures contain personal data.

## Launcher check

Run `scripts/resume.command --check` from outside the repository on a provisioned Mac. Confirm the printed path matches the active Git root. Check `scripts/worker status` separately. No browser startup or worker provisioning is needed.

## Read upgrade

The read tests cover 28 route contracts including two excluded routes, synthetic wellness shapes, identity and scope rejection, revoked and expired credentials, legacy visibility, request budgets, overlong pages, cache coalescing, rate limits, transient errors, DST, overnight sleep, corrupted FIT and ZIP, isolated decoding, ambiguous exercises, repeated steps, incomplete sets, bodyweight, progress and coaching. Use only synthetic fixtures in Git.

For live verification record daily summary, steps, sleep, recovery, 30 and 90 day pages, latest strength and a known historical recording. Compare the original FIT with the activity summary and embedded workout. Count unmapped sets on several sessions. Exercise each mode and measure repeat calls. Verify all 15 tools with the worker offline. Preserve only minimized evidence outside the checkout. Check other sites separately after deployment. Confirm actual ChatGPT calls and scheduled Dot executions with private audit times. A local probe proves neither channel.

## Private plans

test/plans.mjs covers FIT decode and integrity, exact exercises, per-set loads, missing vs zero, step constraints, OAuth separation, competing revisions, modified previews, rotation within one authorization, rejection across grants, replay, device pairing, guide units, stale FIT revision, revocation and shutdown. Separately test a synthetic plan through the remote MCP. Verify the two FIT exports with the SDK and check the guide in the simulator. Record actual ChatGPT consent, physical import, duplicate checks and button behavior independently. Keep evidence private.
