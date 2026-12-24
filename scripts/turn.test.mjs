import assert from "node:assert/strict";
import {
  readTurn,
  combine,
  quietMs,
  paceOf,
  listenMs,
  sendDelay,
} from "../src/turn.ts";

const make = (id, member = "m1", text = id, props = {}) => ({
  id,
  text,
  member,
  side: "in",
  proof: "proof" + id,
  ...props,
});
const a = make("a"),
  b = make("b"),
  c = make("c"),
  other = make("x", "m2"),
  unknown = make("z", "");
const run = (
  rows,
  { direct = false, now = 5000, times = [], blocked = "" } = {},
) =>
  readTurn(
    rows[0],
    rows,
    (id) => {
      const index = rows.findIndex((b) => b.id === id);
      return blocked === id
        ? undefined
        : { bubble: rows[index], at: times[index] ?? index * 500 };
    },
    direct,
    now,
  );
const ids = (...args) =>
  run(...args)
    .parts.map((b) => b.id)
    .join("");
assert.equal(ids([a, b, c]), "abc");
assert.equal(ids([a, b, other, c]), "ab");
assert.equal(ids([a, unknown, c]), "a");
assert.equal(ids([unknown, c]), "z");
assert.equal(ids([unknown, c], { direct: true }), "zc");
assert.equal(ids([a, make("out", "m1", "text", { side: "out" }), b]), "a");
assert.equal(ids([a, make("z", "m1", "", { side: "unknown" }), b]), "a");
assert.equal(ids([a, make("v", "m1", "", { kind: "voice" }), b]), "a");
assert.equal(ids([a, b, c], { blocked: "b" }), "a");
assert.equal(ids([a, b, c], { times: [0, quietMs + 1, quietMs + 2] }), "a");
assert.equal(ids([make("a", "m1", "文".repeat(7999)), b]), "a");
assert.equal(
  ids(Array.from({ length: 12 }, (_, i) => make(String(i)))),
  "01234567",
);
assert.equal(
  ids([a, b, c, make("d"), make("e")], { times: [0, 2100, 4200, 6300, 6600] }),
  "abcd",
);
assert.equal(run([a, b], { now: 505 }).remaining, quietMs - 5);
assert.equal(run([a, b, other], { now: 1000 }).remaining, 0);
assert.deepEqual(combine([a, make("v", "m1", "转写", { kind: "voice" }), c]), {
  ...c,
  kind: "voice",
  text: "a\n转写\nc",
});
assert.equal(combine([a]).proof, a.proof);
assert.equal(paceOf("unrecognized"), "natural");
assert.equal(paceOf("fast"), "fast");
assert.ok(listenMs("我跟你说") > listenMs("你到了吗？"));
assert.ok(listenMs("等一下", "patient") > listenMs("等一下", "natural"));
assert.ok(listenMs("我跟你说", "fast") < listenMs("好的"));
assert.ok(
  sendDelay("行呀", 0, false, "natural") <
    sendDelay("下午再带那本书过来就好", 0, false, "natural"),
);
assert.equal(sendDelay("好的", 0, true, "natural"), 280);
assert.equal(ids([make("a", "m1", "我跟你说"), b], { times: [0, 3500] }), "ab");
assert.equal(
  ids([make("a", "m1", "明天几点？"), b], { times: [0, 1850] }),
  "a",
);
assert.equal(
  ids([make("a", "m1", "等一下"), other, b], { times: [0, 100, 200] }),
  "a",
);
assert.equal(
  run([make("a", "m1", "我跟你说"), make("b", "m1", "还有")], {
    times: [0, 3500],
    now: 3550,
  }).remaining,
  2950,
);
console.log(
  "Burst, adaptive waits, response pace and speaker boundaries passed.",
);
