import { existsSync } from "node:fs";
import { Encoder, type FileIdMesg, Profile, type WorkoutMesg, type WorkoutStepMesg } from "@garmin/fitsdk";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { hash, issuer, owner, plans, plansEnabled, random, resource, type State, scope } from "./auth.js";
import { privateFile } from "./config.js";
import { identify } from "./fit.js";

const types = Profile.types as unknown as Record<string, Record<string, string>>;
const catalogue = new Map<string, { name: string; category: number; code: number }>();
for (const [categoryId, category] of Object.entries(types.exerciseCategory)) {
  if (["unknown", "custom"].includes(category)) continue;
  for (const key of Object.keys(types[`${category}ExerciseName`] ?? {})) {
    const row = identify({ category, categorySubtype: Number(key) });
    if (row.exercise_id && row.exercise_name && row.official_name !== "unknown")
      catalogue.set(row.exercise_id, {
        name: row.exercise_name,
        category: Number(categoryId),
        code: Number(key),
      });
  }
}
const slot = z.number().int().min(1).max(12);
const revision = z.number().int().min(0).max(1000000);
const series = z.strictObject({
  reps: z.number().int().min(1).max(100),
  kg: z.number().min(0).max(453.5).multipleOf(0.1).nullable(),
  rest_s: z.number().int().min(0).max(900),
});
const block = z.strictObject({
  exercise_id: z
    .string()
    .regex(/^[A-Za-z0-9]+:[0-9]{1,5}$/)
    .max(64),
  sets: z.array(series).min(1).max(10),
});
const body = z.array(block).min(1).max(16);
const input = z.strictObject({ slot, base_revision: revision, blocks: body });
type Draft = z.infer<typeof input>;
type Plan = { slot: number; revision: number; blocks: Draft["blocks"]; at: number };
const get = z.strictObject({ slot: slot.optional(), revision: revision.optional() });
const confirm = z.strictObject({
  ...input.shape,
  preview_id: z.string().regex(/^[0-9a-f]{64}$/),
  expires_at: z.number().int().positive(),
});
const search = z.strictObject({
  query: z.string().trim().min(2).max(64),
  offset: z.number().int().min(0).max(5000).default(0),
});
export function exercises(q: z.infer<typeof search>) {
  const words = q.query.toLowerCase().split(/\s+/);
  const all = [...catalogue].filter(([id, m]) =>
    words.every((w) => `${id} ${m.name}`.toLowerCase().includes(w)),
  );
  return {
    matches: all.slice(q.offset, q.offset + 12).map(([exercise_id, m]) => ({ exercise_id, name: m.name })),
    next_offset: all.length > q.offset + 12 ? q.offset + 12 : null,
  };
}
function problem(blocks: Draft["blocks"]) {
  if (blocks.some((b) => !catalogue.has(b.exercise_id))) return "unknown_exercise";
  if (blocks.at(-1)?.sets.at(-1)?.rest_s !== 0) return "trailing_rest";
  if (blocks.reduce((n, b) => n + b.sets.reduce((i, s) => i + 1 + Number(s.rest_s > 0), 0), 0) > 50)
    return "step_limit";
}
export function encodePlan(plan: Plan) {
  const blocks = body.parse(plan.blocks);
  if (problem(blocks)) throw Error("invalid_plan");
  const enc = new Encoder(),
    m = Profile.MesgNum;
  const steps = blocks.flatMap((b) => {
    const ex = catalogue.get(b.exercise_id);
    if (!ex) throw Error("unknown");
    return b.sets.map((set) => ({ set, ex }));
  });
  const write = (num: number, message: FileIdMesg | WorkoutMesg | WorkoutStepMesg) =>
    enc.onMesg(num, message);
  const name = watchName(plan);
  write(m.FILE_ID, {
    type: "workout",
    manufacturer: "development",
    product: 1,
    serialNumber: plan.slot,
    timeCreated: new Date(plan.at),
  });
  write(m.WORKOUT, {
    sport: "fitnessEquipment",
    subSport: "strengthTraining",
    wktName: name,
    numValidSteps: steps.length + steps.filter((s) => s.set.rest_s > 0).length,
  });
  let i = 0;
  for (const { set, ex } of steps) {
    write(m.WORKOUT_STEP, {
      messageIndex: i++,
      durationType: "reps",
      durationValue: set.reps,
      targetType: "open",
      targetValue: 0,
      intensity: "active",
      exerciseCategory: ex.category,
      exerciseName: ex.code,
      ...(set.kg === null ? {} : { exerciseWeight: set.kg, weightDisplayUnit: "kilogram" }),
    });
    if (set.rest_s)
      write(m.WORKOUT_STEP, {
        messageIndex: i++,
        durationType: "time",
        durationValue: set.rest_s * 1000,
        targetType: "open",
        targetValue: 0,
        intensity: "rest",
      });
  }
  return Buffer.from(enc.close());
}
export function watchName(p: Plan) {
  return `GM${p.slot} v${p.revision}`;
}
// Compact, bounded representation for small Connect IQ heaps. Labels only come from the FIT profile.
export function watchGuide(p: Plan) {
  return p.blocks.map((block) => {
    const exercise = catalogue.get(block.exercise_id);
    if (!exercise) throw Error("unknown_exercise");
    return [
      exercise.name,
      block.sets.map((s) => [s.reps, s.kg === null ? null : Math.round(s.kg * 10), s.rest_s]),
    ];
  });
}
const display = (p: Plan) => ({
  ...p,
  name: watchName(p),
  blocks: p.blocks.map((b) => ({ ...b, name: catalogue.get(b.exercise_id)?.name })),
});
export class PlanStore {
  constructor(readonly db: State) {
    db.sql.exec(
      "CREATE TABLE IF NOT EXISTS strength_preview(id TEXT PRIMARY KEY, digest TEXT, expires INTEGER)",
    );
    db.sql.exec(
      "CREATE TABLE IF NOT EXISTS strength_plan(owner TEXT,slot INTEGER,rev INTEGER,at INTEGER,body TEXT,preview TEXT,PRIMARY KEY(owner,slot,rev))",
    );
  }
  load(n?: number, rev?: number): Plan | null {
    const r = this.db.sql
      .prepare(
        "SELECT slot,rev,at,body FROM strength_plan WHERE owner=? AND (? IS NULL OR slot=?) AND (? IS NULL OR rev=?) ORDER BY rowid DESC LIMIT 1",
      )
      .get(owner, n ?? null, n ?? null, rev ?? null, rev ?? null);
    if (!r) return null;
    return {
      slot: Number(r.slot),
      revision: Number(r.rev),
      at: Number(r.at),
      blocks: body.parse(JSON.parse(String(r.body))),
    };
  }
  get(q: z.infer<typeof get>) {
    if (!q.slot) {
      if (q.revision !== undefined) return { error: "slot_required" };
      return {
        active_slot: this.load()?.slot ?? null,
        plans: this.db.sql
          .prepare(
            "SELECT slot,MAX(rev) revision FROM strength_plan WHERE owner=? GROUP BY slot ORDER BY slot",
          )
          .all(owner),
      };
    }
    const p = this.load(q.slot, q.revision);
    return p ? { source: "private_plan", plan: display(p) } : { error: "not_found" };
  }
  // Access tokens rotate between tool calls. The issuing authorization family remains stable.
  private binding(client: string, grant: string) {
    const current = this.db.sql
      .prepare(
        "SELECT payload,partner FROM oauth_state WHERE kind='access' AND client=? AND digest=? AND expires>?",
      )
      .get(client, grant, Date.now());
    if (!current || !plansEnabled() || existsSync(privateFile("disabled"))) return { error: "grant_expired" };
    const auth = JSON.parse(String(current.payload));
    if (
      typeof current.partner !== "string" ||
      !/^[0-9a-f]{64}$/.test(current.partner) ||
      auth.subject !== owner ||
      auth.issuer !== issuer ||
      auth.audience !== resource ||
      auth.redirect !== this.db.client(client)?.redirectUris[0] ||
      auth.readVersion !== 2 ||
      auth.scope.join(" ") !== `${scope} ${plans}`
    )
      return { error: "grant_invalid" };
    return { family: hash(JSON.stringify([client, current.partner])) };
  }
  preview(request: Draft, client: string, grant: string) {
    const d = input.parse(request);
    const error = problem(d.blocks);
    if (error) return { error };
    const binding = this.binding(client, grant);
    if ("error" in binding) return binding;
    const old = this.load(d.slot);
    if ((old?.revision ?? 0) !== d.base_revision) return { error: "stale_revision" };
    if (JSON.stringify(old?.blocks) === JSON.stringify(d.blocks) && this.load()?.slot === d.slot)
      return { error: "unchanged" };
    const expires_at = Date.now() + 180000;
    const preview_id = random();
    const db = this.db.sql;
    db.prepare("DELETE FROM strength_preview WHERE expires<=?").run(Date.now());
    db.prepare("INSERT INTO strength_preview VALUES(?,?,?)").run(
      preview_id,
      hash(JSON.stringify([owner, binding.family, d, expires_at])),
      expires_at,
    );
    return {
      before: old ? display(old) : null,
      after: d.blocks.map((b) => ({ ...b, name: catalogue.get(b.exercise_id)?.name })),
      expires_at,
      preview_id,
      destination: "private_watch_plan",
    };
  }
  save(q: z.infer<typeof confirm>, client: string, grant: string) {
    const { preview_id, expires_at, ...d } = confirm.parse(q);
    if (!plansEnabled()) return { error: "invalid_preview" };
    const sql = this.db.sql;
    sql.exec("BEGIN IMMEDIATE");
    try {
      const run = () => {
        const binding = this.binding(client, grant);
        if ("error" in binding) return binding;
        const digest = hash(JSON.stringify([owner, binding.family, d, expires_at]));
        const replayId = hash(JSON.stringify([preview_id, digest]));
        const previous = sql
          .prepare("SELECT rev FROM strength_plan WHERE owner=? AND slot=? AND preview=?")
          .get(owner, d.slot, replayId);
        if (previous) return { status: "saved", slot: d.slot, revision: Number(previous.rev), replay: true };
        if (expires_at <= Date.now() || expires_at > Date.now() + 180000) return { error: "expired_preview" };
        if (
          !sql
            .prepare("SELECT 1 FROM strength_preview WHERE id=? AND digest=? AND expires>?")
            .get(preview_id, digest, Date.now())
        )
          return { error: "invalid_preview" };
        if ((this.load(d.slot)?.revision ?? 0) !== d.base_revision) return { error: "stale_revision" };
        sql.prepare("DELETE FROM strength_preview WHERE id=?").run(preview_id);
        const next = { slot: d.slot, revision: d.base_revision + 1, blocks: d.blocks, at: Date.now() };
        encodePlan(next);
        sql
          .prepare("INSERT INTO strength_plan VALUES(?,?,?,?,?,?)")
          .run(owner, next.slot, next.revision, next.at, JSON.stringify(next.blocks), replayId);
        return { status: "saved", slot: d.slot, revision: next.revision, replay: false };
      };
      const result = run();
      sql.exec("COMMIT");
      return result;
    } catch (e) {
      sql.exec("ROLLBACK");
      throw e;
    }
  }
}
export function registerPlans(
  server: McpServer,
  storage: PlanStore | undefined,
  client: string,
  grant: string,
) {
  const base = {
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { securitySchemes: [{ type: "oauth2", scopes: [scope, plans] }] },
  };
  function result(call: (store: PlanStore) => object) {
    // A read-only ChatGPT grant can discover the descriptors, never execute a plan operation.
    if (!storage)
      return {
        isError: true,
        content: [{ type: "text" as const, text: "Separate authorization for private plans required." }],
        _meta: {
          "mcp/www_authenticate": [
            `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp", scope="${scope} ${plans}", error="insufficient_scope", error_description="Authorize private strength plans"`,
          ],
        },
      };
    let data: Record<string, unknown>;
    try {
      data = plansEnabled() ? { ...call(storage) } : { error: "plans_disabled" };
    } catch {
      data = { error: "plan_unavailable" };
    }
    return {
      isError: "error" in data,
      structuredContent: data,
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
    };
  }
  server.registerTool(
    "find_strength_exercises",
    {
      ...base,
      description: "Find official FIT exercise IDs by English words or exact ID. Ask if ambiguous.",
      inputSchema: search,
    },
    (v) => result(() => exercises(v)),
  );
  server.registerTool(
    "get_strength_plan",
    {
      ...base,
      description:
        "Private plans only. Omit slot to list. Supply slot and optional revision for ordered sets in kg, seconds and UTC milliseconds.",
      inputSchema: get,
    },
    (v) => result((store) => store.get(v)),
  );
  server.registerTool(
    "preview_strength_plan",
    {
      ...base,
      description:
        "Preview full private plan. Read current slot first, preserve unrelated blocks. New slot uses revision 0. kg null means unspecified. Rest follows each set, last rest 0. Max 50 steps including rests. Show diff for approval.",
      inputSchema: input,
    },
    (v) => result((store) => store.preview(v, client, grant)),
  );
  server.registerTool(
    "save_strength_plan",
    {
      ...base,
      annotations: { ...base.annotations, readOnlyHint: false, destructiveHint: true },
      description:
        "After explicit approval save the exact preview as the active private watch plan. Reuse unchanged input, preview_id and expires_at. Does not edit Garmin Connect or prove delivery.",
      inputSchema: confirm,
    },
    (v) => result((store) => store.save(v, client, grant)),
  );
}
