import { Decoder, Stream } from "@garmin/fitsdk";
import { unzipSync } from "fflate";
import { z } from "zod";
import { read } from "./config.js";

const api = "https://personal.connectapi.garmin.com";
const search = "/activitylist-service/activities/search/activities?sortOrder=desc&";
const zone = "Europe/Zagreb";
const day = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(date);
const num = z.number().finite().nonnegative().nullish();
const activity = z.object({
  activityId: z.number().int().positive(),
  startTimeGMT: z.string(),
  activityType: z.object({ typeKey: z.string() }),
  duration: num,
  activeSets: num,
  summarizedExerciseSets: z.array(z.object({ reps: num, sets: num, maxWeight: num })).nullish(),
});
export function actualFit(bytes: Uint8Array) {
  const max = 8 * 1024 * 1024;
  if (!bytes.length || bytes.length > max) throw Error();
  if (bytes[0] === 80 && bytes[1] === 75) {
    let matches = 0;
    const files = unzipSync(bytes, {
      filter: (f) =>
        /\.fit$/i.test(f.name) && ++matches === 1 && f.originalSize <= max && [0, 8].includes(f.compression),
    });
    if (matches !== 1) throw Error();
    bytes = Object.values(files)[0];
  }
  if (!bytes || bytes.length > max) throw Error();
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  if (!decoder.isFIT() || !decoder.checkIntegrity()) throw Error();
  const { messages, errors } = decoder.read();
  if (errors.length) throw Error();
  return (messages.setMesgs ?? [])
    .filter((s) => s.setType === "active")
    .slice(0, 100)
    .map((s) => ({
      reps: num.parse(s.repetitions) ?? null,
      kg: num.parse(s.weight) ?? null,
    }));
}
export class GarminError extends Error {}
let cache: { value: string; until: number; key: string } | undefined;
let pause = 0;
async function request(path: string, authorization: string, signal: AbortSignal, method = "GET") {
  if (pause > Date.now()) throw new GarminError("garmin_rate_limited");
  const res = await fetch(api + path, {
    method,
    signal,
    redirect: "error",
    headers: { Authorization: authorization },
  });
  if (res.status === 429) {
    pause = Date.now() + 60000;
    throw new GarminError("garmin_rate_limited");
  }
  if (res.status === 403) throw new GarminError("garmin_forbidden");
  if (res.status !== 401 && !res.ok) throw new GarminError("garmin_unavailable");
  return res;
}
async function get(path: string, signal: AbortSignal) {
  const key = read("garmin");
  if (!key) throw new GarminError("garmin_not_configured");
  for (let i = 0; i < 2; i++) {
    if (!cache || cache.until < Date.now() || cache.key !== key) {
      const res = await request(
        "/personalapitoken-service/personal-api/personal-api-key/token",
        `ApiKey ${key}`,
        signal,
        "POST",
      );
      if (!res.ok) throw new GarminError("garmin_login_required");
      const body = (await res.text()).trim();
      const obj = body.startsWith("{") ? JSON.parse(body) : {};
      const value = obj.access_token ?? obj.accessToken ?? obj.token ?? body.replace(/^"|"$/g, "");
      if (typeof value !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) throw Error();
      const exp = JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString("utf8")).exp;
      cache = { value, key, until: Math.min(Date.now() + 3600000, Number(exp) * 1000 - 60000 || 0) };
    }
    const res = await request(path, `Bearer ${cache.value}`, signal);
    if (res.ok) return res;
    cache = undefined;
  }
  throw new GarminError("garmin_login_required");
}
function dateOf(s: string) {
  const d = new Date(s.replace(" ", "T").replace(/Z?$/, "Z"));
  return day(d);
}
export async function summary(abort: AbortSignal) {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(18000)]);
  const today = day(new Date());
  const list = async (q: string) => z.array(activity).parse(await (await get(search + q, signal)).json());
  const daily = await list(`limit=50&startDate=${day(new Date(Date.now() - 86400000))}`);
  const current = daily.filter((x) => dateOf(x.startTimeGMT) === today);
  const latest = (await list("limit=1&activitySubType=strength_training"))[0];
  if (latest && latest.activityType.typeKey !== "strength_training")
    throw new GarminError("strength_filter_unsupported");
  let sets: ReturnType<typeof actualFit> = [];
  if (latest) {
    try {
      const res = await get(`/download-service/files/activity/${latest.activityId}`, signal);
      const parts: Uint8Array[] = [];
      let size = 0;
      if (res.body)
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > 8388608) throw Error();
          parts.push(chunk);
        }
      sets = actualFit(Buffer.concat(parts));
    } catch (e) {
      if (e instanceof GarminError && e.message !== "garmin_unavailable") throw e;
    }
  }
  return {
    zone,
    today,
    checked_at: new Date().toISOString(),
    today_count: current.length,
    today_seconds: current.every((x) => x.duration != null)
      ? Math.round(current.reduce((n, x) => n + (x.duration ?? 0), 0))
      : null,
    possibly_truncated: daily.length === 50 || sets.length === 100,
    latest_strength: latest
      ? {
          date: dateOf(latest.startTimeGMT),
          active_sets: latest.activeSets ?? null,
          actual_sets: sets,
          aggregates:
            latest.summarizedExerciseSets?.slice(0, 30).map((s) => ({
              sets: s.sets ?? null,
              reps: s.reps ?? null,
              max_kg: s.maxWeight == null ? null : s.maxWeight / 1000,
            })) ?? [],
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
