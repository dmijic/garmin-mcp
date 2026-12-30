# Acceptance criteria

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

A scheduled test may call only get_status. Compare its proof and timestamp against the independent server audit. Do not start recurring reminders.
