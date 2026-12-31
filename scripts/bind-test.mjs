// Run from the dedicated Node application directory over authenticated owner SSH.
// No HTTP route or generic database command. Never bind an existing workout by name.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export async function bind(input) {
  const { config, privateFile, read } = await import(pathToFileURL(resolve("dist/config.js")));
  const { State, hash } = await import(pathToFileURL(resolve("dist/auth.js")));
  const { Queue, pinSchema, revision, pin } = await import(pathToFileURL(resolve("dist/workout.js")));
  const set = z.strictObject({
    exercise: z.literal("Dumbbell Curl"),
    reps: z.literal(10),
    weight: z.literal(5),
    unit: z.literal("kg"),
  });
  const data = z
    .strictObject({
      origin: z.literal(config.origin),
      binding: z.string().regex(/^[a-f0-9]{64}$/),
      stage: z.enum(["snapshot", "physical"]),
      snapshot: z.strictObject({
        ...pinSchema.pick({ id: true, name: true }).shape,
        at: z.iso.datetime(),
        source: z.literal("connect_ui_snapshot"),
        version: z.literal("A"),
        type: z.literal("strength"),
        label: z.literal("Pregib za biceps s bučicama"),
        steps: z.tuple([set, z.strictObject({ rest_seconds: z.literal(60) }), set]),
        copies: z.literal(1),
        reopened: z.literal(true),
        channel: z.literal("supervised_ui"),
      }),
    })
    .parse(input);
  const { id, name, at } = data.snapshot;
  assert(Date.parse(at) <= Date.now() + 60000);
  assert(existsSync(privateFile("state.sqlite")));
  const db = new State(privateFile("state.sqlite"));
  const q = new Queue(db);
  const p = pinSchema.parse({
    id,
    name,
    account: hash(`account:${data.binding}`),
    device: hash(`device:${data.binding}`),
  });
  const A = revision(p, "A"),
    B = revision(p, "B");
  const ttl = Number.MAX_SAFE_INTEGER - Date.now() - 1000000;
  try {
    return q.atomic(() => {
      assert.equal(read("enable-write"), "no");
      assert(!q.get("lock") && !q.get("applied") && !q.get("worker"));
      assert(!db.sql.prepare("SELECT 1 FROM queue WHERE k LIKE 'job:%'").get());
      const snap = { version: "A", revision: A, at };
      if (data.stage === "snapshot") {
        if (!pin()) {
          assert(!q.get("snapshot") && !q.get("physicalA"));
          writeFileSync(privateFile("pin.json"), JSON.stringify(p), { flag: "wx", mode: 0o600 });
          q.put("snapshot", snap, ttl);
        }
      }
      assert.deepEqual(pin(), p);
      assert.deepEqual(q.get("snapshot"), snap);
      if (data.stage === "physical") {
        assert(!q.get("physicalA") || q.get("physicalA") === A);
        if (!q.get("physicalA")) q.put("physicalA", A, ttl);
      }
      return { id, name, A, B, physicalA: q.get("physicalA") ?? null };
    });
  } finally {
    db.sql.close();
  }
}
if (import.meta.main) {
  try {
    process.stdout.write(JSON.stringify(await bind(JSON.parse(readFileSync(0, "utf8")))));
  } catch {
    console.error("Binding blocked. Inspect private state before resuming.");
    process.exitCode = 1;
  }
}
