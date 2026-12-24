import { due, reserve, pauseFollowUp } from "../src/schedule.ts";
import assert from "node:assert/strict";
const policy = { daily: true, time: "12:30", idle: true, minutes: 120 };
const t = new Date(2026, 1, 1, 12, 30),
  twoHoursAgo = t.getTime() - 7200000;
const state = reserve(t, {}, "daily");
assert.equal(due(t, policy, {}, false, 0), "daily");
assert.equal(due(t, policy, state, false, 0), undefined);
assert.equal(due(t, policy, {}, false, t.getTime() - 60), undefined);
assert.equal(due(t, policy, {}, true, 0), "hello");
const later = new Date(t.getTime() + 7200000);
assert.equal(due(later, policy, {}, false, t.getTime()), "idle");
assert.equal(due(later, policy, state, false, t.getTime()), undefined);
assert.equal(
  due(later, policy, { ...state, waiting: false }, false, t.getTime()),
  "idle",
);
assert.equal(
  due(
    later,
    policy,
    { ...reserve(t, {}, "idle"), waiting: false },
    false,
    t.getTime(),
  ),
  undefined,
);
assert.equal(
  due(new Date(2026, 1, 1, 22, 10), policy, {}, false, twoHoursAgo),
  undefined,
);
assert.equal(
  due(new Date(2026, 1, 2, 12, 30), policy, state, false, 0),
  undefined,
);
assert.equal(
  due(
    new Date(2026, 1, 2, 12, 30),
    policy,
    { ...state, waiting: false },
    false,
    0,
  ),
  "daily",
);
assert.equal(due(later, policy, state, true, t.getTime()), undefined);
console.log("12 schedule checks passed");

for (const line of [
  "好累，不想说话了",
  "我先去忙了",
  "那晚安啦",
  "我想静静",
  "拜拜",
])
  assert.equal(pauseFollowUp(line), true);
for (const line of ["你怎么不说话了", "你刚刚说晚安了吗？", "后来呢"])
  assert.equal(pauseFollowUp(line), false);
console.log("8 conversation closing checks passed");
