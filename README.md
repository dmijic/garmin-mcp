# garmin-mcp

**Plan a strength workout in ChatGPT, review each change and download the approved version from your Garmin watch.** The same private server can read recorded activities and wellness data through the Garmin Personal API.

[Hrvatske upute](docs/USER_GUIDE.md) · [Prompt za novi chat](docs/CHATGPT.md) · [Self-hosting](docs/SETUP.md) · [Watch setup](docs/CONNECT_IQ.md) · [Tool reference](docs/MCP_TOOLS.md)

## What happens when you change a workout?

Suppose you finished two sets of dumbbell curls. In a chat with **Garmin Workout** connected, ask:

> In private plan 1, switch to Dumbbell Hammer Curl, three sets of eight at 6 kg. Keep a minute between sets. Leave everything else alone. Show me the changes before saving.

ChatGPT reads the current revision, looks up the exercise in the Garmin FIT profile and prepares a preview. Check the exercise, each set, load and rest. After you confirm, ChatGPT saves the preview and reads the new revision back. The watch app **Moj trening** can now fetch it.

| Synthetic example | Before | After |
|---|---|---|
| Server plan | GM1 v1 | GM1 v2 |
| Exercise | Dumbbell Biceps Curl | Dumbbell Hammer Curl |
| Reps and load | 2 × 10 at 5 kg | 3 × 8 at 6 kg |
| Rest after each set | 60, 0 seconds | 60, 60, 0 seconds |
| FIT steps | 2 active, 1 rest | 3 active, 2 rest |

The plan stays in slot 1. Saving appends a version. The watch can keep multiple versions, so check the suffix before starting. The server never edits a template you created in Garmin Connect. To work from an existing routine, describe it in chat and approve a separate private copy.

## What runs where

```mermaid
flowchart LR
  C["ChatGPT · Garmin Workout"] <-->|"OAuth + MCP"| S["Your Node.js server"]
  S <-->|"Authorized reads"| G["Garmin Personal API"]
  S <-->|"Private plan versions"| D[("SQLite")]
  W["Moj trening · Connect IQ"] -->|"Request latest version"| S
  S -->|"Set guide and FIT workout"| W
  W -->|"Open on watch"| N["Garmin workout player"]
```

- **ChatGPT** interprets feedback. The server validates exact exercise IDs and per-set values. There is no separate model API on the server.
- **Your server** needs HTTPS, Node.js 24 and persistent private storage. The reference deployment uses Hostinger, Express, Streamable HTTP MCP and SQLite. A Mac worker is unnecessary for daily reads and private plans.
- **Your watch** initiates the download over a network connection, typically via a paired phone running Garmin Connect. A successful save alone cannot establish watch delivery. The watch app shows the latest saved plan across all slots.
- **The native Garmin player** handles starting and recording an activity. After saving it on the watch and syncing, query recorded data in a new chat. A planned set is never evidence of a completed set.

## Can I use this repository?

Yes, you can build your own installation. The public repository contains the server, Connect IQ source, tests and instructions. It contains no hosted account, owner approvals, Personal API key, production database or preconfigured watch binary. Each deployment is designed for **one owner**.

| Goal | What you need |
|---|---|
| Run synthetic tests | Git, Node.js 24 and npm. No watch, account or real health records |
| Read your Garmin data | Your own eligible Garmin Personal API access, private HTTPS server and an authorized MCP client |
| Edit a private plan in ChatGPT | A ChatGPT account or workspace that permits custom MCP tools and write actions, plus separate plan consent |
| Download on a watch | Compatible hardware, Connect IQ SDK and device profile, your signing key, initial USB installation, network access and watch pairing |

The watch project targets **`fenix6xpro`** only, which includes the fēnix 6X Pro Solar. Treat other profiles as ports requiring device-specific testing. The UI is in Croatian. There is no Connect IQ Store installation in this project. The scripts assume macOS for watch builds and a particular Linux host layout for administration. Check those paths before use. Hosting, account eligibility and service pricing depend on your providers.

### Quick start with synthetic data

```sh
git clone https://github.com/dmijic/garmin-mcp.git
cd garmin-mcp
node --version
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
```

Use Node 24.x. The test command compiles TypeScript and exercises local HTTP, OAuth, plan validation, FIT encoding and decoding, watch access and read adapters. No deployment occurs. Starting the real service requires private configuration.

### Set up your own server and watch

1. Follow [Self-hosting from a fresh checkout](docs/SETUP.md). Configure your own origin, private server state and owner identity. Keep all write paths off during initial checks.
2. Connect your existing or new private MCP client to **your** HTTPS `/mcp`. Start with read access. Verify `get_status` and a small authorized read.
3. Enable private plans and approve the additional scope. Ask for the list of private plans. An empty list is normal on a new installation.
4. Ask for a preview in an unused slot, confirm it and read the saved version. Use the [new chat instructions in Croatian](docs/CHATGPT.md).
5. [Build, install and pair Moj trening](docs/CONNECT_IQ.md). Download the synthetic plan and inspect its contents before launching any exercise.

## Using the watch

| Screen or button | Action |
|---|---|
| START → Moj trening → START | Fetch the current plan or request first-time pairing |
| UP on the plan screen | Review individual sets. UP and DOWN change sets. START returns to the plan |
| START preuzmi | Request the displayed workout once |
| Na satu → START otvori | Open the matching local workout. Follow Garmin's prompt when ready to start |
| DOWN on the main screen | Refresh the active version |
| Neprovjereno | Check the native workout list and refresh. Avoid duplicate downloads |

You can also look in the Strength activity's workout list. See [Garmin's fēnix 6 series instructions](https://www8.garmin.com/manuals/webhelp/fenix66s6xpro/HR-HR/GUID-3AA7B50B-EBE5-4A29-A15A-316849BA9BDB.html). Merely viewing the guide or seeing the start prompt does not record an activity.

## Tools and limits in v0.3.0

| Area | Tools |
|---|---|
| Status, summary and isolated legacy test | `get_status`, `get_training_summary`, `get_workout`, `preview_workout_change`, `get_job_status` |
| Daily data and context | `get_daily_summary`, `get_wellness`, `get_daily_coaching_context` |
| Recorded activities | `list_activities`, `get_activity_details`, `get_activity_workout` |
| Strength history and progress | `get_strength_workout`, `get_strength_history`, `get_exercise_progress`, `get_training_statistics` |
| Private plans | `find_strength_exercises`, `get_strength_plan`, `preview_strength_plan`, `save_strength_plan` |

Extended reads provide 15 tools. Plan consent adds four usable tools. Discovery alone may show all 19 before consent. Only `save_strength_plan` changes the active plan. `get_status.write` concerns the separate experimental Garmin Connect workflow and can remain false when private plans work.

- **Plans** support 12 slots, 16 ordered blocks per plan, 10 sets per block and 50 total FIT steps including rests. The last rest must be zero. A preview expires after three minutes.
- **Measurements** depend on the device, account and last sync. Missing values stay unknown. Exercise history uses exact FIT identifiers. Never double a dumbbell load automatically.
- **Coaching context** supports morning, hourly and evening queries. Scheduling is external. A missing measurement cannot establish inactivity.
- **Consent** is separate for ChatGPT and one paired watch. The OAuth refresh family lasts up to seven days. The watch grant lasts 30 days. Renewal needs owner access. Keep the server online.
- **Garmin Connect writes** remain disabled. A separate supervised browser experiment for one synthetic template is outside the normal workflow. Do not start that worker for private plans.

## Privacy and licensing

Keep secrets, personal records, signed builds and the database outside Git and public web roots. Use synthetic examples in issues. Share only the data needed for your question with your chosen AI provider. Check [Garmin's Personal API FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) and your provider's data controls before connecting. For a lost watch, revoke its access separately as described in [Operations](docs/OPERATIONS_RUNBOOK.md).

Project code is available under the [MIT License](LICENSE). Garmin limits the [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) to personal, non-commercial use. Garmin services, trademarks, the Connect IQ SDK and other dependencies retain their own terms. This independent project has no affiliation with Garmin or OpenAI.

## Further reading

[Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Personal API coverage](docs/GARMIN_API_COVERAGE.md) · [Requirements](docs/FUNCTIONAL_REQUIREMENTS.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [Roadmap](docs/ROADMAP.md)
