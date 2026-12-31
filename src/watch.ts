import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { hash, owner, plansEnabled, random } from "./auth.js";
import { read } from "./config.js";
import { encodePlan, type PlanStore, watchGuide, watchName } from "./plans.js";

// The watch can read only the latest approved plan. It never receives OAuth or Personal API credentials.
export function watchRoutes(app: Express, plans: PlanStore) {
  const db = plans.db.sql;
  db.exec(
    "CREATE TABLE IF NOT EXISTS watch_pair(owner TEXT,id TEXT,digest TEXT,expires INTEGER,active INTEGER,PRIMARY KEY(owner,id))",
  );
  const enabled = () => plansEnabled() && read("enable-watch") === "yes";
  app.post(
    "/watch/pair",
    rateLimit({ limit: 5, windowMs: 60000, keyGenerator: () => "watch" }),
    (req, res) => {
      if (
        !enabled() ||
        req.headers.origin ||
        req.headers.authorization ||
        db.prepare("SELECT 1 FROM watch_pair WHERE owner=? AND active=1 AND expires>?").get(owner, Date.now())
      )
        return res.sendStatus(403);
      const token = random(),
        id = random().slice(0, 12);
      db.prepare("DELETE FROM watch_pair WHERE expires<=?").run(Date.now());
      db.prepare("INSERT INTO watch_pair VALUES(?,?,?,?,0)").run(owner, id, hash(token), Date.now() + 300000);
      res.json({ token, id });
    },
  );
  app.use("/watch", (req, res, next) => {
    const bearer = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? "")?.[1];
    if (
      !enabled() ||
      !bearer ||
      req.headers.origin ||
      !db
        .prepare("SELECT 1 FROM watch_pair WHERE owner=? AND digest=? AND active=1 AND expires>?")
        .get(owner, hash(bearer), Date.now())
    )
      return res.sendStatus(401);
    next();
  });
  app.get("/watch/latest", (_req, res) => {
    const p = plans.load();
    if (!p) return res.json({ status: "empty" });
    res.json({
      status: "ready",
      name: watchName(p),
      slot: p.slot,
      revision: p.revision,
      guide: watchGuide(p),
      sets: p.blocks.reduce((n, b) => n + b.sets.length, 0),
    });
  });
  app.get("/watch/fit/:slot/:revision", (req, res) => {
    const p = plans.load();
    if (!p || String(p.slot) !== req.params.slot || String(p.revision) !== req.params.revision)
      return res.sendStatus(409);
    res.set("Content-Type", "application/vnd.ant.fit").send(encodePlan(p));
  });
}
