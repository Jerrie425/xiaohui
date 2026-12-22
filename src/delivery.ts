import { readTurn, combine, type Bubble } from "./turn";
import { canonical, planReply, replyPart } from "./replyParts";
import { due, reserve, pauseFollowUp, type Activity } from "./schedule";
import {
  forgetAll,
  remember,
  type Ref,
  type Session,
  type LibraryRequest,
} from "./memory";
import { invoke } from "@tauri-apps/api/core";

export type Target = {
  name: string;
  pin: string;
  memoryId: string;
  direct?: boolean;
};
type Snapshot = { items: Bubble[]; draft: string };
type Ack = { status: "confirmed" | "uncertain" | "fallback"; id?: string };
type Entry = {
  state:
    "queued" | "generated" | "attempted" | "confirmed" | "ignored" | "joined";
  // The last bubble owns delivery and the one memory record. Earlier
  // bubble IDs share its receipt, never their text in Web Storage.
  earlier?: string[];
  conversation?: number;
  before?: string[];
  echo?: string;
  resume?: boolean;
  ref?: Ref;
  scope?: string;
  part?: number;
  total?: number;
  detailed?: boolean;
  bedtime?: boolean;
  echoes?: string[];
  spoken?: boolean;
  cuts?: number[];
};
export type Props = {
  model: number;
  profile: number;
  modelName?: string;
  destination?: string;
  profileName?: string;
  ready: boolean;
  library: LibraryRequest;
  generate: (d: object) => Promise<Response>;
  cancel: () => Promise<unknown>;
  refresh: () => Promise<void>;
  history: (id: number) => Promise<{ role: string; content: string }[]>;
};
type Callbacks = {
  active: () => boolean;
  note: (s: string) => void;
  sending: (v: boolean) => void;
  generating: (v: boolean) => void;
  progress: (pending: number, sent: number, uncertain: number) => void;
};

const key = "wechat.delivery.v1";
// WebKit has a single JS thread. Every active room must update the same map,
// otherwise the last room to save would erase the other rooms' receipts.
let sharedLedger: Map<string, Entry> | undefined;
let modelQueue: Promise<void> = Promise.resolve();
let cancelling: Promise<unknown> = Promise.resolve();
let owner = "";
export function cancelRoom(pin: string, p: Props) {
  if (owner === pin) cancelling = p.cancel().catch(() => {});
}

export function clearDelivery() {
  sharedLedger = undefined;
  localStorage.removeItem(key);
  forgetAll();
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const credential =
  /(?:sk-[a-zA-Z0-9_-]{16,}|(?:验证码|动态口令|密码)\s*[:：是]?\s*\S{4,}|-----BEGIN .*PRIVATE KEY-----)/i;
export async function wx<T = Target>(
  op: string,
  args: Record<string, string> = {},
): Promise<T> {
  const v = JSON.parse(
    await invoke<string>("wechat", {
      payload: JSON.stringify({ op, ...args }),
    }),
  );
  if (v.error)
    throw new BeforeClick(v.error, v.retry === true, v.resume === true);
  return v;
}
function cleaned(text: string) {
  return text.replace(/[\r\n]+/g, " ").trim();
}

// Persist opaque source/echo fingerprints and local conversation references.
// The messages themselves stay in the application database, never in Web Storage.
export async function runQueue(
  p: Props,
  pin: string,
  ui: Callbacks,
  backlog = true,
  session: Session,
) {
  const ledger = (sharedLedger ??= new Map<string, Entry>(
    JSON.parse(localStorage.getItem(key) || "[]"),
  ));
  const replies = new Map<string, string>();
  const received = new Map<string, Bubble>();
  const arrived = new Map<string, number>();
  const together = new Map<string, string>();
  let listeningForMore = false;
  const known = new Set<string>();
  const pendingDirection = new Set<string>();
  const conversions = new Map<string, number>();
  const wantsVoice = () => session.speech === "always";
  let unavailableUntil = 0,
    voiceFailures = 0;
  async function switching() {
    while (active() && session.switching) await wait(70);
    return valid();
  }
  const activityKey = "wechat.voice.v1.activity." + session.key;
  let activity: Activity = JSON.parse(
    localStorage.getItem(activityKey) || "{}",
  );
  function saveActivity() {
    localStorage.setItem(activityKey, JSON.stringify(activity));
  }
  let repliedAt = 0,
    lastReply = "",
    opener = "",
    hello = session.hello;
  let first = true,
    done = 0,
    stopped = false,
    scanFailure: unknown;
  let current: Snapshot = { items: [], draft: "" };
  const active = () => ui.active() && !stopped;
  const count = () => {
    let pending = 0,
      uncertain = 0;
    for (const id of received.keys()) {
      const state = ledger.get(id)?.state;
      if (state === "queued" || state === "generated") pending++;
      if (state === "attempted") uncertain++;
    }
    ui.progress(pending, done, uncertain);
  };
  function save() {
    localStorage.setItem(key, JSON.stringify([...ledger]));
    if (active()) count();
  }
  function update(id: string, entry: Entry) {
    const earlier = ledger.get(id)?.earlier;
    if (earlier && (entry.state === "confirmed" || entry.state === "ignored")) {
      for (const other of earlier) {
        ledger.set(other, { state: entry.state, echo: entry.echo });
        arrived.delete(other);
        received.delete(other);
      }
      together.delete(id);
    }
    if (entry.state === "confirmed" || entry.state === "ignored")
      arrived.delete(id);
    ledger.set(id, entry);
    save();
  }
  function collect(view: Snapshot) {
    current = view;
    let dirty = false;
    // On first enable do not replay history before the last outgoing message.
    // Persisted pending jobs retain their place even if an echo followed them.
    let start = 0;
    if (first) {
      view.items.forEach((b, i) => {
        if (!backlog || b.side === "out") start = i + 1;
      });
    } else {
      // Do not mistake old rows loaded by scrolling up for new arrivals.
      const overlap = view.items.map((b) => known.has(b.id)).lastIndexOf(true);
      if (overlap < 0 && known.size > 0 && view.items.length) {
        // A whole page may have arrived in one poll. Require an up-to-date
        // session preview before accepting a new page without an anchor.
        if (view.items.at(-1)?.side === "unknown") return;
        start = view.items.map((b) => b.side).lastIndexOf("out") + 1;
      } else start = overlap + 1;
    }
    for (const [i, b] of view.items.entries()) {
      if (!b.id) continue;
      const entry = ledger.get(b.id);
      if (!known.has(b.id) && i >= start) pendingDirection.add(b.id);
      known.add(b.id);
      if (b.side === "unknown") continue;
      if (b.kind === "voice") {
        if (!session.listen || b.side !== "in") {
          pendingDirection.delete(b.id);
          continue;
        }
        if (!b.text.trim()) continue;
      }
      const eligible = pendingDirection.delete(b.id);
      if (
        b.side === "in" &&
        b.text.trim() &&
        !credential.test(b.text) &&
        b.text.length <= 8000
      ) {
        if (!entry && eligible) {
          hello = false;
          repliedAt = 0;
          ledger.set(b.id, { state: "queued" });
          // Old backlog has no arrival timestamps. Keep it separate.
          if (!first) arrived.set(b.id, Date.now());
          dirty = true;
        }
        const state = ledger.get(b.id)?.state;
        if (
          first &&
          !backlog &&
          (state === "queued" || state === "generated")
        ) {
          for (const other of entry?.earlier || [])
            ledger.set(other, { state: "ignored" });
          ledger.delete(b.id);
          dirty = true;
          continue;
        }
        if (
          state &&
          state !== "confirmed" &&
          state !== "ignored" &&
          state !== "joined"
        )
          received.set(b.id, {
            ...b,
            member: b.member || received.get(b.id)?.member,
          });
      }
    }
    first = false;
    if (dirty) save();
    else count();
  }
  // Serialize scans while allowing new arrivals to be captured during a model call.
  let scanning: Promise<void> | undefined;
  async function readView() {
    while (active()) {
      try {
        const view = await wx<Snapshot>("scan", { pin });
        if (active()) collect(view);
        if (active() && session.listen && !view.draft) {
          const clip = view.items.find(
            (row) =>
              row.kind === "voice" &&
              row.side === "in" &&
              !row.text &&
              pendingDirection.has(row.id) &&
              !conversions.has(row.id),
          );
          if (clip) {
            conversions.set(clip.id, Date.now());
            session.onEvent("收到语音，等待微信转文字");
            const response = await wx<{ status: string }>("transcribe", {
              pin,
              id: clip.id,
            }).catch(() => ({ status: "unavailable" }));
            if (active() && response.status !== "requested")
              session.onEvent("微信暂时没有转写，手动转文字后可继续");
          }
          for (const [id, since] of conversions) {
            if (!pendingDirection.has(id)) {
              conversions.delete(id);
              if (active()) session.onEvent("已收到微信转写");
            } else if (Date.now() - since > 22000 && since !== Infinity) {
              conversions.set(id, Infinity);
              session.onEvent("语音暂时未转出文字，继续监听其他消息");
            }
          }
        }
        return;
      } catch (e) {
        if (!(e instanceof BeforeClick && e.retry)) throw e;
        ui.note(e.message);
        await wait(1200);
      }
    }
  }
  function scan() {
    if (!scanning)
      scanning = readView().finally(() => {
        scanning = undefined;
      });
    return scanning;
  }
  const valid = () => {
    if (scanFailure) throw scanFailure;
    return active();
  };
  async function observe() {
    while (active()) {
      await wait(listeningForMore ? 320 : 850);
      if (!active()) return;
      try {
        await scan();
      } catch (e) {
        scanFailure = e;
        return;
      }
    }
  }
  function turn(first: Bubble) {
    return readTurn(
      first,
      current.items,
      (id) => {
        const bubble = received.get(id),
          at = arrived.get(id);
        return bubble && at !== undefined && ledger.get(id)?.state === "queued"
          ? { bubble, at }
          : undefined;
      },
      session.direct,
      Date.now(),
    );
  }
  async function waitForTurn(first: Bubble) {
    let next = turn(first);
    if (!next.remaining) return next.parts;
    listeningForMore = true;
    ui.note("等对方说完，再一起回…");
    try {
      while (next.remaining && valid()) {
        await wait(Math.min(next.remaining, 400));
        if (!valid()) break;
        await scan();
        next = turn(first);
      }
      return next.parts;
    } finally {
      listeningForMore = false;
    }
  }
  async function proposal(id: string, job: Entry) {
    if (!job.conversation) return "";
    let raw = replies.get(id);
    if (raw === undefined) {
      const messages = await p.history(job.conversation);
      const latest = received.get(id)?.text;
      const original = messages.find((m) => m.role === "user")?.content;
      if (
        !latest ||
        !original ||
        (job.earlier?.length
          ? !original.endsWith("\n" + latest)
          : original !== latest)
      )
        throw Error("原消息与本地记录不一致");
      if (job.earlier?.length) {
        if (
          !job.earlier.every((other) => ledger.get(other)?.state === "joined")
        )
          throw Error("无法核对合并消息");
        const items = [...job.earlier, id].map((key) =>
          current.items.find((b) => b.id === key),
        );
        if (
          items.every((b) => b !== undefined) &&
          items.map((b) => b!.text).join("\n") !== original
        )
          throw Error("合并消息与本地记录不一致");
        together.set(id, original);
      }
      raw = canonical(
        messages.find((m) => m.role === "assistant")?.content || "",
      );
      if (
        !raw ||
        credential.test(cleaned(raw)) ||
        credential.test(raw.replace(/\n/g, "")) ||
        Array.from(raw).length > (job.detailed ? 1800 : 90)
      )
        throw Error("无法验证原回复");
      replies.set(id, raw);
    }
    const part = job.part || 0;
    let cuts = job.cuts;
    // Reconstruct the old text-only splitting scheme for 1.10 receipts.
    if (!cuts) {
      cuts = planReply(raw, false, (job.total || 1) > 1);
      if (cuts.length !== (job.total || 1)) throw Error("原回复分段不一致");
    }
    if (cuts.at(-1) !== raw.length || part >= cuts.length)
      throw Error("无法定位待发内容");
    if (
      job.state === "generated" &&
      (job.spoken !== wantsVoice() || !job.cuts)
    ) {
      const spoken = wantsVoice();
      cuts = planReply(
        raw,
        spoken,
        session.split && !job.earlier?.length,
        cuts.slice(0, part),
      );
      update(id, { ...job, cuts, total: cuts.length, spoken, resume: false });
    }
    const reply = replyPart(raw, cuts, part, !!ledger.get(id)?.spoken);
    if (
      !reply ||
      credential.test(reply) ||
      Array.from(reply).length >
        (job.detailed && !ledger.get(id)?.spoken ? 1800 : 90)
    )
      throw Error("无法验证分段回复");
    return reply;
  }
  async function finish(id: string, echo: string) {
    if (ledger.get(id)?.state === "confirmed") return;
    const recorded = ledger.get(id);
    if (!recorded) return;
    const echoes = [...(recorded.echoes || []), echo];
    if (echoes.length < (recorded.total || 1)) {
      if (recorded.scope !== session.memory.scope) {
        replies.delete(id);
        update(id, { state: "ignored", echoes });
        received.delete(id);
        return;
      }
      update(id, {
        ...recorded,
        state: "generated",
        part: echoes.length,
        echoes,
        resume: false,
      });
      return;
    }
    done++;
    const incoming = together.get(id) || received.get(id)?.text || "";
    repliedAt = recorded.bedtime || pauseFollowUp(incoming) ? 0 : Date.now();
    lastReply = echo;
    if (activity.waiting) {
      activity.waiting = false;
      saveActivity();
    }

    if (recorded.scope === session.memory.scope) opener = "";
    received.delete(id);
    update(id, { state: "confirmed", echo, echoes });
    replies.delete(id);
    if (recorded?.ref && recorded.scope === session.memory.scope)
      await remember(session, recorded.ref, p.library);
  }
  async function reconcile() {
    const used = new Set(
      [...ledger.values()].flatMap((e) => e.echoes || [e.echo]).filter(Boolean),
    );
    for (const id of received.keys()) {
      const job = ledger.get(id)!;
      if (job.state !== "attempted" || job.spoken) continue;
      const text = await proposal(id, job);
      if (!valid() || !text || current.draft === text) continue;
      const echo = current.items.find(
        (b) =>
          b.side === "out" &&
          cleaned(b.text) === text &&
          !job.before?.includes(b.id) &&
          !used.has(b.id),
      );
      if (echo) {
        used.add(echo.id);
        await finish(id, echo.id);
      }
    }
  }
  async function model(source?: Bubble, opening = false) {
    const previous = modelQueue;
    let unlock!: () => void;
    modelQueue = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    try {
      await previous;
      await cancelling;
      if (!valid()) throw Error("已暂停");
      owner = pin;
      return await requestModel(source, opening);
    } finally {
      if (owner === pin) owner = "";
      unlock();
    }
  }
  async function requestModel(source?: Bubble, opening = false) {
    const r = await p.generate({
      online: !!source && session.online,
      text: source?.text || (opening ? "主动开场" : "主动续聊"),
      auto: {
        scope: session.memory.scope,
        turns: [],
        destination: p.destination,
        ...(session.enabled ? { window: session.limit } : {}),
        member: source?.member || "",
        direct: session.direct,
        examples: session.examples,
        guide: session.guide,
        corrections: session.corrections,
        transcribed: source?.kind === "voice",
        spoken: wantsVoice(),
        relationship: session.relationship,
        split: session.split,
        opening,
        follow_up: !source && !opening,
        opener: session.enabled ? opener : "",
      },
      profile: p.profile,
      model: p.model,
    });
    const events = (await r.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const tail = events.at(-1);
    if (!tail?.id) throw Error(tail?.error || "模型没有生成完整回复");
    const detailed = events.some((v) => v.detailed);
    const research = events.find((v) => v.research)?.research;
    if (research && valid()) session.onResearch(research);
    return {
      detailed,
      research,
      bedtime: events.some((v) => v.bedtime === true),
      raw: events.map((v) => v.text || "").join(""),
      tail,
    };
  }
  async function generate(parts: Bubble[]) {
    const source = combine(parts);
    if (
      parts.length > 1 &&
      (credential.test(source.text) ||
        credential.test(source.text.replace(/\s+/g, "")))
    ) {
      for (const b of parts) {
        received.delete(b.id);
        update(b.id, { state: "ignored" });
      }
      return "";
    }
    ui.generating(true);
    try {
      const { raw, tail, detailed, bedtime } = await model(source);
      if (!valid()) return "";
      const spoken = wantsVoice();
      const text = canonical(raw);
      const cuts = planReply(text, spoken, session.split && parts.length === 1);
      const chunks = cuts.map((_, i) => replyPart(text, cuts, i, spoken));
      const reply = chunks[0];
      if (!valid()) return "";
      if (
        !reply ||
        Array.from(raw.trim()).length > (detailed ? 1800 : 90) ||
        chunks.some(
          (part) => Array.from(part).length > (detailed ? 1800 : 90),
        ) ||
        credential.test(cleaned(raw)) ||
        credential.test(text.replace(/\n/g, "")) ||
        credential.test(chunks.join("")) ||
        chunks.some((text) => /^PAUSE$/i.test(text))
      ) {
        for (const b of parts) {
          received.delete(b.id);
          update(b.id, { state: "ignored" });
        }
        return "";
      }
      const earlier = parts.slice(0, -1).map((b) => b.id);
      for (const other of earlier) {
        ledger.set(other, { state: "joined" });
        received.delete(other);
      }
      if (earlier.length) together.set(source.id, source.text);
      replies.set(source.id, text);
      update(source.id, {
        state: "generated",
        earlier: earlier.length ? earlier : undefined,
        part: 0,
        detailed,
        bedtime,
        total: chunks.length,
        cuts,
        spoken,
        conversation: tail.id,
        scope: session.memory.scope,
        ref: session.enabled
          ? {
              id: tail.id,
              stamp: tail.stamp,
              split: session.split && !spoken && !earlier.length,
              member: source.member || "",
            }
          : undefined,
      });
      return reply;
    } finally {
      ui.generating(false);
    }
  }
  async function proactive() {
    const anchor = current.items.at(-1);
    const policy = session.policy;
    const action = due(new Date(), policy, activity, hello, repliedAt);
    if (!action || !anchor || current.draft || received.size) return false;
    if (
      action === "idle" &&
      (anchor.id !== lastReply || !session.enabled || !session.memory.count)
    )
      return false;
    const start = Date.now();
    hello = false;
    const previous = activity;
    activity = reserve(new Date(), activity, action);
    let text = "",
      failure = "";
    ui.note("正在想怎么自然开口…");
    {
      ui.generating(true);
      try {
        const { raw } = await model(undefined, action !== "idle");
        text = cleaned(raw);
        if (!valid()) return true;
        void p.refresh().catch(() => {});
      } catch {
        if (valid()) failure = "主动消息生成失败，已跳过";
        text = "";
      } finally {
        ui.generating(false);
      }
    }
    const skip = () => {
      if (!valid()) return;
      activity = {
        ...activity,
        waiting: previous.waiting,
        last: previous.last,
      };
      saveActivity();
      session.onEvent(failure || "本次主动消息已跳过");
    };
    if (!valid()) return true;
    if (
      !text ||
      text === opener ||
      /^PAUSE/i.test(text) ||
      credential.test(text) ||
      text.length > 60
    ) {
      skip();
      return true;
    }
    ui.note("即将主动发送 · " + text);
    await wait(2400);
    if (!(await switching())) return true;
    await scan();
    if (!valid()) return true;
    if (
      session.switching ||
      current.items.at(-1)?.id !== anchor.id ||
      current.draft ||
      received.size ||
      Date.now() - start > 60000 ||
      due(new Date(), policy, previous, action === "hello", repliedAt) !==
        action
    ) {
      skip();
      return true;
    }
    saveActivity();
    ui.sending(true);
    try {
      const spoken = wantsVoice();
      const ack = await wx<Ack>(spoken ? "speak" : "initiate", {
        ...(spoken ? { initiating: "yes", voice: session.speaker } : {}),
        pin,
        id: anchor.id,
        text,
        body: "initiate",
        proof: "",
      });
      if (ack.status === "fallback") {
        failure = "主动语音未发出，本次已跳过";
        skip();
      } else if (ack.status === "confirmed" && ack.id) {
        opener = text;
        update("initiate:" + ack.id, { state: "confirmed", echo: ack.id });
        session.onEvent("已主动发送 · " + text);
      } else session.onEvent("主动消息待核对，不重复发送");
    } catch (e) {
      if (e instanceof BeforeClick) skip();
      else session.onEvent("主动消息待核对，不重复发送");
    } finally {
      ui.sending(false);
    }
    return true;
  }
  try {
    await scan();
    if (!valid()) return;
    void observe();
    while (valid()) {
      await reconcile();
      if (!valid()) return;
      let source = [...received.values()].find((b) =>
        ["queued", "generated"].includes(ledger.get(b.id)!.state),
      );
      if (!source) {
        if (await proactive()) continue;
        const unverified = [...received.keys()].some(
          (id) => ledger.get(id)?.state === "attempted",
        );
        ui.note(
          unverified
            ? current.draft
              ? "已提交但草稿仍在，请在微信核对。清空后自动继续"
              : "正在核对已提交的回复，继续接收新消息"
            : current.draft
              ? "等待微信输入框清空"
              : "已开启 · 等待所选会话的新消息",
        );
        await wait(600);
        continue;
      }
      if (!(await switching())) return;
      if (!wantsVoice()) {
        unavailableUntil = 0;
        voiceFailures = 0;
      }
      if (unavailableUntil > Date.now()) {
        ui.note(
          "语音未发出，已保留待发回复。正在等待语音恢复，可切换为文字回复",
        );
        await wait(450);
        continue;
      }
      let id = source.id;
      let job = ledger.get(id)!;
      if (job.state === "generated" && job.scope !== session.memory.scope) {
        // A new conversation must not reuse a candidate based on old memory.
        if (job.part) {
          update(id, { state: "ignored", echoes: job.echoes });
          received.delete(id);
          continue;
        }
        replies.delete(id);
        together.delete(id);
        for (const other of job.earlier || []) {
          const b = current.items.find((row) => row.id === other);
          if (b?.side === "in" && b.text && !credential.test(b.text)) {
            ledger.set(other, { state: "queued" });
            received.set(other, b);
          } else ledger.set(other, { state: "ignored" });
        }
        job = { state: "queued" };
        update(id, job);
      }
      let reply = await proposal(id, job);
      job = ledger.get(id)!;
      if (!valid()) return;
      if (current.draft && (current.draft !== reply || !job.resume)) {
        ui.note("草稿已保留，输入框清空后自动继续");
        await wait(700);
        continue;
      }
      if (!reply) {
        const parts = await waitForTurn(source);
        if (!valid()) return;
        if (current.draft || session.switching) continue;
        source = parts[parts.length - 1];
        id = source.id;
        ui.note(
          parts.length === 1
            ? "正在为队首消息生成回复…"
            : "正在合并回复 " + parts.length + " 条消息…",
        );
        reply = await generate(parts);
        if (!valid()) return;
        if (!reply) continue;
        void p.refresh().catch(() => {});
      }
      const next = ledger.get(id)!;
      ui.note(
        (next.total || 1) > 1
          ? "即将分条发送 · " + ((next.part || 0) + 1) + " / " + next.total
          : "即将回复所选会话…",
      );
      await wait(
        next.part
          ? 850 + Math.random() * 1250
          : next.spoken || next.earlier?.length
            ? 280
            : 1600 + Math.random() * 600,
      );
      if (!valid()) return;
      await scan();
      if (!valid()) return;
      if (current.draft && (current.draft !== reply || !job.resume)) continue;
      const prepared = ledger.get(id)!;
      // A mode toggle may coincide with generation or the pre-send delay.
      // Let the next iteration re-plan only the unconfirmed suffix.
      if (session.switching || !!prepared.spoken !== wantsVoice()) continue;
      if (prepared.spoken && current.draft) continue;
      // Write ahead: if the app stops after the click, recover by looking for
      // a new outgoing bubble, never by assuming the timeout means failure.
      update(id, {
        ...prepared,
        state: "attempted",
        before: current.items.map((b) => b.id),
      });
      ui.sending(true);
      ui.note("正在提交并核对微信中的本人消息…");
      try {
        const args = {
          voice: session.speaker,
          pin,
          id,
          text: reply,
          detailed: prepared.detailed ? "yes" : "no",
          // Native source proof remains bound to the actual final bubble.
          body: source.text,
          ...(prepared.spoken && together.has(id)
            ? { toneContext: together.get(id)!.slice(-160) }
            : {}),
          proof: source.proof || "",
          resume: current.draft === reply ? "yes" : "no",
        };
        let ack: Ack;
        if (prepared.spoken) {
          ui.note("小回正在合成和录制语音，请暂时不要操作微信…");
          ack = await wx<Ack>("speak", args);
          if (ack.status === "fallback") {
            // The bridge guarantees fallback means no submit click occurred.
            // Leave uncertain submissions untouched. Keep this proposal even
            // if the device is offline; never send it in another mode.
            update(id, { ...prepared, state: "generated", resume: false });
            unavailableUntil =
              Date.now() +
              Math.min(60000, 8000 * 2 ** Math.min(3, voiceFailures++));
            if (valid())
              session.onEvent("语音通道或合成暂不可用，回复仍在队列中");
          } else if (ack.status === "confirmed" && valid()) {
            voiceFailures = 0;
            session.onEvent("微信已显示语音条");
          }
        } else ack = await wx<Ack>("send", args);
        if (!valid()) return;
        if (ack.status === "confirmed" && ack.id) await finish(id, ack.id);
      } catch (e) {
        // Native errors returned before dispatch are safe to resume with the
        // cached proposal. Transport failures remain unconfirmed.
        if (e instanceof BeforeClick) {
          update(id, { ...prepared, resume: e.resume });
          if (!e.retry) throw e;
          ui.note(e.message);
        } else {
          ui.note("提交状态待核对，继续检查微信消息");
        }
      } finally {
        ui.sending(false);
      }
      if (!valid()) return;
      await scan();
    }
  } finally {
    stopped = true;
  }
}
class BeforeClick extends Error {
  constructor(
    message: string,
    public retry = false,
    public resume = false,
  ) {
    super(message);
  }
}
