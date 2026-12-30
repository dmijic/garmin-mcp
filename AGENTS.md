# garmin-mcp

Use the canonical garmin-mcp Git root under ~/Dev. Preserve any local Codex attachments. The ChatGPT connector stays Garmin Workout. Keep credential names, OAuth identities and private runtime directories independent of the checkout name.

Start by checking the working directory, Git state and runtime. Reuse this checkout. Keep the installation single-owner. Only the official Garmin Personal API may receive its key. Never print secrets, OAuth parameters, raw activity data, device identifiers or browser profiles. Keep private state outside Git, build archives and web roots.

Run the checks in [Development](docs/DEVELOPMENT.md). Keep writes disabled. The browser adapter is experimental and needs a supervised inspection of authenticated controls. Never infer delivery from acceptance. Preserve ambiguous attempts and reconcile them before continuing. Review security independently before enabling any external change.

For Personal API changes review docs/GARMIN_API_COVERAGE.md and docs/DATA_MODEL.md. Keep all live evidence outside this public checkout. Test new routes synthetically, enforce the private consent version and verify the actual remote MCP separately. Preserve prior consent limits on refresh. Never expand a grant without explicit owner approval.
