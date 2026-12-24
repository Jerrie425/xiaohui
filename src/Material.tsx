import { useRef, useEffect, useState } from "react";
import { Paperclip, X, ScanText } from "lucide-react";
import { tr } from "./locale";
import { wx } from "./delivery";
import { privateLine } from "./learning";

const labels = {
  image: "图片",
  sticker: "动态表情",
  video: "视频画面与音轨",
  audio: "本机语音分析",
  pdf: "PDF",
  text: "文本",
  page: "网页正文",
};
export type Material = {
  kind: keyof typeof labels;
  text: string;
  limited: boolean;
  approved: string;
};
export function sensitiveExtract(content: string) {
  return (
    privateLine(content.replace(/https?:\/\/[^\s]+/gu, "")) ||
    /sk-[a-z\d_-]{10,}|github_pat_|gh[pousr]_|-----BEGIN .*PRIVATE KEY/iu.test(
      content,
    )
  );
}
export default function Attachment({
  data,
  update,
  target,
  label,
  busy,
}: {
  data?: Material;
  update: (v?: Material) => void;
  target: string;
  label: string;
  busy: boolean;
}) {
  const [loading, set] = useState(false),
    [error, warn] = useState("");
  const epoch = useRef(0);
  useEffect(() => {
    return () => {
      epoch.current++;
    };
  }, []);
  async function pick() {
    if (loading || busy) return;
    warn("");
    set(true);
    const token = ++epoch.current;
    try {
      const value = await wx<Material & { cancelled?: boolean }>(
        "materialPick",
      );
      if (epoch.current !== token || value.cancelled) return;
      if (
        !Object.hasOwn(labels, value.kind) ||
        !value.text?.trim() ||
        value.text.length > 8000
      )
        throw Error("没有识别到可用内容，换一份更清晰的文件试试。");
      update({ ...value, approved: "" });
    } catch (e) {
      if (epoch.current === token)
        warn(
          e instanceof Error
            ? e.message
            : "无法读取这个文件，请检查格式后重试。",
        );
    } finally {
      if (epoch.current === token) set(false);
    }
  }
  const risky = data && sensitiveExtract(data.text);
  return (
    <div className="material-source">
      <div className="material-actions">
        <button disabled={busy || loading} onClick={() => void pick()}>
          <Paperclip />
          {tr(loading ? "正在本机提取…" : data ? "换一份文件" : "添加资料")}
        </button>
        <small>{tr("图片、表情、PDF、文本、网页文件、录音或视频")}</small>
        {data && (
          <button
            aria-label={tr("移除资料")}
            disabled={busy}
            onClick={() => {
              epoch.current++;
              update();
              warn("");
              set(false);
            }}
          >
            <X />
          </button>
        )}
      </div>
      {error && <small role="alert">{tr(error)}</small>}
      {data && (
        <div className="material-preview">
          <b>
            <ScanText />
            {tr(labels[data.kind])} · {tr("本机预览")}
          </b>
          {(data.kind === "video" ||
            data.kind === "audio" ||
            data.kind === "sticker") && (
            <small>
              {tr(
                data.kind === "video"
                  ? "按时间提取最多 9 个画面，音轨取前 60 秒。只会分享下方文字。"
                  : data.kind === "audio"
                    ? "本机分析前 60 秒，时间段为近似位置。"
                    : "按顺序选取最多 6 个画面，重复文字会合并。",
              )}
            </small>
          )}
          {data.limited && (
            <small>{tr("仅提取了部分内容，可能遗漏细节。")}</small>
          )}
          <textarea
            aria-label={tr("提取的文字")}
            value={data.text}
            rows={4}
            disabled={busy}
            maxLength={4000}
            onChange={(e) =>
              update({ ...data, text: e.target.value, approved: "" })
            }
          />
          <small>
            {tr(
              "原文件不会上传。请核对识别结果，删掉不想分享的内容。模型回复可能包含资料片段并保存在历史中。",
            )}
          </small>
          {risky ? (
            <small role="alert">{tr("请先去除敏感内容")}</small>
          ) : (
            <label className="consent">
              <input
                type="checkbox"
                checked={!!target && data.approved === target}
                disabled={busy || !target || !data.text.trim()}
                onChange={(e) =>
                  update({ ...data, approved: e.target.checked ? target : "" })
                }
              />
              {tr("本次生成允许把上面的文字交给")} {label || tr("所选模型")}
            </label>
          )}
        </div>
      )}
    </div>
  );
}
