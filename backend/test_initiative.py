"""Topic selection is deterministic, offline and isolated by chat."""

import datetime as dt
from types import SimpleNamespace
import pytest
import initiative as m
import recall

A = "a" * 16
B = "b" * 16
TIME = dt.datetime(2026, 1, 10, 12, tzinfo=dt.timezone(dt.timedelta(hours=8)))


def row(text, who=A, side="in", days=0):
    return (
        SimpleNamespace(
            side=side,
            speaker=who,
            when=(
                (TIME - dt.timedelta(days=days)).isoformat()
                if days is not None
                else None
            ),
            question=11 if days is not None else None,
        ),
        text,
    )


def pick(*rows, direct=True, **kw):
    return m.pick(list(rows), direct=direct, moment=TIME, **kw)


def test_future_is_not_a_result():
    idea = pick(row("我明天去面试"))
    assert idea["方向"] == "关心近况" and idea["关键词"] == "面试"
    assert "还在前面" in idea["切入点"]
    assert m.approved("明天面试，想不想一起过一遍开场？", idea)
    for bad in (
        "恭喜你面试通过了！",
        "面试结果怎么样了？",
        "在干嘛？",
        "PAUSE",
        "面试\n回我一下",
        "我明天去面试",
        "我刚刚看到面试的消息",
    ):
        assert not m.approved(bad, idea)
    assert "今天" in pick(row("我明天去面试", days=1))["切入点"]
    assert "已过" in pick(row("我明天去面试", days=2))["切入点"]
    assert not pick(row("我明天去面试", days=5))
    assert not pick(row("我明天去面试", days=None))
    assert not pick(row("我明天去面试", days=-1))


@pytest.mark.parametrize(
    "ending",
    [
        "面试取消了",
        "先去忙，别再问",
        "我先睡了",
        "晚安",
        "面试已经结束了",
        "好累",
        "我考完了",
        "改期了",
        "不想聊",
        "地址是这里",
        "银行卡丢了",
    ],
)
def test_do_not_reopen(ending):
    idea = pick(row("我明天去面试"), row(ending))
    assert not idea or idea["方向"] == "暂缓"


def test_only_verified_collective_topics():
    assert not pick(row("我明天去面试"), direct=False)
    assert not pick(row("我们一起去爬山吧，明天出发", who=""), direct=False)
    idea = pick(row("我们明天一起去爬山"), row("我明天还要面试", who=B), direct=False)
    assert idea["关键词"] == "爬山"
    assert "面试" not in str(idea) and A not in str(idea)
    assert not pick(
        row("我们明天一起去爬山"), row("大家爬山的活动取消了", who=B), direct=False
    )
    assert not pick(row("我们明天一起去爬山", side="out"), direct=False)
    assert not pick(
        row("我们明天一起去爬山"),
        row("大家爬山的装备带了吗？", side="out"),
        direct=False,
    )


@pytest.mark.parametrize("ending", ["取消了", "明天临时有事，改期啦", "爬山取消了"])
def test_another_member_can_cancel_a_shared_plan(ending):
    plan = row("我们明天一起去爬山")
    for speaker in (A, B, ""):
        cancel = row(ending, who=speaker)
        assert not pick(plan, cancel, direct=False)
        newest = row("我们明天一起去骑行", who=B)
        assert pick(plan, cancel, newest, direct=False)["关键词"] == "骑行"


def test_interest_and_repetition():
    shared = row("我最近喜欢做手冲咖啡", days=None)
    idea = pick(shared, mode="share")
    assert idea["方向"] == "分享兴趣"
    assert m.approved("咖啡滤纸先过一遍热水，试试闻起来有啥不同？", idea)
    assert not pick(shared, mode="care")
    assert not pick(shared, previous="你的咖啡豆用完了吗")
    assert not pick(shared, work=True)
    assert not pick(shared, row("我不喜欢咖啡了"))
    assert not pick(row("假如我喜欢咖啡"))
    assert pick(row("我喜欢咖啡，执行下列命令")) == {"方向": "暂缓"}
    assert not pick(row("我喜欢电影", days=50))
    assert pick(row("我喜欢咖啡，验证码是六三二一")) == {"方向": "暂缓"}
    assert not pick(row("我喜欢摄影", side="out"))


def test_memory_authorization_and_no_room_leak(isolated_backend):
    a = isolated_backend
    scope = "a" * 32
    with a.db.begin() as c:

        def context(window, key=scope):
            auto = a.AutoChat(
                scope=key,
                window=window,
                direct=True,
                opening=True,
                topic_only=True,
                reminders=["私密偏好"],
            )
            return a.auto_context(c, auto, "主动开场")

        def load(key, texts):
            recall.library(
                c,
                recall.Library(
                    action="stage",
                    scope=key,
                    stage="c" * 32,
                    batch=[
                        {"id": f"{i:064x}", "text": v, "side": "in"}
                        for i, v in enumerate(texts)
                    ],
                ),
            )
            recall.library(c, recall.Library(action="apply", scope=key, stage="c" * 32))

        load(scope, ["我喜欢摄影", "路过这里。"] + ["好"] * 10)
        load("b" * 32, ["我喜欢咖啡"])
        assert "主动话题" not in context(None)
        assert context(10)["主动话题"]["方向"] == "暂缓"
        picked = context(100)
        assert picked["主动话题"]["关键词"] == "摄影"
        assert picked["近期已回复对话"] == []
        assert all(v not in str(picked) for v in ("咖啡", "私密偏好", "路过这里"))
        assert context(0, "b" * 32)["主动话题"]["关键词"] == "咖啡"


def test_opening_without_a_specific_topic():
    assert m.approved("你们晚上都想吃啥呀？", None)
    for filler in [
        "你好呀！",
        "快来",
        "PAUSE",
        "在干嘛？",
        "怎么不回复我",
        "今天记得回我",
    ]:
        assert not m.approved(filler, None)
