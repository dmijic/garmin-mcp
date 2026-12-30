import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { z } from "zod";
import { exactSteps, validTask } from "./guard.mjs";

const key = readFileSync(0, "utf8");
if (!/^[a-f0-9]{64}$/.test(key)) process.exit(1);
const site = JSON.parse(readFileSync(".private/site.json", "utf8")).origin;
if (!/^https:\/\/[a-z0-9.-]+$/.test(site)) process.exit(1);
const dir = `${homedir()}/Library/Application Support/garmin-workout-mcp/Chrome`;
mkdirSync(dir, { mode: 0o700, recursive: true });
const origin = "https://connect.garmin.com";
const sha = (v) => createHash("sha256").update(v).digest("hex");
const hex = z.string().regex(/^[a-f0-9]{64}$/);
const schema = z.strictObject({
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  name: z.string().regex(/^AI TST [A-Z0-9]{4}$/),
  account: hex,
  device: hex,
  A: hex,
  B: hex,
  physicalA: hex,
});
const nameFile = ".private/test-name";
if (!existsSync(nameFile))
  writeFileSync(nameFile, `AI TST ${randomBytes(2).toString("hex").toUpperCase()}`, {
    mode: 0o600,
    flag: "wx",
  });
const name = readFileSync(nameFile, "utf8").trim();
const approved = () =>
  existsSync(".private/enable-write") && readFileSync(".private/enable-write", "utf8").trim() === "yes";
const pinned = () =>
  existsSync(".private/pin.json")
    ? schema.parse(JSON.parse(readFileSync(".private/pin.json", "utf8")))
    : null;
const post = async (data) => {
  const r = await fetch(`${site}/worker`, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw Error("offline");
  return r.json();
};
const statusFile = ".private/worker-state";
const report = (state) =>
  writeFileSync(statusFile, JSON.stringify({ pid: process.pid, state, at: Date.now() }), { mode: 0o600 });
const locator = (page, role, name) => page.getByRole(role, { name, exact: true });
async function guard(page, p) {
  const u = new URL(page.url());
  if (
    !approved() ||
    u.origin !== origin ||
    u.pathname !== `/modern/workout/${p.id}` ||
    p.name !== name ||
    p.physicalA !== p.A
  )
    throw Error("blocked");
  const profile = page.locator('header a[href*="/profile/"]:visible');
  if ((await profile.count()) !== 1 || sha(await profile.getAttribute("href")) !== p.account)
    throw Error("account");
  if ((await locator(page, "heading", name).count()) !== 1) throw Error("identity");
}
async function verify(page, p, version) {
  await guard(page, p);
  const rows = await locator(page, "list", "Workout Steps").getByRole("listitem").allInnerTexts();
  const parsed = rows.map((t) => {
    const line = t.trim().replace(/\s+/g, " ");
    if (/^Rest (?:1:00|60 sec)$/.test(line)) return { rest_seconds: 60 };
    const m = /^(Dumbbell Curl|Hammer Curl) (8|10) Reps (5|6) kg$/.exec(line);
    if (!m) throw Error("unexpected row");
    return { exercise: m[1], reps: Number(m[2]), weight: Number(m[3]), unit: "kg" };
  });
  if (!exactSteps(parsed, version)) throw Error("revision");
}
async function execute(page, p, input) {
  const job = validTask(input, p);
  const proof = { job_id: job.job_id, lease: job.lease };
  let attempted = false;
  async function beforeAction() {
    if (!(await post({ ...proof, verify: true })).ok) throw Error("revoked");
    if (JSON.stringify(pinned()) !== JSON.stringify(p)) throw Error("pin changed");
    await guard(page, p);
    validTask(job, p);
    if (job.until <= Date.now() + 2000) throw Error("expired");
    if (!attempted) {
      writeFileSync(`.private/attempt-${job.op}`, job.to, { flag: "wx", mode: 0o600 });
      attempted = true;
    }
  }
  async function device(dialog, selected) {
    const radio = dialog.getByRole("radio");
    if ((await radio.count()) !== 1) throw Error("ambiguous");
    const label = await radio.getAttribute("aria-label");
    if (
      !label ||
      !/(?:unit id|serial number)\s*:?\s*[a-z0-9]{6,}/i.test(label) ||
      sha(label) !== p.device ||
      (selected && !(await radio.isChecked()))
    )
      throw Error("device");
    return radio;
  }
  try {
    await verify(page, p, job.op === "apply" ? "A" : "B");
    if (job.op === "apply") {
      await beforeAction();
      await locator(page, "button", "Edit Workout").click({ timeout: 1500 });
      const edit = locator(page, "form", "Edit Workout");
      await beforeAction();
      await locator(edit, "combobox", "Exercise").selectOption({ label: "Hammer Curl" });
      await beforeAction();
      await locator(edit, "spinbutton", "Sets").fill("3");
      await beforeAction();
      await locator(edit, "spinbutton", "Reps").fill("8");
      await beforeAction();
      await locator(edit, "spinbutton", "Weight (kg)").fill("6");
      await verify(page, p, "B");
      await beforeAction();
      await verify(page, p, "B");
      await locator(edit, "button", "Save Workout").click({ timeout: 1000 });
      await locator(page, "status", "Workout saved").waitFor({ timeout: 5000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await verify(page, p, "B");
      return { ...proof, status: "saved_verified" };
    }
    if (readFileSync(".private/attempt-apply", "utf8") !== job.to) throw Error("not applied");
    await beforeAction();
    await locator(page, "button", "Send to Device").click({ timeout: 1500 });
    const dialog = page.getByRole("dialog");
    await beforeAction();
    await (await device(dialog, false)).check();
    await beforeAction();
    await device(dialog, true);
    await locator(dialog, "button", "Send").click({ timeout: 1000 });
    await dialog.getByText("Sent to device", { exact: true }).waitFor({ timeout: 4000 });
    return { ...proof, status: "send_accepted" };
  } catch {
    return { ...proof, status: attempted ? "unknown" : "blocked" };
  }
}
async function start() {
  const browser = await chromium.launchPersistentContext(dir, {
    channel: "chrome",
    headless: false,
    acceptDownloads: false,
  });
  const page = browser.pages()[0] || (await browser.newPage());
  page.setDefaultTimeout(2000);
  process.once("SIGTERM", () => browser.close().catch(() => {}));
  await page.goto(`${origin}/modern/workouts`, { waitUntil: "domcontentloaded" }).catch(() => {});
  while (!page.isClosed()) {
    try {
      const u = new URL(page.url()),
        p = pinned();
      let state = "unbound";
      if (
        u.origin !== origin ||
        /signin|login/.test(u.pathname) ||
        (await page.locator("input[type=password]").count())
      )
        state = "login_required";
      else if (p && approved()) {
        await guard(page, p);
        state = "ready";
      }
      const { job } = await post({ state, binding: state === "ready" ? p.A : undefined });
      report(state);
      if (job && state === "ready") await post(await execute(page, p, job));
    } catch {
      report("blocked");
    }
    await delay(4500);
  }
  if (existsSync(statusFile)) unlinkSync(statusFile);
}
start().catch(() => {
  report("startup_failed");
  process.exit(1);
});
