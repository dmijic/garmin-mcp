import { z } from "zod";
import { type Reads, settings } from "./api.js";
import {
  arr,
  average,
  calendar,
  code,
  day,
  days,
  delta,
  fields,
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
} from "./common.js";
import type { Op } from "./routes.js";

export const wellnessSchema = z.strictObject({
  ...rangeArgs,
  ...pageArgs,
  metric: z.enum([
    "steps",
    "sleep",
    "heart",
    "zones",
    "hrv",
    "battery",
    "stress",
    "age",
    "vo2",
    "hydration",
    "nutrition",
    "weights",
    "weightRange",
    "goals",
    "spo2",
    "profile",
    "wellness",
    "types",
  ]),
  series: z.boolean().default(false),
});
export const dailySchema = z.strictObject({ ...rangeArgs, ...pageArgs, details: z.boolean().default(false) });
export const percent = (n: unknown, d: unknown) =>
  pos(n) !== null && Number(d) > 0 ? round((Number(n) * 100) / Number(d)) : null;
export function daily(x: Obj, at: number) {
  return {
    date: calendar(x.calendarDate),
    ...fields(
      x,
      "totalSteps dailyStepGoal totalDistanceMeters activeKilocalories totalKilocalories bmrKilocalories activeSeconds highlyActiveSeconds sedentarySeconds moderateIntensityMinutes vigorousIntensityMinutes intensityMinutesGoal floorsAscended floorsDescended restingHeartRate minHeartRate maxHeartRate averageStressLevel maxStressLevel bodyBatteryMostRecentValue bodyBatteryAtWakeTime bodyBatteryHighestValue bodyBatteryLowestValue bodyBatteryChargedValue bodyBatteryDrainedValue averageSpo2 avgWakingRespirationValue hydrationValueInML hydrationGoalInML",
    ),
    goal_percent: percent(x.totalSteps, x.dailyStepGoal),
    active_minutes: num(x.activeSeconds) === null ? null : round(Number(x.activeSeconds) / 60),
    freshness: fresh(null, x.lastSyncTimestampGMT, at, settings.stale_minutes * 60),
  };
}
function dailyV2(x: Obj, details: boolean) {
  const m = obj(x.movement),
    s = obj(m.steps);
  return {
    date: calendar(x.calendarDate),
    totalSteps: pos(s.value),
    dailyStepGoal: pos(s.goal),
    goal_percent: percent(s.value, s.goal),
    totalDistanceMeters: pos(s.distanceInMeters),
    floorsAscended: pos(obj(m.floorsAscended).value),
    floorsDescended: pos(obj(m.floorsDescended).value),
    calories: fields(x.calories, "burnedResting burnedActive burnedTotal"),
    intensity_minutes: fields(x.intensityMinutes, "moderate vigorous goal"),
    ...(details
      ? {
          stress: fields(
            x.stress,
            "avgLevel maxLevel restDurationInMillis lowStressDurationInMillis mediumStressDurationInMillis highStressDurationInMillis uncategorizedDurationInMillis",
          ),
          heart: fields(x.heartRate, "minValue maxValue restingValue"),
          battery: fields(x.bodyBattery, "minValue maxValue chargedValue drainedValue latestValue"),
          hydration: fields(x.hydration, "goalInMl consumedInFractionalMl"),
          respiration: fields(x.respiration, "avgValue maxValue minValue latestValue"),
          pulse_ox: fields(x.pulseOx, "avgValue minValue latestValue"),
        }
      : {}),
  };
}
export async function getDaily(api: Reads, q: z.infer<typeof dailySchema>) {
  const r = range(q, "today", 365);
  if (r.start === r.end) {
    const { data, at } = await api.get("daily", r);
    const x = obj(data);
    return {
      range: r,
      summary: x.calendarDate ? daily(x, at) : null,
      ...(q.details
        ? {
            stress_seconds: fields(
              x,
              "stressDuration restStressDuration activityStressDuration uncategorizedStressDuration lowStressDuration mediumStressDuration highStressDuration",
            ),
          }
        : {}),
    };
  }
  const { data } = await api.get("summaries", r);
  const all = rows(obj(data).data).map((x) => dailyV2(x, q.details));
  return {
    range: r,
    days_returned: all.length,
    mean_steps: average(all.map((x) => x.totalSteps)),
    ...page(all, q.offset, q.details ? Math.min(25, q.limit) : q.limit),
  };
}
export function sleep(x: Obj, at: number) {
  return {
    date: calendar(x.calendarDate),
    start: iso(x.sleepStartTimestampGMT),
    end: iso(x.sleepEndTimestampGMT),
    score: pos(obj(obj(x.sleepScores).overall).value),
    ...fields(
      x,
      "sleepTimeSeconds deepSleepSeconds lightSleepSeconds remSleepSeconds awakeSleepSeconds awakeCount unmeasurableSleepSeconds averageRespirationValue lowestRespirationValue highestRespirationValue avgHeartRate avgSleepStress averageSpO2Value napTimeSeconds",
    ),
    freshness: fresh(x.sleepEndTimestampGMT, null, at, 36 * 3600),
  };
}
export function hrv(x: Obj, at: number, measurement?: unknown) {
  return {
    date: calendar(x.calendarDate),
    ...fields(x, "lastNightAvg weeklyAvg lastNight5MinHigh"),
    baseline: fields(x.baseline, "lowUpper balancedLow balancedUpper markerValue"),
    status: code(x.status),
    freshness: fresh(
      measurement,
      typeof x.createTimeStamp === "string" && /(Z|[+-]\d\d:?\d\d)$/.test(x.createTimeStamp)
        ? x.createTimeStamp
        : null,
      at,
      36 * 3600,
    ),
  };
}
// Some responses use grams despite the documented kg schema. Preserve provenance.
export const massKg = (v: unknown) =>
  pos(v) === null ? null : Number(v) >= 10000 ? Number(v) / 1000 : Number(v) <= 1000 ? Number(v) : null;
function weight(x: Obj) {
  return {
    date: calendar(x.calendarDate),
    measured_at: iso(x.timestampGMT),
    weight_kg: massKg(x.weight),
    weight_source: Number(x.weight) >= 10000 ? "inferred_grams" : "documented_kg",
    ...fields(x, "bmi bodyFat bodyWater visceralFat metabolicAge"),
    muscle_mass_source_units: num(x.muscleMass),
    bone_mass_source_units: num(x.boneMass),
  };
}
type Point = { at: string; value: number };
function series(raw: unknown, descriptors: unknown, metric: string) {
  const cols = rows(descriptors);
  const index = (key: string, defaultIndex: number) => {
    if (!cols.length) return defaultIndex;
    const c = cols.find((x) =>
      [x.key, x.bodyBatteryValueDescriptorKey, x.spo2ValueDescriptorKey].some(
        (v) => typeof v === "string" && v.toLowerCase() === key,
      ),
    );
    return pos(c?.index ?? c?.bodyBatteryValueDescriptorIndex ?? c?.spo2ValueDescriptorIndex) ?? -1;
  };
  const t = index("timestamp", 0),
    v = index(metric, 1);
  return arr(raw)
    .flatMap((r) => {
      const at = iso(arr(r)[t]),
        value = pos(arr(r)[v]);
      return at && value !== null ? [{ at, value }] : [];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}
function timeData(points: Point[], at: number, q: z.infer<typeof wellnessSchema>) {
  const latest = points.at(-1);
  return {
    last_recorded: latest ?? null,
    mean_of_samples: average(points.map((x) => x.value)),
    samples: points.length,
    freshness: fresh(latest?.at, null, at, settings.stale_minutes * 60),
    ...(q.series ? { series: page(points, q.offset, q.limit) } : {}),
  };
}
const scoreTrend = (list: Obj[], k: string) => {
  const v = list.map((x) => num(x[k])).filter((x) => x !== null);
  return { mean: average(v), change: v.length > 1 ? delta(v.at(-1), v[0]) : null, count: v.length };
};
export const opFor = (metric: z.infer<typeof wellnessSchema>["metric"], multi: boolean): Op =>
  multi && metric === "sleep" ? "sleepHistory" : multi && metric === "hrv" ? "hrvHistory" : metric;
const maxDays: Partial<Record<Op, number>> = {
  heart: 1,
  spo2: 1,
  age: 1,
  nutrition: 1,
  steps: 28,
  stress: 28,
  weights: 364,
  profile: 1,
  zones: 1,
  types: 1,
};
function split(r: Range, n: number) {
  const chunks: Range[] = [];
  for (let a = r.start; a <= r.end; a = shift(a, n))
    chunks.push({ start: a, end: [shift(a, n - 1), r.end].sort()[0] });
  return chunks;
}
export async function wellness(api: Reads, q: z.infer<typeof wellnessSchema>) {
  const r = range(q, "today", 364),
    multi = r.start !== r.end;
  const op = opFor(q.metric, multi);
  if (q.series && (!["hrv", "battery", "heart", "spo2"].includes(op) || multi))
    throw new Issue("series_requires_one_supported_day");
  if (["types", "profile", "zones"].includes(op) && (q.start || q.period)) throw new Issue("current_only");
  const step = maxDays[op] ?? 31;
  if (step === 1 && multi) throw new Issue("single_day_only");
  if (days(r.start, r.end) > step * 4) throw new Issue("split_range");
  const chunks = split(r, step);
  const all: Obj[] = [];
  let success = 0;
  for (const part of chunks) {
    const result = await api.optional(op, part);
    if (!result.at) continue;
    success++;
    const { data, at } = result,
      x = obj(data),
      list = rows(data);
    const dates = (values: Obj[], keys: string) =>
      values.map((v) => ({ date: calendar(v.calendarDate), ...fields(v, keys) }));
    switch (op) {
      case "sleep":
      case "sleepHistory":
        all.push(...(multi ? list : [x]).filter((v) => v.calendarDate).map((v) => sleep(v, at)));
        break;
      case "hrvHistory":
        all.push(...rows(x.hrvSummaries).map((v) => hrv(v, at)));
        break;
      case "hrv": {
        const readings = rows(x.hrvReadings)
          .flatMap((v) => {
            const time = iso(v.readingTimeGMT),
              value = pos(v.hrvValue);
            return time && value !== null ? [{ at: time, value }] : [];
          })
          .sort((a, b) => a.at.localeCompare(b.at));
        if (x.hrvSummary || readings.length)
          all.push({
            ...hrv(obj(x.hrvSummary), at, readings.at(-1)?.at),
            ...(q.series ? { series: page(readings, q.offset, q.limit) } : {}),
          });
        break;
      }
      case "heart":
        if (x.calendarDate)
          all.push({
            date: calendar(x.calendarDate),
            ...fields(x, "minHeartRate maxHeartRate restingHeartRate lastSevenDaysAvgRestingHeartRate"),
            ...timeData(series(x.heartRateValues, x.heartRateValueDescriptors, "heartrate"), at, q),
          });
        break;
      case "battery": {
        const current = !multi ? await api.optional("daily", r) : null;
        for (const v of list) {
          const points = series(
            v.bodyBatteryValuesArray,
            v.bodyBatteryValueDescriptorDTOList,
            "bodybatterylevel",
          );
          const vals = points.map((p) => p.value);
          const d = obj(current?.data);
          all.push({
            date: calendar(v.date),
            ...fields(v, "charged drained"),
            min: pos(d.bodyBatteryLowestValue) ?? (vals.length ? Math.min(...vals) : null),
            max: pos(d.bodyBatteryHighestValue) ?? (vals.length ? Math.max(...vals) : null),
            at_wake: pos(d.bodyBatteryAtWakeTime),
            latest_daily: pos(d.bodyBatteryMostRecentValue),
            change_between_samples: delta(vals.at(-1), vals[0]),
            ...timeData(points, at, q),
          });
        }
        break;
      }
      case "spo2":
        if (
          x.calendarDate &&
          (x.averageSpO2 != null || x.latestSpO2 != null || arr(x.spO2SingleValues).length)
        )
          all.push({
            date: calendar(x.calendarDate),
            ...fields(x, "averageSpO2 lowestSpO2 latestSpO2 avgSleepSpO2 lastSevenDaysAvgSpO2"),
            latest_at: iso(x.latestSpO2TimestampGMT),
            ...timeData(series(x.spO2SingleValues, x.spO2SingleValuesDescriptorList, "spo2"), at, q),
          });
        break;
      case "stress":
        for (const v of list)
          all.push({
            date: calendar(v.calendarDate),
            ...fields(
              v.values,
              "overallStressLevel highStressDuration mediumStressDuration lowStressDuration restStressDuration",
            ),
          });
        if (!multi && all.length) {
          const d = obj((await api.optional("daily", r)).data);
          Object.assign(
            all[0],
            fields(d, "averageStressLevel maxStressLevel uncategorizedStressDuration activityStressDuration"),
          );
        }
        break;
      case "steps":
        all.push(
          ...dates(list, "totalSteps totalDistance stepGoal").map((v) => ({
            ...v,
            goal_percent: percent(obj(v).totalSteps, obj(v).stepGoal),
          })),
        );
        break;
      case "zones":
        all.push(
          ...list.map((v) => ({
            sport: code(v.sport),
            method: code(v.trainingMethod),
            ...fields(
              v,
              "zone1Floor zone2Floor zone3Floor zone4Floor zone5Floor restingHeartRateUsed lactateThresholdHeartRateUsed maxHeartRateUsed",
            ),
          })),
        );
        break;
      case "age":
        all.push(
          ...(Array.isArray(data) ? list : x.fitnessAge != null ? [x] : []).map((v) => ({
            ...fields(v, "fitnessAge previousFitnessAge achievableFitnessAge"),
            updated: iso(v.lastUpdated),
          })),
        );
        break;
      case "vo2":
        for (const v of list)
          for (const sport of ["generic", "cycling", "rowing"])
            if (v[sport])
              all.push({
                sport,
                date: calendar(obj(v[sport]).calendarDate),
                ...fields(v[sport], "vo2MaxPreciseValue vo2MaxValue"),
              });
        break;
      case "hydration":
        all.push(...dates(list, "valueInML goalInML"));
        break;
      case "nutrition":
        if (
          x.dailyNutritionContent ||
          x.dailyNutritionGoals ||
          rows(x.mealDetails).some((m) => arr(m.loggedFoods).length)
        )
          all.push({
            date: part.start,
            totals: fields(x.dailyNutritionContent, "calories carbs fat protein"),
            goals: fields(
              x.dailyNutritionGoals,
              "calories carbs fat protein adjustedCalories adjustedCarbs adjustedFat adjustedProtein",
            ),
            foods: page(
              rows(x.mealDetails).flatMap((m) =>
                rows(m.loggedFoods).map((food) => ({
                  name: label(obj(food.foodMetaData).foodName),
                  quantity: pos(food.servingQty),
                  ...fields(food.nutritionContent, "calories carbs protein fat fiber sugar sodium"),
                })),
              ),
              q.offset,
              q.limit,
            ),
            meals: rows(x.mealDetails)
              .slice(0, 12)
              .map((m) => fields(m.mealNutritionContent, "calories carbs fat protein")),
          });
        break;
      case "weights":
        all.push(...list.map(weight));
        break;
      case "weightRange":
        for (const v of rows(x.dailyWeightSummaries))
          if (v.latestWeight)
            all.push({
              ...weight(obj(v.latestWeight)),
              measurements: pos(v.numOfWeightEntries),
              min_kg: massKg(v.minWeight),
              max_kg: massKg(v.maxWeight),
            });
        break;
      case "goals":
        for (const v of [...rows(x.userGoals), ...rows(x.userGoalRanges)])
          all.push({
            start: calendar(obj(v.startDate).localDate),
            end: calendar(obj(v.endDate).localDate),
            ...fields(v, "goalValue lowWeightGoalInGrams highWeightGoalInGrams"),
          });
        break;
      case "profile":
        if (x.measurementSystem)
          all.push({
            measurement: code(x.measurementSystem),
            hydration_unit: code(x.hydrationMeasurementUnit),
            week_start: code(obj(x.firstDayOfWeek).dayName),
            time_format: code(x.timeFormat),
            hr_format: code(x.heartRateFormat),
          });
        break;
      case "types":
        all.push(...list.map((v) => ({ key: code(v.key), parent: code(v.parent) })));
        break;
      case "wellness":
        all.push(
          ...list.map((v) => ({
            date: calendar(v.calendarDate),
            type: code(v.wellnessActivityType),
            start: iso(v.startTimestampGMT),
            end: iso(v.endTimestampGMT),
            summary: rows(v.summaryTypeDataList)
              .slice(0, 15)
              .map((s) => ({ metric: code(s.summaryType), ...fields(s, "minValue maxValue avgValue") })),
            zones: rows(v.timeInZoneList)
              .slice(0, 8)
              .map((s) => fields(s, "zoneNumber millisInZone zoneLowBoundary")),
          })),
        );
        break;
    }
  }
  if (!success) throw new Issue(api.sources.at(-1)?.status ?? "source_unavailable");
  if (all.every((v) => v.date)) all.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const trendKeys: Record<string, string[]> = {
    sleep: ["score", "sleepTimeSeconds", "avgHeartRate"],
    hrv: ["lastNightAvg"],
    steps: ["totalSteps"],
    battery: ["charged", "drained", "min", "max"],
    stress: ["overallStressLevel"],
    weights: ["weight_kg"],
  };
  return {
    metric: q.metric,
    range: ["types", "zones", "profile"].includes(op) ? null : r,
    count: all.length,
    partial: success !== chunks.length,
    availability: all.length ? "observed" : "no_data",
    reason: all.length
      ? undefined
      : "No measurements returned. Device support, account history and sync cannot be distinguished.",
    trend: multi
      ? Object.fromEntries((trendKeys[q.metric] ?? []).map((k) => [k, scoreTrend(all, k)]))
      : undefined,
    limitation: (
      {
        stress: "Daily durations only. No intraday stress samples or last reading.",
        steps: "Daily totals only. No Garmin interval series.",
        battery: "Garmin may return extrema within chunks.",
        heart: "Last recorded sample, not a live reading.",
      } as Record<string, string>
    )[q.metric],
    ...page(
      all,
      q.series || op === "nutrition" ? 0 : q.offset,
      op === "wellness" ? Math.min(10, q.limit) : Math.min(q.limit, 35),
    ),
  };
}
export const todayRange = () => ({ start: day(), end: day() });
