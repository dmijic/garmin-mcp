import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bind } from "../scripts/bind-test.mjs";
import { random } from "../scripts/probe.mjs";

const dir = mkdtempSync(join(tmpdir(), "binding-"));
process.env.GARMIN_HOME = dir;
const origin = "https://test.invalid";
writeFileSync(join(dir, "config.json"), JSON.stringify({ origin, owner: random().slice(0, 32) }));
writeFileSync(join(dir, "enable-write"), "no");
writeFileSync(join(dir, "state.sqlite"), "");
const step = { exercise: "Dumbbell Curl", reps: 10, weight: 5, unit: "kg" };
const snapshot = {
  id: "123",
  name: "AI TST XXXX",
  at: new Date().toISOString(),
  source: "connect_ui_snapshot",
  version: "A",
  type: "strength",
  label: "Pregib za biceps s bučicama",
  steps: [step, { rest_seconds: 60 }, step],
  copies: 1,
  reopened: true,
  channel: "supervised_ui",
};
const data = { origin, binding: random(), stage: "snapshot", snapshot };
test("Supervised bootstrap cannot replace an ID, infer receipt, accept duplicates or cross a revision", async () => {
  await assert.rejects(bind({ ...data, stage: "physical" }));
  for (const diff of [
    { copies: 2 },
    { reopened: false },
    { steps: [step, step] },
    { id: "../0" },
    { steps: [{ ...step, weight: 6 }, { rest_seconds: 60 }, step] },
  ])
    await assert.rejects(bind({ ...data, snapshot: { ...snapshot, ...diff } }));
  const a = await bind(data);
  assert.equal(a.physicalA, null);
  assert.deepEqual(await bind(data), a);
  await assert.rejects(bind({ ...data, binding: random() }));
  await assert.rejects(bind({ ...data, snapshot: { ...snapshot, id: "234" } }));
  assert.equal((await bind({ ...data, stage: "physical" })).physicalA, a.A);
  const { State } = await import("../dist/auth.js");
  const { Queue } = await import("../dist/workout.js");
  const db = new State(join(dir, "state.sqlite"));
  const q = new Queue(db);
  assert.equal(q.workout().revision, a.A);
  q.put("applied", a.B);
  await assert.rejects(bind(data));
  db.sql.close();
});
test("Separate operator evidence requires physical A, matching binding and exact B before a send", async () => {
  const { validatePin, evidence } = await import("../scripts/supervised.mjs");
  const A = random(),
    B = random();
  const raw = { id: snapshot.id, name: snapshot.name, binding: data.binding, origin, A, B, physicalA: A };
  const pin = validatePin(raw, snapshot, origin, snapshot.name);
  for (const diff of [
    { origin: "https://other.invalid" },
    { id: "456" },
    { name: "AI TST YYYY" },
    { physicalA: null },
    { physicalA: B },
    { B: A },
  ])
    assert.throws(() => validatePin({ ...raw, ...diff }, snapshot, origin, snapshot.name));
  const curl = { exercise: "Hammer Curl", reps: 8, weight: 6, unit: "kg" },
    rest = { rest_seconds: 60 };
  const steps = [curl, rest, curl, rest, curl];
  const result = { id: pin.id, name: pin.name, binding: pin.binding, steps, observed: "reopened_same_id" };
  assert.equal(evidence(pin, "apply", result), "saved_verified");
  assert.throws(() => evidence(pin, "send", result));
  assert.equal(evidence(pin, "send", { ...result, observed: "accepted_once" }), "send_accepted");
  for (const diff of [
    { binding: random() },
    { id: "124" },
    { name: "other" },
    { steps: [curl, rest, curl] },
    { steps: [{ ...curl, weight: 5 }, ...steps.slice(1)] },
    { steps: [...steps, rest] },
    { observed: "accepted_once" },
  ])
    assert.throws(() => evidence(pin, "apply", { ...result, ...diff }));
});
