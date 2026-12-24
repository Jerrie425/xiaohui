"""Offline voice synthesis. Commands and waveforms use private, bounded pipes."""

import hashlib
import json
import os
import re
import sys
import wave
from pathlib import Path

os.environ.update(
    HF_HUB_OFFLINE="1",
    TRANSFORMERS_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    TOKENIZERS_PARALLELISM="false",
)

import math
import time
import unicodedata
from difflib import SequenceMatcher
from collections import Counter
from functools import lru_cache


def load_scene():
    # -I disables imports from the current directory. Resolve the signed
    # bundle file explicitly. Unit tests run from the source checkout.
    from importlib.util import spec_from_file_location, module_from_spec

    script = Path(__file__).resolve()
    resource = script.with_name("expression.py")
    if script.parent.parts[-2:] == ("scripts", "voice"):
        resource = script.parents[2] / "backend" / "expression.py"
    spec = spec_from_file_location("qingyu_expression", resource)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.scene


scene = load_scene()


# Tiny local character n-gram classifier. Fit from curated utterances, never
# chat logs. New examples can be added here without changing the model files.
EXAMPLES = {
    "cute": "猜对有奖励|再夸一句吧|你看这朵小花|给我也留一颗|我就尝一小口|这只猫在眨眼|真乖呀|耳朵圆圆的|比个心|不许偷看|就一次嘛|小小声告诉我|我才不信呢|这个像不像小熊|今天也要开心呀",
    "tease": "那你再猜猜|原来你还藏了一手|被发现了吧|这回轮到你了|还说不喜欢|下次可别迟到|哪有这么巧|我就知道是你|打个赌吧|就差把答案写脸上了|别装了|你也有今天|这算不算作弊|换我来出题|你往后看呀",
    "dry": "早说不就好了|绕一圈又回来了|可真及时|偏偏是今天|那可太巧了|真有你的|又是熟悉的剧本|好一个惊喜|这下倒省事了|真会挑时候|说好的五分钟呢|谢谢提醒啊|那可真不容易|原来如此啊|这就很妙了",
    "care": "需要休息就先歇会|陪你待一会儿|是不是很疼|今天辛苦了|等你好点再说|别急着回答|你慢慢来|不用勉强|这一路不容易|先缓一缓|我在听呢|感觉好点了吗|先照顾好自己|等你有力气再聊|要不要先坐下",
    "laugh": "你也太好笑了吧|没忍住笑出来了|笑得肚子疼|刚喝水差点呛到|这下全场都笑了|也太逗了|乐得停不下来|这个结尾太好笑了|快看它的表情|怎么这么逗|嘴角压不住了|我能笑一下午|这也能碰上|谁想出来的啊|笑得坐不住了",
    "vent": "又得重来|白等了半天|这个排队太长了|偏偏现在断网|我才刚到啊|每次都这样|怎么又要排队|这也太过分了|真扫兴|才修好就坏了|闹钟怎么没响|今天真不顺|来回跑了三趟|太难了吧|刚写完就要改",
    "surprise": "这都能遇见|没想到是你|这么快就到了|真的假的|怎么做到的|第一次就成功了|这么突然|这么晚了|怎么突然下雪了|当场就通过了|两秒钟就卖完了|真的有这么大|还有这种办法|它竟然能飞|这也行啊",
    "happy": "太牛了啊|真的太棒了|替你开心|恭喜你啦|好消息|太好了|终于通过了|漂亮|等到了|可以庆祝了|这球进了|正好赶上|干得漂亮|今天有太阳了|这个周末有着落了",
    "realize": "怪不得没接到|原来你说这个|难怪了|我懂你的意思了|对上了|我明白啦|这样就说得通了|是这么回事|我刚反应过来|听明白了|我知道你说的地方了|我以为是另一件事|现在清楚了|说的是这次啊|这样啊",
    "agree": "行那就这样|好呀|行啊|可以的|收到|好嘞|当然可以|没问题|说好了|同意|这个可以|选这个吧|好主意|听起来不错|我也这么想",
    "think": "我想想啊|让我理一下|可能是这样|先看第一步|等我想一下|有两个可能|换个角度看看|应该还有办法|要不试试这个|这得看情况|也许可以|有点拿不准|我不太确定|让我算算|先不急着定",
    "ask": "你笑啥|后来怎么样了|那天冷吗|什么时候开始|花开了吗|在哪儿见|哪个更合适|你是说左边吗|多少人去|要带伞吗|几点到|你听见了没|谁赢了|怎么选|下次什么时候",
    "soft": "早点睡哦|晚安|做个好梦|改天再聊吧|晚点见|回头见|一路顺风|路上小心|有空聊|明天见呀|平安到家|天色不早了|晚点再说|先去休息吧|睡个好觉",
    "plain": "你好呀|收到消息了|我是小回|就在外面|今天是周四|刚才那本书|明天再看|离这里不远|快到中午了|下午有雨|我还不清楚|需要两张纸|第二个入口|窗外有棵树|每周一次",
}


def features(text):
    s = re.sub(r"[\W_]+", "", text.casefold())
    return Counter(s[i : i + n] for n in (1, 2, 3) for i in range(len(s) - n + 1))


def unit(row, weights):
    v = {k: min(2, n) * weights[k] for k, n in row.items() if k in weights}
    norm = math.sqrt(sum(x * x for x in v.values())) or 1
    return {k: x / norm for k, x in v.items()}


@lru_cache(maxsize=1)
def train():
    rows = [
        (label, features(s))
        for label, lines in EXAMPLES.items()
        for s in lines.split("|")
    ]
    df = Counter(k for _, row in rows for k in row)
    weights = {
        k: math.log(1 + len(rows) / n) * (0.4 if len(k) == 1 else 1)
        for k, n in df.items()
    }
    return weights, [(label, unit(row, weights)) for label, row in rows]


def classify(text):
    weights, samples = train()
    v = unit(features(text), weights)
    scores = Counter()
    for label, row in samples:
        if not any(len(k) > 1 and k in v for k in row):
            continue
        sim = sum(x * v.get(k, 0) for k, x in row.items())
        scores[label] = max(scores[label], sim)
    if scores:
        label, score = scores.most_common(1)[0]
        if score >= 0.44:
            return label
    return "plain"


CARE = re.compile(
    r"难受|失去|失眠|生病|受伤|住院|去世|没事的|分手|心里堵|压力|好累|崩溃|想哭|哭了|难过|抑郁|委屈|不开心|别急|不想活|没考上|没考过|没通过|丧事|自责|不舒服|别怕|慢慢说"
)


# Only infer an interrogative ending from the final clause. "怎么都行"
# and embedded questions must keep their falling cadence.
def question(line):
    if line.endswith(("？", "?")):
        return True
    if line.endswith(("。", "！", "!", "…")):
        return False
    last = re.split(r"[，,。！？?!；;…]", line)[-1].strip()
    if re.search(
        r"吗[呀啊呢]?$|是不是$|行不行$|好不好$|要不要$|可不可以$|真的假的|真的啊$|^(哈|啊|嗯|然后呢|后来呢|你呢|那你呢)$",
        last,
    ):
        return True
    if re.search(
        r"(?:啥|什么|谁|哪[里儿个]?|怎么|咋)(?:也|都|就行|都行|都好|都可以)|没啥|没什么|(?:不|想|我|才)知道|不清楚|看你|不知道|没想好|不管|随便|无论|教你|告诉你|我想想|没看懂|你说了算",
        last,
    ):
        return False
    return bool(
        re.search(
            r"咋|啥|怎么|谁|哪[儿里个]|多少|为啥|干嘛|什么|为什么|几(?:个|点|岁)|要不[要去]|有没有|你都.+才说|才跟你说啊$",
            last,
        )
    )


# These two words are often verbs. Never split '我去拿快递' or '我靠窗坐'.
EXCLAMATION = re.compile(
    r"^(我靠|我去)(?=$|[，,。！？!?… ]|真的假的|真的啊|不是吧|这也|怎么会|太[离厉牛])"
)
OPENING = re.compile(
    r"^(好呢好呢|好呀好呀|好嘞|服了|可恶|嘿嘿|嘻嘻|哈哈+|哦哦|噢噢|嗯嗯|嗯|哎呀|哎哟|诶|哎|咦|不是吧|笑死我了|你猜嘛|那没事了)(?=[\u4e00-\u9fff])"
)


def is_goodnight(line):
    return re.sub(r"[，,。！!～~\s]", "", line) == "晚安做个好梦"


def emotion(line, context):
    if is_goodnight(line):
        return "soft"
    intent = scene(context)
    if (
        intent in {"quiet", "hurt"}
        or CARE.search(line)
        or (intent != "joy" and CARE.search(context))
    ):
        return "care"
    if (
        re.search(
            r"知识|原理|分析|解释一下|怎么计算|定义|报告|合同|转账|验证码|发票|业务",
            context,
        )
        or len(line) > 42
    ):
        return "plain"
    if intent == "explain":
        return "plain"
    if intent == "joy" and not re.search(r"别急|没事|不用", line):
        return "happy"
    if intent == "story" and len(line) < 16:
        return "ask"
    if intent == "bye":
        return "soft"
    if intent == "play" and not re.search(r"嘿嘿|嘻嘻|哼|哈哈", line):
        return "tease"
    if intent == "letdown" and not re.search(r"我靠|服了|离谱|可恶|哈哈|真的是", line):
        return "dry"
    if re.search(
        r"^哼[，,！!。…]?|略略略|^(?:我)?才没有|^(?:我)?才不|(?<!干)嘛[！。～~？]?$|嘻嘻|嘿嘿|夸夸我|厉害吧|快夸我|我可聪明|就不告诉你|可爱吧|拿捏",
        line,
    ):
        return "cute"
    if re.search(r"偏偏是|真会挑时候|可真及时|特地通知|真有你的", line):
        return "dry"
    if re.search(r"傻逼|脑残|草泥马|服了|可恶|离谱|逆天|什么鬼|破软件|烦死", line):
        return "vent"
    if EXCLAMATION.match(line) or re.search(
        r"哈[?？]|真的啊|不会吧|居然|竟然|你都.{1,9}才", line
    ):
        return "surprise"
    if re.search(r"笑死|哈哈|给我整笑", line):
        return "laugh"
    if re.match(r"^(哦哦|噢噢|原来|怪不得|难怪)", line):
        return "realize"
    if re.match(r"^(好呢好呢|好呀好呀|好嘞|行呀|好哇|好好好)", line):
        return "agree"
    if question(line):
        return "ask"
    if re.match(r"^(嗯…|让我想|我想想|要不|我觉得)", line):
        return "think"
    if intent == "fun" and len(line) < 30:
        return "tease"
    if re.match(r"^(哈喽|你好|嗨|我是小回|我叫)", line):
        return "plain"
    label = classify(line)
    if label == "ask" and not question(line):
        return "plain"
    if label == "plain":
        if len(line) <= 12 and re.search(r"白跑|白忙|闪退|取消了|搞半天", context):
            return "vent"
        if len(line) <= 12 and re.search(r"考上了|拿第一|成功了|中奖啦", context):
            return "happy"
    return label


def prepare(text, context=""):
    text = text.strip()
    if not 0 < len(text) <= 90 or "<|" in text or "|||" in text:
        raise ValueError("invalid input")
    # A WeChat emoji, Markdown decoration or a trailing tilde is not a
    # syllable. Keep units, prices, numbers and all words intact.
    text = re.sub(r"[\U0001f300-\U0001faff\u2600-\u27bf\u200d\ufe0e\ufe0f]+", " ", text)
    text = re.sub(r"\*\*|__|\x60", "", text).strip()
    text = re.sub(
        r"^[（(【\[][^）)】\]]{0,12}(?:笑着说|轻声说|停顿|叹气|捂脸|狗头|偷笑|破涕为笑)[）)】\]]\s*",
        "",
        text,
    )
    text = re.sub(r"[~～]+(?=$|[。！!？?，,])", "", text)
    text = re.sub(r"(?<!\d)666(?!\d)", "六六六", text)
    text = re.sub(r"(?i)\b(?:ohno|oh no)\b", "oh no", text)
    text = re.sub(r"^恩(?=[，,。…？?\s]|$)", "嗯", text)
    text = re.sub(r"[!！]{2,}", "！", text)
    text = re.sub(r"[?？]{2,}", "？", text)
    text = re.sub(r"(?:[.]{3,}|…+|~+|～+)", "…", text)
    text = re.sub(r"(?<=[。！!？?，,、…])\s*\n\s*", "", text)
    text = re.sub(r"\s*\n+\s*", "，", text)
    if not re.search(r"[\u3400-\u9fffA-Za-z0-9]", text):
        raise ValueError("unpronounceable")
    mood = emotion(text, context)
    if is_goodnight(text):
        # Spoken punctuation only. The transcript and the selected wording
        # remain unchanged. Put a little lift on the wish, then land softly.
        return "晚安，做个好梦。", mood
    # Phrasing changes punctuation, never inserts a claim or a new reaction.
    text = EXCLAMATION.sub(
        lambda m: m[0]
        + ("，" if text[m.end() : m.end() + 1] and text[m.end()].isalnum() else ""),
        text,
    )
    text = OPENING.sub(r"\1，", text)
    if len(text) >= 20 and not re.search(r"原样|一字不改|逐字", context):
        # Mark phrase breaks only at clause boundaries, without changing words
        # or inserting filler noises. Don't split dates, units or foreign names.
        text = re.sub(
            r"([\u3400-\u9fff]{8,}?)(?=但是|不过|所以|然后再|要不然|没想到|结果却|后来才|不然的话)",
            r"\1，",
            text,
        )
        text = re.sub(
            r"^(既然.{5,16}?|如果.{5,16}?|等到.{5,16}?)(?<=[\u3400-\u9fff])(?=那就|咱们就|我就|你就|我们就)",
            r"\1，",
            text,
        )
    if mood == "dry":
        text = re.sub(r"^(可真及时|真会挑时候)(?:[，,。 ]+|$)", r"\1……", text)
    if mood in ("think", "care"):
        text = re.sub(r"^(我想想|让我想想)[，, ]+", r"\1……", text)
    if mood == "surprise":
        text = re.sub(r"^(哈|啊|真的啊)[，, ]+", r"\1？", text)
        text = re.sub(r"(你都[^，。！？]{2,9}了)(?=他才|她才|才跟|才说)", r"\1，", text)
    text = re.sub(r"[，,、：:；;]+$", "", text.strip())
    if not re.search(r"[。！!？?…]$", text):
        text += "？" if question(text) else "。"
    return text, mood


# Single speaker. All acoustic cues were synthesized with the same donated
# reference. Only signed bundle resources can act as demonstrations.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from profiles import ENGINE, read_profile
import prosody
import rhythm

DONATION = Path(__file__).with_name("qingyu.wav")
DONATION_HASH = "029fac0dbefa89b0282d7252ec4f60abd15dceac530e523b872aa5f615f7f9c0"
CUES = {
    "calm": (
        "qingyu-calm.wav",
        "嗯你先别急，慢慢跟我说。",
        "348a811dbd37e6ed68f15e584b84f65ece3b15e4df17ef8df7fb29895167bd76",
    ),
    "bright": (
        "qingyu-bright.wav",
        "嘿嘿，那我就当你在夸我啦。",
        "21206ae7d4e370e596a19a8211223253287179323268d77989df449ea77739de",
    ),
    "ask": (
        "qingyu-ask.wav",
        "你都到楼下了，他才跟你说啊？",
        "34df0e03828596527ff6cc67ab36507f6097e3a9e4bc82aef9618ce7cdfcd6fe",
    ),
    "reflect": (
        "qingyu-reflect.wav",
        "我想想啊，周二好像不太行，周三下午呢？",
        "90d872209b357394ada2a39ab5f5cb105ecc883bd5f9091d8fc2746120d3deb6",
    ),
}
TONE = {
    "cute": "有点俏皮",
    "care": "轻声安慰",
    "tease": "带点笑意，随口调侃",
    "dry": "有点无奈地吐槽",
    "laugh": "忍着笑说",
    "vent": "跟朋友吐槽",
    "surprise": "有点惊讶",
    "happy": "开心地接话",
    "realize": "恍然大悟",
    "agree": "自然爽快",
    "think": "边想边说",
    "ask": "随口问一句",
    "soft": "轻声说",
    "plain": "语气轻松",
}


def cue_for(mood):
    if mood in {"care", "soft"}:
        return "calm"
    if mood in {"surprise", "ask", "vent"}:
        return "ask"
    if mood in {"cute", "tease", "agree", "laugh", "happy"}:
        return "bright"
    return "reflect"


def speech_options(raw):
    """Closed enums only. Custom words never become instructions."""
    if not isinstance(raw, dict):
        return {}
    allowed = {
        "pace": ("easy", "brisk"),
        "tone": ("restrained", "expressive"),
        "quality": ("fast", "best"),
    }
    options = {
        key: raw[key] for key, values in allowed.items() if raw.get(key) in values
    }
    options.update(prosody.options(raw))
    words = {}
    entries = raw.get("lexicon")
    if isinstance(entries, list):
        for entry in entries[:16]:
            if not isinstance(entry, list) or len(entry) != 2:
                continue
            key, val = entry
            if (
                isinstance(key, str)
                and isinstance(val, str)
                and re.fullmatch(r"[\u3400-\u9fffA-Za-z]{1,14}", key)
                and re.fullmatch(r"[\u3400-\u9fff]{1,14}", val)
                and not re.search(
                    r"密码|口令|验证码|密钥|身份证|银行卡|电话|住址", key + val
                )
            ):
                words.setdefault(key, val)
    if words:
        options["lexicon"] = words
    return options


def pronounce(line, options):
    words = options.get("lexicon", {})
    if not words:
        return line

    def token(k):
        return (
            (r"(?<![A-Za-z])" if k[0].isascii() else "")
            + re.escape(k)
            + (r"(?![A-Za-z])" if k[-1].isascii() else "")
        )

    pattern = "|".join(token(k) for k in sorted(words, key=len, reverse=True))
    spoken = re.sub(pattern, lambda match: words[match[0]], line)
    # One pass, longest match first. Never shorten the original utterance
    # to accommodate expansions, or split a word inside a larger English name.
    return spoken if len(spoken) <= max(len(line), 90) else line


def delivery_preferences(mood, options):
    prefs = []
    if options.get("pace") == "easy":
        prefs.append("语速稍缓，在意群之间自然换气，字与字连起来")
    elif options.get("pace") == "brisk" and mood not in {"care", "soft", "think"}:
        prefs.append("清楚利落，节奏轻快，尾音别拖长")
    if options.get("tone") == "restrained":
        prefs.append("表达克制，音量均匀，起伏轻一点")
    elif options.get("tone") == "expressive" and mood not in {
        "care",
        "soft",
        "think",
        "vent",
        "dry",
    }:
        prefs.append("口语感强，重读最有感触的词，尾句自然放松")
    return "，".join(prefs)


def learn_cadence(clips):
    """Save aggregate pacing and pitch only. Never retain the learning text."""
    import numpy as np
    from statistics import median

    values = []
    for path, text in clips[:100]:
        try:
            with wave.open(str(path), "rb") as stream:
                rate = stream.getframerate()
                if (
                    stream.getsampwidth() != 2
                    or stream.getnchannels() != 1
                    or stream.getnframes() > rate * 14
                ):
                    continue
                x = (
                    np.frombuffer(
                        stream.readframes(stream.getnframes()), dtype="<i2"
                    ).astype(np.float32)
                    / 32768.0
                )
            stats = measure(x, rate)
            count = len(re.findall(r"[\u3400-\u9fff]", text))
            if count < 5 or not 75 < stats["hz"] < 370:
                continue
            values.append(
                [stats["hz"], stats["span"], stats["gap"], count / stats["seconds"]]
            )
        except (wave.Error, OSError, ValueError, EOFError):
            continue
    if len(values) < 4:
        return {}
    return {
        k: round(median(row[i] for row in values), 3)
        for i, k in enumerate(("pitch", "range", "pause", "speed"))
    }


def cadence_for(reference):
    if not isinstance(reference, Path) or reference.name != "reference.wav":
        return {}
    try:
        from profiles import check_file

        file = reference.with_name("manifest.json")
        check_file(file, 8192)
        profile = json.loads(file.read_text())["cadence"]
        fields = {
            "pitch": (70, 390),
            "range": (0.0, 26.0),
            "pause": (0.0, 2.0),
            "speed": (1.0, 10.0),
        }
        if all(
            type(profile[k]) in (int, float) and lo <= profile[k] <= hi
            for k, (lo, hi) in fields.items()
        ):
            return {k: profile[k] for k in fields}
    except (ValueError, KeyError, TypeError, OSError):
        pass
    return {}


def cadence_cost(line, mood, stats, profile, options):
    # A preference among otherwise usable takes. Never pitch-shift the signal.
    if not profile or not stats["hz"]:
        return 0.0
    count = len(re.findall(r"[\u3400-\u9fff]", line))
    expressive = mood in {"happy", "laugh", "tease", "surprise", "cute", "ask"}
    gentle = mood in {"soft", "think", "care"}
    offset = 0.7 if expressive else -0.7 if gentle else 0.0
    semitones = 12 * math.log2(stats["hz"] / profile["pitch"])
    cost = max(0.0, abs(semitones - offset) - 0.75) * 0.041
    if count >= 5:
        target = profile["range"] * (1.1 if expressive else 0.85 if gentle else 1)
        cost += max(0.0, abs(stats["span"] - target) - 1.55) * 0.032
        if re.search(r"[，。？,！!?…].{3,}", line) and count > 9:
            cost += min(
                0.12, max(0.0, abs(profile["pause"] - stats["gap"]) - 0.1) * 0.38
            )
        if not options.get("pace") and not re.search("[a-zA-Z0-9]", line):
            target = profile["speed"] * (0.92 if gentle else 1)
            cost += max(0.0, abs(target - count / stats["seconds"]) - 0.4) * 0.049
    return min(0.49, cost)


def pacing_cost(line, mood, stats, options):
    count = len(re.findall(r"[\u3400-\u9fff]", line))
    if (
        not options
        or count < 6
        or re.search(r"[a-zA-Z\d]", line)
        or not stats["seconds"]
    ):
        return 0.0
    pace = options.get("pace")
    weight = 0.16 if options.get("prefer_pace") else 0.11
    if pace == "easy":
        return min(0.27, max(0, count / stats["seconds"] - 4.15) * weight)
    if pace == "brisk" and mood not in {"care", "soft", "think"}:
        return min(0.27, max(0, 4.65 - count / stats["seconds"]) * weight)
    return 0.0


def qingyu_settings(line, mood, attempt=0, reference=None, options=None):
    """Never mix a transcribed continuation with an inline direction.
    VoxCPM can read directions aloud after continuation audio."""
    if (
        reference is None
        and hashlib.sha256(DONATION.read_bytes()).hexdigest() != DONATION_HASH
    ):
        raise ValueError("unverified reference")
    args = dict(
        ref_audio=str(reference if reference is not None else DONATION),
        cfg_value=2.0,
        inference_timesteps=8,
        max_tokens=min(245, max(35, len(line) * 4 + 24)),
    )
    if attempt == 1 and reference is not None:
        # No donated cue or style direction for this comparison take.
        pass
    elif attempt == 1:
        name, text, digest = CUES[cue_for(mood)]
        cue = DONATION.with_name(name)
        if hashlib.sha256(cue.read_bytes()).hexdigest() != digest:
            raise ValueError("unverified cue")
        args.update(prompt_audio=str(cue), prompt_text=text)
    else:
        tone = TONE[mood]
        if mood in {"care", "soft"}:
            note = "和朋友说话，先轻轻接一句，留一点停顿，尾音放松，" + tone
        elif mood == "happy" and len(line) <= 28:
            note = "听到好消息，笑着回应，开头轻快，后半句自然落下，" + tone
        elif mood == "dry" and len(line) <= 28:
            note = "聊天时无奈地轻声吐槽，稍顿一下再接下去，" + tone
        elif len(line) >= 40:
            note = "很自然地和朋友解释，分清前后句的重音，语速适中，连贯清楚"
        elif attempt or mood in {"agree", "soft", "think"}:
            note = "日常聊天，" + tone
        else:
            note = f"像给朋友发语音一样，语速稍快，{tone}，语气自然"
        note = prosody.direction(options or {}, attempt) or note
        preference = delivery_preferences(mood, options or {})
        if preference:
            note = (
                note.replace("语速稍快，", "").replace("语速适中，", "")
                + "，"
                + preference
            )
        args.update(instruct=note, cfg_value=2.3 if attempt or mood == "agree" else 2.0)
    if attempt != 2 and (options or {}).get("pause") != "breath":
        line = connected(line, mood)
    args["text"] = line if re.search(r"[。！!？?…]$", line) else line + "。"
    return args


def donated_take(model, line, mood, attempt, reference=None, options=None):
    import numpy as np
    from scipy.signal import resample_poly

    args = qingyu_settings(line, mood, attempt, reference, options)
    result = next(model.generate(**args))
    # 160 ms per audio patch. Reaching the cap may cut off the ending.
    source = np.asarray(result.audio, dtype=np.float32).reshape(-1)
    if (
        result.sample_rate != 48000
        or not 0.18 < len(source) / 48000 < args["max_tokens"] * 0.16 - 0.025
        or not np.isfinite(source).all()
    ):
        raise ValueError("truncated or invalid speech")
    # WeChat takes a single channel. Resample with anti-aliasing before
    # measuring pauses, and leave the original pitch curve intact.
    x = resample_poly(source, 1, 2)
    return finish_audio(x, 24000, line, mood)


def connected(line, mood):
    # Don't force an isolated pause after every discourse marker. Explicit
    # questions, ellipses and full sentence boundaries remain intact.
    line = re.sub(
        r"^(嗯嗯?|哦哦|诶|哎|啊|哎呀|好呢好呢|好呀好呀)[，,](?=[^，。？]{2,})",
        r"\1",
        line,
    )
    line = re.sub(r"([啊呀啦呗嘛呢])[，,](?=(?:嘿嘿|哈哈|嘻嘻)[。！]?$)", r"\1", line)
    if (
        mood
        in {"agree", "plain", "soft", "ask", "surprise", "cute", "tease", "realize"}
        and len(line) < 20
    ):
        line = line.removesuffix("。")
    return line


def finish_audio(x, rate, line, mood):
    import numpy as np

    # Keep breaths and inner pauses. Trim only silence outside the utterance.
    peak = float(np.abs(x).max())
    if peak < 0.015:
        raise ValueError("silent")
    voiced = np.flatnonzero(np.abs(x) > peak * 0.008)
    x = x[max(0, voiced[0] - int(rate * 0.095)) : voiced[-1] + int(rate * 0.17)]
    # Only reduce very quiet gaps during cleanup, before optional pacing.
    frame = rate // 100
    frames = x[: len(x) // frame * frame].reshape(-1, frame)
    levels = np.max(np.abs(frames), axis=1)
    active = np.flatnonzero(levels > peak * 0.012)
    limit = (
        0.76 if "…" in line else (0.54 if mood in {"care", "think", "dry"} else 0.40)
    )
    for i in reversed(np.flatnonzero(np.diff(active) * 0.01 > limit + 0.07)):
        l = (active[i] + 1 + round(limit * 50)) * frame
        r = (active[i + 1] - round(limit * 50)) * frame
        if r - l > frame:
            blend = np.linspace(0, 1, frame, dtype=np.float32)
            x = np.concatenate(
                (
                    x[:l],
                    x[l : l + frame] * (1 - blend) + x[r - frame : r] * blend,
                    x[r:],
                )
            )
    x = x * min(2.4, 0.87 / peak)
    if len(x) < 0.15 * rate or np.sqrt(np.mean(x * x)) < 0.006:
        raise ValueError("quiet")
    return x, rate


def measure(x, rate):
    """Estimate timing and pitch from a mono signal. No speaker embedding."""
    import numpy as np

    # RMS floors from the utterance, not absolute mic volume.
    samples = rate // 100
    frames = x[: len(x) // samples * samples].reshape(-1, samples)
    rms = np.sqrt(np.mean(frames**2, axis=1) + 1e-12)
    high = np.percentile(rms, 95)
    active = np.flatnonzero(
        rms > max(high * 0.042, min(high * 0.2, np.percentile(rms, 8) * 2.8))
    )
    if len(active) < 4:
        raise ValueError("insufficient speech")
    gaps = np.diff(active) - 1
    gaps = gaps[gaps >= 12] * 0.01
    duration = (active[-1] - active[0] + 1) * 0.01
    # 40ms Hann-windowed normalized autocorrelation, downsampled to 8 kHz.
    y = x[:: max(1, rate // 8000)]
    sr = rate / max(1, rate // 8000)
    hop = round(sr * 0.01)
    width = 4 * hop
    f = np.lib.stride_tricks.sliding_window_view(y, width)[::hop].copy()
    f = f[np.flatnonzero(rms[2 : 2 + len(f)] > high * 0.13)]
    if not len(f):
        raise ValueError("insufficient energy")
    f -= f.mean(axis=1, keepdims=True)
    win = np.hanning(width)
    f *= win
    fft_size = 1 << (width * 2 - 1).bit_length()
    corr = np.fft.irfft(np.abs(np.fft.rfft(f, n=fft_size)) ** 2, n=fft_size)
    w = np.correlate(win, win, mode="full")[width - 1 :]
    lo, hi = int(sr / 490), int(sr / 105)
    corr = corr[:, : hi + 1] / np.maximum(corr[:, 0:1], 1e-9) * w[0] / w[: hi + 1]
    peaks = (corr[:, lo:hi] > corr[:, lo - 1 : hi - 1]) & (
        corr[:, lo:hi] >= corr[:, lo + 1 : hi + 1]
    )
    score = np.where(peaks, corr[:, lo:hi] - 0.05 * np.log2(np.arange(lo, hi) / lo), 0)
    pitch = sr / (lo + score.argmax(axis=1)[score.max(axis=1) > 0.55])
    low, mid, top = np.percentile(pitch, [10, 50, 90]) if len(pitch) >= 4 else (0, 0, 0)
    tail = rms[active[0] : active[-1] + 1]
    end_ratio = np.mean(tail[-min(15, len(tail) // 3) :]) / np.mean(tail)
    return dict(
        seconds=float(duration),
        hz=float(mid),
        span=float(12 * np.log2(top / low)) if low else 0,
        gap=float(gaps.max(initial=0)),
        rise=(
            float(12 * np.log2(np.median(pitch[-10:]) / np.median(pitch[-26:-10])))
            if len(pitch) >= 26
            else 0.0
        ),
        silence=float(gaps.sum() / duration),
        end=float(end_ratio),
        swing=float(20 * np.log10(high / np.percentile(rms[active], 25))),
    )


def quality(line, stats, mood, *, custom=False):
    # Soft penalties use broad bands, not a single prescribed tempo or pitch.
    # No target applies to mixed English/digit syllable counts.
    count = len(re.findall(r"[\u3400-\u9fff]", line))
    long_break = "…" in line or mood in {"dry", "think", "care"}
    expressive = mood in {"surprise", "laugh", "tease", "cute", "happy"}
    cost = max(0, stats["gap"] - (0.8 if long_break else 0.56))
    if count >= 5 and not re.search("[A-Za-z0-9]", line):
        cps = count / stats["seconds"]
        cost += max(0, (3.0 if long_break else 3.35) - cps, cps - 6.0) * 0.43
        if not long_break:
            cost += max(0, stats["silence"] - 0.26) * 1.5
    if not custom and stats["hz"] and count >= 4:
        cost += (
            max(0, 155 - stats["hz"], stats["hz"] - (273 if expressive else 255))
            * 0.007
        )
        cost += max(0, stats["span"] - (12 if expressive else 10)) * 0.04
    if stats["seconds"] > 1.3:
        cost += max(0, stats["end"] - 1.42) * 0.24
    return cost


def take_seed(line, mood, attempt):
    # Reset MLX after loading the model. No message, hash or seed is logged.
    key = f"qingyu-v2\n{line}\n{mood}\n{attempt}".encode("utf-8")
    return int.from_bytes(hashlib.blake2s(key, digest_size=4).digest(), "little")


def low_background_voice(x, rate):
    """Detect a sustained lower register underneath a pause, not an individual
    pitch-estimation error. Run before optional pacing."""
    import numpy as np

    hop = rate // 100
    frames = np.lib.stride_tricks.sliding_window_view(x, 5 * hop)[::hop, ::3].astype(
        np.float64
    )
    frames -= frames.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(frames**2, axis=1) + 1e-10)
    relative = rms / max(1e-6, float(np.percentile(rms, 95)))
    idx = np.flatnonzero((relative > 0.022) & (relative < 0.58))
    if len(idx) < 10:
        return False
    win = np.hanning(frames.shape[1])
    windowed = frames[idx] * win
    ac = np.fft.irfft(np.abs(np.fft.rfft(windowed, n=1024)) ** 2, n=1024)[:, :110]
    hw = np.correlate(win, win, "full")[len(win) - 1 :]
    ac = ac / np.maximum(ac[:, 0:1], 1e-9) * hw[0] / hw[:110]
    lags = np.arange(16, 106)
    peaks = (ac[:, lags] > ac[:, lags - 1]) & (ac[:, lags] >= ac[:, lags + 1])
    scores = np.where(peaks, ac[:, lags] - 0.055 * np.log2(lags / 16), 0)
    lag = lags[scores.argmax(1)]
    freq = rate / 3 / lag
    conf = ac[np.arange(len(lag)), lag]
    low = np.zeros(len(rms), np.int8)
    low[idx] = (freq >= 78) & (freq < 147) & (conf > 0.78)
    return bool(np.max(np.convolve(low, np.ones(13, dtype=np.int8), "same")) >= 10)


def level_info(x, rate):
    """Measure active speech, excluding leading, trailing and internal pauses."""
    import numpy as np

    width = rate // 100
    frames = x[: len(x) // width * width].reshape(-1, width)
    rms = np.sqrt(np.mean(frames**2, axis=1) + 1e-12)
    high = float(np.percentile(rms, 95))
    active = np.flatnonzero(rms > max(1e-5, high * 0.1))
    if len(active) < 4:
        raise ValueError("no active sound")
    db = 10 * math.log10(float(np.mean(rms[active] ** 2)))
    # A low, detached burst after the last word is sometimes an echo of
    # the generation prompt. Prefer another take. Never cut spoken words.
    burst = 0.0
    gaps = np.diff(active) - 1
    for idx in np.flatnonzero(gaps >= 26):
        start = active[idx + 1]
        tail = rms[start : active[-1] + 1]
        if len(tail) < 40:
            strength = float(max(tail)) / high
            if strength < 0.55 or (len(tail) < 20 and gaps[idx] > 37):
                burst = max(burst, 0.38 + max(0, 0.50 - strength))
    return db, burst


def studio_cost(line, mood, stats, db, burst):
    """Broad preferences derived from the accepted Mandarin samples.
    A question or a laugh may rise much higher than a quiet explanation."""
    cost = quality(line, stats, mood) + burst
    count = len(re.findall(r"[\u3400-\u9fff]", line))
    expressive = mood in {"cute", "laugh", "happy", "surprise", "tease", "vent"}
    calm = mood in {"care", "think", "soft", "dry"} or "…" in line
    if count and not re.search("[A-Za-z0-9]", line):
        seconds = stats["seconds"]
        if count <= 3:
            # Short acknowledgements have no reliable syllables/sec target.
            cost += max(0, seconds - (0.56 + 0.27 * count), 0.22 - seconds) * 1.5
        else:
            pace = count / seconds
            cost += max(0, (3.9 if calm else 4.25) - pace, pace - 5.75) * 0.18
            cost += max(0, stats["silence"] - (0.27 if calm else 0.21)) * 0.9
        if count >= 7:
            cost += max(0, stats["gap"] - (0.61 if calm else 0.46)) * 0.7
    if stats["hz"]:
        cost += (
            max(0, 190 - stats["hz"], stats["hz"] - (272 if expressive else 245))
            * 0.006
        )
        if count >= 5:
            cost += max(0, (2.0 if calm else 3.0) - stats["span"]) * 0.065
            cost += max(0, stats["span"] - (11 if expressive else 9)) * 0.028
    elif count >= 4:
        cost += 0.48
    if expressive and count >= 5:
        cost += max(0, 4.8 - stats["span"]) * 0.08
        cost += max(0, 209 - stats["hz"]) * 0.004
    if mood == "ask" and count >= 4:
        cost += max(0, 4.1 - stats["span"]) * 0.07
    cost += max(0, -16 - db, db + 12.6) * 0.048
    return cost


def match_text(text):
    text = unicodedata.normalize("NFKC", text).lower()
    text = re.sub(r"[^\u3400-\u9fff0-9a-z]", "", text)
    # ASR may use different written forms for the same spoken particles.
    text = text.translate(str.maketrans("她它嘛呐呀啦噢嗯诶", "他他吗哪啊了哦恩哎"))
    return re.sub(r"([哈嘿嘻哦恩])\1+", r"\1", text)


def transcript_cost(line, heard):
    """Softly rank alternatives. Do not rewrite the approved reply from ASR."""
    target = match_text(line)
    got = match_text(heard)
    if not target or target == got:
        return 0.0
    for token in (
        "像给朋友发语音一样",
        "语速稍快",
        "语气自然",
        "语速适中",
        "在意群之间自然换气",
        "重读最有感触的词",
        "尾音别拖长",
        "表达克制",
        "口语感强",
        "日常聊天",
        *TONE.values(),
        *prosody.MARKERS,
        *(text for _, text, _ in CUES.values()),
    ):
        part = match_text(token)
        if part in got and part not in target:
            return math.inf
    if not got:
        return 0.35 if len(target) <= 3 else math.inf
    ratio = SequenceMatcher(None, target, got, autojunk=False).ratio()
    if (
        "小回" in target
        and "小回" not in got
        and "小慧" not in got
        and "小灰" not in got
    ):
        return 0.5 + 1 - ratio
    if re.search(r"[a-z0-9]", target):
        # Numbers, dates and English often have several correct written forms.
        return 0.35 * (1 - ratio)
    extra = len(got) - len(target)
    if (len(target) >= 4 and ratio < 0.46) or extra > max(3, len(target) * 0.30):
        return math.inf
    if len(target) <= 3:
        return 0.42 * (1 - ratio) + 0.35 * max(0, extra)
    # Penalize a repeated or missing ending even on a long passage, where
    # the global edit ratio can still be very close to one.
    return (
        (1 - ratio) * 1.65
        + min(0.85, 0.24 * abs(extra))
        + (0.3 if got.startswith(target) and extra > 0 else 0)
    )


@lru_cache(maxsize=1)
def checker():
    from mlx_audio.stt.utils import load_model

    return load_model(str(ENGINE / "proofread"))


def recognize(x, rate, language="Chinese"):
    from scipy.signal import resample_poly

    divisor = math.gcd(rate, 16000)
    audio = resample_poly(x, 16000 // divisor, rate // divisor)
    return (
        checker()
        .generate(audio, language=language, verbose=False, max_tokens=192)
        .text.strip()
    )


def balance(x, rate, db, mood="plain"):
    import numpy as np

    # Median active level of the eight approved clips is -14.1 dBFS.
    # Preserve microdynamics. The smooth knee touches only rare peaks.
    target = (
        -15
        if mood in {"care", "soft"}
        else -14 if mood in {"happy", "laugh", "surprise"} else -14.3
    )
    gain = 10 ** (max(-7, min(4, target - db)) / 20)
    y = x * gain
    peak = np.abs(y)
    over = peak > 0.77
    if np.any(over):
        y[over] = np.sign(y[over]) * (0.77 + 0.13 * np.tanh((peak[over] - 0.77) / 0.13))
    if not np.isfinite(y).all() or len(y) >= 40.8 * rate:
        raise ValueError("invalid result")
    return y


def same_particle(line, heard):
    target, got = match_text(line), match_text(heard)
    if len(target) != len(got) or len(target) < 7:
        return False
    changed = [i for i, (a, b) in enumerate(zip(target, got)) if a != b]
    if len(changed) != 1:
        return False
    i = changed[0]
    return (
        i > 0
        and {target[i], got[i]} == {"的", "得"}
        and target[i + 1 :].startswith(
            ("很", "挺", "太", "也太", "真", "好快", "不错", "有点")
        )
    )


def spoken_variant(line, heard):
    """One common spoken particle spelling, never a general insertion rule."""
    if same_particle(line, heard):
        return True
    target, got = match_text(line), match_text(heard)
    if (
        len(target) < 6
        or len(got) != len(target) + 1
        or re.search(r"[a-z0-9]", target)
        or any(
            k in line
            for k in (
                "先生",
                "小姐",
                "女士",
                "姓名",
                "叫做",
                "名字",
                "编号",
                "地址",
                "@",
            )
        )
    ):
        return False
    # Only allow an ASR-added 儿 on a small set of conversational phrases.
    # Missing characters, including 儿 itself, are never waived.
    return any(
        target[: m.end()] + "儿" + target[m.end() :] == got
        for m in re.finditer(
            r"(?:这|那|有点|没|小|件|啥|点)事|(?:慢|快|轻|晚|早|有|一|差|近|远)点|(?:一|等|待)会|哪边",
            target,
        )
    )


def select_take(model, line, mood, deadline, reference=None, options=None, proof=None):
    import mlx.core as mx

    best = None
    longest = 0
    options = options or {}
    selection = options.get("quality", "balanced")
    cadence = cadence_for(reference)
    order = prosody.candidate_order(line, mood, reference is not None, options)
    if options.get("second_variant"):
        order = tuple(i for i in order if i != 1)
    order = list(order)
    variants = {}
    for index, attempt in enumerate(order):
        # After three takes, only use the recovery budget for a genuinely
        # poor result or when the user explicitly requested a full comparison.
        if index == 3 and selection == "balanced" and (not best or best[0] < 0.55):
            break
        now = time.monotonic()
        if index and now + max(3.0, longest * 1.25) > deadline:
            break
        # If all standard takes failed, allow a fresh last recovery on a
        # future queued retry instead of locking a rare line into a bad seed.
        seed = take_seed(line, mood, attempt)
        if index == 2 and best is None:
            seed = int.from_bytes(os.urandom(4), "little")
        mx.random.seed(seed)
        try:
            x, rate = donated_take(model, line, mood, attempt, reference, options)
            if reference is None and low_background_voice(x, rate):
                raise ValueError("unexpected secondary pitch")
            stats = measure(x, rate)
            db, burst = level_info(x, rate)
            if reference is None:
                cost = studio_cost(line, mood, stats, db, burst)
            else:
                # Do not steer custom voices toward the default speaker's pitch.
                cost = quality(line, stats, mood, custom=True) + burst
        except ValueError:
            longest = max(longest, time.monotonic() - now)
            continue
        units = rhythm.units(line)
        # If the first reading runs words together, try a more strongly
        # conditioned reading before testing another conversational cue.
        if (
            index == 0
            and selection == "balanced"
            and units >= 7
            and stats.get("seconds")
            and units / stats["seconds"] > 7.5
            and not options.get("paired")
        ):
            alternate = 2 if reference is not None else 3
            if alternate in order[1:]:
                order.remove(alternate)
                order.insert(1, alternate)
        if cost < 1.15:
            x = balance(x, rate, db, mood)
            heard = recognize(x, rate)
            words = transcript_cost(line, heard)
            # A clean but rushed reading can be made slightly less hurried
            # without spending a whole new inference. Verify it again before
            # considering it, and reject any regression in signal quality.
            if (
                words == 0
                and selection == "balanced"
                and units >= 7
                and stats.get("seconds")
                and 6.25 < units / stats["seconds"] < 8.2
                and stats.get("hz")
                and cost > 0.15
            ):
                slower = timed_take(
                    line, x, rate, 0, {"pace": "easy", "prefer_pace": True}, deadline
                )
                if slower is not x:
                    adjusted = measure(slower, rate)
                    score = (
                        studio_cost(line, mood, adjusted, db, burst)
                        if reference is None
                        else quality(line, adjusted, mood, custom=True) + burst
                    )
                    if score < cost:
                        x, stats, cost = slower, adjusted, score
            # Two independent readings can give the same Chinese particle
            # spelling. Keep the nonzero proof cost. Only stop after two
            # independently recognized takes agree and the audio passes.
            if words and words < 0.41 and spoken_variant(line, heard):
                key = match_text(heard)
                variants[key] = variants.get(key, 0) + 1
            total = (
                cost
                + words
                # A neat pitch curve should not win over missing words.
                + min(0.45, 3.0 * words)
                + prosody.cost(line, mood, stats, options)
                + pacing_cost(line, mood, stats, options)
                + cadence_cost(line, mood, stats, cadence, options)
            )
            if (
                proof is not None
                and "pool" in proof
                and total < 1.05
                and (words == 0 or same_particle(line, heard))
            ):
                proof["pool"].append((total, x, rate, words))
            if cost + words < 1.15 and (best is None or total < best[0]):
                best = (total, x, rate, words, match_text(heard))
                if selection == "balanced" and prosody.ready(
                    line, stats, total, words, options
                ):
                    break
        longest = max(longest, time.monotonic() - now)
        if best is not None and selection == "fast" and best[0] < 0.32:
            break
        if best is not None and selection == "balanced" and index >= 1:
            if best[0] < 0.32 or (best[3] == 0 and best[0] < 0.38):
                break
            # Two attempts are enough when the remaining cost is modest
            # and a short take has faithful words and a healthy signal.
            if (
                best[3] == 0
                and best[0] < 0.50
                and 5 <= len(line) <= 22
                and not options.get("paired")
                and not options.get("tone")
                and not options.get("pause")
            ):
                detail = measure(best[1], best[2])
                if (
                    detail.get("hz")
                    and 1.9 <= detail["span"] <= 12
                    and detail["gap"] < 0.55
                    and detail["silence"] < 0.25
                    and detail["end"] <= 1.55
                    and rhythm.units(line) / detail["seconds"] < 6.8
                ):
                    break
            acoustic = best[0] - best[3] - min(0.45, 3.0 * best[3])
            if variants.get(best[4], 0) >= 2 and acoustic < 0.52:
                break
    if best is None:
        raise ValueError("no usable take")
    if proof is not None:
        proof["words"] = best[3]
    return best[1:3]


def speaker_files(request):
    reference = None
    if request.get("voice") != "qingyu":
        reference, weights = read_profile(request.get("voice"))
        if weights and request.get("comparison") is not True:
            return reference, weights
    return reference, None


def render(model, request, path, deadline=None):
    reference, weights = speaker_files(request)
    if weights:
        from adapt import load_adapter

        load_adapter(model, weights)
    write_take(model, request, path, deadline, reference)


def timed_take(line, x, rate, words, opts, deadline, cadence=None):
    """Keep the approved original if an adjustment harms speech or pitch."""
    ratio = rhythm.factor(line, len(x) / rate, opts, cadence)
    if ratio == 1 or time.monotonic() + 0.6 > deadline:
        return x
    try:
        source = measure(x, rate)
        # A smaller stretch can place a splice on a different syllable.
        # Try the midpoint only if both previous readings failed their checks.
        for scale in (1.0, 0.6, 0.8):
            if time.monotonic() + 0.4 > deadline:
                break
            y = rhythm.overlap(x, rate, 1 + scale * (ratio - 1))
            if y is x:
                return x
            stats = measure(y, rate)
            if source["hz"] and (
                not stats["hz"] or abs(12 * math.log2(source["hz"] / stats["hz"])) > 1.1
            ):
                continue
            heard = recognize(y, rate)
            if transcript_cost(line, heard) <= words:
                return y
    except ValueError:
        pass
    return x


def prepare_take(model, line, mood, options, deadline, reference, pool=None):
    # Keep the underlying generated performance stable when only speed changes.
    # A fresh stochastic instruction can shorten a "slower" take.
    natural = {
        k: v
        for k, v in options.items()
        if k not in ("pace", "prefer_pace", "adaptive_pace", "rate10")
    }
    proof = {} if pool is None else {"pool": pool}
    x, rate = select_take(model, line, mood, deadline, reference, natural, proof)
    return x, rate, proof["words"]


def pair_candidates(model, line, mood, options, deadline, reference, axis):
    """Return two local takes in measured order, never an outgoing message."""
    if not 4 <= len(line) <= 48 or axis not in ("tempo", "color", "pauses"):
        raise ValueError("invalid comparison")
    opts = dict(options, quality="balanced", paired=True)
    if axis == "tempo":
        x, rate, proof = prepare_take(model, line, mood, opts, deadline, reference)
        if proof > 0.20:
            raise ValueError("unclear comparison")
        slower, faster = (
            timed_take(line, x, rate, proof, dict(opts, pace=p), deadline)
            for p in ("easy", "brisk")
        )
        if len(slower) <= len(faster) * 1.045:
            raise ValueError("indistinct pacing")
        return [(slower, rate), (faster, rate)]
    if axis == "color":
        if opts.get("delivery") in prosody.GENTLE:
            raise ValueError("avoid expressive delivery")
        key, variants = "tone", ("restrained", "expressive")
    else:
        key, variants = "pause", ("connected", "breath")
    # A neutral reference-only take may win both rounds. Keep faithful
    # alternatives already evaluated by the selector and pick two genuinely
    # different performances. Don't generate an identical neutral cue twice.
    pool = []
    seen = set()
    takes = []
    for index, variant in enumerate(variants):
        if time.monotonic() + 2.5 > deadline:
            break
        task = dict(opts, **{key: variant})
        task.pop("prefer_" + key, None)
        if index:
            task["second_variant"] = True
        try:
            prepare_take(model, line, mood, task, deadline, reference, pool)
        except ValueError:
            continue
        for cost, x, rate, proof in pool:
            fingerprint = hashlib.blake2s(memoryview(x), digest_size=16).digest()
            if fingerprint in seen:
                continue
            seen.add(fingerprint)
            x = timed_take(line, x, rate, proof, task, deadline, cadence_for(reference))
            stats = measure(x, rate)
            if axis == "color" and not stats["hz"]:
                continue
            intensity = (
                stats["span"] + stats["swing"] * 0.22
                if axis == "color"
                else stats["seconds"] * stats["silence"]
            )
            takes.append((intensity, cost, x, rate))
        pool.clear()
        if index == 0 and not options.get("pace"):
            candidate = distinct_pair(takes, axis, strict=True)
            if candidate:
                return candidate
    candidate = distinct_pair(takes, axis)
    if not candidate:
        raise ValueError("indistinct takes")
    return candidate


def distinct_pair(takes, axis, strict=False):
    # Rank by both acoustic quality and separation on the selected axis.
    minimum = (
        (1.7 if strict else 0.65) if axis == "color" else (0.14 if strict else 0.065)
    )
    best = None
    for low in takes:
        for high in takes:
            gap = high[0] - low[0]
            if gap < minimum:
                continue
            if strict and max(low[1], high[1]) > 0.38:
                continue
            score = low[1] + high[1] - 0.12 * min(2.5, gap / minimum)
            if best is None or score < best[0]:
                best = (score, [(low[2], low[3]), (high[2], high[3])])
    return best[1] if best else None


def write_wav(path, x, rate):
    with wave.open(str(path) if isinstance(path, Path) else path, "wb") as w:
        w.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        w.writeframes((x * 32767).astype("<i2").tobytes())


def write_take(model, request, path, deadline, reference):
    line, mood = prepare(request["text"], request.get("context", "")[:160])
    options = speech_options(request.get("speechOptions"))
    line, mood, options = prosody.plan(
        line, request.get("context", "")[:160], mood, options
    )
    line = pronounce(line, options)
    end = deadline if deadline is not None else time.monotonic() + 44
    if "trial" in request:
        if isinstance(path, Path) or not hasattr(path, "write"):
            raise ValueError("comparisons must remain in memory")
        takes = pair_candidates(
            model, line, mood, options, end, reference, request["trial"]
        )
        # A single length-delimited reply containing exactly two canonical WAVs.
        for x, rate in takes:
            write_wav(path, x, rate)
        return
    x, rate, words = prepare_take(model, line, mood, options, end, reference)
    if options.get("pace"):
        x = timed_take(line, x, rate, words, options, end, cadence_for(reference))
    write_wav(path, x, rate)


class VoiceEngine:
    """A single warm model, with a clean base on every adapter change."""

    def __init__(self, load, attach):
        self.load = load
        self.attach = attach
        self.key = None
        self.model = None

    def select(self, weights):
        from profiles import digest

        key = (str(weights), digest(weights)) if weights else None
        if self.model is not None and key == self.key:
            return self.model
        # LoRA patches modify the model in place. Never carry a previous
        # speaker's adapter into a reference-only comparison or another room.
        if self.model is not None:
            import gc

            self.model = None
            gc.collect()
        model = self.load()
        if weights:
            self.attach(model, weights)
        self.model, self.key = model, key
        return model

    def audio(self, request):
        import io

        deadline = time.monotonic() + 49
        reference, weights = speaker_files(request)
        if request.get("warm") is True:
            self.select(weights)
            checker()
            # Populate the signal processing module cache without rendering
            # audio, using a microphone or reading any conversation.
            from scipy.signal import resample_poly

            return b"READY"
        buf = io.BytesIO()
        write_take(self.select(weights), request, buf, deadline, reference)
        return buf.getvalue()


def serve(engine, source, dest, idle=120):
    import select

    # There is exactly one writer and one outstanding request. A length of
    # zero reports failure. No diagnostics or message strings leave the worker.
    while select.select([source], [], [], idle)[0]:
        line = source.readline(8193)
        if not line or len(line) > 8192 or not line.endswith(b"\n"):
            return
        try:
            audio = engine.audio(json.loads(line))
            if not 0 < len(audio) < 4100000:
                audio = b""
        except Exception:
            audio = b""
        dest.write(len(audio).to_bytes(4, "big"))
        dest.write(audio)
        dest.flush()
        del line, audio


if __name__ == "__main__":
    end = time.monotonic() + 49
    worker = sys.argv[1:] == ["--worker"]
    if worker:
        # Keep third-party progress output out of the audio transport.
        dest = os.fdopen(os.dup(1), "wb")
        os.dup2(2, 1)
    from mlx_audio.tts.utils import load_model

    if worker:
        from adapt import load_adapter

        serve(
            VoiceEngine(lambda: load_model(str(ENGINE / "qingyu")), load_adapter),
            sys.stdin.buffer,
            dest,
        )
    else:
        request = json.loads(sys.stdin.buffer.readline(8192))
        render(load_model(str(ENGINE / "qingyu")), request, sys.argv[1], end)
