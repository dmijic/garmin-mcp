import { z } from "zod";
import { compact, latestStrength, search } from "./activities.js";
import { type Reads, settings } from "./api.js";
import { day, fresh, iso, obj, pos, rows, shift } from "./common.js";
import { daily, hrv, sleep, todayRange } from "./wellness.js";
export const modeSchema = z.strictObject({ mode: z.enum(["morning", "hourly", "evening"]) });
type Sample = { at: number; count: number };
let samples: Sample[] = [];
let owner = "";
export function observe(previous: Sample[], at: number, count: number, now: number) {
  const valid = previous.filter(
    (s) => now - s.at <= 3 * 3600000 && day(new Date(at)) === day(new Date(s.at)),
  );
  const last = valid.at(-1);
  if (at > now || !Number.isFinite(at) || day(new Date(at)) !== day(new Date(now))) return [];
  if (last && last.at === at && last.count === count) return valid;
  if (last && (last.at >= at || last.count > count)) return [{ at, count }];
  return [...valid.slice(-179), { at, count }];
}
export function reminder(points: Sample[], ended: number[], now: number, complete = true, config = settings) {
  const last = points.at(-1);
  const age = last ? (now - last.at) / 60000 : null;
  const stale = age === null ? null : age > config.stale_minutes;
  function interval(minutes: number) {
    const p = last && points.findLast((p) => last.at - p.at >= minutes * 60000);
    if (!last || !p || last.at - p.at > (minutes + config.stale_minutes) * 60000) return null;
    return { from_sync: iso(p.at), to_sync: iso(last.at), steps: last.count - p.count };
  }
  const change = interval(config.break_minutes);
  const workout = ended.some((t) => t <= now && now - t <= config.recent_minutes * 60000);
  const positive =
    !!last && points.some((p) => now - p.at <= config.recent_minutes * 60000 && last.count > p.count);
  const sufficient = !!change && stale === false && complete;
  const idle = sufficient && change.steps === 0 && !workout && !positive;
  const reason = workout
    ? "recent_workout"
    : positive
      ? "counter_increased"
      : stale
        ? "stale_sync"
        : !complete
          ? "incomplete_activity_search"
          : !change
            ? "insufficient_counter_history"
            : idle
              ? "unchanged_counter"
              : "counter_increased";
  return {
    movement: {
      status: stale ? "stale" : change ? "derived" : last ? "unknown" : "unavailable",
      windows_minutes: { 30: interval(30), 60: interval(60), 120: interval(120) },
      evaluated: change,
    },
    reminder_context: {
      recent_activity_detected: positive || workout ? true : sufficient && idle ? false : null,
      recent_workout_detected: workout ? true : complete ? false : null,
      movement_data_sufficient: sufficient,
      possible_inactivity: sufficient ? idle : null,
      data_stale: stale,
      suggested_action:
        workout || positive ? "skip" : !sufficient ? "insufficient_data" : idle ? "movement_break" : "skip",
      reason_codes: [reason],
    },
  };
}
export async function coaching(api: Reads, q: z.infer<typeof modeSchema>) {
  const r = todayRange(),
    y = shift(r.start, -1);
  const [summary, log] = await Promise.all([
    api.optional("daily", r),
    search(api, { offset: 0, limit: 12 }, { start: y, end: r.end }).catch(() => null),
  ]);
  const d = daily(obj(summary.data), summary.at);
  const list = log?.values.map((x) => compact(x, log.at)) ?? [];
  const current = list.filter((x) => x.date === r.start);
  const latest = list
    .map((x) => x.end)
    .filter((t) => t !== null)
    .sort()
    .at(-1);
  const now = Date.now();
  const { stale_minutes, recent_minutes, break_minutes } = settings;
  if (api.identity !== owner) {
    samples = [];
    owner = api.identity;
  }
  const sync = Date.parse(d.freshness.source_updated_at ?? "");
  const steps = pos(obj(summary.data).totalSteps);
  if (steps !== null && d.date === r.start) samples = observe(samples, sync, steps, now);
  const result = reminder(
    steps !== null && d.date === r.start ? samples : [],
    list.flatMap((x) => (x.end ? [Date.parse(x.end)] : [])),
    now,
    !!log && log.next_offset === null && list.every((v) => v.end),
  );
  const base = {
    mode: q.mode,
    data_quality: {
      daily: d.freshness,
      last_activity: fresh(latest, null, log?.at ?? 0),
      search_complete: !!log && log.next_offset === null,
    },
    activity: {
      steps,
      goal: obj(d).dailyStepGoal,
      goal_percent: d.goal_percent,
      active_minutes: d.active_minutes,
    },
    thresholds: { stale_minutes, recent_minutes, break_minutes },
    limitations: ["Sync deltas only. No direct observations of inactivity, wear or current exercise."],
  };
  if (q.mode === "hourly") return { ...base, ...result };
  const [night, latestLift] = await Promise.all([
    api.optional("hrv", r),
    latestStrength(api).catch(() => null),
  ]);
  const last = latestLift?.values[0] ? compact(latestLift.values[0], latestLift.at) : null;
  const lastHrv = rows(obj(night.data).hrvReadings)
    .map((x) => iso(x.readingTimeGMT))
    .filter((x) => x !== null)
    .sort()
    .at(-1);
  const recovery = {
    resting_bpm: obj(d).restingHeartRate,
    battery: obj(d).bodyBatteryMostRecentValue,
    at_wake: obj(d).bodyBatteryAtWakeTime,
    stress_avg: obj(d).averageStressLevel,
    hrv: night.data ? hrv(obj(obj(night.data).hrvSummary), night.at, lastHrv) : null,
  };
  const training = {
    latest_strength_end: last?.end ?? null,
    latest_strength_freshness: fresh(last?.end, null, latestLift?.at ?? 0),
    today: current.map((a) => ({ type: a.type, end: a.end, duration_s: a.duration_s })),
    planned_today: "not_supported",
  };
  if (q.mode === "evening")
    return {
      ...base,
      recovery,
      training,
      reminder_context: {
        suggested_action: current.length ? "ask_for_feedback" : log ? "skip" : "insufficient_data",
        reason_codes: [
          current.length ? "recorded_activity" : log ? "no_activity_record" : "activity_unavailable",
        ],
      },
    };
  const [rest, prev] = await Promise.all([
    api.optional("sleep", r),
    api.optional("daily", { start: y, end: y }),
  ]);
  const yesterday = daily(obj(prev.data), prev.at);
  return {
    ...base,
    recovery,
    training,
    sleep: rest.data ? sleep(obj(rest.data), rest.at) : null,
    yesterday: {
      steps: obj(yesterday).totalSteps,
      active_minutes: yesterday.active_minutes,
      freshness: yesterday.freshness,
    },
    reminder_context: { suggested_action: "skip", reason_codes: ["morning_summary"] },
  };
}
