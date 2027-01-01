import test from "node:test";
import assert from "node:assert/strict";
import { worker } from "./miniflare.mjs";
test("production build only serves the two sites, and all seeded translations start private", async (t) => {
  const used = new Set();
  const { db, fetchSite } = await worker(t, ".", true, async (req) => {
    if (
      req.url !== "https://challenges.cloudflare.com/turnstile/v0/siteverify" ||
      req.method !== "POST"
    )
      return new Response(null, { status: 503 });
    const fields = new URLSearchParams(await req.text());
    const proof = fields.get("response");
    const success = !!fields.get("secret") && proof?.startsWith("local-proof") && !used.has(proof);
    used.add(proof);
    return Response.json({ success, hostname: "account.chiehark.com", action: "login" });
  });
  const blog = "https://chiehark.com",
    account = "https://account.chiehark.com";
  await db
    .prepare("INSERT OR REPLACE INTO options(name,value) VALUES('site:social',?)")
    .bind(
      JSON.stringify({
        twitter: "@author7",
        github: "Writer",
        instagram: "https://www.instagram.com/Writer/",
        facebook: "Writer",
        youtube: "@Writer",
        linkedin: "https://invalid.test/a",
      }),
    )
    .run();
  const checkFooter = (html) => {
    const footer = html.match(/<footer[^>]*>([\s\S]*?)<\/footer>/)?.[1] ?? "";
    assert.deepEqual(
      Array.from(
        footer.matchAll(/href="(https:[^"]+)" rel="me noopener noreferrer"/g),
        (m) => m[1],
      ),
      [
        "https://x.com/author7",
        "https://github.com/Writer",
        "https://facebook.com/Writer",
        "https://instagram.com/Writer",
        "https://youtube.com/@Writer",
      ],
    );
    assert.equal(footer.split("github.com/Chiehark/Chiehark-Website").length, 2);
    assert.doesNotMatch(footer, /invalid\.test|rss\.xml/);
  };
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
    if (route.endsWith("/")) checkFooter(text);
    assert.doesNotMatch(text, /<item>|\/posts\/(letter|garden|night|sea)/);
  }
  const login = await fetchSite(account + "/en/");
  assert.equal(login.status, 200);
  const loginText = await login.text();
  checkFooter(loginText);
  assert.match(loginText, /Send sign-in link/);
  assert.match(loginText, /data-action="login"/);
  assert.match(loginText, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
  assert.equal(
    (
      await fetchSite(account + "/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { origin: account, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal((await fetchSite(account + "/zh/")).status, 200);
  assert.equal(used.size, 0);
  const submit = (proof = "local-proof", ip = "192.0.2.1") =>
    fetchSite(account + "/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: {
        origin: account,
        "content-type": "application/json",
        "cf-turnstile-response": proof,
        "cf-connecting-ip": ip,
        "x-forwarded-for": "198.51.100." + used.size,
      },
      body: JSON.stringify({ email: "nobody@example.test", callbackURL: account + "/en/" }),
    });
  assert.equal((await submit()).status, 200);
  assert.equal((await submit()).status, 403);
  assert.equal(used.size, 1);
  for (let n = 2; n <= 5; n++) assert.equal((await submit("local-proof-" + n)).status, 200);
  assert.equal((await submit("local-proof-6")).status, 429);
  assert.equal((await submit("local-proof-7", "192.0.2.2")).status, 200);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM user").first("n"), 0);
  for (const lang of ["zh", "en"]) {
    const locked = await fetchSite(blog + "/" + lang + "/admin/");
    assert.equal(locked.status, 302);
    assert.equal(locked.headers.get("location"), account + "/" + lang + "/?next=dashboard");
  }
  for (const [url, expected] of [
    [blog + "/account?lang=zh", account + "/zh/"],
    [account + "/?lang=en", account + "/en/"],
    [account + "/zh/articles/", blog + "/zh/articles/"],
    [blog + "/en", blog + "/en/"],
    [blog + "/zh/articles?q=a", blog + "/zh/articles/?q=a"],
    [account + "/account?lang=en&tab=security", account + "/en/?tab=security"],
    [account + "/_emdash/admin/", blog + "/zh/admin/"],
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
