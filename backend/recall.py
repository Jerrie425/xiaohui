"""Local, per-session message history. No provider or WeChat I/O in this module."""

from difflib import SequenceMatcher
import thread_context
from typing import Literal
import re, secrets, hashlib
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert
from storage import Record, Field, memory_log as log, messages, json

Limit = Literal[10, 100, 1000, 0]


class TurnRef(Record):
    id: int = Field(gt=0)
    stamp: str = Field(pattern=r"^[a-f0-9]{64}$")
    member: str = Field(default="", pattern=r"^(?:[a-f0-9]{16})?$")
    split: bool = True


class Recall(Record):
    scope: str = Field(pattern=r"^[a-f0-9]{32}$")
    turns: list[TurnRef] = Field(default_factory=list, max_length=100)


class Historical(Record):
    id: str = Field(pattern=r"^[a-f0-9]{64}$")
    text: str = Field(min_length=1, max_length=8000)
    side: Literal["in", "out"]
    member: str = Field(default="", pattern=r"^(?:[a-f0-9]{16})?$")


class Library(Recall):
    action: Literal["sync", "drop", "stage", "apply", "view"] = "sync"
    batch: list[Historical] = Field(default_factory=list, max_length=16)
    stage: str = Field(default="", pattern=r"^(?:[a-f0-9]{32})?$")
    before: int = Field(default=0, ge=0)
    limit: Limit = 100
    query: str = Field(default="", max_length=100)
    topic: Literal["", "称呼", "偏好", "共同梗", "近况"] = ""


def stamp(scope, cid, text, answer, member):
    raw = json.dumps([scope, cid, text, answer, member], ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()


def parts(text, split):
    lines = [x.strip() for x in text.splitlines() if x.strip()]
    if not split:
        return [" ".join(lines)]
    return lines[:3] + ([" ".join(lines[3:])] if len(lines) > 3 else [])


def add(c, scope, items):
    if items:
        c.execute(
            insert(log).on_conflict_do_nothing(index_elements=["scope", "key"]),
            [dict(scope=scope, **x) for x in items],
        )


def commit(c, data):
    for ref in sorted(data.turns, key=lambda r: r.id):
        pair = c.execute(
            select(messages)
            .where(messages.c.conversation_id == ref.id)
            .order_by(messages.c.id)
            .limit(2)
        ).all()
        if len(pair) != 2 or [m.role for m in pair] != ["user", "assistant"]:
            continue
        q, a = pair
        if not secrets.compare_digest(
            ref.stamp, stamp(data.scope, ref.id, q.content, a.content, ref.member)
        ):
            continue
        rows = []
        for i in range(len(parts(a.content, ref.split)) + 1):
            rows.append(
                dict(
                    key=f"auto-{ref.id}-{i}",
                    side="in" if not i else "out",
                    speaker=ref.member,
                    question=q.id,
                    answer=a.id,
                    proof=ref.stamp,
                    part=i if ref.split or not i else -1,
                )
            )
        add(c, data.scope, rows)


def read(c, scope, n=0):
    q = messages.alias("q")
    a = messages.alias("a")
    stmt = (
        select(
            log,
            q.c.content.label("received"),
            a.c.content.label("sent"),
            q.c.conversation_id.label("cid"),
            q.c.created_at.label("when"),
        )
        .outerjoin(q, log.c.question == q.c.id)
        .outerjoin(a, log.c.answer == a.c.id)
        .where(log.c.scope == scope)
        .order_by(log.c.id.desc())
    )

    out = []
    for r in c.execute(stmt):
        text = r.body
        if r.question is not None:
            if (
                not r.received
                or not r.sent
                or not secrets.compare_digest(
                    stamp(scope, r.cid, r.received, r.sent, r.speaker), r.proof
                )
            ):
                continue
            text = (
                r.received
                if not r.part
                else parts(r.sent, r.part > 0)[max(0, r.part - 1)]
            )
        out.append((r, text))
        if n and len(out) == n:
            break
    return out[::-1]


def drop(c, scope):
    c.execute(log.delete().where(log.c.scope == scope))


def stage_scope(d):
    if not d.stage:
        raise ValueError("missing import ID")
    return "staged-" + d.scope + "-" + d.stage


def merge(c, d):
    temp = stage_scope(d)
    new = read(c, temp)
    if not new:
        raise ValueError("empty import")
    old = read(c, d.scope)

    # Newest-to-oldest alignment preserves repeated messages and prefers verified
    # records over copies from the UI. Stable IDs handle overlapping imports.
    def sig(row):
        return row[0].side, row[1].strip()

    old.reverse()
    new.reverse()
    matches = SequenceMatcher(
        None, [sig(x) for x in old], [sig(x) for x in new], autojunk=True
    )
    result = []
    i = j = 0
    for m in matches.get_matching_blocks():
        result.extend(new[j : m.b])
        result.extend(old[i : m.a])
        result.extend(old[m.a : m.a + m.size])
        i = m.a + m.size
        j = m.b + m.size
    drop(c, d.scope)
    add(
        c,
        d.scope,
        [
            {
                k: getattr(r, k)
                for k in (
                    "key",
                    "side",
                    "body",
                    "speaker",
                    "question",
                    "answer",
                    "part",
                    "proof",
                )
            }
            for r, _ in reversed(result)
        ],
    )
    drop(c, temp)


SENSITIVE = re.compile(
    r"验证码|动态口令|密码|sk-[a-z0-9_-]{16,}|BEGIN .*PRIVATE KEY|\d{11,}", re.I
)


def library(c, d):
    if d.action == "drop":
        drop(c, stage_scope(d) if d.stage else d.scope)
        return dict(count=0, rows=[])
    if d.action == "stage":
        add(
            c,
            stage_scope(d),
            [
                dict(key=x.id, body=x.text, side=x.side, speaker=x.member)
                for x in d.batch
                if x.text.strip() and not SENSITIVE.search(x.text)
            ],
        )
        return dict(count=0, rows=[])
    if d.action == "sync":
        commit(c, d)
    if d.action == "apply":
        merge(c, d)
    rows = read(c, d.scope, d.limit)
    # Match inside the chosen window, before pagination, and only on a view.
    if d.action == "view" and (d.query.strip() or d.topic):
        needle = d.query.strip().casefold()
        rows = [
            (r, text)
            for r, text in rows
            if needle in text.casefold()
            and (
                not d.topic
                or (r.side == "in" and thread_context.category(text) == d.topic)
            )
        ]
    page = [x for x in rows if not d.before or x[0].id < d.before]
    return dict(
        count=len(rows),
        more=len(page) > 40,
        rows=[
            dict(
                id=r.id,
                side=r.side,
                text=text,
                original=r.question is None,
                **(
                    {"topic": topic}
                    if r.side == "in" and (topic := thread_context.category(text))
                    else {}
                ),
                **({"member": r.speaker} if r.speaker and r.side == "in" else {}),
            )
            for r, text in page[-40:]
        ],
    )


def terms(value):
    words = re.findall(r"[a-z0-9]{2,}|[\u3400-\u9fff]+", value.lower())
    return {
        term
        for word in words
        for term in (
            [word]
            if word.isascii()
            else [word[i : i + 2] for i in range(len(word) - 1)]
        )
    }


def select_context(rows, prompt, member=""):
    if len(rows) <= 100:
        return rows
    chosen = set(range(len(rows) - 50, len(rows)))
    keys = terms(prompt[:400])
    ranked = []
    if keys:
        for i, (source, text) in enumerate(rows[:-50]):
            if member and (source.side != "in" or source.speaker != member):
                continue
            score = len(keys & terms(text[:2000]))
            if score:
                ranked.append((score, i))
    for _, i in sorted(ranked, reverse=True)[:15]:
        if not member:
            chosen.update(range(max(0, i - 1), min(len(rows), i + 2)))
            continue
        # Keep only confirmed answers to this member's older matching turn.
        chosen.add(i)
        question = rows[i][0].question
        if question is not None:
            for j in range(i + 1, min(len(rows), i + 4)):
                if rows[j][0].question != question or rows[j][0].side != "out":
                    break
                chosen.add(j)
    return [rows[i] for i in sorted(chosen)]


def context(c, auto, prompt, author, history=None):
    rows = select_context(
        read(c, auto.scope, auto.window) if history is None else history,
        prompt,
        "" if auto.direct else auto.member,
    )
    records = []
    for i, (r, text) in enumerate(rows):
        recent = i >= len(rows) - 16
        if r.question is None:
            records.append(
                dict(
                    发言人="本人" if r.side == "out" else author(r.speaker),
                    微信原文=text[: 360 if recent else 120],
                )
            )
        elif r.side == "in":
            records.append(
                dict(
                    时间=r.when[:16].replace("T", " "),
                    发言人=author(r.speaker),
                    来信=text[: 360 if recent else 120],
                )
            )
        else:
            if not i or rows[i - 1][0].question != r.question:
                records.append(dict(发言人="本人"))
            record = records[-1]
            record["我的回复"] = ((record.get("我的回复", "") + "\n" + text).strip())[
                : 900 if recent else 120
            ]
    return records
