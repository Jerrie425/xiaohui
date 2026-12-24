import assert from "node:assert/strict";
import {
  clearFeedback,
  chooseBlind,
  calibratedRate,
  clearSpeech,
  readSpeech,
  writeSpeech,
  standard,
  feedback,
  rateSpeech,
  recentSpeech,
  observeSpeech,
  preferences,
  withSpeech,
  normalizeSpeech,
} from "../src/speech.ts";
const store = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.assign(store, {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => (store[k] = v),
    removeItem: (k) => delete store[k],
  }),
});
const voice = "v_" + "d".repeat(32),
  other = "qingyu";
const raw = { voice, text: "这是只留在内存的台词。", pin: "private-room" };
const add = (op = "quickPreview", overrides = {}, status = "ok") => {
  const args = withSpeech(op, { ...raw, ...overrides });
  observeSpeech(op, args, {
    status,
    levels: [4, 46, 70],
    seconds: 2.6,
    ticket: "cc",
  });
  return recentSpeech(voice)[0];
};
assert.deepEqual(
  normalizeSpeech({ feeling: "wrong", persona: 1, pause: [], lexicon: [] }),
  standard,
);
assert.deepEqual(withSpeech("quickPreview", raw), raw);
assert.deepEqual(add("listenDemo", { comparison: "yes" }), undefined);
assert.deepEqual(add("speak", {}, "uncertain"), undefined);
assert.deepEqual(add("quickVoice", {}, "fallback"), undefined);
const first = add();
assert.equal(first.type, "preview");
assert.deepEqual(first.levels, [4, 46, 70]);
rateSpeech(first.key, "slower");
assert.equal(feedback(voice).length, 1);
assert.ok(preferences(voice, "neutral").tempo < 0);
assert.equal(feedback(other).length, 0);
assert.ok(
  !JSON.stringify(store).includes(raw.text) &&
    !JSON.stringify(store).includes(raw.pin),
);
const opts = JSON.parse(withSpeech("quickVoice", raw).speechOptions);
assert.equal(opts.learning.tempo, -1);
assert.deepEqual(withSpeech("quickVoice", raw), withSpeech("listenDemo", raw));
const sent = add("quickVoice", { ticket: "cc" }, "confirmed");
assert.equal(sent.key, first.key);
assert.equal(sent.type, "sent");
assert.equal(recentSpeech(voice).length, 1);
rateSpeech(first.key, "faster");
assert.equal(feedback(voice).length, 1);
assert.equal(preferences(voice, "neutral").tempo, 1);
rateSpeech(first.key, "faster");
assert.equal(feedback(voice).length, 0);
assert.equal(preferences(voice, "neutral"), undefined);
const preset = {
  ...standard,
  persona: "calm",
  feeling: "tease",
  pause: "breath",
  pace: "easy",
};
writeSpeech(voice, preset);
assert.deepEqual(readSpeech(voice), preset);
const second = add("speak", {}, "confirmed");
rateSpeech(second.key, "like");
assert.equal(preferences(voice, "bright").pauses, 1);
assert.equal(preferences(voice, "bright").tempo, -1);
writeSpeech(voice, standard);
for (let i = 0; i < 70; i++) {
  const which = add("speak", { text: "为什么呀？" }, "confirmed");
  rateSpeech(which.key, "lively");
}
assert.equal(feedback(voice).length, 64);
assert.equal(recentSpeech(voice).length, 60);
assert.equal(preferences(voice, "question").color, 2);
assert.ok(!JSON.stringify(store).includes("为什么"));
clearFeedback(voice);
assert.equal(recentSpeech(voice).length, 0);
assert.equal(feedback(voice).length, 0);
writeSpeech(voice, preset);
add();
rateSpeech(recentSpeech(voice)[0].key, "link");
clearSpeech();
assert.equal(feedback(voice).length, 0);
assert.equal(recentSpeech(voice).length, 0);
assert.deepEqual(readSpeech(voice), standard);
console.log(
  "Per-utterance votes, undo, limited storage, voice separation and preview equivalence passed.",
);

const firstKey = crypto.randomUUID(),
  secondKey = crypto.randomUUID();
const line = "明天我会在楼下等你的。";
chooseBlind(voice, firstKey, line, "tempo", -1, 2.5);
chooseBlind(other, secondKey, line, "tempo", 1, 1.8);
assert.equal(calibratedRate(voice, line), 40);
assert.equal(calibratedRate(other, line), 56);
assert.equal(preferences(voice, "neutral").tempo, -1);
assert.equal(preferences(other, "neutral").tempo, 1);
assert.equal(preferences(voice, "neutral").color, 0);
const bKey = crypto.randomUUID();
chooseBlind(voice, bKey, line, "pauses", -1, 3.1);
assert.equal(calibratedRate(voice, line), 40);
assert.equal(preferences(voice, "neutral").pauses, -1);
assert.equal(preferences(voice, "neutral").tempo, -1);
assert.equal(
  JSON.parse(withSpeech("blindMake", { voice, text: line }).speechOptions)
    .learning.rate10,
  40,
);
assert.ok(!JSON.stringify(store).includes(line));
chooseBlind(voice, firstKey, line, "tempo", 0, 0);
assert.equal(calibratedRate(voice, line), undefined);
assert.equal(preferences(voice, "neutral").pauses, -1);
assert.equal(feedback(voice).length, 1);
assert.equal(calibratedRate(other, line), 56);
assert.throws(() => chooseBlind(voice, bKey, line, "unknown", 1, 2.3));
assert.throws(() => chooseBlind(voice, bKey, line, "tempo", 1, Infinity));
assert.throws(() => chooseBlind(voice, "private words", line, "tempo", 1, 2.3));
chooseBlind(voice, bKey, "今天在 A 区 12 号出口等你。", "tempo", -1, 3.1);
assert.equal(calibratedRate(voice, line), undefined);
clearSpeech();
assert.equal(feedback(other).length, 0);
console.log(
  "Blind A/B choice, reversible pace targets and per-voice calibration passed.",
);
