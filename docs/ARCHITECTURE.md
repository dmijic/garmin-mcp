# Architecture

Repository and package name changes do not migrate runtime identities. Keep the MCP server identity, Garmin Workout connector, OAuth registrations, private home, Keychain entries and isolated Chrome data directory stable across local moves.

ChatGPT or a local client uses HTTPS and OAuth authorization code with S256 PKCE. The issuer is the configured HTTPS origin. The audience is the full MCP resource ending in /mcp. The protected resource advertises RFC 9728 metadata. A fixed callback, state, host and origin checks, owner approval, body limits and per-process rate limits constrain access. Public health returns only service status.

The OAuth library handles code exchange. The server stores hashed credentials in a private SQLite database. Access lasts ten minutes. Refresh rotates within a seven-day family. Reusing an old refresh credential invalidates the family. An operator matches the current ChatGPT form over SSH. Read-only and plan approvals are distinct. A separate local public client uses a loopback redirect and a short-lived owner grant. There is no public registration.

The server exchanges a Personal key for a short-lived in-memory access token. A rejected token can be renewed once. Forbidden requests stop. A rate limit pauses requests. The summary filters by Zagreb date, limits activities, decodes a bounded FIT download in memory and omits names, notes, locations and identifiers. Missing measurements stay null. The 24-hour proof audit holds a random value, time and client class. Expired records are cleaned on subsequent operations.

An optional macOS process in a dedicated visible Chrome profile polls /worker over outbound HTTPS. It has a separate Keychain credential whose digest is stored server-side. No private web API calls, cookies, selectors or commands are sent by MCP. SQLite transactions bind an expiring plan to one owner, watch, account, workout and exact content. Jobs have a 45-second deadline. Uncertain outcomes remain locked until manual reconciliation. The worker must recheck the grant and local identity before UI actions. Controller and browser code cannot confirm physical receipt.

[Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) · [OpenAPI](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) · [ChatGPT OAuth](https://developers.openai.com/plugins/build/auth)

## Version 0.2.0

The existing MCP server registers the ten reads in reads.ts for version 2 consent. api.ts exchanges credentials, bounds concurrency and coalesces identical requests. routes.ts supplies fixed paths. Wellness and activities select public response fields. decoder.ts runs FIT parsing off the HTTP thread with a separate memory limit and deadline. coaching.ts uses ephemeral step observations. No worker, browser, device credentials, LLM or external database is in this path.

Only the original five tools are visible to older grants. The read version survives refresh rotation. A newly approved form discloses the extended categories. The write flag and separate write scope still gate the experimental tools. The independent read_audit table records only time, fixed client class, tool, optional coaching mode and status. No arguments, activity IDs or responses are persisted there.

## Supervised test channel

The foreground local OAuth client and the Keychain-authenticated worker run as separate processes. The worker claims one matching job, rechecks its grant and records an exclusive attempt marker. A trusted operator checks the active browser account, watch, template ID, content and deadline, performs a single visible action and supplies a private structured observation. This is operator testimony. The worker has no access to the browser session and cannot independently verify its DOM. A saved revision requires a fresh read of the same ID. Dispatch requires a separate job and an explicit acceptance message. The controller checks the result, repeats the same request to verify idempotency, revokes its temporary grant and closes the SSH window. There is no automatic browser fallback.

## Private plans in 0.3.0

The existing OAuth server requires a separate plan scope. PlanStore binds an expiring preview to the owner, client, OAuth authorization family and complete validated draft. Token rotation within the same grant preserves previews. A transaction checks the current access token, grant, content and base revision before appending an immutable version. The confirmation UI belongs to the client. A separate device credential only reads the latest plan and its FIT export. The app can show a set guide even when native import is uncertain.

| Boundary | Evidence | Still unknown |
|---|---|---|
| Preview | Exact proposed blocks and expiry | Whether the owner will approve |
| Save | New revision and server readback | Whether the watch has fetched it |
| Download | FIT bytes returned to the client | Whether native import completed |
| Local lookup | One app-owned workout with the expected name | Exact steps until inspected |
| Open | Garmin offers to start | Whether the timer was started |
| Activity | A recorded session appears after sync | Which private revision was followed unless linked or confirmed |

The watch app never reports a physical receipt to the MCP server. [Setup and recovery](CONNECT_IQ.md).
