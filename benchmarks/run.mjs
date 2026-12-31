import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { origin, login, member, call, me, get } from "../tests/local.mjs";

const load = process.argv[2] === "--load";
const count = Number(process.argv[load ? 3 : 2] || 5);
const rates = load ? (process.argv[4] || "2,5,10").split(",").map(Number) : [0];
const clients = load ? Number(process.argv[5] || 2) : 1;
assert.ok(Number.isInteger(count) && count > 0 && count <= (load ? 300 : 30));
assert.ok(Number.isInteger(clients) && clients >= 1 && clients <= 8);
if (load)
  assert.ok(
    rates.every(
      (rate, i) => Number.isInteger(rate) && rate > 0 && rate <= 100 && (!i || rates[i - 1] < rate),
    ),
  );
const base = "/_emdash/api/content/posts";
const admin = await login("admin@example.test");
const writer = await member(admin, 20, "writer@example.test");
const editor = await member(admin, 40, "editor@example.test");
const article = get(
  "SELECT translation_group FROM ec_posts WHERE slug='garden' AND locale='zh'",
).translation_group;
const browser = await chromium.launch({ channel: process.env.CI ? "chromium" : "chrome" });
const cleanup = [];
const check = async (promise, status = 200) => {
  const res = await promise;
  assert.equal(res.status, status);
  return res.json;
};
async function actor(index) {
  const email = "measure-" + index + "@example.test";
  const reader = await member(admin, 10, email),
    other = await login(email);
  const user = get("SELECT id FROM user WHERE email=?", email).id;
  const original = get("SELECT * FROM ck_pref WHERE id=?", user);
  const originalSaved = !!get(
    "SELECT 1 FROM ck_saved WHERE user_id=? AND article=?",
    user,
    article,
  );
  const page = await browser.newPage({ baseURL: origin }),
    dash = await browser.newPage({ baseURL: origin });
  for (const p of [page, dash]) p.setDefaultTimeout(10000);
  const i = admin.indexOf("=");
  await dash
    .context()
    .addCookies([
      { url: origin, name: admin.slice(0, i), value: admin.slice(i + 1), httpOnly: true },
    ]);
  const slug = "bench-" + crypto.randomUUID();
  const draft = await check(call(writer, base, { slug, locale: "zh", data: { title: slug } }), 201);
  const id = draft.data.item.id,
    path = base + "/" + id;
  cleanup.push(async () => {
    await check(call(admin, path, undefined, "DELETE"));
    await check(me(reader, { op: "save", article, saved: originalSaved }));
    await check(me(reader, { op: "preference", theme: original?.theme ?? "system" }));
  });
  const read = async (path, part) => {
    const res = await fetch(origin + path, {
      headers: { cookie: other },
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(res.status, 200);
    assert.ok((await res.text()).includes(part));
  };
  let saved = originalSaved,
    theme = original?.theme,
    version = draft.data.item.version,
    title = slug;
  const operations = {
    async article() {
      await page.goto("/zh/posts/letter", { waitUntil: "commit" });
      await page.getByRole("heading", { name: "写给读者的第一封信" }).waitFor();
      await page.getByText("你好，欢迎来这里坐坐。", { exact: false }).waitFor();
    },
    async search() {
      await page.locator("form button").click();
      await page.locator("h3").filter({ hasText: "十二月，花开在窗台上" }).waitFor();
      await page.getByText("共 1 篇文章").waitFor();
    },
    async bookmark() {
      saved = !saved;
      await check(me(reader, { op: "save", article, saved }));
      await read("/zh/posts/garden", 'aria-pressed="' + saved + '" data-article="' + article + '"');
    },
    async preference() {
      theme = theme === "dark" ? "light" : "dark";
      await check(me(reader, { op: "preference", theme }));
      await read("/account", 'data-theme="' + theme + '"');
    },
    async dashboard() {
      await dash.goto("/_emdash/admin/", { waitUntil: "commit" });
      await dash.locator('chiehark-tasks a[href*="members"]').waitFor();
      await dash
        .locator("main h2")
        .filter({ hasText: /概览|Overview/ })
        .waitFor();
      await dash.locator('main a[href*="/content/posts/"]:not([href$="new"])').first().waitFor();
    },
    async save() {
      title = slug + " revision " + (version + 1);
      const content = [
        {
          _type: "block",
          _key: "p",
          style: "normal",
          markDefs: [],
          children: [{ _type: "span", _key: "s", text: title + " 中英文正文。", marks: [] }],
        },
      ];
      await check(call(writer, path, { data: { title, content } }, "PUT"));
      const item = (await check(call(writer, path))).data.item;
      assert.equal(item.version, version + 1);
      assert.equal(item.data.title, title);
      assert.deepEqual(item.data.content, content);
      version = item.version;
    },
    async review() {
      await check(me(writer, { op: "review", id, version }));
      const queue = (await check(call(editor, "/api/tasks"))).tasks.filter((t) => t.id === id);
      assert.equal(queue.length, 1);
      assert.equal(queue[0].version, version);
      assert.equal(queue[0].title, title);
    },
  };
  async function prepare(name) {
    if (name === "search") {
      await page.goto("/zh/articles");
      await page.locator("#q").fill("花");
      await page.locator("[name=topic]").selectOption("生活");
      await page.locator("[name=date]").selectOption("2026-12");
    }
    if (name === "review") await operations.save();
  }
  return { operations, prepare, busy: false };
}

const round = (n) => Math.round(n * 100) / 100;
const workers = [];
async function run(name, rate) {
  const duration = 1000 * count,
    total = rate ? count * rate : count;
  const raw = [],
    tasks = [];
  if (rate)
    for (const a of workers) {
      await a.prepare(name);
      await a.operations[name]();
      await a.prepare(name);
    }
  const started = performance.now();
  const execute = async (a, row, due) => {
    a.busy = true;
    try {
      if (!rate) await a.prepare(name);
      const start = performance.now();
      row.lag = rate ? round(start - due) : 0;
      await a.operations[name]();
      row.ms = round(performance.now() - (rate ? due : start));
      if (rate) await a.prepare(name);
    } catch (e) {
      row.error = e.name;
      console.error(name, e.name, e.code || "");
    } finally {
      a.busy = false;
    }
  };
  for (let i = 0; i < total; i++) {
    const due = rate ? started + (i * 1000) / rate : 0;
    if (rate) await sleep(Math.max(0, due - performance.now()));
    const a = workers.find((a) => !a.busy),
      row = {};
    raw.push(row);
    if (!a || (rate && performance.now() - due >= 1000 / rate)) row.dropped = true;
    else if (rate) tasks.push(execute(a, row, due));
    else await execute(a, row, due);
  }
  await Promise.all(tasks);
  const span = Math.max(rate ? duration : 0, performance.now() - started);
  const success = raw.filter((r) => !r.dropped && !r.error);
  const values = success.map((r) => r.ms).sort((a, b) => a - b);
  const dropped = raw.filter((r) => r.dropped).length,
    errors = total - success.length - dropped;
  const p95 = values[Math.ceil(0.95 * values.length) - 1] ?? null;
  const result = {
    rate,
    total,
    dropped,
    errors,
    p95,
    completedPerSecond: round((success.length * 1000) / span),
    spanMs: round(span),
    raw,
  };
  if (rate) result.withinBudget = !dropped && !errors && p95 !== null && p95 <= 500;
  if (errors || (!rate && dropped)) process.exitCode = 1;
  console.error(name, rate, "p95", p95, "dropped", dropped, "errors", errors);
  return result;
}
try {
  for (let i = 0; i < clients; i++) workers.push(await actor(i));
  const results = {};
  for (const name of Object.keys(workers[0].operations)) {
    results[name] = [];
    for (const rate of rates) results[name].push(await run(name, rate));
  }
  console.log(
    JSON.stringify(
      {
        mode: load ? "fixed arrival pilot" : "sequential pilot",
        count,
        clients,
        rates,
        environment: "Local Cloudflare preview",
        node: process.version,
        arch: process.arch,
        browser: browser.version(),
        commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await Promise.all(cleanup.map((fn) => fn()));
}
