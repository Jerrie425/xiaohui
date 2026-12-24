import { paceOf, type Pace } from "./turn";
import { clearLearning, validNotes, type Note } from "./learning";
import { groupRule, defaultGroup, type GroupRule } from "./participation";
import type { Research } from "./references";
// Memory keeps pointers, never a second transcript. The backend checks each
// pointer against the original two rows before putting it into model context.
export type Ref = {
  id: number;
  stamp: string;
  member: string;
  split?: boolean;
};
export type Memory = { scope: string; turns: Ref[]; count: number };
export type Limit = 10 | 100 | 1000 | 0;
export type Policy = {
  focus?: "mix" | "care" | "share";
  topicOnly?: boolean;
  quiet?: number;
  daily: boolean;
  time: string;
  idle: boolean;
  minutes: number;
};
export const defaults: Policy = {
  daily: false,
  time: "12:30",
  idle: false,
  minutes: 120,
};
export type Correction = { incoming: string; reply: string };
export type SpeechMode = "text" | "always";
// Only opaque local identifiers cross the native bridge. Never use a file path.
export const VOICE = "qingyu" as const;
export type VoiceProfile = {
  id: string;
  name: string;
  mode: "quick" | "tune";
  usable: boolean;
  seconds: number;
  clips: number;
  created: number;
  metrics?: {
    parameters: number;
    steps: number;
    bestStep: number;
    baseline: number;
    validation: number;
  };
};
export type Preferences = {
  group: GroupRule;
  pace: Pace;
  learn: boolean;
  notes: Note[];
  speaker: string;
  speakerName: string;
  guide: string;
  corrections: Correction[];
  listen: boolean;
  pictures: boolean;
  speech: SpeechMode;
  online: boolean;
  relationship: string;
  split: boolean;
  policy: Policy;
  memory: Memory;
  examples: string;
  enabled: boolean;
  limit: Limit;
};
export type Session = Preferences & {
  switching?: boolean;
  key: string;
  hello: boolean;
  onResearch: (data: Research) => void;
  onEvent: (text: string) => void;
  direct: boolean;
  onChange: (n: number) => void;
};
export type Preview = {
  id: number;
  side: "in" | "out";
  text: string;
  original: boolean;
  topic?: string;
  member?: string;
};
export type Library = { rows: Preview[]; count: number; more: boolean };
export type LibraryRequest = (data: object) => Promise<Library>;
export const preset = "";
const prefix = "xiaohui.voice.v1.";
export function empty(): Memory {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return {
    scope: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
    turns: [],
    count: 0,
  };
}
export function readPreferences(key: string): Preferences {
  const fallback = {
    memory: empty(),
    group: defaultGroup,
    pace: "natural" as Pace,
    learn: false,
    notes: [] as Note[],
    speaker: VOICE as string,
    speakerName: "清语",
    guide: "",
    corrections: [] as Correction[],
    listen: true,
    pictures: false,
    speech: "text" as SpeechMode,
    examples: preset,
    online: false,
    enabled: true,
    limit: 100 as Limit,
    relationship: "熟人",
    split: true,
    policy: defaults,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + key) || "null");
    if (
      !saved ||
      !Array.isArray(saved.memory?.turns) ||
      !/^[a-f0-9]{32}$/.test(saved.memory.scope)
    )
      return fallback;
    return {
      group: groupRule(saved.group),
      pace: paceOf(saved.pace),
      learn: saved.learn === true,
      notes: validNotes(saved.notes),
      // A removed custom voice must never silently become another voice.
      speaker:
        saved.speaker == null || saved.speaker === VOICE
          ? VOICE
          : typeof saved.speaker === "string" &&
              /^v_[0-9a-f]{32}$/.test(saved.speaker)
            ? saved.speaker
            : "unavailable",
      speakerName:
        saved.speaker == null || saved.speaker === VOICE
          ? "清语"
          : typeof saved.speakerName === "string"
            ? saved.speakerName.slice(0, 64)
            : "已移除的音色",
      guide: typeof saved.guide === "string" ? saved.guide.slice(0, 160) : "",
      listen: saved.listen !== false,
      pictures: saved.pictures === true,
      speech: saved.speech === "always" ? "always" : "text",
      corrections: Array.isArray(saved.corrections)
        ? saved.corrections
            .filter(
              (x: Correction) =>
                typeof x?.incoming === "string" && typeof x.reply === "string",
            )
            .slice(-30)
        : [],
      online: saved.online === true,
      relationship: saved.relationship || "熟人",
      split: saved.split !== false,
      policy: {
        ...defaults,
        ...saved.policy,
        focus:
          saved.policy?.focus === "share" || saved.policy?.focus === "care"
            ? saved.policy.focus
            : "mix",
        topicOnly: saved.policy?.topicOnly !== false,
      },
      examples:
        typeof saved.examples === "string"
          ? saved.examples.slice(0, 480)
          : preset,
      enabled: saved.enabled !== false,
      limit: [0, 10, 100, 1000].includes(saved.limit) ? saved.limit : 100,
      memory: {
        scope: saved.memory.scope,
        count: saved.memory.count || 0,
        turns: saved.memory.turns.slice(-100),
      },
    };
  } catch {
    return fallback;
  }
}
export function persist(key: string, p: Preferences) {
  localStorage.setItem(
    prefix + key,
    JSON.stringify({
      group: p.group,
      pace: paceOf(p.pace),
      learn: p.learn,
      notes: validNotes(p.notes),
      online: p.online,
      listen: p.listen,
      pictures: p.pictures,
      speaker: p.speaker,
      speakerName: p.speakerName,
      guide: p.guide,
      speech: p.speech,
      corrections: p.corrections,
      relationship: p.relationship,
      split: p.split,
      policy: p.policy,
      memory: p.memory,
      examples: p.examples,
      enabled: p.enabled,
      limit: p.limit,
    }),
  );
}
export function forgetAll() {
  clearLearning();
  for (const k of Object.keys(localStorage))
    if (k.startsWith(prefix)) localStorage.removeItem(k);
}
export async function remember(s: Session, ref: Ref, library: LibraryRequest) {
  if (!s.enabled || !ref.stamp || s.memory.turns.some((t) => t.id === ref.id))
    return;
  // A late acknowledgement must not resurrect cleared memory.
  if (readPreferences(s.key).memory.scope !== s.memory.scope) return;
  s.memory.turns = [...s.memory.turns, ref]
    .sort((a, b) => a.id - b.id)
    .slice(-100);
  persist(s.key, s);
  try {
    const result = await library({
      action: "sync",
      scope: s.memory.scope,
      turns: s.memory.turns,
      limit: 0,
    });
    if (readPreferences(s.key).memory.scope !== s.memory.scope) return;
    s.memory.turns = [];
    s.memory.count = result.count;
    persist(s.key, s);
    s.onChange(result.count);
  } catch {
    s.onEvent("已确认发送。记忆暂未保存，下次连接会重试");
  }
}
