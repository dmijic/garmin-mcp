# Acceptance criteria

## Version 0.2.0 reads

Use only the official Personal API. Implement every applicable read in the [coverage matrix](GARMIN_API_COVERAGE.md). Keep sensitive unrelated categories out of summaries. Require accurate record provenance and stable exercise identity, bounded paging and explicit source age. Calculate loads only from recorded values and compare historical targets only with evidence. Continue serving the original tools without a worker. Preserve the existing queue, settings and write gates.

## Separate experimental workflow

One synthetic Strength workout uses a short, collision-checked name, one immutable ID and one verified compatible watch. Never modify real training history, calendars, firmware or existing workouts.

| Version | Exercise | Sets × reps | Load | Rest between sets |
| --- | --- | --- | --- | --- |
| A | Dumbbell Curl | 2 × 10 | 5 kg | 60 s |
| B | Hammer Curl | 3 × 8 | 6 kg | 60 s |

Only B may replace A. Require an authenticated reload of A, a privately stored snapshot, dispatch acceptance, sync and physical confirmation before applying the preview. Require the same checks for B, verify one copy and retain B. Synthetic feedback never counts as recorded activity. A successful response proves neither sync nor receipt.

| Channel | Template operations | Device delivery |
| --- | --- | --- |
| Personal API | Activity reads, including workouts linked to activities. No documented standalone template list, create or update in the reviewed schema | No documented selection, dispatch or receipt |
| [Training API](https://developer.garmin.com/gc-developer-program/enterprise/training-api/) | Business access and calendar publishing are outside this test | Device sync through Connect does not prove library delivery |
| [Connect UI](https://support.garmin.com/en-US/?faq=wZ52AaLbLG2GC1Lxu2l4k7) | Inspect live controls under the owner's session before any UI mutation | Validate device identity, any Express or mobile step, and physical receipt |

A separately authorized one-time Dot test may call get_daily_coaching_context in hourly mode once. Only report status, timestamp, freshness and reason codes. Match the timestamp, client, mode and tool against the private audit. Never infer a scheduled call from an interactive probe. Do not modify recurring reminders.

## Version 0.3.0 private plans

Preserve the read consent boundary. A separately authorized owner may preview and save a versioned private strength plan with per-set loads and rests. Support a paired Connect IQ guide and an explicit, guarded FIT download. Keep Garmin Connect writes disabled. Verify each of server save, guide display, native import and physical device contents independently.

A native import check includes the expected local name, set details and presence in the Strength workout list. Verify the launch prompt separately from recording a session. An owner may stop at the prompt without creating an activity.
