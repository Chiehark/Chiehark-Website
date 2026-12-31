import { test } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { call, login, member, origin } from "./local.mjs";

test("a private upload stays private across direct reads and all image widths", async () => {
  const admin = await login("admin@example.test");
  const writer = await member(admin, 20, "writer@example.test");
  const author = await member(admin, 30, "author@example.test");
  const form = new FormData();
  form.append("deduplicate", "false");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  form.append("file", new Blob([png], { type: "image/png" }), "fixture.png");
  const upload = await fetch(origin + "/_emdash/api/media", {
    method: "POST",
    headers: { origin, cookie: writer, "x-emdash-request": "1" },
    body: form,
  });
  assert.equal(upload.status, 201);
  const { url, id } = (await upload.json()).data.item;
  try {
    const get = async (path, cookie = "") => fetch(origin + path, { headers: { cookie } });
    assert.equal((await get(url, writer)).status, 200);
    assert.equal((await get(url, admin)).status, 200);
    assert.equal((await get(url, author)).status, 404);
    assert.equal((await get(url)).status, 404);
    assert.ok(!(await call(author, "/_emdash/api/media")).json.data.items.some((f) => f.id === id));
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 16, max: 2048 }), async (width) => {
        const transform =
          "/_image?" + new URLSearchParams({ href: url, w: String(width), f: "webp" });
        assert.equal((await get(transform)).status, 404);
        assert.equal((await get(transform, author)).status, 404);
      }),
      { seed: 1081, numRuns: 6, endOnFailure: true },
    );
  } finally {
    assert.equal((await call(admin, "/_emdash/api/media/" + id, undefined, "DELETE")).status, 200);
  }
});
