import "./speech.css";
import { useState } from "react";
import { AudioLines, ArrowRight, ChevronDown, Plus, X } from "lucide-react";
import { tr } from "./locale";
import {
  readSpeech,
  standard,
  writeSpeech,
  validReading,
  type Speech,
} from "./speech";

export default function SpeechEditor({
  voice,
  locked,
}: {
  voice: string;
  locked: boolean;
}) {
  const [value, set] = useState(() => readSpeech(voice)),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [failed, warn] = useState(false);
  function change(part: Partial<Speech>) {
    if (locked) return false;
    try {
      set(writeSpeech(voice, { ...value, ...part }));
      warn(false);
      return true;
    } catch {
      warn(true);
      return false;
    }
  }
  const source = from.trim(),
    target = to.trim();
  const present = value.lexicon.some(([k]) => k === source);
  const ok =
    validReading([source, target]) && (present || value.lexicon.length < 16);
  const pacing = { auto: "随内容", easy: "舒缓", brisk: "轻快" };
  const tones = { auto: "随内容", restrained: "克制", expressive: "生动" };
  const quality = { balanced: "平衡", fast: "优先速度", best: "多挑一遍" };
  return (
    <details className="speech-editor">
      <summary>
        <AudioLines />
        {tr("说话方式与读音")}
        <span>
          {tr(pacing[value.pace])} · {tr(quality[value.quality])}
        </span>
        <ChevronDown />
      </summary>
      <fieldset disabled={locked}>
        <div className="speech-controls">
          {(
            [
              ["pace", "语速", pacing],
              ["tone", "情绪表现", tones],
              ["quality", "候选筛选", quality],
            ] as const
          ).map(([k, title, items]) => (
            <label key={k}>
              {tr(title)}
              <select
                aria-label={tr(title)}
                value={value[k]}
                onChange={(e) => change({ [k]: e.target.value })}
              >
                {Object.entries(items).map(([id, label]) => (
                  <option key={id} value={id}>
                    {tr(label)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <small>
          {tr(
            "只保存在这台 Mac，试听和所有使用这个音色的会话都会采用。语速和情绪是生成偏好。",
          )}
        </small>
        {value.quality !== "balanced" && (
          <small>
            {tr(
              value.quality === "best"
                ? "在时间允许时最多比较四版。"
                : "首版通过音质和转写检查就采用，不合格时继续尝试。",
            )}
          </small>
        )}
        <div className="reading-heading">
          <b>{tr("读音词典")}</b>
          <span>{value.lexicon.length} / 16</span>
        </div>
        {value.lexicon.map(([k, v]) => (
          <div key={k} className="reading-row">
            <span>{k}</span>
            <ArrowRight />
            <span>{v}</span>
            <button
              aria-label={tr("移除读音") + " " + k}
              onClick={() =>
                change({ lexicon: value.lexicon.filter(([key]) => key !== k) })
              }
            >
              <X />
            </button>
          </div>
        ))}
        <div className="reading-row">
          <input
            aria-label={tr("原词")}
            placeholder={tr("原词，如 AI")}
            maxLength={14}
            autoComplete="off"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <ArrowRight />
          <input
            aria-label={tr("读音")}
            placeholder={tr("读作，如 诶爱")}
            maxLength={14}
            autoComplete="off"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <button
            disabled={!ok}
            aria-label={tr(present ? "更新读音" : "添加读音")}
            onClick={() => {
              if (
                ok &&
                change({
                  lexicon: [
                    ...value.lexicon.filter(([key]) => key !== source),
                    [source, target],
                  ],
                })
              ) {
                setFrom("");
                setTo("");
              }
            }}
          >
            <Plus />
          </button>
        </div>
        <small>
          {tr(
            "原词用中文或英文字母，读音用汉字。只替换朗读内容，消息原文保持不变。",
          )}
        </small>
        {source && target && !ok && (
          <small role="alert">{tr("检查词典容量和字词格式")}</small>
        )}
        {failed && <small role="alert">{tr("无法保存读音设置")}</small>}
        <button
          className="reset-reading"
          onClick={() => change({ ...standard, lexicon: value.lexicon })}
        >
          {tr("恢复默认语气和速度")}
        </button>
      </fieldset>
    </details>
  );
}
