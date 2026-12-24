import { useSyncExternalStore } from "react";
import { english } from "./english";

const key = "xiaohui.language";
function initial() {
  try {
    return localStorage.getItem(key) === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}
let language = initial();
const subscribers = new Set<() => void>();
function subscribe(f: () => void) {
  subscribers.add(f);
  return () => {
    subscribers.delete(f);
  };
}
export function useLanguage() {
  return useSyncExternalStore(subscribe, () => language);
}
function apply() {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
    document.title = language === "en" ? "Xiaohui" : "小回";
  }
}
export function setLanguage(next: string) {
  language = next === "en" ? "en" : "zh";
  try {
    localStorage.setItem(key, language);
  } catch {}
  apply();
  subscribers.forEach((f) => f());
}
apply();

export function tr(value: string): string {
  if (language !== "en" || !value) return value;
  const label = value.trim();
  return Object.hasOwn(english, label)
    ? value.replace(label, () => english[label])
    : value;
}
export const t = tr;

// Format only application status strings. Never pass chat content, drafts,
// identities, model output, or form values to this function.
export function statusText(value: string): string {
  if (language !== "en" || !value) return value;
  if (Object.hasOwn(english, value.trim())) return tr(value);
  const progress = value.match(/^已读 (\d+) 条 · 第 (\d+) 页$/);
  if (progress) return progress[1] + " messages · page " + progress[2];
  const format = value.match(
    /^(已合并到本会话，共|正在本机保存|本机预览|正在合并回复|近期消息 ·|读到|常用长度约|已记住) *([\d /]+) *(条消息…|条|个模型，请选择支持文本对话的模型。|字)(.*)$/u,
  );
  if (format)
    return (
      tr(format[1]) +
      " " +
      format[2].trim() +
      " " +
      tr(format[3]) +
      tr(format[4])
    );
  for (const lead of [
    "已暂停 · ",
    "即将分条发送 · ",
    "即将主动发送 · ",
    "已主动发送 · ",
    "读取中断，未保存。",
    "小回 · ",
  ]) {
    if (value.startsWith(lead))
      return (
        tr(lead) +
        (lead.endsWith(" · ") && lead !== "已暂停 · "
          ? value.slice(lead.length)
          : tr(value.slice(lead.length)))
      );
  }
  const tail = "。也可以手填模型 ID。";
  if (value.endsWith(tail)) return tr(value.slice(0, -tail.length)) + tr(tail);
  const expr = value.match(/^偶尔说「(.+)」，避免重复$/);
  if (expr) return tr("偶尔说「") + expr[1] + tr("」，避免重复");
  return value;
}
export function localizedConfirm(message: string) {
  if (language !== "en") return window.confirm(message);
  const restore = message.match(/^将恢复 (\d+) 位好友、(\d+) 条消息/);
  if (restore)
    return window.confirm(
      "Restore " +
        restore[1] +
        " contacts and " +
        restore[2] +
        " messages? This overwrites existing data and removes API keys. Make an encrypted backup first.",
    );
  const endpoint = message.match(
    /^自定义地址将接收密钥和提交的消息。请核对 (.*)，确认信任？$/,
  );
  if (endpoint)
    return window.confirm(
      "This endpoint receives the API key and your messages. Do you trust " +
        endpoint[1] +
        "?",
    );
  return window.confirm(tr(message));
}
