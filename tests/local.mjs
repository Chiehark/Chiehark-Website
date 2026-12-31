import { DatabaseSync } from "node:sqlite";
import { globSync } from "node:fs";
import assert from "node:assert/strict";
import { loadEnvFile } from "node:process";
loadEnvFile(".dev.vars");
export const origin = "http://localhost:4321";
assert.equal(process.env.BETTER_AUTH_URL, origin);
assert.equal(process.env.LOCAL_MAILBOX, "1");
const dbs = globSync(".cloudflare/state/v3/d1/*/*.sqlite").filter(
  (f) => !f.endsWith("metadata.sqlite"),
);
assert.equal(dbs.length, 1);
const db = new DatabaseSync(dbs[0], { readOnly: true });
export async function withRejection(id, reason, check) {
  const data = new DatabaseSync(dbs[0]);
  const name = "emdash:scheduled-policy-rejection:posts:" + id;
  const value = JSON.stringify({
    collection: "posts",
    id,
    reason,
    rejectedAt: new Date().toISOString(),
  });
  data.prepare("INSERT INTO options(name,value) VALUES(?,?)").run(name, value);
  try {
    return await check();
  } finally {
    data.prepare("DELETE FROM options WHERE name=? AND value=?").run(name, value);
    data.close();
  }
}
export const lastMail = (email) =>
  db.prepare("SELECT body FROM ck_mail WHERE email=? ORDER BY rowid DESC LIMIT 1").get(email)?.body;
export async function call(cookie, route, body, method = body ? "POST" : "GET") {
  const headers = { origin, cookie, "x-emdash-request": "1" };
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(origin + route, {
    method,
    headers,
    body: body && JSON.stringify(body),
    redirect: "manual",
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}
export async function throttled(start) {
  let r = await start();
  for (let attempt = 0; r.status === 429 && attempt < 2; attempt++) {
    const wait = Number(r.headers.get("x-retry-after") || r.headers.get("retry-after") || 60);
    await new Promise((resolve) => setTimeout(resolve, 1000 * (wait + 1)));
    r = await start();
  }
  return r;
}
export const requestLink = (email) => {
  assert.match(email, /@example\.test$/);
  return throttled(() =>
    call("", "/api/auth/sign-in/magic-link", { email, callbackURL: "/account" }),
  );
};
export async function login(email) {
  const r = await requestLink(email);
  assert.equal(r.status, 200);
  const url = new URL(lastMail(email).split("\n").at(-1));
  assert.equal(url.origin, origin);
  const res = await throttled(() => call("", url.pathname + url.search));
  assert.equal(res.status, 302);
  const cookie = res.headers
    .getSetCookie()
    .find((s) => s.includes("better-auth.session_token="))
    ?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}
export const me = (cookie, action) => call(cookie, "/api/me", action);
export async function member(admin, role, email) {
  if (!db.prepare("SELECT 1 FROM users WHERE role=? AND email=? AND disabled=0").get(role, email)) {
    const result = await me(admin, { op: "invite", email, role });
    assert.equal(result.status, 200);
  }
  return login(email);
}
export const get = (q, ...args) => db.prepare(q).get(...args);
