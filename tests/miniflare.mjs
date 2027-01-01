import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

export async function worker(t, base = ".", live = false, verify) {
  const root = resolve(base, ".cloudflare/output/v1/workers/default");
  const cfg = JSON.parse(readFileSync(root + "/worker.config.json", "utf8"));
  const origin = live ? "https://account.chiehark.com" : "http://localhost:4321";
  const key = crypto.randomUUID();
  const modulesRoot = root + "/bundle";
  cfg.manifest = {
    mainModule: cfg.manifest.mainModule,
    modulesRoot,
    modules: Object.fromEntries(
      globSync("**/*.mjs", { cwd: modulesRoot }).map((path) => [
        path,
        { type: "esm", contents: readFileSync(modulesRoot + "/" + path, "utf8") },
      ]),
    ),
  };
  delete cfg.env.ASSETS;
  delete cfg.env.AI;
  delete cfg.env.EMAIL;
  delete cfg.env.EMAIL_FROM;
  delete cfg.env.TURNSTILE_SECRET;
  for (const [name, value] of Object.entries({
    EMDASH_ENCRYPTION_KEY: "emdash_enc_v1_" + randomBytes(32).toString("base64url"),
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    CK_SETUP_KEY: key,
    LOCAL_MAILBOX: "1",
    ...(verify ? { TURNSTILE_SECRET: crypto.randomUUID() } : {}),
  }))
    cfg.env[name] = { type: "text", value };
  const mf = new Miniflare({
    cf: false,
    workers: [
      {
        config: cfg,
        dev: {
          outboundService: {
            type: "fetcher",
            handler: verify ?? (() => new Response(null, { status: 503 })),
          },
        },
      },
    ],
  });
  t.after(() => mf.dispose());
  const request = (url, data, cookie = "") =>
    mf.dispatchFetch(origin + url, {
      method: data ? "POST" : "GET",
      headers: {
        origin,
        cookie,
        "content-type": "application/json",
        "x-emdash-request": "1",
        "x-setup-key": key,
      },
      body: data ? JSON.stringify(data) : undefined,
      redirect: "manual",
    });
  const email = "schedule@example.test";
  const init = await request("/_emdash/api/setup", { title: "Test", includeContent: live });
  assert.equal(init.status, 200, (await init.text()).slice(0, 170));
  assert.equal((await request("/api/bootstrap", { email })).status, 200);
  const db = await mf.getD1Database("DB");
  const cron = async () => (await mf.getWorker()).scheduled({ cron: cfg.triggers[0].schedule });
  const visit = (path) => mf.dispatchFetch(origin + path, { redirect: "manual" });
  return {
    db,
    request,
    cron,
    email,
    visit,
    fetchSite: (url, options = {}) => mf.dispatchFetch(url, { ...options, redirect: "manual" }),
  };
}
