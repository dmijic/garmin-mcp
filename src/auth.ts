import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import OAuth from "@node-oauth/oauth2-server";
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config, read } from "./config.js";
export const issuer = config.origin,
  resource = `${issuer}/mcp`,
  owner = config.owner,
  scope = "training.read",
  write = "training.write",
  plans = "training.plans";
export const plansEnabled = () => read("enable-plans") === "yes";
const scopes = () => [
  scope,
  ...(plansEnabled() ? [plans] : []),
  ...(read("enable-write") === "yes" ? [write] : []),
];
export const codex = "http://127.0.0.1:49186/callback";
const grants = ["authorization_code", "refresh_token"];
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const random = () => randomBytes(32).toString("hex");
const valid = (s?: string[]) =>
  s?.join(" ") === scope ||
  (s?.join(" ") === `${scope} ${plans}` && plansEnabled()) ||
  (s?.join(" ") === `${scope} ${write}` && read("enable-write") === "yes");
export class State {
  readonly sql: DatabaseSync;
  constructor(path: string) {
    this.sql = new DatabaseSync(path, { timeout: 2500 });
    this.sql.exec(`CREATE TABLE IF NOT EXISTS oauth_state(digest TEXT PRIMARY KEY,kind TEXT,client TEXT,expires INTEGER,payload TEXT,partner TEXT);
 CREATE INDEX IF NOT EXISTS expiry ON oauth_state(expires);
 CREATE TABLE IF NOT EXISTS audit(at INTEGER,proof TEXT PRIMARY KEY,client TEXT);`);
  }
  client(id: string) {
    const uri =
      id === "workout-local"
        ? codex
        : id === "workout-chatgpt"
          ? "https://chatgpt.com/connector_platform_oauth_redirect"
          : null;
    return uri ? { id, redirectUris: [uri], grants } : null;
  }
  async put(kind: string, key: string, client: string, expires: number, data: object) {
    this.sql.prepare("DELETE FROM oauth_state WHERE expires<=?").run(Date.now());
    this.sql
      .prepare("INSERT INTO oauth_state VALUES(?,?,?,?,?,NULL)")
      .run(hash(key), kind, client, expires, JSON.stringify(data));
  }
  async load(kind: string, key: string) {
    const r = this.sql
      .prepare("SELECT * FROM oauth_state WHERE digest=? AND kind=? AND expires>?")
      .get(hash(key), kind, Date.now());
    if (!r) return null;
    const data = JSON.parse(String(r.payload)),
      client = this.client(String(r.client));
    if (
      !client ||
      data.issuer !== issuer ||
      data.audience !== resource ||
      data.subject !== owner ||
      data.redirect !== client.redirectUris[0]
    )
      return null;
    return {
      client,
      user: { id: owner, family: r.partner, until: Number(r.expires), readVersion: data.readVersion },
      scope: data.scope as string[],
      expires: new Date(Number(r.expires)),
      data,
    };
  }

  async consume(kind: string, key: string) {
    return (
      this.sql
        .prepare("DELETE FROM oauth_state WHERE kind=? AND digest=? AND expires>?")
        .run(kind, hash(key), Date.now()).changes === 1
    );
  }
  async revoke(key: string, client: string) {
    this.sql
      .prepare(
        "DELETE FROM oauth_state WHERE partner=(SELECT partner FROM oauth_state WHERE digest=? AND client=? AND kind IN ('access','refresh','used'))",
      )
      .run(hash(key), client);
  }
  async rotate(key: string, client: string) {
    if (
      this.sql
        .prepare(
          "UPDATE oauth_state SET kind='used' WHERE kind='refresh' AND digest=? AND client=? AND expires>?",
        )
        .run(hash(key), client, Date.now()).changes !== 1
    )
      return false;
    this.sql
      .prepare(
        "DELETE FROM oauth_state WHERE partner=(SELECT partner FROM oauth_state WHERE digest=?) AND kind='access'",
      )
      .run(hash(key));
    return true;
  }
  claims(client: OAuth.Client, requested?: string[]) {
    return {
      issuer,
      audience: resource,
      subject: owner,
      scope: requested,
      readVersion: 2,
      redirect: this.client(client.id)?.redirectUris[0],
    };
  }
  model(): OAuth.AuthorizationCodeModel & OAuth.RefreshTokenModel {
    return {
      getClient: async (id, secret) => (secret ? false : this.client(id)),
      validateScope: async (_user, _client, s) => (valid(s) ? s : false),
      saveAuthorizationCode: async (code, client, user) => {
        await this.put("code", code.authorizationCode, client.id, code.expiresAt.getTime(), {
          ...this.claims(client, code.scope),
          challenge: code.codeChallenge,
        });
        return { ...code, client, user };
      },
      getAuthorizationCode: async (authorizationCode) => {
        const r = await this.load("code", authorizationCode);
        return (
          r && {
            authorizationCode,
            client: r.client,
            user: r.user,
            scope: r.scope,
            expiresAt: r.expires,
            redirectUri: r.data.redirect,
            codeChallenge: r.data.challenge,
            codeChallengeMethod: "S256",
          }
        );
      },
      revokeAuthorizationCode: async (code) => this.consume("code", code.authorizationCode),
      saveToken: async (t, client, user) => {
        if (
          !t.refreshToken ||
          !t.accessTokenExpiresAt ||
          !t.refreshTokenExpiresAt ||
          user.id !== owner ||
          !valid(t.scope)
        )
          throw Error();
        const a = hash(t.accessToken),
          b = hash(t.refreshToken),
          data = JSON.stringify({
            ...this.claims(client, t.scope),
            readVersion: user.readVersion === 2 ? 2 : 1,
          });
        const family = user.family ?? randomBytes(32).toString("hex");
        const until = user.family ? user.until : t.refreshTokenExpiresAt.getTime();

        this.sql.exec("BEGIN IMMEDIATE");
        try {
          if (
            user.family &&
            !this.sql
              .prepare("SELECT 1 FROM oauth_state WHERE partner=? AND kind='used' AND client=? AND expires>?")
              .get(user.family, client.id, Date.now())
          )
            throw Error();
          this.sql
            .prepare("INSERT INTO oauth_state VALUES (?,?,?,?,?,?),(?,?,?,?,?,?)")
            .run(
              a,
              "access",
              client.id,
              Math.min(until, t.accessTokenExpiresAt.getTime()),
              data,
              family,
              b,
              "refresh",
              client.id,
              until,
              data,
              family,
            );
          this.sql.exec("COMMIT");
        } catch (e) {
          this.sql.exec("ROLLBACK");
          throw e;
        }
        return { ...t, accessToken: t.accessToken, client, user };
      },
      getRefreshToken: async (refreshToken) => {
        const r = await this.load("refresh", refreshToken);
        if (!r) {
          const used = await this.load("used", refreshToken);
          if (used) await this.revoke(refreshToken, used.client.id);
        }
        return (
          r && {
            refreshToken,
            client: r.client,
            user: r.user,
            scope: r.scope,
            refreshTokenExpiresAt: r.expires,
          }
        );
      },
      revokeToken: async (t) => this.rotate(t.refreshToken, t.client.id),
      getAccessToken: async (accessToken) => {
        const r = await this.load("access", accessToken);
        return (
          r && {
            accessToken,
            client: r.client,
            user: r.user,
            scope: r.scope,
            accessTokenExpiresAt: r.expires,
          }
        );
      },
    };
  }
}
const targetResource = z
  .union([z.literal(resource), z.tuple([z.literal(resource), z.literal(resource)])])
  .transform(() => resource);
// ChatGPT may sort the two approved scopes alphabetically. Normalize only this exact pair.
const orderedScopes = (value: string) => (value === `${plans} ${scope}` ? `${scope} ${plans}` : value);
const authQuery = z.object({
  response_type: z.literal("code"),
  client_id: z.string(),
  redirect_uri: z.string(),
  resource: targetResource,
  scope: z
    .string()
    .transform(orderedScopes)
    .pipe(z.enum([scope, `${scope} ${write}`, `${scope} ${plans}`])),
  state: z.string().regex(/^[!-~]{1,1024}$/),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal("S256"),
});

const form = z.strictObject({
  key: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  nonce: z.string().regex(/^[a-f0-9]{64}$/),
});
const invalid = (res: Response) => res.status(400).json({ error: "invalid_request" });
export function metadata(app: Express) {
  app.get(
    ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"],
    (_req, res) =>
      res.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: scopes(),
        bearer_methods_supported: ["header"],
      }),
  );
  app.get("/.well-known/oauth-authorization-server", (_req, res) =>
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      revocation_endpoint: `${issuer}/revoke`,
      authorization_response_iss_parameter_supported: true,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      grant_types_supported: grants,
      scopes_supported: scopes(),
      resource_indicators_supported: true,
    }),
  );
}

export function oauth(app: Express, db: State) {
  const provider = (store: State) =>
    new OAuth({
      model: store.model(),
      requirePKCE: true,
      authorizationCodeLifetime: 90,
      accessTokenLifetime: 600,
      refreshTokenLifetime: 604800,
      alwaysIssueNewRefreshToken: true,
      requireClientAuthentication: { authorization_code: false, refresh_token: false },
    });
  app.get("/authorize", async (req, res) => {
    const parsed = authQuery.safeParse(req.query);
    if (!parsed.success) return invalid(res);
    const q = parsed.data,
      client = db.client(q.client_id);
    if (!client || q.redirect_uri !== client.redirectUris[0]) return invalid(res);
    const nonce = randomBytes(32).toString("hex"),
      cookie = randomBytes(32).toString("hex");

    if (!valid(q.scope.split(" "))) return invalid(res);
    const pair =
      client.id === "workout-chatgpt" && (q.scope === scope || q.scope === `${scope} ${plans}`)
        ? random().slice(0, 20)
        : null;
    await db.put("form", cookie + nonce, client.id, Date.now() + 300000, { ...db.claims(client), q, pair });
    res.cookie("__Host-consent", cookie, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 300000,
    });
    res
      .set("Referrer-Policy", "strict-origin")
      .type("html")
      .send(
        `<!doctype html><html lang="hr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Garmin Workout</title><main><h1>Garmin Workout</h1><p>Klijent ${client.id} traži čitanje aktivnosti, serija i povijesti treninga, sna, pulsa, HRV-a, stresa, Body Batteryja, kisika, kondicije, težine, prehrane, hidratacije i odabranih postavki${q.scope.includes(write) ? " i promjeni testnog treninga" : q.scope.includes(plans) ? " te čitanje i spremanje privatnih planova za preuzimanje na uparenom satu bez izmjene Garmin Connecta" : ""}.</p><form method="post" action="/approve"><input type="hidden" name="nonce" value="${nonce}">${pair ? `<p>Zahtjev za uparivanje <strong>${pair}</strong></p><p>Potvrdi identifikator putem SSH-a u sljedećih pet minuta. Zatim odobri pristup samo ako si otvorio ovaj zahtjev u ChatGPT-u.</p>` : '<label>Jednokratni kod vlasnika <input name="key" type="password" required autocomplete="off"></label>'} <button>Odobri pristup</button></form></main></html>`,
      );
  });
  const limits = {
    windowMs: 60000,
    legacyHeaders: false,
    standardHeaders: "draft-7" as const,
    handler: (_req: Request, res: Response) => res.sendStatus(429),
  };
  app.post(
    "/approve",
    rateLimit({ ...limits, limit: 8, keyGenerator: () => "approval" }),
    async (req, res) => {
      const input = form.safeParse(req.body);
      const cookie = /(?:^|; )__Host-consent=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];

      if (
        req.headers.origin !== issuer ||
        !cookie ||
        !input.success ||
        !req.is("application/x-www-form-urlencoded")
      )
        return invalid(res);
      const k = cookie + input.data.nonce;
      const record = await db.load("form", k);
      if (record?.data.readVersion !== 2 || !(await db.consume("form", k))) return invalid(res);
      const q = record.data.q;
      const ownerKey = record.data.pair ? `pair:${hash(k)}` : input.data.key;
      if (!ownerKey) return res.sendStatus(403);
      const allowed = await db.load("owner", ownerKey);
      if (
        !allowed ||
        allowed.client.id !== q.client_id ||
        allowed.data.scope !== q.scope ||
        !valid(q.scope.split(" ")) ||
        !(await db.consume("owner", ownerKey))
      )
        return res.sendStatus(403);
      const out = new OAuth.Response();
      await provider(db).authorize(new OAuth.Request({ headers: {}, method: "GET", query: q }), out, {
        authenticateHandler: { handle: async () => ({ id: owner }) },
      });
      const loc = out.get("location");
      if (typeof loc !== "string" || !loc.startsWith(`${q.redirect_uri}?`)) return invalid(res);
      const target = new URL(loc);
      target.searchParams.set("iss", issuer);
      res.set("Location", target.href).status(303).end();
    },
  );
  app.post(
    "/token",
    rateLimit({ ...limits, limit: 60, keyGenerator: () => "token" }),
    async (req: Request, res: Response) => {
      const b = req.body;
      if (typeof b?.scope === "string") b.scope = orderedScopes(b.scope);
      if (b && targetResource.safeParse(b.resource).success) b.resource = resource;
      if (
        !req.is("application/x-www-form-urlencoded") ||
        !b ||
        req.headers.authorization ||
        Object.values(b).some((v) => typeof v !== "string") ||
        !grants.includes(b.grant_type) ||
        b.resource !== resource ||
        !db.client(b.client_id) ||
        b.client_secret ||
        (b.scope && !valid(b.scope.split(" ")))
      )
        return invalid(res);
      const out = new OAuth.Response();

      // One conditional UPDATE claims the refresh token. Persist both tokens in one statement.
      try {
        await provider(db).token(
          new OAuth.Request({ method: "POST", headers: req.headers, query: {}, body: b }),
          out,
        );
        return res.json(out.body);
      } catch {
        return res.status(400).json({ error: "invalid_grant" });
      }
    },
  );
  app.post("/revoke", async (req, res) => {
    if (
      !req.is("application/x-www-form-urlencoded") ||
      !db.client(req.body?.client_id) ||
      typeof req.body?.token !== "string"
    )
      return invalid(res);
    await db.revoke(req.body.token, req.body.client_id);
    res.status(200).end();
  });
}
