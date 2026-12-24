import assert from "node:assert/strict";
import {
  groupRule,
  validAlias,
  addressesSomeoneElse,
  shouldReply,
  nextCorrection,
  RoomPool,
} from "../src/participation.ts";

const alias = "Mia (A)+";
const mentions = { mode: "mention", alias };
const smart = { mode: "smart", alias: "小回" };
const msg = (text, member = "1", id = "last") => ({
  id,
  side: "in",
  member,
  text,
});
assert.deepEqual(groupRule({ mode: "bad", alias: 9 }), {
  mode: "all",
  alias: "",
});
for (const value of [
  "",
  "   ",
  "\u200b",
  "@me",
  "＠别名",
  "a\nb",
  "x".repeat(49),
])
  assert.equal(validAlias(value), false);
for (const s of [
  "@Mia (A)+ 你好",
  "hey,＠Ｍｉａ (A)+？",
  "消息。@mia (a)+\u2005你好",
])
  assert.equal(shouldReply(mentions, msg(s), []), true, s);
for (const s of [
  "@Mia (A)++",
  "@Mia AA",
  "x@mia (a)+",
  "Mia (A)+",
  "@other hello",
])
  assert.equal(shouldReply(mentions, msg(s), []), false, s);
assert.equal(addressesSomeoneElse(mentions, "@另一位 你呢"), true);
assert.equal(addressesSomeoneElse(mentions, "给 @Mia (A)+ 的"), false);
assert.equal(addressesSomeoneElse(groupRule(), "@另一位 你呢"), false);
for (const s of [
  "大家想吃啥呢",
  "@小回 在不",
  "小回，你觉得呢",
  "Anyone know why?",
])
  assert.equal(shouldReply(smart, msg(s), []), true, s);
for (const s of [
  "@小回声 你好",
  "请 @别人 说说大家去不去？",
  "我一会儿来",
  "小回家了",
])
  assert.equal(shouldReply(smart, msg(s), []), false, s);
const echo = { id: "me", side: "out", text: "左边那个" };
const part = msg("你为什么选这个");
const previous = { member: "1", at: 100, echo: "me" };
const decide = (m, between = [], now = 200) =>
  shouldReply(smart, m, [echo, ...between, m], previous, now);
assert.equal(decide(part), true);
assert.equal(decide(part, [msg("对了", "1", "x")]), true);
assert.equal(decide(part, [msg("你们在哪", "2", "x")]), false);
assert.equal(
  decide(part, [{ id: "unknown", side: "unknown", text: "" }]),
  false,
);
assert.equal(decide(msg("收到")), false);
assert.equal(decide(msg("你怎么想的", "2")), false);
assert.equal(decide(part, [], 180101), false);
assert.equal(decide(part, [], 91), false);
assert.equal(shouldReply(smart, part, [part], previous, 200), false);
const wrong = msg("改成明天", "1", "b");
assert.equal(nextCorrection([part, wrong], part, false), wrong);
assert.equal(
  nextCorrection([part, { ...wrong, member: "2" }], part, false),
  undefined,
);
assert.equal(
  nextCorrection([part, { ...wrong, member: "2" }], part, true)?.id,
  "b",
);
assert.equal(nextCorrection([part, echo, wrong], part, false), undefined);
assert.equal(nextCorrection([part, msg("好的")], part, false), undefined);

const open = msg("谁知道怎么导出？", "1", "x");
const solved = msg("我知道，我已经发你了", "2", "y");
const addressed = msg("@小回 你帮我看看", "1", "z");
assert.equal(shouldReply(smart, open, [open, solved]), false);
assert.equal(
  shouldReply(smart, open, [open, { ...solved, member: "1" }]),
  true,
);
assert.equal(
  shouldReply(smart, open, [open, { ...solved, text: "我也想知道" }]),
  true,
);
assert.equal(shouldReply(smart, addressed, [addressed, solved]), true);
assert.equal(shouldReply(groupRule(), open, [open, solved]), true);
assert.equal(
  nextCorrection([part, msg("还有就是时间变了")], part, false)?.text,
  "还有就是时间变了",
);
assert.equal(
  shouldReply(mentions, { ...msg("@Mia (A)+"), kind: "picture" }, []),
  false,
);
assert.equal(
  shouldReply(smart, { ...msg("大家知道几点吗？"), kind: "picture" }, []),
  false,
);
const pool = new RoomPool(3),
  active = new Set(),
  starts = [];
let peak = 0;
const jobs = Array.from({ length: 16 }, (_, i) =>
  pool.run("P" + (i % 5), async () => {
    const id = i % 5;
    assert.ok(!active.has(id));
    active.add(id);
    peak = Math.max(peak, active.size);
    starts.push(i);
    try {
      await new Promise((r) => setTimeout(r, id === 0 ? 10 : 2));
      if (i === 3) throw Error("cancelled");
    } finally {
      active.delete(id);
    }
    return i;
  }),
);
const settled = await Promise.allSettled(jobs);
assert.deepEqual(
  settled.filter((x) => x.status === "rejected").map((x) => x.reason.message),
  ["cancelled"],
);
assert.equal(peak, 3);
for (let i = 0; i < 5; i++)
  assert.deepEqual(
    starts.filter((a) => a % 5 === i),
    jobs.map((_, n) => n).filter((a) => a % 5 === i),
  );
assert.equal(active.size, 0);
console.log("Group addressing, corrections and bounded per-room FIFO passed.");
