# garmin-mcp

The repository and npm package are named `garmin-mcp`. The private ChatGPT connector is **Garmin Workout**. Use the existing checkout at `~/Dev/garmin-mcp`. Run commands from its Git root.

A single-owner Streamable HTTP MCP for personal, non-commercial Garmin data. Node.js 24 serves a private OAuth client over HTTPS. The read path runs on the server while the Mac is asleep.

## Version 0.2.0

Ten additional read-only tools cover daily summaries, wellness, recorded activities and attached workouts, strength sets, exercise progress, training statistics and morning, hourly and evening context. See the [tool reference](docs/MCP_TOOLS.md), [Personal API matrix](docs/GARMIN_API_COVERAGE.md), [data model](docs/DATA_MODEL.md) and [Croatian guide](docs/USER_GUIDE.md).

## Compatible original tools

| Tool | Current behavior |
| --- | --- |
| `get_status` | Fresh random proof, UTC time, last successful read and worker state |
| `get_training_summary` | Today in Europe/Zagreb and the latest strength activity, including recorded FIT sets where available |
| `get_workout` | Last verified snapshot of one test workout, or a blocked result |
| `preview_workout_change` | Fixed synthetic A to B comparison. No executable plan until a verified A exists |
| `get_job_status` | Separate evidence for a save and a dispatch |

**Write support is experimental and disabled.** The Personal API exposes activity reads. The browser controls for modifying and dispatching a template still require verification on a signed-in account. This release cannot independently create or deliver a workout to a watch.

## Try it

Run `npm ci --ignore-scripts && npm test` with Node.js 24. Tests use synthetic inputs and loopback HTTP. Follow [Operations](docs/OPERATIONS_RUNBOOK.md) for a private installation and OAuth pairing.

In ChatGPT, select your private plugin and ask “Show my latest strength session. Separate measured weights and reps from missing values.” For an availability check, ask “Call get_status once and return only proof and at.”

[Architecture](docs/ARCHITECTURE.md) · [Requirements](docs/FUNCTIONAL_REQUIREMENTS.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [Roadmap](docs/ROADMAP.md)

This independent project has no affiliation with Garmin. Each operator must supply their own account, key and hosting. Review the [Personal API FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) before using a third-party AI service.
