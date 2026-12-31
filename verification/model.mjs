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
