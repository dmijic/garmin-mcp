import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
export const challenge = (v) => createHash("sha256").update(v).digest("base64url");
export const random = () => randomBytes(32).toString("hex");
export async function connect(base, grant, options = {}) {
  const client_id = "workout-local",
    redirect_uri = "http://127.0.0.1:49186/callback",
    resource = `${options.issuer ?? base}/mcp`;
  const state = random(),
    code_verifier = random(),
    headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri,
    resource: `${options.issuer ?? base}/mcp`,
    scope: options.scope || "training.read",
    state,
    code_challenge: challenge(code_verifier),
    code_challenge_method: "S256",
  });
  const call = (path, init) =>
    fetch(base + path, { signal: AbortSignal.timeout(26000), redirect: "manual", ...init });
  const auth = await call(`/authorize?${query}`);
  if (auth.status !== 200) throw Error(`authorize ${auth.status}`);
  const nonce = (await auth.text()).match(/name="nonce" value="([a-f0-9]{64})"/)?.[1];
  const cookie = auth.headers
    .getSetCookie()
    .find((s) => s.startsWith("__Host-consent="))
    ?.split(";")[0];
  if (!cookie || !nonce) throw Error("consent");
  const accept = await call("/approve", {
    method: "POST",
    headers: { ...headers, cookie, Origin: options.issuer ?? base },
    body: new URLSearchParams({ nonce, key: await grant() }),
  });
  if (accept.status !== 303) throw Error(`approve ${accept.status}`);
  const loc = new URL(accept.headers.get("location"));
  if (
    loc.origin + loc.pathname !== redirect_uri ||
    loc.searchParams.get("state") !== state ||
    loc.searchParams.get("iss") !== (options.issuer ?? base)
  )
    throw Error("issuer");
  const exchange = async (data) => {
    const r = await call("/token", {
      method: "POST",
      headers,
      body: new URLSearchParams({ client_id, resource, ...data }),
    });
    if (!r.ok) throw Error(`token ${r.status}`);
    return r.json();
  };
  const token = await exchange({
    grant_type: "authorization_code",
    code: loc.searchParams.get("code"),
    redirect_uri,
    code_verifier: options.badVerifier ? random() : code_verifier,
    resource: options.resource ?? resource,
  });
  const rpc = async (method, params = {}, access = token.access_token) => {
    const r = await call("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: method.startsWith("notifications/") ? undefined : 1,
        method,
        params,
      }),
    });
    if (!r.ok) throw Error(`mcp ${r.status}`);
    if (r.status === 202) return true;
    const j = await r.json();
    if (j.error) throw Error(`rpc ${j.error.code}`);
    return j.result;
  };
  const revoke = async () => {
    const r = await call("/revoke", {
      method: "POST",
      headers,
      body: new URLSearchParams({ client_id, token: token.access_token }),
    });
    if (!r.ok) throw Error("revoke");
  };
  return { token, rpc, revoke, exchange };
}
export const init = {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "workout-probe", version: "0.1.0" },
};
export function remote(op, input = "") {
  const command =
    "/opt/alt/alt-nodejs24/root/usr/bin/node --no-warnings ~/.garmin-workout-mcp/authorize.mjs ";
  if (
    !["grant workout-local training.read", "grant workout-chatgpt training.read", "proof", "revoke"].includes(
      op,
    )
  )
    throw Error("operation");
  const r = spawnSync(
    "ssh",
    [
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      process.env.SSH_ALIAS || "hostinger",
      command + op,
    ],
    { input, encoding: "utf8", timeout: 12000 },
  );
  if (r.status !== 0) throw Error("control");
  return r.stdout;
}
async function probe() {
  const base = JSON.parse(readFileSync(".private/site.json", "utf8")).origin;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(base)) throw Error("base");
  const { rpc, revoke } = await connect(base, () => remote("grant workout-local training.read"));
  try {
    await rpc("initialize", init);
    await rpc("notifications/initialized");
    const list = await rpc("tools/list");
    if (
      list.tools.length !== 15 ||
      list.tools
        .map((t) => t.name)
        .filter((n) =>
          [
            "get_job_status",
            "get_status",
            "get_training_summary",
            "get_workout",
            "preview_workout_change",
          ].includes(n),
        )
        .sort()
        .join() !== "get_job_status,get_status,get_training_summary,get_workout,preview_workout_change" ||
      list.tools.some((t) => !t.annotations.readOnlyHint)
    )
      throw Error("scope");
    console.log(
      "tools",
      list.tools.map((t) => t.name),
    );
    const tool = async (name, args = {}) =>
      (await rpc("tools/call", { name, arguments: args })).structuredContent;
    const s = await tool("get_status");
    console.log(
      "audit",
      remote("proof", s.proof).trim(),
      s.write,
      ["ready", "login_required", "unbound", "worker_offline"].includes(s.worker) ? s.worker : "unknown",
    );
    console.log("workout", (await tool("get_workout")).status);
    const v = await tool("preview_workout_change", {
      feedback: { synthetic: true, completed_sets: 3 },
      target: { exercise: "Hammer Curl", sets: 3, reps: 8, weight: 6, unit: "kg", rest_seconds: 60 },
    });
    console.log("preview", v.source, !!v.plan_id);
    const a = await tool("get_training_summary");
    console.log(
      "summary",
      a.error ?? "ok",
      "latest_strength",
      !!a.latest_strength,
      "has_reps",
      a.latest_strength?.actual_sets.some((x) => x.reps != null),
      "has_kg",
      a.latest_strength?.actual_sets.some((x) => x.kg != null),
      "missing",
      a.missing,
    );
    if (a.error) process.exitCode = 1;
  } finally {
    await revoke();
  }
  try {
    await rpc("tools/list");
    throw Error("still_authorized");
  } catch (e) {
    if (e.message !== "mcp 401") throw e;
    console.log("revoked");
  }
}
if (import.meta.main)
  probe().catch((e) => {
    console.error(
      /^(authorize|approve|token|mcp|rpc) \d+$|^(consent|issuer|control|fetch failed)$/.test(e.message)
        ? e.message
        : "probe_failed",
    );
    process.exitCode = 1;
  });
