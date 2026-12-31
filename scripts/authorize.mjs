import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = process.env.GARMIN_HOME || join(homedir(), ".garmin-workout-mcp");
const { origin, owner } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const db = new DatabaseSync(join(dir, "state.sqlite"), { timeout: 2000 });
const [op, client, scope] = process.argv.slice(2);
if (op === "pair" || op === "pair-plans") {
  const requested = op === "pair" ? "training.read" : "training.read training.plans";
  if (op === "pair-plans" && readFileSync(join(dir, "enable-plans"), "utf8").trim() !== "yes")
    process.exit(1);
  const pair = readFileSync(0, "utf8").trim();
  if (!/^[a-f0-9]{20}$/.test(pair)) process.exit(2);
  const rows = db
    .prepare(
      "SELECT digest,expires,payload FROM oauth_state WHERE kind='form' AND client='workout-chatgpt' AND expires>? AND json_extract(payload,'$.pair')=?",
    )
    .all(Date.now(), pair);
  if (rows.length !== 1) process.exit(1);
  const { digest, expires, payload } = rows[0];
  const data = JSON.parse(payload);
  if (
    data.subject !== owner ||
    data.issuer !== origin ||
    data.audience !== `${origin}/mcp` ||
    data.q.scope !== requested ||
    data.q.client_id !== "workout-chatgpt" ||
    data.q.redirect_uri !== "https://chatgpt.com/connector_platform_oauth_redirect"
  )
    process.exit(1);
  db.prepare("INSERT INTO oauth_state VALUES(?,?,?,?,?,NULL)").run(
    createHash("sha256").update(`pair:${digest}`).digest("hex"),
    "owner",
    "workout-chatgpt",
    Math.min(Date.now() + 90000, expires),
    JSON.stringify({
      subject: owner,
      issuer: origin,
      audience: `${origin}/mcp`,
      redirect: data.q.redirect_uri,
      scope: data.q.scope,
    }),
  );
  console.log(op === "pair" ? "paired_read_only" : "paired_private_plans");
  process.exit();
}
if (op === "revoke") {
  db.exec("BEGIN IMMEDIATE");
  db.exec("DELETE FROM oauth_state");
  for (const name of ["watch_pair", "strength_preview"]) {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))
      db.exec(name === "watch_pair" ? "DELETE FROM watch_pair" : "DELETE FROM strength_preview");
  }
  db.exec("COMMIT");
  process.exit();
}
if (op === "proof") {
  const proof = readFileSync(0, "utf8").trim();
  const r = db.prepare("SELECT at,client FROM audit WHERE proof=? AND at>?").get(proof, Date.now() - 600000);
  if (!r) process.exit(1);
  console.log(new Date(r.at).toISOString(), r.client);
  process.exit();
}
if (
  op !== "grant" ||
  process.stdout.isTTY ||
  !["workout-local", "workout-chatgpt"].includes(client) ||
  !["training.read", "training.read training.write", "training.read training.plans"].includes(scope)
)
  process.exit(2);
const code = randomBytes(32).toString("hex");
const redirect =
  client === "workout-local"
    ? "http://127.0.0.1:49186/callback"
    : "https://chatgpt.com/connector_platform_oauth_redirect";
db.prepare("INSERT INTO oauth_state VALUES(?,?,?,?,?,NULL)").run(
  createHash("sha256").update(code).digest("hex"),
  "owner",
  client,
  Date.now() + 180000,
  JSON.stringify({ subject: owner, issuer: origin, audience: `${origin}/mcp`, redirect, scope }),
);
process.stdout.write(code);
