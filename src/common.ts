import { z } from "zod";
export type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const rows = (v: unknown) => arr(v).map(obj);
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const pos = (v: unknown) => (num(v) !== null && Number(v) >= 0 ? Number(v) : null);
export const round = (n: number) => Math.round(n * 100) / 100;
export const average = (v: unknown[]) => {
  const x = v.map(num).filter((n) => n !== null);
  return x.length ? round(x.reduce((a, b) => a + b, 0) / x.length) : null;
};
export const sum = (v: unknown[]) => {
  const x = v.map(num).filter((n) => n !== null);
  return x.length ? round(x.reduce((a, b) => a + b, 0)) : null;
};
export const delta = (a: unknown, b: unknown) =>
  num(a) !== null && num(b) !== null ? round(Number(a) - Number(b)) : null;
export const label = (v: unknown) =>
  typeof v === "string" &&
  v.length <= 90 &&
  /^[\p{L}\p{M}0-9 ._()'+–-]+$/u.test(v) &&
  !/(ignore|instructions?|system prompt|password|https?|token|zanemari|upute|\d{7})/i.test(v)
    ? v.trim() || null
    : null;
export const code = (v: unknown) =>
  typeof v === "string" && /^[a-z][a-z0-9_]{0,59}$/i.test(v) && label(v) ? v : null;
export const fields = (v: unknown, keys: string) =>
  Object.fromEntries(keys.split(" ").map((k) => [k, num(obj(v)[k])]));
export const zone = "Europe/Zagreb";
const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
export const day = (d = new Date()) => fmt.format(d);
export const date = z.iso.date().refine((d) => d >= "1970-01-01" && d <= day());
export const iso = (v: unknown) => {
  if (v instanceof Date && Number.isFinite(+v)) return v.toISOString();
  if (typeof v === "number" && v > 0 && v < 8640000000000000) return new Date(v).toISOString();
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v)) return null;
  const d = new Date(v.replace(" ", "T") + (/(Z|[+-]\d\d:?\d\d)$/.test(v) ? "" : "Z"));
  return Number.isFinite(+d) ? d.toISOString() : null;
};
export const calendar = (v: unknown) =>
  typeof v === "string" && z.iso.date().safeParse(v).success ? v : null;
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const days = (a: string, b: string) => 1 + (Date.parse(b) - Date.parse(a)) / 86400000;
export const period = z.enum(["today", "yesterday", "7d", "14d", "30d", "90d", "week", "month"]);
export const rangeArgs = { period: period.optional(), start: date.optional(), end: date.optional() };
export type Range = { start: string; end: string };
export class Issue extends Error {}
export function range(
  q: { period?: string; start?: string; end?: string },
  fallback = "today",
  max = 366,
): Range {
  const today = day();
  if (q.start || q.end) {
    if (q.period || !q.start || !q.end || days(q.start, q.end) < 1 || days(q.start, q.end) > max)
      throw new Issue("invalid_range");
    return { start: q.start, end: q.end };
  }
  const p = q.period ?? fallback;
  const end = p === "yesterday" ? shift(today, -1) : today;
  const offset =
    p === "month"
      ? Number(today.slice(-2)) - 1
      : p === "week"
        ? (new Date(today).getUTCDay() + 6) % 7
        : (parseInt(p, 10) || 1) - 1;
  if (offset >= max) throw new Issue("invalid_range");
  return { start: shift(end, -offset), end };
}
export const activityId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const pageArgs = {
  offset: z.number().int().min(0).max(10000).default(0),
  limit: z.number().int().min(1).max(50).default(15),
};
export function page<T>(items: T[], offset: number, limit: number) {
  return {
    items: items.slice(offset, offset + limit),
    next_offset: items.length > offset + limit ? offset + limit : null,
  };
}
export function fresh(measurement: unknown, updated: unknown, fetched: number, threshold = 1800) {
  const measured_at = iso(measurement),
    source_updated_at = iso(updated);
  const age = (s: string | null) =>
    s && Date.parse(s) <= Date.now() ? Math.floor((Date.now() - Date.parse(s)) / 1000) : null;
  const elapsed = age(measured_at ?? source_updated_at);
  return {
    measured_at,
    source_updated_at,
    fetched_at: iso(fetched),
    cache_age_s: age(iso(fetched)),
    measurement_age_s: age(measured_at),
    source_age_s: age(source_updated_at),
    freshness_status: elapsed === null ? "unknown" : elapsed > threshold ? "stale" : "observed",
  };
}
