// One local profile per voice. No pronunciation or tempo settings go to a chat provider.
export type Speech = {
  persona?: "gentle" | "lively" | "wry" | "calm";
  feeling?:
    "happy" | "hurt" | "tease" | "cute" | "serious" | "care" | "ask" | "think";
  pause?: "breath" | "connected";
  pace: "auto" | "easy" | "brisk";
  tone: "auto" | "restrained" | "expressive";
  quality: "balanced" | "fast" | "best";
  lexicon: [string, string][];
};
const prefix = "xiaohui.speech.v1.";
export const standard: Speech = {
  pace: "auto",
  tone: "auto",
  quality: "balanced",
  lexicon: [],
};
const validKey = (id: string) => /^(?:qingyu|v_[a-f0-9]{32})$/.test(id);
export function validReading(value: unknown): value is [string, string] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [from, to] = value;
  return (
    typeof from === "string" &&
    typeof to === "string" &&
    from !== to &&
    /^[\u3400-\u9fffA-Za-z]{1,14}$/.test(from) &&
    /^[\u3400-\u9fff]{1,14}$/.test(to) &&
    !/(密码|口令|验证码|密钥|身份证|银行卡|电话|住址)/u.test(from + to)
  );
}
export function normalizeSpeech(value?: Partial<Speech> | null): Speech {
  const lexicon: [string, string][] = [];
  if (Array.isArray(value?.lexicon))
    for (const entry of value.lexicon) {
      if (validReading(entry) && !lexicon.some(([k]) => k === entry[0]))
        lexicon.push(entry);
      if (lexicon.length >= 16) break;
    }
  const extra = {
    persona: ["gentle", "lively", "wry", "calm"],
    feeling: [
      "happy",
      "hurt",
      "tease",
      "cute",
      "serious",
      "care",
      "ask",
      "think",
    ],
    pause: ["breath", "connected"],
  };
  return {
    ...Object.fromEntries(
      Object.entries(extra).flatMap(([key, choices]) => {
        const choice = value?.[key as keyof Speech];
        return typeof choice === "string" && choices.includes(choice)
          ? [[key, choice]]
          : [];
      }),
    ),
    pace:
      value?.pace === "easy" || value?.pace === "brisk" ? value.pace : "auto",
    tone:
      value?.tone === "expressive" || value?.tone === "restrained"
        ? value.tone
        : "auto",
    quality:
      value?.quality === "fast" || value?.quality === "best"
        ? value.quality
        : "balanced",
    lexicon,
  };
}
export function readSpeech(id: string): Speech {
  try {
    return validKey(id)
      ? normalizeSpeech(JSON.parse(localStorage.getItem(prefix + id) || "null"))
      : standard;
  } catch {
    return standard;
  }
}
export function writeSpeech(id: string, value: Speech) {
  if (!validKey(id)) throw Error("invalid voice");
  const speech = normalizeSpeech(value);
  localStorage.setItem(prefix + id, JSON.stringify(speech));
  updateSpeech();
  return speech;
}
export function clearSpeech(id?: string) {
  clearFeedback(id);
  if (id) {
    if (validKey(id)) localStorage.removeItem(prefix + id);
    return;
  }
  for (const k of Object.keys(localStorage))
    if (k.startsWith(prefix)) localStorage.removeItem(k);
}
export function withSpeech(op: string, args: Record<string, string>) {
  if (
    ![
      "listenDemo",
      "speak",
      "quickVoice",
      "quickPreview",
      "blindMake",
    ].includes(op) ||
    !validKey(args.voice)
  )
    return args;
  const opts = readSpeech(args.voice);
  const learning = preferences(args.voice, sceneFor(args.text || "", opts));
  // Send only matches and never the entire pronunciation dictionary to the renderer.
  const lexicon = opts.lexicon.filter(([key]) => args.text?.includes(key));
  if (
    opts.pace === "auto" &&
    opts.tone === "auto" &&
    opts.quality === "balanced" &&
    !opts.persona &&
    !opts.feeling &&
    !opts.pause &&
    !learning &&
    !lexicon.length
  )
    return args;
  return {
    ...args,
    speechOptions: JSON.stringify({ ...opts, lexicon, learning }),
  };
}

// Keep the last few results in RAM only. Persist bounded votes with a random
// identifier and a coarse scene, never phrases, recordings, room IDs or dates.
type Scene = "bright" | "quiet" | "question" | "neutral";
type Axes = { tempo: number; color: number; pauses: number };
const feedbackPrefix = "xiaohui.voice.votes.v1.";
export const voteLabels = {
  like: "喜欢这版",
  slower: "慢一点",
  faster: "快一点",
  lively: "更有感情",
  calmer: "收一点",
  breathe: "多停顿",
  link: "更连贯",
};
export type Vote = keyof typeof voteLabels;
export type VoiceAxis = keyof Axes;
type Preference = {
  key: string;
  scene: Scene;
  vote: Vote;
  axes: Axes;
  pair?: VoiceAxis;
  rate10?: number;
};
function safeRate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 23 &&
    value <= 70
  );
}
function rateGoal(text: string, seconds: number, direction = 0) {
  // Don't infer syllables from abbreviations, numbers or short reactions.
  const count = text.match(/[㐀-鿿]/gu)?.length ?? 0;
  if (
    count < 5 ||
    /[a-z0-9]/iu.test(text) ||
    !(seconds >= 0.65 && seconds < 41)
  )
    return;
  const measured = count / seconds;
  if (!(measured >= 2 && measured <= 7.6)) return;
  return Math.max(
    23,
    Math.min(70, Math.round(10 * measured * (1 + direction * 0.085))),
  );
}
export function isVoiceAxis(v: unknown): v is VoiceAxis {
  return v === "tempo" || v === "color" || v === "pauses";
}
export type RecentVoice = {
  key: string;
  voice: string;
  text: string;
  type: "preview" | "sent";
  scene: Scene;
  axes: Axes;
  seconds: number;
  levels: number[];
  ticket?: string;
};
let recent: RecentVoice[] = [];
let revision = 0;
const listeners = new Set<() => void>();
function updateSpeech() {
  revision++;
  for (const f of listeners) f();
}
export function watchSpeech(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function speechRevision() {
  return revision;
}
export function recentSpeech(id: string) {
  return recent.filter((r) => r.voice === id);
}
function sceneFor(text: string, opts: Speech): Scene {
  if (opts.feeling) {
    if (opts.feeling === "ask") return "question";
    return ["happy", "tease", "cute"].includes(opts.feeling)
      ? "bright"
      : "quiet";
  }
  if (
    /难过|没事|别急|慢慢|晚安|伤心|委屈|我想想|认真|心疼|不舒服|我在听/u.test(
      text,
    )
  )
    return "quiet";
  if (/[?？]|难道|怎么可能|你确定/u.test(text)) return "question";
  if (/开心|恭喜|太好|笑|好耶|哈[哈啊]|嘿嘿|嘻嘻|好嘛|[!！]/u.test(text))
    return "bright";
  return "neutral";
}
function safeAxis(n: unknown) {
  return typeof n === "number" && Number.isInteger(n) && Math.abs(n) <= 2
    ? n
    : 0;
}
export function feedback(id: string): Preference[] {
  if (!validKey(id)) return [];
  try {
    const list: unknown = JSON.parse(
      localStorage.getItem(feedbackPrefix + id) || "[]",
    );
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.slice(0, 64).flatMap((row) => {
      if (
        typeof row?.key !== "string" ||
        !/^[a-f0-9-]{36}$/.test(row.key) ||
        seen.has(row.key) ||
        !["bright", "quiet", "neutral", "question"].includes(row.scene) ||
        typeof row.vote !== "string" ||
        !Object.hasOwn(voteLabels, row.vote)
      )
        return [];
      seen.add(row.key);
      const axes = row.axes;
      return [
        {
          key: row.key,
          scene: row.scene,
          vote: row.vote,
          ...(safeRate(row.rate10) ? { rate10: row.rate10 } : {}),
          ...(isVoiceAxis(row.pair) ? { pair: row.pair } : {}),
          axes: {
            tempo: safeAxis(axes?.tempo),
            color: safeAxis(axes?.color),
            pauses: safeAxis(axes?.pauses),
          },
        },
      ];
    });
  } catch {
    return [];
  }
}
export function preferences(
  id: string,
  scene: Scene,
): (Axes & { rate10?: number }) | undefined {
  const rows = feedback(id);
  if (!rows.length) return;
  const sum = { tempo: 0, color: 0, pauses: 0 };
  const weights = { ...sum };
  let rateSum = 0,
    rateWeight = 0;
  // More recent judgements on similar lines count the most. Opposing votes
  // can cancel, and a "like" also reinforces neutral settings.
  for (const [i, row] of rows.entries()) {
    const w = Math.pow(0.89, i) * (row.scene === scene ? 1 : 0.42);
    if (safeRate(row.rate10)) {
      rateSum += row.rate10 * w;
      rateWeight += w;
    }
    for (const k of ["tempo", "color", "pauses"] as const) {
      if (row.pair && row.pair !== k) continue;
      if (row.axes[k] || row.vote === "like") {
        sum[k] += w * row.axes[k];
        weights[k] += w;
      }
    }
  }
  const strength = (k: keyof Axes) =>
    Math.max(
      -2,
      Math.min(
        2,
        Math.round(((1.65 * sum[k]) / (0.45 + weights[k])) * 100) / 100,
      ),
    );
  const discrete = (k: keyof Axes) =>
    Math.sign(strength(k)) * Math.round(Math.abs(strength(k)));
  const axes = {
    tempo: discrete("tempo"),
    color: discrete("color"),
    pauses: discrete("pauses"),
  };
  if (!Object.values(axes).some(Boolean)) return;
  return axes.tempo && rateWeight
    ? { ...axes, rate10: Math.round(rateSum / rateWeight) }
    : axes;
}
export function calibratedRate(voice: string, text: string) {
  return preferences(voice, sceneFor(text, readSpeech(voice)))?.rate10;
}
function commitVotes(voice: string, next: Preference[]) {
  if (next.length)
    localStorage.setItem(
      feedbackPrefix + voice,
      JSON.stringify(next.slice(0, 64)),
    );
  else localStorage.removeItem(feedbackPrefix + voice);
  updateSpeech();
}
// A paired choice is local to a voice and a single dimension. No session token,
// sentence, chat metadata, sound, model prompt or per-utterance timestamp is saved.
export function chooseBlind(
  voice: string,
  key: string,
  text: string,
  axis: VoiceAxis,
  direction: -1 | 0 | 1,
  seconds: number,
) {
  if (
    !validKey(voice) ||
    !/^[a-f0-9-]{36}$/.test(key) ||
    !isVoiceAxis(axis) ||
    ![-1, 0, 1].includes(direction) ||
    (direction !== 0 && !(seconds > 0.15 && seconds < 41))
  )
    throw Error("invalid comparison");
  const next = feedback(voice).filter((r) => r.key !== key);
  if (direction) {
    const axes: Axes = { tempo: 0, color: 0, pauses: 0 };
    axes[axis] = direction;
    next.unshift({
      key,
      scene: sceneFor(text, readSpeech(voice)),
      pair: axis,
      vote: "like",
      axes,
      rate10: axis === "tempo" ? rateGoal(text, seconds) : undefined,
    });
  }
  commitVotes(voice, next);
}
export function rateSpeech(key: string, vote: Vote) {
  const item = recent.find((r) => r.key === key);
  if (!item || !Object.hasOwn(voteLabels, vote)) return;
  const rows = feedback(item.voice);
  const undo = rows.some((r) => r.key === key && r.vote === vote);
  const next = rows.filter((r) => r.key !== key);
  const axes =
    vote === "like"
      ? item.axes
      : {
          tempo: vote === "faster" ? 1 : vote === "slower" ? -1 : 0,
          color: vote === "lively" ? 1 : vote === "calmer" ? -1 : 0,
          pauses: vote === "breathe" ? 1 : vote === "link" ? -1 : 0,
        };
  if (!undo)
    next.unshift({
      key,
      scene: item.scene,
      vote,
      axes,
      rate10:
        vote === "like" || axes.tempo
          ? rateGoal(item.text, item.seconds, vote === "like" ? 0 : axes.tempo)
          : undefined,
    });
  commitVotes(item.voice, next);
}
export function clearFeedback(id?: string) {
  if (id) {
    if (!validKey(id)) return;
    localStorage.removeItem(feedbackPrefix + id);
    recent = recent.filter((r) => r.voice !== id);
  } else {
    for (const k of Object.keys(localStorage))
      if (k.startsWith(feedbackPrefix)) localStorage.removeItem(k);
    recent = [];
  }
  updateSpeech();
}
export function observeSpeech(
  op: string,
  args: Record<string, string>,
  result: Record<string, unknown>,
) {
  const preview = op === "listenDemo" || op === "quickPreview";
  if (
    !validKey(args.voice) ||
    args.comparison === "yes" ||
    !(preview
      ? result.status === "ok"
      : (op === "speak" || op === "quickVoice") &&
        result.status === "confirmed")
  )
    return;
  if (args.ticket) {
    const previous = recent.find(
      (r) => r.ticket === args.ticket && r.voice === args.voice,
    );
    if (previous) {
      previous.type = "sent";
      delete previous.ticket;
      updateSpeech();
      return;
    }
  }
  const text = (
    args.text || (typeof result.sentence === "string" ? result.sentence : "")
  ).slice(0, 180);
  if (!text) return;
  const used = args.speechOptions ? JSON.parse(args.speechOptions) : standard;
  const opts = normalizeSpeech(used);
  const learned = used.learning as Partial<Axes> | undefined;
  const axes = {
    tempo:
      opts.pace === "brisk"
        ? 1
        : opts.pace === "easy"
          ? -1
          : safeAxis(learned?.tempo),
    color:
      opts.tone === "expressive"
        ? 1
        : opts.tone === "restrained"
          ? -1
          : safeAxis(learned?.color),
    pauses:
      opts.pause === "breath"
        ? 1
        : opts.pause === "connected"
          ? -1
          : safeAxis(learned?.pauses),
  };
  recent.unshift({
    key: crypto.randomUUID(),
    voice: args.voice,
    text,
    type: preview ? "preview" : "sent",
    axes,
    scene: sceneFor(text, opts),
    seconds: typeof result.seconds === "number" ? result.seconds : 0,
    levels: Array.isArray(result.levels) ? result.levels.slice(0, 64) : [],
    ticket: typeof result.ticket === "string" ? result.ticket : undefined,
  });
  recent = recent.slice(0, 60);
  updateSpeech();
}
