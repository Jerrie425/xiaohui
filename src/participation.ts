import type { Bubble } from "./turn";

export type GroupMode = "all" | "smart" | "mention";
export type GroupRule = { mode: GroupMode; alias: string };
export const defaultGroup: GroupRule = { mode: "all", alias: "" };

export function groupRule(value?: Partial<GroupRule>): GroupRule {
  return {
    mode:
      value?.mode === "mention" || value?.mode === "smart" ? value.mode : "all",
    alias:
      typeof value?.alias === "string" ? value.alias.slice(0, 48).trim() : "",
  };
}
export function validAlias(alias: string) {
  const name = normalized(alias).trim();
  return !!name && !/[@\n\r]/u.test(name) && name.length <= 48;
}
function normalized(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b\ufeff]/g, "");
}
function addressed(text: string, alias: string, onlyMention: boolean) {
  if (!validAlias(alias)) return false;
  const literal = normalized(alias)
    .trim()
    .replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
  const lead = onlyMention ? "(?:^|[\\s,、:!?。])@" : "^";
  return new RegExp(lead + literal + "(?=$|[\\s,、:!?.。~])", "u").test(text);
}
export type Encounter = { member: string; at: number; echo: string };
// A question to another person is a boundary, even inside one sender's burst.
export function addressesSomeoneElse(rule: GroupRule, text: string) {
  if (rule.mode === "all") return false;
  const message = normalized(text.trim());
  return (
    /(?:^|[\s,、:!?。])@/u.test(message) &&
    !addressed(message, rule.alias, true)
  );
}
export function shouldReply(
  rule: GroupRule,
  source: Bubble,
  rows: Bubble[],
  previous?: Encounter,
  now = Date.now(),
) {
  if (rule.mode === "all") return true;
  const text = source.kind === "picture" ? "" : normalized(source.text.trim());
  if (addressed(text, rule.alias, true)) return true;
  if (rule.mode === "mention" || /(?:^|[\s,、:!?。])@/u.test(text))
    return false;
  if (addressed(text, rule.alias, false)) return true;
  if (
    /(?:大家|你们|各位|大伙|有人|谁能|谁有|谁知道|谁会|有没有人|\b(?:anyone|everyone)\b)/iu.test(
      text,
    ) &&
    /[?？]|吗|呢|怎么|哪|多少|请问|谁|有没有|可不可以|能不能|有无|想问|求助/u.test(
      text,
    )
  ) {
    // For an open question in smart mode, give people already answering
    // priority. Never drop an explicit mention or change "all" semantics.
    const start = rows.findIndex((r) => r.id === source.id);
    if (start < 0) return true;
    return !rows
      .slice(start + 1)
      .some(
        (r) =>
          r.side === "out" ||
          (r.side === "in" &&
            !!r.member &&
            r.member !== source.member &&
            /^(?:我来|我有|我知道|我会|发你了|我私你|已经发|解决了|搞定了|我可以|我教你|我帮你|我已经|在这[里儿])|^(?:https?:\/\/)/iu.test(
              r.text.trim(),
            )),
      );
  }
  // Follow up with the same participant only if no one else joined in.
  if (
    !previous ||
    !source.member ||
    source.member !== previous.member ||
    now < previous.at ||
    now - previous.at > 180_000 ||
    /^(?:好[的啦吧]?|行|嗯+|哦+|ok|收到|谢谢|哈哈+|[👍👌]+)[呀哦呢啊~。!,.]*$/iu.test(
      text,
    )
  )
    return false;
  const start = rows.findIndex((r) => r.id === previous.echo);
  const end = rows.findIndex((r) => r.id === source.id);
  return (
    start >= 0 &&
    end > start &&
    rows
      .slice(start + 1, end)
      .every((r) => r.side === "in" && r.member === previous.member)
  );
}
export function nextCorrection(
  rows: Bubble[],
  source: Bubble,
  direct: boolean,
) {
  const index = rows.findIndex((b) => b.id === source.id);
  if (index < 0) return;
  const next = rows[index + 1];
  if (
    next?.side !== "in" ||
    next.kind === "picture" ||
    !next.text ||
    (!direct && (!source.member || source.member !== next.member))
  )
    return;
  if (
    /^(?:我补充一下|补充一句|还有就是|准确地说|等会我说错|刚才说错|不对|说错了|打错了|改成|等等[，, ]|等下[，, ]|更正|纠正一下|我说的是|我的意思是|我是说|不是.{1,22}(?:是|改成)|sorry[, ]|actually[, ]|i meant )/iu.test(
      next.text.trim(),
    )
  )
    return next;
}

// FIFO between rooms. A pin cannot start its next request until cancellation
// of the previous request has drained.
export class RoomPool {
  private running = new Set<string>();
  private queue: { key: string; launch: () => void }[] = [];
  private limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  private drain() {
    while (this.running.size < this.limit) {
      const i = this.queue.findIndex((item) => !this.running.has(item.key));
      if (i < 0) break;
      const job = this.queue.splice(i, 1)[0];
      this.running.add(job.key);
      job.launch();
    }
  }
  async run<T>(key: string, handler: () => Promise<T>) {
    await new Promise<void>((launch) => {
      this.queue.push({ key, launch });
      this.drain();
    });
    try {
      return await handler();
    } finally {
      this.running.delete(key);
      this.drain();
    }
  }
}
