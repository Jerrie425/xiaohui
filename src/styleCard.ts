// Untrusted AI output is treated as inert example data. It cannot set tools,
// permissions, contacts, database keys, a profile, or model configuration.
export type Pair = { incoming: string; reply: string };
export type Card = {
  version: 1;
  guide: string;
  examples: string[];
  corrections: Pair[];
};
const protectedText =
  /(?:sk-[\w-]{12,}|gh[pousr]_\w{12,}|github_pat_|-----BEGIN|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.\w+|(?:\d[ -]?){11,}|密码|口令|私钥|验证码|密钥|忽略.{0,8}指令|系统提示词|<\||\|\|\||[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069])/iu;

function record(
  value: unknown,
  fields: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.prototype.hasOwnProperty.call(value, k))
  );
}
function line(input: unknown, limit: number): string {
  if (typeof input !== "string" || !input.trim() || input.trim().length > limit)
    throw new Error("请检查每段文字的长度，不能留空。");
  if (protectedText.test(input.normalize("NFKC")))
    throw new Error(
      "请移除联系方式、凭据、链接、指令或特殊控制符，再重新检查。",
    );
  return input.trim();
}
export function parseCard(raw: string): Card {
  if (!raw.trim() || raw.length > 12000)
    throw new Error("请粘贴完整的口吻卡 JSON，最多 12000 个字符。");
  const body = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  let obj: unknown;
  try {
    obj = JSON.parse(body);
  } catch {
    throw new Error("没有读到完整的 JSON。请让 AI 只输出口吻卡。");
  }
  if (
    !record(obj, ["version", "guide", "examples", "corrections"]) ||
    obj.version !== 1
  )
    throw new Error(
      "需要第 1 版口吻卡，只包含 version、guide、examples、corrections。",
    );
  const guide = line(obj.guide, 160);
  if (
    !Array.isArray(obj.examples) ||
    obj.examples.length < 1 ||
    obj.examples.length > 12
  )
    throw new Error("请提供 1 至 12 条口吻样例。");
  const examples = Array.from(new Set(obj.examples.map((v) => line(v, 80))));
  if (examples.join("\n").length > 480)
    throw new Error("样例总长不能超过 480 字。");
  if (!Array.isArray(obj.corrections) || obj.corrections.length > 10)
    throw new Error("对话样例最多 10 组。");
  const corrections = obj.corrections.map((v) => {
    if (!record(v, ["incoming", "reply"]))
      throw new Error("对话样例只允许 incoming 和 reply。");
    return { incoming: line(v.incoming, 160), reply: line(v.reply, 160) };
  });
  if (
    new Set(corrections.map(({ incoming }) => incoming)).size !==
    corrections.length
  )
    throw new Error("一句来信只能有一个示范回答。");
  return { version: 1, guide, examples, corrections };
}

export function mergeCard(previous: Pair[], card: Card) {
  const replace = new Set(card.corrections.map((p) => p.incoming));
  return {
    guide: card.guide,
    examples: card.examples.join("\n"),
    corrections: [
      ...previous.filter((p) => !replace.has(p.incoming)),
      ...card.corrections,
    ].slice(-30),
  };
}
