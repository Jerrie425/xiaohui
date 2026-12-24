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
export function learned(key: string): Feature[] {
  try {
    const items = JSON.parse(localStorage.getItem(prefix + key) || "[]");
    return items
      .slice(-120)
      .filter(
        (f: Feature) =>
          f &&
          typeof f.id === "string" &&
          Number.isInteger(f.n) &&
          f.n > 0 &&
          f.n <= 300 &&
          [f.q, f.e, f.end, f.emoji].every((n) => n === 1 || n === 0),
      );
  } catch {
    return [];
  }
}
export function train(key: string, items: { id: string; text: string }[]) {
  const old = learned(key);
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
  if (add.length) localStorage.setItem(prefix + key, JSON.stringify(next));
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
