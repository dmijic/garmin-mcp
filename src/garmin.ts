import { active, compact, latestStrength, search } from "./activities.js";
import { Reads } from "./api.js";
import { day, Issue, pos, rows, shift, zone } from "./common.js";
import { decode, type Fit } from "./fit.js";

export { Issue as GarminError };

function pairs(f: Fit) {
  return active(f)
    .slice(0, 100)
    .map(({ kg, reps }) => ({ kg, reps }));
}
export function actualFit(bytes: Uint8Array) {
  return pairs(decode(Buffer.from(bytes)));
}
export async function summary(abort: AbortSignal) {
  const api = new Reads(AbortSignal.any([abort, AbortSignal.timeout(18000)]));
  const today = day();
  const daily = (await search(api, { offset: 0, limit: 50 }, { start: shift(today, -1), end: today })).values;
  const current = daily.filter((x) => compact(x, 0).date === today);
  const latest = (await latestStrength(api)).values[0];
  let sets: ReturnType<typeof pairs> = [];
  if (latest) {
    const f = await api.optional("fit", { id: Number(latest.activityId) });
    if (f.data) sets = pairs(f.data as Fit);
  }
  return {
    zone,
    today,
    checked_at: new Date().toISOString(),
    today_count: current.length,
    today_seconds: current.every((x) => pos(x.duration) !== null)
      ? Math.round(current.reduce((n, x) => n + Number(x.duration), 0))
      : null,
    possibly_truncated: daily.length === 50 || sets.length === 100,
    latest_strength: latest
      ? {
          date: compact(latest, 0).date,
          active_sets: pos(latest.activeSets),
          actual_sets: sets,
          aggregates: rows(latest.summarizedExerciseSets)
            .slice(0, 30)
            .map((s) => ({
              sets: pos(s.sets),
              reps: pos(s.reps),
              max_kg: pos(s.maxWeight) === null ? null : Number(s.maxWeight) / 1000,
            })),
        }
      : null,
    missing: !latest
      ? ["strength_activity"]
      : !sets.length
        ? ["per_set_values"]
        : sets.some((s) => s.kg === null || s.reps === null)
          ? ["some_set_values"]
          : [],
  };
}
