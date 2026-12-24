"""Run separately after pnpm build. Uses temporary storage and no network provider."""

import json, threading, socket, asyncio, time, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from fastapi.staticfiles import StaticFiles
from fastapi import FastAPI
import uvicorn


def test_ui(tmp_path, monkeypatch, isolated_backend, launch_ui):
    a = isolated_backend

    class Mock:
        def get_password(self, *args):
            return "demo"

        def set_password(self, *args):
            pass

    auto_phase = threading.Event()
    generating_first = threading.Event()
    release_first = threading.Event()
    generations = []
    long_voice = "".join(f"第{i}个例子和前面的不同。" for i in range(1, 18))
    generating_switch = threading.Event()
    release_switch = threading.Event()

    async def generate(self, payload):
        if auto_phase.is_set():
            generations.append(payload)
            if len(generations) == 1:
                # Insert another incoming message while DeepSeek is still busy.
                generating_first.set()
                async with asyncio.timeout(10):
                    while not release_first.is_set():
                        await asyncio.sleep(0.01)
            # Identical replies must not let an old echo satisfy a new send.
            current = json.loads(payload["messages"][-1]["content"]).get("当前来信")
            if current == "换模式的时候":
                generating_switch.set()
                async with asyncio.timeout(10):
                    while not release_switch.is_set():
                        await asyncio.sleep(0.01)
                yield "换好了呀", None
            elif current == "有两件事\n先说第一件":
                yield "行啊，先说第一件。\n第二件我也听着呢。", None
            elif current == "详细分析一下这个问题":
                yield long_voice, None
            elif len(generations) == 17:
                yield "你们在干啥", None
            elif len(generations) == 18:
                yield "我去\n" + "分析内容。" * 35 + "\n笑死我了", None
            elif current is None:
                # Explicitly allowing an opener without a topic still excludes
                # generic one-word greetings and reminder spam.
                yield "你们晚上都想吃啥呀？", None
            else:
                yield "你好呀！", None
            return
        yield "收到", None
        await asyncio.sleep(0.8)
        yield "啦", dict(prompt_tokens=5, completion_tokens=2)

    async def lookup(q):
        assert q == "弗洛伊德"
        return [
            dict(
                domain="example.org",
                url="https://example.org/study",
                title="文献示例",
                excerpt="示例摘要",
            )
        ]

    monkeypatch.setattr(a.research, "lookup", lookup)
    monkeypatch.setattr(a, "vault", Mock)
    monkeypatch.setattr(a.DeepSeek, "generate", generate)
    from provider import Messages

    monkeypatch.setattr(Messages, "generate", generate)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    url = "http://127.0.0.1:" + str(port)
    a.origins.append(url)
    serverapp = FastAPI()

    @serverapp.get("/app")
    def index():
        return {}

    serverapp.mount(
        "/ui", StaticFiles(directory=Path(__file__).parent.parent / "dist", html=True)
    )
    serverapp.mount(
        "/assets", StaticFiles(directory=Path(__file__).parent.parent / "dist/assets")
    )
    serverapp.mount("/", a.app)
    srv = uvicorn.Server(uvicorn.Config(serverapp, log_level="critical"))
    thread = threading.Thread(target=srv.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        with sync_playwright() as pw:
            browser = launch_ui(pw)
            page = browser.new_page(viewport={"width": 1180, "height": 780})
            page.set_default_timeout(4500)
            page.add_init_script(
                "window.calls=[];window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>{calls.push(cmd);if(cmd==='connect')return '"
                + str(port)
                + " "
                + a.token
                + "';if(cmd==='clipboard')return a.value?'已复制':'今天有空吗'}}"
            )
            page.goto(url + "/ui/")

            def button(s):
                return page.get_by_role("button", name=s, exact=True)

            def click(s):
                button(s).click()

            expect(button("生成回复")).to_be_visible()
            page.screenshot(path=str(tmp_path / "main.png"))
            if preview := os.getenv("XIAOHUI_UI_PREVIEW"):
                folder = Path(preview)
                folder.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(folder / "welcome.png"), animations="disabled")
            page.emulate_media(color_scheme="dark")
            page.screenshot(path=str(tmp_path / "main-dark.png"))
            page.emulate_media(color_scheme="light")
            assert "clipboard" not in page.evaluate("calls")
            click("粘贴微信消息")
            expect(page.locator("textarea").first).to_have_value("今天有空吗")
            click("生成回复")
            expect(page.get_by_role("status")).to_contain_text("模型管理")
            click("选择服务商")
            expect(button("保存")).to_be_disabled()
            page.screenshot(path=str(tmp_path / "vendor.png"))
            click("GPT")
            page.screenshot(path=str(tmp_path / "gpt.png"))
            page.get_by_label("API Key", exact=True).fill("dummy-openai")
            click("Claude")
            expect(page.get_by_label("API Key", exact=True)).to_have_value("")
            for vendor in ("豆包", "千问", "Grok", "Gemini", "DeepSeek"):
                click(vendor)
            page.get_by_label("Model ID").fill("mock")
            page.get_by_label("API Key").fill("fake")
            click("保存")
            expect(page.get_by_label("聊天模型", exact=True)).to_contain_text("mock")
            click("添加好友")
            page.get_by_label("昵称").fill("测试好友")
            click("保存")
            page.get_by_role("combobox", name="好友管理").select_option(
                label="测试好友"
            )
            click("生成回复")
            expect(page.locator("textarea").last).to_have_value("收到")
            click("停止生成")
            expect(page.get_by_role("status")).to_contain_text("已停止")
            click("生成回复")
            expect(page.locator("textarea").last).to_have_value("收到啦")
            click("复制回复")
            expect(page.get_by_role("status")).to_contain_text("已复制")
            page.locator("textarea").first.fill("分析一下弗洛伊德")
            page.get_by_label("联网查资料").check()
            click("重新生成")
            expect(page.get_by_text("联网参考", exact=False)).to_be_visible()
            page.get_by_text("联网参考", exact=False).click()
            expect(page.get_by_text("文献示例")).to_be_visible()
            expect(button("复制回复")).to_be_enabled()
            page.screenshot(path=str(tmp_path / "sources.png"))
            click("历史对话")
            expect(button("打开对话")).to_be_visible()
            for k in ["AI 人设", "好友管理", "模型管理", "使用统计"]:
                click("更多管理")
                click(k)
            click("设置")
            if a.sys.platform == "darwin":
                auto_phase.set()
                page.evaluate("""() => {
                    // Keep the DOM, React, HTTP and database real. Only mock the
                    // native bridge and speed up timers after manual chat tests.
                    const wait = window.setTimeout.bind(window);
                    window.setTimeout = (fn, ms, ...args) =>
                        wait(fn, ms >= 100 ? 25 : ms, ...args);
                    const original = window.__TAURI_INTERNALS__.invoke;
                    const captured = new Map();
                    const chat = window.chat = {
                        items: [
                            {id:'old', side:'in', text:'之前的消息'},
                            {id:'out0', side:'out', text:'之前的回复'},
                            {id:'m1', side:'in', text:'你好'},
                            {id:'m2', side:'in', text:'你好'}
                        ],
                        draft:'', scans:0, draftScans:0, sent:[], errors:[], lateEcho:null,
                        offscreen:[], m3Attempts:0
                    };
                    window.__TAURI_INTERNALS__.invoke = async (cmd, data) => {
                        if (cmd !== 'wechat') return original(cmd, data);
                        const {op, pin, text, id, proof, body} = JSON.parse(data.payload);
                        if (op === 'release') return '{}';
                        if (op === 'list') return JSON.stringify({items:[{name:'测试群',id:'g'},{name:'测试好友',id:'d'}]});
                        if (op === 'choose' && id === 'd') return JSON.stringify({name:'测试好友（单聊）', pin:'dm',direct:true,memoryId:'dm'});
                        if (op === 'choose')
                            return JSON.stringify({name:'合成测试', pin:'target',memoryId:'group'});
                        if(op==='history' && pin==='dm' && !chat.armed) {
                           const move=JSON.parse(data.payload).move;
                           const from=move==='start'?6:1;
                           return JSON.stringify({page:move,items:Array.from({length:6},(_,i)=>({
                               id:(from+i).toString(16).padStart(64,'0'),side:i%2?'out':'in',text:'模拟旧记录'+(from+i)
                           }))});
                        }
                        if (pin !== (chat.direct ? 'dm' : 'target')) {
                            chat.errors.push('wrong target');
                            throw Error('wrong target');
                        }
                        if (op === 'arm' || op === 'stop') {
                            chat.armed=op==='arm';
                            return '{"status":"ok"}';
                        }
                        if (!chat.armed) chat.errors.push("unarmed");
                        if (op === 'scan') {
                            ++chat.scans;
                            if (chat.draft) ++chat.draftScans;
                            const items = chat.items.map(m => {
                                if (m.side !== 'in') return m;
                                // The seven-message load test alternates senders.
                                // Same-author bursts are exercised separately below.
                                const member = ["m6","m8","m10","m12"].includes(m.id)?"1234567890abcdef":"0123456789abcdef";
                                const source = {...m,member:chat.direct?'':member, proof:'seen-' + m.id};
                                captured.set(m.id, source);
                                return source;
                            });
                            const snapshot = JSON.stringify({items, draft:chat.draft});
                            // The first follow-up scan still has no echo. Only
                            // the subsequent scan can prove local submission.
                            if (chat.lateEcho) {
                                chat.items.push(chat.lateEcho);
                                chat.lateEcho = null;
                            }
                            return snapshot;
                        }
                        if (op === 'initiate') {
                            if(chat.draft || id!==chat.items.at(-1).id)throw Error('unsafe proactive');
                            chat.openers=[...(chat.openers||[]),text];
                            chat.items.push({id:'starter',text,side:'out'});
                            return JSON.stringify({status:'confirmed',id:'starter'});
                        }
                        if (op === 'send') {
                            const source = captured.get(id);
                            const visible = chat.items.some(m => m.id === id && m.side === 'in');
                            const verified = id === 'm1' && source &&
                                proof === source.proof && body === source.text &&
                                chat.items.some(m => m.id === 'm2');
                            if (chat.draft || !text || !source || (!visible && !verified)) {
                                chat.errors.push('unsafe send: ' + id);
                                throw Error('unsafe send');
                            }
                            if (!visible) chat.offscreen.push({id, proof, body});
                            if (id === 'm3' && ++chat.m3Attempts === 1)
                                return JSON.stringify({error:'请将微信窗口置于前台', retry:true});
                            if(id==='m17'){
                                chat.fragments=[...(chat.fragments||[]),text];
                                const key='part'+chat.fragments.length;
                                chat.items.push({id:key,text,side:'out'});
                                return JSON.stringify({status:'confirmed',id:key});
                            }
                            chat.sent.push(id);
                            const echo = {id:'out-' + id, text, side:'out'};
                            if (id === 'm4') {
                                chat.lateEcho = echo;
                                return JSON.stringify({status:'uncertain'});
                            }
                            if (id === 'm14')
                                return JSON.stringify({status:'uncertain'});
                            chat.items.push(echo);
                            return JSON.stringify({status:'confirmed', id:echo.id});
                        }
                        chat.errors.push('unexpected operation: ' + op);
                        throw Error('unexpected command');
                    };
                }""")

                def ctx(i):
                    return json.loads(generations[i]["messages"][-1]["content"])

                def enable():
                    if 0 < len(generations) < 15:
                        resume = page.get_by_role(
                            "checkbox", name="接着聊", exact=False
                        )
                        expect(resume).not_to_be_checked()
                        if not page.evaluate("!!window.guardChecked"):
                            page.evaluate("window.guardChecked=true")
                            page.get_by_role(
                                "checkbox", name="仅允许", exact=False
                            ).check()
                            expect(button("开启自动回复")).to_be_disabled()
                            details = page.get_by_text("核对上次的记忆", exact=True)
                            details.click()
                            click("清空记忆，保留历史记录")
                            expect(button("确认清空会话记忆")).to_be_visible()
                            page.locator(".clear-warning").get_by_role(
                                "button", name="取消", exact=True
                            ).click()
                            details.click()
                            expect(resume).to_be_visible()
                        resume.check()
                    page.get_by_role("checkbox", name="仅允许", exact=False).check()
                    click("开启自动回复")

                def incoming(mid, text, side="in"):
                    page.evaluate(
                        "m => window.chat.items.push(m)",
                        {"id": mid, "text": text, "side": side},
                    )

                def expect_sent(n):
                    page.wait_for_function(
                        "n => window.chat.sent.length >= n", arg=n, timeout=12000
                    )
                    assert page.evaluate("window.chat.sent") == [
                        f"m{i}" for i in range(1, n + 1)
                    ]
                    assert page.evaluate("window.chat.errors") == []

                def wait_scans(n):
                    scans = page.evaluate("window.chat.scans")
                    page.wait_for_function(
                        "n => window.chat.scans >= n", arg=scans + n, timeout=9000
                    )

                click("微信自动回复")
                expect(button("开启自动回复")).to_be_disabled()
                page.get_by_label("微信会话", exact=True).select_option("d")
                expect(
                    page.get_by_role("heading", name="测试好友（单聊）", exact=True)
                ).to_be_visible()
                expect(button("开启自动回复")).to_be_disabled()
                choice = page.get_by_label("记忆范围")
                expect(choice).to_have_value("100")
                for n in ["0", "1000", "10"]:
                    choice.select_option(n)
                page.get_by_text("读取微信旧消息", exact=True).click()
                click("开始本机预览")
                expect(page.get_by_text("本机预览 10 条", exact=True)).to_be_visible()
                assert not generations
                assert not page.evaluate("window.chat.armed || window.chat.sent.length")
                assert not page.evaluate(
                    'JSON.stringify(localStorage).includes("模拟旧记录")'
                )
                click("加入本会话记忆")
                expect(page.get_by_role("checkbox", name="接着聊")).to_be_checked()
                expect(page.get_by_label("补回当前未回复文字")).not_to_be_checked()
                page.get_by_text("核对上次的记忆").click()
                expect(page.locator(".turns p")).to_have_count(10)
                click("清空记忆，保留历史记录")
                click("确认清空会话记忆")
                expect(page.get_by_text("核对上次的记忆")).to_have_count(0)
                choice.select_option("100")
                page.get_by_label("补回当前未回复文字").check()
                page.get_by_label("微信会话", exact=True).select_option("g")
                expect(
                    page.get_by_role("heading", name="合成测试", exact=True)
                ).to_be_visible()
                click("选择当前微信会话")
                page.screenshot(path=str(tmp_path / "ready.png"))
                expect(button("开启自动回复")).to_be_in_viewport(ratio=0.95)
                page.set_viewport_size({"width": 680, "height": 560})
                page.screenshot(path=str(tmp_path / "ready-compact.png"))
                assert page.evaluate("document.documentElement.scrollWidth<=680")
                page.set_viewport_size({"width": 1180, "height": 780})
                page.locator(".config summary").filter(
                    has_text="我的聊天方式"
                ).first.click()
                page.locator(".drawer summary").filter(
                    has_text="我的说话样例"
                ).first.click()
                samples = page.get_by_label("我的说话样例")
                assert samples.input_value() == ""
                samples.fill("这就来\n好的呀")
                page.screenshot(path=str(tmp_path / "voice.png"))
                enable()
                try:
                    assert generating_first.wait(6), "missed initial pending messages"
                    incoming("m3", "刚才的问题呢？")
                    # Trim through m1 as a real chat's visible window advances.
                    assert page.evaluate("""() => {
                        const items = window.chat.items;
                        items.splice(0, items.findIndex(m => m.id === 'm1') + 1);
                        return items.map(m => m.id);
                    }""") == ["m2", "m3"]
                finally:
                    release_first.set()
                expect_sent(3)
                page.screenshot(path=str(tmp_path / "active.png"))
                wait_scans(3)
                expect_sent(3)
                assert page.evaluate("window.chat.offscreen") == [
                    {"id": "m1", "proof": "seen-m1", "body": "你好"}
                ]
                assert page.evaluate("window.chat.m3Attempts") == 2
                assert [len(ctx(i)["近期已回复对话"]) for i in range(3)] == [0, 1, 2]
                assert ctx(0)["我的口吻样例"] == ["这就来", "好的呀"]
                assert "这就来" not in generations[0]["messages"][0]["content"]
                assert ctx(1)["当前发言人"] == "成员1"
                assert len(generations) == 3
                incoming("m4", "消息确认有点慢", "unknown")
                wait_scans(2)
                expect_sent(3)
                assert len(generations) == 3
                page.evaluate("window.chat.items.find(m => m.id === 'm4').side = 'in'")
                expect_sent(4)
                wait_scans(3)
                expect_sent(4)
                assert page.evaluate("window.chat.lateEcho === null")
                assert len(generations) == 4
                click("转入后台")
                click("更多管理")
                click("好友管理")
                expect(page.get_by_title("管理后台自动回复")).to_be_visible()
                incoming("m5", "继续聊吧")
                expect_sent(5)
                page.get_by_title("管理后台自动回复").click()
                expect(button("立即暂停")).to_be_enabled()
                click("立即暂停")
                enable()
                wait_scans(3)
                expect_sent(5)
                incoming("ambiguous", "无法识别", "unknown")
                incoming("secret", "验证码 123456")
                for i, text in enumerate(
                    [
                        "你最近都在忙啥",
                        "How are you?",
                        "推荐几部电影",
                        "好",
                        "明天几点开会？",
                        "为什么呢",
                        "这是第12条",
                    ],
                    start=6,
                ):
                    incoming(f"m{i}", text)
                expect_sent(12)
                wait_scans(2)
                assert len(generations) == 12
                assert len(ctx(11)["近期已回复对话"]) == 11
                page.evaluate("""() => {
                    window.chat.draft = '我正在输入，请勿覆盖';
                    window.chat.items.push({id:'m13', text:'你在吗', side:'in'});
                }""")
                page.wait_for_function(
                    "() => window.chat.draftScans >= 3", timeout=5000
                )
                assert page.evaluate("window.chat.draft") == "我正在输入，请勿覆盖"
                expect_sent(12)
                click("立即暂停")
                # The saved queue must survive a later outgoing message.
                page.evaluate("""() => {
                    window.chat.draft = '';
                    window.chat.items.push({id:'manual', text:'其他话题', side:'out'});
                }""")
                enable()
                expect_sent(13)
                incoming("m14", "回显仍在路上")
                expect_sent(14)
                wait_scans(3)

                def delivery_state(mid):
                    return page.evaluate(
                        """id => new Map(JSON.parse(localStorage.getItem('wechat.delivery.v1'))).get(id).state""",
                        mid,
                    )

                assert delivery_state("m14") == "attempted"
                click("立即暂停")
                enable()
                wait_scans(3)
                expect_sent(14)
                # No receipt for m14. A new source with an identical model
                # answer can proceed, without its echo confirming m14 too.
                incoming("m15", "下一条来信")
                expect_sent(15)
                wait_scans(3)
                assert delivery_state("m14") == "attempted"
                assert delivery_state("m15") == "confirmed"
                incoming("out-m14", "你好呀！", "out")
                wait_scans(4)
                expect_sent(15)
                assert delivery_state("m14") == "confirmed"
                assert len(generations) == 15
                assert "回显仍在路上" not in str(ctx(14)["近期已回复对话"])
                click("立即暂停")
                page.wait_for_function("() => !window.chat.armed")
                # Switching to a private chat requires fresh consent. A new-only
                # session must neither replay old incoming text nor reply to self.
                page.evaluate("""() => {
                    chat.direct = true;
                    chat.items = [{id:'dm-before', text:'之前的文字', side:'in'}];
                }""")
                page.get_by_label("微信会话", exact=True).select_option("d")
                expect(
                    page.get_by_role("heading", name="测试好友（单聊）", exact=True)
                ).to_be_visible()
                expect(button("开启自动回复")).to_be_disabled()
                page.get_by_role("checkbox", name="补回当前", exact=False).uncheck()
                enable()
                wait_scans(3)
                incoming("dm-own", "自己发的", "out")
                wait_scans(3)
                expect_sent(15)
                click("设置")
                incoming("m16", "单聊新来信")
                expect_sent(16)
                wait_scans(3)
                assert delivery_state("m16") == "confirmed"
                assert len(generations) == 16
                page.get_by_title("管理后台自动回复").click()
                click("立即暂停")
                page.wait_for_function("() => !window.chat.armed")
                assert ctx(15)["近期已回复对话"] == []
                assert "这就来" not in ctx(15)["我的口吻样例"]
                page.get_by_text("核对上次的记忆").click()
                click("清空记忆，保留历史记录")
                click("确认清空会话记忆")
                expect(page.get_by_text("核对上次的记忆")).to_have_count(0)
                incoming("file", "", "unknown")
                page.get_by_label("知识问题按需联网").check()
                page.locator(".config>summary").last.click()
                page.get_by_label("开启时智能开场一次").check()
                only_topic = page.get_by_label("没有合适的话题就不开场")
                expect(only_topic).to_be_checked()
                page.get_by_label("主动话题", exact=True).select_option("care")
                expect(only_topic).to_have_count(0)
                page.get_by_label("主动话题", exact=True).select_option("mix")
                only_topic.uncheck()
                enable()
                page.wait_for_function("() => chat.openers?.length===1", timeout=10000)
                assert page.evaluate("chat.openers") == ["你们在干啥"]
                assert "当前来信" not in ctx(16)
                incoming("m17", "分析一下弗洛伊德")
                page.wait_for_function(
                    "() => chat.fragments?.length===3", timeout=14000
                )
                wait_scans(2)
                assert ctx(17)["上一条主动发出的消息"] == "你们在干啥"
                assert page.evaluate("chat.fragments") == [
                    "我去",
                    "分析内容。" * 35,
                    "笑死我了",
                ]
                assert len(generations) == 18
                assert ctx(17)["检索主题"] == "弗洛伊德"
                expect(page.locator(".auto .references")).to_be_visible()
                expect(page.get_by_text("已记住 4/100 条", exact=False)).to_be_visible()
                click("立即暂停")
                page.wait_for_function("() => !window.chat.armed")
                click("添加模型")
                click("Claude")
                page.get_by_label("API Key", exact=True).fill("dummy-second")
                page.get_by_label("Model ID", exact=True).fill("mock-claude")
                click("保存")
                expect(page.get_by_role("dialog")).to_have_count(0)
                page.evaluate("""() => {
                   const old=window.__TAURI_INTERNALS__.invoke;
                   const group = () => ({items:[],sent:[],voice:[],changes:[],attempts:[],errors:[],scans:0});
                   window.groups={a:group(),b:group(),c:group()};
                   groups.c.items.push({id:"c0",text:"刚才聊到这里",side:"out"});
                   const labels={a:"甲群",b:"乙群",c:"丙群"};
                   window.__TAURI_INTERNALS__.invoke=async(cmd,data)=>{
                     if(cmd!=="wechat")return old(cmd,data);
                     const v=JSON.parse(data.payload);
                     const {op,pin,id,text}=v;
                     if(op==="release")return "{}";
                     if(op==="list")return JSON.stringify({items:Object.entries(labels).map(([id,name])=>({id,name}))});
                     if(op==="choose")return JSON.stringify({name:labels[id],pin:id,memoryId:id});
                     if(op==="voiceStatus")return JSON.stringify({ready:true,qingyu:!window.missingSample, voices:window.availableVoices||[]});
                     if(op==="warmVoice"){window.warmed=v.voice;return JSON.stringify({status:"ready"});}
                     if(op==="listenDemo"){window.localDemo=v;return "{}";}
                     const g=groups[pin];
                     const error=reason=>{g.errors.push(reason);throw Error(reason)};
                     if(op==="arm"||op==="stop"){
                       g.running=op==="arm";
                       if(g.running){g.arm=v;g.speak=v.speak;}
                       return "{}"
                     }
                     if(op==="setSpeech"){
                       if(!g.running||!["yes","no"].includes(v.speak))return error("invalid switch");
                       g.changes.push(v.speak);
                       g.speak=v.speak;
                       return JSON.stringify({status:"ok"});
                     }
                     if(op==="scan"){
                       ++g.scans;
                       return JSON.stringify({items:g.items,draft:""})
                     }
                     if(op==="transcribe"){
                       if(g.arm.listen!=="yes")return error("listen disabled");
                       g.converted=(g.converted||0)+1;
                       g.items.find(r=>r.id===id).text="我又白跑了一趟";
                       return JSON.stringify({status:"requested"});
                     }
                     if(!g.running || !id?.startsWith(pin))return error("wrong group");
                     if(op==="speak"){
                       if(g.speak!=="yes"||!v.voice)return error("voice not selected");
                       if(v.initiating==="yes"&&(g.arm.proactive!=="yes"||id!==g.items.at(-1)?.id))
                         return error("unsafe opener");
                       if(!text||Array.from(text).length>90)return error("wrong length");
                       g.attempts.push(id);
                       if(id==="a4")await new Promise(resolve=>{g.release=resolve});
                       if(id==="a6")return JSON.stringify({status:"fallback"});
                       if(id==="a8"||id==="ar2")return JSON.stringify({status:"uncertain"});
                       const key="spoken-"+pin+"-"+g.voice.length;
                       g.voice.push(v);
                       g.items.push({id:key,text:"",side:"out",kind:"voice"});
                       return JSON.stringify({status:"confirmed",id:key});
                     }
                     if(op==="send"){
                       if(g.speak!=="no")return error("unexpected text fallback");
                       g.sent.push(id);
                       g.items.push({id:"sent-"+id,text,side:"out"});
                       return JSON.stringify({status:"confirmed",id:"sent-"+id})
                     }
                     return error(op);
                   };
                }""")

                def mode(label):
                    # Scope the switch to the visible room, including when
                    # several other rooms keep running in the background.
                    return page.locator(".room-pane:not([hidden])").get_by_role(
                        "button", name=label, exact=True
                    )

                def switch(label):
                    mode(label).click()
                    expect(mode(label)).to_have_attribute("aria-pressed", "true")

                def add_to_a(mid, text, voice=False):
                    page.evaluate(
                        "m => groups.a.items.push(m)",
                        {
                            "id": mid,
                            "side": "in",
                            "text": text,
                            **({"kind": "voice"} if voice else {}),
                        },
                    )

                def wait_state(mid, state):
                    page.wait_for_function(
                        """([id,state])=>new Map(JSON.parse(localStorage.getItem(
                         'wechat.delivery.v1')||'[]')).get(id)?.state===state""",
                        arg=[mid, state],
                        timeout=12000,
                    )

                page.get_by_title("刷新微信会话").click()
                for pin in ["a", "b"]:
                    if pin == "b":
                        click("添加会话")
                    page.get_by_role("combobox", name="微信会话").select_option(pin)
                    route = page.get_by_label("本会话回复模型", exact=True)
                    route.select_option(
                        label=(
                            "DeepSeek · mock" if pin == "a" else "Claude · mock-claude"
                        )
                    )
                    if pin == "a":
                        page.locator(".config summary").filter(
                            has_text="小回的语音"
                        ).first.click()
                        expect(mode("文字回复")).to_have_attribute(
                            "aria-pressed", "true"
                        )
                        expect(mode("语音回复")).to_have_attribute(
                            "aria-pressed", "false"
                        )
                        expect(page.get_by_label("语音回复方式")).to_have_count(0)
                        expect(
                            page.get_by_label("小回的音色", exact=True)
                        ).to_have_count(0)
                        expect(
                            page.get_by_text("小回 · 清语", exact=True)
                        ).to_be_visible()
                        page.evaluate("window.missingSample=true")
                        click("检查输入")
                        expect(
                            page.get_by_text("请到声音工作室安装语音包", exact=False)
                        ).to_be_visible()
                        page.evaluate("window.missingSample=false")
                        click("检查输入")
                        expect(
                            page.get_by_text("本机语音模型和虚拟输入已就绪")
                        ).to_be_visible()
                        expect(
                            page.get_by_text("到声音工作室添加自定义音色", exact=False)
                        ).to_be_visible()
                        sample = page.get_by_label("本机试听内容")
                        sample.fill("……")
                        click("本机试听")
                        assert page.evaluate("window.localDemo===undefined")
                        sample.fill("下次给我留一口呀")
                        click("本机试听")
                        expect(sample).to_be_enabled()
                        assert page.evaluate("window.localDemo") == {
                            "op": "listenDemo",
                            "voice": "qingyu",
                            "text": "下次给我留一口呀",
                        }
                        assert (
                            page.evaluate("groups.a.voice.length+groups.a.sent.length")
                            == 0
                        )
                        assert not page.evaluate(
                            "JSON.stringify(localStorage).includes('下次给我留一口呀')"
                        )
                        assert len(generations) == 18
                        for width in (690, 1180):
                            page.set_viewport_size({"width": width, "height": 780})
                            sample.scroll_into_view_if_needed()
                            assert sample.evaluate("""input=>{
                                const row=input.closest(".line");
                                return row.scrollWidth<=row.clientWidth+1 &&
                                  input.getBoundingClientRect().width>70 &&
                                  document.documentElement.scrollWidth<=innerWidth;
                            }""")
                        sample.locator("xpath=ancestor::details[1]").screenshot(
                            path=str(tmp_path / "local-voice.png")
                        )
                        page.locator(".config summary").filter(
                            has_text="我的聊天方式"
                        ).first.click()
                        custom = "v_" + "e" * 32
                        page.evaluate(
                            "id=>{window.availableVoices=[{id,name:'松风',mode:'tune',usable:true}]}",
                            custom,
                        )
                        click("检查输入")
                        page.get_by_label("小回的音色", exact=True).select_option(
                            custom
                        )
                        page.locator(".style-import>summary").first.click()
                        card = page.get_by_label("口吻卡 JSON")
                        card.fill('{"version":1,"voice":"fake"}')
                        click("检查并预览")
                        expect(
                            page.get_by_text("需要第 1 版口吻卡", exact=False)
                        ).to_be_visible()
                        card.fill(
                            json.dumps(
                                {
                                    "version": 1,
                                    "guide": "先给结论，语气轻松",
                                    "examples": ["风停了", "先选右边那个"],
                                    "corrections": [
                                        {"incoming": "有空吗", "reply": "你先说说看"}
                                    ],
                                },
                                ensure_ascii=False,
                            )
                        )
                        click("检查并预览")
                        assert "先给结论" not in page.evaluate(
                            "JSON.stringify(localStorage)"
                        )
                        click("应用到这个会话")
                        expect(
                            page.get_by_text("已保存到这个会话", exact=False)
                        ).to_be_visible()
                        page.locator(".style-import>summary").first.click()
                        page.locator(".coach summary").first.click()
                        page.get_by_label("对方说").fill("白跑一趟")
                        page.get_by_label("我会这样回").fill("你都到了才说的啊")
                        click("保存这组说法")
                        page.screenshot(path=str(tmp_path / "speech.png"))
                    enable()
                    page.wait_for_function("p=>groups[p].scans>0", arg=pin)
                    assert page.evaluate("p=>groups[p].speak", arg=pin) == "no"
                expect(button("全部暂停")).to_be_visible()
                page.evaluate(
                    """()=>{for(const p of ["a","b"])groups[p].items.push({id:p+"1",side:"in",text:p+"来信"})}"""
                )
                page.wait_for_function(
                    "()=>groups.a.sent.length===1 && groups.b.sent.length===1"
                )
                assert {ctx(i)["当前来信"] for i in [18, 19]} == {"a来信", "b来信"}
                assert ctx(18)["近期已回复对话"] == ctx(19)["近期已回复对话"] == []
                routed = {ctx(i)["当前来信"]: generations[i]["model"] for i in [18, 19]}
                assert routed == {"a来信": "mock", "b来信": "mock-claude"}
                rooms = {ctx(i)["当前来信"]: ctx(i) for i in [18, 19]}
                assert rooms["a来信"]["口吻描述"] == "先给结论，语气轻松"
                assert rooms["a来信"]["我的口吻样例"] == ["风停了", "先选右边那个"]
                assert (
                    "口吻描述" not in rooms["b来信"]
                    and rooms["b来信"]["我的口吻样例"] == []
                )
                assert page.evaluate("[groups.a.arm.voice,groups.b.arm.voice]") == [
                    custom,
                    "qingyu",
                ]
                assert delivery_state("a1") == delivery_state("b1") == "confirmed"
                page.screenshot(path=str(tmp_path / "multi.png"))
                click("立即暂停")
                page.wait_for_function("()=>!groups.b.running && groups.a.running")
                page.evaluate(
                    """()=>{for(const p of ["a","b"])groups[p].items.push({id:p+"2",side:"in",text:p+"下一条"})}"""
                )
                page.wait_for_function("()=>groups.a.sent.length===2")
                assert page.evaluate("groups.b.sent") == ["b1"]
                assert ctx(20)["近期已回复对话"][0]["来信"] == "a来信"
                # Receiving a voice note in text mode still transcribes exactly once.
                add_to_a("a3", "", voice=True)
                wait_state("a3", "confirmed")
                assert ctx(21)["当前来信"] == "我又白跑了一趟"
                assert ctx(21)["我亲自改过的对话"][0]["我会回"] == "你都到了才说的啊"
                assert page.evaluate("groups.a.converted") == 1
                assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3"]
                assert page.evaluate("groups.a.voice") == []

                # A mode change before submission applies to the pending reply.
                # Once the native send is underway neither switch may interrupt it.
                click("甲群")
                add_to_a("a4", "换模式的时候")
                try:
                    assert generating_switch.wait(6)
                    switch("语音回复")
                finally:
                    release_switch.set()
                page.wait_for_function("()=>!!groups.a.release")
                try:
                    expect(mode("文字回复")).to_be_disabled()
                    assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3"]
                finally:
                    page.evaluate("groups.a.release()")
                wait_state("a4", "confirmed")
                add_to_a("a5", "刚到家", voice=True)
                wait_state("a5", "confirmed")
                assert page.evaluate("groups.a.voice.map(v=>v.id)") == ["a4", "a5"]
                assert page.evaluate(
                    "id=>groups.a.voice.every(v=>v.voice===id)", arg=custom
                )
                assert page.evaluate("groups.b.changes") == []

                # A missing microphone must not silently send text. After an
                # explicit change the cached, undelivered reply can be sent.
                add_to_a("a6", "路上又堵车了", voice=True)
                page.wait_for_function("()=>groups.a.attempts.includes('a6')")
                scans = page.evaluate("groups.a.scans")
                page.wait_for_function("n=>groups.a.scans>=n+3", arg=scans)
                assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3"]
                assert page.evaluate("groups.a.errors") == []
                calls_before_switch = len(generations)
                switch("文字回复")
                wait_state("a6", "confirmed")
                assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3", "a6"]
                assert len(generations) == calls_before_switch

                # Long analysis is delivered as ordered voice clips. All
                # content must survive, including the final short remainder.
                switch("语音回复")
                add_to_a("a7", "详细分析一下这个问题")
                wait_state("a7", "confirmed")
                parts = page.evaluate(
                    "groups.a.voice.filter(v=>v.id==='a7').map(v=>v.text)"
                )
                assert len(parts) >= 3 and all(0 < len(part) <= 90 for part in parts)
                assert "".join(parts) == long_voice
                assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3", "a6"]
                assert page.evaluate("groups.a.changes") == ["yes", "no", "yes"]

                # An uncertain voice send is never retried, even after switching.
                add_to_a("a8", "又出门了", voice=True)
                page.wait_for_function("()=>groups.a.attempts.includes('a8')")
                switch("文字回复")
                add_to_a("a9", "回头再聊", voice=True)
                wait_state("a9", "confirmed")
                assert delivery_state("a8") == "attempted"
                assert (
                    page.evaluate("groups.a.attempts.filter(id=>id==='a8').length") == 1
                )
                assert page.evaluate("groups.a.sent") == ["a1", "a2", "a3", "a6", "a9"]
                # Same author, interjection from another member, then same
                # author again. Only one memory and delivery per turn.
                start = len(generations)
                page.evaluate("""()=>{
                 const row=(id,text,who="a")=>({id,text,member:who.repeat(16),side:"in",proof:"proof-"+id});
                 groups.a.items.push(row("aq1","有两件事"),row("aq2","先说第一件"),
                   row("aq3","我插一句","b"),row("aq4","现在第二件"),row("aq5","我说完了"));
                }""")
                wait_state("aq5", "confirmed")
                assert [ctx(i)["当前来信"] for i in range(start, len(generations))] == [
                    "有两件事\n先说第一件",
                    "我插一句",
                    "现在第二件\n我说完了",
                ]
                assert page.evaluate("groups.a.sent.slice(-3)") == ["aq2", "aq3", "aq5"]
                assert all(
                    delivery_state("aq" + str(i)) == "confirmed" for i in range(1, 6)
                )
                assert not page.evaluate(
                    "localStorage.getItem('wechat.delivery.v1').includes('先说第一件')"
                )
                switch("语音回复")
                page.evaluate("""()=>{
                  groups.a.items.push({id:"av1",text:"有两件事",member:"a".repeat(16),side:"in",kind:"voice",proof:"proof-av1"})
                }""")
                wait_state("av1", "queued")
                page.evaluate("""()=>{
                  groups.a.items.push({id:"av2",text:"先说第一件",member:"a".repeat(16),side:"in",proof:"proof-av2"})
                }""")
                wait_state("av2", "confirmed")
                assert delivery_state("av1") == "confirmed"
                last = page.evaluate("groups.a.voice.at(-1)")
                assert last["voice"] == custom and last["id"] == "av2"
                assert last["body"] == "先说第一件" and last["proof"] == "proof-av2"
                assert last["toneContext"] == "有两件事\n先说第一件"
                assert last["text"] == "行啊，先说第一件。\n第二件我也听着呢。"
                assert page.evaluate(
                    "groups.a.attempts.filter(x=>x.startsWith('av'))"
                ) == ["av2"]
                page.evaluate("""()=>{
                 const row=(id,text)=>({id,text,member:"a".repeat(16),side:"in",proof:"proof-"+id});
                 groups.a.items.push(row("ar1","还在吗"),row("ar2","再讲一句"))
                }""")
                page.wait_for_function("()=>groups.a.attempts.includes('ar2')")
                switch("文字回复")
                add_to_a("ar3", "好了")
                wait_state("ar3", "confirmed")
                assert (
                    delivery_state("ar1") == "joined"
                    and delivery_state("ar2") == "attempted"
                )
                assert page.evaluate(
                    "groups.a.attempts.filter(x=>x.startsWith('ar'))"
                ) == ["ar2"]
                assert page.evaluate("groups.a.sent.filter(x=>x.startsWith('ar'))") == [
                    "ar3"
                ]
                # Three consecutive bedtime messages, one exact voice bar.
                before = len(generations)
                switch("语音回复")
                page.evaluate("""()=>{
                  const part=(id,text)=>({id,text,member:"c".repeat(16),side:"in",proof:"proof-"+id});
                  groups.a.items.push(part("an1","我先睡了"),part("an2","晚安呀"),part("an3","你也早点睡哦"))
                }""")
                wait_state("an3", "confirmed")
                assert page.evaluate(
                    "groups.a.voice.filter(x=>x.id.startsWith('an')).map(x=>[x.id,x.text,x.voice])"
                ) == [["an3", "晚安，做个好梦", custom]]
                assert all(
                    delivery_state("an" + str(i)) == "confirmed" for i in range(1, 4)
                )
                assert len(generations) == before
                switch("文字回复")
                add_to_a("an4", "好梦", voice=True)
                wait_state("an4", "confirmed")
                assert (
                    page.evaluate("groups.a.items.find(x=>x.id==='sent-an4').text")
                    == "晚安，做个好梦"
                )
                assert len(generations) == before
                click("立即暂停")
                page.wait_for_function("()=>!groups.a.running")

                # Choosing voice before arming also covers scheduled openers.
                click("添加会话")
                page.get_by_role("combobox", name="微信会话").select_option("c")
                switch("语音回复")
                pane = page.locator(".room-pane:not([hidden])")
                pane.locator(".config>summary").filter(has_text="小回的语音").click()
                expect(pane.get_by_label("小回的音色", exact=True)).to_have_value(
                    "qingyu"
                )
                page.locator(".room-pane:not([hidden]) .config>summary").filter(
                    has_text="主动聊天"
                ).click()
                page.get_by_role("checkbox", name="开启时智能开场一次").check()
                pane.get_by_label("没有合适的话题就不开场").uncheck()
                enable()
                page.wait_for_function("()=>groups.c.voice.length===1", timeout=10000)
                assert page.evaluate("groups.c.arm.speak") == "yes"
                assert page.evaluate("window.warmed") == "qingyu"
                assert page.evaluate("groups.c.voice[0].text") == "你们晚上都想吃啥呀？"
                assert page.evaluate("groups.c.voice[0].initiating") == "yes"
                assert page.evaluate("groups.c.voice[0].voice") == "qingyu"
                assert page.evaluate("groups.c.sent") == []
                assert page.evaluate("Object.values(groups).flatMap(g=>g.errors)") == []
                click("立即暂停")
                click("设置")
            page.get_by_role("combobox", name="主题").select_option("dark")
            page.set_viewport_size({"width": 700, "height": 600})
            expect(page.locator("html")).to_have_attribute("data-theme", "dark")
            assert page.evaluate("document.documentElement.scrollWidth<=700")
            browser.close()
    finally:
        srv.should_exit = True
        thread.join(3)
