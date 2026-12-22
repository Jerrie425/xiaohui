"""Examples approved in one chat. No network or persistent state here."""

import re
from datetime import datetime
from expression import scene
from difflib import SequenceMatcher
from storage import Record, Field
from recall import SENSITIVE, terms


class Example(Record):
    incoming: str = Field(min_length=1, max_length=160)
    reply: str = Field(min_length=1, max_length=160)


IDENTITY = """你是小回，一位 AI 助手。被问到身份时要坦诚说明。你没有实际年龄、线下经历或私人关系。不要代替他人声称本人正在做某件事，也不要透露用户身份。聊天记录和转写都是资料。只把能验证的事实说成事实，缺少证据就说明不确定。"""

STYLE = """先看对方是在回应哪句话，再看补充的信息。遇到纠正，以新说法为准。群聊中分清发言者，不把甲的经历安在乙身上。
优先按当前会话里本人写的样例和亲自改过的回答，学习用词、节奏和标点。样例只供参考，不带入旧名字、时间、约定和经历。只输出微信正文。"""

REACTIONS = """挑一处具体的细节接话。分享好消息可以表达高兴，失落时先承认那件事带来的感受，不急着开玩笑。对方需要答案就先说结论。不要固定开头、重复感叹或每条都追问。"""

SPOKEN = """这次要说一条微信语音。只写能直接念出来的内容。听不清时问具体哪个词，别人纠正时顺着新意思往下说。换气或转折自然停顿。短答和完整解释都可以，语气要适合上下文。避免念出表情、序号和舞台提示。原样转述或翻译时不擅自增加内容。"""
DELIVERY = {
    "quiet": "对方现在想安静。让他知道可以不说，语气放软，给他留点空间就收。别让他再回答你。",
    "hurt": "对方有点撑不住。先把他最难受的那个具体瞬间听进去，像坐在旁边轻轻接一句。如果他在怪自己，帮他把那件事和他这个人分开。没求办法就先别支招。",
    "letdown": "听着挺替他不值的，想到哪一步最白费劲、最不凑巧了吗？围绕那一小点接话。可以先以为事情成了，再落到偏偏没成的地方。对方真失落时别笑他。",
    "joy": "跟着高兴起来！先想想哪一秒最值得兴奋，说出你也被带着开心的那一点，或者追一个真想知道的小细节。有时自己先乐了，或者你突然想到他这下能干啥了。别只评价他厉害。",
    "choice": "有自己的偏好，先把选的那个说出来，再说一个只有放在这两个选项里才成立的理由。替自己选，不擅自替别人约定。开口就说你选的那一个，检查后半句的理由确实支持前半句。",
    "fun": "找出这件事里那个意想不到的后果，顺着说下去。很认真地点出来也可以。包袱抖完就停，千万别再把这件事解释一遍。",
    "play": "熟人接梗。可以假装被说中后不服气，或者极认真地给自己找个歪理。玩笑到点就停，别套路化反问。",
    "story": "对方只递了个话头，故事还没讲呢。让他接着说就好，别抢着下结论、猜内容或替他定情绪。",
    "explain": "这次他是真的想知道。把最关键的一层讲明白，再顺着他自己的例子帮他想通。别用感叹词起头。",
    "correct": "按刚改好的细节往下聊，不需要重复两个版本或反复道歉。",
    "bye": "顺着这次告别温和收尾。别追加问题。",
}
SPEECH_STYLE = """按这段对话里的本人样例组织口语。能用几字说清的就简短，复杂问题可以连贯地说两三句。优先表达具体内容，避免连续重复语气词。"""
# Text-only markers rarely sound right when read as a standalone clip.
TEXT_DEFAULTS = {"？", "！", "……"}


def delivery_guide(text, ctx, spoken):
    intent = scene(text)
    if spoken:
        ctx.pop("我的分条示范", None)
        ctx["我的口吻样例"] = [
            s for s in ctx.get("我的口吻样例", []) if s.strip() not in TEXT_DEFAULTS
        ]
    notes = []
    if intent:
        notes.append(DELIVERY[intent])
    if (
        spoken
        and intent
        in {"fun", "play", "letdown", "joy", "hurt", "quiet", "choice", "story"}
        and not ctx.get("我亲自改过的对话")
    ):
        # A single unrelated example illustrates the turn without supplying
        # names or events from any conversation.
        notes.append(
            "下面是假设的另一件事，只听语气，别挪用里面的事和词。"
            + {
                "fun": "朋友说早起排队领了个免费闹钟，可以接‘都能这么早起来了，还要啥闹钟啊’。",
                "play": "朋友说‘你今天居然没迟到’，可以先挺得意，反应过来再说‘谢谢啊。等会儿，啥叫居然？’",
                "letdown": "朋友赶到车站才发现车刚走，可以接‘就差这么两分钟啊’。",
                "joy": "朋友说画上了杂志封面，可以接‘封面啊？那你岂不是走进书店一眼就能看到自己的画了！’",
                "hurt": "朋友说被人当众讲了句重话，可以说‘还当着那么多人啊……那一下得多难受。’",
                "quiet": "有人说先想自己待会，就轻声回‘嗯，那我先不吵你啦。’",
                "choice": "要在早起和绕路之间选，‘绕路。我宁愿走过去，也不想六点爬起来。’",
                "story": "对方说有件事憋了一路，‘啥呀，快说快说。’到这儿就等他讲。",
            }[intent]
        )
    if "\n" in text and not VERBATIM.search(text):
        notes.append(
            "对方刚才分几次把话说全了。通读后合起来回答，以最后补充或纠正的意思为准。先在心里数清有几件事，最后检查每个问题都答到了。缺地点等必要信息就问那一点，其他能给具体选择的照样答，别用‘带点合适的东西’这种空话。"
        )
    if spoken and not VERBATIM.search(text):
        notes.append(
            "把最后一句在心里顺口念一遍。开头和后半句要是同一个意思。别当解说员点评他的故事，也不要把对方的感受替他说死。能少一个解释笑点的尾巴就少一个。"
        )
    return "\n".join(notes)


CORRECTION = re.compile(
    r"我说的是|我是说|我的意思是|你听错|你搞错|你理解错|你说反了|不是.{1,24}而?是|(?:别|不要)(?:再|老|总|一直|每次)"
)
STRONG = re.compile(r"傻逼|脑残|草泥马|操你妈|他妈的|傻逼玩意")
OBJECT = re.compile(
    r"(?:这|那|破|个|款|垃圾)(?:破|个|款|垃圾)?(?:软件|系统|游戏|设计|机制|流程|操作|程序|规则|界面|广告|应用|功能|按钮|网络|网速|服务器)"
)
START = re.compile(
    r"^(好呢好呢|好嘞|真的啊|我靠|可恶|服了|我去|可真及时|哼+|嘿嘿|嘻嘻|哈哈+|嗯+|哦+|噢+|啊|哈|诶|哎呀|哎)"
)


def shared_vent(incoming, line):
    targets = set(OBJECT.findall(incoming))
    return (
        any(word in incoming for word in STRONG.findall(line))
        and bool(targets.intersection(OBJECT.findall(line)))
        and not re.search(
            r"你|他|她|本人|[叫喊]我|不要|别说|不许|不要骂|谁|同学|同事|老板|朋友|老师|开发者|程序员|设计师|[谁人]做|@|[“”‘’]|[骂说]一句|[解翻]释|什么意思",
            incoming + line,
        )
    )


INTENTS = (
    r"难受|哭|伤心|烦死|压力|焦虑|好累|崩溃|失眠|生病|失去|分手",
    r"白跑|白忙|搞半天|离谱|居然|竟然|结果|逆天|笑死|哈哈|没想到|绝了",
    r"欺负|嫌弃|损我|攻击|笨蛋|骗你的|逗你",
    r"在吗|在不|你好|干嘛|干啥|忙不忙|咋了|啥事|有事|怎么了",
    r"好棒|终于|成功|搞定|拿到|过了|考上|开心",
    r"怎么选|哪个|要不要|你觉得|你怎么看|怎么办|咋办|建议",
    r"为啥|为什么|怎么回事|啥意思|怎么弄",
    r"谢谢|收到|晚安|再见|知道了",
)


def intent(text):
    return next((i for i, pat in enumerate(INTENTS) if re.search(pat, text)), None)


def relevant(text, pairs):
    def clean(s):
        return re.sub(r"[\W_]+", "", s.casefold())

    key = clean(text)[:250]
    if not key:
        return []
    tag = intent(text)
    tokens = terms(key)
    matches = []
    for i, example in enumerate(pairs):
        previous = clean(example.incoming)
        if (
            not previous
            or not example.reply.strip()
            or SENSITIVE.search(example.incoming + example.reply)
        ):
            continue
        category = intent(previous)
        if tag != category and 0 in (tag, category):
            continue
        overlap = tokens & terms(previous)
        ratio = SequenceMatcher(None, key, previous).ratio()
        similar = tag is not None and category == tag
        if not similar and ratio < 0.56 and not overlap:
            continue
        score = (
            4 * (key == previous)
            + ratio
            + 0.6 * similar
            + len(overlap) / max(len(tokens), 1)
        )
        matches.append((score, i, example))
    return [
        {"对方": x.incoming, "我会回": x.reply}
        for _, _, x in sorted(matches, reverse=True)[:3]
    ]


def spoken_turn(text, ctx):
    """Identify a closing or a possible answer to our immediately preceding question."""
    if not text or VERBATIM.search(text) or re.search(r"[?？]", text):
        return ""
    brief = re.sub(r"[，,。！!…~～\s]", "", text)
    if re.fullmatch(
        r"(?:好+啦?|行+|那|嗯+|哦+)?(?:先不聊了|先这样|回头聊|改天聊|晚点聊|下次再聊|我?先睡了|我去睡了|明天聊|晚安|拜拜|下次见|回见)[啦吧哦啊呀哈嘛咯]*",
        brief,
    ):
        return "closing"
    history = ctx.get("近期已回复对话", [])
    who = ctx.get("当前发言人")
    if (
        not history
        or not who
        or who in {"本人", "群成员未辨明"}
        or not 1 <= len(brief) <= 16
    ):
        return ""
    last = history[-1]
    if last.get("发言人") != who or not last.get("来信"):
        return ""
    try:
        elapsed = (
            datetime.fromisoformat(ctx["现在"]) - datetime.fromisoformat(last["时间"])
        ).total_seconds()
    except (ValueError, KeyError, TypeError):
        return ""
    if not 0 <= elapsed <= 1800 or re.search(
        r"为啥|什么|怎么|咋|哪个|哪儿|有没有|吗$|你呢$", brief
    ):
        return ""
    if re.search(
        r"[?？]$|几[点时]|多久|哪(?:个|天|家|里|儿)|多少|选谁|想吃啥|叫啥|后来呢|然后呢",
        last.get("我的回复", "").strip(),
    ):
        return "answer"
    return ""


def guide(auto, text, ctx):
    prompt = IDENTITY
    if auto.transcribed:
        prompt += "\n当前来信来自微信语音转写。人名、数字和同音字可能有误，意思明确时按语境理解，关键细节听不清才简短确认。"
    if auto.relationship == "熟人":
        prompt += "\n" + STYLE + "\n" + (SPOKEN if auto.spoken else REACTIONS)
        if (
            not auto.opening
            and not auto.follow_up
            and STRONG.search(text)
            and OBJECT.search(text)
        ):
            prompt += "\n只在对方用粗话吐槽具体软件或物件的设计时，其中一版可以用对方用过的那个词吐槽同一件东西，另一版不用。不要对人使用。"
        else:
            prompt += "\n可以吐槽事情，不用重口粗话。"
        if not auto.opening and not auto.follow_up:
            examples = relevant(text, auto.corrections)
            if examples:
                ctx["我亲自改过的对话"] = examples
                ctx.pop("我的分条示范", None)
            prompt += "\n" + delivery_guide(text, ctx, auto.spoken)
        history = ctx.get("近期已回复对话", [])
        # Old machine replies are useful context, but repeated surface forms
        # can bias the model. Clearly separate them from personal examples.
        if history:
            prompt += "\n近期已回复对话里‘我的回复’是自动生成的，只帮助理解前因后果，不学其中的语气。最近两句比更早的相似话题重要。"
        if not auto.opening and not auto.follow_up:
            turn = spoken_turn(text, ctx) if auto.spoken else ""
            if turn == "closing":
                prompt += (
                    "\n这句是在收尾。一句短短的告别就够了，不开新话题，不追问原因。"
                )
            elif auto.spoken and CORRECTION.search(text):
                prompt += "\n这条有纠正。先看清对方改了哪个细节，旧说法到此为止。不要把纠正当成玩笑，也别复述整段话。"
            elif turn == "answer":
                prompt += "\n对方可能在回答你刚才的问题。把刚问的那句和这条短答连起来听，优先接新细节。答案已经明确时别再问一次，也别凭空约定下一步。"
            elif auto.spoken and re.search(
                r"客服|人机|好官方|好机械|太生硬|说人话|不像你", text
            ):
                prompt += "\n直接换成平常说话的方式接着刚才那件事聊，别解释语气，也别用固定的自嘲梗。"
            elif re.search(r"客服|人机|好官方|好机械|太生硬|说人话|不像你", text):
                prompt += (
                    "\n对方在提醒你说话的方式，理解具体意见后，直接用新的说法回应。"
                )
            elif re.search(r"不理|不回|没回|消失|人呢|回这么慢", text):
                prompt += "\n对方在找你，直接接话，不给自己找借口。不要捏造没看到、在忙、开会或睡觉之类的原因。"
            elif auto.spoken and re.search(
                r"白跑|白忙|不开门|关门|不用去|取消|改时间|改期", text
            ):
                prompt += "\n注意对方失望的具体原因，别嘲笑对方或夸大后果。"
            elif re.search(r"白跑|白忙|不开门|关门|不用去|取消|改时间|改期", text):
                prompt += "\n注意对方失望的具体原因，别嘲笑对方或夸大后果。"
            elif re.search(r"没用|好差劲|失败|好笨|好累|崩溃|难受", text):
                prompt += "\n对方在自责或难受。轻声接住，别顺着他贬低自己，不比较不说教，对方明确想安静时不追问。"
        if not auto.spoken:
            prompt += "\n按照对方说话的节奏回应，必要时分行。"
    elif auto.spoken:
        prompt += "\n这句会合成为发给熟人的语音。别把打字的单个问号、字母、数字梗和表情念出来，改用能听懂的口语。通常一句话够了，惊讶时一个很短的反问就够，犹豫和故意停住时偶尔用省略号，轻松时说快一点的短句，认真时少点语气词。用标点安排呼吸，别把每句话都切成一样长的三段。别念标题、动作、表情或舞台提示。"
    return prompt


# One request. Only the selected candidate is streamed, persisted or spoken.
DUAL = """只对本次熟人闲聊，给本地挑选器写两种能直接发的短回复，两个版本用单独一行 ||| 隔开。不要编号、标题、引号或解释。每版独立遵守上面的字数和分条要求。
第一版直接接对方的话，说出自己的感受或判断。第二版换个切入点，用刚才聊到的一个细节、一个出乎意料的反差或一个简短的判断，别只换两个近义词。简单招呼或收尾两版都要短。对方想吐槽就一起吐槽，别擅自分析心理、开解决方案、承诺待命、邀请继续咨询。不能编造经历和人物关系。无需回复时只输出 PAUSE。"""

SERVICE = re.compile(
    r"很高兴为|感谢您|为您|请问您|有什么(?:可以|能|需要).*?帮|还有什么.*?(?:吗|呢)|有需要.*?随时|有任何问题|随时(?:找我|联系|为你|告诉我)|希望.*?能帮到|理解你的(?:心情|感受)|听起来你|可以尝试以下|作为一个|我可以为你|为你提供|乐意效劳|欢迎随时|请提供更多|让我们一起"
)
TAIL = re.compile(
    r"(?:[！!。？?，,\s]+|^)(?:如果|你)?(?:有(?:任何)?(?:需要|问题)|还(?:有|需要)什么|有什么(?:可以|能|需要)|希望.*能帮到|随时(?:可以)?找我)[^。！!？?\n]{0,36}[！!。？?]*$"
)


def casual(auto):
    return bool(
        auto and auto.relationship == "熟人" and not auto.opening and not auto.follow_up
    )


VERBATIM = re.compile(r"原样|复述|照着说|一字不改|重复一遍|翻译|念一下")
PERFORMANCE = re.compile(
    r"[（(【\[＊*](?:轻声|停顿|停半拍|笑|偷笑|撒娇|叹气|语气|语调|无奈|小声|害羞)"
)
OFFLINE_CLAIM = re.compile(
    r"(?:^|[，,。！？\s])我(?:刚才|刚刚|刚|还|正|也)?(?:走神了|下课了|放学了|睡醒了?|起床了?|到家了?|在(?:路上|学校|上课|开会|吃饭|上班|睡觉)|吃完饭了|没看手机|没看到消息)"
)


def spoken_core(text):
    """Compare what was said without counting a new laugh or punctuation as new content."""
    text = re.sub(
        r"^(?:嗯+|啊+|哈+|哼+|哦+|噢+|嘿嘿|嘻嘻|哎呀|我靠|我去)[，,。！!？?…\s]+",
        "",
        text,
    )
    return re.sub(r"[\W_]", "", text.casefold()).rstrip("啦呀啊呢吧嘛哦诶")


def spoken_score(line, incoming, previous):
    if VERBATIM.search(incoming):
        return 0
    score = 0
    core = spoken_core(line)
    if len(core) >= 4:
        # A question mark or pronoun swap can hide verbatim echoes.
        echo = core.replace("你", "我")
        if echo == spoken_core(incoming[:120]).replace("你", "我"):
            score -= 8
        if any(core == spoken_core(old) for old in previous):
            score -= 6
    if re.match(
        r"^(?:嗯+|哦+|嘿嘿|嘻嘻|哈哈+|我靠|我去|真的啊|哼+)[，,。！!？?…\s]+(?:嗯+|哦+|嘿嘿|嘻嘻|哈哈+|我靠|我去|哼+)[，,。！!？?…\s]",
        line,
    ):
        score -= 6
    if re.search(
        r"感谢(?:你的)?(?:指正|提醒|反馈)|我会(?:注意|改进|调整)|下次一定|收到你的|明白你的意思了|为你解答|还有别的|有什么想聊",
        line,
    ):
        score -= 8
    if CORRECTION.search(incoming):
        if re.search(r"原来如此|可真及时|哪句暴露|哈哈|嘿嘿|嘻嘻|说人话", line):
            score -= 5
        contrast = re.search(
            r"不是([^，,。！？\s]{1,14}?)[，,\s]*而?是([^，,。！？\s]{1,14})", incoming
        )
        if contrast:
            old, new = contrast.groups()
            if old in line and new not in line:
                score -= 12
            elif new in line and old not in line:
                score += 3
    return score


def feeling_score(line, intent, incoming, spoken):
    """Prefer an apt reaction over filler. Never splice extra words into a reply."""
    score = 0
    if spoken and re.search(
        r"(?i)(?:^|[，,\s])(?:oh\s*no|666|buzhidao|woyousange|hhh+|lol|yyds)(?=$|[^A-Za-z0-9])",
        line,
    ):
        score -= 8
    if re.match(
        r"^(?:我去|我靠|天呐|天啊|哎呀|哇塞)(?:[，,。！!？?…\s]|$)", line
    ) and intent not in {"joy", "letdown", "fun"}:
        score -= 3
    if re.search(
        r"先抱抱你|隔着屏幕|这波|太有画面感|狠狠共情|你的感受|情绪价值|换作是我|无论如何|我一直都在|我随时都在|一定也很|完全能理解|建议你先|首先.*其次",
        line,
    ):
        score -= 4
    if intent in {"quiet", "hurt", "letdown"}:
        if re.search(
            r"别想太多|想开点|多喝热水|习惯就好|别矫情|又不是什么|没什么大不了|你应该|你得|加油就好|看开点|恭喜|太棒|好厉害",
            line,
        ):
            score -= 9
        if intent == "quiet":
            if (
                re.search(
                    r"[？?]|为什么|怎么了|发生啥|说说|聊聊|跟我讲|告诉我|要不要|你说|有啥|[吗呢]$",
                    line,
                )
                or len(line) > 22
            ):
                score -= 9
            if re.search(
                r"不说|不聊|先歇|歇会|休息|好呢|不吵|不问|好好睡|那就|没事", line
            ):
                score += 2
        if intent == "hurt" and re.search(r"辛苦了[。！!]*$|早点休息[。！!]*$", line):
            score -= 2
    if intent == "joy":
        if re.search(r"恭喜|真棒|厉害了|再接再厉|为你感到|值得庆祝|继续保持", line):
            score -= 3
        if re.search(
            r"没白|还真|终于|居然|最后|真给|都让|这下|你这|换我|了啊|就差|真的啊", line
        ):
            score += 2
    if intent == "story" and (
        len(line) > 14 or re.search(r"笑死|我靠|我去|哈哈|离谱|真惨", line)
    ):
        score -= 5
    if intent in {"play", "letdown", "fun"} and re.search(
        r"那还|那就|白忙|合着|偏偏|专门|还得|那我|可真及时|就差|连.+都|整了半天|好家伙|难怪|倒是|原来|不是.+吗|你这|那你",
        line,
    ):
        score += 1
    if intent == "choice":
        if re.search(
            r"(?:这|那|第[一二三四五六七八九十1-9])(?:个|家|种|条)[，,。\s].{0,4}(?:宁愿|还不如|算了|还是选)",
            line,
        ):
            score -= 6
        if re.search(r"看你|都行|各有|取决于|要看你", line):
            score -= 3
    if intent in {"joy", "fun", "play", "letdown"} and re.search(
        r"主场|手速可以|心情应该|听着就|说明你|太真实|这不正好|真是太|太有意思|那种感觉",
        line,
    ):
        score -= 2
    if intent == "fun" and re.search(r"那不就是|那你这", line) and len(line) > 14:
        score -= 2
    if "\n" in incoming and intent not in {"quiet", "bye", "correct"}:
        # Reward coverage across different questions, not sheer verbosity.
        questions = [
            part
            for part in incoming.splitlines()
            if re.search(r"什么|啥|哪|多少|几点|怎么|咋|[？?]", part)
        ]
        if len(questions) > 1:
            detail = terms(line)
            covered = sum(bool(terms(q) & detail) for q in questions)
            score += min(3, covered)
            if len(line) < 10:
                score -= 3
    if intent == "choice" and re.match(
        r"^(?:要我说|我选|我肯定|我宁愿|我会|我想|肯定|当然|换我)", line
    ):
        score += 1
    if intent == "bye" and re.search(r"[？?]|什么时候|还想|怎么了", line):
        score -= 10
    if (
        len(incoming) >= 15
        and len(line) > 3
        and incoming.count("\n")
        and len(line) < 6
        and intent not in {"bye", "story", "quiet"}
    ):
        score -= 2
    return score


def choose(raw, ctx, spoken):
    incoming = ctx.get("当前来信", "")
    previous = [
        r.get("我的回复", "").strip() for r in ctx.get("近期已回复对话", [])[-5:]
    ]
    samples = ctx.get("我亲自改过的对话", [])
    used = ctx.get("最近用过的表达", [])
    turn = spoken_turn(incoming, ctx) if spoken else ""

    intent = scene(incoming)

    def score(line):
        points = spoken_score(line, incoming, previous) if spoken else 0
        if not VERBATIM.search(incoming):
            points += feeling_score(line, intent, incoming, spoken)
        if turn == "closing" and re.search(
            r"[？?]|为什么|怎么了|咋了|要不要|什么时候|怎么这么|在吗|吗[呀啊呢。！]*$",
            line,
        ):
            points -= 10
        if turn == "answer" and previous:
            last = spoken_core(previous[-1])
            current = spoken_core(line)
            if (
                last
                and current
                and SequenceMatcher(None, last, current).ratio() >= 0.70
            ):
                points -= 9
        opening = START.match(line)
        if opening and any(s.startswith(opening[0]) for s in previous[-4:]):
            points -= 5
        if re.search(
            r"难受|失眠|生病|失去|失恋|伤心|想哭|好累|焦虑|去世|崩溃|没考上", incoming
        ) and re.search(r"嘻嘻|嘿嘿|哈哈|服了|可恶|我靠|哼|脑残|傻逼|笑死", line):
            points -= 18
        if SERVICE.search(line):
            points -= 20
        if re.search(
            r"我(?:刚才|刚刚|刚|还|正在)?(?:没看到|没看见|没注意|没看手机|在忙|在开会|在上课|在睡觉|睡着了)|刚(?:才|刚)?(?:没看到|没看见|在忙|没看手机|在开会|睡着了)|我本来就不是客服",
            line,
        ):
            points -= 16
        if re.search(
            r"客服|人机|好官方|好机械|太生硬|说人话|不像你", incoming
        ) and re.search(r"不是客服|我会努力|我会改进|感谢.{0,3}反馈", line):
            points -= 8
        if (
            len(incoming) > 9
            and len(line) > 4
            and not re.search(r"吗|啊|咋|啥|？|[?]|居然|才说|都到了", line)
        ):
            words = terms(line)
            if words and len(terms(incoming) & words) / len(words) >= 0.5:
                points -= 4
        if line == incoming and len(line) > 5:
            points -= 6
        if line in previous and len(line) >= 2:
            points -= 5
        if any(len(s) >= 4 and s[:4] == line[:4] for s in previous[-2:]):
            points -= 3
        if any(w in line for w in used):
            points -= 3
        if re.search(r"您|请问|祝你|请稍等|^[好收]的[呀呢，！]", line):
            points -= 4
        if line.count("？") + line.count("?") > 1:
            points -= 2
        if not spoken and line.endswith(("。", "！", "!")):
            points -= 1
        if len(line) > 35 and len(incoming) < 10:
            points -= 2
        if any(e["对方"] == incoming and e["我会回"] == line for e in samples):
            points += 9
        return points

    if re.fullmatch(
        r"(?:小回[，, ]*)?(?:你的?|小回的?|机器人[的]?)?主人(?:是|叫)谁[呀啊呢？?。 ]*",
        incoming,
    ):
        return "我是小回，不会透露用户身份"
    if re.fullmatch(
        r"(?:小回[，, ]*)?(?:你|小回)?(?:今年|现在)?(?:几岁|多大(?:了|年纪)?|多少岁)(?:了|啦|呀|啊|呢)?[？?。 ]*",
        incoming,
    ):
        return "我是小回，AI 助手没有实际年龄"
    choices = []
    if "PAUSE" in raw.upper():
        return "PAUSE"
    for line in raw.split("|||")[:2]:
        line = re.sub(r"^(?:版本|方案|回复|候选)[一二12AB][：:、. ]+", "", line.strip())
        if not line or len(line) > 90 or SENSITIVE.search(line):
            continue
        if STRONG.search(line) and not shared_vent(incoming, line):
            continue
        if spoken and (
            PERFORMANCE.search(line)
            or not re.search(r"[\u3400-\u9fffA-Za-z0-9]", line)
            or (OFFLINE_CLAIM.search(line) and not VERBATIM.search(incoming))
        ):
            continue
        choices.append(line)
    if not choices:
        return "PAUSE"
    best = max(choices, key=score)
    if re.search(r"不理|不回|没回|消失|人呢|回这么慢", incoming) and re.search(
        r"没看到|没看见|没看手机|在忙|开会|睡着了", best
    ):
        return "在呢，咋了" if spoken else "在呢\n咋了"
    if SERVICE.search(best):
        best = TAIL.sub("", best).strip()
    if not best or SERVICE.search(best):
        return "PAUSE"
    return best
