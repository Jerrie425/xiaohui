import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AudioLines,
  Check,
  ChevronDown,
  LoaderCircle,
  Play,
} from "lucide-react";
import { credential, wx } from "./delivery";
import { tr, statusText } from "./locale";
import {
  calibratedRate,
  chooseBlind,
  feedback,
  readSpeech,
  speechRevision,
  watchSpeech,
  type VoiceAxis,
} from "./speech";
import { Envelope, useMeter, type Clip } from "./VoiceTools";

const axes = {
  tempo: ["语速", "舒缓", "轻快"],
  color: ["情绪起伏", "克制", "有起伏"],
  pauses: ["停顿", "连贯", "留白"],
} as const;
type Pair = {
  session: string;
  key: string;
  clips: (Clip | undefined)[];
  first?: -1 | 1;
};

export function BlindListening({
  voice,
  text,
  context,
  disabled,
  lock,
}: {
  voice: string;
  text: string;
  context: string;
  disabled: boolean;
  lock: (busy: boolean) => void;
}) {
  useSyncExternalStore(watchSpeech, speechRevision);
  const [axis, select] = useState<VoiceAxis>("tempo");
  const [pair, set] = useState<Pair>();
  const [busy, wait] = useState("");
  const [error, warn] = useState("");
  const [tied, tie] = useState(false);
  const sequence = useRef(0);
  const session = useRef("");
  const meter = useMeter();
  const line = text.trim();
  const rate = calibratedRate(voice, line);
  const current = readSpeech(voice);
  const settings = JSON.stringify(current);
  const manual =
    axis === "tempo"
      ? current.pace !== "auto"
      : axis === "color"
        ? current.tone !== "auto"
        : !!current.pause;
  const vote =
    pair && feedback(voice).find((v) => v.key === pair.key)?.axes[axis];
  const ready = pair?.first && pair.clips[0] && pair.clips[1];
  const locked = !!busy || disabled;

  function release() {
    if (session.current)
      void wx("blindDrop", { session: session.current }).catch(() => {});
    session.current = "";
  }
  useEffect(() => {
    set(undefined);
    warn("");
    tie(false);
    return () => {
      sequence.current++;
      release();
    };
  }, [voice, text, context, axis, settings]);
  useEffect(() => {
    if (!pair?.session) return;
    const timer = window.setTimeout(() => {
      if (session.current !== pair.session) return;
      release();
      set(undefined);
      warn("盲听已过期，请重新生成。");
    }, 300000);
    return () => clearTimeout(timer);
  }, [pair?.session]);

  async function make() {
    if (locked) return;
    if (
      Array.from(line).length < 4 ||
      Array.from(line).length > 48 ||
      !/[㐀-鿿a-z0-9]/iu.test(line) ||
      credential.test(line) ||
      credential.test(context) ||
      /[<|]|[\r\n]/.test(line + context)
    ) {
      warn("请填入 4 至 48 字的盲听台词。");
      return;
    }
    if (axis === "pauses" && !/[，。！？、…,.!?].{2,}/u.test(line)) {
      warn("比较停顿时，请在两小句中间加个逗号。");
      return;
    }
    release();
    set(undefined);
    warn("");
    tie(false);
    const token = ++sequence.current;
    wait("make");
    lock(true);
    try {
      const result = await wx<{ session: string }>("blindMake", {
        voice,
        axis,
        text: line,
        context: context.trim(),
      });
      if (!result.session) throw Error();
      if (sequence.current !== token) {
        void wx("blindDrop", { session: result.session }).catch(() => {});
        return;
      }
      session.current = result.session;
      set({
        session: result.session,
        key: crypto.randomUUID(),
        clips: [undefined, undefined],
      });
    } catch (e) {
      if (sequence.current === token)
        warn(
          (e instanceof Error && e.message) ||
            "没有生成两段清晰且有差异的语音，试试换句带停顿的台词。",
        );
    } finally {
      if (sequence.current === token) {
        wait("");
        lock(false);
      }
    }
  }

  async function listen(which: number) {
    if (locked || !pair) return;
    const token = ++sequence.current;
    wait(String(which));
    lock(true);
    warn("");
    const meterId = meter.start();
    let clip: (Clip & { first?: -1 | 1 }) | undefined;
    try {
      clip = await wx("blindPlay", {
        voice,
        axis,
        session: pair.session,
        which: String(which),
        meter: meterId,
      });
      if (sequence.current !== token || session.current !== pair.session)
        return;
      if (clip?.status !== "ok" || !clip.seconds) throw Error();
      const clips = [...pair.clips];
      clips[which] = clip;
      const first =
        clip.first === 1 || clip.first === -1 ? clip.first : pair.first;
      set({ ...pair, clips, first });
    } catch (e) {
      if (sequence.current === token)
        warn(
          (e instanceof Error && e.message) ||
            "请检查扬声器或耳机，再重新试听。",
        );
    } finally {
      meter.finish(meterId, clip);
      if (sequence.current === token) {
        wait("");
        lock(false);
      }
    }
  }
  function choose(which: number) {
    if (!pair?.first || !ready || locked) return;
    const side = which === 0 ? pair.first : -pair.first;
    const direction = which === 2 || side === vote ? 0 : side < 0 ? -1 : 1;
    try {
      chooseBlind(
        voice,
        pair.key,
        line,
        axis,
        direction,
        pair.clips[which]?.seconds ?? 0,
      );
      tie(which === 2 && !tied);
      warn("");
    } catch {
      warn("未能保存评价");
    }
  }
  return (
    <details className="blind-panel">
      <summary>
        <AudioLines />
        {tr("盲听对比")}
        <span>
          {rate
            ? tr("参考语速") + " " + (rate / 10).toFixed(1) + " " + tr("字/秒")
            : tr("同一句，两种读法")}
        </span>
        <ChevronDown />
      </summary>
      <div className="blind-inner">
        <p>
          {tr(
            "使用上方台词，先听完 A 和 B，再选更自然的一段。随机排序，只在本机试听。",
          )}
        </p>
        <div className="blind-top">
          <div className="blind-tabs" role="group" aria-label={tr("比较项目")}>
            {(Object.keys(axes) as VoiceAxis[]).map((k) => (
              <button
                key={k}
                disabled={locked}
                aria-pressed={axis === k}
                onClick={() => select(k)}
              >
                {tr(axes[k][0])}
              </button>
            ))}
          </div>
          <button
            className="blind-make"
            disabled={locked}
            onClick={() => void make()}
          >
            {busy === "make" && <LoaderCircle className="spin" />}
            {tr(
              busy === "make"
                ? "正在生成两段"
                : pair
                  ? "重新生成两段"
                  : "生成两段",
            )}
          </button>
        </div>
        {manual && (
          <p>
            {tr(
              "当前有手动设置。在「说话方式与读音」中把这项设为「随内容」后，偏好才会生效。",
            )}
          </p>
        )}
        {pair && (
          <>
            <div className="blind-pair">
              {["A", "B"].map((letter, i) => {
                const playing = busy === String(i),
                  clip = playing ? meter.frame : pair.clips[i];
                return (
                  <button
                    key={letter}
                    className="blind-play"
                    disabled={locked}
                    aria-label={tr("播放") + " " + letter}
                    onClick={() => void listen(i)}
                  >
                    {playing ? (
                      <LoaderCircle className="spin" />
                    ) : clip ? (
                      <Check />
                    ) : (
                      <Play />
                    )}
                    <strong>{letter}</strong>
                    {clip?.levels?.length ? (
                      <Envelope clip={clip} playing={playing} />
                    ) : (
                      <span>{tr(playing ? "播放中" : "试听")}</span>
                    )}
                    {clip?.seconds && (
                      <small>{clip.seconds.toFixed(1)} s</small>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              className="blind-votes"
              role="group"
              aria-label={tr("选出更自然的一段")}
            >
              {["更喜欢 A", "更喜欢 B", "差不多"].map((name, i) => {
                const active =
                  i === 2
                    ? tied
                    : !!vote &&
                      vote === (i === 0 ? pair.first : -(pair.first ?? 0));
                return (
                  <button
                    key={name}
                    disabled={locked || !ready}
                    aria-pressed={active}
                    onClick={() => choose(i)}
                  >
                    {tr(name)}
                  </button>
                );
              })}
            </div>
            <p aria-live="polite">
              {vote || tied
                ? "A · " +
                  tr(axes[axis][pair.first === 1 ? 2 : 1]) +
                  "　B · " +
                  tr(axes[axis][pair.first === 1 ? 1 : 2]) +
                  "　" +
                  tr(
                    tied
                      ? "本次不改变偏好"
                      : "已记住这次选择，点同一项可撤销。",
                  )
                : tr(
                    ready
                      ? "哪一段更像你想要的说话方式？"
                      : "两段可重复试听，五分钟后自动清除。",
                  )}
            </p>
          </>
        )}
        {error && (
          <p className="studio-error" role="alert">
            {statusText(error)}
          </p>
        )}
      </div>
    </details>
  );
}
