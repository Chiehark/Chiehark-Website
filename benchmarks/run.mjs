// Small, closed-loop measurements. Report the observations, never infer saturation from them.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { origin, login, member, call, me, get } from "../tests/local.mjs";

const count = Number(process.argv[2] || 5);
assert.ok(Number.isInteger(count) && count > 0 && count <= 30);
const samples = {};
async function timed(name, fn) {
  const start = performance.now();
  await fn();
  (samples[name] ??= []).push(Math.round((performance.now() - start) * 100) / 100);
}
const admin = await login("admin@example.test");
const writer = await member(admin, 20, "writer@example.test");
const editor = await member(admin, 40, "editor@example.test");
const reader = await member(admin, 10, "reader@example.test");
const other = await login("reader@example.test");
const article = get(
  "SELECT translation_group FROM ec_posts WHERE slug='garden' AND locale='zh'",
).translation_group;
const user = get("SELECT id FROM user WHERE email='reader@example.test'").id;
const original = get("SELECT * FROM ck_pref WHERE id=?", user);
const saved = !!get("SELECT 1 FROM ck_saved WHERE user_id=? AND article=?", user, article);
const browser = await chromium.launch({ channel: process.env.CI ? "chromium" : "chrome" });
const page = await browser.newPage({ baseURL: origin });
const dash = await browser.newPage({ baseURL: origin });
const i = admin.indexOf("=");
await dash
  .context()
  .addCookies([
    { url: origin, name: admin.slice(0, i), value: admin.slice(i + 1), httpOnly: true },
  ]);
const base = "/_emdash/api/content/posts";
try {
  for (let run = 0; run < count; run++) {
    await timed("article", async () => {
      await page.goto("/zh/posts/letter", { waitUntil: "commit" });
      await page.getByRole("heading", { name: "写给读者的第一封信" }).waitFor();
      await page.getByText("你好，欢迎来这里坐坐。", { exact: false }).waitFor();
    });
    await page.goto("/zh/articles");
    await page.locator("#q").fill("花");
    await page.locator("[name=topic]").selectOption("生活");
    await page.locator("[name=date]").selectOption("2026-12");
    await timed("search", async () => {
      await page.locator("form button").click();
      await page
        .locator("h3")
        .getByText("十二月，花开在窗台上")
        .or(page.locator("h3").filter({ hasText: "十二月，花开在窗台上" }))
        .first()
        .waitFor();
      await page.getByText("共 1 篇文章").waitFor();
    });
    const next = run % 2 === 0 ? !saved : saved;
    await timed("bookmark", async () => {
      assert.equal((await me(reader, { op: "save", article, saved: next })).status, 200);
      const read = await fetch(origin + "/zh/posts/garden", { headers: { cookie: other } });
      assert.equal(read.status, 200);
      assert.ok(
        (await read.text()).includes('aria-pressed="' + next + '" data-article="' + article + '"'),
      );
    });
    const theme = run % 2 ? "light" : "dark";
    await timed("preference", async () => {
      assert.equal((await me(reader, { op: "preference", theme })).status, 200);
      const read = await fetch(origin + "/account", { headers: { cookie: other } });
      assert.ok((await read.text()).includes('data-theme="' + theme + '"'));
    });
    await timed("dashboard", async () => {
      await dash.goto("/_emdash/admin/", { waitUntil: "commit" });
      await dash.locator('chiehark-tasks a[href*="members"]').waitFor();
      await dash
        .locator("main h2")
        .filter({ hasText: /概览|Overview/ })
        .waitFor();
      await dash.locator('main a[href*="/content/posts/"]:not([href$="new"])').first().waitFor();
    });
    const slug = "bench-" + crypto.randomUUID();
    const draft = await call(writer, base, { slug, locale: "zh", data: { title: slug } });
    assert.equal(draft.status, 201);
    const id = draft.json.data.item.id,
      path = base + "/" + id;
    try {
      await timed("save", async () => {
        assert.equal(
          (await call(writer, path, { data: { title: slug + " saved" } }, "PUT")).status,
          200,
        );
        assert.equal((await call(writer, path)).json.data.item.data.title, slug + " saved");
      });
      await timed("review", async () => {
        assert.equal((await me(writer, { op: "review", id, version: 2 })).status, 200);
        const queue = (await call(editor, "/api/tasks")).json.tasks;
        assert.equal(
          queue.filter((t) => t.id === id && t.version === 2 && t.title === slug + " saved").length,
          1,
        );
      });
    } finally {
      await call(admin, path, undefined, "DELETE");
    }
  }
  const stats = Object.fromEntries(
    Object.entries(samples).map(([name, values]) => [
      name,
      { ms: values, p95: [...values].sort((a, b) => a - b)[Math.ceil(0.95 * count) - 1] },
    ]),
  );
  console.log(
    JSON.stringify(
      {
        environment: "Local production preview, one browser, sequential pilot",
        node: process.version,
        arch: process.arch,
        count,
        stats,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await me(reader, {
    op: "preference",
    lang: original?.lang ?? "zh",
    theme: original?.theme ?? "system",
  });
  await me(reader, { op: "save", article, saved });
}
