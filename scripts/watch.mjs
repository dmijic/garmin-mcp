// Run only under owner SSH. Supply the short, visible reference via stdin.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = process.env.GARMIN_HOME || join(homedir(), ".garmin-workout-mcp");
const { owner } = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const sql = new DatabaseSync(join(dir, "state.sqlite"), { timeout: 2000 });
const op = process.argv[2];
const id = op === "approve" ? readFileSync(0, "utf8").trim().toLowerCase() : "";
sql.exec("BEGIN IMMEDIATE");
try {
  if (op === "approve") {
    if (
      !/^[a-f0-9]{12}$/.test(id) ||
      ["enable-watch", "enable-plans"].some((f) => readFileSync(join(dir, f), "utf8").trim() !== "yes")
    )
      throw Error();
    const now = Date.now();
    if (sql.prepare("SELECT 1 FROM watch_pair WHERE owner=? AND active=1 AND expires>?").get(owner, now))
      throw Error();
    if (
      sql
        .prepare("UPDATE watch_pair SET active=1,expires=? WHERE owner=? AND id=? AND active=0 AND expires>?")
        .run(now + 30 * 86400000, owner, id, now).changes !== 1
    )
      throw Error();
    sql.prepare("DELETE FROM watch_pair WHERE owner=? AND active=0").run(owner);
  } else if (op === "revoke") sql.prepare("DELETE FROM watch_pair WHERE owner=?").run(owner);
  else throw Error();
  sql.exec("COMMIT");
  console.log(op === "approve" ? "Watch approved for 30 days" : "Watch access revoked");
} catch {
  sql.exec("ROLLBACK");
  console.error("Watch operation blocked");
  process.exitCode = 1;
} finally {
  sql.close();
}
