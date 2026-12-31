# Private strength plans and Connect IQ

## Scope

The [Personal API](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/) has no documented template editor. The [Training API](https://developer.garmin.com/gc-developer-program/enterprise/training-api/) describes publishing workouts to a calendar. Check business eligibility using the [Starter form](https://www.garmin.com/en-US/forms/StarterGarminConnectDeveloperAccess/). Do not assume a private account can edit existing library items through that API.

The [four plan tools](MCP_TOOLS.md#optional-private-plans) store private versions on the owner's existing server. A slot persists across versions. The most recently saved version becomes active. A new revision has a distinct display name such as GM1 v2. Earlier native copies may remain. No calendar, Garmin Connect library, recorded data or firmware changes are performed by the server.

## Operator setup

1. Back up the private directory, use SQLite online backup and check integrity. Preserve the previous deployment ZIP and private control scripts. Upgrade the server. Copy scripts/authorize.mjs and scripts/watch.mjs into the existing private home with owner-only permissions. Leave enable-write off.
2. With explicit permission, set the private enable-plans file to yes. On the existing ChatGPT connector request training.read and training.plans. Verify the callback and owner form. Run `scripts/control.sh pair-plans` and enter only the reference from that form, then approve in the browser within 90 seconds. Refresh the tools. Expect 19 with the plan grant, 15 with the prior extended read grant. Never substitute a generic owner grant or expand an old refresh token.
3. Install the [official SDK](https://developer.garmin.com/connect-iq/sdk/) and the fenix6xpro profile. Set CIQ_SDK to the SDK root if needed. Run `scripts/build-watch.sh` after configuring the private HTTPS origin. Retain the signing key in the private macOS Application Support directory. Keep it out of the webroot, watch and Git. Only the origin is compiled into the app.
4. For a compatible device use [Garmin's sideload instructions](https://developer.garmin.com/connect-iq/connect-iq-basics/your-first-app/). Copy only .private/ciq/build/Plan.prg to GARMIN/APPS over USB. Check the model and avoid overwriting unrelated files. Eject safely. Connect the phone with Garmin Connect and internet access.
5. For pairing set enable-watch to yes in the server's private home. Launch Moj trening and press START. Within five minutes run `scripts/control.sh watch-pair` on a trusted SSH client and enter the 12-character reference shown on that watch. Press START again. Only one active device is allowed for 30 days. Pairing and renewal require owner SSH access. The Mac worker is unnecessary for daily use.
6. UP opens the guide. Use DOWN and UP to change sets, START to return. DOWN on the main screen refreshes. START on the download prompt requests the active version once. Check the name under strength workouts and verify the actual sets. START on a confirmed local entry requests opening it. The guide alone does not run or record a workout.

## Recovery

Recheck with DOWN after a delayed import. A failed or uncertain download blocks repeated attempts for that slot until the application finds the previously requested workout. Inspect the watch manually. Do not clear storage or reissue the request to bypass this check. HTTP success and a [FIT response iterator](https://developer.garmin.com/connect-iq/api-docs/Toybox/Communications.html) cannot establish that [app-owned workouts](https://developer.garmin.com/connect-iq/api-docs/Toybox/PersistedContent.html) contain the requested name. The simulator may return an empty iterator. Check physical receipt separately.

Use `scripts/control.sh watch-revoke` to revoke the paired watch and pending requests before replacing a device. Set enable-watch to no to shut down pairing and downloads. To roll back, also set enable-plans to no, preserve current private state, restore the reviewed previous release and matching admin scripts and check health, discovery, authenticated read and write gates. Keep the extra tables. Restoring an old database could revive expired or revoked authorizations or lose jobs. To restore an older plan, preview its exact blocks against the current revision and confirm a new revision.
