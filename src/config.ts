import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
export const dir = process.env.GARMIN_HOME || join(homedir(), ".garmin-workout-mcp");
export const privateFile = (name: string) => join(dir, name);
export const read = (name: string) =>
  existsSync(privateFile(name)) ? readFileSync(privateFile(name), "utf8").trim() : "";
export const config = z
  .strictObject({
    origin: z.string().regex(/^https:\/\/[a-z0-9.-]+$/),
    owner: z.string().regex(/^[a-f0-9]{32}$/),
  })
  .parse(JSON.parse(read("config.json")));
