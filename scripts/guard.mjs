import { z } from "zod";

const hex = z.string().regex(/^[a-f0-9]{64}$/);
const task = z.strictObject({
  job_id: hex,
  lease: hex,
  op: z.enum(["apply", "send"]),
  until: z.number().int(),
  from: hex,
  to: hex,
});
export function validTask(input, local) {
  const j = task.parse(input);
  if (
    local.physicalA !== local.A ||
    j.until <= Date.now() ||
    j.until > Date.now() + 45000 ||
    j.to !== local.B ||
    j.from !== (j.op === "send" ? local.B : local.A) ||
    local.A === local.B
  )
    throw Error("blocked");
  return j;
}
export function normalizeKg(amount, unit) {
  if (!Number.isFinite(amount) || amount <= 0 || !["kg", "lb"].includes(unit)) throw Error("units");
  return unit === "lb" ? amount * 0.45359237 : amount;
}
export function flatten(block, depth = 0) {
  if (depth > 3 || !Array.isArray(block) || !block.length || block.length > 6) throw Error("invalid block");
  const out = [];
  for (const step of block) {
    if ("repeat" in step) {
      if (
        Object.keys(step).length !== 2 ||
        !Number.isInteger(step.repeat) ||
        step.repeat < 1 ||
        step.repeat > 3
      )
        throw Error("repeat");
      const nested = flatten(step.steps, depth + 1);
      for (let n = 0; n < step.repeat; n++) out.push(...nested);
    } else out.push(step);
    if (out.length > 5) throw Error("too many steps");
  }
  return out;
}
export function exactSteps(block, version) {
  const a = version === "A";
  if (!a && version !== "B") return false;
  const steps = flatten(block);
  return (
    steps.length === (a ? 3 : 5) &&
    steps.every((s, i) =>
      i % 2 === 1
        ? s.rest_seconds === 60 && Object.keys(s).length === 1
        : Object.keys(s).length === 4 &&
          s.exercise === (a ? "Dumbbell Curl" : "Hammer Curl") &&
          s.unit === "kg" &&
          s.weight === (a ? 5 : 6) &&
          s.reps === (a ? 10 : 8),
    )
  );
}
