// Inbound bursts can form one turn. Only use consecutive, independently
// eligible bubbles in this room. Never infer a sender from timing alone.
export type Bubble = {
  id: string;
  text: string;
  side: "in" | "out" | "unknown";
  kind?: "voice";
  proof?: string;
  member?: string;
};
export const quietMs = 2200;
const maxWindow = 6500;
const maxParts = 8;
export type Arrival = { bubble: Bubble; at: number };
export function readTurn(
  first: Bubble,
  visible: Bubble[],
  lookup: (id: string) => Arrival | undefined,
  direct: boolean,
  now: number,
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
      item.at - recent > quietMs ||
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
    remaining: Math.max(0, Math.min(at + maxWindow, recent + quietMs) - now),
  };
}

export function combine(parts: Bubble[]): Bubble {
  const last = parts[parts.length - 1];
  if (parts.length === 1) return last;
  return {
    ...last,
    text: parts.map((b) => b.text).join("\n"),
    kind: parts.some((b) => b.kind === "voice") ? "voice" : undefined,
  };
}
