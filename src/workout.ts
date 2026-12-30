import { z } from "zod";
import { hash, owner, random, type State } from "./auth.js";
import { read } from "./config.js";
export const A = {
  exercise: "Dumbbell Curl",
  sets: 2,
  reps: 10,
  weight: 5,
  unit: "kg",
  rest_seconds: 60,
} as const;
export const B = {
  exercise: "Hammer Curl",
  sets: 3,
  reps: 8,
  weight: 6,
  unit: "kg",
  rest_seconds: 60,
} as const;
export const change = z.strictObject({
  feedback: z.strictObject({ synthetic: z.literal(true), completed_sets: z.literal(3) }),
  target: z.strictObject({
    exercise: z.literal(B.exercise),
    sets: z.literal(3),
    reps: z.literal(8),
    weight: z.literal(6),
    unit: z.literal("kg"),
    rest_seconds: z.literal(60),
  }),
});
export const pinSchema = z.strictObject({
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  name: z.string().regex(/^AI TST [A-Z0-9]{3,5}$/),
  device: z.string().regex(/^[a-f0-9]{64}$/),
  account: z.string().regex(/^[a-f0-9]{64}$/),
});
export type Pin = z.infer<typeof pinSchema>;
export function pin() {
  const s = read("pin.json");
  return s ? pinSchema.parse(JSON.parse(s)) : null;
}
export const apply = z.strictObject({
  plan_id: z.string().regex(/^[a-f0-9]{64}$/),
  idempotency_key: z.string().regex(/^[\w-]{16,80}$/),
});
export const send = apply.omit({ plan_id: true }).extend({ revision: z.string().regex(/^[a-f0-9]{64}$/) });
export const job = z.strictObject({ job_id: z.string().regex(/^[a-f0-9]{64}$/) });
export const revision = (p: Pin, v: "A" | "B") => hash(JSON.stringify([owner, p, v === "A" ? A : B]));
export class Queue {
  constructor(
    readonly db: State,
    readonly pinned: () => Pin | null = pin,
  ) {
    db.sql.exec(
      `CREATE TABLE IF NOT EXISTS queue(k TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)`,
    );
  }
  get(k: string) {
    const r = this.db.sql.prepare("SELECT value FROM queue WHERE k=? AND expires>?").get(k, Date.now());
    return r ? JSON.parse(String(r.value)) : null;
  }
  put(k: string, v: unknown, ttl = 60000) {
    this.db.sql
      .prepare("INSERT OR REPLACE INTO queue VALUES(?,?,?)")
      .run(k, JSON.stringify(v), Date.now() + ttl);
  }
  atomic<T>(fn: () => T) {
    this.db.sql.exec("BEGIN IMMEDIATE");
    try {
      this.db.sql.prepare("DELETE FROM queue WHERE expires<=?").run(Date.now());
      const v = fn();
      this.db.sql.exec("COMMIT");
      return v;
    } catch (e) {
      this.db.sql.exec("ROLLBACK");
      throw e;
    }
  }
  workout() {
    const p = this.pinned(),
      snap = this.get("snapshot");
    if (!p || !snap || snap.revision !== revision(p, snap.version))
      return { status: "blocked", reason: "verified_snapshot_required" };
    return {
      status: "saved_verified",
      source: "connect_ui_snapshot",
      id: p.id,
      name: p.name,
      revision: snap.revision,
      at: snap.at,
      workout: snap.version === "A" ? A : B,
    };
  }
  preview(input: unknown) {
    const q = change.parse(input);
    const w = this.workout(),
      p = this.pinned();
    const diff = {
      before: A,
      after: q.target,
      reason:
        "Synthetic third set completed. Explicit exercise, load and repetition targets. Rest between sets only.",
    };
    if (!p || !w.revision)
      return { ...diff, source: "specification_only", plan_id: null, reason_blocked: "verified_A_required" };
    if (w.revision !== revision(p, "A")) return { status: "blocked", reason: "stale_revision" };
    this.db.sql.prepare("DELETE FROM queue WHERE expires<=?").run(Date.now());
    const id = random();
    this.put(`plan:${id}`, { from: w.revision, to: revision(p, "B") }, 180000);
    return { ...diff, plan_id: id, expires_in: 180, id: p.id, revision: w.revision };
  }
  status(id: string) {
    const v = this.get(`job:${id}`);
    if (!v) return { status: "unknown" };
    if (["queued", "running"].includes(v.status) && v.until <= Date.now())
      v.status = v.status === "running" ? "unknown" : "blocked";
    return {
      job_id: id,
      status: v.status,
      saved_verified: v.saved_verified,
      send_accepted: v.send_accepted,
      device_verified: false,
    };
  }
  enqueue(input: z.infer<typeof apply> | z.infer<typeof send>, grant: string) {
    return this.atomic(() => {
      const p = this.pinned(),
        w = this.workout();
      if (!p || !w.revision) return { status: "blocked", reason: "unbound" };
      const k = `key:${hash(input.idempotency_key)}`,
        prev = this.get(k);
      if (prev)
        return prev.digest === hash(JSON.stringify(input))
          ? this.status(prev.id)
          : { status: "blocked", reason: "key_conflict" };
      const op = "plan_id" in input ? "apply" : "send";
      const to = revision(p, "B");
      if ("plan_id" in input) {
        const plan = this.get(`plan:${input.plan_id}`);
        if (
          plan?.from !== w.revision ||
          plan.to !== to ||
          w.revision !== revision(p, "A") ||
          this.get("physicalA") !== w.revision
        )
          return { status: "blocked", reason: "stale_or_unconfirmed_A" };
      } else if (
        w.revision !== input.revision ||
        w.revision !== to ||
        this.get("applied") !== to ||
        this.get("physicalA") !== revision(p, "A")
      )
        return { status: "blocked", reason: "stale_revision" };
      const lock = this.get("lock");
      if (lock && this.status(lock).status !== "blocked") return { status: "blocked", reason: "locked" };
      if (!this.get("worker")) return { status: "blocked", reason: "worker_offline" };
      if (this.get("worker").state !== "ready") return { status: "blocked", reason: "login_required" };
      const once = `${op}:${w.revision}`;
      const existing = this.get(once);
      if (existing && this.status(existing).status !== "blocked") return this.status(existing);
      const id = random(),
        ttl = Number.MAX_SAFE_INTEGER - Date.now() - 1000000;
      this.put(k, { id, digest: hash(JSON.stringify(input)) }, ttl);
      this.put("lock", id, ttl);
      this.put(once, id, ttl);
      this.put(
        `job:${id}`,
        {
          op,
          grant,
          from: w.revision,
          to: op === "send" ? w.revision : to,
          status: "queued",
          until: Date.now() + 45000,
          saved_verified: op === "send",
          send_accepted: false,
        },
        ttl,
      );
      return this.status(id);
    });
  }
}
