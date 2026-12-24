import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Check, Heart, LoaderCircle, Zap } from "lucide-react";
import { wx } from "./delivery";
import { tr, statusText } from "./locale";
import {
  clearFeedback,
  feedback,
  recentSpeech,
  voteLabels,
  rateSpeech,
  watchSpeech,
  speechRevision,
  type Vote,
  type RecentVoice,
} from "./speech";

export type Clip = {
  levels?: number[];
  seconds?: number;
  elapsed?: number;
  ticket?: string;
  status?: string;
};
export function useMeter() {
  const [meter, listen] = useState("");
  const [frame, show] = useState<Clip>();
  const current = useRef("");
  useEffect(() => {
    if (!meter) return;
    let stop = false;
    let timer = 0;
    async function read() {
      try {
        const data = await wx<Clip>("voiceMeter", { meter });
        if (!stop && data.levels?.length) show(data);
      } catch {
        return;
      }
      if (!stop) timer = window.setTimeout(read, 100);
    }
    timer = window.setTimeout(read, 180);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [meter]);
  function start() {
    const id = crypto.randomUUID();
    current.current = id;
    show(undefined);
    listen(id);
    return id;
  }
  function finish(id: string, result?: Clip) {
    if (current.current !== id) return;
    current.current = "";
    listen("");
    show(result?.levels?.length ? result : undefined);
  }
  function reset() {
    finish(current.current);
  }
  return { frame, meter, start, finish, reset };
}
export function Envelope({
  clip,
  playing = false,
}: {
  clip: Clip;
  playing?: boolean;
}) {
  const levels = clip.levels ?? [];
  const end = playing
    ? (clip.elapsed ?? 0) / Math.max(0.1, clip.seconds ?? 1)
    : 1;
  return (
    <svg
      aria-hidden="true"
      className="voice-envelope"
      viewBox={"0 0 " + levels.length * 6 + " 100"}
      preserveAspectRatio="none"
    >
      {levels.map((value, i) => {
        const height = Math.max(5, Math.min(92, value * 0.92));
        return (
          <rect
            key={i}
            x={6 * i + 1.3}
            y={50 - height / 2}
            width="3.4"
            height={height}
            rx="1.7"
            opacity={i / levels.length <= end ? 1 : 0.23}
          />
        );
      })}
    </svg>
  );
}

export function WarmVoice({
  voice,
  disabled = false,
  automatic = false,
}: {
  voice: string;
  disabled?: boolean;
  automatic?: boolean;
}) {
  const [phase, set] = useState<"idle" | "warm" | "ready" | "error">("idle");
  const [problem, warn] = useState("");
  const busy = useRef(false);
  async function warm() {
    if (disabled || !voice || busy.current) return;
    busy.current = true;
    set("warm");
    warn("");
    try {
      const result = await wx<{ status: string }>("warmVoice", { voice });
      if (result.status !== "ready") throw Error();
      set("ready");
    } catch (e) {
      set("error");
      warn(
        (e instanceof Error && e.message) ||
          "预热失败，请检查语音包和可用内存。",
      );
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    if (!automatic || !voice) return;
    const timer = window.setTimeout(() => void warm(), 450);
    return () => clearTimeout(timer);
  }, [automatic, voice]);
  useEffect(() => {
    if (phase !== "ready") return;
    const timer = window.setTimeout(() => set("idle"), 90000);
    return () => clearTimeout(timer);
  }, [phase]);
  return (
    <div className="voice-warm">
      <button
        disabled={disabled || phase === "warm"}
        onClick={() => void warm()}
        title={tr("提前载入本机合成和转写模型，空闲约两分钟后释放。")}
      >
        {phase === "warm" ? (
          <LoaderCircle className="spin" />
        ) : phase === "ready" ? (
          <Check />
        ) : (
          <Zap />
        )}
        {tr(
          phase === "warm"
            ? "正在预热"
            : phase === "ready"
              ? "已预热"
              : "预热音色",
        )}
      </button>
      {problem && <small role="alert">{statusText(problem)}</small>}
    </div>
  );
}

function Rating({ item, choice }: { item: RecentVoice; choice?: Vote }) {
  const [failed, warn] = useState(false);
  return (
    <article className="voice-rating">
      <div className="rating-line">
        <span>{tr(item.type === "preview" ? "试听" : "已发送")}</span>
        <strong>{item.text}</strong>
        {!!item.seconds && <small>{item.seconds.toFixed(1)} s</small>}
      </div>
      <div className="voice-votes" role="group" aria-label={tr("评价这条语音")}>
        {(Object.keys(voteLabels) as Vote[]).map((v) => (
          <button
            key={v}
            aria-pressed={v === choice}
            onClick={() => {
              try {
                rateSpeech(item.key, v);
                warn(false);
              } catch {
                warn(true);
              }
            }}
          >
            {v === "like" && <Heart />}
            {tr(voteLabels[v])}
          </button>
        ))}
      </div>
      {failed && <small role="alert">{tr("未能保存评价")}</small>}
    </article>
  );
}

export function VoiceReview({
  voice,
  onlyLast = false,
}: {
  voice: string;
  onlyLast?: boolean;
}) {
  useSyncExternalStore(watchSpeech, speechRevision);
  const list = recentSpeech(voice),
    votes = feedback(voice);
  const [limit, more] = useState(4);
  const [confirm, ask] = useState(false);
  const [error, warn] = useState(false);
  const row = (entry: RecentVoice) => (
    <Rating
      key={entry.key}
      item={entry}
      choice={votes.find((v) => v.key === entry.key)?.vote}
    />
  );
  if (onlyLast) return list[0] ? row(list[0]) : null;
  return (
    <section className="voice-reviews">
      {list[0] && row(list[0])}
      <details>
        <summary>
          <Heart />
          {tr("声音偏好")}
          <span>
            {votes.length} {tr("次评价")}
          </span>
          <ChevronDown />
        </summary>
        <p>
          {tr("下次合成会参考相似语境的评价。手动设置优先，再点一次可撤销。")}
        </p>
        <p>
          {tr(
            "每个音色最多保留 64 次偏好。最近台词仅在本次运行中可见，退出即清除。",
          )}
        </p>
        {list.slice(1, limit).map(row)}
        {list.length > limit && (
          <button className="text-link" onClick={() => more((n) => n + 6)}>
            {tr("查看更多语音")}
          </button>
        )}
        {(list.length > 0 || votes.length > 0) && (
          <div className="review-reset">
            <button
              className="text-link"
              onClick={() => {
                if (!confirm) {
                  ask(true);
                  return;
                }
                try {
                  clearFeedback(voice);
                  ask(false);
                  warn(false);
                } catch {
                  warn(true);
                }
              }}
            >
              {tr(confirm ? "确认清空评价" : "清空本音色评价")}
            </button>
            {confirm && (
              <button onClick={() => ask(false)}>{tr("取消")}</button>
            )}
            {error && <small role="alert">{tr("未能清空评价")}</small>}
          </div>
        )}
      </details>
    </section>
  );
}
