import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { auth } from "../src/server/auth";

const origin = "http://localhost:4321";
let time = Date.now();
let db: DatabaseSync;
vi.mock("../src/server/db", () => ({
  settings: {
    get DB() {
      return db;
    },
    BETTER_AUTH_URL: "http://localhost:4321",
    BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    GITHUB_CLIENT_ID: "test-github",
    GITHUB_CLIENT_SECRET: crypto.randomUUID(),
    GOOGLE_CLIENT_ID: "test-google",
    GOOGLE_CLIENT_SECRET: crypto.randomUUID(),
  },
  sql: (q: string, ...args: string[]) => ({ first: async () => db.prepare(q).get(...args) }),
  sendMail: () => {
    throw Error("No mail in OAuth tests");
  },
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("External connections are disabled");
    }),
  );
  db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,email_verified INTEGER,role INTEGER,disabled INTEGER DEFAULT 0,data TEXT,avatar_url TEXT);CREATE TABLE ec_posts(id TEXT PRIMARY KEY,status TEXT,version INTEGER,author_id TEXT,title TEXT,content TEXT,draft_revision_id TEXT,live_revision_id TEXT,deleted_at TEXT,scheduled_at TEXT);",
  );
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

for (const provider of ["google", "github"]) {
  test(
    provider + " callback requires a verified invited identity and enforces disabled membership",
    async () => {
      const api = auth();
      const ctx = await api.$context;
      const service = ctx.socialProviders.find((p) => p.id === provider)!;
      const email = "social@example.test";
      let subject = "123456";
      let verified = true;
      // Substitute just the remote provider boundary. State, cookie, callback and DB hooks stay real.
      service.validateAuthorizationCode = async () => ({ accessToken: crypto.randomUUID() });
      service.getUserInfo = async () => ({
        user: { id: subject, name: "Test", email, emailVerified: verified },
        data: { sub: subject, id: subject, email },
      });
      const start = async () => {
        // Separate test cases by more than the auth rate-limit window.
        vi.setSystemTime((time += 61000));
        const first = await api.handler(
          new Request(origin + "/api/auth/sign-in/social", {
            method: "POST",
            headers: { origin, "content-type": "application/json" },
            body: JSON.stringify({ provider, callbackURL: "/account", disableRedirect: true }),
          }),
        );
        expect(first.status).toBe(200);
        const next = new URL((await first.json()).url);
        const callback = next.searchParams.get("redirect_uri");
        expect(callback).toBe(origin + "/api/auth/callback/" + provider);
        const state = next.searchParams.get("state")!;
        const cookie = first.headers
          .getSetCookie()
          .map((c) => c.split(";")[0])
          .join("; ");
        const url = callback + "?" + new URLSearchParams({ state, code: crypto.randomUUID() });
        const res = await api.handler(new Request(url, { headers: { cookie } }));
        expect(res.status).toBe(302);
        return res.headers
          .getSetCookie()
          .some(
            (c) =>
              c.startsWith("better-auth.session_token=") &&
              !c.startsWith("better-auth.session_token=;"),
          );
      };
      expect(await start()).toBe(false);
      db.prepare(
        "INSERT INTO ck_invite(email,role,expires,nonce) VALUES(?,20,unixepoch()-1,?)",
      ).run(email, crypto.randomUUID());
      expect(await start()).toBe(false);
      db.exec("UPDATE ck_invite SET expires=unixepoch()+600");
      verified = false;
      expect(await start()).toBe(false);
      expect(db.prepare("SELECT * FROM user").get()).toBeUndefined();
      verified = true;
      expect(await start()).toBe(true);
      expect(await start()).toBe(true);
      expect(db.prepare("SELECT role,count(*) n FROM users").get()).toMatchObject({
        role: 20,
        n: 1,
      });
      subject="another-identity";
      expect(await start()).toBe(false);
      expect(db.prepare("SELECT count(*) n FROM account").get()?.n).toBe(1);
      subject="123456";
      db.exec("UPDATE users SET disabled=1");
      expect(await start()).toBe(false);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
}
