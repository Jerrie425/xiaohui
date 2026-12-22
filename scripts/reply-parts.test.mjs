import assert from "node:assert/strict";
import { canonical, planReply, replyPart } from "../src/replyParts.ts";
const trim = (s) => s.replace(/\s+/g, "");
const long = canonical(
  "这是一个测试。".repeat(90) + "\n" + "📖学习一下".repeat(43),
);
const cases = [
  "哦，好。",
  "哈哈\n那是昨天吧\n你看看\n风停了\n哎",
  "字".repeat(91),
  "请问".repeat(900),
  "一".repeat(81) + "。然后".repeat(33),
  "🙂".repeat(113),
  long,
];
const lines = canonical("笑死了\n你还真带回家了啊");
assert.equal(replyPart(lines, [lines.length], 0, true), lines);
assert.equal(
  replyPart(lines, [lines.length], 0, false),
  "笑死了 你还真带回家了啊",
);
let total = 0;
for (const raw of cases) {
  const s = canonical(raw);
  for (const split of [true, false]) {
    for (const spoken of [true, false]) {
      const cuts = planReply(s, spoken, split);
      const chunks = cuts.map((_, i) => replyPart(s, cuts, i));
      assert.equal(trim(chunks.join("")), trim(s));
      assert.ok(chunks.every((c) => c && !c.includes("\n")));
      if (spoken) assert.ok(chunks.every((c) => Array.from(c).length <= 90));
      else assert.ok(chunks.length <= (split ? 4 : 1));
      for (let i = 0; i <= cuts.length; i++) {
        const next = planReply(s, !spoken, split, cuts.slice(0, i));
        const suffix = next.slice(i).map((_, j) => replyPart(s, next, i + j));
        if (!spoken) assert.ok(suffix.every((c) => Array.from(c).length <= 90));
        assert.equal(
          trim([...chunks.slice(0, i), ...suffix].join("")),
          trim(s),
        );
        total++;
      }
    }
  }
}
assert.equal(planReply("这句有九个字。".repeat(14), true, false)[0] % 7, 0);
console.log(total, "mode changes, no duplicated or missing words");
