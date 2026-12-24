// Inbound bursts can form one turn. Only use consecutive, independently
// eligible bubbles in this room. Never infer a sender from timing alone.
export type Bubble = {
  id: string;
  text: string;
  side: "in" | "out" | "unknown";
  kind?: "voice" | "picture";
  proof?: string;
  member?: string;
};
export const quietMs = 2200;
const maxWindow = 6500;
export type Pace = "fast" | "natural" | "patient";
export function paceOf(value: unknown): Pace {
  return value === "fast" || value === "patient" ? value : "natural";
}
// This window is for listening, never an artificial typing delay. A full
// answer can come promptly while fragments leave time for a second bubble.
export function listenMs(text: string, pace: Pace = "natural") {
  const value = text.trim();
  if (pace === "fast") return 850;
  const incomplete =
    /[,，、:：…]$|\.{2,}$|^(?:等(?:一)?下|等等|先听我说|听我说完|还有|我跟你说|我想问一下|我还没说完|你先别回|我分几条说|你猜怎么着|那个|对了|就是|然后|话说|其实|还有一件事|还有就是|因为|但是|比如说|wait|one sec|so)[呀哦哈啊~～]*$/iu.test(
      value,
    );
  if (incomplete) return pace === "patient" ? 5600 : 3900;
  if (pace === "patient") return 3500;
  return /[?？]$|^(?:晚安|早安|收到了|谢谢你|好的|好嘞)[哦啦呀啊~～。!！]*$/u.test(
    value,
  )
    ? 1550
    : quietMs;
}
export function sendDelay(
  text: string,
  part: number,
  brief: boolean,
  pace: Pace,
) {
  const length = Array.from(text).length;
  if (brief) return 280;
  const timing = part
    ? 500 + Math.min(1400, length * 46)
    : 1050 + Math.min(1150, length * 36);
  return Math.round(
    timing * (pace === "fast" ? 0.6 : pace === "patient" ? 1.24 : 1),
  );
}
const maxParts = 8;
export type Arrival = { bubble: Bubble; at: number };
export function readTurn(
  first: Bubble,
  visible: Bubble[],
  lookup: (id: string) => Arrival | undefined,
  direct: boolean,
  now: number,
  pace: Pace = "natural",
) {
  const parts = [first];
  const start = visible.findIndex((b) => b.id === first.id);
  const at = lookup(first.id)?.at;
  if (start < 0 || at === undefined || (!direct && !first.member))
    return { parts, remaining: 0 };
  let recent = at;
  let length = first.text.length;
  for (const row of visible.slice(start + 1)) {
    const item = lookup(row.id);
    if (
      !item ||
      row.side !== "in" ||
      row.text !== item.bubble.text ||
      !item.bubble.text.trim() ||
      (!direct &&
        (item.bubble.member !== first.member ||
          (row.member && row.member !== first.member))) ||
      item.at < recent ||
      item.at - recent > listenMs(parts[parts.length - 1].text, pace) ||
      item.at - at > maxWindow ||
      length + 1 + item.bubble.text.length > 8000
    )
      return { parts, remaining: 0 };
    parts.push(item.bubble);
    length += 1 + item.bubble.text.length;
    recent = item.at;
    if (parts.length === maxParts) return { parts, remaining: 0 };
  }
  return {
    parts,
    remaining: Math.max(
      0,
      Math.min(
        at + maxWindow,
        recent + listenMs(parts[parts.length - 1].text, pace),
      ) - now,
    ),
  };
}

export function combine(parts: Bubble[]): Bubble {
  const last = parts[parts.length - 1];
  if (parts.length === 1) return last;
  return {
    ...last,
    text: parts.map((b) => b.text).join("\n"),
    kind: parts.some((b) => b.kind === "picture")
      ? "picture"
      : parts.some((b) => b.kind === "voice")
        ? "voice"
        : undefined,
  };
}
