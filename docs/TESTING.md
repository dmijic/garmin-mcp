# Verification

Run `npm test` for six synthetic suites. They cover discovery, PKCE failure, resource and origin checks, refresh replay, revocation, strict inputs, owner pairing, scope separation, fixture rollback, locking, competing claims, offline and expired jobs, unknown dispatch, nested sets, kg/lb validation and emergency shutdown. The worker tests exercise the guard and queue. They do not establish that the current Garmin DOM matches the experimental controls.

Run `node scripts/probe.mjs` only with your own configured server. It validates OAuth, initialization, five read tools, proof correlation, the workout gate, preview, presence of recorded metrics and revocation. Full activity payloads and OAuth credentials must never be logged.

A private test installation has completed an authenticated read, ChatGPT status and preview, and a delayed Dot status call with a distinct audit proof. Actual A and B saves, watch dispatch, duplicate checks and physical verification remain untested. No public fixtures contain personal data.
