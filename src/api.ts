import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { activityId, date, Issue, obj, type Range } from "./common.js";
import { read } from "./config.js";
import { decodeSafe } from "./decoder.js";
import { type Op, paths } from "./routes.js";

const origin = "https://personal.connectapi.garmin.com";
export const settings = z
  .strictObject({
    live_s: z.number().int().min(5).max(600).default(90),
    history_s: z.number().int().min(60).max(86400).default(900),
    fit_s: z.number().int().min(60).max(86400).default(1800),
    stale_minutes: z.number().min(5).max(120).default(30),
    recent_minutes: z.number().min(10).max(180).default(60),
    break_minutes: z.number().min(30).max(120).default(60),
  })
  .parse(JSON.parse(read("read-settings.json") || "{}"));
type Params = Partial<Range> & { id?: number; query?: Record<string, string | number> };
export function route(op: Op, p: Params = {}) {
  if (!Object.hasOwn(paths, op)) throw new Issue("unsupported");
  const query = new URLSearchParams();
  const path = paths[op].replace(/\{(\w+)\}/g, (_, name) =>
    name === "activityId"
      ? String(activityId.parse(p.id))
      : date.parse(["toDate", "endDate", "untilDate"].includes(name) ? p.end : p.start),
  );
  if (["summaries", "sleepHistory", "battery"].includes(op)) {
    query.set("startDate", date.parse(p.start));
    query.set("endDate", date.parse(p.end));
  }
  if (["heart", "sleep", "daily"].includes(op))
    query.set(op === "daily" ? "calendarDate" : "date", date.parse(p.start));
  if (op === "zones") query.set("generateDefaults", "false");
  if (op === "nutrition") query.set("includeMedia", "false");
  if (op === "weightRange") query.set("includeAll", "true");
  if (op === "cycleDay") {
    query.set("reducedResponse", "true");
    query.set("skipbm", "true");
  }
  for (const [k, v] of Object.entries(p.query ?? {})) query.set(k, String(v));
  return path + (query.size ? `?${query}` : "");
}
type Entry = { data: unknown; at: number; size: number; expires: number };
const cache = new Map<string, Entry>(),
  pending = new Map<string, Promise<Entry>>();
const maxBytes = 12 * 1024 * 1024;
let bytes = 0,
  active = 0,
  pause = 0;
let exchangeKey = "";
let auth: { key: string; value: string; until: number } | undefined, exchange: Promise<string> | undefined;
const waiters: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>) {
  if (waiters.length >= 20) throw new Issue("busy");
  if (active < 3) active++;
  else await new Promise<void>((ok) => waiters.push(ok));
  try {
    return await fn();
  } finally {
    const wake = waiters.shift();
    if (wake) wake();
    else active--;
  }
}
async function bounded(r: Response, max: number) {
  if (Number(r.headers.get("content-length")) > max) {
    await r.body?.cancel();
    throw new Issue("too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  if (r.body)
    for await (const chunk of r.body) {
      size += chunk.length;
      if (size > max) throw new Issue("too_large");
      parts.push(chunk);
    }
  return Buffer.concat(parts);
}
export const errorCode = (e: unknown) => (e instanceof Issue ? e.message : "source_unavailable");
export class Reads {
  calls = 0;
  hits = 0;
  misses = 0;
  shared = 0;
  sources: { operation: Op; status: string; fetched_at: string | null; cache_age_s: number | null }[] = [];
  readonly key = read("garmin");
  readonly identity = createHash("sha256").update(this.key).digest("hex");
  constructor(readonly signal: AbortSignal) {}
  async request(path: string, authorization: string, method = "GET") {
    for (let i = 0; i < 2; i++) {
      if (pause > Date.now()) throw new Issue("rate_limited");
      if (this.signal.aborted) throw new Issue("timeout");
      if (this.calls >= 16) throw new Issue("call_limit");
      this.calls++;
      let r: Response;
      try {
        r = await fetch(origin + path, {
          method,
          signal: AbortSignal.any([this.signal, AbortSignal.timeout(8500)]),
          redirect: "error",
          headers: { Authorization: authorization },
        });
      } catch (e) {
        if (this.signal.aborted || (e instanceof Error && e.name === "TimeoutError"))
          throw new Issue("timeout");
        if (i === 1) throw new Issue("network");
        await delay(250 * 2 ** i + Math.random() * 180);
        continue;
      }
      if (r.ok) return r;
      await r.body?.cancel();
      const retry = r.headers.get("retry-after");
      const wait = retry
        ? Number.isFinite(Number(retry))
          ? Number(retry) * 1000
          : Date.parse(retry) - Date.now()
        : 0;
      if (r.status === 429) {
        pause = Date.now() + Math.max(1000, wait || 60000);
        throw new Issue("rate_limited");
      }
      if (r.status >= 500 && !i && (!wait || wait <= 1800)) {
        await delay(Math.max(wait || 0, 250 * 2 ** i) + Math.random() * 180);
        continue;
      }
      throw new Issue(
        ({ 401: "unauthorized", 403: "permission_denied", 404: "not_found" } as Record<number, string>)[
          r.status
        ] ?? (r.status >= 500 ? "upstream_error" : "request_rejected"),
      );
    }
    throw new Issue("network");
  }
  async token() {
    const key = this.key;
    if (!key) throw new Issue("garmin_not_configured");
    if (auth && auth.key === key && auth.until > Date.now()) return auth.value;
    if (exchange && exchangeKey !== key) throw new Issue("credential_changed");
    exchangeKey = key;
    exchange ??= (async () => {
      const r = await this.request(
        "/personalapitoken-service/personal-api/personal-api-key/token",
        `ApiKey ${key}`,
        "POST",
      );
      const body = (await bounded(r, 32768)).toString().trim();
      const v = body.startsWith("{") ? JSON.parse(body) : {};
      const value = v.access_token ?? v.accessToken ?? v.token ?? body.replace(/^"|"$/g, "");
      if (typeof value !== "string" || !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(value))
        throw new Issue("token_invalid");
      const exp = Number(JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString()).exp);
      if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) throw new Issue("token_expired");
      auth = { value, key, until: Math.min(Date.now() + 3600000, exp * 1000 - 60000) };
      return value;
    })().finally(() => {
      exchange = undefined;
    });
    return exchange;
  }
  async load(op: Op, path: string): Promise<Entry> {
    for (let i = 0; i < 2; i++) {
      const tok = await this.token();
      try {
        const r = await this.request(path, `Bearer ${tok}`);
        const buf = await bounded(r, op === "fit" ? 8388608 : 3145728);
        const data = buf.length
          ? op === "fit"
            ? await decodeSafe(buf, this.signal)
            : JSON.parse(buf.toString())
          : null;
        const size = Buffer.byteLength(JSON.stringify(data));
        const ttl =
          op === "fit"
            ? settings.fit_s
            : [
                  "daily",
                  "search",
                  "heart",
                  "battery",
                  "wellness",
                  "steps",
                  "stress",
                  "summaries",
                  "sleep",
                  "hrv",
                  "hydration",
                  "nutrition",
                ].includes(op)
              ? settings.live_s
              : settings.history_s;
        const entry = { data, at: Date.now(), size, expires: Date.now() + ttl * 1000 };
        if (size <= 1048576) {
          while (cache.size >= 128 || bytes + size > maxBytes) {
            const first = cache.entries().next().value;
            if (!first) break;
            cache.delete(first[0]);
            bytes -= first[1].size;
          }
          bytes += size;
          cache.set(this.identity + path, entry);
        }
        return entry;
      } catch (e) {
        if (errorCode(e) !== "unauthorized") throw e;
        if (auth?.value === tok) auth = undefined;
      }
    }
    throw new Issue("unauthorized");
  }
  async get(op: Op, p: Params = {}) {
    const path = route(op, p),
      key = this.identity + path;
    try {
      for (const [k, v] of cache)
        if (v.expires <= Date.now()) {
          cache.delete(k);
          bytes -= v.size;
        }
      let entry = cache.get(key);
      if (entry) this.hits++;
      else {
        let task = pending.get(key);
        if (task) this.shared++;
        else {
          this.misses++;
          task = limited(() => this.load(op, path)).finally(() => pending.delete(key));
          pending.set(key, task);
        }
        entry = await task;
      }
      const { data, at } = entry;
      const empty = data === null || (Array.isArray(data) ? !data.length : !Object.keys(obj(data)).length);
      this.sources.push({
        operation: op,
        status: empty ? "no_data" : "ok",
        fetched_at: new Date(at).toISOString(),
        cache_age_s: Math.floor((Date.now() - at) / 1000),
      });
      return { data, at };
    } catch (e) {
      this.sources.push({ operation: op, status: errorCode(e), fetched_at: null, cache_age_s: null });
      throw e;
    }
  }
  async optional(op: Op, p: Params = {}) {
    try {
      return await this.get(op, p);
    } catch {
      return { data: null, at: 0 };
    }
  }
  stats() {
    return {
      garmin_calls: this.calls,
      hits: this.hits,
      misses: this.misses,
      coalesced: this.shared,
      sources: this.sources,
      retry_after_s: Math.max(0, Math.ceil((pause - Date.now()) / 1000)),
    };
  }
}
