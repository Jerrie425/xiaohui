// Only counters and a fixed vocabulary survive a local analysis. Neither the
// message nor arbitrary words from it are stored in the style signal.
export type Feature = {
  id: string;
  n: number;
  q: number;
  e: number;
  end: number;
  emoji: number;
  marker: string;
};
export type Note = {
  id: string;
  text: string;
  member: string;
  expires: number;
};
const prefix = "xiaohui.learn.v2.";
const markers = [
  "好呢好呢",
  "真的啊",
  "我靠",
  "我的天",
  "服了",
  "嘿嘿",
  "哈哈",
  "嘻嘻",
  "好呀",
  "行啊",
  "好呢",
  "行吧",
  "是嘛",
  "好的",
  "嗯嗯",
  "哦哦",
  "好嘞",
  "好哒",
  "笑死",
  "真的吗",
  "确实",
  "啊这",
  "咋啦",
  "对呀",
  "好耶",
  "可恶",
  "ok",
  "lol",
  "haha",
  "yep",
];
export function privateLine(text: string) {
  return /(?:密码|口令|验证码|密钥|身份证|银行卡|电话|住址|🔑|sk-[0-9a-z_-]{10,}|gh[pousr]_|github_pat_|BEGIN .*PRIVATE KEY|https?:\/\/|\S+@\S+|\d{7,}|(?:\d[\s-]*){10,})/iu.test(
    text,
  );
}
export function observeLine(id: string, raw: string): Feature | undefined {
  const text = raw.trim();
  if (
    !id ||
    !text ||
    text.length > 300 ||
    privateLine(text) ||
    !/[\p{L}\p{Emoji_Presentation}]/u.test(text)
  )
    return;
  const n = Array.from(text).length;
  return {
    id,
    n,
    q: +/[?？]/.test(text),
    e: +/[!！]/.test(text),
    end: +/[。！.!?？…]$/u.test(text),
    emoji: +/\p{Extended_Pictographic}/u.test(text),
    marker: markers.find((m) => text.toLowerCase().includes(m)) || "",
  };
}
export function profileOf(rows: Feature[]) {
  if (rows.length < 3) return "";
  const sorted = rows.map((f) => f.n).sort((a, b) => a - b);
  const fill = new Map<string, number>();
  for (const row of rows)
    if (markers.includes(row.marker))
      fill.set(row.marker, 1 + (fill.get(row.marker) || 0));
  const common = [...fill]
    .filter(([, n]) => n >= 2 && n >= rows.length * 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([m]) => m);
  const share = (key: "q" | "e" | "end" | "emoji") =>
    rows.reduce((n, f) => n + f[key], 0) / rows.length;
  return [
    "常用长度约 " + sorted[Math.floor((sorted.length - 1) / 2)] + " 字",
    share("end") < 0.34
      ? "句尾常省标点"
      : share("end") > 0.66
        ? "句尾常有标点"
        : "",
    share("q") < 0.16 ? "很少追问" : share("q") > 0.5 ? "会用短问句接话" : "",
    share("e") > 0.35 ? "常用感叹号" : "",
    share("emoji") > 0.25
      ? "常用表情"
      : share("emoji") < 0.1
        ? "很少用表情"
        : "",
    common.length ? "偶尔说「" + common.join("、") + "」，避免重复" : "",
  ]
    .filter(Boolean)
    .join("，");
}
// Votes are fixed categories and length bands, never model-authored text.
// Keeping checkpoints in the same value makes each training update atomic.
export const choices = [
  "like",
  "short",
  "expand",
  "warm",
  "direct",
  "noQuestion",
] as const;
export type Choice = (typeof choices)[number];
type Vote = { id: number; value: Choice; size: number };
type Frame = { rows: Feature[]; votes: Vote[]; updated: number };
type Learning = Frame & { undo: Frame[] };
function frame(value: any): Frame {
  const rows: Feature[] = Array.isArray(value?.rows)
    ? value.rows
        .slice(-120)
        .filter(
          (f: Feature) =>
            f &&
            typeof f.id === "string" &&
            f.id.length <= 190 &&
            Number.isInteger(f.n) &&
            f.n > 0 &&
            f.n <= 300 &&
            [f.q, f.e, f.end, f.emoji].every((n) => n === 0 || n === 1),
        )
        .map(({ id, n, q, e, end, emoji, marker }: Feature) => ({
          id,
          n,
          q,
          e,
          end,
          emoji,
          marker: markers.includes(marker) ? marker : "",
        }))
    : [];
  const votes: Vote[] = Array.isArray(value?.votes)
    ? value.votes
        .slice(-30)
        .filter(
          (f: Vote) =>
            f &&
            Number.isSafeInteger(f.id) &&
            f.id > 0 &&
            choices.includes(f.value) &&
            [1, 2, 3].includes(f.size),
        )
        .map(({ id, value, size }: Vote) => ({ id, value, size }))
    : [];
  return {
    rows,
    votes,
    updated: Number.isSafeInteger(value?.updated) ? value.updated : 0,
  };
}
export function training(key: string): Learning {
  try {
    const raw = JSON.parse(localStorage.getItem(prefix + key) || "null");
    return {
      ...frame(Array.isArray(raw) ? { rows: raw } : raw),
      undo: Array.isArray(raw?.undo) ? raw.undo.slice(-3).map(frame) : [],
    };
  } catch {
    return { ...frame({}), undo: [] };
  }
}
export function learned(key: string): Feature[] {
  return training(key).rows;
}
function storeFrame(key: string, state: Learning) {
  localStorage.setItem(prefix + key, JSON.stringify(state));
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("xiaohui-training", { detail: key }));
  return state;
}
function save(key: string, state: Learning, patch: Partial<Frame>) {
  return storeFrame(key, {
    ...frame({ ...state, ...patch, updated: Date.now() }),
    undo: [...state.undo, frame(state)].slice(-3),
  });
}
export function rewind(key: string) {
  const state = training(key);
  const past = state.undo.at(-1);
  return past
    ? storeFrame(key, { ...past, undo: state.undo.slice(0, -1) })
    : state;
}
export function vote(key: string, id: number, value: Choice, length: number) {
  const state = training(key);
  if (!Number.isSafeInteger(id) || id <= 0 || !choices.includes(value))
    return state;
  const prior = state.votes.find((v) => v.id === id);
  const votes = state.votes.filter((v) => v.id !== id);
  if (prior?.value !== value)
    votes.push({ id, value, size: length <= 12 ? 1 : length <= 34 ? 2 : 3 });
  return save(key, state, { votes: votes.slice(-30) });
}
export function hints(votes: Vote[]) {
  const recent = votes.slice(-12).reverse();
  const result: string[] = [];
  const instruction = recent.find(
    (v) => v.value === "short" || v.value === "expand",
  );
  if (instruction)
    result.push(
      instruction.value === "short" ? "回答再短一点" : "可以多讲两句",
    );
  else {
    const likes = recent
      .filter((v) => v.value === "like")
      .map((v) => v.size)
      .sort();
    if (likes.length >= 2)
      result.push(
        ["更喜欢短句", "喜欢一两句完整的话", "喜欢讲得具体一些"][
          likes[Math.floor(likes.length / 2)] - 1
        ],
      );
  }
  const tone = recent.find((v) => v.value === "warm" || v.value === "direct");
  if (tone) result.push(tone.value === "warm" ? "多一点体贴" : "直接说重点");
  if (recent.some((v) => v.value === "noQuestion")) result.push("少用问句收尾");
  return result;
}
export function guidance(key: string, learn: boolean) {
  const state = training(key);
  return [learn ? profileOf(state.rows) : "", ...hints(state.votes)]
    .filter(Boolean)
    .join("，")
    .slice(0, 220);
}
export function train(key: string, items: { id: string; text: string }[]) {
  const state = training(key);
  const old = state.rows;
  const seen = new Set(old.map((f) => f.id));
  const add: Feature[] = [];
  for (const row of items) {
    const f = observeLine(row.id, row.text);
    if (f && !seen.has(row.id)) {
      add.push(f);
      seen.add(row.id);
    }
  }
  const next = [...old, ...add].slice(-120);
  if (add.length) save(key, state, { rows: next });
  return next;
}
export function clearLearning(key?: string) {
  if (key) localStorage.removeItem(prefix + key);
  else
    for (const k of Object.keys(localStorage))
      if (k.startsWith(prefix)) localStorage.removeItem(k);
}
export function validNotes(raw: unknown, now = Date.now()): Note[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (n: Note) =>
        n &&
        typeof n.id === "string" &&
        typeof n.text === "string" &&
        n.text.trim() &&
        n.text.length <= 120 &&
        !privateLine(n.text) &&
        typeof n.member === "string" &&
        /^(?:[a-f0-9]{16})?$/.test(n.member) &&
        (n.expires === 0 ||
          (Number.isSafeInteger(n.expires) && n.expires > now)),
    )
    .slice(-12);
}
export function forSpeaker(notes: Note[], member = "", now = Date.now()) {
  return validNotes(notes, now)
    .filter((n) => !n.member || n.member === member)
    .sort((a, b) => +!!a.member - +!!b.member)
    .slice(-6)
    .map((n) => n.text);
}
