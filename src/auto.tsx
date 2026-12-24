import { tr, statusText, useLanguage } from "./locale";
import { type Overview, type Slot, control, addConfirmed } from "./Home";
import {
  Feedback,
  Participation,
  PersonalMemory,
  ReviewList,
} from "./ConversationTools";
import type { Review, Resolve, Recent } from "./delivery";
import { paceOf } from "./turn";
import MemoryDesk, { MemoryIntro } from "./MemoryDesk";
import { validAlias } from "./participation";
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
  ScanLine,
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
type Manager = Props & {
  configs: Config[];
  reportRooms: (summary: Overview) => void;
  onActive: (name: string) => void;
  visible: boolean;
  memoryPage: boolean;
  openRooms: () => void;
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
  useEffect(() => p.reportRooms({ rooms, selected }), [rooms, selected]);
  useEffect(() => {
    function selectFromHome(e: Event) {
      const { action, room } = (e as CustomEvent).detail;
      if (action === "select" && rooms.some((r) => r.id === room)) select(room);
    }
    window.addEventListener("xiaohui-control", selectFromHome);
    return () => window.removeEventListener("xiaohui-control", selectFromHome);
  }, [rooms]);
  const running = rooms.filter((r) => r.running);
  const label =
    running.length > 1
      ? running.length + tr(" 个会话")
      : running[0]?.name || "";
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
                title={r.name || tr("新会话")}
                onClick={() => select(r.id)}
              >
                <i className={r.running ? "ready" : ""} />
                <span>{r.name || tr("新会话")}</span>
              </button>
              {!r.running && rooms.length > 1 && (
                <button
                  className="remove"
                  title={tr("移除") + (r.name || tr("新会话"))}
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
          hidden={p.memoryPage}
          className="add-room"
          disabled={rooms.some((r) => !r.name && r.id === selected)}
          onClick={add}
        >
          <Plus />
          {tr("添加会话")}
        </button>
        {rooms.some((r) => r.held) && (
          <button
            onClick={() => control("resume")}
            disabled={rooms.some((r) => r.held && r.busy)}
          >
            {tr("恢复已暂停会话")}
          </button>
        )}
        {running.length > 1 && (
          <button className="danger" onClick={() => control("pause")}>
            {tr("全部暂停")}
          </button>
        )}
      </div>
      {rooms.map((room) => (
        <div key={room.id} hidden={room.id !== selected} className="room-pane">
          <Room
            {...p}
            visible={p.visible && room.id === selected}
            selected={room.id === selected}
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
    selected: boolean;
  },
) {
  const [modelChoice, chooseModel] = useState<number>();
  const modelId = modelChoice ?? input.model;
  const chosen = input.configs.find((m) => m.id === modelId);
  const label = chosen
    ? vendorName(chosen.provider) + " · " + chosen.model_id
    : tr("未选择模型");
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
  const [reviews, setReviews] = useState<Review[]>([]),
    [recent, setRecent] = useState<Recent[]>([]);
  const resolveReview = useRef<Resolve | undefined>(undefined);
  const [research, setResearch] = useState<Research>();
  const [prefs, setPrefs] = useState<Preferences>(() =>
      readPreferences("initial"),
    ),
    [used, setUsed] = useState(0),
    [reuse, setReuse] = useState(false),
    [clearing, askClear] = useState(false),
    [more, setMore] = useState(false),
    [turns, setTurns] = useState<Preview[]>([]),
    [hello, setHello] = useState(false),
    [event, setEvent] = useState(""),
    [switching, setSwitching] = useState(false),
    [loading, setLoading] = useState(false);
  const { policy, examples, enabled, memory, limit, relationship, split } =
    prefs;
  const voiceName =
    tr("小回 · ") +
    (prefs.speaker === "qingyu" ? tr(prefs.speakerName) : prefs.speakerName);
  const mentionsOnly =
    !!target && !target.direct && prefs.group.mode === "mention";
  const proactive = !mentionsOnly && (policy.daily || policy.idle || hello);
  const aliasMissing =
    !!target &&
    !target.direct &&
    prefs.group.mode !== "all" &&
    (!validAlias(prefs.group.alias) || credential.test(prefs.group.alias));
  const memoryChoice = enabled && memory.count > 0 && !reuse;
  const invalid =
    aliasMissing ||
    credential.test(examples) ||
    credential.test(prefs.guide) ||
    loading ||
    (!mentionsOnly &&
      policy.daily &&
      (!policy.time || policy.time < "09:00" || policy.time >= "22:00")) ||
    (!mentionsOnly &&
      policy.idle &&
      (!enabled ||
        !Number.isInteger(policy.minutes) ||
        policy.minutes < 1 ||
        policy.minutes > 1439));
  function edit(changes: Partial<Preferences>) {
    hold(null);
    confirm(false);
    setPrefs((prev) => ({ ...prev, ...changes }));
  }
  useEffect(() => {
    if (running || !target) return;
    const saved = readPreferences(target.memoryId);
    setResearch(undefined);
    setPrefs(saved);
    setReuse(false);
    askClear(false);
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
  const [held, hold] = useState<Session | null>(null);
  const cancelling = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    hold(null);
  }, [target, key]);
  function stop(reason: string, suspend = false) {
    const snapshot = liveSession.current;
    hold(suspend && snapshot && !snapshot.switching ? snapshot : null);
    session.current++;
    liveSession.current = null;
    setSwitching(false);
    if (generating.current && target) cancelRoom(target.pin, p);
    generating.current = false;
    setRunning(false);
    confirm(false);
    note(reason);
    p.onActive("");
    if (target)
      cancelling.current = wx("stop", { pin: target.pin }).catch(() => {});
  }
  useEffect(() => {
    p.report({
      name: target?.name || "",
      busy: locking || switching || loading,
      held: !!held,
      pending,
      uncertain,
      model: label,
      direct: !!target?.direct,
      voice: prefs.speech === "always",
    });
  }, [
    target,
    locking,
    switching,
    loading,
    held,
    pending,
    uncertain,
    label,
    prefs.speech,
  ]);
  const pinned = useRef("");
  const arming = useRef(false);
  useEffect(() => {
    function handle(e: Event) {
      const { action } = (e as CustomEvent).detail;
      if (action === "pause" && (running || arming.current))
        stop("已全部暂停", true);
      if (
        action === "resume" &&
        held &&
        !running &&
        target &&
        held.key === target.memoryId &&
        activeKey.current === key &&
        !loading &&
        !locking
      )
        void start(held);
      if (p.selected && running && (action === "voice" || action === "text"))
        void setMode(action === "voice" ? "always" : "text");
    }
    window.addEventListener("xiaohui-control", handle);
    return () => window.removeEventListener("xiaohui-control", handle);
  });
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
    setReviews([]);
    setRecent([]);
    resolveReview.current = undefined;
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
    askClear(false);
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
      if (speech === "always")
        void wx("warmVoice", { voice: context.speaker }).catch(() => {});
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
  async function start(restore?: Session) {
    if (
      invalid ||
      (!restore && (!confirmed || memoryChoice)) ||
      !target ||
      running ||
      !p.ready ||
      locking ||
      arming.current ||
      loading
    )
      return;
    const token = ++session.current,
      valid = () => session.current === token;
    hold(null);
    chooseModel(p.model);
    activeKey.current = key;
    lock(true);
    note("正在定位最新消息…");
    setCount(0);
    try {
      arming.current = true;
      await cancelling.current;
      if (!valid()) return;
      await wx("arm", {
        pin: target.pin,
        listen: prefs.listen ? "yes" : "no",
        pictures: prefs.pictures && !mentionsOnly ? "yes" : "no",
        voice: prefs.speaker,
        speak: prefs.speech !== "text" ? "yes" : "no",
        proactive: proactive ? "yes" : "no",
      });
      if (!valid() || activeKey.current !== modelStamp(current.current)) {
        stop("配置已变化，请重新开启");
        return;
      }
      arming.current = false;
      if (prefs.speech === "always")
        void wx("warmVoice", { voice: prefs.speaker }).catch(() => {});
      const context: Session = {
        ...prefs,
        key: target.memoryId,
        hello: !restore && hello && !mentionsOnly,
        direct: !!target.direct,
        examples: examples.trim(),
        memory: restore
          ? { ...restore.memory }
          : enabled && reuse
            ? { ...memory }
            : empty(),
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
          review: (items, resolve) => {
            if (valid()) {
              setReviews(items);
              resolveReview.current = resolve;
            }
          },
          recent: (t) => {
            if (valid()) setRecent((old) => [t, ...old].slice(0, 5));
          },
          confirmed: addConfirmed,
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
  const englishUI = useLanguage() === "en";
  if (p.memoryPage) {
    if (!input.selected) return null;
    if (!target) return <MemoryIntro open={p.openRooms} />;
    if (loading || locking)
      return <p className="desk-quiet">{tr("读取中…")}</p>;
    const actual = running && liveSession.current ? liveSession.current : prefs;
    return (
      <MemoryDesk
        key={target.memoryId + actual.memory.scope}
        room={target.memoryId}
        name={target.name}
        direct={!!target.direct}
        running={running}
        used={used}
        prefs={actual}
        library={p.library}
        open={p.openRooms}
        save={(v) => {
          if (running || locking || loading) return;
          edit(v);
          persist(target.memoryId, {
            ...readPreferences(target.memoryId),
            ...v,
          });
        }}
      />
    );
  }
  const RoomIcon = !target ? MessagesSquare : target.direct ? UserRound : Users;
  const times =
    [
      hello ? tr("立即开场") : "",
      policy.daily ? policy.time + tr(" 开场") : "",
      policy.idle ? tr("安静 ") + policy.minutes + tr(" 分钟后续聊") : "",
    ]
      .filter(Boolean)
      .join(englishUI ? ", " : "，") || tr("关闭");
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
            <h2>{target?.name || tr("选择一个微信会话")}</h2>
            <div className="line">
              <i className={running ? "ready" : ""} />
              <strong aria-live="polite">{statusText(status)}</strong>
            </div>
          </div>
          <div className="line actions">
            {" "}
            {running ? (
              <>
                <button className="halt" onClick={() => stop("已手动暂停")}>
                  <Pause />
                  {tr("立即暂停")}
                </button>
                <button onClick={() => invoke("minimize_assistant")}>
                  <Minimize2 />
                  {tr("转入后台")}
                </button>
              </>
            ) : !target ? (
              <button className="primary" disabled>
                <Play />
                {tr("开启自动回复")}
              </button>
            ) : null}
          </div>
        </div>
        {!p.ready && (
          <div className="room-tip">
            {tr("请先在右上角添加模型，或选择已配置密钥的官方服务。")}
          </div>
        )}
        {!running && (
          <>
            {" "}
            <div className="line picker">
              <select
                aria-label={tr("微信会话")}
                disabled={locking}
                value=""
                onChange={(e) => void choose(e.target.value)}
              >
                <option value="" disabled>
                  {tr("选择群聊或单聊（")}
                  {choices.length}
                  {englishUI ? ")" : "）"}
                </option>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                title={tr("上一页会话")}
                disabled={locking}
                onClick={() => list("previous")}
              >
                <ChevronLeft />
              </button>
              <button
                title={tr("下一页会话")}
                disabled={locking}
                onClick={() => list("next")}
              >
                <ChevronRight />
              </button>
              <button
                title={tr("刷新微信会话")}
                disabled={locking}
                onClick={() => list()}
              >
                <RefreshCw />
              </button>
              <button disabled={locking} onClick={() => choose()}>
                <Link2 />
                {tr("选择当前微信会话")}
              </button>
            </div>
            {!target && (
              <div className="hint">
                <p>
                  {tr(
                    "选择群聊或单聊后，助手会打开微信独立窗口。找不到时，先在微信里打开会话，再点「选择当前微信会话」。",
                  )}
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
                    {tr("检查系统权限")}
                  </button>
                )}
              </div>
            )}
            {target?.direct && (
              <small>
                {tr(
                  "单聊需要屏幕录制权限。仅在本机判断消息方向，不保存或上传截图。",
                )}
              </small>
            )}
          </>
        )}
        {target && (
          <div className="room-mode">
            <div className="reply-mode">
              <div
                role="group"
                aria-label={tr("回复方式")}
                aria-busy={switching}
              >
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
                    {tr(speechNames[mode])}
                  </button>
                ))}
              </div>
              <small aria-live="polite">
                {switching
                  ? tr("正在切换…")
                  : prefs.speech === "always"
                    ? voiceName + tr(" · 连续来信一起回")
                    : tr("所有回复都发文字")}
              </small>
            </div>
            {running ? (
              <div className="room-provider" title={label}>
                {label}
              </div>
            ) : (
              <label className="room-provider">
                {tr("回复模型")}
                <select
                  value={chosen?.id ?? 0}
                  aria-label={tr("本会话回复模型")}
                  disabled={locking || loading}
                  onChange={(e) => {
                    chooseModel(Number(e.target.value));
                    confirm(false);
                  }}
                >
                  {!chosen && (
                    <option disabled value={0}>
                      {tr("选择模型")}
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
                        ? tr("（仅手动）")
                        : !m.configured
                          ? tr("（缺密钥）")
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
                {tr("待回复")} <b>{pending}</b> {tr("条")}
              </span>
              <span>
                {tr("微信已显示")} <b>{count}</b> {tr("条")}
              </span>
              <span>
                {tr("待核对")} <b>{uncertain}</b> {tr("条")}
              </span>
              <small>
                {tr("最近检查")} {checked || tr("等待首次读取")}
              </small>
            </div>
            <ReviewList
              items={reviews}
              history={p.history}
              resolve={resolveReview.current}
              locked={locking || switching}
            />
            <div className="activity">
              <div>
                <span>{tr("聊天方式")}</span>
                <b>
                  {tr(relationship)} ·{" "}
                  {prefs.speech === "always"
                    ? tr("语音回复")
                    : split
                      ? tr("按停顿分条")
                      : tr("单条回复")}
                </b>
              </div>
              <div>
                <span>{tr("连续对话")}</span>
                <b>
                  {enabled
                    ? tr("已记住 ") +
                      Math.min(used, limit || Infinity) +
                      (limit ? "/" + limit : "") +
                      tr(" 条")
                    : tr("记忆已关")}
                </b>
              </div>
              <div>
                <span>{tr("知识问题")}</span>
                <b>{prefs.online ? tr("按需联网 · 自动发送") : tr("不联网")}</b>
              </div>
              <div>
                <span>{tr("主动聊天")}</span>
                <b>{times}</b>
              </div>
            </div>
            {event && <p aria-live="polite">{statusText(event)}</p>}
            {target && (
              <Feedback
                key={target.pin}
                room={target.memoryId}
                items={recent}
                save={(pair) => {
                  const ctx = liveSession.current;
                  if (!ctx) return;
                  const corrections = [
                    ...ctx.corrections.filter(
                      (i) => i.incoming !== pair.incoming,
                    ),
                    pair,
                  ].slice(-30);
                  ctx.corrections = corrections;
                  setPrefs((old) => ({ ...old, corrections }));
                  persist(ctx.key, {
                    ...readPreferences(ctx.key),
                    corrections,
                  });
                }}
              />
            )}
            <References data={research} />
            <small>
              {tr("小回 ·")}{" "}
              {prefs.listen ? tr("接收微信转写") : tr("不接收语音")} ·{" "}
              {tr(
                "同一个人连续发来的几条消息会一起回。可以随时切换文字或语音。",
              )}
            </small>
          </>
        )}
        {target && !running && (
          <>
            <fieldset
              onChangeCapture={() => hold(null)}
              disabled={locking || loading}
              className="options"
            >
              {!target.direct && (
                <Participation
                  value={prefs.group}
                  onChange={(group) => {
                    edit({ group });
                    if (group.mode === "mention") setHello(false);
                  }}
                />
              )}
              <div className="quick">
                <label className="memoryLimit">
                  {tr("接话节奏")}
                  <select
                    aria-label={tr("接话节奏")}
                    value={prefs.pace}
                    onChange={(e) => {
                      const pace = paceOf(e.target.value);
                      edit({ pace });
                      persist(target.memoryId, {
                        ...readPreferences(target.memoryId),
                        pace,
                      });
                    }}
                  >
                    <option value="fast">{tr("尽快回复")}</option>
                    <option value="natural">{tr("自然停顿")}</option>
                    <option value="patient">{tr("多等一会")}</option>
                  </select>
                </label>
                <label className="consent">
                  <input
                    type="checkbox"
                    checked={prefs.online}
                    onChange={(e) => edit({ online: e.target.checked })}
                  />
                  {tr("知识问题按需联网")}
                </label>
                <label className="memoryLimit">
                  {tr("记忆")}
                  <select
                    aria-label={tr("记忆范围")}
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
                    <option value="off">{tr("关闭")}</option>
                    <option value="10">{tr("最近 10 条")}</option>
                    <option value="100">{tr("最近 100 条")}</option>
                    <option value="1000">{tr("最近 1000 条")}</option>
                    <option value="0">{tr("全部")}</option>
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
                  {tr("补回当前未回复文字")}
                </label>
              </div>
              {prefs.online && (
                <small>
                  {tr(
                    "识别出的主题词会提交给 DuckDuckGo 和维基百科。分析问题会自动回复长文，普通聊天不检索。",
                  )}
                </small>
              )}
              <div className="resume">
                {" "}
                {!!memory.count && !loading && (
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
                        {tr("接着聊 · 使用")}{" "}
                        {Math.min(memory.count, limit || Infinity)}{" "}
                        {tr("条（本机共")} {memory.count} {tr("条）")}
                      </label>
                    )}
                    <small role={memoryChoice ? "status" : undefined}>
                      {tr("重名请核对。")}
                      {enabled
                        ? tr(
                            "勾选接着聊，或关闭记忆以保留旧记录。想从头开始，请在下方核对并清空记忆。",
                          )
                        : tr("这次不读取或更新记忆。")}
                    </small>
                    <details className="turns">
                      <summary>{tr("核对上次的记忆")}</summary>
                      {more && (
                        <button onClick={() => browseHistory()}>
                          {tr("显示更早消息")}
                        </button>
                      )}
                      {turns.map((t) => (
                        <p key={t.id}>
                          <b>
                            {t.side === "in" ? tr("对方") : tr("我")} ·{" "}
                            {t.original ? tr("微信") : tr("助手")}
                          </b>
                          　{t.text}
                        </p>
                      ))}
                      {clearing ? (
                        <div className="clear-warning" role="alert">
                          <p>
                            {tr(
                              "清空会删除这个会话的记忆和导入文字，无法撤销。微信原文和回复历史会保留。",
                            )}
                          </p>
                          <button onClick={() => askClear(false)}>
                            {tr("取消")}
                          </button>
                          <button
                            onClick={() => {
                              askClear(false);
                              void browseHistory(true);
                            }}
                          >
                            {tr("确认清空会话记忆")}
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => askClear(true)}>
                          {tr("清空记忆，保留历史记录")}
                        </button>
                      )}
                    </details>
                  </>
                )}
              </div>
              {enabled && (
                <small>
                  {tr(
                    "按消息条数计算。调整范围会保留本机记录，超过 100 条时，优先参考近期消息和与当前话题相关的旧消息。",
                  )}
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
            <fieldset
              onChangeCapture={() => hold(null)}
              disabled={locking || loading}
              className="options"
            >
              <details className="config">
                <summary>
                  <SlidersHorizontal />
                  {tr("我的聊天方式")}
                  <span>
                    {tr(relationship)}
                    {englishUI ? ", " : "，"}
                    {split ? tr("按停顿分条") : tr("单条回复")}
                  </span>
                  <ChevronRight />
                </summary>
                <div className="drawer">
                  {" "}
                  <div className="line">
                    <b>{tr("聊天关系")}</b>
                    <div className="flex-1" />
                    <select
                      aria-label={tr("关系")}
                      value={relationship}
                      onChange={(e) => edit({ relationship: e.target.value })}
                    >
                      {["熟人", "普通朋友", "工作联系人"].map((r) => (
                        <option value={r} key={r}>
                          {tr(r)}
                        </option>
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
                      {tr("我的说话样例 ·")}{" "}
                      {examples.split("\n").filter((x) => x.trim()).length}{" "}
                      {tr("句")}
                    </summary>
                    <textarea
                      aria-label={tr("我的说话样例")}
                      maxLength={480}
                      rows={6}
                      placeholder={tr("每行一句")}
                      value={examples}
                      onChange={(e) => edit({ examples: e.target.value })}
                    />
                    <div className="line">
                      <small>
                        {tr("每行一句，开启时保存在本机。请勿填写隐私或口令。")}
                      </small>
                      <button onClick={() => edit({ examples: preset })}>
                        {tr("清空样例")}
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
                    <p role="alert">{tr("请删除样例中的口令或密钥")}</p>
                  )}
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={split}
                      onChange={(e) => edit({ split: e.target.checked })}
                    />
                    {tr("按停顿分条发，最多 4 条")}
                  </label>
                  <small>
                    {tr(
                      "短句和口吻描述会随对话提供给模型。熟人模式还会匹配示范对话。",
                    )}
                  </small>
                </div>
              </details>
              <PersonalMemory
                key={"learning" + target.pin}
                room={target.memoryId}
                prefs={prefs}
                turns={turns}
                save={(v) => {
                  edit(v);
                  persist(target.memoryId, {
                    ...readPreferences(target.memoryId),
                    ...v,
                  });
                }}
              />
              <VoiceSettings key={target.pin} prefs={prefs} edit={edit} />
              {!mentionsOnly && (
                <details className="config picture-tools">
                  <summary>
                    <ScanLine />
                    {tr("图片与表情")}
                    <span>{prefs.pictures ? tr("已开启") : tr("关闭")}</span>
                    <ChevronRight />
                  </summary>
                  <div className="drawer">
                    <label className="consent">
                      <input
                        type="checkbox"
                        checked={prefs.pictures}
                        onChange={(e) => edit({ pictures: e.target.checked })}
                      />
                      {tr("识别新图片和表情（实验性）")}
                    </label>
                    <small>
                      {tr(
                        "需要屏幕录制权限。只在本机分析新图片的可见区域，原图不保存、不上传。识别文字和画面标签会发给当前模型，并可能保存在历史中。发件人、方向或图片边界不明时跳过。",
                      )}
                    </small>
                  </div>
                </details>
              )}
              {!mentionsOnly && (
                <details className="config">
                  <summary>
                    <Clock3 />
                    {tr("主动聊天")}
                    <span>{times}</span>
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
                      {tr("开启时智能开场一次")}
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
                        {tr("每天智能开场")}
                      </label>
                      {policy.daily && (
                        <input
                          aria-label={tr("开场时间")}
                          type="time"
                          min="09:00"
                          max="21:59"
                          value={policy.time}
                          onChange={(e) =>
                            edit({
                              policy: { ...policy, time: e.target.value },
                            })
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
                        {tr("安静后智能续聊")}
                      </label>
                      {policy.idle && (
                        <>
                          <input
                            aria-label={tr("安静分钟数")}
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
                          {tr("分钟")}
                        </>
                      )}
                    </div>
                    {enabled && (hello || policy.daily || policy.idle) && (
                      <>
                        <label>
                          {tr("主动话题")}
                          <select
                            aria-label={tr("主动话题")}
                            value={policy.focus ?? "mix"}
                            onChange={(e) =>
                              edit({
                                policy: {
                                  ...policy,
                                  focus: e.target.value as
                                    "mix" | "care" | "share",
                                },
                              })
                            }
                          >
                            <option value="mix">
                              {tr("按近况和兴趣选择")}
                            </option>
                            <option value="care">{tr("只关心近期计划")}</option>
                            <option value="share">
                              {tr("只分享兴趣点子")}
                            </option>
                          </select>
                        </label>
                        {(hello || policy.daily) &&
                          (policy.focus ?? "mix") === "mix" && (
                            <label className="consent">
                              <input
                                type="checkbox"
                                checked={policy.topicOnly !== false}
                                onChange={(e) =>
                                  edit({
                                    policy: {
                                      ...policy,
                                      topicOnly: e.target.checked,
                                    },
                                  })
                                }
                              />
                              {tr("没有合适的话题就不开场")}
                            </label>
                          )}
                        <small>
                          {tr(
                            "只从本会话选定的记忆中挑选话题。群聊限共同活动，续聊不催回复。",
                          )}
                        </small>
                      </>
                    )}
                    {(policy.daily || policy.idle) && (
                      <label>
                        {tr("最近有消息时暂缓主动聊天")}
                        <select
                          aria-label={tr("主动消息静默间隔")}
                          value={policy.quiet ?? 5}
                          onChange={(e) =>
                            edit({
                              policy: { ...policy, quiet: +e.target.value },
                            })
                          }
                        >
                          {[1, 5, 15, 30, 60].map((m) => (
                            <option key={m} value={m}>
                              {m} {tr("分钟")}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <small>
                      {tr(
                        "开场只发一句，等对方接话。续聊需要记忆。定时开场和续聊每天各至多一次，按本机时间 09:00 至 22:00 运行，没人回应不追发。开启时的单次开场会立即尝试。",
                      )}
                    </small>
                  </div>
                </details>
              )}
              {invalid && !loading && !aliasMissing && (
                <p role="alert">
                  {credential.test(examples)
                    ? tr("请删除样例中的口令或密钥")
                    : tr("请检查主动聊天时间和间隔")}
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
                {englishUI ? (
                  <span>
                    I authorize {label} to process{" "}
                    {backlog ? "unanswered text, " : ""}new messages
                    {prefs.listen ? " including WeChat transcripts" : ""}
                    {prefs.pictures && !mentionsOnly
                      ? ", image text and visual labels"
                      : ""}
                    , examples{prefs.learn ? ", style statistics" : ""}
                    {enabled && prefs.notes.length ? ", relevant notes" : ""}
                    {enabled ? " and selected memories" : ""} from this chat.
                    Send{" "}
                    {prefs.speech === "always"
                      ? "voice replies using " + voiceName
                      : "text replies"}
                    {proactive ? ", including proactive messages" : ""}.
                    {prefs.online
                      ? " Web search may share topic keywords."
                      : ""}{" "}
                    Provider charges may apply.
                  </span>
                ) : (
                  <>
                    {tr("仅允许将所选会话的")}
                    {backlog ? tr("未回复文字和") : ""}
                    {tr("新来信")}
                    {prefs.listen ? tr("（含微信语音转写）") : ""}
                    {prefs.pictures && !mentionsOnly
                      ? tr("、图片文字和画面标签")
                      : ""}
                    {tr("、样例")}
                    {prefs.learn ? tr("、口吻统计") : ""}
                    {enabled && prefs.notes.length ? tr("、适用备注") : ""}
                    {enabled ? tr("和所选记忆") : ""}
                    {tr("交给")} {label} {tr("自动回复")}
                    {prefs.speech === "always"
                      ? tr("，以") + voiceName + tr("发送微信语音")
                      : tr("，发送文字")}
                    {prefs.online ? tr("，允许按需联网检索主题词") : ""}
                    {proactive ? tr("，主动消息也使用所选方式") : ""}
                    {tr("。调用可能计费。")}
                  </>
                )}
              </label>
              <button
                className="primary"
                title={
                  memoryChoice ? tr("请先选择接着聊或关闭记忆") : undefined
                }
                disabled={
                  invalid || memoryChoice || !confirmed || locking || !p.ready
                }
                onClick={() => void start()}
              >
                <Play />
                {tr("开启自动回复")}
              </button>
            </div>
          </>
        )}
      </article>
      <div className="line footnote">
        <span>
          {p.modelName || tr("未配置模型")} · {p.profileName}
        </span>
        <details className="guide">
          <summary>
            <ShieldCheck />
            {tr("权限和后台运行")}
          </summary>
          <p>
            {tr(
              "请保持 Mac 唤醒并解锁，保留微信及独立窗口。定位或发送时微信可能短暂前置。遇到草稿会等待。退出助手、关闭独立窗口或切换模型会停止，已发出的消息无法撤回。",
            )}
          </p>
          <p>
            {tr(
              "较早的长消息会截短，上下文越长费用可能越高。记忆按名称、类型和群人数匹配。请避免发送敏感信息，重要事实请核实。",
            )}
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
                  {tr("检查系统权限")}
                </button>
              )}
            </>
          )}
        </details>
      </div>
    </div>
  );
}
