import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as fc from "fast-check";
import { article, facets, feed, home, list } from "../src/server/posts";
import { maintain } from "../src/server/translation";

let db: DatabaseSync;
const inference = vi.fn();
vi.mock("cloudflare:workers", () => ({
  env: {
    DB: {
      prepare: (query: string) => ({
        bind(...args: (string | number)[]) {
          const q = db.prepare(query);
          return {
            first: async () => q.get(...args) ?? null,
            run: async () => ({ meta: q.run(...args) }),
            all: async () => ({ results: q.all(...args) }),
          };
        },
      }),
    },
    AI: { run: (...args: unknown[]) => inference(...args) },
  },
}));

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY,disabled INT,name TEXT,role INT,email TEXT,email_verified INT,data TEXT);
    CREATE TABLE revisions(id TEXT PRIMARY KEY,data TEXT);
    CREATE TABLE ec_posts(id TEXT PRIMARY KEY,locale TEXT,slug TEXT,status TEXT,author_id TEXT,translation_group TEXT,version INTEGER DEFAULT 1,title TEXT,content TEXT,draft_revision_id TEXT,live_revision_id TEXT,published_at TEXT,deleted_at TEXT);
    CREATE TABLE _emdash_comments(id TEXT PRIMARY KEY,parent_id TEXT,collection TEXT,content_id TEXT,status TEXT,created_at TEXT);
  `);
  for (const name of ["0001", "0002", "0005"])
    db.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  inference.mockReset().mockResolvedValue({ translated_text: "Flower" });
});
afterEach(() => db.close());

function post(id: string, locale = "zh", group = id, featured = false, status = "published") {
  const source = { title: locale === "zh" ? "花" + id : "Human", content: [], featured };
  db.prepare("INSERT INTO revisions VALUES(?,?)").run("r" + id, JSON.stringify(source));
  db.prepare(
    "INSERT INTO ec_posts(id,locale,slug,status,translation_group,live_revision_id,published_at) VALUES(?,?,?,?,?,?,?)",
  ).run(id, locale, id, status, group, "r" + id, id);
}

test("only a live article starts translation and duplicate runners take a single lease", async () => {
  post("01", "zh", "01", false, "scheduled");
  await maintain();
  expect(inference).not.toHaveBeenCalled();
  expect(await article("en", "01")).toBeNull();
  db.exec("UPDATE ec_posts SET status='published'");
  expect((await article("en", "01"))?.title).toBe("花01");
  await Promise.all([maintain(), maintain()]);
  expect(inference).toHaveBeenCalledTimes(1);
  expect(await article("en", "01")).toMatchObject({ title: "Flower", machine: 1 });
  expect((await list("en", new URLSearchParams({ q: "flower" })))[0].total).toBe(1);
  expect(await article("zh", "01")).toMatchObject({ title: "花01", machine: 0 });
});

test("translation finishing after publication changes cannot overwrite newer work", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("human", "unpublish", "update", "delete"),
      fc.uuid(),
      async (state, title) => {
        db.exec("DELETE FROM ck_translation;DELETE FROM ec_posts;DELETE FROM revisions;");
        post("origin");
        inference.mockImplementationOnce(async () => {
          if (state === "human") post("translated", "en", "origin");
          if (state === "unpublish") db.exec("UPDATE ec_posts SET status='draft'");
          if (state === "delete") db.exec("UPDATE ec_posts SET deleted_at='now'");
          if (state === "update") {
            db.prepare("INSERT INTO revisions VALUES('next',?)").run(JSON.stringify({ title }));
            db.exec("UPDATE ec_posts SET live_revision_id='next',version=version+1");
          }
          return { translated_text: "stale" };
        });
        await maintain();
        const visible = await article("en", "origin");
        expect(visible?.title).toBe(
          state === "human" ? "Human" : state === "update" ? title : undefined,
        );
        expect(
          db.prepare("SELECT result FROM ck_translation WHERE result IS NOT NULL").get(),
        ).toBeUndefined();
      },
    ),
    { seed: 377, numRuns: 32 },
  );
});

test("an older featured set never displaces the six newest ordinary articles", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 2, max: 16 }), async (n) => {
      db.exec("DELETE FROM ec_posts;DELETE FROM revisions;");
      for (let i = 0; i < n + 7; i++) post(String(10 + i), "zh", String(10 + i), i < n);
      const cards = await home("zh");
      expect(cards.map((p) => p.id)).toEqual(
        [n + 9, n + 16, n + 15, n + 14, n + 13, n + 12, n + 11].map(String),
      );
    }),
    { seed: 125, numRuns: 16 },
  );
});

test("a shared slug in the other language cannot redirect readers to an unrelated translation group", async () => {
  await fc.assert(
    fc.asyncProperty(fc.uuid(), async (shared) => {
      db.exec("DELETE FROM ec_posts;DELETE FROM revisions;");
      post("original", "zh", "a");
      post("english", "en", "a");
      post("unrelated", "en", "b");
      db.prepare("UPDATE ec_posts SET slug=? WHERE id<>'english'").run(shared);
      expect(await article("zh", shared)).toMatchObject({ article: "a", otherSlug: "english" });
      expect(await article("en", "english")).toMatchObject({ article: "a", otherSlug: shared });
      expect(await article("en", shared)).toMatchObject({ article: "b" });
    }),
    { seed: 446, numRuns: 8 },
  );
});

test("legacy taxonomy filters require a live member of the article group", async () => {
  db.exec(
    "CREATE TABLE taxonomies(id TEXT,name TEXT,slug TEXT); CREATE TABLE content_taxonomies(entry_id TEXT,collection TEXT,taxonomy_id TEXT);",
  );
  post("one");
  post("two", "en", "one");
  post("private", "zh", "private", false, "draft");
  await fc.assert(
    fc.asyncProperty(fc.constantFrom("tag", "category"), fc.uuid(), async (name, slug) => {
      db.exec("DELETE FROM taxonomies; DELETE FROM content_taxonomies;");
      db.prepare("INSERT INTO taxonomies VALUES('t',?,?)").run(name, slug);
      db.exec("INSERT INTO content_taxonomies VALUES('private','posts','t')");
      const params = new URLSearchParams({ [name]: slug });
      expect(await list("en", params)).toEqual([]);
      db.exec("INSERT INTO content_taxonomies VALUES('one','posts','t')");
      expect((await list("en", params)).map((p) => p.id)).toEqual(["two"]);
    }),
    { seed: 879, numRuns: 10 },
  );
});

test("timed-out inference leaves the source readable and a later attempt can finish", async () => {
  post("late");
  vi.useFakeTimers();
  try {
    inference.mockImplementationOnce(() => new Promise(() => {}));
    const pending = maintain();
    await vi.advanceTimersByTimeAsync(15001);
    await pending;
    expect(await article("en", "late")).toMatchObject({ title: "花late", machine: 0 });
    await maintain();
    expect(inference).toHaveBeenCalledTimes(1);
    db.exec("UPDATE ck_translation SET retry=unixepoch()-1");
    await maintain();
    expect(await article("en", "late")).toMatchObject({ title: "Flower", machine: 1 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("pages, facets and feeds agree on the live language and exclude private text", async () => {
  db.exec(`INSERT INTO ck_invite(email,role,expires,nonce) VALUES('member@example.test',10,unixepoch()+60,'invite');
    INSERT INTO user VALUES('member','Reader','member@example.test',1,NULL,0,0)`);
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.constantFrom("human", "machine", "stale", "source"), {
        minLength: 13,
        maxLength: 34,
      }),
      async (kinds) => {
        db.exec("DELETE FROM ck_saved; DELETE FROM ec_posts; DELETE FROM revisions");
        const ids: string[] = [];
        const expected: string[] = [];
        for (const [i, kind] of kinds.entries()) {
          const group = String(10 + i),
            id = group + "zh",
            other = group + "en";
          post(id, "zh", group);
          post(other, "en", group, false, kind === "human" ? "published" : "draft");
          const text = (word: string) =>
            JSON.stringify({
              title: word,
              topic: word,
              content: [{ children: [{ text: "雾" + word }] }],
            });
          db.prepare("UPDATE revisions SET data=? WHERE id=?").run(text("原文"), "r" + id);
          db.prepare("UPDATE revisions SET data=? WHERE id=?").run(
            text(kind === "human" ? "English" : "private"),
            "r" + other,
          );
          if (kind !== "source")
            db.prepare(
              "INSERT INTO ck_translation(entry,revision,locale,result) VALUES(?,?,'en',?)",
            ).run(
              id,
              kind === "stale" ? "outdated" : "r" + id,
              text(kind === "machine" ? "English" : "private"),
            );
          const chosen = kind === "human" ? other : id;
          ids.push(chosen);
          if (i % 2 === 0) {
            db.prepare("INSERT INTO ck_saved(user_id,article) VALUES('member',?)").run(group);
            if (kind === "human" || kind === "machine") expected.push(chosen);
          }
        }
        db.exec("UPDATE ec_posts SET published_at='2026-11-30',title='private'");
        expect((await feed("en")).map((p) => p.slug)).toEqual(ids.slice(0, 20));
        expect((await facets("en")).some((c) => c.topic === "private")).toBe(false);
        expect(await list("en", new URLSearchParams({ q: "private" }))).toEqual([]);
        for (const page of [1, 2, 3]) {
          const params = new URLSearchParams({
            q: "雾english",
            topic: "原文",
            date: "2026-11",
            page: String(page),
          });
          const cards = await list("en", params, "member");
          expect(cards.map((p) => [p.id, p.total])).toEqual(
            expected.slice((page - 1) * 12, page * 12).map((id) => [id, expected.length]),
          );
          expect(
            (await list("zh", new URLSearchParams({ page: String(page), q: "雾" }))).map(
              (p) => p.article,
            ),
          ).toEqual(ids.slice((page - 1) * 12, page * 12).map((id) => id.slice(0, 2)));
        }
      },
    ),
    { seed: 4829, numRuns: 32 },
  );
});
