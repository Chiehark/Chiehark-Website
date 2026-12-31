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
});
