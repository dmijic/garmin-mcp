# Reading the results

## Time, provenance and quality

Garmin calendar dates are inclusive. Calendar arithmetic avoids 24-hour assumptions at DST boundaries. Display dates of timestamped activities use Europe/Zagreb. Search filters follow the original activity's local date, which can differ while travelling. Sleep belongs to the provider's wake date. Start and end are independent UTC timestamps. Sleep time is taken from Garmin, including nights that cross midnight.

measured_at is a known measurement or end time, source_updated_at is a provider update such as last sync, fetched_at is a server fetch, cache_age_s is time since that fetch. Missing times stay null. An update timestamp does not date each underlying measurement. The last activity time is the recorded end or start plus elapsed seconds. HRV creation timestamps without a timezone are omitted. Source ages are in seconds. Freshness for last sleep and nightly HRV uses a 36-hour horizon. A stale historical observation is still useful for history.

Heart values are bpm, HRV is ms, oxygen is percent and respiration is breaths per minute. Means of supplied samples are simple arithmetic means, not time-weighted Garmin estimates. Battery samples may be extrema of intervals. Daily calories are kcal. Distances are m, speed m/s, pace s/km, durations s unless the field names say minutes or milliseconds. Nutrition uses kcal and g, sodium mg. Daily goals and logged quantities remain distinct. Profile output is restricted to unit and format preferences.

Weight DTOs may carry a gram-scale number despite the documented kg unit. Values at least 10000 are divided by 1000 and tagged inferred_grams. Values above 1000 and below 10000 are ambiguous and withheld. A display preference of pounds never changes a kg value. Muscle and bone mass retain source units when undocumented.

## Recorded training

Sets come from FIT set messages in file order. Rest remains available on request. The row index includes rests. Adjacent rest duration is also surfaced on an active row. A zero-repetition set counts as a recorded active set. Missing reps or kg do not contribute to recorded volume. Report volume coverage with any partial total. Sum reps × kg exactly once. No multipliers for dumbbells, sides, supersets or body weight. Search summary volume and max weight are in grams before normalization. FIT SDK and workout step weights are already kg after decoding. A later Connect edit may differ from the original recording. Expose both and their comparable deltas. There is no separate per-set correction feed.

Use distinct category/subtype pairs. Repeated copies of one pair are one candidate. OFFICIAL_ENUM_MAPPING uses the installed Garmin FIT profile. EXPLICIT uses a unique matching exercise title. CATEGORY_ONLY and UNKNOWN lack sufficient identity. AMBIGUOUS means conflicting candidates. No fuzzy grouping, weight-based classification or substitution from a template. Only official category and subtype IDs contribute to cross-session grouping. A title alone does not establish a stable ID.

LINKED_WORKOUT_STEP describes a planned target linked by recorded step index. The plan comparison requires one embedded workout with expandable repetition targets. Unresolved repeats and unsupported plans return planned_data_available false. Nested finite repeats are limited to 100 iterations and 500 expanded steps. Added or non-rep steps, missing links and candidate skips are separate. A missing link prevents a firm skip conclusion. Volume deltas require known loads and reps. Compare previous observed sessions only within the returned page. Page records are not lifetime records. The API cannot prove what a person physically performed.

## Coaching

Hourly reads a daily summary and up to twelve activity summaries since yesterday. Morning adds prior day, sleep, HRV and latest strength. Evening includes recovery and asks for feedback only with a recorded activity. No current template is assumed to be today's plan. Wear, location and ongoing exercise remain unknown.

The service observes successive cumulative daily step totals in process memory for at most three hours of usable history, bounded to 180 observations. A new day, credential change or counter correction resets history. A repeated sync does not create an observation. Windows of 30, 60 and 120 minutes end at the last sync and include both actual sync boundaries. They tolerate an overshoot up to stale_minutes. Deltas are derived and can include delayed uploads. Without sufficient evidence return insufficient_data. A recent workout or observed increase suppresses a break. A fresh unchanged counter across break_minutes and complete recent activity search can suggest movement_break. This is possible inactivity only. No automated medical inference or scheduling.

## Private plans

SQLite strength_plan stores owner, slot, revision, UTC milliseconds, validated blocks and a replay digest until the owner retires the installation. strength_preview stores a temporary preview ID, bound digest and expiry. watch_pair stores the owner, pairing reference, credential digest, expiry and activation state. Expired previews and pending pairings are pruned on new requests. The authenticated watch guide encodes each block as a FIT catalogue label and rows of repetitions, tenths of a kilogram or null, and rest seconds. FIT files are encoded on demand. No watch identity or Personal API key is embedded.
