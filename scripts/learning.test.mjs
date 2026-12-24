import assert from "node:assert/strict";
import {
  observeLine,
  training,
  vote,
  rewind,
  hints,
  guidance,
  train,
  profileOf,
  learned,
  validNotes,
  forSpeaker,
  clearLearning,
} from "../src/learning.ts";
const storage = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.assign(storage, {
    getItem: (k) => storage[k] ?? null,
    setItem: (k, v) => (storage[k] = v),
    removeItem: (k) => delete storage[k],
  }),
  configurable: true,
});
for (const text of [
  "",
  "密码请看下面",
  "a@demo.invalid",
  "12345678901",
  "https://example.org",
  "🔑",
  "a".repeat(301),
]) {
  assert.equal(observeLine("abc", text), undefined);
}
const sample = ["你好周末见", "好呢好呢，真不错！", "好呢好呢我知道啦"].map(
  (text, i) => ({ id: String(i), text }),
);
assert.equal(profileOf(train("one", sample.slice(0, 2))), "");
const counts = train("one", sample);
assert.equal(counts.length, 3);
assert.match(profileOf(counts), /好呢好呢/);
assert.ok(!JSON.stringify(storage).includes("周末见"));
assert.ok(!JSON.stringify(storage).includes("我知道啦"));
assert.equal(learned("two").length, 0);
const many = Array.from({ length: 160 }, (_, i) => ({
  id: "a" + i,
  text: "好呀",
}));
assert.equal(train("two", many).length, 120);
assert.equal(learned("two")[0].id, "a40");
const member = "a".repeat(16),
  other = "b".repeat(16);
const all = { id: "1", text: "更喜欢短回答", member: "", expires: 0 };
const note = { ...all, id: "2", text: "在准备考试", member, expires: 1100 };
const notes = [all, note, { ...note, id: "3", text: "private", member: other }];
assert.deepEqual(forSpeaker(notes, member, 1000), [all.text, note.text]);
assert.deepEqual(forSpeaker(notes, member, 1100), [all.text]);
assert.deepEqual(forSpeaker(notes, "", 1000), [all.text]);
assert.deepEqual(
  validNotes([
    { ...all, text: " " },
    { ...all, member: "untrusted" },
    { ...all, text: "验证码" },
  ]),
  [],
);
assert.equal(validNotes(Array(18).fill(all)).length, 12);
assert.equal(
  forSpeaker([...Array(12).fill(all), note], member, 1000).at(-1),
  note.text,
);
assert.equal(training("one").undo.length, 2);
assert.equal(rewind("one").rows.length, 2);
assert.equal(learned("two").length, 120);
vote("one", 1, "like", 9);
vote("one", 2, "like", 7);
assert.match(guidance("one", false), /更喜欢短句/);
vote("one", 2, "warm", 9);
vote("one", 3, "short", 15);
vote("one", 4, "expand", 20);
assert.equal(training("one").undo.length, 3);
assert.deepEqual(hints(training("one").votes), ["可以多讲两句", "多一点体贴"]);
assert.ok(!guidance("two", false));
assert.deepEqual(hints(rewind("one").votes), ["回答再短一点", "多一点体贴"]);
vote("one", 3, "short", 15);
assert.equal(guidance("one", false), "多一点体贴");
assert.ok(!JSON.stringify(storage).includes("我知道啦"));
storage["xiaohui.learn.v2.legacy"] = JSON.stringify(counts);
assert.equal(learned("legacy").length, 3);
assert.equal(training("legacy").votes.length, 0);
clearLearning("one");
assert.equal(rewind("one").rows.length, 0);
assert.equal(learned("one").length, 0);
assert.equal(learned("two").length, 120);
clearLearning();
assert.equal(learned("two").length, 0);
console.log("Style signals, erasure, per-member and expiring notes passed.");
