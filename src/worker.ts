import { timingSafeEqual } from "node:crypto";
import express, { type Express } from "express";
import { z } from "zod";
import { hash, random } from "./auth.js";
import { read } from "./config.js";
import { type Queue, revision } from "./workout.js";

const id = z.string().regex(/^[a-f0-9]{64}$/);
const poll = z.strictObject({
  state: z.enum(["ready", "login_required", "unbound"]),
  binding: id.optional(),
});
const result = z.strictObject({
  job_id: id,
  lease: id,
  status: z.enum(["saved_verified", "send_accepted", "unknown", "blocked", "failed"]),
});
const preflight = z.strictObject({ job_id: id, lease: id, verify: z.literal(true) });
function active(q: Queue, grant: string) {
  return !!q.db.sql
    .prepare(
      "SELECT 1 FROM oauth_state WHERE kind='access' AND digest=? AND expires>? AND json_extract(payload,'$.scope[1]')='training.write'",
    )
    .get(grant, Date.now());
}
const durable = () => Number.MAX_SAFE_INTEGER - Date.now() - 1000000;
export function claim(q: Queue, body: z.infer<typeof poll>, enabled: boolean) {
  return q.atomic(() => {
    const p = q.pinned(),
      bound = !!p && body.binding === revision(p, "A");
    const state = body.state === "login_required" ? "login_required" : bound ? body.state : "unbound";
    q.put("worker", { state, at: Date.now() }, 15000);
    const job_id = q.get("lock");
    if (!enabled || state !== "ready" || !p || !job_id || q.status(job_id).status !== "queued")
      return { job: null };
    const job = q.get(`job:${job_id}`);
    if (
      !active(q, job.grant) ||
      job.from !== q.workout().revision ||
      job.to !== revision(p, "B") ||
      q.get("physicalA") !== revision(p, "A") ||
      job.until <= Date.now() + 5000
    )
      return { job: null };
    if (job.op === "send" && q.get("applied") !== job.to) return { job: null };
    const lease = random();
    q.put(`job:${job_id}`, { ...job, status: "running", lease: hash(lease) }, durable());
    return { job: { job_id, lease, from: job.from, to: job.to, op: job.op, until: job.until } };
  });
}
export function recheck(q: Queue, check: z.infer<typeof preflight>) {
  return q.atomic(() => {
    const { job_id, lease } = check;
    const work = q.get(`job:${job_id}`),
      p = q.pinned();
    if (
      !p ||
      !work ||
      work.lease !== hash(lease) ||
      work.status !== "running" ||
      work.until <= Date.now() + 1500 ||
      !active(q, work.grant) ||
      work.from !== q.workout().revision ||
      q.get("lock") !== job_id ||
      q.get("physicalA") !== revision(p, "A") ||
      work.to !== revision(p, "B") ||
      (work.op === "send" && q.get("applied") !== work.to)
    )
      return false;
    q.put(`job:${job_id}`, { ...work, checked: true }, durable());
    return true;
  });
}
export function finish(q: Queue, body: z.infer<typeof result>) {
  return q.atomic(() => {
    const job = q.get(`job:${body.job_id}`),
      p = q.pinned();
    if (
      !p ||
      q.get("lock") !== body.job_id ||
      !job ||
      job.status !== "running" ||
      job.lease !== hash(body.lease) ||
      job.to !== revision(p, "B")
    )
      return false;
    let status = body.status;
    if ((status === "saved_verified" || status === "send_accepted") && !job.checked) return false;
    if (job.until <= Date.now() || job.from !== q.workout().revision) status = "unknown";
    if (
      (status === "saved_verified" && job.op !== "apply") ||
      (status === "send_accepted" && job.op !== "send")
    )
      return false;
    if (status === "saved_verified") {
      q.put("snapshot", { revision: job.to, version: "B", at: new Date().toISOString() }, durable());
      q.put("applied", job.to, durable());
    }
    q.put(
      `job:${body.job_id}`,
      {
        status,
        saved_verified: status === "saved_verified" || job.op === "send",
        send_accepted: status === "send_accepted",
      },
      durable(),
    );
    if (status === "saved_verified" || status === "send_accepted" || status === "blocked")
      q.put("lock", null);
    return true;
  });
}
export function workerRoutes(app: Express, q: Queue) {
  app.post(
    "/worker",
    (req, res, next) => {
      const expected = read("worker.sha256");
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? "")?.[1];
      if (
        !token ||
        !/^[a-f0-9]{64}$/.test(expected) ||
        !timingSafeEqual(Buffer.from(hash(token)), Buffer.from(expected))
      )
        return res.sendStatus(401);
      if (!req.is("application/json") || req.headers.origin) return res.sendStatus(403);
      next();
    },
    express.json({ limit: "2kb", inflate: false }),
    (req, res) => {
      const enabled = read("enable-write") === "yes";
      const input = poll.safeParse(req.body);
      if (input.success) return res.json(claim(q, input.data, enabled));
      const check = preflight.safeParse(req.body);
      if (check.success) {
        if (!enabled || !recheck(q, check.data)) return res.sendStatus(403);
        return res.json({ ok: true });
      }
      const outcome = result.safeParse(req.body);
      if (!outcome.success || !finish(q, outcome.data)) return res.sendStatus(409);
      return res.json({ ok: true });
    },
  );
}
