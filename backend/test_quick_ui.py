"""Quick send with a simulated, completely offline native bridge."""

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
window.ops=[];window.answer="confirmed";window.available=true;
let counter=0;
const levels=Array.from({length:64},(_,i)=>Math.round(90*Math.sin(i*.35)**2+5));
window.__TAURI_INTERNALS__={invoke:async (cmd,args)=>{
  if(cmd==="connect")return window.connection;
  if(cmd!=="wechat")return;
  const data=JSON.parse(args.payload);
  window.ops.push(data);
  const {op}=data;
  if(op==="list")return JSON.stringify({items:[{id:"alpha",name:"读书会"},{id:"beta",name:"远山"}]});
  if(op==="voiceStatus")return JSON.stringify({ready:available,qingyu:true,voices:[{id:"v_"+"c".repeat(32),name:"练习音色",usable:true}]});
  if(op==="warmVoice")return JSON.stringify({status:"ready"});
  if(op==="quickChoose"){
    const direct=data.id==="beta";
    return JSON.stringify({pin:"p"+(++counter),direct,name:direct?"远山（单聊）":"读书会（3人）"});
  }
  if(op==="quickRelease")return "{}";
  if(op==="voiceMeter")return JSON.stringify({levels,seconds:2.6,elapsed:1.2});
  if(op==="quickPreview"){
    await new Promise(r=>setTimeout(r,580));
    return JSON.stringify({ticket:"single-use",seconds:2.6,status:"ok",levels})
  }
  if(op==="quickVoice"){
    await new Promise(r=>setTimeout(r,180));
    if(answer==="lost")throw Error("transport");
    if(answer==="draft")return JSON.stringify({error:"微信已有草稿，清空后会自动继续"});
    return JSON.stringify({status:answer,id:"receipt",levels,seconds:2.6});
  }
  throw Error("Unexpected operation "+op);
}};
"""


@pytest.mark.skipif(sys.platform != "darwin", reason="Mac voice studio")
def test_quick_voice(isolated_backend, tmp_path, monkeypatch, launch_ui):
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

            page.get_by_role("button", name="首页", exact=True).click()
            expect(btn("快捷语音")).to_be_visible()
            shot("home")
            btn("快捷语音").click()
            expect(btn("刷新会话")).to_be_visible()
            page.get_by_label("筛选微信会话").fill("读")
            expect(page.locator(".quick-chats button")).to_have_count(1)
            page.locator(".quick-chats button").click()
            expect(page.get_by_text("读书会（3人）")).to_be_visible()
            expect(btn("发送语音")).to_be_disabled()
            page.get_by_label("发送音色").select_option("v_" + "c" * 32)
            text = page.get_by_label("要发送的语音内容")
            text.fill("验证码 123456")
            expect(btn("先试听")).to_be_disabled()
            text.fill("我已经到啦，你慢慢来。")
            for width in (390, 680, 1180):
                page.set_viewport_size(
                    {"width": width, "height": 650 if width < 1180 else 780}
                )
                assert page.locator(".quick-panel").evaluate(
                    "(d)=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth"
                )
            btn("先试听").click()
            expect(page.locator(".quick-script .voice-envelope")).to_be_visible()
            expect(btn("重新试听")).to_be_enabled()
            shot("quick")
            assert not page.evaluate("ops.some(v=>v.op==='quickVoice')")
            # Double taps cannot submit twice. The exact preview must be used.
            btn("发送语音").evaluate("(button)=>{button.click();button.click()}")
            expect(page.get_by_text("已确认发出一条微信语音")).to_be_visible()
            shot("sent")
            sent = page.evaluate("ops.filter(v=>v.op==='quickVoice')")
            assert len(sent) == 1 and sent[0]["ticket"] == "single-use"
            assert sent[0]["pin"] == "p1" and sent[0]["voice"] == "v_" + "c" * 32
            assert sent[0]["text"] == "我已经到啦，你慢慢来。"
            btn("喜欢这版").click()
            assert "我已经到啦" not in page.evaluate("JSON.stringify(localStorage)")
            btn("完成").click()
            for answer in ["draft", "uncertain", "lost"]:
                page.evaluate("(s)=>window.answer=s", answer)
                btn("快捷语音").click()
                page.locator(".quick-chats button").last.click()
                expect(page.get_by_text("远山（单聊）")).to_be_visible()
                text.fill("刚才那句不用了。")
                btn("先试听").click()
                expect(btn("重新试听")).to_be_enabled()
                text.fill("改成这句。")
                btn("发送语音").click()
                if answer == "draft":
                    expect(
                        page.get_by_text("微信里有草稿，已停止。请先处理草稿。")
                    ).to_be_visible()
                    page.keyboard.press("Escape")
                else:
                    expect(
                        page.get_by_text(
                            "无法核实发送结果。请在微信检查，本次不会重发。"
                        )
                    ).to_be_visible()
                    expect(btn("发送语音")).to_have_count(0)
                    btn("完成").click()
            sent = page.evaluate("ops.filter(v=>v.op==='quickVoice')")
            assert len(sent) == 4
            assert all(
                "ticket" not in request and request["text"] == "改成这句。"
                for request in sent[1:]
            )
            page.evaluate("window.available=false")
            btn("快捷语音").click()
            page.locator(".quick-chats button").last.click()
            text.fill("只在本机听")
            expect(btn("先试听")).to_be_enabled()
            expect(btn("发送语音")).to_be_disabled()
            page.keyboard.press("Escape")
            assert not page.evaluate(
                "ops.some(v=>['arm','speak','send','initiate'].includes(v.op))"
            )
            assert not errors, errors
            chrome.close()
    finally:
        server.should_exit = True
        thread.join(5)
