import { z } from "zod";
import type { Reads } from "./api.js";
import {
  activityId,
  code,
  day,
  days,
  delta,
  fresh,
  Issue,
  iso,
  label,
  num,
  type Obj,
  obj,
  page,
  pageArgs,
  pos,
  type Range,
  range,
  rangeArgs,
  round,
  rows,
  shift,
  sum,
} from "./common.js";
import { compare, type Fit, metrics, normalizeStep, type SetRow } from "./fit.js";

const key = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);
const filters = { type: key.optional(), subtype: key.optional() };
export const listSchema = z.strictObject({
  ...rangeArgs,
  ...pageArgs,
  ...filters,
  order: z.enum(["asc", "desc"]).default("desc"),
  details: z.boolean().default(false),
  sort: z.enum(["date", "distance", "duration", "name"]).default("date"),
});
export const idSchema = z.strictObject({ activity_id: activityId });
export const planSchema = idSchema.extend(pageArgs);
export const strengthSchema = z.strictObject({
  activity_id: activityId.optional(),
  ...pageArgs,
  limit: pageArgs.limit.default(25),
  include_rest: z.boolean().default(false),
});
export const historySchema = z.strictObject({
  ...rangeArgs,
  offset: pageArgs.offset,
  limit: z.number().int().min(1).max(8).default(5),
});
export const progressSchema = historySchema.extend({
  exercise_id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,55}:\d{1,5}$/),
});
export const statsSchema = z.strictObject({
  ...rangeArgs,
  ...filters,
  compare_previous: z.boolean().default(false),
  offset: pageArgs.offset,
});

export function compact(x: Obj, at: number, details = false) {
  const v = x.summaryDTO ? obj(x.summaryDTO) : x;
  const start = iso(v.startTimeGMT),
    elapsed = pos(v.elapsedDuration);
  const end =
    iso(v.endTimeGMT) ?? (start && elapsed !== null ? iso(Date.parse(start) + elapsed * 1000) : null);
  const speed = pos(v.averageSpeed);
  const aggregated = rows(x.summarizedExerciseSets);
  const volume = aggregated.every((s) => pos(s.volume) !== null)
    ? sum(aggregated.map((s) => Number(s.volume) / 1000))
    : null;
  return {
    activity_id: activityId.parse(x.activityId),
    type: code(obj(x.activityType ?? x.activityTypeDTO).typeKey),
    start,
    end,
    date: start ? day(new Date(start)) : null,
    duration_s: pos(v.duration),
    moving_s: pos(v.movingDuration),
    distance_m: pos(v.distance),
    kcal: pos(v.calories),
    average_bpm: pos(v.averageHR),
    max_bpm: pos(v.maxHR),
    active_sets: pos(v.activeSets),
    reps: pos(v.totalReps ?? v.totalExerciseReps),
    reported_volume_kg: volume,
    ...(details
      ? {
          name: label(x.activityName),
          elapsed_s: elapsed,
          elevation_gain_m: num(v.elevationGain),
          speed_m_s: speed,
          pace_s_km: speed ? round(1000 / speed) : null,
          hr_zones_s: [1, 2, 3, 4, 5].map((i) => pos(v[`hrTimeInZone_${i}`])),
          aerobic_effect: num(v.aerobicTrainingEffect ?? v.trainingEffect),
          anaerobic_effect: num(v.anaerobicTrainingEffect),
          load: num(v.activityTrainingLoad),
          training_effect: code(v.trainingEffectLabel),
          freshness: fresh(end, obj(x.metadataDTO).lastUpdateDate ?? x.lastUpdated, at),
        }
      : {}),
  };
}
type Activity = ReturnType<typeof compact>;
export async function search(
  api: Reads,
  q: { offset: number; limit: number; order?: string; sort?: string; type?: string; subtype?: string },
  r?: Range,
) {
  const query: Record<string, string | number> = {
    start: q.offset,
    limit: q.limit,
    sortOrder: q.order ?? "desc",
  };
  if (q.sort && q.sort !== "date") query.sortBy = q.sort;
  if (q.type === "strength_training") query.activitySubType = q.type;
  else if (q.type) query.activityType = q.type;
  if (q.subtype) query.activitySubType = q.subtype;
  if (r) {
    query.startDate = r.start;
    query.endDate = r.end;
  }
  const { data, at } = await api.get("search", { query });
  if (data !== null && !Array.isArray(data)) throw new Issue("invalid_search");
  if (Array.isArray(data) && data.length > q.limit) throw new Issue("oversized_page");
  const list = rows(data);
  const distinct = new Map<number, Obj>();
  for (const x of list) {
    if (query.activitySubType === "strength_training" && obj(x.activityType).typeKey !== "strength_training")
      throw new Issue("strength_filter_unsupported");
    distinct.set(activityId.parse(x.activityId), x);
  }
  const next = q.offset + list.length;
  return {
    values: [...distinct.values()],
    at,
    next_offset: list.length >= q.limit && next <= 10000 ? next : null,
    truncated: next > 10000,
    duplicates: list.length - distinct.size,
  };
}
export const latestStrength = (api: Reads) => search(api, { offset: 0, limit: 1, type: "strength_training" });
export async function activities(api: Reads, q: z.infer<typeof listSchema>) {
  const r = q.start || q.period || q.end ? range(q) : undefined;
  const { values, at, ...pagination } = await search(
    api,
    { ...q, limit: q.details ? Math.min(25, q.limit) : q.limit },
    r,
  );
  return { range: r ?? null, ...pagination, items: values.map((v) => compact(v, at, q.details)) };
}
export async function details(api: Reads, q: z.infer<typeof idSchema>) {
  const { data, at } = await api.get("detail", { id: q.activity_id });
  if (obj(data).activityId !== q.activity_id) throw new Issue("activity_unavailable");
  return compact(obj(data), at, true);
}
export async function workout(api: Reads, q: z.infer<typeof planSchema>) {
  const { data } = await api.get("workout", { id: q.activity_id });
  const blocks = rows(data);
  const steps = blocks.flatMap((b) =>
    rows(b.steps).map((s) => ({ workout_index: pos(b.index), ...normalizeStep(s) })),
  );
  return {
    activity_id: q.activity_id,
    recorded_workouts: blocks.length,
    steps: steps.length,
    ...page(steps, q.offset, q.limit),
  };
}
export const active = (f: Fit) => f.timeline.filter((x) => x.set_type === "active");
export async function strength(api: Reads, q: z.infer<typeof strengthSchema>) {
  const latest = q.activity_id ? null : await latestStrength(api);
  const activity = latest
    ? latest.values[0]
      ? compact(latest.values[0], latest.at, true)
      : null
    : await details(api, { activity_id: activityId.parse(q.activity_id) });
  if (!activity) return { activity: null, reason: "no_strength_activities" };
  if (activity.type !== "strength_training") throw new Issue("not_strength");
  const file = await api.optional("fit", { id: activity.activity_id });
  if (!file.data)
    return { activity, planned_data_available: false, reason: api.sources.at(-1)?.status, items: [] };
  const f = file.data as Fit;
  const { differences, skipped_candidates, ...comparison } = compare(f);
  const sets = active(f);
  const diffs = new Map(differences?.map((d) => [d.index, d]));
  const result = page(q.include_rest ? f.timeline : sets, q.offset, Math.min(q.limit, 25));
  return {
    activity,
    ...comparison,
    skipped_candidate_count: skipped_candidates?.length ?? null,
    skipped_step_indices: skipped_candidates?.slice(0, 100) ?? null,
    connect_minus_fit: {
      sets: delta(activity.active_sets, sets.length),
      reps: delta(activity.reps, comparison.actual.reps),
      volume_kg: delta(activity.reported_volume_kg, comparison.actual.volume_kg),
    },
    source: "Original FIT. Connect totals may reflect later edits.",
    title_count: f.title_count,
    step_count: f.steps.length,
    ...result,
    items: result.items.map((s) => ({ ...s, comparison: diffs.get(s.index) })),
  };
}
export function perExercise(sets: SetRow[]) {
  const grouped = new Map<string, SetRow[]>();
  for (const s of sets)
    if (s.exercise_id) {
      const a = grouped.get(s.exercise_id) ?? [];
      a.push(s);
      grouped.set(s.exercise_id, a);
    }
  return [...grouped].map(([exercise_id, group]) => ({
    exercise_id,
    name: group[0].exercise_name,
    ...metrics(group),
  }));
}
export function progress(series: { activity: Activity; sets: SetRow[] }[], id: string) {
  const best = new Map<number, number>();
  const sessions = series
    .flatMap(({ activity: a, sets }) => {
      const group = sets.filter((s) => s.exercise_id === id);
      if (!group.length) return [];
      for (const s of group)
        if (s.kg !== null && s.reps !== null) best.set(s.kg, Math.max(s.reps, best.get(s.kg) ?? 0));
      return [
        {
          activity_id: a.activity_id,
          start: a.start,
          date: a.date,
          name: group[0].exercise_name,
          ...metrics(group),
        },
      ];
    })
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const volumes = sessions.flatMap((x) =>
    x.volume_coverage === x.sets && x.volume_kg !== null ? [x.volume_kg] : [],
  );
  const date = sessions[0]?.date;
  return {
    exercise_id: id,
    frequency: sessions.length,
    days_since: date ? days(date, day()) - 1 : null,
    best_session_volume_kg: volumes.length ? Math.max(...volumes) : null,
    max_kg: best.size ? Math.max(...best.keys()) : null,
    best_reps_by_kg: Object.fromEntries([...best].slice(0, 100)),
    loads_truncated: best.size > 100,
    sessions: sessions.map((s, i) => {
      const prev = sessions[i + 1];
      return {
        ...s,
        previous_volume_delta_kg:
          s.volume_coverage === s.sets && prev?.volume_coverage === prev?.sets
            ? delta(s.volume_kg, prev?.volume_kg)
            : null,
        previous_max_kg_delta: delta(s.max_kg, prev?.max_kg),
      };
    }),
  };
}
export async function history(api: Reads, q: z.infer<typeof historySchema> & { exercise_id?: string }) {
  const r = range(q, "30d");
  const { values, at, ...pagination } = await search(api, { ...q, type: "strength_training" }, r);
  const series: { activity: Activity; sets: SetRow[] }[] = [];
  const missing: number[] = [];
  for (const x of values) {
    const activity = compact(x, at);
    const file = await api.optional("fit", { id: activity.activity_id });
    if (file.data) series.push({ activity, sets: active(file.data as Fit) });
    else missing.push(activity.activity_id);
  }
  const all = series.flatMap((s) => s.sets),
    exercise = perExercise(all);
  return {
    range: r,
    ...pagination,
    scope: "Retrieved strength page only. Records and comparisons exclude missing files and other pages.",
    examined: values.length,
    missing,
    coverage: metrics(all),
    ...(q.exercise_id
      ? progress(series, q.exercise_id)
      : {
          by_exercise: exercise.slice(0, 60),
          exercise_count: exercise.length,
          sessions: series.map(({ activity, sets }) => ({
            activity,
            ...metrics(sets),
            exercise_ids: [...new Set(sets.map((s) => s.exercise_id).filter(Boolean))].slice(0, 50),
          })),
        }),
  };
}
export function totals(a: Activity[]) {
  const strengths = a.filter((v) => v.type === "strength_training");
  return {
    activities: a.length,
    active_days: new Set(a.map((v) => v.date).filter(Boolean)).size,
    duration_s: sum(a.map((v) => v.duration_s)),
    duration_count: a.filter((v) => v.duration_s !== null).length,
    strength_sessions: strengths.length,
    sets: sum(strengths.map((v) => v.active_sets)),
    reps: sum(strengths.map((v) => v.reps)),
    reported_volume_kg: sum(strengths.map((v) => v.reported_volume_kg)),
    volume_sessions: strengths.filter((v) => v.reported_volume_kg !== null).length,
  };
}
export async function statistics(api: Reads, q: z.infer<typeof statsSchema>) {
  const r = range(q, "30d");
  async function collect(period: Range) {
    const a = new Map<number, Activity>();
    let offset: number | null = q.offset;
    for (let i = 0; i < 3 && offset !== null; i++) {
      const result = await search(api, { ...q, offset, limit: 90 }, period);
      for (const x of result.values) {
        const item = compact(x, result.at);
        a.set(item.activity_id, item);
      }
      offset = result.next_offset;
    }
    return { range: period, ...totals([...a.values()]), next_offset: offset };
  }
  const current = await collect(r);
  const previous = q.compare_previous
    ? await collect({ start: shift(r.start, -days(r.start, r.end)), end: shift(r.start, -1) })
    : null;
  return {
    current,
    previous,
    difference:
      previous && !q.offset && current.next_offset === null && previous.next_offset === null
        ? {
            sessions: current.activities - previous.activities,
            duration_s: delta(current.duration_s, previous.duration_s),
            reported_volume_kg: delta(current.reported_volume_kg, previous.reported_volume_kg),
          }
        : null,
  };
}
