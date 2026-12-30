# Development

Use Node.js 24, npm, TypeScript and Python 3 for reproducible packaging. Swift and Chrome are only needed for local macOS work. Keep the lockfile. No database daemon, container or separate model API is required.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm audit
python3 scripts/pack.py
```

The archive is an explicit source allowlist. Production builds run npm install and npm run build on the host. Bundle neither local test state nor compiled dependencies. Keep a reviewed ZIP for rollback. The repository is public, so use generic examples and exclude all installation-specific evidence.

The OAuth and transport design reuses a single-owner server pattern. The [MIT reference client](https://github.com/pedrokehl/garmin-connect-mcp) was reviewed for Personal API scope and token formats. It is not a runtime dependency.
