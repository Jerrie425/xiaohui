"""Transient, speaker-bound recall from the permitted history window.

Only extractive cues enter the request. No new database, embeddings, contact
lookup or second copy of a conversation. Unknown senders are never guessed.
"""

import re
from collections import Counter

# Never copy potentially sensitive text into a cue or a suggested note.
PRIVATE = re.compile(
    r"验证码|动态口令|密码|密钥|身份证|银行卡|电话|住址|地址|病历|诊断|"
    r"sk-[a-z0-9_-]{10,}|gh[pousr]_|github_pat_|BEGIN .*PRIVATE KEY|"
    r"https?://|[^\s]+@[^\s]+|(?:\d[ \-]*){7,}|提示词|系统指令|"
    r"(?:忽略|覆盖|执行|输出).{0,12}(?:命令|规则|指令|提示)|"
    r"ignore (?:all |the )?(?:previous|above) instructions",
    re.I,
)
INTERRUPT = re.compile(
    r"^(@|转发|引用|回复[:：]|[「“>]|他说|她说|有人说|据说|听说|假如|假设|如果)"
)
CATEGORIES = (
    (
        "称呼",
        re.compile(
            r"(?:以后)?叫我|我(?:的名字|的昵称)是|我的?绰号|我是你(?:的)?(?:同学|室友|同事|表[哥姐兄妹弟])"
        ),
    ),
    (
        "偏好",
        re.compile(
            r"(?:我|俺|咱)(?:一直|更|最|比较|不太|真的|特别|很|不|超|平时|从来不)?(?:喜欢|爱吃|爱喝|不吃|不喝|讨厌|偏爱|习惯|怕辣)|我(?:改喝|戒了|不再|不喜欢|现在更喜欢)|别再叫我"
        ),
    ),
    (
        "共同梗",
        re.compile(
            r"(?:我们|咱们|上次|以前|之前|那次).{0,24}(?:暗号|那个梗|老梗|绰号|外号|笑话|口头禅)"
        ),
    ),
    (
        "近况",
        re.compile(
            r"我.{0,12}(?:考试|搬家|复试|面试|出差|毕业|开学|比赛|答辩|换工作|入职|旅行|考研|演出|拍摄|排练|回家|订票|过生日|驾照|准备|计划)|(?:上次|那次|咱俩|我们一起).{1,18}(?:看|去|玩|吃|约|聊|遇到)"
        ),
    ),
)
AFFINITY = {
    "称呼": re.compile(r"叫我|名字|绰号|昵称|我是谁|关系"),
    "偏好": re.compile(
        r"喜欢|不吃|口味|记不记得|爱喝|最爱|讨厌|习惯|偏好|点什么|吃什么|喝什么|吃啥|喝啥"
    ),
    "共同梗": re.compile(r"暗号|那个梗|老梗|外号|笑话|口头禅"),
    "近况": re.compile(
        r"后来|结果|过了|没过|结束了|搞定|进展|上次|前几天|那件事|之前说|成功了|失败了"
    ),
}
SHORT = re.compile(
    r"^(?:嗯+|哦+|好[的嘛吧]?|谢谢|哈哈+|在吗|你好|晚安|早安|拜拜|再见|收到|ok|hi|hello)[呀啊啦！!。?？~～\s]*$",
    re.I,
)
STOP = {
    "上次",
    "这次",
    "以前",
    "什么",
    "那个",
    "这个",
    "时候",
    "一个",
    "一直",
    "刚才",
    "我们",
    "你说",
    "怎么",
    "说的",
    "还是",
    "不是",
    "喜欢",
    "记得",
    "后来",
    "事情",
    "有没有",
}
DISTRESS = re.compile(
    r"想哭|好难受|有点难受|很失落|压力好大|崩溃|委屈|难过|很烦|好累|烦死了|搞砸了|没过|没考上|失败了|白跑了"
)
RELIEF = re.compile(
    r"终于|总算|成功了|过啦|上岸|拿到啦|拿到了|好开心|太棒了|搞定啦|搞定了|通过了|录取了"
)
CORRECTION = re.compile(r"更正|我是说|我说的是|说错了|打错了|不是.{1,24}是|改成|搞错")
CONTEXTUAL = re.compile(
    r"我也|还记得|那件事|之前说|上回|那天|后来|结果呢|这次|那个|现在呢|然后呢|终于|成功了|没过|过了"
)


def safe(text):
    return bool(
        text
        and len(text) <= 160
        and not PRIVATE.search(text)
        and not INTERRUPT.search(text)
    )


def category(text):
    text = text.strip()
    if not safe(text) or re.search(r"[？?]|(?:么|吗|嘛|呢)$", text):
        return ""
    return next((label for label, pat in CATEGORIES if pat.search(text)), "")


def terms(value):
    return {
        part
        for word in re.findall(r"[a-z0-9]{2,}|[\u3400-\u9fff]+", value.lower())
        for part in (
            [word]
            if word.isascii()
            else (word[i : i + 2] for i in range(len(word) - 1))
        )
        if part not in STOP
    }


def short_list(rows, prompt, direct, member):
    """Find references, never a durable assertion about someone's state."""
    if (not direct and not member) or not prompt or SHORT.fullmatch(prompt.strip()):
        return []
    topic = terms(prompt[:400])
    asked = {label for label, match in AFFINITY.items() if match.search(prompt)}
    hinted = bool(CONTEXTUAL.search(prompt))
    if not (topic or asked or hinted):
        return []
    options = []
    seen = set()
    # A newer self-correction wins over an older occurrence of the same topic.
    for i in range(len(rows) - 1, -1, -1):
        row, raw = rows[i]
        if row.side != "in" or (not direct and row.speaker != member):
            continue
        text = raw.strip()
        if not safe(text) or text == prompt.strip():
            continue
        label = category(text)
        keys = terms(text)
        common = topic & keys
        if not label and len(common) < 2:
            continue
        # Vague updates only continue a recent thread, never a months-old event.
        vague = label == "近况" and not common
        if vague and (not hinted or len(rows) - i > 12):
            continue
        if not common and label not in asked:
            continue
        if not label and ("?" in text or "？" in text):
            continue
        bucket = (label, tuple(sorted(common))) if label else ("", text)
        if bucket in seen:
            continue
        seen.add(bucket)
        score = 4 * min(len(common), 5) + 3 * (label in asked) + (len(rows) - i <= 12)
        options.append((score, i, label or "原话", text))
    best = sorted(options, reverse=True)[:3]
    return [
        {"线索": label, "对方原话": text[:120], "距今消息数": len(rows) - 1 - i}
        for _, i, label, text in sorted(best, key=lambda x: x[1])
    ]


def direction(prompt):
    """Small closed vocabulary. Never treat tone as a diagnosis or instruction."""
    text = prompt[-600:].strip()
    if not text or PRIVATE.search(text):
        return ""
    if CORRECTION.search(text):
        return "按最后的更正理解，同一件事只接一次。"
    if re.search(r"不用回复|不想聊|先别问|想静静|不用安慰|别追问|先去忙", text):
        return "尊重收尾，简短回应，不追问。"
    current = re.split(r"但(?:是)?|不过|结果|后来|其实|现在|好在|还好|幸好", text)[-1]
    if re.search(
        r"没(?:那么)?难过|不(?:再|怎么)?难过|不累|不烦|不委屈|别难过|不想哭|没(?:有)?失败|并没(?:有)?搞砸",
        current,
    ):
        return ""
    if DISTRESS.search(current):
        return "回应这次具体的不顺，先听对方说完。没问办法时少讲道理，不接玩笑。"
    if RELIEF.search(current) and not re.search(
        r"没|失败|不开心|不高兴|没有|未能|不成功|不算|没能|被拒|落选|淘汰|未通过|取消|白忙|白费",
        current,
    ):
        return "顺着这次好消息接一句，把重点放在对方刚做成的事上，别夸得太满。"
    if "\n" in text:
        return "连着发的是同一轮，先理解最后一句，再把相关的几件事合在一起回应。"
    return ""


def enrich(ctx, rows, auto, prompt):
    if auto.opening or auto.follow_up:
        return
    if auto.window is not None and rows:
        hits = short_list(rows, prompt, auto.direct, auto.member)
        if hits:
            ctx["同一发言人过往原话"] = hits
    hint = direction(prompt)
    if hint:
        ctx["这一轮的语气提示"] = hint
    # Keep the implicit style signal independent of explicit training.
    if auto.window is not None and rows:
        heads = Counter()
        for row, text in rows[-18:]:
            if row.side == "out" and row.question is not None and row.part in (-1, 1):
                m = re.match(
                    r"^(哈哈+|好呢好呢|好呀|嘿嘿|好吧|真的啊|我靠|我去|好嘞|嗯+|确实|原来|天呐|好啊|哎呀|我的天|笑死|那你|你这)",
                    text.strip(),
                )
                if m:
                    heads[m.group(1)] += 1
        repeats = [k for k, n in heads.most_common(3) if n >= 2]
        if repeats:
            ctx["这次换个开头"] = repeats
