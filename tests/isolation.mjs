import { test } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { call, member, me, login, withRejection } from "./local.mjs";
const posts = "/_emdash/api/content/posts";
test("another author's draft does not affect a member's list, dashboard, or revisions", async () => {
  const admin = await login("admin@example.test");
  const writer = await member(admin, 20, "writer@example.test");
  const author = await member(admin, 30, "author@example.test");
  const read = async () => {
    const list = await call(author, posts),
      board = await call(author, "/_emdash/api/dashboard");
    assert.equal(board.status, 200);
    assert.equal(list.status, 200);
    const { recentItems, collections, mediaCount, policyRejections, policyRejectedScheduled } =
      board.json.data;
    return {
      list: list.json.data,
      collections,
      recentItems,
      mediaCount,
      policyRejections,
      policyRejectedScheduled,
    };
  };
  await fc.assert(
    fc.asyncProperty(fc.string({ minLength: 1, maxLength: 36 }), async (title) => {
      const before = await read();
      const slug = "draft-" + crypto.randomUUID();
      const result = await call(writer, posts, {
        data: { title: "Private " + title },
        slug,
        locale: "zh",
      });
      assert.equal(result.status, 201);
      const id = result.json.data.item.id;
      for (const suffix of ["", "/revisions", "/translations"])
        assert.equal((await call(author, posts + "/" + id + suffix)).status, 404);
      const own = await call(writer, posts + "/" + id + "/translations");
      assert.equal(own.status, 200);
      assert.deepEqual(
        own.json.data.translations.map((entry) => entry.id),
        [id],
      );
      assert.deepEqual(await read(), before);
      await withRejection(id, "Private " + slug, async () => {
        const full = await call(admin, "/_emdash/api/dashboard");
        assert.ok(full.json.data.policyRejections.some((x) => x.id === id));
        assert.deepEqual(await read(), before);
      });
      const review = await me(writer, { op: "review", id, version: 1 });
      assert.equal(review.status, 200);
      assert.equal(
        (await call(writer, posts + "/" + id, { data: { title: "Changed" } }, "PUT")).status,
        200,
      );
      assert.equal((await call(admin, posts + "/" + id + "/publish", {})).status, 409);
      assert.equal((await call(admin, posts + "/" + id, undefined, "DELETE")).status, 200);
      assert.deepEqual(await read(), before);
    }),
    { numRuns: 3, seed: 16437, endOnFailure: true },
  );
});
