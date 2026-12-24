"""Closed, on-device delivery decisions. User text is never a model direction."""

import re

CHOICES = {
    "persona": ("gentle", "lively", "wry", "calm"),
    "feeling": ("happy", "hurt", "tease", "cute", "serious", "care", "ask", "think"),
    "pause": ("breath", "connected"),
}
PERSONA = {
    "gentle": "声音温和，收尾轻一点",
    "lively": "轻快明亮，节奏有变化",
    "wry": "不动声色地逗朋友",
    "calm": "沉稳从容，咬字清楚",
}
NOTES = {
    "happy": "笑着接话，重音轻快，后半句自然落下",
    "hurt": "带一点委屈，中间稍顿，最后几个字轻轻收住",
    "tease": "忍着笑逗朋友，重音落在转折处",
    "cute": "俏皮地撒娇，语气词稍微拉长",
    "serious": "认真说清楚，重读重点，分句换气",
    "care": "轻声安慰，留空听对方说话，句尾放松",
    "ask": "像随口反问，疑问处轻轻抬起来",
    "think": "有点犹豫，想了一下再自然接上",
    "laugh": "开头轻笑一声，带着笑意往下说",
    "soft": "轻柔地说，尾音慢慢落下",
    "surprise": "惊讶地反问，开头扬起，随后放松",
    "dry": "有点无奈，稍停一下再说下半句",
}
PAUSES = {
    "breath": "分句间留一点换气时间",
    "connected": "词组连着说，减少停顿",
}
# Also checked against the ASR transcript. Avoid matching common short words.
MARKERS = tuple(
    part
    for text in (*PERSONA.values(), *NOTES.values(), *PAUSES.values())
    for part in text.split("，")
    if len(part) >= 4
)
DISTRESS = re.compile(
    r"去世|葬礼|病危|出事|崩溃|分手了|心里难受|心里很难过|失眠|好痛|受伤|撑不住|抢救|住院|不想活|被裁了|别开玩笑|没心情"
)
SERIOUS = re.compile(
    r"合同|发票|转账|验证码|请认真|说正事|原理|怎么计算|步骤|报告|注意事项|备份|截止|会议时间|开会具体|怎么处理这个"
)
HURT = re.compile(
    r"我(?:都|真的|有点|好|很|还是)?(?:委屈|伤心|难过|生气)|你还笑我|我[都才]?等了你|你又不理我|不带我玩|我才没有生气"
)
JOY = re.compile(
    r"太好[啦了哇]|好开心|恭喜|替你开心|终于(?:通过|成功|考上|拿到)|太棒|好耶|真的过了"
)
HESITATE = re.compile(
    r"^(?:我想想|让我想想|嗯[，,…]|怎么说呢|这个嘛|我有点拿不准|不太确定)"
)
TEASE = re.compile(
    r"逗你|真有你的|你猜[嘛呀]?|被我发现|瞧把你|就知道你会|那可不|笑话我"
)
SWEET = re.compile(
    r"好嘛|好不好嘛|陪我[聊玩]|夸夸我|人家才|撒娇|[呀嘛啦]嘛|哼[，,。！？]|拜托嘛"
)
MAPPING = {"hurt": "soft", "serious": "plain"}
GENTLE = {"care", "soft", "serious", "hurt", "think"}


def options(raw):
    """Accept only closed styles and bounded preference votes from the UI."""
    opts = {k: raw[k] for k, values in CHOICES.items() if raw.get(k) in values}
    learned = raw.get("learning")
    if isinstance(learned, dict):
        values = {
            k: learned[k]
            for k in ("tempo", "color", "pauses")
            if type(learned.get(k)) is int and 0 < abs(learned[k]) <= 2
        }
        if values:
            opts["learning"] = values
            rate = learned.get("rate10")
            if "tempo" in values and type(rate) is int and 23 <= rate <= 70:
                opts["rate10"] = rate
    return opts


def infer(line, context, mood, preferred=None):
    """A sad incoming message calls for comfort, not an imitation of sadness."""
    if DISTRESS.search(context) or DISTRESS.search(line):
        return "care"
    if SERIOUS.search(context) or SERIOUS.search(line):
        return "serious"
    if preferred in CHOICES["feeling"]:
        return preferred
    if HURT.search(line) and not re.search(
        r"我(?:已经)?不(?:再)?(?:委屈|伤心|难过|生气)", line
    ):
        return "hurt"
    if mood in {"soft", "care"}:
        return mood
    if re.match(r"^(?:哈哈+|嘿嘿|嘻嘻)", line):
        return "laugh"
    if JOY.search(line) or (
        JOY.search(context)
        and not re.search(
            r"没通过|没考上|不开心|失败|不过关|没拿到|不高兴", context + line
        )
    ):
        return "happy"
    if SWEET.search(line):
        return "cute"
    if HESITATE.search(line):
        return "think"
    if TEASE.search(line):
        return "tease"
    if re.search(r"难道|怎么可能|你确定|真的假的|不是吧|你认真的", line) and re.search(
        r"[？?]", line
    ):
        return "ask"
    return mood


def plan(line, context, mood, settings):
    feeling = infer(line, context, mood, settings.get("feeling"))
    opts = dict(settings, delivery=feeling)
    learned = settings.get("learning", {})
    for field, axis, left, right in [
        ("pace", "tempo", "easy", "brisk"),
        ("tone", "color", "restrained", "expressive"),
        ("pause", "pauses", "connected", "breath"),
    ]:
        vote = learned.get(axis, 0)
        if vote and field not in opts:
            opts[field] = right if vote > 0 else left
            # Repeated, consistent ratings strengthen the ranking preference
            # slightly. Explicit controls retain their original strength.
            if abs(vote) == 2:
                opts["prefer_" + field] = True
            if field == "pace":
                opts["adaptive_pace"] = True
    if feeling in GENTLE:
        if opts.get("persona") in {"lively", "wry"}:
            opts.pop("persona")
        if opts.get("tone") == "expressive":
            opts.pop("tone")
        if opts.get("pace") == "brisk" and feeling != "serious":
            opts.pop("pace")
    if feeling == "think" and opts.get("pause") != "connected":
        line = re.sub(r"^(我想想啊?|让我想想|这个嘛|怎么说呢|嗯)[，, ]+", r"\1…", line)
    # Keep the speaker's words, digits, question marks and names untouched.
    return line, MAPPING.get(feeling, feeling), opts


def direction(settings, attempt):
    feeling = settings.get("delivery")
    pieces = []
    if feeling in NOTES:
        pieces.append(NOTES[feeling])
    if settings.get("persona") in PERSONA:
        pieces.append(PERSONA[settings["persona"]])
    if settings.get("pause") in PAUSES:
        pieces.append(PAUSES[settings["pause"]])
    if not pieces:
        return ""
    # Vary the second directed take without appending or imitating user prose.
    return ("自然接话，" if attempt else "日常聊天，") + "，".join(pieces)


def cost(line, mood, stats, opts):
    """Small relative preferences among valid takes, never pitch-shift audio."""
    if not stats.get("hz"):
        return 0.0
    feeling = opts.get("delivery", mood)
    phrase = bool(re.search(r"[，,。…？！!?].{3,}", line))
    value = 0
    if phrase and len(line) > 8:
        weight = 0.84 if opts.get("prefer_pause") else 0.55
        if opts.get("pause") == "connected":
            value += max(0, stats["gap"] - 0.19) * weight
        elif opts.get("pause") == "breath" or feeling in ("think", "hurt", "care"):
            value += max(0, 0.23 - stats["gap"]) * weight
    if (
        feeling in ("ask", "surprise")
        and line.endswith(("？", "?"))
        and "rise" in stats
    ):
        value += min(0.12, max(0, 0.6 - stats["rise"]) * 0.016)
    color = 1.4 if opts.get("prefer_tone") and opts.get("tone") else 1.0
    if opts.get("tone") == "restrained":
        value += max(0, stats["span"] - 7.2) * 0.025 * color
    elif opts.get("tone") == "expressive" or feeling in (
        "laugh",
        "happy",
        "cute",
        "tease",
    ):
        value += max(0, 5.2 - stats["span"]) * 0.035 * color
        value += max(0, 6.5 - stats.get("swing", 7)) * 0.018 * color
    if feeling in GENTLE:
        value += max(0, stats.get("end", 1) - 1.18) * 0.12
    return min(0.38, value)


def candidate_order(line, mood, custom, opts):
    """Choose the first delivery strategy by phrase type, not by its content."""
    if opts.get("quality") == "fast":
        return (0, 1, 2)
    if opts.get("quality") == "best":
        return (0, 1, 2, 3)
    feeling = opts.get("delivery", mood)
    directed = any(k in opts for k in ("persona", "tone", "pause", "feeling"))
    # Precision and emphatic endings benefit from stronger conditioning.
    # For laughter, preserve the opening punctuation on a personal voice.
    if feeling == "laugh":
        if opts.get("paired") and not custom:
            return (1, 2, 0, 3)
        return (2, 3, 0, 1) if custom or directed else (1, 0, 2, 3)
    if feeling in {"serious", "cute"} or len(line) >= 28:
        return (3, 0, 2, 1) if custom or directed else (2, 3, 0, 1)
    # Preserve short particles before a clause break. Connected readings
    # often drop the particle and then need another full pass.
    if re.search(r"[啊呀吧嘛啦呢呐][，,。](?=.{3,})", line):
        return (2, 1, 0, 3)
    if (
        not directed
        and not custom
        and (
            feeling in {"ask", "happy", "surprise"}
            or feeling == "plain"
            and re.match("先把|记得|请先|帮我把|别忘了", line)
        )
    ):
        return (1, 0, 2, 3)
    return (0, 1, 2, 3)


def ready(line, stats, total, words, opts):
    """Accept one excellent take only after speech, cadence and ASR checks."""
    if words != 0 or total > 0.235 or not stats.get("hz") or stats.get("span", 0) < 1.4:
        return False
    if (
        len(line) < 5
        or stats["gap"] > 0.54
        or stats["silence"] > 0.24
        or stats["end"] > 1.6
    ):
        return False
    if any(k in opts for k in ("tone", "pace", "pause")):
        return total < 0.075
    return True
