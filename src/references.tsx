import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
export type Research = {
  topic: string;
  sources: { domain: string; title: string; url: string; excerpt: string }[];
};
export function References({ data }: { data?: Research }) {
  const [copied, mark] = useState("");
  if (!data) return null;
  if (!data.sources.length)
    return <small>「{data.topic}」未找到可用资料，本次没有联网依据</small>;
  return (
    <details className="references">
      <summary>
        联网参考 · {data.topic} · {data.sources.length} 个来源
      </summary>
      <small>
        下列内容来自检索摘要，未逐页核实全文。链接仅供核对，不会自动发到微信。
      </small>
      {data.sources.map((s) => (
        <div key={s.url}>
          <div className="line">
            <b>{s.title}</b>
            <button
              onClick={async () => {
                await invoke("clipboard", { value: s.url });
                mark(s.url);
              }}
            >
              {copied === s.url ? "已复制" : "复制链接"}
            </button>
          </div>
          <small>{s.domain}</small>
          <p>
            {s.excerpt.slice(0, 200)}
            {s.excerpt.length > 200 ? "…" : ""}
          </p>
        </div>
      ))}
    </details>
  );
}
