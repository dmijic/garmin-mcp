# Development

Run these commands from your Git root. The maintainer checkout is `~/Dev/garmin-mcp`. Verify `git rev-parse --show-toplevel` before making changes. The release filename is `releases/garmin-mcp-<version>.zip`. Archive any prior bundle by checksum before running pack.py again for the same version.

Use Node.js 24, npm, TypeScript and Python 3 for reproducible packaging. Swift and Chrome are only needed for local macOS work. Keep the lockfile. No database daemon, container or separate model API is required.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm audit
python3 scripts/pack.py
```

The archive is an explicit source allowlist including the project LICENSE. The package stays private to prevent accidental npm publication. Production builds run npm install and npm run build on the host. Bundle neither local test state nor compiled dependencies. Keep a reviewed ZIP for rollback. The repository is public, so use generic examples and exclude all installation-specific evidence.

The OAuth and transport design reuses a single-owner server pattern. The [MIT reference client](https://github.com/pedrokehl/garmin-connect-mcp) was reviewed for Personal API scope and token formats. It is not a runtime dependency.

Version 0.2.0 adds no npm dependencies. When changing a route, compare the current Swagger and Python wrapper, cover success and missing values in test/reads.mjs and update the coverage table. Run synthetic tests and review the explicit pack allowlist including the worker thread entry. Confirm that production discovers 15 tools for extended consent and five for legacy grants. Compare the cold and warm performance fields without persisting payloads in the repository.

For 0.3.0 also run `scripts/build-watch.sh` with the [Connect IQ prerequisites](CONNECT_IQ.md). Keep simulator harnesses, generated files, signing material and private site settings outside releases. Test the separate 19-tool consent boundary alongside existing read grants.
