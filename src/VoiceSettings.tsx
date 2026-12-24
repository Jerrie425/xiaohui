import { tr, statusText } from "./locale";
import { useRef, useState, useEffect } from "react";
import { ChevronRight, AudioLines, Volume2 } from "lucide-react";
import { wx, credential } from "./delivery";
import {
  type Correction,
  type Preview,
  type Preferences,
  type VoiceProfile,
  VOICE,
} from "./memory";

export const speechNames = {
  text: "文字回复",
  always: "语音回复",
};
export function VoiceSettings({
  prefs,
  edit,
}: {
  prefs: Preferences;
  edit: (change: Partial<Preferences>) => void;
}) {
  const [status, setStatus] = useState(""),
    [sample, setSample] = useState(""),
    [playing, play] = useState(false);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const latest = useRef(0);
  const missing =
    prefs.speaker !== VOICE &&
    !voices.some((v) => v.id === prefs.speaker && v.usable);
  useEffect(() => {
    function refresh() {
      void check();
    }
    window.addEventListener("studio-changed", refresh);
    return () => window.removeEventListener("studio-changed", refresh);
  }, []);
  async function check() {
    const request = ++latest.current;
    try {
      const r = await wx<{
        ready: boolean;
        qingyu?: boolean;
        voices?: VoiceProfile[];
      }>("voiceStatus");
      if (request !== latest.current) return;
      setVoices(r.voices ?? []);
      if (!r.qingyu) setStatus("请到声音工作室安装语音包，再检查输入");
      else if (!r.ready)
        setStatus("未检测到虚拟输入。可以试听，发送会等待设备就绪");
      else setStatus("本机语音模型和虚拟输入已就绪");
    } catch {
      if (request === latest.current) setStatus("暂时无法检查语音设备");
    }
  }
  return (
    <details
      className="config"
      onToggle={(e) => {
        if (e.currentTarget.open) void check();
      }}
    >
      <summary>
        <AudioLines />
        {tr("小回的语音")}
        <span>
          {prefs.listen ? tr("接收转写") : tr("不接收")} ·{" "}
          {tr(speechNames[prefs.speech])}
        </span>
        <ChevronRight />
      </summary>
      <div className="drawer">
        <label className="consent">
          <input
            type="checkbox"
            checked={prefs.listen}
            onChange={(e) => edit({ listen: e.target.checked })}
          />
          {tr("收到语音时使用微信转文字")}
        </label>
        <small>
          {tr(
            "微信负责转写，助手把文字交给所选模型服务商。没转出文字就先跳过。",
          )}
        </small>
        <div className="line">
          {voices.length || prefs.speaker !== VOICE ? (
            <select
              aria-label={tr("小回的音色")}
              value={prefs.speaker}
              className="voice-choice"
              disabled={playing}
              onChange={(e) => {
                const id = e.target.value;
                const v = voices.find((v) => v.id === id);
                edit({ speaker: id, speakerName: v?.name ?? "清语" });
              }}
            >
              <option value={VOICE}>{tr("清语 · 内置")}</option>
              {missing && (
                <option disabled value={prefs.speaker}>
                  {tr("音色不可用，请重选")}
                </option>
              )}
              {voices
                .filter((v) => v.usable)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.mode === "tune" ? tr("微调") : tr("快速")}
                  </option>
                ))}
            </select>
          ) : (
            <b>{tr("小回 · 清语")}</b>
          )}
          <input
            className="voice-sample"
            aria-label={tr("本机试听内容")}
            placeholder={tr("填一句试听，留空随机")}
            autoComplete="off"
            spellCheck={false}
            maxLength={90}
            disabled={playing}
            value={sample}
            onChange={(e) => setSample(e.target.value)}
          />
          <button
            type="button"
            disabled={playing || missing}
            onClick={async () => {
              const text = sample.trim();
              if (
                text &&
                (!/[\u3400-\u9fffA-Za-z0-9]/.test(text) ||
                  text.includes("<|") ||
                  text.includes("|||") ||
                  credential.test(text))
              ) {
                setStatus("请换一句能朗读且不含密钥、密码或验证码的话");
                return;
              }
              ++latest.current;
              play(true);
              try {
                await wx("listenDemo", { voice: prefs.speaker, text });
                void check();
              } catch {
                setStatus("试听失败，请检查本机语音模型及扬声器");
              } finally {
                play(false);
              }
            }}
          >
            <Volume2 />
            {playing ? tr("合成试听中…") : tr("本机试听")}
          </button>
        </div>
        <small>
          {missing
            ? tr("原音色已不可用，请选择新音色。")
            : tr(
                "试听和自动回复使用同一音色。到声音工作室添加自定义音色，试听不会发送到微信。",
              )}
        </small>
        <small>
          {tr(
            "发送需要微信麦克风权限和 BlackHole 2ch 输入。长回复分段发，设备断开时等待恢复，结果不明确时不重发。",
          )}
        </small>
        <div className="line">
          <small role="status">{statusText(status)}</small>
          <button onClick={() => void check()}>{tr("检查输入")}</button>
        </div>
      </div>
    </details>
  );
}

export function Coach({
  examples,
  save,
  turns,
}: {
  examples: Correction[];
  save: (items: Correction[]) => void;
  turns: Preview[];
}) {
  const [incoming, ask] = useState(""),
    [reply, answer] = useState("");
  const risky =
    credential.test(incoming + reply) ||
    /\d{11,}|密码|验证码|动态口令/.test(incoming + reply);
  const recent = turns.map((t) => t.side).lastIndexOf("in");
  const last = recent >= 0 ? turns[recent] : undefined;
  const prior = turns
    .slice(recent + 1)
    .filter((t) => t.side === "out")
    .map((t) => t.text)
    .join("\n");
  function add() {
    if (!incoming.trim() || !reply.trim() || risky) return;
    save(
      [
        ...examples.filter((t) => t.incoming !== incoming.trim()),
        { incoming: incoming.trim(), reply: reply.trim() },
      ].slice(-30),
    );
    ask("");
    answer("");
  }
  return (
    <details className="coach">
      <summary>
        {tr("这句我会这样回 ·")} {examples.length} {tr("组")}
      </summary>
      <small>
        {tr(
          "把你真正会发的话写下来，换行表示停顿。只在本会话保留最近 30 组，熟人模式会选最多 3 组相似样例给所选模型服务商。保存不会发消息。",
        )}
      </small>
      {last && (
        <button
          onClick={() => {
            ask(last.text.slice(0, 160));
            answer(prior.slice(0, 160));
          }}
        >
          {tr("拿最近一条来改")}
        </button>
      )}
      <textarea
        aria-label={tr("对方说")}
        rows={2}
        placeholder={tr("对方说了什么")}
        value={incoming}
        maxLength={160}
        onChange={(e) => ask(e.target.value)}
      />
      <textarea
        aria-label={tr("我会这样回")}
        rows={3}
        placeholder={tr("你会怎么回？保留自己的停顿和语气")}
        value={reply}
        maxLength={160}
        onChange={(e) => answer(e.target.value)}
      />
      {risky && (
        <small role="alert">{tr("请去除密码、验证码或长串数字")}</small>
      )}
      <div className="line">
        <button
          disabled={risky || !incoming.trim() || !reply.trim()}
          onClick={add}
        >
          {tr("保存这组说法")}
        </button>
      </div>
      {examples
        .slice()
        .reverse()
        .map((pair) => (
          <div className="pair" key={pair.incoming}>
            <div>
              <small>{pair.incoming}</small>
              <div>{pair.reply}</div>
            </div>
            <button
              onClick={() => {
                ask(pair.incoming);
                answer(pair.reply);
              }}
            >
              {tr("修改")}
            </button>
            <button onClick={() => save(examples.filter((x) => x !== pair))}>
              {tr("删除")}
            </button>
          </div>
        ))}
    </details>
  );
}
