import { tr, statusText } from "./locale";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, MessageSquareQuote, Mic, Headphones } from "lucide-react";
import style from "../docs/prompts/style.md?raw";
import record from "../docs/prompts/record.md?raw";
import review from "../docs/prompts/review.md?raw";
import { parseCard, mergeCard, type Card } from "./styleCard";
import type { Preferences } from "./memory";

const prompts = [
  {
    title: "练说话口吻",
    icon: MessageSquareQuote,
    text: style,
    desc: "让 AI 出几道聊天题，按你确认过的回答生成口吻卡。",
  },
  {
    title: "写录音稿",
    icon: Mic,
    text: record,
    desc: "让 AI 按录音时长准备自然的台词和三句盲测题。",
  },
  {
    title: "对比效果",
    icon: Headphones,
    text: review,
    desc: "比较回答和试听的差别，找出下一轮最值得改的地方。",
  },
];

export function PromptTools({ initial = 0 }: { initial?: number }) {
  const [tab, choose] = useState(initial),
    [status, setStatus] = useState("");
  const current = prompts[tab];
  async function copy() {
    try {
      await invoke("clipboard", { value: current.text });
      setStatus("已复制空白提示词，粘贴给你平常用的 AI 即可。");
    } catch {
      setStatus("复制失败，请展开全文，手动选中复制。");
    }
  }
  return (
    <div className="prompt-tools">
      <div
        className="prompt-tabs"
        role="group"
        aria-label={tr("选择 AI 提示词")}
      >
        {prompts.map(({ title, icon: Icon }, i) => (
          <button
            type="button"
            key={title}
            aria-pressed={i === tab}
            onClick={() => {
              choose(i);
              setStatus("");
            }}
          >
            <Icon />
            {tr(title)}
          </button>
        ))}
      </div>
      <p>{tr(current.desc)}</p>
      <div className="prompt-copy">
        <button type="button" onClick={() => void copy()}>
          {status.startsWith("已复制") ? <Check /> : <Copy />}
          {tr("复制提示词")}
        </button>
        <small>{tr("只复制模板，不读取聊天或录音。")}</small>
      </div>
      {status && <small role="status">{statusText(status)}</small>}
      <details>
        <summary>{tr("查看提示词全文")}</summary>
        <textarea
          aria-label={tr("提示词全文")}
          value={current.text}
          readOnly
          onFocus={(e) => e.target.select()}
          rows={7}
        />
      </details>
      {tab === 0 && (
        <small>
          {tr(
            "拿到 JSON 后，在「微信自动回复」里选择会话，展开「我的聊天方式」，导入口吻卡。",
          )}
        </small>
      )}
    </div>
  );
}

export function StyleCardEditor({
  prefs,
  save,
}: {
  prefs: Preferences;
  save: (patch: Partial<Preferences>) => void;
}) {
  const [value, set] = useState(""),
    [preview, show] = useState<Card>(),
    [message, tell] = useState("");
  const changes = preview ? mergeCard(prefs.corrections, preview) : null;
  const lost =
    preview && changes
      ? prefs.corrections.filter((p) => !changes.corrections.includes(p)).length
      : 0;
  function check() {
    try {
      const data = parseCard(value);
      show(data);
      tell("");
    } catch (error) {
      show(undefined);
      tell(error instanceof Error ? error.message : "无法读取口吻卡");
    }
  }
  function apply() {
    if (!changes) return;
    save(changes);
    set("");
    show(undefined);
    tell("已保存到这个会话。开启后才会用于回复。");
  }
  return (
    <details className="style-import">
      <summary>{tr("用自己的 AI 练口吻 · 导入口吻卡")}</summary>
      <PromptTools />
      {prefs.guide && (
        <div className="style-guide">
          <small>{tr("正在使用的口吻描述")}</small>
          <p>{prefs.guide}</p>
          <button
            type="button"
            onClick={() => {
              save({ guide: "" });
              tell("已清除口吻描述，保留原有样例。");
            }}
          >
            {tr("清除描述")}
          </button>
        </div>
      )}
      <textarea
        aria-label={tr("口吻卡 JSON")}
        autoComplete="off"
        spellCheck={false}
        maxLength={12000}
        placeholder={tr("把 AI 最后给你的 JSON 粘贴到这里")}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          show(undefined);
          tell("");
        }}
        rows={4}
      />
      {!preview && (
        <button type="button" disabled={!value.trim()} onClick={check}>
          {tr("检查并预览")}
        </button>
      )}
      {preview && (
        <div className="card-preview">
          <strong>{preview.guide}</strong>
          <p>{preview.examples.join(" ／ ")}</p>
          {preview.corrections.map((p) => (
            <p key={p.incoming}>
              {p.incoming} → {p.reply}
            </p>
          ))}
          <small>
            {tr(
              "只更改当前会话。会替换描述和短句样例，合并示范对话，保留最近 30 组。",
            )}
            {lost > 0
              ? tr("其中 ") + lost + tr(" 组旧示范会被替换或移除。")
              : ""}
            {tr(
              "开启自动回复后，样例会随对话发送给所选模型服务商。确认不含私人信息再保存。",
            )}
          </small>
          <div className="line">
            <button type="button" className="primary" onClick={apply}>
              {tr("应用到这个会话")}
            </button>
            <button
              type="button"
              onClick={() => {
                set("");
                show(undefined);
                tell("");
              }}
            >
              {tr("放弃")}
            </button>
          </div>
        </div>
      )}
      {message && <small role="status">{statusText(message)}</small>}
    </details>
  );
}
