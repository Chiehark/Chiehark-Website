import assert from "node:assert/strict";
import test from "node:test";
import { worker } from "./miniflare.mjs";

test("a native scheduled publication goes live only after its due time", async (t) => {
  const { db, request, cron, email } = await worker(t);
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
  const revision = () =>
    db
      .prepare("SELECT live_revision_id FROM ec_posts WHERE id=?")
      .bind(id)
      .first("live_revision_id");
  const published = await revision();
  assert.ok(published);
  await cron();
  assert.equal(await revision(), published);
  assert.equal((await request(base + "/" + id + "/unpublish", {}, cookie)).status, 200);
  await cron();
  assert.equal((await request(page)).status, 404);
});
