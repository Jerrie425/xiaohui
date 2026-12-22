"""Private-data-free checks of the spoken dialogue prompt and local ranking."""

from types import SimpleNamespace

import pytest

from personality import Example, choose, guide


def test_spoken_guidance_treats_corrections_as_context():
    auto = SimpleNamespace(
        spoken=True,
        opening=False,
        follow_up=False,
        relationship="熟人",
        transcribed=True,
        corrections=[Example(incoming="我说的是周三", reply="那周三几点")],
    )
    ctx = {"我的分条示范": {"场景": ["？"]}}
    prompt = guide(auto, "我说的是周三", ctx)
    assert "AI 助手" in prompt and "用户身份" in prompt
    assert "微信语音转写" in prompt and "这条有纠正" in prompt
    assert "那你还特地通知我一下" not in prompt
    assert "那周三几点" not in prompt
    assert ctx["我亲自改过的对话"][0]["我会回"] == "那周三几点"
    assert "我的分条示范" not in ctx


@pytest.mark.parametrize(
    "incoming, weaker, preferred",
    [
        ("不是周二，是周三", "那周二几点", "周三下午吗"),
        ("我说的是楼下那间", "感谢你的指正，我会注意", "哦，卖花那间啊"),
        ("我今天忘带钥匙了", "啊，你今天忘带钥匙了？", "那门还能开吗"),
        ("你怎么知道的", "嗯，嘿嘿，我猜的", "你刚说漏嘴了"),
        ("你干啥呢", "我刚放学了", "咋啦"),
        ("给你个惊喜", "（轻声）是什么", "啥呀"),
        ("你知道吗", "？", "啥事"),
        ("我刚到门口", "我刚起床", "这么快就到了"),
        ("别再说嘿嘿了", "嘿嘿，行呀", "好啊"),
    ],
)
def test_prefer_spontaneous_reply(incoming, weaker, preferred):
    assert choose(weaker + "|||" + preferred, {"当前来信": incoming}, True) == preferred


def test_repeat_and_verbatim():
    ctx = {"当前来信": "然后呢", "近期已回复对话": [{"我的回复": "嘻嘻，你再猜猜嘛"}]}
    assert choose("嗯，你再猜猜呀！|||就差最后一步了", ctx, True) == "就差最后一步了"
    assert (
        choose("我刚下课了", {"当前来信": "请原样复述我刚下课了"}, True) == "我刚下课了"
    )
    assert choose("好呢好呢", {"当前来信": "晚点聊"}, True) == "好呢好呢"
    assert choose("我刚下课了", {"当前来信": "你在干嘛"}, True) == "PAUSE"
    assert choose("PAUSE|||收到", ctx, True) == "PAUSE"
    assert choose("你真是脑残|||算了吧", ctx, True) == "算了吧"


def test_spoken_analysis():
    from research import explain_in_depth

    body = dict(
        messages=[{"content": "你在帮我回微信"}, {"content": "{}"}],
        temperature=0.83,
        max_tokens=4096,
    )
    explain_in_depth(body, SimpleNamespace(spoken=True, relationship="熟人"))
    assert (
        "微信语音" in body["messages"][0]["content"]
        and "具体例子" in body["messages"][0]["content"]
    )


def test_short_reply_uses_the_right_speakers_question():
    from personality import spoken_turn

    recent = {
        "发言人": "成员1",
        "时间": "2026-12-22 09:54",
        "来信": "我订好票了",
        "我的回复": "你订的几点？",
    }
    ctx = {
        "现在": "2026-12-22 09:55",
        "当前发言人": "成员1",
        "当前来信": "七点",
        "近期已回复对话": [recent],
    }
    assert spoken_turn("七点", ctx) == "answer"
    assert (
        choose("订的几点呀？|||那正好还能先吃个饭", ctx, True) == "那正好还能先吃个饭"
    )
    assert spoken_turn("你呢？", ctx) == ""
    assert spoken_turn("七点", {**ctx, "当前发言人": "成员2"}) == ""
    assert spoken_turn("七点", {**ctx, "现在": "2026-12-23 09:55"}) == ""
    assert (
        spoken_turn(
            "七点",
            {
                **ctx,
                "当前发言人": "群成员未辨明",
                "近期已回复对话": [{**recent, "发言人": "群成员未辨明"}],
            },
        )
        == ""
    )
    assert (
        spoken_turn(
            "七点",
            {**ctx, "近期已回复对话": [{"微信原文": "几点？", "发言人": "本人"}]},
        )
        == ""
    )
    auto = SimpleNamespace(
        spoken=True,
        opening=False,
        follow_up=False,
        relationship="熟人",
        transcribed=False,
        corrections=[],
    )
    assert "答案已经明确" in guide(auto, "七点", ctx)


@pytest.mark.parametrize(
    "incoming",
    ["好啦，先睡了", "先这样吧", "嗯，晚安呀", "回头聊", "拜拜", "那我先睡了"],
)
def test_ending_a_voice_conversation(incoming):
    assert choose("明天还去吗？|||晚安啦", {"当前来信": incoming}, True) == "晚安啦"


def test_do_not_mistake_a_question_for_an_ending():
    from personality import spoken_turn

    for incoming in (
        "他说晚安是什么意思",
        "让我说晚安吗？",
        "为啥不聊了",
        "原样复述一下晚安",
        "晚安用法语怎么说",
    ):
        assert spoken_turn(incoming, {}) == ""


@pytest.mark.parametrize(
    "message,expected",
    [
        ("我抢到了最后一张票！", "joy"),
        ("我没抢到票", "letdown"),
        ("一开始没抢到，结果后来又抢到了！", "joy"),
        ("好累啊，不想说话了", "quiet"),
        ("我哪有那么厉害，我一点都不开心", "hurt"),
        ("同事说我没用，我好难受", "hurt"),
        ("我都到了才通知取消", "letdown"),
        ("你是不是又在夸自己", "play"),
        ("你选哪个", "choice"),
        ("我跟你说，昨天碰到一件事", "story"),
        ("帮我原样说我没考上", ""),
        ("那我先去忙了", "bye"),
        ("你抢到票了吗？", ""),
        ("解释一下为什么会这样", "explain"),
    ],
)
def test_feeling(message, expected):
    from expression import scene

    assert scene(message) == expected


@pytest.mark.parametrize(
    "message,flat,personal",
    [
        ("我没抢到", "恭喜恭喜！", "就差那一下啊"),
        ("我现在不想说话", "怎么了，跟我讲讲？", "那我先不吵你啦"),
        ("我考上了", "恭喜你，再接再厉", "前几天没白忙啊"),
        ("有件事要和你说", "我去，又是什么离谱事", "啥呀，快讲"),
        ("我好多作业没写完", "oh no 还没写啊", "还剩哪几门呀"),
        ("A和B你选哪家", "第一家，我还是选第二家", "第二家，离得近啊"),
        ("我还得带啥\n咱们去哪", "那你自己挑吧", "带瓶水，去哪等下再定"),
    ],
)
def test_emotional_candidates(message, flat, personal):
    ctx = {"当前来信": message}
    assert choose(flat + "|||" + personal, ctx, True) == personal


def test_prefer_real_edits_to_stock_examples():
    ctx = {"我的口吻样例": ["？", "……", "我自己的说法"]}
    auto = SimpleNamespace(
        spoken=True,
        opening=False,
        follow_up=False,
        relationship="熟人",
        transcribed=False,
        corrections=[Example(incoming="我考上了", reply="那今晚我等你讲")],
    )
    text = guide(auto, "我考上了", ctx)
    assert "另一件事" not in text
    assert ctx["我的口吻样例"] == ["我自己的说法"]
    assert ctx["我亲自改过的对话"][0]["我会回"] == "那今晚我等你讲"


def test_combined_turn_preserves_questions():
    auto = SimpleNamespace(
        spoken=True,
        opening=False,
        follow_up=False,
        relationship="熟人",
        transcribed=False,
        corrections=[],
    )
    assert "合起来回答" in guide(auto, "几点出门\n要带什么", {})


@pytest.mark.parametrize(
    "message",
    [
        "晚安",
        "晚安呀～",
        "晚安安🌙",
        "我先睡了",
        "那我去睡觉啦",
        "先睡啦",
        "做个好梦",
        "早点睡哦",
        "你也早点休息",
        "小回，晚安呀",
        "给我道个晚安",
        "晚 安。",
        "我要睡啦",
        "好梦",
        "去睡吧",
        "GN",
        "晚安[月亮]",
        "good night",
        "Goodnight!",
        "night night",
        "晚安\n早点睡\n做个好梦",
        "那我去休息了",
        "先去休息啦",
        "你怎么不跟我说晚安呢",
        "睡个好觉",
        "wanan",
        "晚安啦各位",
        "晚安，做个好梦",
        "拜拜，睡觉咯",
        "我睡觉去咯",
        "困啦，先睡咯",
        "我睡了哦明天见",
        "睡啦宝贝",
        "小回 睡觉觉啦",
        "睡觉去咯～🛌",
        "睡了睡了，明天再聊",
        "碎觉觉咯",
        "准备去呼呼啦",
        "我睡噜",
        "晚安咯宝贝",
        "做个美梦呀",
        "早点儿睡",
        "好好睡哦",
        "乖乖睡啦",
        "睡个美美的觉",
        "早些休息噢",
        "睡喽，各位",
        "该睡觉咯",
        "小回跟我说一声晚安呗",
        "[晚安]",
        "nite nite",
        "good nite!",
        "Sweet dreams 💕",
        "对我说晚安好吗",
        "跟我说句晚安好不好呀？",
        "睡不着也要和你说晚安",
        "好梦睡得香",
        "你为什么不跟我说晚安",
        "你怎么不说晚安呢",
        "记得跟我说晚安呀",
    ],
)
def test_night_wish(message):
    from bedtime import remaining

    assert remaining(message) == ""


@pytest.mark.parametrize(
    "message",
    [
        "我昨晚没睡好",
        "我睡不着",
        "我不想睡了",
        "晚安用法语怎么说",
        "她跟我说晚安是什么意思",
        "把晚安翻译成韩语",
        "我家猫睡觉了",
        "晚上好",
        "她睡着了",
        "他已经睡了",
        "你睡了吗",
        "你是不是睡了",
        "睡觉的原理",
        "我想睡个午觉",
        "goodnightly",
        "明天见",
        "别再跟我说晚安",
        "我睡了三个小时",
        "午睡了",
        "我准备去睡午觉",
        "今晚安排一下吧",
        "你今晚安排是什么",
        "今晚安装更新",
        "今晚安全到家了",
        "今晚安静点",
        "今晚安心吃饭",
        "你别睡了",
        "人家还在睡觉",
        "我早就睡了",
        "我还没准备睡",
        "室友准备去睡了",
        "我去睡了两个小时",
        "我做了个好梦",
        "昨晚做了一个美梦",
        "早点睡有什么好处",
        "晚安的英文",
        "晚安曲是什么歌",
        "小回帮我想个晚安文案",
        "你怎么还不睡觉",
        "不去睡觉",
        "晚安故事讲一个",
        "平平安安",
        "你明天去哪里睡觉",
        "我今晚要睡宿舍",
        "先睡觉再吃饭",
        "我还要睡一会儿",
        "今晚不说晚安",
        "我没有说晚安",
        "晚安之后他就没说话了",
        "你听过《晚安》吗",
    ],
)
def test_sleep_is_not_always_a_signoff(message):
    from bedtime import remaining

    assert remaining(message) is None


def test_two_part_goodnight():
    from bedtime import remaining, finish, ANSWER

    assert remaining("我准备睡觉明天几点起") == "明天几点起"
    assert "几点" in remaining("明天几点到？\n晚安啦")
    assert "去哪" in remaining("明天去哪 晚安")
    assert "几点" in remaining("晚安啦，明天几点来")
    assert finish("八点，晚安啦") == "八点。" + ANSWER
    assert finish("八点。" + ANSWER) == "八点。" + ANSWER
    assert finish("八点？") == "八点？" + ANSWER
    assert finish("PAUSE") == "PAUSE"
