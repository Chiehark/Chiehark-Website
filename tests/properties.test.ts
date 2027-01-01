import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as fc from "fast-check";
import { segments, translatePost } from "../src/server/translate";
import { preferences } from "../src/utils/preferences";
import { navLabel } from "../src/emdash/navigation";
import { permitted, action, sensitive } from "../src/server/policy";
import { ownerScope, ownerPredicate, scope } from "../src/emdash/scope";
import {
  DummyDriver,
  Kysely,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  sql,
} from "kysely";

const seed = 16437;
test("editor labels are localized without rewriting custom field names", async () => {
  expect(navLabel("Post", "zh-CN")).toBe("文章");
  expect(navLabel("主题 · Topic", "en")).toBe("Topic");
  await fc.assert(
    fc.property(fc.string(), fc.constantFrom("zh-CN", "en"), (name, lang) => {
      const custom = "My · " + name;
      expect(navLabel(custom, lang)).toBe(custom);
    }),
    { seed: 992, numRuns: 100 },
  );
});
test("saved language and appearance always override stale device settings independently", async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom("light", "dark", "system"),
      fc.constantFrom("zh", "en"),
      fc.oneof(fc.string(), fc.constantFrom("en", "zh", "light", "dark", "system")),
      (theme, lang, stale) => {
        const cookies = { get: () => ({ value: stale }) };
        expect(preferences({ lang, theme }, cookies)).toEqual({ lang, theme });
        expect(preferences({ theme: null, lang }, cookies).theme).toBe(
          ["light", "dark"].includes(stale) ? stale : "system",
        );
        expect(preferences(null, cookies).lang).toBe(stale === "en" ? "en" : "zh");
      },
    ),
    { seed: 5384, numRuns: 100 },
  );
});
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,email_verified INTEGER,role INTEGER,disabled INTEGER DEFAULT 0,data TEXT,avatar_url TEXT);CREATE TABLE ec_posts(id TEXT PRIMARY KEY,status TEXT,version INTEGER,author_id TEXT,title TEXT,content TEXT,draft_revision_id TEXT,live_revision_id TEXT,deleted_at TEXT,scheduled_at TEXT);",
  );
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
  db.exec(readFileSync("migrations/0004.sql", "utf8"));
  return db;
}
test("membership includes disabled identities but excludes pending invitations and deleted accounts", async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.constantFrom("pending", "active", "disabled", "deleted"), { maxLength: 30 }),
      (states) => {
        const db = fixture();
        db.exec(readFileSync("migrations/0003.sql", "utf8"));
        const expected: string[] = [];
        states.forEach((state, i) => {
          const id = String(i),
            email = id + "@example.test";
          db.prepare("INSERT INTO ck_invite VALUES(?,10,unixepoch()+300,NULL,NULL,?)").run(
            email,
            id,
          );
          if (state === "pending") return;
          db.prepare("INSERT INTO user VALUES(?, 'name',?,1,NULL,1,1)").run(id, email);
          if (state === "disabled" || state === "deleted")
            db.prepare("UPDATE users SET disabled=1 WHERE id=?").run(id);
          if (state === "deleted") db.prepare("DELETE FROM user WHERE id=?").run(id);
          else expected.push(id);
        });
        expect(
          db
            .prepare("SELECT id FROM ck_members ORDER BY id")
            .all()
            .map((r) => r.id),
        ).toEqual(expected.sort());
        db.close();
      },
    ),
    { seed: 7241, numRuns: 70 },
  );
});
test("both raw and structured queries scope the current author before sorting and pagination", async () => {
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new SqliteAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new SqliteIntrospector(db),
      createQueryCompiler: () => new SqliteQueryCompiler(),
    },
  });
  await fc.assert(
    fc.asyncProperty(fc.array(fc.uuid(), { minLength: 1, maxLength: 6 }), async (ids) => {
      await Promise.all(
        ids.map((id) =>
          ownerScope.run(id, async () => {
            await Promise.resolve();
            const raw =
              sql`SELECT id FROM ec_posts WHERE deleted_at IS NULL ${ownerPredicate()} LIMIT 10`.compile(
                db,
              );
            const normal = db
              .withPlugin(scope())
              .selectFrom("ec_posts as p")
              .selectAll()
              .limit(8)
              .compile();
            expect(raw.parameters).toEqual([id]);
            expect(raw.sql).toMatch(/author_id=.* LIMIT 10/i);
            expect(normal.sql).toMatch(/"p"."author_id" = \? limit/i);
            expect(normal.parameters[0]).toEqual(id);
          }),
        ),
      );
      expect(ownerScope.getStore()).toBeUndefined();
    }),
    { seed, numRuns: 40 },
  );
  await db.destroy();
});
test("invite consumption, reissue, expiry and revocation are atomic at user creation", async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.constantFrom("claim", "claim", "expire", "cancel", "unverified"), {
        minLength: 1,
        maxLength: 15,
      }),
      fc.constantFrom(10, 20, 30, 40, 50),
      (events, role) => {
        const db = fixture();
        db.prepare(
          "INSERT INTO ck_invite VALUES('one@example.test',?,unixepoch()+300,NULL,NULL,'test')",
        ).run(role);
        let active = true,
          count = 0;
        for (const ev of events) {
          if (ev === "cancel" || ev === "expire") {
            active = false;
            db.exec(
              ev === "cancel"
                ? "DELETE FROM ck_invite"
                : "UPDATE ck_invite SET expires=unixepoch()",
            );
            continue;
          }
          const claim = () =>
            db
              .prepare("INSERT INTO user VALUES(?, 'name','one@example.test',?,NULL,1,1)")
              .run(crypto.randomUUID(), +(ev === "claim"));
          if (active && ev === "claim") {
            claim();
            count++;
            active = false;
            expect(db.prepare("SELECT role FROM users").get()?.role).toBe(role);
          } else expect(claim).toThrow();
          expect(db.prepare("SELECT count(*) n FROM user").get()?.n).toBe(count);
          expect(db.prepare("SELECT count(*) n FROM users").get()?.n).toBe(count);
        }
        db.close();
      },
    ),
    { seed, numRuns: 75 },
  );
});
test("revoked access cancels pending and in-flight reviews until resubmission", async () => {
  await fc.assert(
    fc.property(
      fc.boolean(),
      fc.constantFrom("published", "scheduled"),
      fc.integer({ min: 1, max: 500 }),
      (disabled, status, revision) => {
        const db = fixture();
        db.exec("INSERT INTO users(id,role) VALUES('writer',20)");
        db.prepare(
          "INSERT INTO ec_posts(id,status,version,author_id) VALUES('post','draft',?,'writer')",
        ).run(revision);
        const submit = () =>
          db.exec(
            "INSERT INTO ck_review(entry,owner,version) SELECT id,author_id,version FROM ec_posts",
          );
        const publish = () => db.prepare("UPDATE ec_posts SET status=?").run(status);
        submit();
        db.exec(disabled ? "UPDATE users SET disabled=1" : "UPDATE users SET role=10");
        expect(db.prepare("SELECT 1 FROM ck_review").get()).toBeUndefined();
        expect(submit).toThrow(/revoked/);
        expect(publish).toThrow(/revoked/);
        db.exec("UPDATE users SET role=20,disabled=0");
        expect(publish).toThrow(/Resubmit/);
        submit();
        publish();
        expect(db.prepare("SELECT status FROM ec_posts").get()?.status).toBe(status);
        db.close();
      },
    ),
    { seed: 2307, numRuns: 50 },
  );
});
test("staged changes always invalidate the exact submission, and revoking the last admin fails", async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 1, max: 30 }), fc.string(), (version, title) => {
      const db = fixture();
      db.exec("INSERT INTO users(id,role) VALUES('admin',50),('writer',20)");
      expect(() => db.exec("UPDATE users SET disabled=1 WHERE id='admin'")).toThrow(
        /Last administrator/,
      );
      db.prepare(
        "INSERT INTO ec_posts(id,status,version,author_id,title) VALUES('post','draft',?,'writer',?)",
      ).run(version, title);
      const submit =
        "INSERT INTO ck_review(entry,owner,version,revision,title,content) SELECT id,author_id,version,draft_revision_id,title,content FROM ec_posts";
      db.exec(submit);
      db.exec("UPDATE ec_posts SET draft_revision_id='other',version=version+1");
      expect(() => db.exec("UPDATE ec_posts SET status='published'")).toThrow(/Resubmit/);
      db.exec(submit);
      db.exec("UPDATE ec_posts SET status='published',live_revision_id=draft_revision_id");
      expect(db.prepare("SELECT count(*) n FROM ck_review").get()?.n).toBe(0);
      db.close();
    }),
    { seed, numRuns: 40 },
  );
});
test("only an administrator can assign a role, and privilege changes always need proof", async () => {
  await fc.assert(
    fc.property(
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: -100, max: 100 }),
      (role, grant) => {
        const request = action.safeParse({ op: "member", role: grant, id: "u", disabled: false });
        expect(request.success).toBe([10, 20, 30, 40, 50].includes(grant));
        if (request.success) {
          expect(permitted(request.data, role)).toBe(role === 50);
          expect(sensitive(request.data)).toBe(true);
        }
      },
    ),
    { seed, numRuns: 500 },
  );
});
test("segmentation is lossless even for supplementary characters and punctuation", async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.constantFrom("🪻", "字", "。", "a", " ", "\n"), {
        minLength: 380,
        maxLength: 1800,
      }),
      (array) => {
        const text = array.join(""),
          parts = segments(text);
        expect(parts.join("")).toBe(text);
        expect(parts.every((p) => Array.from(p).length <= 360 && p.isWellFormed())).toBe(true);
      },
    ),
    { seed },
  );
});
test("only natural language text is translated", async () => {
  await fc.assert(
    fc.asyncProperty(fc.string(), async (code) => {
      const original = {
        title: "Hello",
        excerpt: "Good morning",
        content: [
          { _type: "code", code },
          {
            _type: "block",
            children: [
              { _type: "span", marks: ["code"], text: code },
              { _type: "span", text: "hi" },
            ],
            markDefs: [{ href: "https://example.org" }],
          },
        ],
      };
      const translated = await translatePost(original, async (text) => text.toUpperCase());
      expect(translated.content[0]).toEqual(original.content[0]);
      expect(translated.content[1].children[0].text).toBe(code);
      expect(translated.content[1].markDefs).toEqual(original.content[1].markDefs);
      expect(translated.content[1].children[1].text).toBe("HI");
      expect(original.title).toBe("Hello");
    }),
    { seed },
  );
});
