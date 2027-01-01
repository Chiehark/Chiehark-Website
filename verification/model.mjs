import { socialProfiles } from "../src/utils/social.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
// Finite-state exploration. IDs 0 and 1 represent two devices competing for one invitation.
// Revision numbers are bounded to 0, 1, 2. -1 denotes a missing snapshot.
const initial = {
  invite: true,
  member: -1,
  active: false,
  rev: 0,
  review: -1,
  live: -1,
  pending: -1,
  translation: -1,
  human: false,
};
function* successors(s) {
  if (s.invite) {
    for (const member of [0, 1]) yield ["claim", { ...s, member, invite: false, active: true }];
    yield ["expire", { ...s, invite: false }];
  }
  if (s.active) {
    yield ["disable", { ...s, active: false, review: -1 }];
    if (s.review >= 0) yield ["retract", { ...s, review: -1 }];
    if (s.rev < 2) yield ["edit", { ...s, rev: s.rev + 1, review: -1 }];
    yield ["submit", { ...s, review: s.rev }];
    if (s.review === s.rev) yield ["publish", { ...s, live: s.rev, review: -1, translation: -1 }];
  } else if (s.member !== -1) yield ["reactivate", { ...s, active: true }];
  if (s.live >= 0) {
    yield ["enqueue", { ...s, pending: s.live }];
    yield ["human", { ...s, human: true, translation: -1 }];
    yield ["withdraw", { ...s, live: -1, translation: -1, human: false }];
  }
  if (s.pending >= 0)
    yield [
      "finish",
      { ...s, pending: -1, translation: s.pending === s.live && !s.human ? s.live : s.translation },
    ];
}
const seen = new Set(),
  queue = [initial];
let edges = 0;
while (queue.length) {
  const s = queue.pop(),
    key = JSON.stringify(s);
  if (seen.has(key)) continue;
  seen.add(key);
  for (const [action, t] of successors(s)) {
    edges++;
    if (s.member !== -1) assert.equal(s.member, t.member);
    if (action === "publish") assert.ok(s.active && s.review === s.rev && t.live === s.review);
    if (!s.active) assert.ok(!["edit", "submit", "publish"].includes(action));
    if (action === "reactivate" || action === "retract") assert.equal(t.review, -1);
    assert.ok(t.review < 0 || (t.active && t.review === t.rev));
    assert.ok(t.translation < 0 || (!t.human && t.live === t.translation));
    queue.push(t);
  }
}
console.log({ states: seen.size, transitions: edges });

// The avatar key is a capability. Model each committed batch as one transition.
// Explore all interleavings up to four operations on two owners against the actual trigger.
const db = new DatabaseSync(":memory:");
db.exec(
  "PRAGMA foreign_keys=ON; CREATE TABLE user(id TEXT PRIMARY KEY,image TEXT); INSERT INTO user(id) VALUES ('A'),('B')",
);
db.exec(readFileSync("migrations/0006.sql", "utf8"));
let checked = 0;
function explore(owners, depth) {
  if (depth === 4) return;
  for (const owner of Object.keys(owners))
    for (const op of ["upload", "rename", "remove", "delete"]) {
      const expected = { ...owners };
      const key = owner + depth;
      db.exec("SAVEPOINT step");
      if (op === "upload") {
        db.prepare("INSERT OR REPLACE INTO ck_avatar(user_id,id,png) VALUES(?,?,X'01')").run(
          owner,
          key,
        );
        expected[owner] = key;
      }
      if (op === "remove") expected[owner] = null;
      if (op === "delete") {
        db.prepare("DELETE FROM user WHERE id=?").run(owner);
        delete expected[owner];
      } else
        db.prepare("UPDATE user SET image=? WHERE id=?").run(
          expected[owner] && "/api/avatar?id=" + expected[owner],
          owner,
        );
      assert.deepEqual(
        Object.fromEntries(
          db
            .prepare("SELECT user_id,id FROM ck_avatar")
            .all()
            .map((r) => [r.user_id, r.id]),
        ),
        Object.fromEntries(Object.entries(expected).filter(([, value]) => value)),
      );
      checked++;
      explore(expected, depth + 1);
      db.exec("ROLLBACK TO step; RELEASE step");
    }
}
explore({ A: null, B: null }, 0);
db.close();
console.log({ avatarTransitions: checked });

// Independently toggle each field between absent, valid and an off-site link.
// Every state must emit exactly the configured network subset, in display order.
const networks = ["twitter", "github", "facebook", "instagram", "youtube", "linkedin"];
const domains = [
  "x.com",
  "github.com",
  "facebook.com",
  "instagram.com",
  "youtube.com",
  "linkedin.com",
];
for (let state = 0; state < 3 ** networks.length; state++) {
  const profile = {},
    expected = [];
  networks.forEach((key, i) => {
    const choice = Math.floor(state / 3 ** i) % 3;
    if (choice === 1) {
      profile[key] = "Sam";
      expected.push(domains[i]);
    }
    if (choice === 2) profile[key] = "https://" + domains[i] + ".invalid/Sam";
  });
  assert.deepEqual(
    socialProfiles(profile).map((x) => new URL(x.href).hostname),
    expected,
  );
}
console.log({ footerStates: 3 ** networks.length });
