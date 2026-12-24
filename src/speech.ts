// One local profile per voice. No pronunciation or tempo settings go to a chat provider.
export type Speech = {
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
  return {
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
  return speech;
}
export function clearSpeech(id?: string) {
  if (id) {
    if (validKey(id)) localStorage.removeItem(prefix + id);
    return;
  }
  for (const k of Object.keys(localStorage))
    if (k.startsWith(prefix)) localStorage.removeItem(k);
}
export function withSpeech(op: string, args: Record<string, string>) {
  if ((op !== "listenDemo" && op !== "speak") || !validKey(args.voice))
    return args;
  const opts = readSpeech(args.voice);
  // Send only matches and never the entire pronunciation dictionary to the renderer.
  const lexicon = opts.lexicon.filter(([key]) => args.text?.includes(key));
  if (
    opts.pace === "auto" &&
    opts.tone === "auto" &&
    opts.quality === "balanced" &&
    !lexicon.length
  )
    return args;
  return { ...args, speechOptions: JSON.stringify({ ...opts, lexicon }) };
}
