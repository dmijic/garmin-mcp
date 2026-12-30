# Architecture

ChatGPT or a local client uses HTTPS and OAuth authorization code with S256 PKCE. The issuer is the configured HTTPS origin. The audience is the full MCP resource ending in /mcp. The protected resource advertises RFC 9728 metadata. A fixed callback, state, host and origin checks, owner approval, body limits and per-process rate limits constrain access. Public health returns only service status.

The OAuth library handles code exchange. The server stores hashed credentials in a private SQLite database. Access lasts ten minutes. Refresh rotates within a seven-day family. Reusing an old refresh credential invalidates the family. An operator pairs one read-only ChatGPT form over SSH. A separate local public client uses a loopback redirect and a short-lived owner grant. There is no public registration.

The server exchanges a Personal key for a short-lived in-memory access token. A rejected token can be renewed once. Forbidden requests stop. A rate limit pauses requests. The summary filters by Zagreb date, limits activities, decodes a bounded FIT download in memory and omits names, notes, locations and identifiers. Missing measurements stay null. The 24-hour proof audit holds a random value, time and client class. Expired records are cleaned on subsequent operations.

An optional macOS process in a dedicated visible Chrome profile polls /worker over outbound HTTPS. It has a separate Keychain credential whose digest is stored server-side. No private web API calls, cookies, selectors or commands are sent by MCP. SQLite transactions bind an expiring plan to one owner, watch, account, workout and exact content. Jobs have a 45-second deadline. Uncertain outcomes remain locked until manual reconciliation. The worker must recheck the grant and local identity before UI actions. Controller and browser code cannot confirm physical receipt.

[Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/) · [OpenAPI](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) · [ChatGPT OAuth](https://developers.openai.com/plugins/build/auth)
