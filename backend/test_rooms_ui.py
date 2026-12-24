"""Two isolated WeChat rooms, app events and language switching. No native access."""

import asyncio
import json
import os
from pathlib import Path
import socket
import sys
import threading

import pytest
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.testclient import TestClient
from playwright.sync_api import sync_playwright, expect
import uvicorn

BRIDGE = """
const wait=window.setTimeout.bind(window);
window.setTimeout=(f,n,...args)=>wait(f,n>=100?Math.min(n,80):n,...args);
window.rooms={};
window.ops=[];
window.touched=[];
window.control=(action)=>window.dispatchEvent(new CustomEvent("xiaohui-control",{detail:{action}}));
for (const id of ["A","B"]) {
 rooms[id]={id,armed:false,scans:0,mode:"text",
  rows:[{id:id+"start",text:"Before start",side:"out"}],sent:[]};
}
window.arrive=(pin,id,text,side="in")=>{
 rooms[pin].rows.push({id:pin+id,member:side==="in"?"a".repeat(16):"",proof:"proof"+pin+id,text,side});
};
window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
 if(cmd==="connect")return window.connection;
 if(cmd!=="wechat")return;
 const data=JSON.parse(args.payload);
 const {op,pin,id,text}=data;
 ops.push(op);
 if(op.startsWith("studio"))return JSON.stringify({installed:true,busy:false,voices:[],selection:{},job:{stage:"idle"}});
 if(op==="materialPick")return JSON.stringify({kind:"image",text:"Weekend Book Club",limited:false});
 if(op==="list")return JSON.stringify({items:[{name:"Book Club",id:"A"},{name:"Studio",id:"B"}]});
 if(op==="choose")return JSON.stringify({name:id==="A"?"Book Club":"Studio",pin:id,direct:false,memoryId:id.repeat(32)});
 const room=rooms[pin];
 if(!room)throw Error("unexpected "+op);
 if(op==="arm"||op==="stop"){
   room.armed=op==="arm";room.canInitiate=data.proactive==="yes";
   return '{"status":"ok"}';
 }
 if(op==="setSpeech"){room.mode=data.speak==="yes"?"voice":"text";return JSON.stringify({status:"ok",speak:data.speak==="yes"});}
 if(op==="release")return "{}";
 if(!room.armed)throw Error("unarmed "+op);
 if(op==="scan"){room.scans++;return JSON.stringify({items:room.rows,draft:room.draft||""});}
 if(op==="send"||op==="speak"){
   if(!room.rows.some(m=>m.side==="in" && m.id===id && m.text===data.body && m.proof===data.proof))throw Error("wrong source");
   room.sent.push({text,id,op});
   if(room.uncertain){room.uncertain=false;return '{"status":"uncertain"}';}
   const echo=pin+"reply"+room.sent.length;
   room.rows.push({id:echo,side:"out",text});
   return JSON.stringify({status:"confirmed",id:echo});
 }
 throw Error("unexpected "+op);
}};
"""


@pytest.mark.skipif(sys.platform != "darwin", reason="Mac desktop bridge")
def test_rooms_ui(isolated_backend, monkeypatch, tmp_path, launch_ui):
    a = isolated_backend
    calls = []

    class Fake:
        def get_password(self, *_):
            return "test-only"

        def set_password(self, *_):
            return None

    release = threading.Event()

    async def reply(self, body):
        data = json.loads(body["messages"][-1]["content"])
        msg = data["当前来信"]
        calls.append((msg, data))
        if msg == "When do we meet?" and sum(q == msg for q, _ in calls) == 1:
            import httpx

            raise httpx.ConnectError("mock outage")
        if "taking over" in msg:
            while not release.is_set():
                await asyncio.sleep(0.01)
        yield "I’ll grab a table by the window. See you at ten!", None

    monkeypatch.setattr(a, "vault", Fake)
    monkeypatch.setattr(a.DeepSeek, "generate", reply)
    with TestClient(a.app, headers={"Authorization": "Bearer " + a.token}) as client:
        result = client.post(
            "/api/v1/models",
            json={"display_name": "DeepSeek", "model_id": "deepseek-chat"},
        )
        assert result.is_success
        key = result.json()["id"]
        assert client.put(
            f"/api/v1/models/{key}/key", json={"key": "test-only"}
        ).is_success
    app = FastAPI()
    ui = Path(__file__).resolve().parents[1] / "dist"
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
            browser = launch_ui(pw)
            page = browser.new_page(viewport={"width": 1180, "height": 780})
            page.set_default_timeout(8500)
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.add_init_script(
                "window.connection=" + json.dumps(f"{port} {a.token}") + ";" + BRIDGE
            )
            page.goto(url + "/ui/")

            def shot(name):
                directory = Path(os.getenv("XIAOHUI_UI_PREVIEW", str(tmp_path)))
                directory.mkdir(parents=True, exist_ok=True)
                page.screenshot(
                    path=str(directory / f"{name}.png"), animations="disabled"
                )
                assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
                if os.getenv("XIAOHUI_UI_PREVIEW"):
                    (directory / (name + ".txt")).write_text(
                        page.locator("body").inner_text()
                    )

            def button(name):
                return page.get_by_role("button", name=name, exact=True)

            def click(name):
                button(name).click()

            def auth():
                page.locator(".room-pane:visible .authorize input").check()
                click("Start auto-reply")
                expect(button("Pause now")).to_be_visible()

            expect(button("选择会话")).to_be_visible()
            shot("home")
            click("Switch to English")
            expect(button("Select chat")).to_be_visible()
            page.reload()
            expect(button("Select chat")).to_be_visible()
            shot("english")
            click("Memory Center")
            expect(page.locator(".memory-intro")).to_be_visible()
            click("Voice Studio")
            expect(button("Create voice")).to_be_visible()
            shot("studio")
            click("Settings")
            expect(page.get_by_label("Language", exact=True)).to_have_value("en")
            shot("settings")
            click("AI Chat")
            draft = page.get_by_label("Message text", exact=True)
            draft.fill("好友消息，不翻译")
            click("切换到简体中文")
            expect(page.get_by_label("好友消息正文", exact=True)).to_have_value(
                "好友消息，不翻译"
            )
            click("Switch to English")
            expect(draft).to_have_value("好友消息，不翻译")
            shot("chat")
            click("Attach")
            extract = page.get_by_label("Extracted text")
            expect(extract).to_have_value("Weekend Book Club")
            permission = page.get_by_role(
                "checkbox", name="For this reply", exact=False
            )
            expect(permission).not_to_be_checked()
            permission.check()
            extract.fill("Book club start at 7")
            expect(permission).not_to_be_checked()
            assert not calls
            shot("material")
            click("Remove attachment")
            expect(extract).to_have_count(0)
            click("Auto-reply")
            page.get_by_label("WeChat chats", exact=True).select_option("A")
            page.locator(".picture-tools summary").click()
            expect(
                page.get_by_role("checkbox", name="Read new images", exact=False)
            ).not_to_be_checked()
            page.get_by_label("Group replies", exact=True).select_option("mention")
            expect(page.locator(".picture-tools")).to_have_count(0)
            page.get_by_label("My group nickname", exact=True).fill("Robin")
            page.locator(".learned summary").click()
            page.get_by_label("Learn from new text I type myself").check()
            page.get_by_label("Chat note", exact=True).fill("Prefers weekend meetings")
            click("Add note")
            expect(page.locator(".pinned-note")).to_have_count(1)
            page.locator(".learned summary").click()
            page.locator(".room-pane:visible").evaluate(
                "e=>e.scrollIntoView({block:'start'})"
            )
            shot("group")
            page.get_by_label("Reply pace", exact=True).select_option("patient")
            click("Memory Center")
            expect(page.locator(".desk-head h2")).to_have_text("Book Club")
            page.locator(".desk-sections button").nth(1).click()
            expect(page.locator(".desk-item")).to_contain_text(
                "Prefers weekend meetings"
            )
            click("Edit note")
            expect(page.locator(".note-editor textarea")).to_have_value(
                "Prefers weekend meetings"
            )
            page.locator(".note-editor textarea").fill(
                "Prefers weekend meetings with coffee"
            )
            click("Save note")
            expect(page.locator(".desk-item")).to_contain_text("with coffee")
            shot("notes")
            click("Chat settings")
            expect(page.get_by_label("Reply pace", exact=True)).to_have_value("patient")
            page.get_by_label("Reply pace", exact=True).select_option("fast")
            auth()
            page.wait_for_function("rooms.A.scans>0")
            page.evaluate("arrive('A','1','@SomeoneElse how are you?')")
            page.wait_for_function("rooms.A.scans>5")
            assert not calls
            page.evaluate(
                "arrive('A','2','@Robin coffee before book club on Saturday?')"
            )
            page.wait_for_function("rooms.A.sent.length===1")
            assert len(calls) == 1 and "Prefers weekend meetings" in str(calls[0][1])
            assert page.evaluate("rooms.A.sent[0].id") == "A2"
            assert not page.evaluate("rooms.A.canInitiate")
            page.locator(".feedback summary").click()
            click("Warmer")
            expect(button("Warmer")).to_have_attribute("aria-pressed", "true")
            click("Edit example")
            page.get_by_label("How I would say it").fill("好呀，正好想去")
            click("Save example")
            page.evaluate("arrive('A','3','On my way','out')")
            page.wait_for_function(
                "Object.keys(localStorage).some(k=>k.includes('.learn.') && JSON.parse(localStorage[k]).rows.some(r=>r.id==='A3'))"
            )
            assert "On my way" not in page.evaluate("JSON.stringify(localStorage)")
            click("Memory Center")
            expect(page.locator(".desk-list .desk-item")).to_have_count(2)
            page.get_by_label("Search this chat’s memory").fill("Robin")
            expect(page.locator(".desk-list .desk-item")).to_have_count(1)
            page.get_by_label("Search this chat’s memory").fill("missing")
            expect(
                page.get_by_text("No matching messages", exact=False)
            ).to_be_visible()
            page.get_by_label("Search this chat’s memory").fill("")
            expect(page.locator(".desk-list .desk-item")).to_have_count(2)
            expect(button("Save as note")).to_be_disabled()
            shot("memory")
            page.locator(".desk-sections button").nth(2).click()
            expect(page.locator(".training-panel")).to_contain_text("A warmer tone")
            shot("learning")
            page.locator(".training-panel button").first.click()
            expect(page.locator(".training-numbers b").first).to_have_text("0")
            assert page.evaluate("rooms.A.armed")
            assert len(calls) == 1
            for width in [390, 680, 1180]:
                page.set_viewport_size({"width": width, "height": 780})
                shot("learn-" + str(width))
                assert page.evaluate(
                    """()=>[...document.querySelectorAll('.memory-desk,.nav-row,.training-panel,.desk-sections')].every(n=>n.scrollWidth<=n.clientWidth+2)"""
                )
            click("Chat settings")
            click("Add chat")
            page.get_by_label("WeChat chats", exact=True).select_option("B")
            auth()
            page.wait_for_function("rooms.B.scans>0")
            page.evaluate("rooms.B.uncertain=true; arrive('B','3','When do we meet?')")
            page.wait_for_function("rooms.B.sent.length===1")
            assert sum(q == "When do we meet?" for q, _ in calls) == 2
            assert "Prefers weekend meetings" not in str(calls[-1][1])
            page.locator(".delivery-review:visible summary").click()
            page.locator(".review-rows:visible button").first.click()
            click("Skip")
            expect(page.locator(".delivery-review")).to_have_count(0)
            page.evaluate("arrive('B','4','I am taking over')")
            expect(
                page.locator(".room-pane:visible .roomtitle strong")
            ).to_contain_text("Writing")
            page.evaluate("arrive('B','5','Typed on my own','out')")
            page.wait_for_function("rooms.B.scans>15")
            page.wait_for_timeout(350)
            release.set()
            page.wait_for_timeout(650)
            assert page.evaluate("rooms.B.sent.length") == 1
            click("Xiaohui home")
            expect(page.locator(".home-chat")).to_have_count(2)
            expect(page.locator(".home-metrics dd").first).to_have_text("2")
            expect(page.locator(".home-metrics dd").nth(1)).to_have_text("1")
            shot("active")
            click("切换到简体中文")
            expect(button("全部暂停")).to_be_visible()
            shot("chats")
            click("Switch to English")
            expect(button("Pause all")).to_be_visible()
            page.set_viewport_size({"width": 800, "height": 630})
            shot("compact")
            click("Pause all")
            page.wait_for_function("!rooms.A.armed && !rooms.B.armed")
            click("Resume paused chats")
            page.wait_for_function("rooms.A.armed && rooms.B.armed")
            page.wait_for_timeout(450)
            assert page.evaluate("rooms.A.sent.length+rooms.B.sent.length") == 2
            page.evaluate("control('voice')")
            page.wait_for_function("rooms.B.mode==='voice'")
            assert page.evaluate("rooms.A.mode") == "text"
            page.evaluate("control('text')")
            page.wait_for_function("rooms.B.mode==='text'")
            click("Pause all")
            page.wait_for_function("!rooms.A.armed && !rooms.B.armed")
            assert not errors
            browser.close()
    finally:
        release.set()
        server.should_exit = True
        thread.join(5)
        sock.close()
