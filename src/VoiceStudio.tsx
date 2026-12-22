import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  ChevronRight,
  Download,
  HardDrive,
  Headphones,
  LoaderCircle,
  LockKeyhole,
  Mic,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { wx, credential } from "./delivery";
import { VOICE, type VoiceProfile } from "./memory";
import { PromptTools } from "./PromptTools";
import "./studio.css";
import { Ribbon } from "./Ribbon";

type StudioState = {
  installed: boolean;
  busy: boolean;
  voices: VoiceProfile[];
  selection: {
    count?: number;
    label?: string;
    seconds?: number;
    peaks?: number[];
  };
  job: {
    stage: string;
    done?: number;
    total?: number;
    id?: string;
    message?: string;
  };
};
const stages: Record<string, string> = {
  runtime: "安装独立的 Python 环境",
  qingyu: "下载并校验语音合成模型",
  proofread: "下载并校验转写模型",
  preparing: "检查和切分录音",
  transcribing: "在本机识别录音内容",
  encoding: "提取语音特征",
  training: "微调声音模型",
  saving: "保存音色",
  cancelling: "正在取消",
};
const builtin: VoiceProfile = {
  id: VOICE,
  name: "清语",
  mode: "quick",
  created: 0,
  clips: 1,
  seconds: 5.49,
  usable: true,
};
const seconds = (n: number) =>
  Math.floor(n / 60) +
  ":" +
  Math.floor(n % 60)
    .toString()
    .padStart(2, "0");
const kind = (v: VoiceProfile) =>
  v.id === VOICE ? "内置音色" : v.mode === "tune" ? "本机微调" : "快速音色";
function Wave({ peaks, busy = false }: { peaks?: number[]; busy?: boolean }) {
  const levels = peaks?.length
    ? peaks
    : Array.from({ length: 96 }, (_, i) => {
        const a = (i - 47.5) / 46,
          t = Math.sin(i * 0.36) ** 2;
        return Math.max(
          3,
          Math.round(
            95 *
              Math.exp(-a * a * 2.7) *
              (0.27 + 0.73 * t) *
              (0.38 + 0.62 * Math.sin(i * 10.35) ** 2),
          ),
        );
      });
  return (
    <svg
      className={"studio-wave" + (busy ? " pulsing" : "")}
      aria-hidden="true"
      viewBox="0 0 576 100"
      preserveAspectRatio="none"
    >
      {levels.map((level, i) => {
        const h = Math.max(3, level * 0.9);
        return (
          <rect
            key={i}
            x={i * 6 + 1.35}
            y={50 - h / 2}
            width="3.3"
            height={h}
            rx="1.65"
            style={{ animationDelay: (i % 12) * -0.085 + "s" }}
          />
        );
      })}
    </svg>
  );
}

function Progress({
  job,
  cancel,
}: {
  job: StudioState["job"];
  cancel: () => void;
}) {
  const total = job.total || 1,
    done = job.done || 0;
  const amount = job.stage === "training" ? "步" : "";
  return (
    <div className="studio-progress" aria-live="polite">
      <div className="line">
        <LoaderCircle className="spin" />
        <b>{stages[job.stage] ?? "处理录音"}</b>
        <span className="grow" />
        {job.total && (
          <small>
            {done} / {total} {amount}
          </small>
        )}
        <button disabled={job.stage === "cancelling"} onClick={cancel}>
          取消任务
        </button>
      </div>
      <progress aria-label="当前步骤进度" value={done} max={total} />
      <small>可以切换到其他页面。完成前请勿退出小回。</small>
    </div>
  );
}

export default function VoiceStudio() {
  const [state, update] = useState<StudioState>();
  const [promptTab, initial] = useState(0);
  const [view, select] = useState("new"),
    [mode, method] = useState<"quick" | "tune">("quick");
  const [name, setName] = useState(""),
    [consent, agree] = useState(false);
  const [sample, setSample] = useState("窗外雨停了，要不要出去走走？");
  const [playing, play] = useState(""),
    [error, warn] = useState(""),
    [pending, wait] = useState(false);
  const [removing, remove] = useState(false),
    [justCreated, announce] = useState("");
  const [repair, showRepair] = useState(false);
  const revision = useRef(0);
  const [retries, retry] = useState(0);
  function visit(item: string) {
    select(item);
    warn("");
    remove(false);
    announce("");
  }
  async function action(op: string, args: Record<string, string> = {}) {
    const token = ++revision.current;
    if (op !== "studioStatus") {
      wait(true);
      warn("");
    }
    try {
      const r = await wx<StudioState>(op, args);
      if (token !== revision.current) return;
      update(r);
      if (op === "studioPick" || op === "studioClear") agree(false);
      if (op === "studioDelete") {
        visit("new");
        window.dispatchEvent(new Event("studio-changed"));
      }
      if (r.job.stage === "complete" && (!state || state.busy)) {
        if (r.job.id && r.voices.some((v) => v.id === r.job.id)) {
          visit(r.job.id);
          announce(r.job.id);
          setName("");
          agree(false);
        }
        showRepair(false);
        window.dispatchEvent(new Event("studio-changed"));
      }
      if (op === "studioStatus") {
        retry(0);
        warn("");
      }
    } catch (e) {
      if (token === revision.current) {
        if (op === "studioStatus") retry((n) => n + 1);
        warn(e instanceof Error ? e.message : "无法连接声音工作室，请重试。");
      }
    } finally {
      if (token === revision.current) wait(false);
    }
  }
  useEffect(() => {
    void action("studioStatus");
    return () => {
      revision.current++;
    };
  }, []);
  useEffect(() => {
    if (!state?.busy || pending) return;
    const id = window.setTimeout(
      () => void action("studioStatus"),
      retries ? Math.min(10000, 1000 * retries) : 700,
    );
    return () => window.clearTimeout(id);
  }, [state, pending, retries]);
  async function preview(comparison = false) {
    const text = sample.trim();
    if (
      !text ||
      credential.test(text) ||
      /[<|]/.test(text) ||
      !/[\u3400-\u9fffA-Za-z0-9]/.test(text)
    ) {
      warn("请填一句能朗读的内容，不要含密钥或口令。");
      return;
    }
    play(comparison ? "ref" : "full");
    warn("");
    try {
      await wx("listenDemo", {
        voice: view,
        text,
        comparison: comparison ? "yes" : "no",
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      warn(
        message && !message.includes("微信没有接受输入")
          ? message
          : "试听未成功。请检查扬声器和语音包，或试一句更短的台词。",
      );
    } finally {
      play("");
    }
  }
  if (!state)
    return (
      <main className="loading">
        <p>{error || "正在读取本机音色…"}</p>
        {error && (
          <button onClick={() => void action("studioStatus")}>重试</button>
        )}
      </main>
    );
  const { job, selection, installed, busy } = state;
  const profiles = [builtin, ...state.voices],
    voice = profiles.find((v) => v.id === view);
  const ready = installed && !busy && !pending && !playing;
  const floor = mode === "quick" ? 3 : 30,
    duration = selection.seconds || 0;
  const submit =
    ready &&
    consent &&
    duration >= floor &&
    name.trim() &&
    !credential.test(name);
  const tools = view === "prompts";
  const engine = (!installed || repair) && !tools;
  const locked = busy || pending || !!playing;
  return (
    <main className={"studio" + (engine ? " engine-setup" : "")}>
      <div className="studio-layout">
        <section className="studio-list" aria-label="本机音色">
          <button
            className="studio-add"
            aria-current={view === "new"}
            disabled={locked}
            onClick={() => visit("new")}
          >
            <Plus />
            创建音色
          </button>
          <div className="studio-section">
            我的音色 <span>{profiles.length}</span>
          </div>
          {profiles.map((v) => (
            <button
              key={v.id}
              className="studio-item"
              disabled={locked}
              aria-current={view === v.id}
              onClick={() => visit(v.id)}
            >
              <span
                className={
                  "studio-avatar " + (v.id === VOICE ? "default" : v.mode)
                }
              >
                <AudioLines />
              </span>
              <span>
                <strong>{v.name}</strong>
                <small>{v.usable ? kind(v) : "文件缺失"}</small>
              </span>
              {view === v.id && <ChevronRight />}
            </button>
          ))}
          <div className="studio-divider" />
          <button
            className="studio-prompts"
            aria-current={tools}
            disabled={locked}
            onClick={() => {
              initial(0);
              visit("prompts");
            }}
          >
            <Sparkles />
            AI 练习提示词
          </button>
          <div className="studio-space" />
          <div className="studio-local">
            <HardDrive />
            <span>{installed ? "本机引擎已安装" : "尚未安装语音包"}</span>
          </div>
          {installed && (
            <button
              className="studio-repair"
              disabled={locked}
              onClick={() => {
                visit("new");
                showRepair(!repair);
              }}
            >
              {repair ? "返回创建" : "校验或修复语音包"}
            </button>
          )}
        </section>
        <div className="studio-main">
          {tools ? (
            <section>
              <h1>和自己的 AI 一起练习</h1>
              <p className="studio-intro">
                复制下面的提示词，粘贴给你习惯用的
                AI。要分享例子时，请先删掉能认出你和朋友的信息。
              </p>
              <PromptTools key={promptTab} initial={promptTab} />
            </section>
          ) : engine ? (
            <section>
              <h1>{repair ? "校验语音包" : "一段录音，你的声音。"}</h1>
              <p className="studio-intro">
                先听听清语，或用自己的录音，做一个专属音色。
              </p>
              <Ribbon className="installation-ribbon" />
              <div className="studio-facts">
                <p>
                  <HardDrive />
                  <span>
                    需要 Apple 芯片和 macOS 15 或更高版本。建议至少预留 6 GB
                    空间。
                  </span>
                </p>
                <p>
                  <Download />
                  <span>
                    从 GitHub、PyPI 和 Hugging Face 下载运行环境及约 2.8 GB
                    模型。安装后可离线使用声音工作室。
                  </span>
                </p>
                <p>
                  <LockKeyhole />
                  <span>
                    录音和训练都在这台 Mac 上处理。无需微信权限或 API 密钥。
                  </span>
                </p>
              </div>
              {!busy && (
                <button
                  className="primary"
                  disabled={pending}
                  onClick={() => void action("studioInstall")}
                >
                  <Download />
                  {repair ? "重新校验并修复" : "安装语音包"}
                </button>
              )}
            </section>
          ) : voice ? (
            <section>
              <div className="studio-heading">
                <div>
                  <small>{kind(voice)}</small>
                  <h1>{voice.name}</h1>
                </div>
                {voice.id !== VOICE && !removing && (
                  <button
                    className="danger"
                    disabled={locked}
                    onClick={() => remove(true)}
                  >
                    <Trash2 />
                    删除音色
                  </button>
                )}
              </div>
              {removing && (
                <div className="studio-remove">
                  <p>
                    删除「{voice.name}
                    」的本机参考音与微调文件？原始录音保留。使用此音色的会话需要重新选择。
                  </p>
                  <div className="line">
                    <button
                      className="danger"
                      disabled={locked}
                      onClick={() =>
                        void action("studioDelete", { id: voice.id })
                      }
                    >
                      确认删除
                    </button>
                    <button onClick={() => remove(false)}>取消</button>
                  </div>
                </div>
              )}
              {justCreated === voice.id && (
                <p className="studio-success">
                  <Check />
                  音色已保存，可以试听了。
                </p>
              )}
              <p className="studio-intro">
                {voice.id === VOICE
                  ? "基于 Kyutai 志愿者捐赠的参考音，在本机生成新句子。"
                  : voice.clips +
                    " 段可用录音 · " +
                    voice.seconds.toFixed(1) +
                    " 秒"}
              </p>
              <div className="studio-landscape">
                <Ribbon className={playing ? "pulsing" : ""} />
                <span>
                  {playing ? "正在合成或播放…" : "本机试听 · 不发送到微信"}
                </span>
              </div>
              <label className="studio-label">
                试听内容<span>{sample.length} / 90</span>
              </label>
              <input
                aria-label="试听内容"
                disabled={locked}
                maxLength={90}
                autoComplete="off"
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              />
              <div className="studio-buttons">
                {voice.mode === "tune" && (
                  <button
                    className="studio-alt"
                    disabled={!ready || !voice.usable}
                    onClick={() => void preview(true)}
                  >
                    <Volume2 />
                    仅参考音
                  </button>
                )}
                <button
                  className="primary"
                  disabled={!ready || !voice.usable}
                  onClick={() => void preview()}
                >
                  <Headphones />
                  {voice.mode === "tune" ? "微调后" : "合成试听"}
                </button>
              </div>
              {voice.metrics && (
                <details className="studio-metrics">
                  <summary>查看训练结果</summary>
                  <p>
                    LoRA · {voice.metrics.parameters.toLocaleString()}{" "}
                    个可训练参数 · 共 {voice.metrics.steps} 步，保留第{" "}
                    {voice.metrics.bestStep} 步。
                  </p>
                  <p>
                    验证误差 {voice.metrics.baseline.toFixed(4)} →{" "}
                    {voice.metrics.validation.toFixed(4)}。
                    {voice.metrics.validation >= voice.metrics.baseline
                      ? "本次未降低验证误差，建议补录后再试。"
                      : "指标只反映模型在留出样本上的表现，请用相同台词比较听感。"}
                  </p>
                </details>
              )}
              {!voice.usable && (
                <p role="alert">音色文件不完整，请移除后重新导入。</p>
              )}
              <p className="studio-foot">
                要用于微信，先在「微信自动回复」选择会话，打开「小回的语音」，选择这个音色和语音回复。
              </p>
            </section>
          ) : (
            <section>
              <h1>创建音色</h1>
              <p className="studio-intro">
                导入一位说话人的清晰录音，不要混入音乐或其他人声。
              </p>
              <div className="studio-mode" role="group" aria-label="创建方式">
                <button
                  aria-pressed={mode === "quick"}
                  disabled={locked}
                  onClick={() => method("quick")}
                >
                  <Mic />
                  快速体验<small>5–12 秒</small>
                </button>
                <button
                  aria-pressed={mode === "tune"}
                  disabled={locked}
                  onClick={() => method("tune")}
                >
                  <SlidersHorizontal />
                  本机微调<small>1–5 分钟</small>
                </button>
              </div>
              <p className="studio-hint">
                {mode === "quick"
                  ? "选出一小段参考音，直接合成新句子，不训练模型。"
                  : "自动切段、转写并训练独立的 LoRA 权重。至少需要 30 秒可用语音和 4 段不同内容。"}
              </p>
              {!selection.count ? (
                <button
                  disabled={locked}
                  className="studio-pick"
                  onClick={() => void action("studioPick")}
                >
                  <Ribbon />
                  <span>
                    <Upload />
                    选择本机录音
                  </span>
                  <small>WAV、M4A、MP3、AIFF、FLAC、CAF · 可多选</small>
                </button>
              ) : (
                <div className="studio-file">
                  <div className="line">
                    <strong>{selection.label}</strong>
                    <small>
                      {selection.count} 个文件 · {seconds(duration)}
                    </small>
                    <button
                      aria-label="清除录音选择"
                      disabled={locked}
                      onClick={() => void action("studioClear")}
                    >
                      <X />
                    </button>
                  </div>
                  <Wave peaks={selection.peaks} busy={busy} />
                  <div className="line">
                    <small>
                      {duration < floor
                        ? "录音太短，至少需要 " + floor + " 秒。"
                        : "首段波形 · 最多显示前 18 秒"}
                    </small>
                    <button
                      disabled={locked}
                      onClick={() => void action("studioPick")}
                    >
                      重新选择
                    </button>
                  </div>
                </div>
              )}
              <label className="studio-label" htmlFor="voice-display-name">
                音色名称<span>{name.length} / 32</span>
              </label>
              <input
                id="voice-display-name"
                autoComplete="off"
                placeholder="给声音起一个好记的名字"
                value={name}
                maxLength={32}
                disabled={locked}
                onChange={(e) => setName(e.target.value)}
              />
              {credential.test(name) && (
                <p className="studio-error" role="alert">
                  请勿在音色名称中填写密钥或口令。
                </p>
              )}
              <label className="studio-check">
                <input
                  type="checkbox"
                  disabled={locked || !selection.count}
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                <span>
                  这是我本人的声音，或我已获准用这些录音训练、合成和使用该声音。
                </span>
              </label>
              {!busy && (
                <div className="studio-submit">
                  <button
                    className="primary"
                    disabled={!submit}
                    onClick={() =>
                      void action("studioStart", {
                        name: name.trim(),
                        mode,
                        consent: "yes",
                      })
                    }
                  >
                    <AudioLines />
                    {mode === "quick" ? "保存快速音色" : "一键本机微调"}
                  </button>
                  <small>
                    <LockKeyhole />
                    本机只保留参考音、音色信息和微调权重。
                  </small>
                </div>
              )}
            </section>
          )}
          {busy && (
            <Progress job={job} cancel={() => void action("studioCancel")} />
          )}
          {!busy && job.stage === "cancelled" && view === "new" && (
            <p className="studio-foot">任务已取消，可以调整设置后重试。</p>
          )}
          {(error || (!tools && !voice && job.stage === "failed")) && (
            <p className="studio-error" role="alert">
              {error || job.message || "请重试。"}
            </p>
          )}
          {!tools && !engine && !voice && !busy && (
            <button
              className="studio-help"
              onClick={() => {
                initial(1);
                visit("prompts");
              }}
            >
              <Sparkles />
              没想好读什么？用 AI 写一段录音稿
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
