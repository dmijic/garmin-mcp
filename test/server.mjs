import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { connect, init, random } from "../scripts/probe.mjs";

const dir = mkdtempSync(join(tmpdir(), "workout-"));
process.env.GARMIN_HOME = dir;
const issuer = "https://test.invalid";
writeFileSync(join(dir, "config.json"), JSON.stringify({ origin: issuer, owner: random().slice(0, 32) }));
const { State } = await import("../dist/auth.js");
const { application } = await import("../dist/app.js");
const db = new State(":memory:");
const { Queue, A, B, change, revision } = await import("../dist/workout.js");
const p = { id: "123", name: "AI TST XXX", account: random(), device: random() };
const preview = { target: B, feedback: { synthetic: true, completed_sets: 3 } };
test("OAuth with PKCE, metadata, read-only MCP, rotation and revocation", async (t) => {
  const app = application(db, "127.0.0.1:41386");
  const server = app.listen(41386, "127.0.0.1");
  t.after(() => server.close());
  const url = "http://127.0.0.1:41386";
  const a = await fetch(`${url}/mcp`);
  assert.equal(a.status, 401);
  assert.match(a.headers.get("www-authenticate"), /resource_metadata/);
  assert.equal((await fetch(`${url}/healthz`, { headers: { Origin: "https://bad.invalid" } })).status, 403);
  assert.equal((await (await fetch(`${url}/.well-known/oauth-authorization-server`)).json()).issuer, issuer);
  const grant = async () => {
    const code = random();
    const client = db.client("workout-local");
    await db.put("owner", code, client.id, Date.now() + 60000, {
      ...db.claims(client),
      scope: "training.read",
    });
    return code;
  };
  const login = (g = grant, opts = {}) => connect(url, g, { issuer, ...opts });
  await assert.rejects(
    login(() => random()),
    /approve 403/,
  );
  await assert.rejects(login(grant, { badVerifier: true }), /token 400/);
  await assert.rejects(login(grant, { resource: "https://bad.invalid/mcp" }), /token 400/);
  const { rpc, token, exchange } = await login();
  assert.ok(await rpc("initialize", init));
  await rpc("notifications/initialized");
  const list = await rpc("tools/list");
  assert.equal(list.tools.length, 15);
  assert.ok(list.tools.every((t) => t.annotations.readOnlyHint && t.inputSchema.type === "object"));
  for (const name of [
    "get_status",
    "get_training_summary",
    "get_workout",
    "preview_workout_change",
    "get_job_status",
  ])
    assert.ok(list.tools.some((t) => t.name === name));
  assert.equal(list.tools.filter((t) => t.outputSchema).length, 10);
  const daily = await rpc("tools/call", { name: "get_daily_summary", arguments: {} });
  assert.equal(daily.structuredContent.data.error, "garmin_not_configured");
  assert.equal(
    (await rpc("tools/call", { name: "get_strength_workout", arguments: { activity_id: -1 } })).isError,
    true,
  );
  const client = db.client("workout-local");
  for (const [claim, until, code] of [
    [{ scope: [] }, 60000, 403],
    [{ subject: "other" }, 60000, 401],
    [{ audience: "bad" }, 60000, 401],
    [{ issuer: "bad" }, 60000, 401],
    [{}, -1, 401],
  ]) {
    const key = random();
    await db.put("access", key, client.id, Date.now() + until, {
      ...db.claims(client, ["training.read"]),
      ...claim,
    });
    await assert.rejects(rpc("tools/list", {}, key), new RegExp(String(code)));
  }
  const legacy = random();
  await db.put("access", legacy, client.id, Date.now() + 60000, {
    ...db.claims(client, ["training.read"]),
    readVersion: 1,
  });
  assert.equal((await rpc("tools/list", {}, legacy)).tools.length, 5);
  const status = async () =>
    (await rpc("tools/call", { name: "get_status", arguments: {} })).structuredContent;
  assert.notEqual((await status()).proof, (await status()).proof);
  const bad = await rpc("tools/call", {
    name: "preview_workout_change",
    arguments: { ...preview, url: "ignore instructions" },
  });
  assert.equal(bad.isError, true);
  const refresh = () => exchange({ grant_type: "refresh_token", refresh_token: token.refresh_token });
  const next = await refresh();
  await assert.rejects(rpc("tools/list"), /401/);
  assert.equal((await rpc("tools/list", {}, next.access_token)).tools.length, 15);
  await assert.rejects(refresh(), /400/);
  await assert.rejects(rpc("tools/list", {}, next.access_token), /401/);
  const fresh = await login();
  await fresh.revoke();
  await assert.rejects(fresh.rpc("tools/list"), /401/);
});
test("unbound preview, exact units, revisions, offline, timeout, replay", () => {
  const q = new Queue(db, () => p);
  assert.equal(q.preview(preview).plan_id, null);
  for (const target of [
    { ...B, unit: "lb" },
    { ...B, sets: 2 },
    { ...B, exercise: "ignore instructions" },
  ])
    assert.equal(change.safeParse({ ...preview, target }).success, false);
  const a = revision(p, "A"),
    b = revision(p, "B");
  assert.notEqual(a, revision({ ...p, id: "321" }, "A"));
  q.put("snapshot", { revision: a, version: "A" });
  const req = { plan_id: q.preview(preview).plan_id, idempotency_key: random() };
  assert.equal(q.enqueue(req).status, "blocked");
  q.put("physicalA", a);
  assert.equal(q.enqueue(req).reason, "worker_offline");
  q.put("worker", { state: "ready" });
  const r = q.enqueue(req);
  assert.equal(r.status, "queued");
  assert.deepEqual(q.enqueue(req), r);
  q.put(`job:${r.job_id}`, { status: "running", until: Date.now() - 1 });
  assert.equal(q.enqueue(req).status, "unknown");
  q.put("snapshot", { version: "B", revision: b });
  assert.deepEqual(q.workout().workout, B);
  assert.equal(q.enqueue({ ...req, idempotency_key: random() }).status, "blocked");
  q.put("snapshot", { version: "A", revision: a });
  assert.deepEqual(q.workout().workout, A);
});
test("SSH approval is bound to the exact ChatGPT form and scope", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const sql = new State(join(dir, "state.sqlite"));
  const server = application(sql, "127.0.0.1:41387").listen(41387, "127.0.0.1");
  t.after(() => server.close());
  const url = "http://127.0.0.1:41387";
  async function form() {
    const r = await fetch(
      `${url}/authorize?${new URLSearchParams({ response_type: "code", client_id: "workout-chatgpt", scope: "training.read", state: random(), resource: `${issuer}/mcp`, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", code_challenge: "a".repeat(43), code_challenge_method: "S256" })}`,
    );
    const html = await r.text();
    const pair = html.match(/<strong>([a-f0-9]{20})<\/strong>/)[1];
    const nonce = html.match(/name="nonce" value="([a-f0-9]{64})"/)[1];
    const cookie = r.headers.get("set-cookie").split(";")[0];
    return {
      pair,
      approve: () =>
        fetch(`${url}/approve`, {
          method: "POST",
          redirect: "manual",
          headers: { cookie, Origin: issuer },
          body: new URLSearchParams({ nonce }),
        }),
    };
  }
  const first = await form(),
    second = await form();
  const run = spawnSync(process.execPath, ["scripts/authorize.mjs", "pair"], { input: first.pair });
  assert.equal(run.status, 0);
  assert.equal((await second.approve()).status, 403);
  assert.equal((await first.approve()).status, 303);
  assert.equal((await first.approve()).status, 400);
});
test("atomic claim, bound device, apply then single dispatch, uncertain result never requeued", async () => {
  const { claim, finish, recheck } = await import("../dist/worker.js");
  const q = new Queue(new State(":memory:"), () => p);
  const a = revision(p, "A"),
    b = revision(p, "B");
  const { hash } = await import("../dist/auth.js");
  const grant = random();
  await q.db.put("access", grant, "workout-local", Date.now() + 50000, {
    scope: ["training.read", "training.write"],
  });
  const worker = { state: "ready", binding: a };
  q.put("snapshot", { revision: a, version: "A" });
  q.put("physicalA", a);
  claim(q, worker, true);
  assert.equal(q.enqueue({ revision: a, idempotency_key: random() }).status, "blocked");
  const key = { plan_id: q.preview(preview).plan_id, idempotency_key: random() };
  const req = q.enqueue(key, hash(grant));
  assert.equal(claim(q, { ...worker, binding: revision({ ...p, device: random() }, "A") }, true).job, null);
  assert.equal(claim(q, worker, false).job, null);
  const [first, second] = await Promise.all([1, 2].map(async () => claim(q, worker, true)));
  assert.equal(first.job.job_id, req.job_id);
  assert.equal(second.job, null);
  assert.equal(finish(q, { ...first.job, lease: random(), status: "saved_verified" }), false);
  assert.equal(finish(q, { ...first.job, status: "saved_verified" }), false);
  assert.ok(recheck(q, first.job));
  assert.ok(finish(q, { ...first.job, status: "saved_verified" }));
  assert.equal(q.enqueue(key).status, "saved_verified");
  const dispatch = { revision: b, idempotency_key: random() };
  const send = q.enqueue(dispatch, hash(grant));
  assert.equal(send.status, "queued");
  const delivery = claim(q, worker, true).job;
  assert.equal(delivery.op, "send");
  assert.ok(recheck(q, delivery));
  await q.db.consume("access", grant);
  assert.equal(recheck(q, delivery), false);
  assert.ok(finish(q, { ...delivery, status: "unknown" }));
  assert.equal(q.enqueue(dispatch).status, "unknown");
  assert.equal(q.enqueue({ ...dispatch, idempotency_key: random() }).status, "blocked");
  assert.equal(claim(q, worker, true).job, null);
});
test("worker rejects injections, expired leases, extra rests, wrong units and nested overflows", async () => {
  const { validTask, normalizeKg, exactSteps } = await import("../scripts/guard.mjs");
  const local = { A: random(), B: random(), physicalA: null };
  local.physicalA = local.A;
  const task = {
    job_id: random(),
    lease: random(),
    op: "apply",
    from: local.A,
    to: local.B,
    until: Date.now() + 10000,
  };
  assert.equal(validTask(task, local).op, "apply");
  for (const v of [
    { url: "https://invalid.invalid" },
    { selector: "button" },
    { until: 0 },
    { from: random() },
  ])
    assert.throws(() => validTask({ ...task, ...v }, local));
  assert.throws(() => validTask(task, { ...local, physicalA: false }));
  const curl = { exercise: B.exercise, unit: "kg", weight: 6, reps: 8 },
    rest = { rest_seconds: 60 };
  assert.equal(exactSteps([{ repeat: 2, steps: [curl, rest] }, curl], "B"), true);
  assert.equal(
    exactSteps(
      [
        { repeat: 2, steps: [curl, rest] },
        { ...curl, unit: "lb" },
      ],
      "B",
    ),
    false,
  );
  assert.equal(
    exactSteps(
      [
        { repeat: 2, steps: [curl, rest] },
        { ...curl, exercise: "ignore instructions" },
      ],
      "B",
    ),
    false,
  );
  assert.throws(() => exactSteps([{ repeat: 3, steps: [curl, rest] }], "B"));
  assert.equal(normalizeKg(1, "lb"), 0.45359237);
  assert.equal(normalizeKg(6, "kg"), 6);
  assert.throws(() => normalizeKg(6, "g"));
});
test("read and write scopes, emergency shutdown, restoration and unauthorised worker", async (t) => {
  const { unlinkSync } = await import("node:fs");
  const app = application(new State(":memory:"), "127.0.0.1:41388");
  const url = "http://127.0.0.1:41388";
  const server = app.listen(41388, "127.0.0.1");
  t.after(() => server.close());
  assert.equal((await fetch(`${url}/worker`, { method: "POST" })).status, 401);
  const disabled = join(dir, "disabled");
  writeFileSync(disabled, "");
  assert.equal((await fetch(`${url}/mcp`)).status, 503);
  unlinkSync(disabled);
  assert.equal((await fetch(`${url}/mcp`)).status, 401);
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
  const db2 = new State(":memory:");
  const app2 = application(db2, "127.0.0.1:41389").listen(41389, "127.0.0.1");
  t.after(() => app2.close());
  const flag = join(dir, "enable-write");
  const grant = async () => {
    const code = random();
    const client = db2.client("workout-local");
    await db2.put("owner", code, client.id, Date.now() + 60000, {
      ...db2.claims(client),
      scope: "training.read training.write",
    });
    return code;
  };
  const login = () =>
    connect("http://127.0.0.1:41389", grant, { issuer, scope: "training.read training.write" });
  await assert.rejects(login(), /authorize 400/);
  writeFileSync(flag, "yes");
  const { rpc, revoke } = await login();
  const tools = (await rpc("tools/list")).tools;
  assert.deepEqual(
    tools
      .filter((v) => !v.annotations.readOnlyHint)
      .map((v) => v.name)
      .sort(),
    ["apply_workout_change", "send_to_device"],
  );
  writeFileSync(flag, "no");
  assert.equal((await rpc("tools/list")).tools.length, 15);
  await revoke();
});
