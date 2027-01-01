import test from "node:test";
import assert from "node:assert/strict";
import { worker } from "./miniflare.mjs";
test("production build only serves the two sites, and all seeded translations start private", async (t) => {
  const { db, fetchSite } = await worker(t, ".", true);
  const blog = "https://chiehark.com",
    account = "https://account.chiehark.com";
  const { results } = await db
    .prepare("SELECT slug,locale,status,live_revision_id FROM ec_posts")
    .all();
  assert.equal(results.length, 8);
  assert.equal(new Set(results.map((p) => p.slug)).size, 4);
  for (const p of results) {
    assert.equal(p.status, "draft");
    assert.equal(p.live_revision_id, null);
    assert.equal((await fetchSite(blog + "/" + p.locale + "/posts/" + p.slug)).status, 404);
  }
  assert.equal(
    await db.prepare("SELECT value FROM options WHERE name='site:staging'").first("value"),
    "false",
  );
  for (const [route, needle] of [
    ["/zh/", "第一篇文章"],
    ["/en/", "first story"],
    ["/rss.xml?lang=zh", "<channel>"],
  ]) {
    const r = await fetchSite(blog + route);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(text.includes(needle));
    assert.doesNotMatch(text, /<item>|\/posts\/(letter|garden|night|sea)/);
  }
  const login = await fetchSite(account + "/?lang=en");
  assert.equal(login.status, 200);
  assert.match(await login.text(), /Send sign-in link/);
  for (const [url, expected] of [
    [blog + "/account?lang=zh", account + "/?lang=zh"],
    [account + "/zh/", blog + "/zh/"],
    [account + "/_emdash/admin/", blog + "/_emdash/admin/"],
  ]) {
    assert.equal((await fetchSite(url)).headers.get("location"), expected);
  }
  assert.equal((await fetchSite("https://other.chiehark.com/zh/")).status, 404);
  assert.equal(
    (
      await fetchSite(blog + "/api/me", {
        method: "POST",
        headers: { origin: account, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
});
