"""Headless tests of Voice Studio. The test bridge never has a contact or API key."""

import json
import os
from pathlib import Path
import socket
import sys
import threading

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from playwright.sync_api import sync_playwright, expect
import pytest
import uvicorn

BRIDGE = """
window.ops=[];
const sid="v_"+"a".repeat(32);
const studio={installed:false,busy:false,selection:{},job:{stage:"idle"},voices:[]};
window.__TAURI_INTERNALS__={invoke:async (cmd,args)=>{
  if(cmd==="connect")return window.connection;
  if(cmd==="clipboard"){window.copied=args.value;return "已复制";}
  if(cmd!=="wechat")return;
  const payload=JSON.parse(args.payload);
  window.ops.push(payload);
  const {op}=payload;
  if(op==="studioPick"){
    studio.selection={seconds:91.4,count:2,label:"练习稿 · 星期六的早晨.wav",
      peaks:Array.from({length:96},(_,i)=>Math.round(72*Math.sin(i*.2)**2+13))};
    studio.job={stage:"idle"};
  }
  if(op==="studioClear")studio.selection={};
  if(op==="studioInstall"){
    studio.job={stage:"runtime",done:1,total:3};studio.busy=true;
    setTimeout(()=>{studio.installed=true;studio.busy=false;studio.job={stage:"complete"}},250);
  }
  if(op==="studioStart"){
    if(payload.consent!=="yes"||payload.files)throw Error("invalid import");
    studio.job={stage:"training",done:32,total:140};studio.busy=true;
    window.completeJob=()=>{
      studio.busy=false;studio.selection={};studio.job={stage:"complete",id:sid};
      studio.voices=[{id:sid,name:payload.name,seconds:83.6,created:1,clips:12,usable:true,mode:payload.mode,
       metrics:{steps:140,parameters:178176,bestStep:120,baseline:0.95,validation:0.92}}];
    };
  }
  if(op==="studioCancel"){
    studio.busy=false;studio.job={stage:"cancelled"};
  }
  if(op==="studioDelete"){
    if(payload.id!==sid)throw Error("wrong voice");
    studio.voices=[];studio.job={stage:"idle"};
  }
  if(op==="voiceMeter")return JSON.stringify({levels:[],seconds:0});
  if(op==="warmVoice")return JSON.stringify({status:"ready"});
  if(op==="blindMake"){
    window.heard=[];
    return JSON.stringify({session:"local-trial",status:"ok"});
  }
  if(op==="blindPlay"){
    if(payload.session!=="local-trial"||payload.pin||payload.ticket)throw Error("unsafe playback");
    window.heard.push(payload.which);
    const done=new Set(window.heard).size===2;
    return JSON.stringify({status:"ok",seconds:payload.which==="0"?2.6:2.1,
      levels:Array.from({length:64},(_,i)=>Math.round(71*Math.cos(i*.31)**2+9)),
      ...(done?{first:-1}:{})});
  }
  if(op==="blindDrop")return JSON.stringify({status:"ok"});
  if(op==="listenDemo")return JSON.stringify({status:"ok",seconds:2.83,levels:Array.from({length:64},(_,i)=>Math.round(75*Math.sin(i*.22)**2+9))});
  if(!op.startsWith("studio"))throw Error("Unexpected bridge access");
  return JSON.stringify(studio);
}};
"""


@pytest.mark.skipif(sys.platform != "darwin", reason="Mac voice studio")
def test_voice_studio(isolated_backend, tmp_path, monkeypatch, launch_ui):
    a = isolated_backend
    ui = Path(__file__).resolve().parents[1] / "dist"
    app = FastAPI()
    app.mount("/ui", StaticFiles(directory=ui, html=True))
    app.mount("/assets", StaticFiles(directory=ui / "assets"))
    app.mount("/", a.app)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    monkeypatch.setattr(a, "origins", [*a.origins, url])
    server = uvicorn.Server(uvicorn.Config(app, log_level="critical"))
    thread = threading.Thread(
        target=server.run, kwargs={"sockets": [sock]}, daemon=True
    )
    thread.start()
    try:
        with sync_playwright() as pw:
            chrome = launch_ui(pw)
            page = chrome.new_page(viewport={"width": 1180, "height": 780})
            page.set_default_timeout(5500)
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.add_init_script(
                "window.connection=" + json.dumps(f"{port} {a.token}") + ";" + BRIDGE
            )
            page.goto(url + "/ui/")

            def btn(name, exact=True):
                return page.get_by_role("button", name=name, exact=exact)

            def shot(name):
                page.screenshot(
                    path=str(
                        Path(os.getenv("XIAOHUI_UI_PREVIEW", str(tmp_path)))
                        / f"voice-{name}.png"
                    ),
                    animations="disabled",
                )

            btn("声音工作室").click()
            expect(btn("安装语音包")).to_be_visible()
            shot("install")
            btn("AI 练习提示词").click()
            for title, words in (
                ("练说话口吻", "corrections"),
                ("写录音稿", "盲测句"),
                ("对比效果", "损失下降"),
            ):
                btn(title).click()
                btn("复制提示词").click()
                value = page.evaluate("window.copied")
                assert (
                    words in value
                    and a.token not in value
                    and "练习稿 · 星期六" not in value
                )
            page.get_by_text("查看提示词全文", exact=True).click()
            shot("prompts")
            btn("创建音色").click()
            btn("安装语音包").click()
            expect(btn("快速体验", False)).to_have_attribute("aria-pressed", "true")
            shot("studio")
            page.emulate_media(color_scheme="dark")
            shot("studio-dark")
            page.emulate_media(color_scheme="light")
            btn("本机微调", False).click()
            btn("选择本机录音", False).click()
            page.get_by_label("音色名称").fill("晨风")
            expect(btn("一键本机微调")).to_be_disabled()
            page.get_by_label("这是我本人", exact=False).check()
            expect(btn("一键本机微调")).to_be_enabled()
            shot("tune")
            for width in (680, 800, 920, 1180):
                page.set_viewport_size(
                    {"width": width, "height": 640 if width < 1180 else 780}
                )
                assert page.evaluate("""()=>{
                    return [document.documentElement,...document.querySelectorAll(".studio-main,.studio-mode,.studio-submit,.studio-file")]
                      .every(n=>n.scrollWidth<=n.clientWidth+1);
                }""")
                if width == 680:
                    shot("compact")
            btn("一键本机微调").click()
            expect(btn("取消任务")).to_be_visible()
            shot("progress")
            btn("取消任务").click()
            expect(page.get_by_text("任务已取消", exact=False)).to_be_visible()
            btn("一键本机微调").click()
            page.evaluate("window.completeJob()")
            expect(btn("微调后")).to_be_visible()
            page.get_by_text("查看训练结果", exact=True).click()
            shot("compare")
            page.locator(".speech-editor summary").click()
            page.get_by_label("语速", exact=True).select_option("easy")
            page.get_by_label("情绪表现", exact=True).select_option("expressive")
            page.get_by_label("候选筛选", exact=True).select_option("best")
            page.get_by_label("原词", exact=True).fill("AI")
            page.get_by_label("读音", exact=True).fill("诶爱")
            btn("添加读音").click()
            page.get_by_label("试听内容", exact=True).fill("这个AI真方便。")
            shot("delivery")
            btn("仅参考音").click()
            btn("微调后").click()
            demos = page.evaluate("ops.filter(v=>v.op==='listenDemo')")
            assert [d["comparison"] for d in demos] == ["yes", "no"]
            assert demos[0]["voice"] == demos[1]["voice"] == "v_" + "a" * 32
            assert demos[0]["text"] == demos[1]["text"]
            opts = json.loads(demos[1]["speechOptions"])
            assert opts == {
                "pace": "easy",
                "tone": "expressive",
                "quality": "best",
                "lexicon": [["AI", "诶爱"]],
            }
            assert demos[0]["speechOptions"] == demos[1]["speechOptions"]
            page.get_by_label("声音性格", exact=True).select_option("wry")
            page.get_by_label("偏好情绪", exact=True).select_option("cute")
            page.get_by_label("停顿", exact=True).select_option("breath")
            btn("预热音色").click()
            expect(btn("已预热")).to_be_visible()
            btn("慢一点").click()
            expect(btn("慢一点")).to_have_attribute("aria-pressed", "true")
            btn("微调后").click()
            opts = json.loads(
                page.evaluate("ops.filter(v=>v.op==='listenDemo').at(-1).speechOptions")
            )
            assert (
                opts["persona"] == "wry"
                and opts["feeling"] == "cute"
                and opts["pause"] == "breath"
            )
            assert opts["learning"]["tempo"] == -1
            assert "这个AI真方便" not in page.evaluate("JSON.stringify(localStorage)")
            page.locator(".speech-editor summary").click()
            page.locator(".studio-main").evaluate("(el)=>el.scrollTop=0")
            shot("preferences")
            panel = page.locator(".blind-panel")
            page.get_by_label("试听内容", exact=True).fill("我们先去吃饭，回来再说。")
            panel.locator("summary").click()
            btn("生成两段").click()
            expect(btn("更喜欢 A")).to_be_disabled()
            btn("播放 A").click()
            btn("播放 A").click()
            expect(btn("更喜欢 B")).to_be_disabled()
            btn("播放 B").click()
            expect(btn("更喜欢 A")).to_be_enabled()
            expect(panel).not_to_contain_text("A · 舒缓")
            btn("更喜欢 A").click()
            expect(panel).to_contain_text("A · 舒缓")
            expect(panel).to_contain_text("参考语速")
            expect(panel).to_contain_text("随内容")
            expect(btn("更喜欢 A")).to_have_attribute("aria-pressed", "true")
            panel.evaluate("(el)=>el.scrollIntoView({block:'center'})")
            shot("blind")
            page.set_viewport_size({"width": 800, "height": 705})
            panel.evaluate("(el)=>el.scrollIntoView({block:'center'})")
            shot("blind-small")
            assert panel.evaluate("e=>e.scrollWidth-e.clientWidth") < 3
            page.set_viewport_size({"width": 1180, "height": 780})
            btn("更喜欢 A").click()
            expect(btn("更喜欢 A")).to_have_attribute("aria-pressed", "false")
            btn("差不多").click()
            expect(panel).to_contain_text("本次不改变偏好")
            btn("更喜欢 B").click()
            assert "local-trial" not in page.evaluate("JSON.stringify(localStorage)")
            assert "我们先去吃饭" not in page.evaluate("JSON.stringify(localStorage)")
            panel.get_by_role("button", name="停顿", exact=True).click()
            expect(btn("播放 A")).to_have_count(0)
            btn("生成两段").click()
            btn("播放 B").click()
            btn("播放 A").click()
            btn("更喜欢 A").click()
            expect(panel).to_contain_text("A · 连贯")
            page.get_by_label("试听内容", exact=True).fill("换一条，看看。")
            expect(btn("播放 A")).to_have_count(0)
            assert page.evaluate("ops.some(v=>v.op==='blindDrop')")
            btn("生成两段").click()
            expect(btn("播放 A")).to_be_visible()
            page.locator(".speech-editor summary").click()
            page.get_by_role("combobox", name="停顿", exact=True).select_option("auto")
            expect(btn("播放 A")).to_have_count(0)
            expect(panel).not_to_contain_text("当前有手动设置")
            page.locator(".speech-editor summary").click()
            panel.locator("summary").click()
            assert "练习稿 · 星期六" not in page.evaluate(
                "JSON.stringify(localStorage)"
            )
            btn("删除音色").click()
            btn("取消").click()
            assert not page.evaluate("ops.some(v=>v.op==='studioDelete')")
            btn("删除音色").click()
            btn("确认删除").click()
            expect(btn("一键本机微调")).to_be_disabled()
            assert not page.evaluate(
                "ops.some(v=>!v.op.startsWith('studio') && !['listenDemo','warmVoice','voiceMeter','blindMake','blindPlay','blindDrop'].includes(v.op))"
            )
            assert not page.evaluate(
                "Object.keys(localStorage).some(k=>k.startsWith('xiaohui.speech.'))"
            )
            assert not errors
            chrome.close()
    finally:
        server.should_exit = True
        thread.join(5)
