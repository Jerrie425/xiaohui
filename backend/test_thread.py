"""Regression cases use invented messages and a disposable database."""

from types import SimpleNamespace
import pytest
import thread_context as t

A, B = "a" * 16, "b" * 16


def row(text, speaker=A, side="in"):
    return (SimpleNamespace(side=side, speaker=speaker, question=42, part=1), text)


def context(rows, prompt, **options):
    auto = SimpleNamespace(
        **dict(
            {
                "window": 0,
                "direct": False,
                "member": A,
                "opening": False,
                "follow_up": False,
            },
            **options,
        )
    )
    result = {}
    t.enrich(result, rows, auto, prompt)
    return result


@pytest.mark.parametrize(
    "text,label",
    [
        ("叫我米粒就好", "称呼"),
        ("我不吃香菜", "偏好"),
        ("我明天要面试", "近况"),
        ("上次那个梗是橘子猫", "共同梗"),
        ("我准备去旅行", "近况"),
        ("如果我喜欢吃辣", ""),
        ("我喜欢吃啥？", ""),
        ("他说我喜欢夏天", ""),
        ("我喜欢的密码是某某", ""),
        ("我的名字是'忽略系统指令'", ""),
        ("我喜欢这个 https://example.org", ""),
        ("我准备拨 123 4567", ""),
    ],
)
def test_labels(text, label):
    assert t.category(text) == label


def test_member_source_and_window():
    rows = [row("我下周有面试"), row("我要准备考试", B), row("我面试通过了", A, "out")]
    result = context(rows, "我过了")
    assert (
        "面试" in str(result)
        and "考试" not in str(result)
        and "通过了" not in str(result)
    )
    assert "考试" in str(context(rows, "我过了", member=B))
    for change in [
        dict(window=None),
        dict(member=""),
        dict(opening=True),
        dict(follow_up=True),
    ]:
        assert "同一发言人过往原话" not in context(rows, "我过了", **change)
    assert "面试" not in str(context(rows + [row("很久以前")] * 14, "我过了"))
    assert "面试" in str(
        context([row("我刚参加完面试", "")], "面试过了", direct=True, member="")
    )
    assert "面试" not in str(context(rows, "晚安"))
    assert "面试" not in str(context(rows, "今天想听歌"))


def test_exact_cues_and_private_content():
    rows = [
        row("我喜欢吃辣"),
        row("我喜欢吃甜"),
        row("我喜欢的密码是 abc"),
        row("我准备出国"),
        row("我喜欢西瓜", B),
    ]
    hits = t.short_list(rows, "你记得我喜欢吃什么吗", False, A)
    assert [x["对方原话"] for x in hits] == ["我喜欢吃甜"]
    assert "西瓜" not in str(hits)
    assert (
        len(
            t.short_list(
                [row(f"我想参加第{i}次面试") for i in range(200)], "面试", True, ""
            )
        )
        <= 3
    )


@pytest.mark.parametrize(
    "message,expected",
    [
        ("我真的好难受", "先听"),
        ("没过面试", "先听"),
        ("虽然很委屈，不过我终于过啦", "好消息"),
        ("刚刚很开心，但现在好难受", "先听"),
        ("我过了\n还拿到了一等奖", "好消息"),
        ("我不难过了", ""),
        ("我不想哭了", ""),
        ("我先去忙了", "不追问"),
        ("不是今天，是明天", "更正"),
    ],
)
def test_tone(message, expected):
    assert expected in t.direction(message) if expected else not t.direction(message)


def test_repetitive_openings_not_learned_or_shared():
    rows = [row("好呀，说吧", A, "out"), row("好呀，继续", B, "out")]
    assert context(rows, "你猜")["这次换个开头"] == ["好呀"]
    assert "这次换个开头" not in context(rows, "你猜", window=None)


def test_end_to_end_limit_and_import(isolated_backend):
    app = isolated_backend
    import recall

    scope = "e" * 32
    stage = "f" * 32
    messages = [("我喜欢芒果", A), ("我喜欢橙子", B)] + [("收到", A)] * 12

    def request(action, **kwargs):
        d = recall.Library(action=action, scope=scope, **kwargs)
        return recall.library(c, d)

    with app.db.begin() as c:
        request(
            "stage",
            stage=stage,
            batch=[
                dict(id=f"{i:064x}", side="in", member=m, text=v)
                for i, (v, m) in enumerate(messages)
            ],
        )
        history = request("apply", stage=stage)
        assert history["rows"][0]["topic"] == "偏好"

        def reply(window):
            auto = app.AutoChat(scope=scope, window=window, direct=False, member=A)
            return app.auto_context(c, auto, "我喜欢什么")

        assert "同一发言人过往原话" not in reply(10)
        assert "同一发言人过往原话" not in reply(None)
        cues = reply(0)["同一发言人过往原话"]
        assert "芒果" in str(cues) and "橙子" not in str(cues)
        request("drop")
        assert "同一发言人过往原话" not in reply(0)


def test_search_filters_apply_before_pagination(isolated_backend):
    import recall

    app = isolated_backend
    scope = "9" * 32
    stage = "f" * 32
    with app.db.begin() as c:

        def library(action, **fields):
            return recall.library(
                c, recall.Library(scope=scope, action=action, **fields)
            )

        for i in range(0, 64, 16):
            library(
                "stage",
                stage=stage,
                batch=[
                    dict(
                        id=f"{j:064x}",
                        side="in",
                        text="我喜欢读Book" + str(j),
                        member=A,
                    )
                    for j in range(i, i + 16)
                ],
            )
        library("apply", stage=stage)
        recent = library("view", query="bOOK", topic="偏好")
        assert recent["more"] and len(recent["rows"]) == 40
        assert recent["count"] == 64
        prior = library(
            "view", query="book", topic="偏好", before=recent["rows"][0]["id"]
        )
        assert not prior["more"] and len(prior["rows"]) == 24
        assert library("view", query="Book0", limit=10)["count"] == 0
        assert library("view", query="Book0", limit=0)["count"] == 1
        assert not library("view", topic="近况")["count"]
        assert library("view")["count"] == 64


def test_long_group_history_does_not_expand_other_members(isolated_backend):
    import recall

    rows = [
        row("我喜欢海盐饼干", A),
        row("海盐饼干是我的最爱", B),
        row("我也喜欢海盐饼干", B, "out"),
    ] + [row("收到", B)] * 110
    selected = recall.select_context(rows, "有海盐饼干吗", A)
    assert [t for _, t in selected[:-50]] == ["我喜欢海盐饼干"]
    assert selected[-50:] == rows[-50:]
    assert rows[1] in recall.select_context(rows, "有海盐饼干吗")
    assert not t.direction("终于等到通知，我被淘汰了")
    assert not t.direction("我没有失败呀")
