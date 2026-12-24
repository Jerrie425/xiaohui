import type { Policy } from "./memory";
export type Activity = {
  daily?: string;
  idle?: string;
  waiting?: boolean;
  last?: number;
};
export type Action = "hello" | "daily" | "idle";
export function day(d: Date) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
export function due(
  d: Date,
  policy: Policy,
  state: Activity,
  hello: boolean,
  repliedAt: number,
): Action | undefined {
  if (state.waiting) return;
  if (hello) return "hello";
  const h = d.getHours();
  if (h < 9 || h >= 22) return;
  const elapsed = d.getTime() - Math.max(repliedAt, state.last || 0);
  const clock =
    String(h).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  if (
    policy.daily &&
    state.daily !== day(d) &&
    clock === policy.time &&
    elapsed >= 600000
  )
    return "daily";
  if (
    policy.idle &&
    repliedAt &&
    state.idle !== day(d) &&
    elapsed >= policy.minutes * 60000 &&
    elapsed < 86400000
  )
    return "idle";
}
export function reserve(d: Date, state: Activity, action: Action): Activity {
  return {
    ...state,
    [action === "idle" ? "idle" : "daily"]: day(d),
    last: d.getTime(),
    waiting: true,
  };
}

// When the sender ends this conversation, let them reopen it. The next
// incoming turn may start its own quiet timer. Daily settings are unchanged.
export function pauseFollowUp(message: string) {
  return /不想(?:再)?(?:说话|聊|讲)|想静静|先别问|别问了|别打扰|让我静一静|(?:先去忙|先不说了|我先睡了|先不聊了|晚安|拜拜|回头聊|下次聊|明天见)[吧啦呀啊了哦呗！!。～~\s]*$/u.test(
    message,
  );
}
