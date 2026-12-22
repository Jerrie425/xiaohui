import assert from "node:assert/strict";
import { readTurn, combine, quietMs } from "../src/turn.ts";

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
console.log("17 turn checks passed");
