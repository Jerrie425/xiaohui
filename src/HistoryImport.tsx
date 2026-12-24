import { tr, statusText, useLanguage } from "./locale";
import { useEffect, useRef, useState } from "react";
import { wx, credential } from "./delivery";
import { empty, type LibraryRequest, type Library, type Limit } from "./memory";

type Item = { id: string; side: "in" | "out"; text: string; member?: string };
type Page = { page: string; items: Item[] };

export function HistoryImport({
  pin,
  direct,
  scope,
  limit,
  library,
  busy,
  lock,
  accept,
}: {
  pin: string;
  direct: boolean;
  scope: string;
  limit: Limit;
  library: LibraryRequest;
  busy: boolean;
  lock: (value: boolean) => void;
  accept: (result: Library) => void;
}) {
  const cancelled = useRef(false);
  const [rows, setRows] = useState<Item[]>([]),
    [progress, setProgress] = useState(""),
    [reading, setReading] = useState(false),
    [avatars, setAvatars] = useState(false),
    [shown, show] = useState(30);
  useEffect(
    () => () => {
      cancelled.current = true;
    },
    [],
  );
  async function read() {
    if (busy) return;
    cancelled.current = false;
    setReading(true);
    lock(true);
    setRows([]);
    show(30);
    setProgress("正在读取微信窗口…");
    const seen = new Set<string>(),
      pages = new Map<string, number>(),
      items: Item[] = [];
    try {
      for (let i = 0; !cancelled.current; i++) {
        const result = await wx<Page>("history", {
          pin,
          avatars: avatars ? "yes" : "no",
          move: i ? "older" : "start",
          remaining: String(limit ? limit - items.length : 0),
        });
        if (cancelled.current) break;
        const visits = (pages.get(result.page) || 0) + 1;
        pages.set(result.page, visits);
        if (visits >= 3) break;
        for (const row of result.items.slice().reverse()) {
          if (
            seen.has(row.id) ||
            !["in", "out"].includes(row.side) ||
            !row.text.trim() ||
            credential.test(row.text) ||
            /验证码|动态口令|密码|\d{11,}/.test(row.text)
          )
            continue;
          seen.add(row.id);
          items.push(row);
          if (limit && items.length >= limit) break;
        }
        setProgress("已读 " + items.length + " 条 · 第 " + (i + 1) + " 页");
        if (limit && items.length >= limit) break;
      }
      if (cancelled.current) setProgress("已取消，未保存");
      else {
        setRows(items.reverse());
        setProgress(
          items.length
            ? "本机预览 " +
                items.length +
                " 条" +
                (limit === items.length ? "" : " · 微信没有显示更多可识别文字")
            : "微信没有显示可识别的文字",
        );
      }
    } catch (e) {
      setProgress("读取中断，未保存。" + String(e));
    } finally {
      try {
        await wx("history", { pin, move: "finish" });
      } catch {
        setProgress("请检查微信窗口，未保存");
        setRows([]);
      }
      setReading(false);
      lock(false);
    }
  }
  async function save() {
    if (!rows.length || busy) return;
    lock(true);
    const stage = empty().scope;
    try {
      for (let i = 0; i < rows.length; i += 12) {
        setProgress(
          "正在本机保存 " +
            Math.min(i + 12, rows.length) +
            " / " +
            rows.length +
            " 条",
        );
        await library({
          action: "stage",
          scope,
          stage,
          batch: rows.slice(i, i + 12),
        });
      }
      const result = await library({ action: "apply", scope, stage, limit: 0 });
      accept(result);
      setRows([]);
      setProgress("已合并到本会话，共 " + result.count + " 条");
    } catch (e) {
      await library({ action: "drop", scope, stage }).catch(() => {});
      setProgress("保存失败，请重试。" + String(e));
    } finally {
      lock(false);
    }
  }
  const language = useLanguage();
  return (
    <details className="historyImport">
      <summary>{tr("读取微信旧消息")}</summary>
      <small>
        {tr("会在微信里向上翻页，读取")}
        {limit
          ? tr("最近 ") + limit + (language === "en" ? "" : tr(" 条"))
          : tr("全部可加载的")}
        {tr(
          "文字。会跳过附件、方向不明和部分敏感内容，可能漏读或误判。请排除不想让模型看到的消息。先在本机预览，确认加入并授权开启后才会用于回复。",
        )}
      </small>
      {!direct && !rows.length && (
        <label className="consent">
          <input
            disabled={busy}
            type="checkbox"
            checked={avatars}
            onChange={(e) => setAvatars(e.target.checked)}
          />
          {tr(
            "辅助识别群聊长消息（需屏幕录制权限，仅本机判断头像位置，不保存截图）",
          )}
        </label>
      )}
      <div className="line">
        {reading ? (
          <button
            onClick={() => {
              cancelled.current = true;
            }}
          >
            {tr("取消读取")}
          </button>
        ) : !rows.length ? (
          <button disabled={busy} onClick={read}>
            {tr("开始本机预览")}
          </button>
        ) : null}
        <span role="status">{statusText(progress)}</span>
      </div>
      {!reading && !!rows.length && (
        <>
          <div className="archive">
            {shown < rows.length && (
              <button onClick={() => show(shown + 50)}>
                {tr("显示更早消息")}
              </button>
            )}
            {rows.slice(-shown).map((r) => (
              <p key={r.id}>
                <b>{r.side === "out" ? tr("我") : tr("对方")}</b>
                <button
                  className="omit"
                  disabled={busy}
                  onClick={() => {
                    const keep = rows.filter((item) => item.id !== r.id);
                    setRows(keep);
                    setProgress(
                      keep.length
                        ? "本机预览 " + keep.length + " 条"
                        : "已放弃预览",
                    );
                  }}
                >
                  {tr("排除")}
                </button>
                {r.text}
              </p>
            ))}
          </div>
          <div className="line">
            <button className="primary" disabled={busy} onClick={save}>
              {tr("加入本会话记忆")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setRows([]);
                setProgress("");
              }}
            >
              {tr("放弃预览")}
            </button>
          </div>
        </>
      )}
    </details>
  );
}
