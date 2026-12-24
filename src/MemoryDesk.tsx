import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  BookMarked,
  Check,
  ChevronDown,
  Clock3,
  History,
  MessagesSquare,
  PencilLine,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { tr, useLanguage, statusText } from "./locale";
import {
  training,
  rewind,
  hints,
  privateLine,
  validNotes,
  profileOf,
  clearLearning,
  type Note,
} from "./learning";
import type { Library, LibraryRequest, Preferences, Preview } from "./memory";

const categories = ["", "称呼", "偏好", "近况", "共同梗"] as const;
const sections = ["聊天记录", "长期备注", "口吻学习"] as const;
type Topic = (typeof categories)[number];

export function MemoryIntro({ open }: { open: () => void }) {
  return (
    <section className="memory-intro">
      <div className="memory-glyph">
        <BookOpen />
      </div>
      <h2>{tr("从一个会话开始")}</h2>
      <p>
        {tr(
          "选择微信会话后，就能在这里搜索已保存的消息、整理备注和查看口吻学习。",
        )}
      </p>
      <button className="primary" onClick={open}>
        {tr("选择会话")}
        <ArrowRight />
      </button>
    </section>
  );
}

export default function MemoryDesk({
  room,
  name,
  direct,
  prefs,
  library,
  save,
  open,
  running,
  used,
}: {
  room: string;
  name: string;
  direct: boolean;
  prefs: Preferences;
  library: LibraryRequest;
  save: (patch: Partial<Preferences>) => void;
  open: () => void;
  running: boolean;
  used: number;
}) {
  const language = useLanguage();
  const [section, select] = useState(0),
    [query, setQuery] = useState(""),
    [topic, filter] = useState<Topic>("");
  const [view, show] = useState<Library>(),
    [error, fail] = useState(false),
    [loading, load] = useState(true);
  const [entry, compose] = useState<Note>(),
    [days, expire] = useState(0),
    [confirm, ask] = useState("");
  const [report, update] = useState(() => training(room)),
    [saved, announce] = useState(false);
  const revision = useRef(0);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (entry) editor.current?.scrollIntoView({ block: "nearest" });
  }, [entry?.id]);
  const scope = prefs.memory.scope;
  const notes = validNotes(prefs.notes);
  const total = running ? used : prefs.memory.count;
  const limit = prefs.limit;
  const allowed = prefs.enabled;
  const summary = profileOf(report.rows);
  useEffect(() => {
    function refresh(e: Event) {
      if ((e as CustomEvent).detail === room) update(training(room));
    }
    window.addEventListener("xiaohui-training", refresh);
    return () => window.removeEventListener("xiaohui-training", refresh);
  }, [room]);
  async function fetchPage(token: number, prior?: Library) {
    load(true);
    fail(false);
    try {
      const data = await library({
        action: "view",
        scope,
        limit,
        query: query.trim(),
        topic,
        before: prior?.rows[0]?.id || 0,
      });
      if (token === revision.current)
        show(prior ? { ...data, rows: [...data.rows, ...prior.rows] } : data);
    } catch {
      if (token === revision.current) fail(true);
    } finally {
      if (token === revision.current) load(false);
    }
  }
  useEffect(() => {
    const token = ++revision.current;
    show(undefined);
    load(true);
    fail(false);
    if (!allowed || section !== 0) return;
    const timer = setTimeout(() => void fetchPage(token), query ? 200 : 0);
    return () => {
      clearTimeout(timer);
      revision.current++;
    };
  }, [room, scope, allowed, limit, topic, query, section, total]);
  function start(row?: Preview, note?: Note) {
    if (running || !allowed || entry) return;
    const text = note?.text ?? row?.text?.trim().slice(0, 120) ?? "";
    const member =
      note?.member ?? (!direct && row?.side === "in" ? row.member : "") ?? "";
    compose({
      id: note?.id || crypto.randomUUID(),
      member,
      text,
      expires: note?.expires || 0,
    });
    expire(note?.expires ? -1 : row?.topic === "近况" ? 7 : 0);
    announce(false);
    ask("");
  }
  function pin() {
    if (
      !entry ||
      running ||
      !allowed ||
      !entry.text.trim() ||
      privateLine(entry.text)
    )
      return;
    const expires =
      days === -1 ? entry.expires : days ? Date.now() + days * 86400000 : 0;
    const next = validNotes([
      ...notes.filter((v) => v.id !== entry.id),
      { ...entry, text: entry.text.trim(), expires },
    ]);
    if (next.length > notes.length || notes.some((v) => v.id === entry.id)) {
      save({ notes: next });
      compose(undefined);
      announce(true);
    }
  }
  const editing = entry && notes.some((v) => v.id === entry.id);
  const date = (ts: number) =>
    new Date(ts).toLocaleDateString(language === "en" ? "en-US" : "zh-CN", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const switchSection = (i: number) => {
    select(i);
    compose(undefined);
    ask("");
    announce(false);
  };
  const displayNotes = notes.slice().reverse();
  return (
    <section className="memory-desk">
      <div className="desk-head">
        <div>
          <h2>{name}</h2>
          <p>
            {direct ? tr("单聊") : tr("群聊")} ·{" "}
            {allowed
              ? limit
                ? tr("最近") + " " + limit
                : tr("全部")
              : tr("记忆已关")}{" "}
            · {tr("本机保存")} {total}
          </p>
        </div>
        <button className="desk-link" onClick={open}>
          {tr("会话设置")}
          <ArrowRight />
        </button>
      </div>
      <div className="desk-sections" role="group" aria-label={tr("记忆中心")}>
        {sections.map((s, i) => {
          const Icon = [MessagesSquare, BookMarked, History][i];
          return (
            <button
              key={s}
              aria-pressed={section === i}
              onClick={() => switchSection(i)}
            >
              <Icon />
              {tr(s)}
              <span>
                {
                  [
                    allowed ? Math.min(total, limit || Infinity) : 0,
                    notes.length,
                    report.rows.length,
                  ][i]
                }
              </span>
            </button>
          );
        })}
      </div>
      {running && (
        <p className="desk-caption">
          {tr("自动回复运行中，暂停后可修改备注。")}
        </p>
      )}
      {!allowed && section !== 2 && (
        <p className="desk-quiet">{tr("这次不读取或更新记忆。")}</p>
      )}
      {allowed && section === 0 && (
        <>
          <div className="desk-search">
            <label>
              <Search />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={100}
                autoComplete="off"
                aria-label={tr("搜索当前记忆")}
                placeholder={tr("搜索当前记忆")}
              />
            </label>
            <select
              aria-label={tr("筛选话题")}
              value={topic}
              onChange={(e) => filter(e.target.value as Topic)}
            >
              {categories.map((v) => (
                <option value={v} key={v}>
                  {tr(v || "全部话题")}
                </option>
              ))}
            </select>
          </div>
          <p className="desk-caption" aria-live="polite">
            {error
              ? tr("记忆读取失败，请重新选择会话")
              : loading
                ? tr("读取中…")
                : !view?.count
                  ? tr("没有找到消息")
                  : view.count + " " + tr("条消息")}{" "}
            · {tr("搜索和话题筛选仅在本机进行")}
          </p>
        </>
      )}
      {section === 1 && allowed && (
        <div className="desk-subhead">
          <p>
            {tr(
              "备注最多 12 条，每次带入最多 6 条。只记录愿意提供给所选模型的内容。",
            )}
          </p>
          <button
            onClick={() => start()}
            disabled={running || !!entry || notes.length >= 12}
          >
            <Plus />
            {tr("添加备注")}
          </button>
        </div>
      )}
      {!!entry && allowed && (
        <div className="note-editor" ref={editor}>
          <div className="desk-subhead">
            <strong>{tr(editing ? "修改备注" : "存为备注")}</strong>
            <button onClick={() => compose(undefined)} aria-label={tr("取消")}>
              <X />
            </button>
          </div>
          <textarea
            autoFocus
            rows={2}
            value={entry.text}
            maxLength={120}
            placeholder={tr("会话备注")}
            aria-label={tr("会话备注")}
            onChange={(e) => compose({ ...entry, text: e.target.value })}
          />
          <div className="desk-tools">
            <span>{tr(entry.member ? "仅对应发言人" : "整个会话")}</span>
            <select
              aria-label={tr("备注有效期")}
              value={days}
              onChange={(e) => expire(+e.target.value)}
            >
              {entry.expires > 0 && (
                <option value={-1}>{date(entry.expires)}</option>
              )}
              <option value={0}>{tr("长期")}</option>
              <option value={7}>{tr("7 天")}</option>
              <option value={30}>{tr("30 天")}</option>
            </select>
            <button
              className="primary"
              onClick={pin}
              disabled={
                running ||
                !entry.text.trim() ||
                privateLine(entry.text) ||
                (!editing && notes.length >= 12)
              }
            >
              <Check />
              {tr("保存备注")}
            </button>
          </div>
          <small>
            {privateLine(entry.text)
              ? tr("请先去除敏感内容")
              : tr("内容会随当前会话提供给所选模型。")}
          </small>
        </div>
      )}
      {saved && (
        <p className="saved-note" aria-live="polite">
          {tr("已保存到长期备注")}
        </p>
      )}
      {allowed && section === 0 && view && (
        <>
          <div className="desk-list">
            {view.rows
              .slice()
              .reverse()
              .map((r) => (
                <article key={r.id} className="desk-item">
                  <div className="memory-author">
                    {r.side === "out"
                      ? r.original
                        ? tr("发出")
                        : tr("小回")
                      : tr("收到")}
                  </div>
                  <div>
                    <p>{r.text}</p>
                    {r.topic && <small>{tr(r.topic)}</small>}
                  </div>
                  {r.side === "in" &&
                    !privateLine(r.text) &&
                    (direct || r.member) && (
                      <button
                        aria-label={tr("存为备注")}
                        title={tr("存为备注")}
                        disabled={notes.length >= 12 || running || !!entry}
                        onClick={() => start(r)}
                      >
                        <Pin />
                      </button>
                    )}
                </article>
              ))}
          </div>
          {view.more && (
            <button
              className="desk-next"
              disabled={loading}
              onClick={() => void fetchPage(++revision.current, view)}
            >
              {tr("更早的消息")}
              <ChevronDown />
            </button>
          )}
        </>
      )}
      {allowed && section === 1 && (
        <div className="desk-list">
          {!notes.length && (
            <p className="desk-quiet">
              {tr("没有长期备注。可以从聊天记录中选一句，或自己写一条。")}
            </p>
          )}
          {displayNotes.map((n) => (
            <article className="desk-item desk-note" key={n.id}>
              <div>
                <p>{n.text}</p>
                <small>
                  {tr(n.member ? "仅对应发言人" : "整个会话")} ·{" "}
                  {n.expires ? date(n.expires) : tr("长期")}
                </small>
              </div>
              <div className="desk-tools">
                {confirm === n.id ? (
                  <>
                    <button onClick={() => ask("")}>{tr("取消")}</button>
                    <button
                      className="danger"
                      onClick={() => {
                        save({ notes: notes.filter((x) => x.id !== n.id) });
                        ask("");
                        announce(false);
                      }}
                    >
                      {tr("确认移除")}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      aria-label={tr("修改备注")}
                      disabled={running || !!entry}
                      onClick={() => start(undefined, n)}
                    >
                      <PencilLine />
                    </button>
                    <button
                      disabled={running || !!entry}
                      aria-label={tr("移除备注")}
                      onClick={() => ask(n.id)}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {section === 2 && (
        <div className="training-panel">
          <div className="desk-subhead">
            <h3>{tr("我的说话习惯")}</h3>
            <span>{prefs.learn ? tr("学习中") : tr("手动")}</span>
          </div>
          <div className="training-numbers">
            {[
              [report.rows.length, 120, tr("本人样本")],
              [report.votes.length, 30, tr("回复评价")],
              [prefs.corrections.length, 30, tr("手写示范")],
            ].map(([n, max, label]) => (
              <div key={label}>
                <p>{label}</p>
                <b>{n}</b> <small>/ {max}</small>
                <progress value={+n} max={+max} aria-label={String(label)} />
              </div>
            ))}
          </div>
          <p>
            {summary
              ? summary
                  .split("，")
                  .map(statusText)
                  .join(language === "en" ? ", " : "，")
              : tr("至少需要 3 条可用样本")}
          </p>
          {!!report.votes.length && (
            <p>
              {tr("回复偏好")} ·{" "}
              {hints(report.votes).map(tr).join(" · ") || tr("继续评价看看")}
            </p>
          )}
          <p className="desk-caption">
            {tr(
              "只调整当前会话的口吻统计和评价偏好。手写示范单独管理，撤销不影响聊天记录。",
            )}
          </p>
          <div className="desk-tools">
            {!!report.updated && (
              <small>
                <Clock3 />
                {date(report.updated)}
              </small>
            )}
            <button
              disabled={!report.undo.length}
              onClick={() => {
                update(rewind(room));
                ask("");
              }}
            >
              <RotateCcw />
              {tr("撤销上次学习")} · {report.undo.length}
            </button>
            {confirm === "reset" ? (
              <>
                <button onClick={() => ask("")}>{tr("取消")}</button>
                <button
                  className="danger"
                  onClick={() => {
                    clearLearning(room);
                    update(training(room));
                    ask("");
                  }}
                >
                  {tr("确认清除统计和评价")}
                </button>
              </>
            ) : (
              <button
                disabled={
                  !report.rows.length &&
                  !report.votes.length &&
                  !report.undo.length
                }
                onClick={() => ask("reset")}
              >
                {tr("清除学习记录")}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
