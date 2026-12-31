import assert from "node:assert/strict";
import test from "node:test";
import { Miniflare } from "miniflare";
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

test("a native scheduled publication goes live only after its due time", async (t) => {
  const root = resolve(".cloudflare/output/v1/workers/default");
  const cfg = JSON.parse(readFileSync(root + "/worker.config.json", "utf8"));
  const origin = "http://localhost:4321";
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
  for (const [name, value] of Object.entries({
    EMDASH_ENCRYPTION_KEY: "emdash_enc_v1_" + randomBytes(32).toString("base64url"),
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    CK_SETUP_KEY: key,
    LOCAL_MAILBOX: "1",
  }))
    cfg.env[name] = { type: "text", value };
  const mf = new Miniflare({
    cf: false,
    workers: [
      {
        config: cfg,
        dev: {
          outboundService: { type: "fetcher", handler: () => new Response(null, { status: 503 }) },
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
  const init = await request("/_emdash/api/setup", { title: "Test", includeContent: false });
  assert.equal(init.status, 200, (await init.text()).slice(0, 170));
  assert.equal((await request("/api/bootstrap", { email })).status, 200);
  const db = await mf.getD1Database("DB");
  assert.equal(
    (await request("/api/auth/sign-in/magic-link", { email, callbackURL: "/account" })).status,
    200,
  );
  const link = new URL(
    (await db.prepare("SELECT body FROM ck_mail WHERE email=?").bind(email).first("body"))
      .split("\n")
      .at(-1),
  );
  const signin = await request(link.pathname + link.search);
  const cookie = signin.headers
    .getSetCookie()
    .find((s) => s.startsWith("better-auth.session_token="))
    .split(";")[0];
  const base = "/_emdash/api/content/posts";
  const draft = await request(
    base,
    { slug: "scheduled-post", locale: "zh", data: { title: "定时发布" } },
    cookie,
  );
  assert.equal(draft.status, 201);
  const id = (await draft.json()).data.item.id;
  const cron = async () => (await mf.getWorker()).scheduled({ cron: cfg.triggers[0].schedule });
  const schedule = await request(
    base + "/" + id + "/schedule",
    { scheduledAt: new Date(Date.now() + 3600000).toISOString() },
    cookie,
  );
  assert.equal(schedule.status, 200, (await schedule.text()).slice(0, 180));
  const page = "/zh/posts/scheduled-post";
  await cron();
  assert.equal((await request(page)).status, 404);
  await db
    .prepare("UPDATE ec_posts SET scheduled_at=? WHERE id=?")
    .bind(new Date(Date.now() - 1000).toISOString(), id)
    .run();
  await cron();
  const live = await request(page);
  assert.equal(live.status, 200);
  assert.match(await live.text(), /定时发布/);
  const revision=()=>db.prepare("SELECT live_revision_id FROM ec_posts WHERE id=?").bind(id).first("live_revision_id");
  const published=await revision();
  assert.ok(published);
  await cron();
  assert.equal(await revision(),published);
  assert.equal((await request(base+"/"+id+"/unpublish",{},cookie)).status,200);
  await cron();
  assert.equal((await request(page)).status,404);
});
