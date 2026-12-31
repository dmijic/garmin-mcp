import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Decoder, Stream } from "@garmin/fitsdk";
import { connect, init, random } from "../scripts/probe.mjs";

const dir = mkdtempSync(join(tmpdir(), "plan-test-"));
process.env.GARMIN_HOME = dir;
const flag = (k, v) => writeFileSync(join(dir, k), v, { mode: 0o600 });
const issuer = "https://test.invalid";
flag("config.json", JSON.stringify({ origin: issuer, owner: random().slice(0, 32) }));
const { State, hash } = await import("../dist/auth.js");
const { application } = await import("../dist/app.js");
const { PlanStore, encodePlan, exercises } = await import("../dist/plans.js");
const db = new State(join(dir, "state.sqlite"));
const curl = {
  exercise_id: "curl:46",
  sets: [
    { kg: 5, reps: 10, rest_s: 60 },
    { kg: 5, reps: 10, rest_s: 0 },
  ],
};
const hammer = {
  exercise_id: "curl:16",
  sets: [
    { kg: 6, reps: 8, rest_s: 60 },
    { kg: 7.5, reps: 8, rest_s: 60 },
    { kg: 6, reps: 8, rest_s: 0 },
  ],
};
const draft = { slot: 1, base_revision: 0, blocks: [curl] };
const second = { ...draft, base_revision: 1, blocks: [hammer] };
function decode(bytes) {
  const d = new Decoder(Stream.fromByteArray(bytes));
  assert(d.checkIntegrity());
  const { messages, errors } = d.read();
  assert.deepEqual(errors, []);
  assert.equal(messages.fileIdMesgs[0].type, "workout");
  assert.equal(messages.workoutMesgs[0].subSport, "strengthTraining");
  const rows = messages.workoutStepMesgs;
  assert.equal(rows.length, messages.workoutMesgs[0].numValidSteps);
  return rows;
}
test("Strength FIT round trip, exact IDs, per-set load, missing weight and between-set rest", () => {
  assert(
    exercises({ query: "dumbbell hammer curl", offset: 0 }).matches.some((m) => m.exercise_id === "curl:16"),
  );
  const rows = decode(encodePlan({ ...second, revision: 2, at: Date.now() }));
  assert.deepEqual(
    rows.map((s) => s.exerciseWeight ?? s.durationTime),
    [6, 60, 7.5, 60, 6],
  );
  assert.equal(rows[2].exerciseCategory, "curl");
  assert.equal(rows[2].exerciseName, 16);
  assert.equal(rows[0].durationReps, 8);
  assert.equal(rows[0].weightDisplayUnit, "kilogram");
  const noLoad = decode(
    encodePlan({
      slot: 2,
      revision: 1,
      at: Date.now(),
      blocks: [
        {
          ...curl,
          sets: [
            { reps: 7, kg: null, rest_s: 0 },
            { reps: 8, kg: 0, rest_s: 0 },
          ],
        },
      ],
    }),
  );
  assert.equal(noLoad[0].exerciseWeight, undefined);
  assert.equal(noLoad[1].exerciseWeight, 0);
});
test("Invalid IDs, excessive steps, invalid weight, trailing rest, injection and stale base fail closed", () => {
  const store = new PlanStore(db);
  assert.equal(
    store.preview({ ...draft, blocks: [{ ...curl, exercise_id: "curl:9999" }] }, "x", "x").error,
    "unknown_exercise",
  );
  assert.equal(store.preview({ ...draft, blocks: Array(15).fill(hammer) }, "x", "x").error, "step_limit");
  assert.equal(
    store.preview({ ...draft, blocks: [{ ...curl, sets: curl.sets.slice(0, 1) }] }, "x", "x").error,
    "trailing_rest",
  );
  assert.equal(store.preview(second, "x", "x").error, "grant_expired");
  for (const bad of [
    { ...draft, url: "https://bad.invalid" },
    { ...draft, slot: 0 },
    { ...draft, blocks: [{ ...curl, exercise_id: "run instructions" }] },
    { ...draft, blocks: [{ ...curl, sets: [{ kg: -2, reps: 7, rest_s: 0 }] }] },
  ])
    assert.throws(() => store.preview(bad, "x", "x"));
});
test("OAuth plan scope, real MCP client, transactional replay, revocation, watch pairing, FIT download and global shutdown", async (t) => {
  const app = application(db, "127.0.0.1:41409");
  const server = app.listen(41409, "127.0.0.1");
  t.after(() => server.close());
  const url = "http://127.0.0.1:41409";
  const scope = "training.read training.plans";
  const login = async (permission) =>
    connect(
      url,
      async () => {
        const code = random();
        const client = db.client("workout-local");
        await db.put("owner", code, client.id, Date.now() + 60000, {
          ...db.claims(client),
          scope: permission,
        });
        return code;
      },
      { issuer, scope: permission },
    );
  const admin = (file, op, input = "") =>
    spawnSync(process.execPath, [`scripts/${file}.mjs`, op], { input }).status;
  const pair = () => fetch(`${url}/watch/pair`, { method: "POST" });
  const watch = (path, token) =>
    fetch(`${url}/watch/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await pair()).status, 403);
  await assert.rejects(login(scope), /authorize 400/);
  const read = await login("training.read");
  flag("enable-plans", "yes");
  flag("enable-watch", "yes");
  const renewed = await read.exchange({
    grant_type: "refresh_token",
    refresh_token: read.token.refresh_token,
  });
  assert.equal((await read.rpc("tools/list", {}, renewed.access_token)).tools.length, 15);
  const chat = db.client("workout-chatgpt");
  const limited = random();
  await db.put("access", limited, chat.id, Date.now() + 60000, {
    ...db.claims(chat),
    scope: ["training.read"],
    readVersion: 2,
  });
  const descriptors = (await read.rpc("tools/list", {}, limited)).tools;
  assert.equal(descriptors.length, 19);
  for (const [name, args] of Object.entries({
    get_strength_plan: {},
    find_strength_exercises: { query: "curl" },
    preview_strength_plan: draft,
    save_strength_plan: { ...draft, preview_id: random(), expires_at: Date.now() + 10000 },
  })) {
    assert.deepEqual(
      descriptors.find((t) => t.name === name)._meta.securitySchemes[0].scopes,
      scope.split(" "),
    );
    const blocked = await read.rpc("tools/call", { name, arguments: args }, limited);
    assert.equal(blocked.isError, true);
    assert.equal(blocked.structuredContent, undefined);
    assert.match(
      blocked._meta["mcp/www_authenticate"][0],
      /scope="training.read training.plans", error="insufficient_scope"/,
    );
  }
  assert.equal(db.sql.prepare("select count(*) n from strength_preview").get().n, 0);
  assert.equal(db.sql.prepare("select count(*) n from strength_plan").get().n, 0);
  await assert.rejects(login("training.plans"), /authorize 400/);
  await assert.rejects(login("training.plans training.read training.write"), /authorize 400/);
  const reordered = await connect(
    url,
    async () => {
      const code = random();
      const local = db.client("workout-local");
      await db.put("owner", code, local.id, Date.now() + 60000, { ...db.claims(local), scope });
      return code;
    },
    { issuer, scope: "training.plans training.read" },
  );
  const rotated = await reordered.exchange({
    grant_type: "refresh_token",
    refresh_token: reordered.token.refresh_token,
    scope: "training.plans training.read",
  });
  assert.equal((await reordered.rpc("tools/list", {}, rotated.access_token)).tools.length, 19);
  const client = await login(scope);
  await client.rpc("initialize", init);
  await client.rpc("notifications/initialized");
  const tools = (await client.rpc("tools/list")).tools;
  assert.equal(tools.length, 19);
  assert.deepEqual(
    tools.filter((v) => !v.annotations.readOnlyHint).map((v) => v.name),
    ["save_strength_plan"],
  );
  let access = client.token.access_token;
  const call = async (name, args) =>
    (await client.rpc("tools/call", { name, arguments: args }, access)).structuredContent;
  const preview = async (d) => {
    const x = await call("preview_strength_plan", d);
    assert(x.preview_id);
    return { ...d, preview_id: x.preview_id, expires_at: x.expires_at };
  };
  const save = (x) => call("save_strength_plan", x);
  assert.equal((await call("preview_strength_plan", second)).error, "stale_revision");
  const one = await preview(draft),
    other = await preview(draft);
  assert.equal((await save({ ...one, slot: 2 })).error, "invalid_preview");
  const cross = await reordered.rpc(
    "tools/call",
    { name: "save_strength_plan", arguments: one },
    rotated.access_token,
  );
  assert.equal(cross.structuredContent.error, "invalid_preview");
  const fresh = await client.exchange({
    grant_type: "refresh_token",
    refresh_token: client.token.refresh_token,
  });
  assert.equal(new PlanStore(db).save(one, "workout-local", hash(access)).error, "grant_expired");
  access = fresh.access_token;
  Object.assign(client.token, fresh);
  assert.equal((await save(one)).revision, 1);
  assert.equal((await save(one)).replay, true);
  assert.equal((await save(other)).error, "stale_revision");
  const two = await preview(second);
  assert.equal((await save(two)).revision, 2);
  assert.equal(
    (await call("get_strength_plan", { slot: 1, revision: 1 })).plan.blocks[0].exercise_id,
    "curl:46",
  );
  const r = await pair();
  assert.equal(r.status, 200);
  const { id, token } = await r.json();
  assert.equal((await watch("latest", token)).status, 401);
  assert.equal(admin("watch", "approve", id), 0);
  assert.equal(admin("watch", "approve", id), 1);
  assert.equal((await pair()).status, 403);
  const latest = await watch("latest", token);
  assert.equal(latest.headers.get("cache-control"), "no-store");
  const info = await latest.json();
  assert.equal(info.revision, 2);
  assert.deepEqual(info.guide, [
    [
      exercises({ query: "curl:16", offset: 0 }).matches.find((x) => x.exercise_id === "curl:16").name,
      [
        [8, 60, 60],
        [8, 75, 60],
        [8, 60, 0],
      ],
    ],
  ]);
  assert.ok(JSON.stringify(info).length < 500);
  assert.equal((await watch("latest", client.token.access_token)).status, 401);
  assert.equal((await watch("fit/1/1", token)).status, 409);
  assert.equal((await watch("fit/1/2", client.token.access_token)).status, 401);
  const fit = await watch("fit/1/2", token);
  assert.equal(fit.status, 200);
  assert.equal(decode(new Uint8Array(await fit.arrayBuffer())).length, 5);
  const next = await preview({ ...draft, base_revision: 2 });
  await client.revoke();
  assert.equal(
    new PlanStore(db).save(next, "workout-local", hash(client.token.access_token)).error,
    "grant_expired",
  );
  assert.equal(admin("authorize", "revoke"), 0);
  assert.equal((await watch("latest", token)).status, 401);
  assert.equal(db.sql.prepare("select count(*) n from strength_preview").get().n, 0);
  assert.equal(new PlanStore(db).load(1).revision, 2);
});
