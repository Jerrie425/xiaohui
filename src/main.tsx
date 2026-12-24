import { tr, statusText, localizedConfirm } from "./locale";
import Home, { control, summaryKey, type Overview } from "./Home";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { t, useLanguage, setLanguage } from "./locale";
import { References, type Research } from "./references";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import * as Switch from "@radix-ui/react-switch";
import {
  AudioLines,
  House,
  BookOpen,
  MessageSquareText,
  Users,
  ChevronDown,
  History,
  Drama,
  Boxes,
  ChartNoAxesColumn,
  Settings,
  Clipboard,
  Copy,
  PanelRight,
  Sparkles,
  Plus,
  Trash2,
  Eye,
  RefreshCw,
  Square,
  ArrowUpRight,
  PenLine,
  X,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { clearDelivery } from "./delivery";
import Auto from "./auto";
import Welcome from "./Welcome";
import Attachment, { sensitiveExtract, type Material } from "./Material";
import {
  ProviderEditor,
  destination,
  vendorName,
  type Config,
  type Vendor,
} from "./ProviderEditor";
import VoiceStudio from "./VoiceStudio";
import logo from "./icon.svg";
import "./style.css";
import "./polish.css";
import "./update.css";
import "./desk.css";
import "./voice-tools.css";
type Row = Record<string, any>;
const pages = [
  "AI 聊天",
  "好友管理",
  "历史对话",
  "AI 人设",
  "模型管理",
  "使用统计",
  "设置",
  "微信自动回复",
  "声音工作室",
  "首页",
  "记忆中心",
];
const icons = [
  MessageSquareText,
  Users,
  History,
  Drama,
  Boxes,
  ChartNoAxesColumn,
  Settings,
  Sparkles,
  AudioLines,
  House,
  BookOpen,
];
const paths = [
  "",
  "contacts",
  "conversations",
  "profiles",
  "models",
  "usage",
  "settings",
  "version",
  "providers",
];
const labels: Record<string, string> = {
  nickname: "昵称",
  remark: "备注",
  tags: "标签",
  background_info: "背景资料",
  communication_preferences: "沟通偏好",
  title: "对话标题",
  summary: "对话摘要",
  name: "人设名称",
  tone: "语气",
  system_prompt: "自定义系统提示词",
  temperature: "Temperature · 0–2",
  max_output_tokens: "最大输出 Token · 1–8192",
  is_default: "设为默认",
  display_name: "显示名称",
  model_id: "Model ID",
  base_url: "API 地址",
  input_price: "输入价格 · 元 / 百万 Token",
  output_price: "输出价格 · 元 / 百万 Token",
  key: "API Key · 留空保留原密钥",
  history: "近期消息上限 · 0–100",
  timeout: "请求超时 · 秒",
  stream: "流式输出",
  tray: "启用托盘，关闭窗口时驻留",
  start: "开机启动",
  shortcut: "全局快捷键 · 留空关闭",
};
const empty: Row = {
  1: {
    nickname: "",
    remark: "",
    tags: "",
    background_info: "",
    communication_preferences: "",
  },
  2: { title: "", summary: "" },
  3: {
    name: "",
    tone: "",
    system_prompt: "",
    temperature: 0.7,
    max_output_tokens: 512,
    is_default: false,
  },
  4: {
    display_name: "",
    provider: "",
    base_url: "",
    model_id: "",
    input_price: null,
    output_price: null,
    is_default: false,
    key: "",
  },
};
const store = create<{ page: number; msg: string }>()(() => ({
  page: 0,
  msg: "",
}));
let timer = 0,
  base = "",
  auth = "";
function toast(msg: string) {
  store.setState({ msg });
  clearTimeout(timer);
  timer = window.setTimeout(() => store.setState({ msg: "" }), 4800);
}
function go(page: number) {
  clearTimeout(timer);
  store.setState({ page, msg: "" });
}
async function request(path: string, method = "GET", body?: unknown) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Authorization: "Bearer " + auth,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error((await r.json()).error || "请求失败");
  return r;
}
async function api(path: string, method = "GET", body?: unknown) {
  return (await request(path, method, body)).json();
}
const post = (path: string, data?: unknown) => api(path, "POST", data);
window.addEventListener("unhandledrejection", (e) =>
  toast(e.reason?.message || String(e.reason)),
);
function Toggle({
  name,
  on,
  change,
}: {
  name: string;
  on: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <label className="toggle">
      {statusText(name)}
      <Switch.Root checked={on} onCheckedChange={change}>
        <Switch.Thumb />
      </Switch.Root>
    </label>
  );
}
function App() {
  const { page, msg } = store();
  const language = useLanguage();
  const [overview, setOverview] = useState<Overview>({
    rooms: [],
    selected: 0,
  });
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    function outside(e: Event) {
      if (!(e.target as HTMLElement)?.closest?.(".nav-menu")) setMore(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setMore(false);
    }
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape);
    window.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("focusin", outside);
    };
  }, [more]);
  const [intro, setIntro] = useState(
    () => localStorage.getItem("xiaohui.intro.hidden") !== "yes",
  );
  const [online, setOnline] = useState(false),
    [subject, setSubject] = useState(""),
    [research, setResearch] = useState<Research>(),
    [myVoice, setVoice] = useState(true);
  const [attachment, attach] = useState<Material>();
  const [autoName, setAutoName] = useState("");
  const [db, set] = useState<Row>({}),
    [contact, C] = useState(0),
    [conv, V] = useState(0),
    [profile, P] = useState(0),
    [model, M] = useState(0);
  const [text, T] = useState(""),
    [extra, E] = useState(""),
    [reply, R] = useState(""),
    [busy, B] = useState(false),
    [panel, H] = useState(false),
    [ctx, D] = useState<Row>({}),
    [modal, A] = useState<Row>(),
    [history, L] = useState<Row[]>([]),
    [q, Q] = useState(""),
    [matches, F] = useState<number[]>([]),
    [pwd, W] = useState(""),
    [s, S] = useState<Row>({}),
    [filter, G] = useState(0),
    [fail, J] = useState("");
  useEffect(() => {
    setSubject("");
    setResearch(undefined);
  }, [text, contact]);
  const list = (k: string): Row[] => db[k] || [];
  const get = (k: string, id: number) => list(k).find((x) => x.id === id);
  const friend = get("contacts", contact),
    current = get("conversations", conv),
    ai = get("profiles", profile),
    config = get("models", model);
  const endpoint = destination(config as Config);
  useEffect(() => {
    attach((data) => (data ? { ...data, approved: "" } : undefined));
  }, [endpoint, contact, page, model]);
  const liveCount = overview.rooms.filter((r) => r.running).length;
  const heldCount = overview.rooms.filter((r) => r.held && !r.busy).length;
  const selectedRoom = overview.rooms.find((r) => r.id === overview.selected);
  const canSwitch = !!selectedRoom?.running && !selectedRoom?.busy;
  useEffect(() => {
    if (!isTauri()) return;
    const off = listen<string>("xiaohui-control", (event) => {
      const action = event.payload.slice(3);
      if (action === "home" || action === "rooms") {
        if (!busy) go(action === "rooms" ? 7 : 9);
      } else control(action);
    });
    return () => {
      void off.then((remove) => remove());
    };
  }, [busy]);
  const updateTray = () =>
    invoke("tray_status", {
      en: language === "en",
      active: liveCount,
      held: heldCount,
      ready: canSwitch,
    });
  useEffect(() => {
    if (db.settings?.tray && isTauri())
      void updateTray().catch((e) => toast(String(e)));
  }, [db.settings?.tray, liveCount, heldCount, canSwitch, language]);
  const desktop = (settings: Row, apply = false) =>
    invoke("desktop", { ...settings, apply }).then(() => {
      if (settings.tray && isTauri()) return updateTray();
    });
  async function refresh(initial = false) {
    const entries = await Promise.all(
      paths.slice(1).map(async (k) => [k, await api(k)]),
    );
    const data = Object.fromEntries(entries);
    set(data);
    S(data.settings);
    const chosen = (l: Row[], id: number) =>
      l.find((x) => x.id === id)?.id ||
      l.find((x) => x.is_default)?.id ||
      l[0]?.id ||
      0;
    M(chosen(data.models, model));
    P(chosen(data.profiles, profile));
    if (initial) {
      if (
        data.version.platform === "darwin" &&
        data.models.some((m: Row) => m.configured)
      )
        go(9);
      desktop(data.settings).catch((e) => toast(String(e)));
    }
  }
  async function start() {
    try {
      const [port, key] = (await invoke<string>("connect")).trim().split(" ");
      base = "http://127.0.0.1:" + port + "/api/v1/";
      auth = key;
      for (let i = 0; i < 30; i++) {
        try {
          await api("health");
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      await refresh(true);
      J("");
    } catch (e) {
      J(String(e));
    }
  }
  useEffect(() => {
    start();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = s.theme || "system";
  }, [s.theme]);
  useEffect(() => {
    Q("");
    G(0);
    W("");
  }, [page]);
  useEffect(() => {
    let alive = true;
    if (q && page === 2)
      api("search?q=" + encodeURIComponent(q)).then((ids) => {
        if (alive) F(ids);
      });
    else F([]);
    return () => {
      alive = false;
    };
  }, [q, page]);
  async function open(id = 0, cid = 0) {
    if ((text || reply) && !localizedConfirm("切换会清空当前编辑区，继续吗？"))
      return;
    const item = get("conversations", id);
    V(id);
    attach(undefined);
    C(item?.contact_id || cid);
    T("");
    R("");
    E("");
    D({});
    L(id ? await api("conversations/" + id + "/messages") : []);
    go(0);
  }
  function edit(kind: number, row: Row = {}) {
    clearTimeout(timer);
    store.setState({ msg: "" });
    const fields = { ...empty[kind] };
    for (const k in fields) if (k in row) fields[k] = row[k];
    A({ kind, fields, row });
  }
  async function save() {
    if (!modal) return;
    const { kind, row, fields } = modal;
    if (!fields) return;
    const { key, ...data } = fields;
    if (kind === 4 && !data.provider) throw Error("请先选择模型服务商");
    if (kind === 4 && !data.display_name.trim())
      data.display_name = vendorName(data.provider);
    if (
      kind === 4 &&
      data.provider === "Qwen" &&
      data.base_url.startsWith("https://.")
    )
      throw Error("请填写百炼工作空间 ID");
    if (kind === 2) data.contact_id = row.contact_id || null;
    if (
      kind === 4 &&
      data.provider === "Custom" &&
      !localizedConfirm(
        "自定义地址将接收密钥和提交的消息。请核对 " +
          data.base_url +
          "，确认信任？",
      )
    )
      return;
    if (kind === 4 && !data.model_id.trim())
      throw Error("请填写 Model ID，或输入密钥后获取官方模型");
    const path = paths[kind];
    const saved = await api(
      path + (row.id ? "/" + row.id : ""),
      row.id ? "PUT" : "POST",
      data,
    );
    if (kind === 4) {
      M(saved.id);
      if (key) {
        A({ ...modal, row: saved, fields: { ...fields, key: "" } });
        await api("models/" + saved.id + "/key", "PUT", { key });
      }
    }
    if (kind === 3) P(saved.id);
    A(undefined);
    await refresh();
    toast("已保存");
    if (kind === 4) M(saved.id);
    if (kind === 3) P(saved.id);
  }
  async function remove(kind: number, id: number) {
    if (
      !localizedConfirm(
        [
          "",
          "删除好友？下一步可选择是否保留对话。",
          "删除整段对话和消息？",
          "删除该人设？",
          "删除模型配置及关联密钥？",
        ][kind],
      )
    )
      return;
    const cascade =
      kind === 1 &&
      localizedConfirm("同时删除关联对话及消息？点取消将保留对话并解除关联。");
    await api(paths[kind] + "/" + id + "?cascade=" + cascade, "DELETE");
    if ((kind === 1 && contact === id) || (kind === 2 && conv === id)) {
      C(0);
      V(0);
      L([]);
      D({});
      R("");
      T("");
    }
    await refresh();
    toast("已删除");
  }
  function draft(regenerate = false) {
    if (!config) throw Error("请先在模型管理中选择服务商和模型");
    if (!text.trim() && !attachment) throw Error("请先输入好友消息");
    if (
      attachment &&
      (!attachment.text.trim() ||
        !endpoint ||
        attachment.approved !== endpoint ||
        sensitiveExtract(attachment.text))
    )
      throw Error("请核对并授权本次使用的资料");
    return {
      text: text.trim()
        ? text
        : "请帮我解释一下这份资料，提炼重点和需要注意的细节。",
      ...(attachment
        ? {
            material: {
              kind: attachment.kind,
              text: attachment.text,
              destination: endpoint,
            },
          }
        : {}),
      extra,
      online,
      subject: online ? subject : "",
      my_voice: myVoice,
      conversation: conv || null,
      contact: contact || null,
      model,
      profile,
      regenerate,
      ...ctx,
    };
  }
  async function generate(regen = false) {
    if (busy) return;
    if (autoName) throw Error("请先暂停自动回复，再手动生成");
    const d = draft(regen);
    if (!config?.configured) throw Error("请先在模型管理中填写密钥");
    B(true);
    if (attachment) attach({ ...attachment, approved: "" });
    setResearch(undefined);
    R("");
    try {
      const r = await request(
        "chat/" + (regen ? "regenerate" : "generate"),
        "POST",
        d,
      );
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (buf + value).split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          const v = JSON.parse(line);
          if (v.error) throw Error(v.error);
          if (v.research) setResearch(v.research);
          if (v.text) R((prev) => prev + v.text);
          if (v.id) {
            V(v.id);
            L(await api("conversations/" + v.id + "/messages"));
            await refresh();
          }
        }
      }
    } finally {
      B(false);
    }
  }
  async function backup(plain = false) {
    if (
      plain &&
      !localizedConfirm("导出的 JSON 包含未加密的好友资料和消息，继续吗？")
    )
      return false;
    if (!plain && pwd.length < 8) throw Error("请输入至少 8 位备份密码");
    const data = await post("backup", { password: plain ? "" : pwd });
    const ok = await invoke<boolean>("save_backup", { data, plain });
    if (ok) toast("已保存文件");
    return ok;
  }
  async function reset(restore = false) {
    if (autoName) throw Error("请先暂停自动回复");
    if (restore) {
      const data = await invoke<string>("open_backup");
      if (!data) return;
      const args = { data, password: pwd };
      const info = await post("restore", args);
      if (
        !localizedConfirm(
          "将恢复 " +
            info.contacts +
            " 位好友、" +
            info.messages +
            " 条消息，覆盖现有数据并移除密钥。请先保存当前数据的加密备份。",
        )
      )
        return;
      if (!(await backup())) return;
      await post("restore", { ...args, confirm: true });
    } else {
      if (
        !localizedConfirm(
          "永久清除应用内好友、消息、模型、密钥、设置和统计？外部备份和本机音色保留。",
        ) ||
        !localizedConfirm("无法撤销，确定清空？")
      )
        return;
      await api("data?confirm=true", "DELETE");
    }
    clearDelivery();
    localStorage.removeItem(summaryKey);
    await desktop(await api("settings"), true);
    location.reload();
  }
  if (!db.version)
    return (
      <main className="loading">
        <img src={logo} alt="" />
        {statusText(fail) || tr("正在连接本地服务…")}
        {fail && <button onClick={start}>{tr("重试")}</button>}
      </main>
    );
  const options = (
    path: string,
    value: number,
    setId: (n: number) => void,
    placeholder?: string,
  ) => (
    <select
      disabled={busy}
      aria-label={paths.includes(path) ? tr(pages[paths.indexOf(path)]) : path}
      value={value}
      onChange={(e) => setId(+e.target.value)}
    >
      {(placeholder || !value) && (
        <option value={0}>
          {(placeholder && tr(placeholder)) || tr("尚未配置")}
        </option>
      )}
      {list(path).map((x) => (
        <option key={x.id} value={x.id}>
          {x.nickname || x.name || x.display_name + " · " + x.model_id}
        </option>
      ))}
    </select>
  );
  const field = (k: string, v: any, change: (v: any) => void) =>
    typeof v === "boolean" ? (
      <Toggle key={k} name={tr(labels[k])} on={v} change={change} />
    ) : (
      <label key={k}>
        {tr(labels[k])}
        {[
          "system_prompt",
          "summary",
          "background_info",
          "communication_preferences",
        ].includes(k) ? (
          <textarea value={v} onChange={(e) => change(e.target.value)} />
        ) : (
          <input
            type={
              k === "key"
                ? "password"
                : typeof v === "number" || k.endsWith("_price")
                  ? "number"
                  : "text"
            }
            value={v ?? ""}
            step="any"
            autoComplete="off"
            placeholder={
              k === "shortcut"
                ? "CommandOrControl+Shift+A"
                : k === "model_id"
                  ? tr("填写官方模型 ID")
                  : k.endsWith("_price")
                    ? tr("价格未配置")
                    : ""
            }
            onChange={(e) =>
              change(
                e.target.type === "number"
                  ? e.target.value === ""
                    ? null
                    : +e.target.value
                  : e.target.value,
              )
            }
          />
        )}
      </label>
    );
  const money = (rows: Row[]) =>
    rows.length && rows.every((r) => r.estimated_cost != null)
      ? "¥ " + rows.reduce((n, r) => n + r.estimated_cost, 0).toFixed(6)
      : tr("价格未配置或用量未知");
  const today = new Date().toLocaleDateString("sv-SE");
  const welcome = page === 0 && intro && !config?.configured && !history.length;
  const navigation = (id: number, inMenu = false) => {
    const Icon = icons[id],
      name = tr(pages[id]);
    return (
      <button
        type="button"
        key={id}
        disabled={busy}
        aria-label={name}
        title={name}
        aria-current={page === id ? "page" : undefined}
        onClick={() => {
          setMore(false);
          go(id);
        }}
        className={
          inMenu ? "menu-item" : id === 6 ? "settings-link" : "nav-item"
        }
      >
        <Icon />
        <span>
          {id === 7
            ? tr("会话")
            : id === 10
              ? tr("记忆")
              : id === 8
                ? tr("声音")
                : name}
        </span>
        {id === 7 && autoName && <i className="ready" />}
      </button>
    );
  };
  return (
    <div className={"shell section-" + page + (welcome ? " first-use" : "")}>
      <nav className="site-nav" aria-label={tr("主菜单")}>
        <div className="nav-row">
          <button
            className="brand"
            aria-label={tr("小回首页")}
            disabled={busy}
            onClick={() => go(9)}
            aria-current={page === 9 ? "page" : undefined}
          >
            <img src={logo} alt="" />
            <strong>{tr("小回")}</strong>
          </button>
          <div className="nav-main">
            {navigation(9)}
            {db.version.platform === "darwin" && (
              <>
                {navigation(7)}
                {navigation(10)}
                {navigation(8)}
              </>
            )}
            {navigation(6)}
          </div>
          <div className="system-tools">
            <div className="nav-shortcuts">
              {navigation(0)}
              {navigation(2)}
            </div>
            <div className="nav-menu">
              <button
                className="nav-item menu-button"
                aria-label={tr("更多管理")}
                aria-expanded={more}
                aria-controls="manage-menu"
                title={tr("更多管理")}
                disabled={busy}
                data-active={[1, 3, 4, 5].includes(page)}
                onClick={() => setMore(!more)}
              >
                <span>{tr("更多管理")}</span>
                <ChevronDown />
              </button>
              {more && (
                <div className="menu-popover" id="manage-menu">
                  {[4, 3, 1, 5].map((i) => navigation(i, true))}
                </div>
              )}
            </div>
            <button
              className="language-button"
              aria-label={
                language === "en" ? "切换到简体中文" : "Switch to English"
              }
              onClick={() => setLanguage(language === "en" ? "zh" : "en")}
            >
              {language === "en" ? "中文" : "EN"}
            </button>
          </div>
        </div>
      </nav>
      <section className="workspace">
        {!welcome && page !== 9 && (
          <header className="page-header">
            {autoName && page !== 7 && (
              <button
                title={tr("管理后台自动回复")}
                className="live-chat"
                onClick={() => go(7)}
              >
                <i className="ready" />
                <span>
                  {tr("自动回复 ·")} {autoName}
                </span>
              </button>
            )}
            <h2>{page ? tr(pages[page]) : current?.title || tr("AI 聊天")}</h2>
            <div className="flex-1" />
            {!page && (
              <>
                <button disabled={busy} onClick={() => open()}>
                  <Plus />
                  {tr("新建对话")}
                </button>
                {config ? (
                  <div className="model-quick">
                    <i className={config.configured ? "ready" : ""} />
                    <select
                      aria-label={tr("聊天模型")}
                      value={model}
                      disabled={busy}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        if (id === 0) edit(4);
                        else M(id);
                      }}
                    >
                      {list("models").map((m) => (
                        <option key={m.id} value={m.id}>
                          {vendorName(m.provider)} · {m.model_id}
                          {!m.configured ? tr(" · 缺密钥") : ""}
                        </option>
                      ))}
                      <option value={0}>{tr("＋ 添加其他模型")}</option>
                    </select>
                    <button
                      aria-label={tr("编辑当前模型")}
                      disabled={busy}
                      title={tr("编辑当前模型")}
                      onClick={() => edit(4, config)}
                    >
                      <PenLine />
                    </button>
                  </div>
                ) : (
                  <button
                    className="header-link"
                    disabled={busy}
                    onClick={() => edit(4)}
                  >
                    <Boxes />
                    {tr("配置模型")}
                  </button>
                )}
                <button title={tr("上下文面板")} onClick={() => H(!panel)}>
                  <PanelRight />
                </button>
              </>
            )}
            {page === 7 && (
              <button
                className="header-link"
                disabled={busy}
                onClick={() => edit(4)}
              >
                <Plus />
                {tr("添加模型")}
              </button>
            )}
            {page > 0 && page < 5 && (
              <button className="primary" onClick={() => edit(page)}>
                <Plus />
                {tr("新增")}
              </button>
            )}
          </header>
        )}
        {db.version.platform === "darwin" && (
          <main
            className={
              "manage automations" + (page === 10 ? " memory-area" : "")
            }
            hidden={page !== 7 && page !== 10}
          >
            <Auto
              visible={page === 7}
              memoryPage={page === 10}
              openRooms={() => go(7)}
              onActive={setAutoName}
              reportRooms={setOverview}
              model={model}
              profile={profile}
              configs={list("models") as Config[]}
              modelName={config?.model_id}
              profileName={ai?.name}
              ready={!!config?.configured && !!config.automatic && !!profile}
              library={(data) => post("auto/library", data)}
              generate={(d) => request("chat/generate", "POST", d)}
              cancel={(ticket) =>
                post("chat/cancel?ticket=" + encodeURIComponent(ticket))
              }
              history={(id) => api("conversations/" + id + "/messages")}
              refresh={refresh}
            />
          </main>
        )}
        {page === 9 ? (
          <Home
            overview={overview}
            open={go}
            model={config?.display_name + " · " + config?.model_id}
            configured={!!config?.configured}
          />
        ) : page === 8 ? (
          <VoiceStudio />
        ) : page === 7 || page === 10 ? null : !page ? (
          <div className="columns">
            <main
              className={
                "chat" +
                (intro && !config?.configured && !history.length
                  ? " onboarding"
                  : "")
              }
            >
              {welcome && (
                <Welcome
                  model={() => edit(4, config)}
                  studio={
                    db.version.platform === "darwin" ? () => go(8) : undefined
                  }
                />
              )}
              {welcome && (
                <div className="line welcome-toolbar">
                  <h2>{tr("AI 聊天")}</h2>
                  <div className="flex-1" />
                  <button
                    className="text-link"
                    onClick={() => {
                      setIntro(false);
                      localStorage.setItem("xiaohui.intro.hidden", "yes");
                    }}
                  >
                    {tr("收起引导")}
                    <ChevronRight />
                  </button>
                </div>
              )}
              <div className="line contact-row">
                <b>
                  <Users />
                  {tr("对话好友")}
                </b>
                <div className="flex-1">
                  {options(
                    "contacts",
                    contact,
                    (id) => {
                      if (conv || (contact && contact !== id)) open(0, id);
                      else {
                        C(id);
                        D({});
                      }
                    },
                    "临时对话 · 不关联好友",
                  )}
                </div>
                <button
                  disabled={busy}
                  title={tr("添加好友")}
                  onClick={() => edit(1)}
                >
                  <Plus />
                </button>
              </div>
              {!!history.length && (
                <details>
                  <summary>
                    {tr("查看历史消息 ·")} {history.length} {tr("条")}
                  </summary>
                  {history.map((m) => (
                    <article key={m.id}>
                      <small>
                        {m.role === "user" ? tr("好友消息") : tr("AI 候选")} ·{" "}
                        {m.created_at.slice(0, 16).replace("T", " ")}
                      </small>
                      <p>{m.content}</p>
                      <button
                        disabled={busy}
                        onClick={async () => {
                          if (localizedConfirm("删除消息并清除旧摘要？")) {
                            await api("messages/" + m.id, "DELETE");
                            L(history.filter((x) => x.id !== m.id));
                            if (m.content === text) T("");
                            if (m.content === reply) R("");
                            await refresh();
                          }
                        }}
                      >
                        <Trash2 />
                        {tr("删除")}
                      </button>
                      <button
                        onClick={() =>
                          m.role === "user" ? T(m.content) : R(m.content)
                        }
                      >
                        {tr("载入编辑")}
                      </button>
                    </article>
                  ))}
                </details>
              )}
              <div className="box compose-box">
                <div className="line">
                  <b>
                    <MessageSquareText />
                    {tr("好友消息")}
                  </b>
                  <div className="flex-1" />
                  <button
                    disabled={busy}
                    onClick={() => {
                      T("");
                      attach(undefined);
                    }}
                  >
                    {tr("清空")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={async () =>
                      T(await invoke("clipboard", { value: null }))
                    }
                  >
                    <Clipboard />
                    {tr("粘贴微信消息")}
                  </button>
                </div>
                <textarea
                  aria-label={tr("好友消息正文")}
                  disabled={busy}
                  maxLength={8000}
                  value={text}
                  onChange={(e) => T(e.target.value)}
                  placeholder={tr("在这里输入或粘贴好友发来的消息…")}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter")
                      generate();
                  }}
                />
                {db.version.platform === "darwin" && (
                  <Attachment
                    data={attachment}
                    update={attach}
                    target={endpoint}
                    label={
                      config
                        ? [
                            config.display_name,
                            config.model_id,
                            config.base_url,
                          ].join(" · ")
                        : ""
                    }
                    busy={busy}
                  />
                )}
                <div className="line lookup">
                  <label>
                    <input
                      disabled={busy}
                      type="checkbox"
                      checked={myVoice}
                      onChange={(e) => setVoice(e.target.checked)}
                    />
                    {tr("我的微信语气")}
                  </label>
                  <label>
                    <input
                      disabled={busy}
                      type="checkbox"
                      checked={online}
                      onChange={(e) => {
                        setOnline(e.target.checked);
                        setResearch(undefined);
                      }}
                    />
                    {tr("联网查资料")}
                  </label>
                  {online && (
                    <input
                      aria-label={tr("联网主题")}
                      placeholder={tr("主题留空时自动识别")}
                      maxLength={40}
                      disabled={busy}
                      value={subject}
                      onChange={(e) => {
                        setSubject(e.target.value);
                        setResearch(undefined);
                      }}
                    />
                  )}
                </div>
                {online && (
                  <small>
                    {tr(
                      "公开主题词会提交给 DuckDuckGo 和维基百科。可先预览主题，避免包含私人信息。",
                    )}
                  </small>
                )}
                <input
                  disabled={busy}
                  value={extra}
                  onChange={(e) => E(e.target.value)}
                  placeholder={tr(
                    "补充要求（选填），例如：委婉拒绝，留个下次见面的机会",
                  )}
                />
                <div className="line">
                  <button
                    disabled={busy}
                    onClick={async () =>
                      A({
                        preview: await post("chat/preview", draft()),
                        regen: reply
                          ? await post("chat/preview", draft(true))
                          : null,
                        url: config?.base_url,
                      })
                    }
                  >
                    <Eye />
                    {tr("预览上下文")}
                  </button>
                  <div className="flex-1" />
                  {busy ? (
                    <button onClick={() => post("chat/cancel")}>
                      <Square />
                      {tr("停止生成")}
                    </button>
                  ) : (
                    <button className="primary" onClick={() => generate()}>
                      <Sparkles />
                      {tr("生成回复")}
                      <kbd aria-hidden="true">⌘ ↵</kbd>
                    </button>
                  )}
                </div>
              </div>
              <div className="box result">
                <div className="line">
                  <b>
                    <Sparkles />
                    {tr("候选回复")}
                  </b>
                  <small>{ai?.name}</small>
                  <div className="flex-1" />
                  <button
                    disabled={busy || !reply}
                    onClick={() => generate(true)}
                  >
                    <RefreshCw />
                    {tr("重新生成")}
                  </button>
                </div>
                <textarea
                  aria-label={tr("候选回复正文")}
                  readOnly={busy}
                  value={reply}
                  onChange={(e) => R(e.target.value)}
                  placeholder={
                    busy
                      ? tr("正在生成…")
                      : tr("回复会显示在这里，你可以直接编辑。")
                  }
                />
                <References data={research} />
                <div className="line">
                  <small>{tr("请核对内容后，在微信中手动发送")}</small>
                  <div className="flex-1" />
                  <button
                    className="primary"
                    disabled={!reply || busy}
                    onClick={async () =>
                      toast(await invoke("clipboard", { value: reply }))
                    }
                  >
                    <Copy />
                    {tr("复制回复")}
                  </button>
                </div>
              </div>
              <small>
                {tr("生成时会把消息和选中的上下文交给")}{" "}
                {config?.base_url || tr("你选择的模型服务商")}
                {tr("，可能产生费用。")}
              </small>
            </main>
            {panel && (
              <aside>
                <div className="line">
                  <h3>{tr("回复设置")}</h3>
                  <div className="flex-1" />
                  <button onClick={() => H(false)}>
                    <X />
                  </button>
                </div>
                <fieldset disabled={busy}>
                  <label>
                    {tr("AI 人设")}
                    {options("profiles", profile, P)}
                  </label>
                  <label>
                    {tr("当前模型")}
                    {options("models", model, M)}
                  </label>
                  <hr />
                  <h3>{tr("好友资料")}</h3>
                  {friend ? (
                    <article>
                      <b>{friend.nickname}</b>
                      <small>{friend.tags}</small>
                      <p>
                        {[
                          friend.remark,
                          friend.background_info,
                          friend.communication_preferences,
                        ]
                          .filter(Boolean)
                          .join("\n")}
                      </p>
                      <button onClick={() => edit(1, friend)}>
                        <PenLine />
                        {tr("编辑资料")}
                      </button>
                    </article>
                  ) : (
                    <small>{tr("选择好友后可使用备注和沟通偏好")}</small>
                  )}
                  <hr />
                  <h3>{tr("本次上下文")}</h3>
                  {[
                    "include_profile",
                    "include_history",
                    "include_summary",
                  ].map((k, i) => (
                    <Toggle
                      key={k}
                      name={
                        [
                          "好友资料与偏好",
                          "近期消息 · " + s.history + " 条",
                          "对话摘要",
                        ][i]
                      }
                      on={!!ctx[k]}
                      change={(v) => D({ ...ctx, [k]: v })}
                    />
                  ))}
                  <button onClick={() => D({})}>{tr("排除全部上下文")}</button>
                  {current && (
                    <>
                      <p>{current.summary || tr("尚无摘要")}</p>
                      <button onClick={() => edit(2, current)}>
                        {tr("编辑对话摘要")}
                        <ChevronRight />
                      </button>
                    </>
                  )}
                </fieldset>
              </aside>
            )}
          </div>
        ) : (
          <main className={"manage records page-" + page}>
            {page < 5 && (
              <>
                <div className="line">
                  <input
                    placeholder={
                      page === 2
                        ? tr("搜索标题、消息或摘要")
                        : tr("搜索") +
                          (language === "en" ? " " : "") +
                          tr(pages[page])
                    }
                    value={q}
                    onChange={(e) => Q(e.target.value)}
                  />
                  {page === 2 && options("contacts", filter, G, "全部好友")}
                </div>
                {page === 4 && (
                  <small>
                    {tr(
                      "每项配置单独保存密钥。测试连接只获取模型列表。更换服务商或地址会清除该项旧密钥。",
                    )}
                  </small>
                )}
                {!list(paths[page]).length && (
                  <div className="empty">
                    <img src={logo} alt="" />
                    <h3>
                      {tr("暂无")}
                      {language === "en" ? " " : ""}
                      {tr(["", "好友", "对话", "人设", "模型"][page])}
                    </h3>
                    <button onClick={() => edit(page)}>
                      <Plus />
                      {tr("添加第一项")}
                    </button>
                  </div>
                )}
                {list(paths[page])
                  .filter(
                    (x) =>
                      (!filter || page !== 2 || x.contact_id === filter) &&
                      (!q ||
                        JSON.stringify(x)
                          .toLowerCase()
                          .includes(q.toLowerCase()) ||
                        matches.includes(x.id)),
                  )
                  .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
                  .map((x) => (
                    <article key={x.id}>
                      <div className="line">
                        <b>
                          {x.name || x.nickname || x.title || x.display_name}
                        </b>
                        {page === 4 && <small>{vendorName(x.provider)}</small>}
                        {x.is_default && <small>{tr("默认")}</small>}
                        <div className="flex-1" />
                        {page < 3 && (
                          <button
                            onClick={() =>
                              page === 1 ? open(0, x.id) : open(x.id)
                            }
                          >
                            {tr("打开对话")}
                            <ArrowUpRight />
                          </button>
                        )}
                        {page === 4 && (
                          <button
                            onClick={async () => {
                              toast("正在连接…");
                              const ids = await post(
                                "models/" + x.id + "/test",
                              );
                              A({ ids, row: x });
                            }}
                          >
                            {tr("测试连接")}
                          </button>
                        )}
                        <button
                          title={tr("编辑")}
                          onClick={() => edit(page, x)}
                        >
                          <PenLine />
                        </button>
                        <button
                          title={tr("删除")}
                          onClick={() => remove(page, x.id)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                      <p>
                        {[
                          x.tags,
                          x.remark,
                          x.communication_preferences,
                          x.tone,
                          x.system_prompt,
                          get("contacts", x.contact_id)?.nickname,
                          x.summary,
                          x.model_id,
                          x.base_url,
                          page === 4
                            ? x.configured
                              ? tr("密钥已保存")
                              : tr("未配置密钥")
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <small>
                        {x.updated_at.slice(0, 16).replace("T", " ")}
                      </small>
                    </article>
                  ))}
              </>
            )}
            {page === 5 && (
              <>
                {[today, today.slice(0, 7)].map((t, i) => {
                  const a = list("usage").filter((x) =>
                    x.created_at.startsWith(t),
                  );
                  return (
                    <article key={i}>
                      <h3>
                        {i ? tr("本月") : tr("今日")} · {a.length} {tr("次")}
                      </h3>
                      <p>
                        {a.reduce(
                          (n, r) =>
                            n + (r.input_tokens || 0) + (r.output_tokens || 0),
                          0,
                        )}{" "}
                        {tr("已知 Token ·")} {money(a)}
                      </p>
                    </article>
                  );
                })}
                <h3>{tr("调用明细")}</h3>
                {list("usage")
                  .reverse()
                  .map((x) => (
                    <article key={x.id}>
                      {x.model_id} {tr("· 输入")} {x.input_tokens ?? tr("未知")}{" "}
                      {tr("/ 输出")} {x.output_tokens ?? tr("未知")} ·{" "}
                      {money([x])}
                      <small>{x.created_at}</small>
                    </article>
                  ))}
              </>
            )}
            {page === 6 && (
              <>
                <article>
                  <h3>{tr("外观与系统")}</h3>
                  <label>
                    {t("显示语言")}
                    <select
                      aria-label={t("显示语言")}
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                    >
                      <option value="zh">{tr("简体中文")}</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                  <label>
                    {tr("主题")}
                    <select
                      value={s.theme}
                      onChange={(e) => S({ ...s, theme: e.target.value })}
                    >
                      <option value="system">{tr("跟随系统")}</option>
                      <option value="light">{tr("浅色")}</option>
                      <option value="dark">{tr("深色")}</option>
                    </select>
                  </label>
                  {Object.keys(s)
                    .filter((k) => k !== "theme")
                    .map((k) => field(k, s[k], (v) => S({ ...s, [k]: v })))}
                  <button
                    className="primary"
                    onClick={async () => {
                      const before = db.settings;
                      await api("settings", "PUT", s);
                      try {
                        await desktop(s, true);
                      } catch (e) {
                        await api("settings", "PUT", before);
                        await desktop(before, true);
                        throw e;
                      }
                      await refresh();
                      toast("设置已保存");
                    }}
                  >
                    {tr("保存设置")}
                  </button>
                </article>
                <article>
                  <h3>{tr("数据与隐私")}</h3>
                  <p>
                    {tr(
                      "手动生成和已开启的自动回复会向所选服务商提交消息与上下文。聊天保存在本机未加密的 SQLite 中。备份不含密钥、会话口吻和本机音色。音色在声音工作室单独删除。",
                    )}
                  </p>
                  <input
                    type="password"
                    placeholder={tr("备份或恢复密码（至少 8 位）")}
                    value={pwd}
                    onChange={(e) => W(e.target.value)}
                  />
                  <button onClick={() => backup()}>{tr("加密备份")}</button>
                  <button onClick={() => backup(true)}>{tr("明文导出")}</button>
                  <button onClick={() => reset(true)}>{tr("恢复备份")}</button>
                  <button className="danger" onClick={() => reset()}>
                    {tr("清空聊天和设置")}
                  </button>
                </article>
                <article>
                  <h3>{tr("本地服务 · 已连接")}</h3>
                  <p>
                    Xiaohui {db.version.version} · {db.version.platform}
                  </p>
                  <small>{db.version.data}</small>
                </article>
              </>
            )}
          </main>
        )}
      </section>
      {modal && (
        <div
          className="veil"
          onKeyDown={(e) => {
            if (e.key === "Escape") A(undefined);
          }}
        >
          <form
            className={modal.kind === 4 ? "model-form" : undefined}
            role="dialog"
            aria-modal="true"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="line">
              <h2>
                {modal.preview
                  ? tr("本次请求预览")
                  : modal.ids
                    ? tr("连接成功 · 选择模型")
                    : modal.kind === 4
                      ? modal.row?.id
                        ? tr("编辑模型")
                        : tr("选择模型服务商")
                      : tr(pages[modal.kind])}
              </h2>
              <div className="flex-1" />
              <button
                type="button"
                aria-label={tr("关闭弹窗")}
                onClick={() => A(undefined)}
              >
                <X />
              </button>
            </div>
            {modal.preview ? (
              <>
                <small>{modal.url}</small>
                <h3>{tr("生成回复")}</h3>
                <pre>{JSON.stringify(modal.preview, null, 2)}</pre>
                {modal.regen && (
                  <details>
                    <summary>{tr("重新生成时的请求")}</summary>
                    <pre>{JSON.stringify(modal.regen, null, 2)}</pre>
                  </details>
                )}
              </>
            ) : modal.ids ? (
              modal.ids.map((id: string) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => edit(4, { ...modal.row, model_id: id })}
                >
                  {id}
                </button>
              ))
            ) : (
              <>
                {modal.kind === 4 ? (
                  <ProviderEditor
                    catalog={list("providers") as Vendor[]}
                    fields={modal.fields}
                    row={modal.row}
                    field={field}
                    change={(fields) => A({ ...modal, fields })}
                    discover={(data) => post("discover", data)}
                  />
                ) : (
                  Object.entries(modal.fields).map(([k, v]) =>
                    field(k, v, (value) =>
                      A({ ...modal, fields: { ...modal.fields, [k]: value } }),
                    ),
                  )
                )}
                <button
                  className="primary"
                  disabled={
                    modal.kind === 4 &&
                    (!modal.fields.provider || !modal.fields.model_id.trim())
                  }
                >
                  {tr("保存")}
                </button>
              </>
            )}
          </form>
        </div>
      )}
      {msg && <div role="status">{statusText(msg)}</div>}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
