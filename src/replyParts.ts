// Keep offsets into the exact local proposal, so a switch between voice and
// text can reflow the unconfirmed tail without repeating confirmed words.
export function canonical(raw: string) {
  return raw
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}
function speechLength(text: string) {
  // One voice bar must stay within the native 90-character limit and leave
  // headroom for Mandarin pauses. Prefer a sentence end to a hard cut.
  const chars = Array.from(text);
  if (chars.length <= 90) return text.length;
  const max = Math.min(90, chars.length - 12);
  let cut = 0;
  for (const boundary of [/[。！？!?；;\n]/u, /[，,、：:\s]/u]) {
    for (let i = max - 1; i >= 35; i--) {
      if (!boundary.test(chars[i])) continue;
      cut = i + 1;
      while (cut < 90 && /[”’」』）】]/u.test(chars[cut])) cut++;
      break;
    }
    if (cut) break;
  }
  if (!cut) {
    cut = max;
    while (
      cut > 50 &&
      /[A-Za-z0-9.]/.test(chars[cut - 1]) &&
      /[A-Za-z0-9.]/.test(chars[cut])
    )
      cut--;
  }
  return chars.slice(0, cut).join("").length;
}
export function planReply(
  text: string,
  spoken: boolean,
  split: boolean,
  confirmed: number[] = [],
): number[] {
  const cuts = [...confirmed];
  let start = cuts.at(-1) ?? 0;
  if (!Number.isSafeInteger(start) || start < 0 || start > text.length)
    throw Error("原回复的分段位置不一致");
  while (start < text.length) {
    const rest = text.slice(start);
    const next = rest.indexOf("\n");
    const length = spoken
      ? speechLength(rest)
      : split && next >= 0 && cuts.length < 3
        ? next + 1
        : rest.length;
    if (length <= 0) throw Error("无法对回复分段");
    start += length;
    while (start < text.length && /\s/.test(text[start])) start++;
    cuts.push(start);
  }
  return cuts;
}
export function replyPart(
  text: string,
  cuts: number[],
  part: number,
  spoken = false,
) {
  return text
    .slice(cuts[part - 1] ?? 0, cuts[part])
    .replace(/\n/g, spoken ? "\n" : " ")
    .trim();
}
