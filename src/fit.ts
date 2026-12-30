import { crc32, inflateRawSync } from "node:zlib";
import { Decoder, Profile, Stream } from "@garmin/fitsdk";
import { code, delta, Issue, iso, label, num, type Obj, obj, pos, rows, sum } from "./common.js";

const max = 8388608;
// Accept one ordinary ZIP member. No extraction to disk, ZIP64 or nested archives.
export function unbox(b: Buffer) {
  if (!b.length || b.length > max) throw new Issue("fit_size");
  if (b[0] !== 80 || b[1] !== 75) return b;
  const end = b.length - 22;
  if (end < 46 || b.readUInt32LE(end) !== 0x06054b50 || b.readUInt16LE(end + 10) !== 1)
    throw new Issue("bad_zip");
  const c = b.readUInt32LE(end + 16);
  if (
    c + 46 > end ||
    b.readUInt32LE(c) !== 0x02014b50 ||
    b.readUInt32LE(0) !== 0x04034b50 ||
    b.readUInt32LE(c + 42) !== 0 ||
    b.readUInt16LE(c + 8) & 1
  )
    throw new Issue("bad_zip");
  const name = b.toString("utf8", c + 46, c + 46 + b.readUInt16LE(c + 28));
  const size = b.readUInt32LE(c + 24),
    compressed = b.readUInt32LE(c + 20),
    method = b.readUInt16LE(c + 10);
  const start = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
  if (
    !/^[^/\\]+\.fit$/i.test(name) ||
    size < 14 ||
    size > max ||
    start + compressed > c ||
    ![0, 8].includes(method) ||
    method !== b.readUInt16LE(8)
  )
    throw new Issue("bad_zip");
  const bytes = b.subarray(start, start + compressed);
  const out = method === 0 ? bytes : inflateRawSync(bytes, { maxOutputLength: size });
  if (out.length !== size || crc32(out) !== b.readUInt32LE(c + 16)) throw new Issue("bad_crc");
  return out;
}
const enums = Profile.types as unknown as Record<string, Record<string, string>>;
const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const display = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
export function identify(set: Obj, titles: Obj[] = []) {
  const categories = list(set.category),
    subs = list(set.categorySubtype);
  const pairs = new Map<string, { category: string | null; subtype: number | null }>();
  for (let i = 0; i < Math.max(categories.length, subs.length); i++) {
    const v = categories[i];
    const category = typeof v === "number" ? (enums.exerciseCategory[v] ?? null) : code(v);
    const subtype = pos(subs[i]);
    if (category || subtype !== null) pairs.set(JSON.stringify([category, subtype]), { category, subtype });
  }
  const ambiguous = pairs.size > 1;
  const { category, subtype } = pairs.size === 1 ? [...pairs.values()][0] : { category: null, subtype: null };
  const known =
    category &&
    category !== "unknown" &&
    category !== "custom" &&
    Object.values(enums.exerciseCategory).includes(category);
  const official = known && subtype !== null ? (enums[`${category}ExerciseName`]?.[subtype] ?? null) : null;
  const names = new Set(
    titles
      .filter(
        (t) => category && subtype !== null && t.exerciseCategory === category && t.exerciseName === subtype,
      )
      .map((t) => label(t.wktStepName))
      .filter((v) => v !== null),
  );
  const title = names.size === 1 ? [...names][0] : null;
  const status = ambiguous
    ? "AMBIGUOUS"
    : official
      ? "OFFICIAL_ENUM_MAPPING"
      : title && known
        ? "EXPLICIT"
        : known
          ? "CATEGORY_ONLY"
          : "UNKNOWN";
  const name = official ? display(official) : status === "EXPLICIT" ? title : null;
  return {
    exercise_id: name && official ? `${category}:${subtype}` : null,
    exercise_name: name,
    official_name: official,
    recorded_title: title,
    category,
    subtype,
    identification: status,
    confidence: official ? "high" : name ? "medium" : "unknown",
    source: official ? "FIT set + SDK profile" : name ? "FIT exercise title" : "FIT set",
    reason: name ? null : ambiguous ? "multiple_candidates" : "no_unique_subtype",
  };
}
export function normalizeStep(s: Obj) {
  const intensity = code(s.intensity)?.toLowerCase() ?? null,
    type = code(s.durationType)?.replaceAll("_", "").toLowerCase() ?? null;
  const id = identify({ category: s.exerciseCategory, categorySubtype: s.exerciseName });
  return {
    index: pos(s.messageIndex ?? s.stepIndex),
    intensity,
    type,
    exercise_id: id.exercise_id,
    exercise_name: id.exercise_name ?? code(s.exerciseName),
    category: id.category ?? code(s.exerciseCategory),
    reps: type === "reps" ? pos(s.durationReps ?? s.durationValue) : null,
    kg: pos(s.exerciseWeight ?? s.exerciseWeightValue),
    display_unit: code(s.weightDisplayUnit),
    duration_value: pos(s.durationTime ?? s.durationDistance ?? s.durationStep ?? s.durationValue),
    target_type: code(s.targetType),
    target_value: num(s.repeatSteps ?? s.targetValue),
    low: num(s.targetValueLow),
    high: num(s.targetValueHigh),
  };
}
type Step = ReturnType<typeof normalizeStep>;
export function expandPlan(steps: Step[]) {
  const result: Step[] = [];
  const positions = new Map<number, number>();
  for (const s of steps) {
    if (s.index === null || positions.has(s.index)) return null;
    positions.set(s.index, result.length);
    if (s.type?.startsWith("repeat")) {
      const start = positions.get(s.duration_value ?? -1),
        count = s.target_value;
      if (
        s.type !== "repeatuntilstepscmplt" ||
        start === undefined ||
        start >= result.length ||
        !count ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 100
      )
        return null;
      const nested = result.slice(start);
      if (result.length + nested.length * (count - 1) > 500) return null;
      for (let i = 1; i < count; i++) result.push(...nested);
    } else result.push(s);
    if (result.length > 500) return null;
  }
  return result;
}
export function normalizeFit(messages: Obj) {
  const titles = rows(messages.exerciseTitleMesgs),
    raw = rows(messages.setMesgs);
  if (raw.length > 1000 || titles.length > 500 || rows(messages.workoutStepMesgs).length > 500)
    throw new Issue("fit_size");
  const steps = rows(messages.workoutStepMesgs).map(normalizeStep);
  const timeline = raw.map((s, i) => {
    const start = iso(s.startTime),
      duration = pos(s.duration);
    const type = code(s.setType) ?? "unknown";
    const linked = s.wktStepIndex == null ? undefined : steps.find((t) => t.index === s.wktStepIndex);
    const id = identify(s, titles);
    const reps = pos(s.repetitions),
      kg = pos(s.weight);
    return {
      index: i + 1,
      set_type: type,
      ...id,
      reps,
      kg,
      unit: "kg",
      display_unit: code(s.weightDisplayUnit),
      start,
      end: iso(s.timestamp) ?? (start && duration !== null ? iso(Date.parse(start) + duration * 1000) : null),
      duration_s: duration,
      rest_after_s: type === "active" && raw[i + 1]?.setType === "rest" ? pos(raw[i + 1].duration) : null,
      step_index: pos(s.wktStepIndex),
      planned: linked
        ? {
            identification: "LINKED_WORKOUT_STEP",
            exercise_id: linked.exercise_id,
            exercise_name: linked.exercise_name,
            reps: linked.reps,
            kg: linked.kg,
            intensity: linked.intensity,
          }
        : null,
      quality:
        type !== "active"
          ? type
          : reps === null
            ? "missing_reps"
            : reps === 0
              ? "zero_reps"
              : kg === null
                ? "load_unknown"
                : "recorded",
    };
  });
  return { timeline, steps, title_count: titles.length, workout_count: rows(messages.workoutMesgs).length };
}
export type Fit = ReturnType<typeof normalizeFit>;
export type SetRow = Fit["timeline"][number];
export function decode(buf: Buffer): Fit {
  try {
    const stream = Stream.fromByteArray(unbox(buf));
    const decoder = new Decoder(stream);
    if (!decoder.isFIT() || !decoder.checkIntegrity()) throw new Issue("invalid_fit");
    let count = 0;
    const { messages, errors } = decoder.read({
      mergeHeartRates: false,
      mesgListener: () => {
        if (++count > 65000) throw new Issue("fit_size");
      },
    });
    if (errors.length || count > 65000) throw new Issue("invalid_fit");
    return normalizeFit(obj(messages));
  } catch (e) {
    if (e instanceof Issue) throw e;
    throw new Issue("invalid_fit");
  }
}
export function metrics(sets: SetRow[]) {
  const weights = sets.map((s) => s.kg).filter((x) => x !== null);
  const loads = sets.map((s) => (s.reps !== null && s.kg !== null ? s.reps * s.kg : null));
  return {
    sets: sets.length,
    positive_sets: sets.filter((s) => (s.reps ?? 0) > 0).length,
    reps: sum(sets.map((s) => s.reps)),
    volume_kg: sum(loads),
    max_kg: weights.length ? Math.max(...weights) : null,
    identified: sets.filter((s) => s.exercise_name).length,
    unidentified: sets.filter((s) => !s.exercise_name).length,
    volume_coverage: loads.filter((x) => x !== null).length,
    exercises: new Set(sets.flatMap((s) => (s.exercise_id ? [s.exercise_id] : []))).size,
  };
}
export function compare(f: Fit) {
  const actual = f.timeline.filter((x) => x.set_type === "active");
  const expanded = f.workout_count === 1 ? expandPlan(f.steps) : null;
  const targets = expanded?.filter((s) => s.type === "reps" && s.intensity !== "rest");
  if (!targets?.length)
    return {
      planned_data_available: false,
      reason: "no_unambiguous_recorded_rep_plan",
      actual: metrics(actual),
    };
  const unmatched = [...targets];
  let extra = 0,
    unlinked = 0,
    changed = 0;
  const differences = actual.map((s) => {
    const i = unmatched.findIndex((t) => t.index === s.step_index);
    if (i < 0) {
      if (s.step_index === null) unlinked++;
      else extra++;
      return { index: s.index, match: s.step_index === null ? "unlinked" : "additional_or_non_rep_step" };
    }
    const plan = unmatched.splice(i, 1)[0];
    const differs = plan.exercise_id && s.exercise_id ? plan.exercise_id !== s.exercise_id : null;
    if (differs) changed++;
    return {
      index: s.index,
      step: plan.index,
      reps_delta: delta(s.reps, plan.reps),
      kg_delta: delta(s.kg, plan.kg),
      exercise_changed: differs,
    };
  });
  const totals = metrics(actual);
  const plannedVolume = targets.every((t) => t.kg !== null && t.reps !== null)
    ? sum(targets.map((t) => Number(t.kg) * Number(t.reps)))
    : null;
  return {
    planned_data_available: true,
    plan_source: "embedded FIT workout steps (repetition targets)",
    planned_sets: targets.length,
    planned_reps: sum(targets.map((s) => s.reps)),
    planned_volume_kg: plannedVolume,
    actual: totals,
    additional_or_non_rep: extra,
    unlinked,
    skipped_candidates: unlinked ? null : unmatched.map((s) => s.index),
    changed,
    volume_delta_kg: totals.volume_coverage === actual.length ? delta(totals.volume_kg, plannedVolume) : null,
    differences,
  };
}
