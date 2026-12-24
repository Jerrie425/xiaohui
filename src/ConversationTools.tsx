import { tr, statusText, useLanguage } from "./locale";
import { useState, useEffect } from "react";
import { BookOpen, ChevronRight, Check, Plus, X } from "lucide-react";
import { canonical, replyPart } from "./replyParts";
import type { Props, Review, Resolve, Recent, Resolution } from "./delivery";
import {
  clearLearning,
  training,
  vote,
  rewind,
  hints,
  choices,
  profileOf,
  train,
  privateLine,
  validNotes,
} from "./learning";
import type { Preferences, Preview } from "./memory";
import { validAlias, type GroupRule } from "./participation";

export function Participation({
  value,
  onChange,
}: {
  value: GroupRule;
  onChange: (group: GroupRule) => void;
}) {
  return (
    <div className="participation">
      <div className="line">
        <b>{tr("群聊参与方式")}</b>
        <select
          aria-label={tr("群聊参与方式")}
          value={value.mode}
          onChange={(e) =>
            onChange({ ...value, mode: e.target.value as GroupRule["mode"] })
          }
        >
          <option value="all">{tr("每条都回")}</option>
          <option value="smart">{tr("智能参与")}</option>
          <option value="mention">{tr("仅被 @ 时回复")}</option>
        </select>
      </div>
      {value.mode !== "all" && (
        <>
          <label>
            {tr("我的群昵称")}
            <input
              aria-label={tr("我的群昵称")}
              placeholder={tr("填微信显示的群昵称，不用加 @")}
              autoComplete="off"
              maxLength={48}
              value={value.alias}
              onChange={(e) => onChange({ ...value, alias: e.target.value })}
            />
          </label>
          <small>
            {value.mode === "mention"
              ? tr("只识别正文中的 @昵称。定时开场和主动续聊在此模式下关闭。")
              : tr(
                  "优先回应点名、面向全群的提问和同一成员接着说的话。其他人的闲聊会跳过。",
                )}
          </small>
          {!validAlias(value.alias) && (
            <small role="alert">{tr("请先填写你的群昵称")}</small>
          )}
        </>
      )}
    </div>
  );
}

export function ReviewList({
  items,
  resolve,
  history,
  locked,
}: {
  items: Review[];
  resolve?: Resolve;
  history: Props["history"];
  locked: boolean;
}) {
  const [selected, setSelected] = useState<Review>(),
    [preview, setPreview] = useState<{ source: string; reply: string }>(),
    [error, setError] = useState(""),
    [retry, ask] = useState(false),
    [busy, setBusy] = useState(false);
  if (!items.length) return null;
  const current = items.find(
    (r) => r.id === selected?.id && r.stamp === selected.stamp,
  );
  async function choose(item: Review) {
    setBusy(true);
    ask(false);
    setSelected(item);
    setError("");
    setPreview(undefined);
    try {
      const messages = await history(item.conversation);
      const source = messages.find((m) => m.role === "user")?.content || "";
      const reply = canonical(
        messages.find((m) => m.role === "assistant")?.content || "",
      );
      if (!reply || !source) throw Error();
      setPreview({
        source,
        reply: item.cuts
          ? replyPart(reply, item.cuts, item.part, item.spoken)
          : reply,
      });
    } catch {
      setError("本地原文已不可用，请到微信核对");
    } finally {
      setBusy(false);
    }
  }
  async function act(action: Resolution) {
    if (!current || !resolve || locked || busy) return;
    setBusy(true);
    setError("");
    try {
      await resolve(current, action);
      ask(false);
      setSelected(undefined);
      setPreview(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="delivery-review">
      <summary>
        {tr("核对发送结果 ·")} {items.length}
      </summary>
      <p>
        {tr("微信没有返回明确的发送结果。请对照微信查看，小回不会自动重发。")}
      </p>
      <div className="review-rows">
        {items.map((v, i) => (
          <button
            key={v.id}
            disabled={busy}
            aria-pressed={v === current}
            onClick={() => void choose(v)}
          >
            {v.spoken ? tr("语音") : tr("文字")} ·{" "}
            {v.stamp
              ? new Date(v.stamp).toLocaleTimeString([], { hour12: false })
              : i + 1}{" "}
            {v.total > 1 && "(" + (v.part + 1) + "/" + v.total + ")"}
          </button>
        ))}
      </div>
      {current && (
        <div className="review-detail">
          {preview && (
            <>
              <small>{tr("对方说")}</small>
              <p>{preview.source}</p>
              <small>{tr("准备发送")}</small>
              <p>{preview.reply}</p>
            </>
          )}
          <div className="line">
            <button disabled={busy || locked} onClick={() => void act("sent")}>
              <Check />
              {current.part + 1 < current.total
                ? tr("已发，结束剩余分段")
                : tr("已发出")}
            </button>
            <button disabled={busy || locked} onClick={() => void act("skip")}>
              {tr("跳过此条")}
            </button>
            <button
              disabled={busy || locked || !current.visible || !preview}
              onClick={() => ask(!retry)}
            >
              {tr("补发…")}
            </button>
          </div>
          {!current.visible && (
            <small>{tr("原消息已不在微信当前可见范围，无法补发。")}</small>
          )}
          {retry && (
            <div className="review-confirm">
              <p>{tr("请确认微信里没有发出这一段。重复发送无法自动撤回。")}</p>
              <button
                disabled={busy || locked}
                className="primary"
                onClick={() => void act("retry")}
              >
                {tr("确认未发，补发一次")}
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert">{statusText(error)}</p>}
    </details>
  );
}

export function Feedback({
  room,
  items,
  save,
}: {
  items: Recent[];
  room: string;
  save: (pair: { incoming: string; reply: string }) => void;
}) {
  const [target, select] = useState<Recent>(),
    [value, edit] = useState(""),
    [done, saved] = useState(false);
  const [progress, update] = useState(() => training(room));
  if (!items.length) return null;
  return (
    <details className="feedback">
      <summary>{tr("最近回复 · 教小回怎么说")}</summary>
      <small>
        {tr(
          "评价只保留选项和长度档位。偏好会影响本会话后续回复，再点一次取消。",
        )}
      </small>
      {items.map((t) => (
        <div key={t.id} className="example-wrapper">
          <div className="reply-example">
            <div>
              <small>{t.incoming.slice(0, 160)}</small>
              <p>{t.answer.slice(0, 180)}</p>
            </div>
            <button
              onClick={() => {
                select(t);
                edit(t.answer.slice(0, 160));
                saved(false);
              }}
            >
              {tr("不像我")}
            </button>
          </div>
          <div className="vote-options">
            {choices.map((value, i) => (
              <button
                key={value}
                aria-pressed={progress.votes.some(
                  (v) => v.id === t.id && v.value === value,
                )}
                onClick={() =>
                  update(vote(room, t.id, value, Array.from(t.answer).length))
                }
              >
                {tr(
                  ["像我", "再短些", "多讲点", "更体贴", "说重点", "少追问"][i],
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
      {target && (
        <div className="adjust">
          <p>{target.incoming.slice(0, 160)}</p>
          <textarea
            aria-label={tr("这次我会这样说")}
            value={value}
            maxLength={160}
            onChange={(e) => edit(e.target.value)}
          />
          <small>
            {tr(
              "只存为当前会话的示范，后续熟人模式会参考这句话。不会发到微信。",
            )}
          </small>
          {privateLine(value) || privateLine(target.incoming) ? (
            <p role="alert">{tr("请先去除敏感内容")}</p>
          ) : (
            <button
              disabled={!value.trim()}
              onClick={() => {
                save({
                  incoming: target.incoming.slice(0, 160),
                  reply: value.trim(),
                });
                select(undefined);
                saved(true);
              }}
            >
              {tr("记住这个说法")}
            </button>
          )}
        </div>
      )}
      {done && <small role="status">{tr("已保存到这个会话的示范")}</small>}
    </details>
  );
}

export function PersonalMemory({
  room,
  prefs,
  turns,
  save,
}: {
  room: string;
  prefs: Preferences;
  turns: Preview[];
  save: (v: Partial<Preferences>) => void;
}) {
  const [state, update] = useState(() => training(room));
  const rows = state.rows;
  useEffect(() => {
    function refresh(e: Event) {
      if ((e as CustomEvent).detail === room) update(training(room));
    }
    window.addEventListener("xiaohui-training", refresh);
    return () => window.removeEventListener("xiaohui-training", refresh);
  }, [room]);
  const [note, setNote] = useState(""),
    [days, setDays] = useState(0),
    [member, setMember] = useState(""),
    [marked, mark] = useState<number[]>([]);
  const candidates = turns
    .filter(
      (t) =>
        t.side === "out" &&
        t.original &&
        t.text.trim() &&
        t.text.length <= 300 &&
        !privateLine(t.text),
    )
    .slice(-40)
    .reverse();
  const participants = turns
    .filter(
      (t) => t.side === "in" && t.member && /^[a-f0-9]{16}$/.test(t.member),
    )
    .reverse()
    .filter((t, i, list) => list.findIndex((x) => x.member === t.member) === i)
    .slice(0, 12);
  const notes = validNotes(prefs.notes);
  const chosen = candidates.filter((t) => marked.includes(t.id));
  const summary = profileOf(rows);
  const language = useLanguage();
  function add() {
    const text = note.trim();
    if (!text || privateLine(text) || notes.length >= 12 || !prefs.enabled)
      return;
    save({
      notes: [
        ...notes,
        {
          id: crypto.randomUUID(),
          text,
          member,
          expires: days ? Date.now() + days * 86400000 : 0,
        },
      ],
    });
    setNote("");
  }
  return (
    <details className="config learned">
      <summary>
        <BookOpen />
        {tr("口吻学习与偏好")}
        <span>
          {prefs.learn ? tr("学习中") : tr("手动")} · {notes.length}
        </span>
        <ChevronRight />
      </summary>
      <div className="drawer">
        <label className="consent">
          <input
            type="checkbox"
            checked={prefs.learn}
            onChange={(e) => save({ learn: e.target.checked })}
          />
          {tr("从我亲自发出的新文字学习口吻")}
        </label>
        <small>
          {tr(
            "仅在本会话运行时生效。保留最近 120 条的句长、标点、表情和常用语气词统计。启用后统计摘要会随请求提供给模型。",
          )}
        </small>
        <div className="style-readout">
          <b>{rows.length} / 120</b>
          <span>
            {summary
              .split("，")
              .map(statusText)
              .join(language === "en" ? ", " : "，") ||
              tr("至少需要 3 条可用样本")}
          </span>
        </div>
        {!!state.votes.length && (
          <p className="vote-summary">
            {tr("回复偏好")} · {state.votes.length}{" "}
            <span>{hints(state.votes).map(tr).join(" · ")}</span>
          </p>
        )}
        {!!state.undo.length && (
          <button onClick={() => update(rewind(room))}>
            {tr("撤销上次学习")} · {state.undo.length}
          </button>
        )}
        {!!(rows.length || state.votes.length || state.undo.length) && (
          <button
            onClick={() => {
              clearLearning(room);
              update(training(room));
            }}
          >
            {tr("清除口吻统计")}
          </button>
        )}
        {!!candidates.length && (
          <details className="select-examples">
            <summary>{tr("从已导入的消息选择本人样本")}</summary>
            <small>
              {tr(
                "只勾选自己亲自写的内容，排除代发和转发。可在记忆中导入更多聊天记录。",
              )}
            </small>
            {candidates.map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  checked={marked.includes(t.id)}
                  onChange={(e) =>
                    mark(
                      e.target.checked
                        ? [...marked, t.id]
                        : marked.filter((id) => id !== t.id),
                    )
                  }
                />
                {t.text}
              </label>
            ))}
            <button
              disabled={!chosen.length}
              onClick={() => {
                train(
                  room,
                  chosen.map((t) => ({
                    id: "history:" + t.id,
                    text: t.text,
                  })),
                );
                update(training(room));
                mark([]);
              }}
            >
              {tr("分析选中样本")}
            </button>
          </details>
        )}
        <b>
          {tr("希望小回记住的事 ·")} {notes.length}/12
        </b>
        <small>
          {tr(
            "开启记忆后会参考相关备注，最多带入 6 条。只填写可以交给模型的内容，避免保存隐私。",
          )}
        </small>
        {notes.map((n) => (
          <div className="pinned-note" key={n.id}>
            <div>
              <small>
                {n.member ? tr("指定成员") : tr("整个会话")} ·{" "}
                {n.expires
                  ? new Date(n.expires).toLocaleDateString()
                  : tr("长期")}
              </small>
              <p>{n.text}</p>
            </div>
            <button
              aria-label={tr("移除备注")}
              onClick={() =>
                save({ notes: notes.filter((item) => item.id !== n.id) })
              }
            >
              <X />
            </button>
          </div>
        ))}
        <input
          aria-label={tr("会话备注")}
          value={note}
          disabled={!prefs.enabled}
          maxLength={120}
          placeholder={tr("例如，朋友最近准备考试，别总追问进度")}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="line">
          {!!participants.length && (
            <select
              aria-label={tr("备注适用范围")}
              value={member}
              onChange={(e) => setMember(e.target.value)}
            >
              <option value="">{tr("整个会话")}</option>
              {participants.map((t) => (
                <option key={t.member} value={t.member}>
                  {tr("说过「")}
                  {t.text.slice(0, 18)}
                  {tr("」的成员")}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label={tr("备注有效期")}
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            <option value="0">{tr("长期")}</option>
            <option value="7">{tr("7 天")}</option>
            <option value="30">{tr("30 天")}</option>
          </select>
          <button
            disabled={
              !prefs.enabled ||
              !note.trim() ||
              privateLine(note) ||
              notes.length >= 12
            }
            onClick={add}
          >
            <Plus />
            {tr("添加备注")}
          </button>
        </div>
        {privateLine(note) && (
          <small role="alert">{tr("请先去除敏感内容")}</small>
        )}
      </div>
    </details>
  );
}
