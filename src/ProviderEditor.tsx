import { tr, statusText } from "./locale";
import { useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  KeyRound,
  ShieldCheck,
  X,
} from "lucide-react";

export type Vendor = {
  id: string;
  title: string;
  urls: string[];
  help: string;
  auto: boolean;
  regions: string[];
};
export type Config = {
  id: number;
  model_id: string;
  provider: string;
  base_url: string;
  display_name: string;
  configured: boolean;
  automatic: boolean;
};
type Fields = Record<string, any>;
type Props = {
  catalog: Vendor[];
  fields: Fields;
  row: Fields;
  change: (fields: Fields) => void;
  discover: (data: Fields) => Promise<string[]>;
  field: (k: string, v: any, change: (value: any) => void) => React.ReactNode;
};
const names: Record<string, string> = {
  OpenAI: "GPT",
  Anthropic: "Claude",
  Gemini: "Gemini",
  Qwen: "千问",
  Doubao: "豆包",
  xAI: "Grok",
  DeepSeek: "DeepSeek",
  Custom: "自定义",
};
const marks: Record<string, string> = {
  OpenAI: "G",
  Anthropic: "C",
  Gemini: "✦",
  Qwen: "千",
  Doubao: "豆",
  xAI: "𝕏",
  DeepSeek: "D",
  Custom: "+",
};
const areas: Record<string, string> = {
  "cn-beijing": "北京",
  "ap-southeast-1": "新加坡",
  "cn-hongkong": "中国香港",
  "ap-northeast-1": "东京",
  "eu-central-1": "法兰克福",
  "us-east-1": "弗吉尼亚",
};
export const vendorName = (key: string) => tr(names[key] ?? key);
export const destination = (m?: Config) =>
  m ? [m.provider, m.base_url, m.model_id].join("\n") : "";

export function ProviderEditor({
  catalog,
  fields: f,
  row,
  change,
  discover,
  field,
}: Props) {
  const active = catalog.find((p) => p.id === f.provider);
  const [ids, setIds] = useState<string[]>([]);
  const [loading, load] = useState(false),
    [message, tell] = useState("");
  const revision = useRef(0);
  const workspace =
    /^https:\/\/([a-z0-9-]*)\.([a-z0-9-]+)\.maas\.aliyuncs\.com\/compatible-mode\/v1$/.exec(
      f.base_url,
    );
  const changed =
    !!row.id && (f.provider !== row.provider || row.base_url !== f.base_url);
  function patch(data: Fields, reset = false) {
    if (reset) {
      revision.current++;
      setIds([]);
      tell("");
      load(false);
    }
    change({ ...f, ...data });
  }
  function choose(v: Vendor) {
    if (v.id === f.provider) return;
    patch(
      {
        provider: v.id,
        base_url: v.urls[0] ?? "",
        display_name: vendorName(v.id),
        model_id: "",
        key: "",
        input_price: null,
        output_price: null,
      },
      true,
    );
  }
  function endpoint(base_url: string) {
    if (base_url !== f.base_url)
      patch({ base_url, key: "", model_id: "" }, true);
  }
  function workspaceAddress(space: string, area: string) {
    endpoint(
      "https://" +
        space
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "")
          .slice(0, 63) +
        "." +
        area +
        ".maas.aliyuncs.com/compatible-mode/v1",
    );
  }
  async function list() {
    const request = ++revision.current;
    load(true);
    tell("");
    try {
      const results = await discover({
        provider: f.provider,
        key: f.key.trim(),
        base_url: f.base_url,
      });
      if (request !== revision.current) return;
      setIds(results);
      tell(
        results.length
          ? "读到 " + results.length + " 个模型，请选择支持文本对话的模型。"
          : "未读到可用列表，请手动填写模型 ID。",
      );
    } catch (e) {
      if (request === revision.current)
        tell(
          (e instanceof Error ? e.message : String(e)) +
            "。也可以手填模型 ID。",
        );
    } finally {
      if (request === revision.current) load(false);
    }
  }
  return (
    <div className="provider-editor">
      <div className="vendor-grid" role="group" aria-label={tr("服务商")}>
        {catalog.map((v) => (
          <button
            key={v.id}
            type="button"
            title={tr(v.title)}
            data-vendor={v.id}
            aria-label={vendorName(v.id)}
            aria-pressed={v.id === f.provider}
            onClick={() => choose(v)}
          >
            <span aria-hidden="true">{tr(marks[v.id])}</span>
            {vendorName(v.id)}
            {v.id === f.provider && <Check />}
          </button>
        ))}
      </div>
      {active ? (
        <>
          <div className="provider-note">
            <b>{tr(active.title)}</b>
            <small>{tr(active.help)}</small>
          </div>
          {active.id === "Qwen" && (
            <>
              <label>
                {tr("百炼地址")}
                <select
                  aria-label={tr("百炼地址")}
                  value={workspace ? "workspace" : f.base_url}
                  onChange={(e) =>
                    e.target.value === "workspace"
                      ? workspaceAddress("", "cn-beijing")
                      : endpoint(e.target.value)
                  }
                >
                  {active.urls.map((u, i) => (
                    <option value={u} key={u}>
                      {tr(["北京 · 共享", "新加坡 · 共享", "美国 · 共享"][i])}
                    </option>
                  ))}
                  <option value="workspace">{tr("业务空间专属地址")}</option>
                </select>
              </label>
              {workspace && (
                <div className="two-fields">
                  <label>
                    {tr("地域")}
                    <select
                      aria-label={tr("百炼地域")}
                      value={workspace[2]}
                      onChange={(e) =>
                        workspaceAddress(workspace[1], e.target.value)
                      }
                    >
                      {active.regions.map((a) => (
                        <option key={a} value={a}>
                          {tr(areas[a] ?? a)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Workspace ID
                    <input
                      required
                      autoComplete="off"
                      value={workspace[1]}
                      onChange={(e) =>
                        workspaceAddress(e.target.value, workspace[2])
                      }
                      placeholder={tr("复制工作空间 ID")}
                    />
                  </label>
                </div>
              )}
            </>
          )}
          {active.auto ? (
            <small className="endpoint">
              <ShieldCheck />
              {f.base_url}
            </small>
          ) : (
            <label>
              {tr("API 地址")}
              <input
                aria-label={tr("API 地址")}
                type="url"
                required
                placeholder="https://example.org/v1"
                autoComplete="off"
                value={f.base_url}
                onChange={(e) => endpoint(e.target.value)}
              />
            </label>
          )}
          {changed && (
            <p className="key-warning">
              {tr("保存后将移除原服务的密钥。请填写新服务的密钥。")}
            </p>
          )}
          <label>
            API Key
            <div className="secret-line">
              <KeyRound />
              <input
                type="password"
                aria-label="API Key"
                autoComplete="off"
                spellCheck={false}
                maxLength={512}
                placeholder={
                  row.configured && !changed
                    ? tr("留空保留已保存的密钥")
                    : tr("只保存在这台 Mac 的钥匙串")
                }
                value={f.key}
                onChange={(e) => patch({ key: e.target.value.trim() }, true)}
              />
              {active.auto && (
                <button
                  type="button"
                  onClick={() => void list()}
                  disabled={
                    loading || !f.key.trim() || (!!workspace && !workspace[1])
                  }
                >
                  <Download />
                  {loading ? tr("正在读取…") : tr("获取模型")}
                </button>
              )}
            </div>
          </label>
          {message && <small aria-live="polite">{statusText(message)}</small>}
          {ids.length > 0 && (
            <select
              aria-label={tr("可用模型")}
              value={ids.includes(f.model_id) ? f.model_id : ""}
              onChange={(e) => patch({ model_id: e.target.value })}
            >
              <option value="" disabled>
                {tr("选择可用模型")}
              </option>
              {ids.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          )}
          <label>
            Model ID
            <input
              aria-label="Model ID"
              autoComplete="off"
              required
              spellCheck={false}
              maxLength={150}
              placeholder={
                f.provider === "Doubao"
                  ? tr("模型 ID 或接入点 ID")
                  : tr("输入或从上方获取模型 ID")
              }
              value={f.model_id}
              onChange={(e) => patch({ model_id: e.target.value.trim() })}
            />
          </label>
          <details className="vendor-advanced">
            <summary>
              {tr("显示名称和用量估算")}
              <ChevronDown />
            </summary>
            {field("display_name", f.display_name, (v) =>
              patch({ display_name: v }),
            )}
            <div className="two-fields">
              {["input_price", "output_price"].map((k) =>
                field(k, f[k], (v) => patch({ [k]: v })),
              )}
            </div>
            <small>
              {tr("费用可不填。若使用外币计价，请自行换算为人民币。")}
            </small>
          </details>
          {field("is_default", f.is_default, (v) => patch({ is_default: v }))}
        </>
      ) : (
        <div className="provider-empty">
          <KeyRound />
          {tr("先选择服务商，再填写它提供的 API 密钥和模型 ID。")}
        </div>
      )}
    </div>
  );
}
