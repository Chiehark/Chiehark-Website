import { decode } from "fast-png";
import test from "node:test";
import * as fc from "fast-check";
import assert from "node:assert/strict";
import { call, requestLink, login, me, lastMail, get, origin } from "./local.mjs";

test("one verification token takes effect at most once, public registration stays closed", async () => {
  const email = crypto.randomUUID() + "@example.test";
  const admin = await login("admin@example.test");
  const send = () => requestLink(email);
  assert.equal((await send()).status, 200);
  assert.equal(lastMail(email), undefined);
  assert.equal((await me(admin, { op: "invite", role: 10, email })).status, 200);
  assert.equal((await send()).status, 200);
  const verify = new URL(lastMail(email).split("\n").at(-1));
  assert.equal(verify.origin, origin);
  const route = verify.pathname + verify.search;
  const attempts = await Promise.all([call("", route), call("", route)]);
  const success = attempts
    .flatMap((r) => r.headers.getSetCookie())
    .filter((c) => c.includes("better-auth.session_token="));
  assert.equal(success.length, 1);
  assert.equal(get("SELECT count(*) n FROM users WHERE email=? AND role=10", email).n, 1);
  const cookie = success[0].split(";")[0];
  assert.equal((await call(cookie, "/_emdash/api/dashboard")).status, 403);
  const lastPhoto = await avatars(cookie, email);
  const email2 = crypto.randomUUID() + "@example.test";
  const change = { op: "email", email: email2 };
  const ask = await me(cookie, change);
  assert.equal(ask.json.second, true);
  const proof = { code: lastMail(email).split("\n")[1], newCode: lastMail(email2).split("\n")[1] };
  const before = get("SELECT id FROM user WHERE email=?", email);
  assert.equal((await me(admin, { ...change, ...proof })).status, 403);
  assert.equal((await me(cookie, { ...change, ...proof })).status, 200);
  assert.equal(get("SELECT id FROM users WHERE email=?", email2).id, before.id);
  assert.equal(get("SELECT id FROM user WHERE email=?", email), undefined);
  assert.equal((await me(cookie, { op: "preference", lang: "zh" })).status, 200);
  await fc.assert(
    fc.asyncProperty(fc.uuid(), async (id) => {
      const target = { op: "unlink", id };
      const first = await me(cookie, target);
      const old = lastMail(email2).split("\n")[1];
      const second = await me(cookie, target);
      const latest = lastMail(email2).split("\n")[1];
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      assert.equal((await me(cookie, { ...target, code: old })).status, 403);
      assert.equal(
        (await me(cookie, { op: "cancelConfirmation", challenge: second.json.challenge })).status,
        200,
      );
      assert.equal((await me(cookie, { ...target, code: latest })).status, 403);
    }),
    { seed: 551, numRuns: 5 },
  );
  const remove = {
    op: "delete",
    keepComments: false,
    keepPosts: false,
    snapshot: (await me(cookie, { op: "impact" })).json.snapshot,
  };
  assert.equal((await me(cookie, remove)).json.confirm, true);
  const code = lastMail(email2).split("\n")[1];
  assert.equal((await me(cookie, { ...remove, code })).status, 200);
  assert.equal((await me(cookie, { op: "impact" })).status, 401);
  assert.equal((await fetch(origin + lastPhoto)).status, 404);
});

async function avatars(cookie, email) {
  const route = "/api/avatar";
  const bytes = 160 * 160 * 4;
  const upload = (auth, size = bytes, site = origin, type = "application/octet-stream") =>
    fetch(origin + route + "?id=admin", {
      method: "PUT",
      headers: { cookie: auth, origin: site, "content-type": type },
      body: new Uint8Array(size).fill(173),
    });
  const read = (key) => fetch(origin + key);
  assert.equal((await upload("")).status, 401);
  assert.equal((await upload(cookie, bytes, "https://elsewhere.test")).status, 403);
  assert.equal((await upload(cookie, bytes, origin, "image/png")).status, 400);
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 2 * bytes }).filter((n) => n !== bytes),
      async (n) => assert.equal((await upload(cookie, n)).status, 400),
    ),
    { numRuns: 5, seed: 932 },
  );
  const other = get("SELECT image FROM user WHERE email='admin@example.test'").image;
  const current = () => get("SELECT image FROM user WHERE email=?", email).image;
  const keys = await Promise.all(
    [upload(cookie), upload(cookie)].map(async (job) => {
      const r = await job;
      assert.equal(r.status, 200);
      return (await r.json()).image;
    }),
  );
  const key = current();
  assert.ok(keys.includes(key));
  assert.equal(new Set(keys).size, 2);
  assert.equal((await read(keys.find((k) => k !== key))).status, 404);
  const avatar = await read(key);
  assert.equal(avatar.headers.get("content-type"), "image/png");
  assert.equal(avatar.headers.get("x-content-type-options"), "nosniff");
  const png = decode(new Uint8Array(await avatar.arrayBuffer()));
  assert.deepEqual([png.width, png.height, png.channels], [160, 160, 4]);
  assert.ok(png.data.every((v) => v === 173));
  assert.equal((await me(cookie, { op: "profile", name: "Test" })).status, 200);
  assert.equal(current(), key);
  assert.equal(get("SELECT avatar_url FROM users WHERE email=?", email).avatar_url, key);
  assert.equal(get("SELECT image FROM user WHERE email='admin@example.test'").image, other);
  assert.equal((await call(cookie, route + "?id=admin", null, "DELETE")).status, 204);
  assert.equal((await read(key)).status, 404);
  assert.equal(current(), null);
  assert.equal(get("SELECT image FROM user WHERE email='admin@example.test'").image, other);
  assert.equal((await upload(cookie)).status, 200);
  const last = current();
  assert.equal(
    (await me(cookie, { op: "profile", name: "Test", image: "https://example.test/me.png" }))
      .status,
    200,
  );
  assert.equal((await read(last)).status, 404);
  assert.equal((await upload(cookie)).status, 200);
  return current();
}
