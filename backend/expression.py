"""Local cues shared by the writer and the speech renderer. No chat state."""

import re


def scene(text):
    """Prefer the last clear development, especially after someone corrects themselves."""
    t = text.strip()[-500:]
    if not t or re.search(r"照着说|复述|原样|翻译|一字不改|念一下|念一遍", t):
        return ""
    if re.search(
        r"不想(?:说话|聊|讲)|想一个人待|想静静|别问了|先别问|让我静一静|不想再说", t
    ):
        return "quiet"
    if re.search(
        r"不是.{0,6}(?:厉害|好事|开心|高兴)|一点都不开心|开心不起来|没啥好开心|高兴不起来",
        t,
    ):
        return "hurt"
    if re.search(
        r"我说的是|说错了|我的意思是|你听错|你误会|你搞错|搞反了|不对[，,]|不是.{1,16}而是",
        t,
    ):
        return "correct"
    if re.search(r"人去世|去世了|住院|受伤了|失去亲人|不想活|好难受|崩溃了|分手了", t):
        return "hurt"
    if re.search(
        r"解释一下|分析一下|具体原理|为什么会|为啥会|有啥区别|怎么算|举个例子|怎么理解|怎么会突然",
        t,
    ):
        return "explain"
    if re.search(
        r"选哪|咋选|怎么选|挑哪|二选一|更喜欢哪|你要哪|帮我选|你选|你挑|哪个(?:好|合适|好看)|换成你[呢会]|你会挑",
        t,
    ):
        return "choice"
    # Negative events must win over substring matches such as 没抢到 or 没考上.
    ending = re.split(
        r"(?:没想到|好在|幸好|结果却|后来又|但是|不过|结果|最后还是|谁知道)", t
    )[-1]
    if re.search(
        r"(?:没(?:有)?|未)(?:能|再|被)?(?:中|抢到|考上|拿到|买到|通过|成功|赶上|抽到|选上|订到|录取|进去|赢)|失败了|又输了|白忙|白跑|白等|白做|取消了|临时改|才通知|错过了|泡汤了|搞砸了|空欢喜|放鸽子|又闪退|又卡了|白带了|刚.{0,12}就(?:下雨|停电|没了|关门)",
        ending,
    ):
        return "letdown"
    if re.search(
        r"(?<![没不])(?:考上了?|拿到|抢到|买到了|赶上了|中奖|中奖了|抽中了|成功了|搞定了?|通关了?|做到了|录取了|赢了|过啦|通过了|过了面试|面试过了|抽到|排到了|拿了第一|第一名|加薪了|涨工资了|脱单了|好消息|太开心|终于过了|升职了)",
        ending,
    ) and not re.search(r"怎么|如何|哪儿|哪里|能不能|有没有|如果|假如|万一|能.{0,4}吗|[？?]|吗[呀啊呢]?$", ending):
        return "joy"
    if re.search(
        r"难过|没精神|心里堵|委屈|失眠|好累|累死|累坏|难受|好烦|焦虑|不舒服|我好笨|我没用|我是不是很差|压力好大|想哭|心情不好|不开心|想家|孤独|撑不住|丢人|自责",
        t,
    ):
        return "hurt"
    if re.search(
        r"(?:先去忙|回头聊|先不聊|下次聊|先睡了|我睡了|我先走了|拜拜|晚安|明天见|下次见|回见)[吧啦呀啊了哦呗！!。～~\s]*$",
        t,
    ):
        return "bye"
    if (
        re.search(
            r"我跟你说|你猜怎么着|有件事要|跟你讲|我告诉你|有个事|有件.{0,6}事", t
        )
        and not re.search(r"了[，,。].{5}|[：:]|你知道吗.+", t)
        and len(t) <= 26
    ):
        return "story"
    if re.search(
        r"夸自己|夸你|自恋|又在装|你[可真还也].{0,5}(?:机灵|聪明|厉害|可爱|会说话)|逗你的|骗你的|你还挺|学坏了|嘴甜|被我发现|被你猜|你猜到了|你咋知道|你怎么知道",
        t,
    ):
        return "play"
    if re.search(
        r"笑死|哈哈|乌龙|离谱|竟然|居然|忘[了记]?(?:放|加|拿|带|开|关)|装反了|穿反了|拿反了|认错人|闹了个",
        t,
    ):
        return "fun"
    return ""
