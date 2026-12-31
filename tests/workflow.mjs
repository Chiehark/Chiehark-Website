import test from "node:test";
import assert from "node:assert/strict";
import { call, member, login, me, lastMail, origin, get } from "./local.mjs";
const base = "/_emdash/api/content/posts";
const adminEmail = "admin@example.test";
const uid = () => crypto.randomUUID();
const page = async (path, cookie = "") => {
  const r = await fetch(origin + path, { headers: { cookie } });
  return { status: r.status, text: await r.text() };
};
const verify = async (cookie, email, body) => {
  const first = await me(cookie, body);
  assert.equal(first.json.confirm, true);
  const code = lastMail(email).split("\n")[1];
  const result = await me(cookie, { ...body, code });
  assert.notEqual((await me(cookie, { ...body, code })).status, 200);
  return result;
};
test("invitation, revocation, private publishing and both locales share the discussion", async () => {
  const admin = await login(adminEmail);
  const writer = await member(admin, 20, "writer@example.test");
  const editor = await member(admin, 40, "editor@example.test");
  const reader = await member(admin, 10, "reader@example.test");
  assert.equal((await call(reader, base)).status, 403);
  assert.equal((await call("", base)).status, 401);
  assert.equal((await call("", "/_emdash/api/setup/dev-bypass")).status, 403);
  assert.equal((await me(writer, { op: "invite", email: "x@example.test", role: 50 })).status, 403);
  const slug = "shared-" + uid();
  const title = "测试 · " + uid();
  const draft = await call(writer, base, { slug, locale: "zh", data: { title, excerpt: "test" } });
  assert.equal(draft.status, 201);
  const id = draft.json.data.item.id;
  const url = base + "/" + id;
  assert.equal((await page("/zh/posts/" + slug)).status, 404);
  assert.equal((await me(writer, { op: "review", id, version: 1 })).status, 200);
  assert.equal((await call(editor, "/api/tasks")).json.tasks.filter((t) => t.id === id).length, 1);
  assert.equal((await call(editor, url + "/publish", {})).status, 200);
  const article = get("SELECT translation_group FROM ec_posts WHERE id=?", id).translation_group;
  const en = "/en/posts/" + slug,
    zh = "/zh/posts/" + slug;
  assert.ok((await page(en)).text.includes(title));
  const saves = await Promise.all([
    me(reader, { op: "save", article, saved: true }),
    me(reader, { op: "save", article, saved: true }),
  ]);
  assert.deepEqual(
    saves.map((x) => x.status),
    [200, 200],
  );
  assert.equal(get("SELECT count(*) n FROM ck_saved WHERE article=?", article).n, 1);
  assert.ok((await page(en, reader)).text.includes('aria-pressed="true" data-article='));
  const comment = uid();
  assert.equal((await me("", { op: "comment", article, parent: null, body: "no" })).status, 401);
  assert.equal(
    (await me(reader, { op: "comment", article, parent: null, body: comment })).status,
    200,
  );
  const parent = get("SELECT id FROM _emdash_comments WHERE body=?", comment).id;
  const reply = uid();
  assert.equal((await me(editor, { op: "comment", article, parent, body: reply })).status, 200);
  for (const path of [zh, en]) {
    const html = (await page(path)).text;
    assert.ok(html.includes(comment) && html.includes(reply));
  }
  assert.equal((await me(reader, { op: "remove", id: parent })).status, 200);
  assert.ok((await page(en)).text.includes(reply));
  assert.ok(!(await page(zh)).text.includes(comment));
  assert.equal((await call(editor, url + "/unpublish", {})).status, 200);
  assert.equal((await page(zh)).status, 404);
  assert.equal(
    (await me(reader, { op: "comment", article, parent: null, body: "no" })).status,
    409,
  );
  const profile = await call(writer, "/_emdash/api/auth/me");
  const writerId = profile.json.data.id;
  const submit = () =>
    me(writer, {
      op: "review",
      id,
      version: get("SELECT version FROM ec_posts WHERE id=?", id).version,
    });
  assert.equal((await submit()).status, 200);
  const demotion = await verify(admin, adminEmail, {
    op: "member",
    id: writerId,
    role: 10,
    disabled: false,
  });
  assert.equal(demotion.status, 200);
  assert.equal((await call(writer, url)).status, 403);
  assert.equal(get("SELECT 1 FROM ck_review WHERE entry=?", id), undefined);
  assert.equal((await call(editor, url + "/publish", {})).status, 409);
  assert.equal(
    (await verify(admin, adminEmail, { op: "member", id: writerId, role: 20, disabled: false }))
      .status,
    200,
  );
  assert.equal((await call(writer, url)).status, 200);
  assert.equal((await call(editor, url + "/publish", {})).json.error.code, "RESUBMIT");
  assert.equal((await submit()).status, 200);
  assert.equal((await call(admin, url, undefined, "DELETE")).status, 200);
  const saved = { op: "preference", lang: "en", theme: "dark" };
  assert.equal((await me(reader, saved)).status, 200);
  assert.ok((await page("/account", reader)).text.includes('lang="en" data-theme="dark"'));
  assert.equal((await me(reader, { op: "preference", lang: "zh", theme: "system" })).status, 200);
  const exported = await verify(reader, "reader@example.test", { op: "export" });
  assert.equal(exported.status, 200);
  assert.equal(exported.json.account.length, 1);
  assert.ok(!JSON.stringify(exported.json).includes(adminEmail));
  const session = exported.json.sessions;
  assert.ok(session.length >= 1);
  const mine = await call(reader, "/api/auth/get-session");
  assert.equal((await me(reader, { op: "revoke", id: mine.json.session.id })).status, 200);
  assert.equal((await me(reader, saved)).status, 401);
});
test("all four independent retention choices anonymize identity and preserve other replies", async () => {
  const admin = await login(adminEmail);
  const article = get(
    "SELECT translation_group FROM ec_posts WHERE slug='letter' AND locale='zh'",
  ).translation_group;
  for (const keepComments of [false, true])
    for (const keepPosts of [false, true]) {
      const email = uid() + "@example.test";
      const user = await member(admin, 30, email);
      const { json: profile } = await call(user, "/_emdash/api/auth/me");
      const id = profile.data.id;
      const slug = "retention-" + uid();
      const draft = await call(user, base, { slug, locale: "zh", data: { title: slug } });
      const entry = draft.json.data.item.id;
      assert.equal((await call(user, base + "/" + entry + "/publish", {})).status, 200);
      assert.equal(
        (await me(user, { op: "comment", article, parent: null, body: slug })).status,
        200,
      );
      const parent = get("SELECT id FROM _emdash_comments WHERE body=?", slug).id;
      const reply = uid();
      assert.equal((await me(admin, { op: "comment", article, parent, body: reply })).status, 200);
      const garden = get(
        "SELECT translation_group FROM ec_posts WHERE slug='garden' AND locale='zh'",
      ).translation_group;
      const save = async (article, saved) =>
        assert.equal((await me(user, { op: "save", article, saved })).status, 200);
      await save(article, true);
      const one = (await me(user, { op: "impact" })).json;
      const version = { op: "delete", snapshot: one.snapshot, keepPosts, keepComments };
      assert.equal((await me(user, version)).json.confirm, true);
      const code = lastMail(email).split("\n")[1];
      await save(article, false);
      await save(garden, true);
      const two = (await me(user, { op: "impact" })).json;
      assert.equal(one.saved, two.saved);
      assert.notEqual(one.snapshot, two.snapshot);
      assert.equal((await me(user, { ...version, code })).status, 409);
      const { snapshot } = (await me(user, { op: "impact" })).json;
      const deletion = await verify(user, email, {
        op: "delete",
        snapshot,
        keepPosts,
        keepComments,
      });
      assert.equal(deletion.status, 200);
      assert.equal((await me(user, { op: "impact" })).status, 401);
      assert.equal(get("SELECT 1 FROM user WHERE id=?", id), undefined);
      const board = await call(admin, "/_emdash/api/dashboard");
      assert.equal(board.status, 200);
      assert.equal(board.json.data.userCount, get("SELECT count(*) n FROM user").n);
      assert.equal(get("SELECT count(*) n FROM session WHERE userId=?", id).n, 0);
      const post = get("SELECT status,author_id FROM ec_posts WHERE id=?", entry);
      assert.equal(!!post, keepPosts);
      if (post) assert.equal(post.author_id, null);
      const comment = get("SELECT body,author_user_id FROM _emdash_comments WHERE id=?", parent);
      assert.equal(comment.body, keepComments ? slug : "");
      assert.equal(comment.author_user_id, null);
      assert.equal(
        get("SELECT count(*) n FROM _emdash_comments WHERE parent_id=? AND body=?", parent, reply)
          .n,
        1,
      );
      if (post)
        assert.equal((await call(admin, base + "/" + entry, undefined, "DELETE")).status, 200);
      for (const c of [parent, get("SELECT id FROM _emdash_comments WHERE body=?", reply).id])
        await me(admin, { op: "remove", id: c });
    }
});
