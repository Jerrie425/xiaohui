import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Headphones,
  LoaderCircle,
  RotateCw,
  Search,
  Send,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { wx, BeforeClick, credential } from "./delivery";
import { type VoiceProfile, VOICE } from "./memory";
import { tr, statusText } from "./locale";
import {
  Envelope,
  useMeter,
  VoiceReview,
  WarmVoice,
  type Clip,
} from "./VoiceTools";

type Recipient = { name: string; id: string };
type Target = { pin: string; name: string; direct: boolean };
type Status = { ready: boolean; qingyu?: boolean; voices?: VoiceProfile[] };
const stopped = "无法核实发送结果。请在微信检查，本次不会重发。";
const deviceHelp = "请把空闲的 BlackHole 2ch 设为麦克风，扬声器保持正常输出。";
function explanation(error: unknown) {
  if (!(error instanceof Error) || !error.message)
    return "暂时无法连接微信，请检查辅助功能权限。";
  if (error.message.includes("草稿"))
    return "微信里有草稿，已停止。请先处理草稿。";
  if (error.message.includes("有新消息"))
    return "会话有新消息，请查看后重新决定。";
  if (error.message.includes("自动继续") || error.message.includes("自动回复"))
    return "微信当前不可用，本次没有发送。";
  return error.message;
}

export default function QuickVoice({
  initial = VOICE,
  disabled = false,
}: {
  initial?: string;
  disabled?: boolean;
}) {
  const [shown, show] = useState(false);
  return (
    <>
      <button
        className="quick-action"
        disabled={disabled}
        onClick={() => show(true)}
      >
        <AudioLines />
        {tr("快捷语音")}
      </button>
      {shown &&
        createPortal(
          <Panel initial={initial} close={() => show(false)} />,
          document.body,
        )}
    </>
  );
}
function Panel({ initial, close }: { initial: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null),
    pin = useRef(""),
    lock = useRef(false);
  const [target, select] = useState<Target>();
  const [items, list] = useState<Recipient[]>([]);
  const [status, device] = useState<Status>();
  const [voice, choose] = useState<string>(initial);
  const [search, filter] = useState("");
  const [line, edit] = useState("");
  const [state, set] = useState<
    | "loading"
    | "choosing"
    | "ready"
    | "preview"
    | "submit"
    | "confirmed"
    | "uncertain"
  >("loading");
  const [problem, warn] = useState("");
  const meter = useMeter();
  const [ticket, save] = useState("");
  const [replayNeeded, requireReplay] = useState(false);
  const result = state === "confirmed" || state === "uncertain";
  const busy = state !== "ready" && !result;
  const text = line.trim();
  const valid =
    !!text &&
    Array.from(text).length <= 90 &&
    !credential.test(text) &&
    !/[\u0000-\u001f<|]/.test(text) &&
    /[\u3400-\u9fffA-Za-z0-9]/.test(text);
  const available =
    status?.qingyu &&
    (voice === VOICE || status.voices?.some((v) => v.usable && v.id === voice));
  const canRun = !!target && valid && available && !busy && !result;
  const visible = items.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  function forget() {
    save("");
    meter.reset();
    warn("");
    requireReplay(false);
  }
  async function release() {
    const old = pin.current;
    pin.current = "";
    select(undefined);
    forget();
    if (old) await wx("quickRelease", { pin: old }).catch(() => {});
  }
  async function refresh(move = "") {
    if (lock.current) return;
    lock.current = true;
    set("loading");
    warn("");
    try {
      const current = await wx<Status>("voiceStatus");
      device(current);
      if (!target) {
        const rows = await wx<{ items: Recipient[] }>(
          "list",
          move ? { move } : {},
        );
        list(rows.items || []);
      }
    } catch (e) {
      warn(explanation(e));
    } finally {
      set("ready");
      lock.current = false;
    }
  }
  useEffect(() => {
    ref.current?.showModal();
    void refresh();
    return () => {
      const active = pin.current;
      if (active) void wx("quickRelease", { pin: active }).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!ticket) return;
    const expiry = window.setTimeout(() => {
      requireReplay(true);
      warn("试听已过期或设置已更改，请重新试听。");
    }, 89000);
    return () => clearTimeout(expiry);
  }, [ticket]);
  async function pick(item: Recipient) {
    if (lock.current || result || !item.id) return;
    lock.current = true;
    set("choosing");
    forget();
    try {
      const chosen = await wx<Target>("quickChoose", { id: item.id });
      if (!chosen?.pin || !chosen.name)
        throw Error("目标会话位置已变化，请刷新会话列表后重选");
      if (!ref.current?.open) {
        await wx("quickRelease", { pin: chosen.pin });
        return;
      }
      pin.current = chosen.pin;
      select(chosen);
      filter("");
    } catch (e) {
      warn(explanation(e));
    } finally {
      lock.current = false;
      set("ready");
    }
  }
  async function perform(send: boolean) {
    if (
      !target ||
      !canRun ||
      lock.current ||
      (send && (!status?.ready || replayNeeded))
    )
      return;
    lock.current = true;
    const args: Record<string, string> = { voice, text, pin: target.pin };
    warn("");
    set(send ? "submit" : "preview");
    const id = send ? "" : meter.start();
    try {
      if (!send) args.meter = id;
      else if (ticket) args.ticket = ticket;
      const clip = await wx<Clip>(send ? "quickVoice" : "quickPreview", args);
      if (send) {
        set(clip.status === "confirmed" ? "confirmed" : "uncertain");
        if (clip.status !== "confirmed") warn(stopped);
        save("");
      } else {
        if (!clip.ticket) throw Error("无法载入语音。");
        meter.finish(id, clip);
        save(clip.ticket);
        requireReplay(false);
        set("ready");
      }
    } catch (e) {
      if (send && !(e instanceof BeforeClick)) {
        set("uncertain");
        warn(stopped);
      } else {
        set("ready");
        warn(explanation(e));
      }
      if (!send) meter.finish(id);
      if (ticket) requireReplay(true);
      save("");
    } finally {
      lock.current = false;
    }
  }
  function leave() {
    if (lock.current) return;
    ref.current?.close();
    close();
  }
  return (
    <dialog
      ref={ref}
      className="quick-panel"
      aria-labelledby="quick-title"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <div className="quick-head">
        <div>
          <h2 id="quick-title">{tr("快捷语音")}</h2>
          <p>{tr("只发这一条，不开启自动回复。")}</p>
        </div>
        <button disabled={busy} onClick={leave} aria-label={tr("关闭")}>
          <X />
        </button>
      </div>
      {!target ? (
        <section>
          <label className="quick-search">
            <Search />
            <input
              autoFocus
              aria-label={tr("筛选微信会话")}
              value={search}
              placeholder={tr("筛选当前列表里的单聊或群聊")}
              autoComplete="off"
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          <div className="quick-pages">
            <span>{tr("微信最近会话")}</span>
            <button
              disabled={busy}
              onClick={() => void refresh("previous")}
              aria-label={tr("上一页")}
            >
              <ChevronUp />
            </button>
            <button
              disabled={busy}
              onClick={() => void refresh("next")}
              aria-label={tr("下一页")}
            >
              <ChevronDown />
            </button>
            <button
              disabled={busy}
              onClick={() => void refresh()}
              aria-label={tr("刷新会话")}
            >
              <RotateCw />
            </button>
          </div>
          <div className="quick-chats">
            {visible.map((item, i) => (
              <button
                key={item.id + i}
                disabled={busy}
                onClick={() => void pick(item)}
              >
                <span>{Array.from(item.name.trim())[0]}</span>
                <strong>{item.name}</strong>
              </button>
            ))}
            {!busy && !visible.length && !problem && (
              <p>
                {tr("本页没有匹配的会话。可以翻页，或在微信里打开对话再刷新。")}
              </p>
            )}
          </div>
          {busy && (
            <p aria-live="polite">
              {tr(
                state === "choosing" ? "正在核对收件人…" : "正在读取微信会话…",
              )}
            </p>
          )}
        </section>
      ) : (
        <>
          <div className="quick-target">
            {target.direct ? <UserRound /> : <Users />}
            <div>
              <small>{tr("收件人")}</small>
              <strong>{target.name}</strong>
            </div>
            {!result && (
              <button
                disabled={busy}
                onClick={async () => {
                  await release();
                  await refresh();
                }}
              >
                {tr("更换")}
              </button>
            )}
          </div>
          <div className="quick-speaker">
            <select
              aria-label={tr("发送音色")}
              value={voice}
              disabled={busy || result}
              onChange={(e) => {
                choose(e.target.value);
                forget();
              }}
            >
              <option value={VOICE}>{tr("清语")}</option>
              {status?.voices
                ?.filter((v) => v.usable)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </select>
            {!!available && !result && (
              <WarmVoice key={voice} voice={voice} automatic disabled={busy} />
            )}
          </div>
          <div className="quick-script">
            <textarea
              aria-label={tr("要发送的语音内容")}
              autoFocus
              disabled={busy || result}
              value={line}
              rows={3}
              maxLength={90}
              onChange={(e) => {
                edit(e.target.value);
                forget();
              }}
              placeholder={tr("写下想说的话…")}
            />
            <div>
              {meter.frame?.levels && (
                <Envelope clip={meter.frame} playing={!!meter.meter} />
              )}
              <small>{line.length} / 90</small>
            </div>
          </div>
          {state === "ready" && ticket && !replayNeeded && (
            <p>{tr("试听已就绪。发送时会使用刚才听到的录音。")}</p>
          )}
          {text && !valid && (
            <p role="alert">
              {tr("仅限一行可朗读的文字，请移除密钥、口令和特殊符号。")}
            </p>
          )}
          {!status?.qingyu && (
            <p role="alert">{tr("请先在声音工作室安装语音包。")}</p>
          )}
          {status?.qingyu && !status.ready && !result && (
            <p>
              {tr(deviceHelp)}{" "}
              <button
                className="text-link"
                disabled={busy}
                onClick={() => void refresh()}
              >
                {tr("重新检查")}
              </button>
            </p>
          )}
          {state === "confirmed" && (
            <>
              <p className="quick-success" aria-live="polite">
                <Check />
                {tr("已确认发出一条微信语音")}
              </p>
              <VoiceReview voice={voice} onlyLast />
            </>
          )}
        </>
      )}
      {!!problem && (
        <p role="alert" className="quick-error">
          {statusText(problem)}
        </p>
      )}
      {target && (
        <div className="quick-footer">
          {result ? (
            <button className="primary" onClick={leave}>
              {tr("完成")}
            </button>
          ) : (
            <>
              <button disabled={!canRun} onClick={() => void perform(false)}>
                {state === "preview" ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <Headphones />
                )}
                {tr(
                  state === "preview"
                    ? "正在试听…"
                    : ticket
                      ? "重新试听"
                      : "先试听",
                )}
              </button>
              <button
                className="primary"
                disabled={!canRun || !status?.ready || replayNeeded}
                onClick={() => void perform(true)}
              >
                {state === "submit" ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <Send />
                )}
                {tr(state === "submit" ? "正在发送…" : "发送语音")}
              </button>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
