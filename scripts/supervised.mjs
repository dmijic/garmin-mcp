// Foreground, one operation only. An operator must inspect and act in the
// authenticated UI. Never drive Chrome or treat a job receipt as a UI result.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { exactSteps, validTask } from "./guard.mjs";
import { connect, init, random } from "./probe.mjs";

const hex = z.string().regex(/^[a-f0-9]{64}$/);
const pinSchema = z.strictObject({
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  name: z.string().regex(/^AI TST [A-Z0-9]{4}$/),
  origin: z.string().regex(/^https:\/\/[a-z0-9.-]+$/),
  binding: hex,
  A: hex,
  B: hex,
  physicalA: hex,
});
const B = { exercise: "Hammer Curl", sets: 3, reps: 8, weight: 6, unit: "kg", rest_seconds: 60 };
const target = { feedback: { synthetic: true, completed_sets: 3 }, target: B };
const read = (file) => readFileSync(file, "utf8").trim();
const save = (file, data) =>
  writeFileSync(file, JSON.stringify(data), { mode: 0o600, flag: "wx", flush: true });

export function validatePin(raw, snapshot, origin, name) {
  const p = pinSchema.parse(raw);
  assert(p.id === snapshot.id && p.name === name && name === snapshot.name && p.origin === origin);
  assert(p.A === p.physicalA && p.A !== p.B && snapshot.reopened === true && snapshot.copies === 1);
  assert(exactSteps(snapshot.steps, "A"));
  return p;
}
function settings(op) {
  assert(["apply", "send"].includes(op));
  const name = read(".private/test-name");
  assert(/^AI TST [A-Z0-9]{4}$/.test(name));
  const dir = join(homedir(), "Library/Application Support/garmin-workout-mcp", `ab-${name.slice(-4)}`);
  const file = (k) => join(dir, k),
    json = (k) => JSON.parse(read(file(k)));
  const p = validatePin(
    json("physical-pin.json"),
    json("snapshot-A.json"),
    JSON.parse(read(".private/site.json")).origin,
    name,
  );
  assert(p.binding === read(file("binding")) && read(file("confirmed-A")).includes("owner-confirmed"));
  assert(
    read(".private/enable-write") === "no" &&
      !existsSync(".private/worker-state") &&
      !existsSync(".private/pin.json"),
  );
  if (op === "send")
    assert(json("apply-complete").revision === p.B && json("apply-complete").status === "saved_verified");
  return { file, json, p };
}

export function evidence(p, op, observation) {
  assert(op === "apply" || op === "send");
  const { binding, id, name, steps, observed } = observation;
  assert(binding === p.binding && id === p.id && name === p.name && exactSteps(steps, "B"));
  assert.equal(observed, op === "apply" ? "reopened_same_id" : "accepted_once");
  return op === "apply" ? "saved_verified" : "send_accepted";
}
async function worker(op) {
  const key = hex.parse(read(0));
  const { file, json, p } = settings(op);
  const post = async (data) => {
    const response = await fetch(`${p.origin}/worker`, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(4500),
    });
    assert(response.ok);
    return response.json();
  };
  const start = Date.now();
  const expected = `${op}-expected`;
  const poll = () => post({ state: "ready", binding: p.A });
  assert.equal((await poll()).job, null);
  console.log("ready");
  while (!existsSync(file(expected))) {
    assert(Date.now() - start < 11000);
    await delay(100);
  }
  const j = validTask((await poll()).job, p);
  const proof = { job_id: j.job_id, lease: j.lease };
  let attempted = false;
  try {
    assert.equal(j.op, op);
    assert.equal(json(expected).job_id, j.job_id);
    assert.deepEqual(settings(op).p, p);
    assert((await post({ ...proof, verify: true })).ok);
    validTask(j, p);
    assert(j.until > Date.now() + 30000);
    save(file(`${op}-attempt`), { job_id: j.job_id, until: j.until, revision: p.B });
    attempted = true;
    console.log("authorized", j.until);
    const report = `${op}-observed`;
    while (!existsSync(file(report))) {
      assert(Date.now() < j.until - 1500);
      await delay(100);
    }
    const receipt = json(report);
    assert.equal(receipt.job_id, j.job_id);
    const status = evidence(p, op, receipt);
    assert((await post({ ...proof, status })).ok);
    console.log("reported");
  } catch {
    await post({ ...proof, status: attempted ? "unknown" : "blocked" }).catch(() => {});
    throw Error("blocked");
  }
}
const sshArgs = ["-o", "StrictHostKeyChecking=yes", "-o", "BatchMode=yes", "hostinger"];
// The one-use client approval goes directly to the OAuth exchange via a pipe.
// Restrict the remote flag to the lifetime of this SSH channel with a second
// independent deadline on the host. Existing refresh grants are never expanded.
const windowCommand = `set -eu; umask 077; cd ~/.garmin-workout-mcp
test -s pin.json && test ! -f disabled && test "$(cat enable-write)" = no || exit 1
exec 8>supervision.lock
flock -n 8
/opt/alt/alt-nodejs24/root/usr/bin/node --no-warnings --input-type=module <<'JS'
import {DatabaseSync} from "node:sqlite";
const db=new DatabaseSync("state.sqlite",{readOnly:true});
const now=Date.now();
if(db.prepare("SELECT 1 FROM oauth_state WHERE expires>? AND kind IN ('access','owner','refresh','code') AND payload LIKE '%training.write%'").get(now))process.exit(1);
if(db.prepare("SELECT 1 FROM queue WHERE expires>? AND ((k IN ('lock','worker') AND value!='null') OR (k LIKE 'job:%' AND json_extract(value,'$.status') NOT IN ('saved_verified','send_accepted','blocked')))").get(now))process.exit(1);
if(!db.prepare("SELECT 1 FROM queue WHERE expires>? AND k='physicalA'").get(now))process.exit(1);
JS
trap 'printf no >enable-write' EXIT
trap 'exit 1' HUP TERM INT
printf yes >enable-write
/opt/alt/alt-nodejs24/root/usr/bin/node --no-warnings authorize.mjs grant workout-local "training.read training.write"
printf '\\n'
read -t 85 end || :
`;
function lines(stream) {
  return createInterface({ input: stream, terminal: false })[Symbol.asyncIterator]();
}
async function next(reader, ms = 8000) {
  const timeout = AbortSignal.timeout(ms);
  return Promise.race([
    reader.next().then((x) => {
      assert(!x.done);
      return x.value;
    }),
    new Promise((_, reject) =>
      timeout.addEventListener("abort", () => reject(Error("timeout")), { once: true }),
    ),
  ]);
}
function status() {
  const { file, json, p } = settings("apply");
  for (const op of ["apply", "send"]) {
    if (existsSync(file(`${op}-complete`))) {
      const completed = json(`${op}-complete`);
      assert(completed.revision === p.B && completed.replaySameJob === true);
      assert.equal(completed.status, op === "apply" ? "saved_verified" : "send_accepted");
      console.log(op, completed.status, "replay verified");
    } else {
      console.log(
        op,
        ["attempt", "expected", "receipt", "observed"].some((k) => existsSync(file(`${op}-${k}`)))
          ? "reconcile before any retry"
          : "not started",
      );
    }
  }
  console.log("Local evidence only. Inspect the watch separately.");
}
async function client(op) {
  const { file, json, p } = settings(op);
  assert.equal(read(file(`current-${op}`)), p.binding);
  for (const suffix of ["attempt", "expected", "observed", "complete"])
    assert(!existsSync(file(`${op}-${suffix}`)));
  assert(process.stdin.isTTY);
  assert(!existsSync(file(`${op}-receipt`)));
  assert(Date.now() - statSync(file(`current-${op}`)).mtimeMs < 120000);
  const handle = spawn("/usr/bin/ssh", [...sshArgs, windowCommand], {
    stdio: ["pipe", "pipe", "ignore"],
    timeout: 95000,
  });
  const closed = new Promise((resolve) => handle.once("close", resolve));
  let session;
  let phase = "gate";
  try {
    const approval = hex.parse(await next(lines(handle.stdout)));
    phase = "oauth";
    session = await connect(p.origin, () => approval, { scope: "training.read training.write" });
    const { rpc } = session;
    await rpc("initialize", init);
    await rpc("notifications/initialized");
    const call = async (name, args = {}) => {
      const r = await rpc("tools/call", { name, arguments: args });
      assert(!r.isError);
      return r.structuredContent;
    };
    phase = "snapshot";
    const state = await call("get_workout");
    assert.equal(state.id, p.id);
    assert.equal(state.name, p.name);
    assert.equal(state.revision, op === "apply" ? p.A : p.B);
    const name = op === "apply" ? "apply_workout_change" : "send_to_device";
    const args = { idempotency_key: random() };
    if (op === "apply") {
      const plan = await call("preview_workout_change", target);
      assert.deepEqual(plan.after, B);
      assert.equal(plan.revision, p.A);
      assert.equal(plan.id, p.id);
      args.plan_id = hex.parse(plan.plan_id);
    } else {
      assert.deepEqual(state.workout, B);
      args.revision = p.B;
    }
    phase = "worker";
    const helper = spawn(".private/supervised-key", [`supervised-${op}`], {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 65000,
    });
    const output = lines(helper.stdout);
    assert.equal(await next(output, 22000), "ready");
    phase = "queue";
    const queued = await call(name, args);
    assert.equal(queued.status, "queued");
    const job_id = hex.parse(queued.job_id);
    save(file(`${op}-expected`), { job_id, args });
    phase = "claim";
    const [ok, until] = (await next(output)).split(" ");
    assert.equal(ok, "authorized");
    assert.equal(Number(until), json(`${op}-attempt`).until);
    console.log(
      "One supervised UI action allowed:",
      op,
      "deadline UTC",
      new Date(Number(until)).toISOString(),
    );
    phase = "receipt";
    console.log("Awaiting the independently inspected UI receipt in private storage.");
    while (!existsSync(file(`${op}-receipt`))) {
      assert(handle.exitCode === null && Date.now() < Number(until) - 2000);
      await delay(100);
    }
    const observation = json(`${op}-receipt`);
    const status = evidence(p, op, observation);
    assert(Date.now() < Number(until) - 1500);
    save(file(`${op}-observed`), { ...observation, job_id });
    phase = "result";
    assert.equal(await next(output), "reported");
    const result = await call("get_job_status", { job_id });
    assert.equal(result.status, status);
    assert.deepEqual(await call(name, args), result);
    const w = await call("get_workout");
    assert(w.id === p.id && w.name === p.name && w.revision === p.B);
    assert.deepEqual(w.workout, B);
    save(file(`${op}-complete`), {
      status,
      revision: p.B,
      replaySameJob: true,
      at: new Date().toISOString(),
    });
    console.log(status, "identical replay and B snapshot verified");
  } catch {
    console.error("Stopped at", phase);
    throw Error();
  } finally {
    try {
      if (session) await session.revoke();
    } finally {
      handle.stdin.end("stop\n");
      assert.equal(await closed, 0);
    }
    console.log("Temporary grant revoked and window closed");
  }
}
if (import.meta.main) {
  const [mode, op] = process.argv.slice(2);
  try {
    if (mode === "status") status();
    else if (mode === "worker") await worker(op);
    else if (mode === "client") await client(op);
    else throw Error();
    process.exit(0);
  } catch {
    console.error("Supervision stopped. Reconcile state before retry.");
    process.exit(1);
  }
}
