import { useEffect, useState } from "react";
import {
  ChevronRight,
  Users,
  UserRound,
  Pause,
  Play,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import QuickVoice from "./QuickVoice";
import { Ribbon } from "./Ribbon";
import { day } from "./schedule";
import { t } from "./locale";

export type Slot = {
  id: number;
  name: string;
  running: boolean;
  busy: boolean;
  held?: boolean;
  pending?: number;
  uncertain?: number;
  direct?: boolean;
  voice?: boolean;
  model?: string;
};
export type Overview = { rooms: Slot[]; selected: number };
export const summaryKey = "xiaohui.daily.count";
export function control(action: string, room?: number) {
  window.dispatchEvent(
    new CustomEvent("xiaohui-control", { detail: { action, room } }),
  );
}
function today() {
  try {
    const saved = JSON.parse(localStorage.getItem(summaryKey) || "null");
    if (saved?.date === day(new Date()) && Number.isSafeInteger(saved.count))
      return saved.count;
  } catch {}
  return 0;
}
export function addConfirmed() {
  try {
    localStorage.setItem(
      summaryKey,
      JSON.stringify({ date: day(new Date()), count: today() + 1 }),
    );
    window.dispatchEvent(new Event("xiaohui-confirmed"));
  } catch {}
}
export default function Home({
  overview,
  open,
  model,
  configured,
}: {
  overview: Overview;
  open: (page: number) => void;
  model: string;
  configured: boolean;
}) {
  const [sent, setSent] = useState(today);
  useEffect(() => {
    const update = () => setSent(today());
    const timer = window.setInterval(update, 60000);
    window.addEventListener("xiaohui-confirmed", update);
    return () => {
      window.removeEventListener("xiaohui-confirmed", update);
      clearInterval(timer);
    };
  }, []);
  const rooms = overview.rooms.filter((r) => r.name);
  const live = rooms.filter((r) => r.running).length;
  const held = rooms.some((r) => r.held);
  const pending = rooms.reduce(
    (n, r) => n + (r.running ? r.pending || 0 : 0),
    0,
  );
  const uncertain = rooms.reduce((n, r) => n + (r.uncertain || 0), 0);
  return (
    <main className="overview">
      <div className="home-intro">
        <div className="home-heading">
          <p className="home-mode">
            <i className={live ? "ready" : ""} />
            {live
              ? t("自动回复运行中")
              : held
                ? t("已暂停")
                : t("自动回复未开启")}
          </p>
          <h1>
            {live
              ? t("小回正在听")
              : held
                ? t("随时接着聊")
                : t("从一个会话开始")}
          </h1>
          <p>
            {configured
              ? model
              : t("先添加一个聊天模型，或直接在本机试听声音。")}
          </p>
          <div className="home-actions">
            {live ? (
              <button className="primary" onClick={() => control("pause")}>
                <Pause />
                {t("全部暂停")}
              </button>
            ) : (
              !held && (
                <button
                  className="primary"
                  onClick={() => open(configured ? 7 : 4)}
                >
                  {configured ? t("选择会话") : t("配置模型")}
                  <ArrowRight />
                </button>
              )
            )}
            {held && (
              <button
                className={live ? "" : "primary"}
                onClick={() => control("resume")}
              >
                <Play />
                {t("恢复已暂停会话")}
              </button>
            )}
            <QuickVoice />
            <button className="text-link" onClick={() => open(8)}>
              {t("试试声音")}
              <ChevronRight />
            </button>
          </div>
        </div>
        <Ribbon className={live ? "pulsing" : ""} />
      </div>
      <dl className="home-metrics">
        {[
          [t("运行中"), live],
          [t("今日已回复"), sent],
          [t("待回复"), pending],
          [t("待核对"), uncertain],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="section-title">
        <h2>{t("微信会话")}</h2>
        <button onClick={() => open(7)}>
          <SlidersHorizontal />
          {t("管理会话")}
        </button>
      </div>
      {rooms.length ? (
        <div className="room-summary">
          {rooms.map((r) => (
            <button
              className="home-chat"
              key={r.id}
              onClick={() => {
                control("select", r.id);
                open(7);
              }}
            >
              <span className="home-avatar">
                {r.direct ? <UserRound /> : <Users />}
              </span>
              <div>
                <b>{r.name}</b>
                <small>
                  {r.model} · {r.voice ? t("语音回复") : t("文字回复")}
                </small>
              </div>
              <span>
                {r.uncertain
                  ? t("待核对") + " " + r.uncertain
                  : r.running
                    ? t("运行中")
                    : t("已暂停")}
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      ) : (
        <p className="empty-home">
          {t(
            "还没有选中的会话。选择微信好友或群聊并确认授权后，小回才会发送消息。",
          )}
        </p>
      )}
    </main>
  );
}
