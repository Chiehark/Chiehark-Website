import assert from "node:assert/strict";
import test from "node:test";
import { worker } from "../tests/miniflare.mjs";

// Each build runs in a new in-memory D1 database. No writes to the local preview.
async function catalog(t, base) {
  const { visit, db } = await worker(t, base);
  const revisions = db.prepare(
    "INSERT INTO revisions(id,collection,entry_id,data) VALUES(?,'posts',?,?)",
  );
  const posts = db.prepare(
    `INSERT INTO ec_posts(id,slug,status,published_at,live_revision_id,locale,translation_group,title,topic,content,excerpt,featured) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  for (let i = 0, batch = []; i < 1200; i++) {
    for (const locale of ["zh", "en"]) {
      const zh = locale === "zh",
        group = "story-" + String(i).padStart(4, "0"),
        id = group + "-" + locale;
      const date = new Date(Date.UTC(2026, 11, 1 - i)).toISOString();
      const title = (zh ? "黄昏中的山谷 " : "Through the valley ") + i;
      const topic = (zh ? ["设计", "旅行", "手记"] : ["Design", "Travel", "Journal"])[i % 3];
      const excerpt = zh ? "一路经过那些熟悉的街道。" : "An essay on familiar streets.";
      const featured = Number(i % 103 === 0);
      const body = (
        zh
          ? "野外的风拂过河流，春天的傍晚，火车开过山谷，我在桥边沿河漫步。"
          : "On a spring evening I watched a train slide through the valley and walked beside the river. "
      ).repeat(4);
      const content = Array.from({ length: 10 }, (_, k) => ({
        _type: "block",
        _key: String(k),
        style: "normal",
        markDefs: [],
        children: [
          {
            _key: "text",
            _type: "span",
            marks: [],
            text: body + (k === 7 && i % 6 === 0 ? (zh ? "薄雾" : "blue haze") : ""),
          },
        ],
      }));
      const draft = i % 11 === 2;
      batch.push(
        revisions.bind(id + "r", id, JSON.stringify({ title, topic, featured, content, excerpt })),
        posts.bind(
          id,
          group,
          draft ? "draft" : "published",
          date,
          draft ? null : id + "r",
          locale,
          group,
          title,
          topic,
          JSON.stringify(content),
          excerpt,
          featured,
        ),
      );
    }
    if (batch.length === 80) await db.batch(batch.splice(0));
  }
  assert.equal(
    await db.prepare("SELECT count(*) n FROM ec_posts WHERE status='published'").first("n"),
    2182,
  );
  return visit;
}

test("bilingual catalog, identical public responses across builds", async (t) => {
  const builds = [await catalog(t)];
  if (process.env.CATALOG_BASE) builds.unshift(await catalog(t, process.env.CATALOG_BASE));
  for (const [name, path, expected] of [
    ["home", "/zh/", "黄昏中的山谷 0"],
    ["article", "/zh/posts/story-0410", "黄昏中的山谷 410"],
    ["search", "/zh/articles?q=薄雾&topic=设计&date=2026-11", "共 4 篇文章"],
    ["keyword", "/en/articles?q=blue+haze", "182 articles"],
    ["all", "/en/articles", "1091 articles"],
    ["feed", "/rss.xml?lang=en", "<item>"],
  ]) {
    const times = builds.map(() => []);
    let reference;
    for (let i = -3; i < 50; i++) {
      const order = [...builds.keys()];
      for (const n of i % 2 ? order.reverse() : order) {
        const start = performance.now(),
          res = await builds[n](path),
          body = await res.text();
        const ms = performance.now() - start;
        assert.equal(res.status, 200, name);
        assert.ok(body.includes(expected), name);
        reference ??= body;
        assert.ok(body === reference, "Response changed on " + name);
        if (i >= 0) times[n].push(+ms.toFixed(3));
      }
    }
    const p95 = times.map(
      (samples) => samples.toSorted((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1],
    );
    console.log(JSON.stringify({ name, p95, times }));
  }
});
