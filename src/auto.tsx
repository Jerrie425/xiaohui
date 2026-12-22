import { vendorName, destination, type Config } from "./ProviderEditor";
import { StyleCardEditor } from "./PromptTools";
import { VoiceSettings, Coach, speechNames } from "./VoiceSettings";
import { HistoryImport } from "./HistoryImport";
import { References, type Research } from "./references";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  empty,
  readPreferences,
  persist,
  preset,
  type Preview,
  type Library,
  type Limit,
  type Session,
  type SpeechMode,
  type Preferences,
} from "./memory";
import {
  cancelRoom,
  credential,
  runQueue,
  wx,
  type Props,
  type Target,
} from "./delivery";
import {
  ShieldCheck,
  MessagesSquare,
  MessageSquareText,
  AudioLines,
  Plus,
  X,
  Users,
  UserRound,
  SlidersHorizontal,
  Clock3,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Minimize2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

type Choice = { name: string; id: string };
type Slot = { id: number; name: string; running: boolean; busy: boolean };
type Manager = Props & {
  configs: Config[];
  onActive: (name: string) => void;
  visible: boolean;
};
export default function Auto(p: Manager) {
  const fresh = (id: number): Slot => ({
    id,
    name: "",
    running: false,
    busy: false,
  });
  const next = useRef(1);
  const [rooms, setRooms] = useState<Slot[]>([fresh(0)]);
  const [selected, select] = useState(0);
  const [pauseEpoch, pauseAll] = useState(0);
  const running = rooms.filter((r) => r.running);
  const label =
    running.length > 1 ? running.length + " 个会话" : running[0]?.name || "";
  useEffect(() => p.onActive(label), [label]);
  function patch(id: number, changes: Partial<Slot>) {
    setRooms((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...changes } : r)),
    );
  }
  function add() {
    const blank = rooms.find((r) => !r.name);
    if (blank) {
      select(blank.id);
      return;
    }
    const room = fresh(next.current++);
    setRooms((rows) => [...rows, room]);
    select(room.id);
  }
  function close(room: Slot) {
    if (room.running || room.busy || rooms.length < 2) return;
    const keep = rooms.filter((r) => r.id !== room.id);
    setRooms(keep);
    if (selected === room.id) select(keep[0].id);
  }
  return (
    <>
      <div className="room-tabs">
        <div className="room-list">
          {rooms.map((r) => (
            <div
              key={r.id}
              className={selected === r.id ? "chip chosen" : "chip"}
            >
              <button
                aria-pressed={selected === r.id}
                title={r.name || "新会话"}
                onClick={() => select(r.id)}
              >
                <i className={r.running ? "ready" : ""} />
                <span>{r.name || "新会话"}</span>
              </button>
              {!r.running && rooms.length > 1 && (
                <button
                  className="remove"
                  title={"移除" + (r.name || "新会话")}
                  disabled={r.busy}
                  onClick={() => close(r)}
                >
                  <X />
                </button>
              )}
            </div>
          ))}
        </div>
        <button
          className="add-room"
          disabled={rooms.some((r) => !r.name && r.id === selected)}
          onClick={add}
        >
          <Plus />
          添加会话
        </button>
        {running.length > 1 && (
          <button className="danger" onClick={() => pauseAll((x) => x + 1)}>
            全部暂停
          </button>
        )}
      </div>
      {rooms.map((room) => (
        <div key={room.id} hidden={room.id !== selected} className="room-pane">
          <Room
            {...p}
            visible={p.visible && room.id === selected}
            pauseEpoch={pauseEpoch}
            report={(changes) => patch(room.id, changes)}
            onActive={(name) => patch(room.id, { running: !!name })}
          />
        </div>
      ))}
    </>
  );
}
function Room(
  input: Manager & {
    report: (changes: Partial<Slot>) => void;
    pauseEpoch: number;
  },
) {
  const [modelChoice, chooseModel] = useState<number>();
  const modelId = modelChoice ?? input.model;
  const chosen = input.configs.find((m) => m.id === modelId);
  const label = chosen
    ? vendorName(chosen.provider) + " · " + chosen.model_id
    : "未选择模型";
  const p = {
    ...input,
    model: modelId,
    modelName: label,
    ready: !!(chosen?.automatic && chosen.configured && input.profile),
    destination: destination(chosen),
  };
  const modelStamp = (args: Props) =>
    JSON.stringify([args.model, args.profile, args.ready, args.destination]);
  const [target, setTarget] = useState<Target>(),
    [choices, setChoices] = useState<Choice[]>([]),
    [running, setRunning] = useState(false),
    [confirmed, confirm] = useState(false),
    [backlog, setBacklog] = useState(true),
    [status, note] = useState("请先选择一个微信会话"),
    [pending, setPending] = useState(0),
    [uncertain, setUncertain] = useState(0),
    [count, setCount] = useState(0),
    [locking, lock] = useState(false),
    [checked, setChecked] = useState("");
  const [research, setResearch] = useState<Research>();
  const [prefs, setPrefs] = useState<Preferences>(() =>
      readPreferences("initial"),
    ),
    [used, setUsed] = useState(0),
    [reuse, setReuse] = useState(false),
    [more, setMore] = useState(false),
    [turns, setTurns] = useState<Preview[]>([]),
    [hello, setHello] = useState(false),
    [event, setEvent] = useState(""),
    [switching, setSwitching] = useState(false),
    [loading, setLoading] = useState(false);
  const { policy, examples, enabled, memory, limit, relationship, split } =
    prefs;
  const voiceName = "小回 · " + prefs.speakerName;
  const proactive = policy.daily || policy.idle || hello;
  const invalid =
    credential.test(examples) ||
    credential.test(prefs.guide) ||
    loading ||
    (policy.daily &&
      (!policy.time || policy.time < "09:00" || policy.time >= "22:00")) ||
    (policy.idle &&
      (!enabled ||
        !Number.isInteger(policy.minutes) ||
        policy.minutes < 1 ||
        policy.minutes > 1439));
  function edit(changes: Partial<Preferences>) {
    confirm(false);
    setPrefs((prev) => ({ ...prev, ...changes }));
  }
  useEffect(() => {
    if (running || !target) return;
    const saved = readPreferences(target.memoryId);
    setResearch(undefined);
    setPrefs(saved);
    setReuse(false);
    setTurns([]);
    setHello(false);
    confirm(false);
    setEvent("");
    let live = true;
    setMore(false);
    const hydrate = !!(saved.memory.turns.length || saved.memory.count);
    setLoading(hydrate);
    if (hydrate)
      void p
        .library({
          action: "sync",
          scope: saved.memory.scope,
          turns: saved.memory.turns,
          limit: 0,
        })
        .then((result) => {
          if (!live) return;
          const updated = { ...saved.memory, turns: [], count: result.count };
          persist(target.memoryId, { ...saved, memory: updated });
          setPrefs((prev) => ({ ...prev, memory: updated }));
          setTurns(result.rows);
          setMore(result.more);
        })
        .catch(() => {
          if (live) note("记忆读取失败，请重新选择会话");
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    return () => {
      live = false;
    };
  }, [target, running]);
  const liveSession = useRef<Session | null>(null),
    submitting = useRef(false),
    session = useRef(0),
    generating = useRef(false),
    current = useRef(p);
  current.current = p;
  const key = modelStamp(p);
  useEffect(() => {
    confirm(false);
  }, [key]);
  const activeKey = useRef("");
  function stop(reason: string) {
    session.current++;
    liveSession.current = null;
    setSwitching(false);
    if (generating.current && target) cancelRoom(target.pin, p);
    generating.current = false;
    setRunning(false);
    confirm(false);
    note(reason);
    p.onActive("");
    if (target) void wx("stop", { pin: target.pin }).catch(() => {});
  }
  useEffect(() => {
    p.report({ name: target?.name || "", busy: locking });
  }, [target, locking]);
  const pinned = useRef("");
  const arming = useRef(false);
  useEffect(() => {
    if (running || arming.current) stop("已全部暂停");
  }, [p.pauseEpoch]);
  useEffect(() => {
    if (running && key !== activeKey.current)
      stop("已暂停 · 模型或人设已变更，请重新核对");
  }, [key, running]);
  useEffect(
    () => () => {
      session.current++;
      if (pinned.current) {
        cancelRoom(pinned.current, current.current);
        void wx("release", { pin: pinned.current }).catch(() => {});
      }
    },
    [],
  );
  async function list(move = "") {
    lock(true);
    try {
      const result = await wx<{ items: Choice[] }>("list", { move });
      setChoices(result.items);
      if (!target)
        note(
          result.items.length
            ? "请选择一个群聊或单聊"
            : "请打开微信，展开会话列表后刷新",
        );
    } catch (e) {
      note(String(e));
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (p.visible && !running && !target && !locking) void list();
  }, [p.visible]);
  async function choose(id = "") {
    lock(true);
    setTarget(undefined);
    confirm(false);
    setChecked("");
    setCount(0);
    setUncertain(0);
    setPending(0);
    note("正在连接独立聊天窗口…");
    try {
      if (pinned.current) {
        await wx("release", { pin: pinned.current });
        pinned.current = "";
      }
      const item = await wx("choose", { id });
      pinned.current = item.pin;
      if (!item.memoryId) throw Error("无法识别会话");
      setTarget(item);
      note("已连接，请核对会话名称和类型");
    } catch (e) {
      note(String(e));
    } finally {
      lock(false);
    }
  }
  function applyHistory(result: Library, clear = false) {
    if (!target) return;
    const updated = clear
      ? empty()
      : { ...memory, turns: [], count: result.count };
    persist(target.memoryId, { ...prefs, memory: updated });
    edit({ memory: updated });
    setReuse(!clear);
    if (!clear) setBacklog(false);
    setTurns(result.rows);
    setMore(result.more);
  }
  async function browseHistory(clear = false) {
    lock(true);
    try {
      const result = await p.library({
        scope: memory.scope,
        action: clear ? "drop" : "view",
        limit: 0,
        before: turns[0]?.id || 0,
      });
      if (clear) applyHistory(result, true);
      else {
        setTurns([...result.rows, ...turns]);
        setMore(result.more);
      }
    } catch (e) {
      note(String(e));
    } finally {
      lock(false);
    }
  }
  async function setMode(speech: SpeechMode) {
    if (!target || locking || loading || switching || speech === prefs.speech)
      return;
    if (!running) {
      edit({ speech });
      // Save only the mode here. Other edits and pending memory choices
      // are applied when this room is started.
      persist(target.memoryId, { ...readPreferences(target.memoryId), speech });
      return;
    }
    const context = liveSession.current,
      token = session.current;
    if (
      !context ||
      context.key !== target.memoryId ||
      context.switching ||
      submitting.current
    )
      return;
    const valid = () =>
      session.current === token && liveSession.current === context;
    context.switching = true;
    setSwitching(true);
    try {
      await wx("setSpeech", {
        pin: target.pin,
        speak: speech === "always" ? "yes" : "no",
      });
      if (!valid()) return;
      context.speech = speech;
      setPrefs((prev) => ({ ...prev, speech }));
      // A room running without memory must leave its previous history intact.
      persist(
        context.key,
        context.enabled ? context : { ...readPreferences(context.key), speech },
      );
      setEvent("");
    } catch (e) {
      if (valid()) stop("已暂停 · 回复方式切换失败，请重新核对");
    } finally {
      context.switching = false;
      if (valid()) setSwitching(false);
    }
  }
  async function start() {
    if (invalid || !confirmed || !target || running || !p.ready || locking)
      return;
    const token = ++session.current,
      valid = () => session.current === token;
    chooseModel(p.model);
    activeKey.current = key;
    lock(true);
    note("正在定位最新消息…");
    setCount(0);
    try {
      arming.current = true;
      await wx("arm", {
        pin: target.pin,
        listen: prefs.listen ? "yes" : "no",
        voice: prefs.speaker,
        speak: prefs.speech !== "text" ? "yes" : "no",
        proactive: proactive ? "yes" : "no",
      });
      if (!valid() || activeKey.current !== modelStamp(current.current)) {
        stop("配置已变化，请重新开启");
        return;
      }
      if (enabled && !reuse && memory.count) {
        await p.library({ action: "drop", scope: memory.scope });
        if (!valid()) return;
      }
      arming.current = false;
      const context: Session = {
        ...prefs,
        key: target.memoryId,
        hello,
        direct: !!target.direct,
        examples: examples.trim(),
        memory: enabled && reuse ? { ...memory } : empty(),
        onChange: setUsed,
        onEvent: setEvent,
        onResearch: setResearch,
      };
      persist(context.key, enabled ? context : prefs);
      liveSession.current = context;
      submitting.current = false;
      setUsed(context.memory.count);
      setRunning(true);
      p.onActive(target.name);
      lock(false);
      await runQueue(
        { ...p, refresh: () => current.current.refresh() },
        target.pin,
        {
          active: valid,
          note: (msg) => {
            if (valid()) note(msg);
          },
          sending: (value) => {
            if (valid()) {
              submitting.current = value;
              lock(value);
            }
          },
          generating: (value) => {
            if (valid()) generating.current = value;
          },
          progress: (queued, done, open) => {
            if (valid()) {
              setPending(queued);
              setCount(done);
              setUncertain(open);
              setChecked(
                new Date().toLocaleTimeString("zh-CN", { hour12: false }),
              );
            }
          },
        },
        backlog,
        context,
      );
    } catch (e) {
      if (valid())
        stop("已暂停 · " + (e instanceof Error ? e.message : String(e)));
    } finally {
      if (valid() || session.current === token + 1) {
        arming.current = false;
        lock(false);
      }
    }
  }
  const RoomIcon = !target ? MessagesSquare : target.direct ? UserRound : Users;
  const times =
    [
      hello ? "立即开场" : "",
      policy.daily ? policy.time + " 开场" : "",
      policy.idle ? "安静 " + policy.minutes + " 分钟后续聊" : "",
    ]
      .filter(Boolean)
      .join("，") || "关闭";
  return (
    <div className="auto">
      <article
        className={
          "control" +
          (running ? " is-running" : target ? " is-bound" : " is-empty")
        }
      >
        <div className="room">
          <div className={"portrait" + (running ? " live" : "")}>
            <RoomIcon />
          </div>
          <div className="roomtitle">
            <h2>{target?.name || "选择一个微信会话"}</h2>
            <div className="line">
              <i className={running ? "ready" : ""} />
              <strong aria-live="polite">{status}</strong>
            </div>
          </div>
          <div className="line actions">
            {" "}
            {running ? (
              <>
                <button className="halt" onClick={() => stop("已手动暂停")}>
                  <Pause />
                  立即暂停
                </button>
                <button onClick={() => invoke("minimize_assistant")}>
                  <Minimize2 />
                  转入后台
                </button>
              </>
            ) : !target ? (
              <button className="primary" disabled>
                <Play />
                开启自动回复
              </button>
            ) : null}
          </div>
        </div>
        {!p.ready && (
          <div className="room-tip">
            请先在右上角添加模型，或选择已配置密钥的官方服务。
          </div>
        )}
        {!running && (
          <>
            {" "}
            <div className="line picker">
              <select
                aria-label="微信会话"
                disabled={locking}
                value=""
                onChange={(e) => void choose(e.target.value)}
              >
                <option value="" disabled>
                  选择群聊或单聊（{choices.length}）
                </option>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                title="上一页会话"
                disabled={locking}
                onClick={() => list("previous")}
              >
                <ChevronLeft />
              </button>
              <button
                title="下一页会话"
                disabled={locking}
                onClick={() => list("next")}
              >
                <ChevronRight />
              </button>
              <button
                title="刷新微信会话"
                disabled={locking}
                onClick={() => list()}
              >
                <RefreshCw />
              </button>
              <button disabled={locking} onClick={() => choose()}>
                <Link2 />
                选择当前微信会话
              </button>
            </div>
            {!target && (
              <div className="hint">
                <p>
                  选择群聊或单聊后，助手会打开微信独立窗口。找不到时，先在微信里打开会话，再点「选择当前微信会话」。
                </p>{" "}
                {!running && (
                  <button
                    disabled={locking}
                    onClick={async () => {
                      try {
                        await wx("permission");
                        await list();
                      } catch (e) {
                        note(String(e));
                      }
                    }}
                  >
                    检查系统权限
                  </button>
                )}
              </div>
            )}
            {target?.direct && (
              <small>
                单聊需要屏幕录制权限。仅在本机判断消息方向，不保存或上传截图。
              </small>
            )}
          </>
        )}
        {target && (
          <div className="room-mode">
            <div className="reply-mode">
              <div role="group" aria-label="回复方式" aria-busy={switching}>
                {(["text", "always"] as const).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={prefs.speech === mode}
                    disabled={locking || loading || switching}
                    onClick={() => void setMode(mode)}
                  >
                    {mode === "text" ? (
                      <MessageSquareText aria-hidden="true" />
                    ) : (
                      <AudioLines aria-hidden="true" />
                    )}
                    {speechNames[mode]}
                  </button>
                ))}
              </div>
              <small aria-live="polite">
                {switching
                  ? "正在切换…"
                  : prefs.speech === "always"
                    ? voiceName + " · 连续来信一起回"
                    : "所有回复都发文字"}
              </small>
            </div>
            {running ? (
              <div className="room-provider" title={label}>
                {label}
              </div>
            ) : (
              <label className="room-provider">
                回复模型
                <select
                  value={chosen?.id ?? 0}
                  aria-label="本会话回复模型"
                  disabled={locking || loading}
                  onChange={(e) => {
                    chooseModel(Number(e.target.value));
                    confirm(false);
                  }}
                >
                  {!chosen && (
                    <option disabled value={0}>
                      选择模型
                    </option>
                  )}
                  {input.configs.map((m) => (
                    <option
                      key={m.id}
                      value={m.id}
                      disabled={!m.configured || !m.automatic}
                    >
                      {vendorName(m.provider)} · {m.model_id}
                      {!m.automatic
                        ? "（仅手动）"
                        : !m.configured
                          ? "（缺密钥）"
                          : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {running && (
          <>
            <div className="watch">
              <span>
                待回复 <b>{pending}</b> 条
              </span>
              <span>
                微信已显示 <b>{count}</b> 条
              </span>
              <span>
                待核对 <b>{uncertain}</b> 条
              </span>
              <small>最近检查 {checked || "等待首次读取"}</small>
            </div>
            <div className="activity">
              <div>
                <span>聊天方式</span>
                <b>
                  {relationship} ·{" "}
                  {prefs.speech === "always"
                    ? "语音回复"
                    : split
                      ? "按停顿分条"
                      : "单条回复"}
                </b>
              </div>
              <div>
                <span>连续对话</span>
                <b>
                  {enabled
                    ? "已记住 " +
                      Math.min(used, limit || Infinity) +
                      (limit ? "/" + limit : "") +
                      " 条"
                    : "记忆已关"}
                </b>
              </div>
              <div>
                <span>知识问题</span>
                <b>{prefs.online ? "按需联网 · 自动发送" : "不联网"}</b>
              </div>
              <div>
                <span>主动聊天</span>
                <b>{times}</b>
              </div>
            </div>
            {event && <p aria-live="polite">{event}</p>}
            <References data={research} />
            <small>
              小回 · {prefs.listen ? "接收微信转写" : "不接收语音"} ·{" "}
              同一个人连续发来的几条消息会一起回。可以随时切换文字或语音。
            </small>
          </>
        )}
        {target && !running && (
          <>
            <fieldset disabled={locking || loading} className="options">
              <div className="quick">
                <label className="consent">
                  <input
                    type="checkbox"
                    checked={prefs.online}
                    onChange={(e) => edit({ online: e.target.checked })}
                  />
                  知识问题按需联网
                </label>
                <label className="memoryLimit">
                  记忆
                  <select
                    aria-label="记忆范围"
                    value={enabled ? limit : "off"}
                    onChange={(e) => {
                      const on = e.target.value !== "off";
                      if (!on) setReuse(false);
                      const change = {
                        enabled: on,
                        limit: on ? (Number(e.target.value) as Limit) : limit,
                        policy: { ...policy, idle: on && policy.idle },
                      };
                      edit(change);
                      persist(target.memoryId, { ...prefs, ...change });
                    }}
                  >
                    <option value="off">关闭</option>
                    <option value="10">最近 10 条</option>
                    <option value="100">最近 100 条</option>
                    <option value="1000">最近 1000 条</option>
                    <option value="0">全部</option>
                  </select>
                </label>
                <label className="consent">
                  <input
                    type="checkbox"
                    checked={backlog}
                    onChange={(e) => {
                      setBacklog(e.target.checked);
                      confirm(false);
                    }}
                  />
                  补回当前未回复文字
                </label>
              </div>
              {prefs.online && (
                <small>
                  识别出的主题词会提交给 DuckDuckGo
                  和维基百科。分析问题会自动回复长文，普通聊天不检索。
                </small>
              )}
              <div className="resume">
                {" "}
                {!!turns.length && (
                  <>
                    {enabled && (
                      <label className="consent">
                        <input
                          type="checkbox"
                          checked={reuse}
                          onChange={(e) => {
                            setReuse(e.target.checked);
                            confirm(false);
                          }}
                        />
                        接着聊 · 使用{" "}
                        {Math.min(memory.count, limit || Infinity)} 条（本机共{" "}
                        {memory.count} 条）
                      </label>
                    )}
                    <small>
                      重名请核对。
                      {enabled
                        ? "不勾选就开启会清除上次记忆和已导入文字。"
                        : "这次不读取或更新记忆。"}
                    </small>
                    <details className="turns">
                      <summary>核对上次的记忆</summary>
                      {more && (
                        <button onClick={() => browseHistory()}>
                          显示更早消息
                        </button>
                      )}
                      {turns.map((t) => (
                        <p key={t.id}>
                          <b>
                            {t.side === "in" ? "对方" : "我"} ·{" "}
                            {t.original ? "微信" : "助手"}
                          </b>
                          　{t.text}
                        </p>
                      ))}
                      <button onClick={() => browseHistory(true)}>
                        清空记忆，保留历史记录
                      </button>
                    </details>
                  </>
                )}
              </div>
              {enabled && (
                <small>
                  按消息条数计算。调整范围会保留本机记录，超过 100
                  条时，优先参考近期消息和与当前话题相关的旧消息。
                </small>
              )}
            </fieldset>
            {enabled && (
              <HistoryImport
                direct={!!target.direct}
                key={target.pin + memory.scope + limit}
                pin={target.pin}
                scope={memory.scope}
                limit={limit}
                library={p.library}
                busy={locking || loading}
                lock={lock}
                accept={applyHistory}
              />
            )}
            <fieldset disabled={locking || loading} className="options">
              <details className="config">
                <summary>
                  <SlidersHorizontal />
                  我的聊天方式
                  <span>
                    {relationship}，{split ? "按停顿分条" : "单条回复"}
                  </span>
                  <ChevronRight />
                </summary>
                <div className="drawer">
                  {" "}
                  <div className="line">
                    <b>聊天关系</b>
                    <div className="flex-1" />
                    <select
                      aria-label="关系"
                      value={relationship}
                      onChange={(e) => edit({ relationship: e.target.value })}
                    >
                      {["熟人", "普通朋友", "工作联系人"].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  <StyleCardEditor
                    key={target.pin}
                    prefs={prefs}
                    save={(patch) => {
                      edit(patch);
                      persist(target.memoryId, {
                        ...readPreferences(target.memoryId),
                        ...patch,
                      });
                    }}
                  />
                  <details>
                    <summary>
                      我的说话样例 ·{" "}
                      {examples.split("\n").filter((x) => x.trim()).length} 句
                    </summary>
                    <textarea
                      aria-label="我的说话样例"
                      maxLength={480}
                      rows={6}
                      placeholder="每行一句"
                      value={examples}
                      onChange={(e) => edit({ examples: e.target.value })}
                    />
                    <div className="line">
                      <small>
                        每行一句，开启时保存在本机。请勿填写隐私或口令。
                      </small>
                      <button onClick={() => edit({ examples: preset })}>
                        清空样例
                      </button>
                    </div>
                  </details>
                  <Coach
                    key={target.pin}
                    examples={prefs.corrections}
                    turns={turns}
                    save={(corrections) => {
                      edit({ corrections });
                      persist(target.memoryId, { ...prefs, corrections });
                    }}
                  />
                  {credential.test(examples) && (
                    <p role="alert">请删除样例中的口令或密钥</p>
                  )}
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={split}
                      onChange={(e) => edit({ split: e.target.checked })}
                    />
                    按停顿分条发，最多 4 条
                  </label>
                  <small>
                    短句和口吻描述会随对话提供给模型。熟人模式还会匹配示范对话。
                  </small>
                </div>
              </details>
              <VoiceSettings key={target.pin} prefs={prefs} edit={edit} />
              <details className="config">
                <summary>
                  <Clock3 />
                  主动聊天<span>{times}</span>
                  <ChevronRight />
                </summary>
                <div className="drawer">
                  {" "}
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={hello}
                      onChange={(e) => {
                        setHello(e.target.checked);
                        confirm(false);
                      }}
                    />
                    开启时智能开场一次
                  </label>
                  <div className="line">
                    <label className="consent">
                      <input
                        type="checkbox"
                        checked={policy.daily}
                        onChange={(e) =>
                          edit({
                            policy: { ...policy, daily: e.target.checked },
                          })
                        }
                      />
                      每天智能开场
                    </label>
                    {policy.daily && (
                      <input
                        aria-label="开场时间"
                        type="time"
                        min="09:00"
                        max="21:59"
                        value={policy.time}
                        onChange={(e) =>
                          edit({ policy: { ...policy, time: e.target.value } })
                        }
                      />
                    )}
                  </div>
                  <div className="line">
                    <label className="consent">
                      <input
                        type="checkbox"
                        disabled={!enabled}
                        checked={policy.idle}
                        onChange={(e) =>
                          edit({
                            policy: { ...policy, idle: e.target.checked },
                          })
                        }
                      />
                      安静后智能续聊
                    </label>
                    {policy.idle && (
                      <>
                        <input
                          aria-label="安静分钟数"
                          type="number"
                          min={1}
                          max={1439}
                          value={policy.minutes || ""}
                          onChange={(e) =>
                            edit({
                              policy: {
                                ...policy,
                                minutes: Number(e.target.value),
                              },
                            })
                          }
                        />
                        分钟
                      </>
                    )}
                  </div>
                  <small>
                    开场只发一句，等对方接话。续聊需要记忆。定时开场和续聊每天各至多一次，按本机时间
                    09:00 至 22:00
                    运行，没人回应不追发。开启时的单次开场会立即尝试。
                  </small>
                </div>
              </details>
              {invalid && !loading && (
                <p role="alert">
                  {credential.test(examples)
                    ? "请删除样例中的口令或密钥"
                    : "请检查主动聊天时间和间隔"}
                </p>
              )}
            </fieldset>
            <div className="authorize">
              {" "}
              <label className="consent">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={!target || locking}
                  onChange={(e) => confirm(e.target.checked)}
                />
                仅允许将所选会话的{backlog ? "未回复文字和" : ""}新来信
                {prefs.listen ? "（含微信语音转写）" : ""}、样例
                {enabled ? "和所选记忆" : ""}交给 {label} 自动回复
                {prefs.speech === "always"
                  ? "，以" + voiceName + "发送微信语音"
                  : "，发送文字"}
                {prefs.online ? "，允许按需联网检索主题词" : ""}
                {proactive ? "，主动消息也使用所选方式" : ""}。调用可能计费。
              </label>
              <button
                className="primary"
                disabled={invalid || !confirmed || locking || !p.ready}
                onClick={start}
              >
                <Play />
                开启自动回复
              </button>
            </div>
          </>
        )}
      </article>
      <div className="line footnote">
        <span>
          {p.modelName || "未配置模型"} · {p.profileName}
        </span>
        <details className="guide">
          <summary>
            <ShieldCheck />
            权限和后台运行
          </summary>
          <p>
            请保持 Mac
            唤醒并解锁，保留微信及独立窗口。定位或发送时微信可能短暂前置。遇到草稿会等待。退出助手、关闭独立窗口或切换模型会停止，已发出的消息无法撤回。
          </p>
          <p>
            较早的长消息会截短，上下文越长费用可能越高。记忆按名称、类型和群人数匹配。请避免发送敏感信息，重要事实请核实。
          </p>
          {target && (
            <>
              {" "}
              {!running && (
                <button
                  disabled={locking}
                  onClick={async () => {
                    try {
                      await wx("permission");
                      await list();
                    } catch (e) {
                      note(String(e));
                    }
                  }}
                >
                  检查系统权限
                </button>
              )}
            </>
          )}
        </details>
      </div>
    </div>
  );
}
