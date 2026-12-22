"""Owner-approved goodnight reply for incoming turns in enabled rooms."""

import re
import unicodedata

ANSWER = "晚安，做个好梦"

# A direct wish may start/end a longer message. Restrict colloquial
# departures to a clause ending, so e.g. 睡觉的时候 is not a farewell.
ENDING = (
    r"(?:[去喽嘛咯咧噜咩辽了辣啦哈哦啊丫呀鸭哟呢吧叭呐哒噢喔惹诶吖~!。,.…\s]"
    r"|各位|小回|亲们|大家|宝宝|宝贝|朋友们|拜拜|明天见|明儿见|晚点聊|明天聊|明天再聊|明天再说|zzz)*$"
)
DIRECT = re.compile(
    r"晚\s*安+(?!排|装|全|静|心|抚|慰|定|检|置|稳|顿|宁|保|眠药)"
    r"|(?<![a-z])(?:good[\s-]*ni(?:ght|te)|nighty[\s-]*night|sweet\s+dreams|gn|wan[\s-]*an)(?![a-z])"
    r"|(?<![a-z])ni(?:ght|te)(?:[!.,\s~]*$)",
    re.I,
)
WISH = re.compile(
    DIRECT.pattern + r"|(?<![平早午])安安(?=" + ENDING + r")"
    r"|好梦|美梦|早(?:一)?点(?:儿)?(?:睡|休息|歇)|早些(?:睡|休息)|好好睡|乖乖睡"
    r"|睡个(?:好|好好|香|香香|美|美美|安稳|舒舒服服的|美美的)觉|一夜好眠|做个甜甜的梦|祝你安眠"
    r"|(?:[我你咱]|咱们|大家)?(?:就|要|都|也)?(?:先|准备|打算|该|快|要|得|赶紧|乖乖)?去(?:睡觉觉?|睡|碎觉|休息|歇着|歇息|呼呼)"
    r"|(?:我|咱们|大家|你)?(?:先|该|要|准备|打算|快|赶紧)(?:睡觉觉?|睡|碎觉|休息|歇息|就寝|呼呼)"
    r"|(?:睡觉觉?|碎觉觉?|睡了|睡[啦咯吧喽叭去噜辣辽惹]|就寝|歇息了|休息啦|呼呼去|睡觉去|睡睡)(?="
    + ENDING
    + r")",
    re.I,
)
MENTION = re.compile(
    r"晚安(?:后|之前|之后|以后|的时候|是.{0,3}歌)|(?:^|我|今晚)(?:不再?|没(?:有)?)(?:跟你|对你)?说(?:过)?晚安|(?:叫|名为)[《「]?晚安|《晚安》|聊聊晚安"
    r"|英文怎么说|怎么说.{0,3}晚安|用什么语言|英文是|英语是|的(?:英文|英语|意思|含义|拼音|日语|法语|反义词)|歌词|是什么歌|文案|晚安曲|晚安故事|晚安面膜"
    r"|翻译|原样|一字不改|复述|书名|片名|读音|怎么(?:读|写|拼|翻译|用英语说)|哪首歌|歌名|用.{1,8}[语文]怎么说|什么(?:意思|含义)|是什么意思|含义是|为什么叫|怎么回(?:他|她|别人|复)|对方说|别人(?:跟我)?说|(?:她|他)跟我说|怎么给[他她]|帮我写|不要(?:再)?(?:跟我|对我)?说晚安|别(?:再)?(?:跟我|对我)?说晚安"
)
NOT_LEAVING = re.compile(
    r"睡觉?再(?:去|吃|做|说|走|看)|哪(?:儿|里)?睡|睡(?:宿舍|沙发|地上|酒店|哪|床上|我家|你家)|睡一会|睡会儿|睡一小会|[上中下]午.{0,4}睡"
    r"|已经睡了|刚刚?睡了|早就睡|正在睡|还在睡|(?:昨天|昨晚|今早|早上|白天).{0,14}(?:好梦|美梦)|做了(?:一)?个(?:好梦|美梦)|做什么美梦|做梦"
    r"|睡(?:了|过|足|满).{0,5}(?:分钟|小时|一觉|多久)|睡(?:觉)?(?:会|能|要|应该|是否|有助于)|早(?:一)?点睡(?:觉)?(?:的|有|对|能)"
    r"|还没.{0,4}睡|没睡|还不睡|不去睡|不用睡|别睡|不让.{0,3}睡|不该睡|不准睡|还不能睡|不准备睡|睡不着|睡不好|不想睡|不睡了|睡醒|睡多久|睡几个|睡得(?!香)|睡眠|失眠|昨天.{0,10}睡|昨晚.{0,8}睡|是不是睡了|睡了吗|睡了没|睡觉[的时]|什么时候睡|睡觉怎么|好梦(?:想|成真)|美梦成真|没法睡|不能睡|睡到|(?:孩子|宝宝|猫|狗|爸|妈|室友|同事|朋友|他|她|它)(?:已经|都|刚|也|在|要|去|先|准备|打算|快|就|还|该|得)*睡|午睡|午觉|上课睡|睡觉前|别去睡|不要睡"
)
QUESTION = re.compile(
    r"[?？]|几点|多少|什么|啥|去哪|哪[个天里家儿]|怎么|如何|为什么|为啥|帮我|能不能|记得|要不要|你觉得|好不好|行不行|吗[呀啊呢 ]*$"
)


def remaining(text):
    """None for ordinary messages, an empty string for just a farewell,
    otherwise an independent request to answer before the fixed farewell."""
    text = unicodedata.normalize("NFKC", text).strip()
    text = re.sub(
        r"\[(?:月亮|睡|晚安|困|爱心)\]",
        lambda m: "晚安" if m[0] == "[晚安]" else "",
        text,
    )
    text = re.sub(r"[🌜🌛🌚🌝🌙💤😴🥱✨❤💕💗🛌🌃💫🥰😘\ufe0f]+", " ", text).strip()
    if not text or not WISH.search(text):
        return None
    matched = False
    other = []
    for part in re.split(r"(?<=[!?。！？\n,，;；])", text):
        part = part.strip()
        if not part:
            continue
        m = WISH.search(part)
        if (
            not m
            or MENTION.search(part)
            or (NOT_LEAVING.search(part) and not DIRECT.search(part))
        ):
            other.append(part)
            continue
        if (
            re.search(
                r"(?:你|他|她|大家|小回).{0,4}睡(?:了|觉)?[没吗嘛？?]|睡觉[吗没?？]|还睡",
                part,
            )
            and "晚安" not in part
        ):
            other.append(part)
            continue
        matched = True
        # Keep an independent question on either side of a sign-off, including
        # punctuation-free WeChat transcripts.
        before = part[: m.start()].strip()
        after = re.sub(
            r"^[啦了咯呐呀呢啊吧哦哈喽哟嘛安~!?。,.\s]+", "", part[m.end() :]
        )
        if (
            before
            and QUESTION.search(before)
            and not re.search(r"说|回|道|给|跟|祝|来句|来个|听|送|讲|欠", before)
        ):
            other.append(before)
        if (
            after
            and QUESTION.search(after)
            and not re.fullmatch(
                r"(?:吗|呢|好吗|好嘛|行不行|好不好|可以吗|行吗|可不可以|行不)[呀啊啦哇呢嘛~!?？。,. ]*",
                after,
            )
        ):
            other.append(after)
    if not matched:
        return None
    rest = "\n".join(other).strip("，, \n")
    return rest if QUESTION.search(rest) else ""


def finish(reply):
    text = reply.strip()
    if text.upper() == "PAUSE":
        return text
    text = re.sub(
        r"(?:[，,\s。!！~～]*(?:晚安[安了哈呀啦啊哦呐呢喽咯]*|好梦|早点睡|做个好梦|good\s*night))+[！!。~～\s]*$",
        "",
        text,
        flags=re.I,
    ).strip()
    if not text:
        return ANSWER
    room = 1800 - len(ANSWER) - 1
    if len(text) > room:
        end = max(text.rfind(mark, 0, room) for mark in "。！？!?")
        text = text[: end + 1 if end > room // 2 else room].rstrip()
    return text + ("" if text[-1] in "。!?！？…" else "。") + ANSWER
