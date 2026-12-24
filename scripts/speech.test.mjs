import assert from "node:assert/strict";
import {
  readSpeech,
  writeSpeech,
  standard,
  validReading,
  normalizeSpeech,
  withSpeech,
  clearSpeech,
} from "../src/speech.ts";
const store = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.assign(store, {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => (store[k] = v),
    removeItem: (k) => delete store[k],
  }),
});
const id = "v_" + "a".repeat(32),
  all = {
    quality: "best",
    pace: "easy",
    tone: "expressive",
    lexicon: [
      ["AI", "诶爱"],
      ["山城", "山成"],
    ],
  };
assert.deepEqual(readSpeech(id), standard);
assert.deepEqual(
  normalizeSpeech({
    pace: "whatever",
    lexicon: [null, ["key"], [], ["x", "1"]],
  }),
  standard,
);
assert.equal(validReading(["密码", "咪妈"]), false);
assert.equal(validReading(["x", "<tag>"]), false);
assert.equal(validReading(["<|end", "哈"]), false);
assert.throws(() => writeSpeech("../../wrong", all));
writeSpeech(id, all);
assert.deepEqual(readSpeech(id), all);
assert.deepEqual(readSpeech("qingyu"), standard);
const args = { voice: id, text: "这里有AI吗？" };
assert.deepEqual(withSpeech("send", args), args);
const preview = withSpeech("listenDemo", args);
assert.deepEqual(withSpeech("speak", args), preview);
assert.equal(preview.text, args.text);
assert.deepEqual(JSON.parse(preview.speechOptions).lexicon, [all.lexicon[0]]);
assert.ok(!JSON.stringify(preview).includes("山城"));
writeSpeech("qingyu", { ...standard, pace: "brisk" });
clearSpeech(id);
assert.deepEqual(readSpeech(id), standard);
assert.equal(readSpeech("qingyu").pace, "brisk");
clearSpeech();
assert.deepEqual(readSpeech("qingyu"), standard);
console.log(
  "Voice options, preview/dispatch parity, local lexicon and erasure passed.",
);
