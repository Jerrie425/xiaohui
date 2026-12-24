import AppKit
import ApplicationServices
import CryptoKit

typealias AX = AXUIElement
func attr(_ e:AX,_ key:String)->CFTypeRef? {
    var v:CFTypeRef?
    guard AXUIElementCopyAttributeValue(e,key as CFString,&v) == .success else {return nil}
    return v
}
func string(_ e:AX,_ key:String)->String {attr(e,key) as? String ?? ""}
func ident(_ e:AX)->String {string(e,"AXIdentifier")}
func children(_ e:AX)->[AX] {attr(e,"AXChildren") as? [AX] ?? []}
func frame(_ e:AX)->CGRect {
    var p=CGPoint.zero, s=CGSize.zero
    guard let a=attr(e,"AXPosition"),let b=attr(e,"AXSize"),
          CFGetTypeID(a)==AXValueGetTypeID(),CFGetTypeID(b)==AXValueGetTypeID(),
          AXValueGetValue(a as! AXValue,.cgPoint,&p),AXValueGetValue(b as! AXValue,.cgSize,&s) else{return .zero}
    return CGRect(origin:p,size:s)
}
func scan(_ e:AX,_ depth:Int=0)->[AX] {
    if depth>14 || ["session_list","chat_message_list"].contains(ident(e)){return [e]}
    return [e]+children(e).flatMap{scan($0,depth+1)}
}
import ScreenCaptureKit

enum Failure: String,Error {
    case ax="请在系统设置的辅助功能中允许本助手"
    case chat="请打开微信主窗口并选择可发消息的单聊或群聊"
    case ambiguous="同名会话或窗口无法唯一确认，请先在微信中区分名称"
    case missing="目标会话位置已变化，请刷新会话列表后重选"
    case detached="未能打开独立聊天窗口，请在微信中双击会话，再重新选择"
    case changed="绑定窗口已关闭或身份发生变化，请重新选择会话"
    case draft="微信已有草稿，清空后会自动继续"
    case mode="回复方式已切换，正在按新方式重新核对"
    case recording="微信正在录音，结束后自动继续"
    case advanced="发送前有新消息，正在重新核对"
    case side="正在定位最新消息，暂不发送"
    case focus="正在等待微信窗口可用，恢复后自动继续"
    case input="微信没有接受输入，请检查草稿"
    case screen="判断头像位置需要屏幕录制权限。请授权后重启助手"
    case duplicate="这个会话已在列表中，请切换到对应会话"
    case denied="请先勾选并开启所选会话"
}
func digest(_ text:String)->String {
    SHA256.hash(data:Data(text.utf8)).map{String(format:"%02x",$0)}.joined()
}
func kind(_ name:String,_ header:String)->Int? {
    guard !name.isEmpty,!name.contains(where:{$0.isNewline}) else{return nil}
    if header==name {return 0}
    guard header.hasPrefix(name) else{return nil}
    let tail=header.dropFirst(name.count).trimmingCharacters(in:.whitespaces)
    guard (tail.hasPrefix("(") && tail.hasSuffix(")")) || (tail.hasPrefix("（") && tail.hasSuffix("）")),
          let count=Int(tail.dropFirst().dropLast()),count>0 else{return nil}
    return count
}
func messageSide(_ preview:String,_ body:String,_ name:String)->String {
    var member=""
    return messageSide(preview,body,name,&member)
}
func messageSide(_ preview:String,_ body:String,_ name:String,_ member:inout String)->String {
    member=""
    guard !body.isEmpty,!body.contains(where:{$0.isNewline}) else{return "unknown"}
    let lines=preview.components(separatedBy:"\n")
    guard lines.count>=2,lines[0]==name else{return "unknown"}
    var message=lines[1]
    if message==body {return "out"}
    if message.hasPrefix("[0条]"){return "unknown"}
    if let badge=message.range(of:#"^\[[1-9][0-9]*\+?条\][ \t]*"#,options:.regularExpression) {
        message=String(message[badge.upperBound...])
        if message.isEmpty && lines.count>2 {message=lines[2]}
    }
    for sep in [": ","：","： "] where message.hasSuffix(sep+body) {
        let author=message.dropLast(sep.count+body.count)
        if !author.isEmpty && author.count<=80 {
            member=String(digest(name+"\0"+author).prefix(16))
            return "in"
        }
    }
    // Long messages can be abbreviated only in the session preview. Match the
    // complete bubble separately in receipt(), and never relax incoming checks.
    let prefix=message.replacingOccurrences(of:#"(?:…+|\.{3})$"#,with:"",options:.regularExpression)
    if body.count>90 && prefix.count>=26 && prefix.count<body.count && body.hasPrefix(prefix) && !message.hasPrefix("[") {return "out"}
    return "unknown"
}
struct MessageRow {
    let id:String
    let text:String
    let side:String
    var member:String=""
    var voice=false
    var picture=false
    func json(pin:String)->[String:String] {
        var result=["id":id,"text":side=="unknown" ? "" : text,"side":side]
        if voice {result["kind"]="voice"}
        if picture {result["kind"]="picture"}
        if side=="in" && !text.isEmpty {result["proof"]=observation(pin,id,text);result["member"]=member}
        return result
    }
}

// Keep a receipt for text actually observed as incoming in this process.
// A busy conversation may scroll it off screen before generation completes.
private let observationKey = SymmetricKey(size:.bits256)
func observation(_ pin:String,_ id:String,_ text:String)->String {
    let bytes=Data((pin+"\0"+id+"\0"+text).utf8)
    return Data(HMAC<SHA256>.authenticationCode(for:bytes,using:observationKey)).base64EncodedString()
}
func matchesSource(_ rows:[MessageRow],pin:String,id:String,body:String,proof:String)->Bool {
    guard !body.isEmpty,proof==observation(pin,id,body) else{return false}
    if let row=rows.first(where:{$0.id==id}) {
        return row.side != "out" && row.text==body
    }
    return true
}

// WeChat only gives the sender's name for the latest preview. For earlier
// short single-line rows use the two layouts verified on this Mac (4.2.1).
// Never extrapolate this geometry to wrapped, truncated or attachment rows.
func rowSide(preview:String?, text:String, height:CGFloat, width:CGFloat, knownLayout:Bool,name:String)->String {
    if let preview=preview {
        let direction=messageSide(preview,text,name)
        if direction != "unknown" {return direction}
        if !preview.isEmpty {return "unknown"}
    }
    guard knownLayout, !text.isEmpty, text.utf16.count<=24,
          CGFloat(text.utf16.count)*20+180 < width,
          !text.contains(where:{$0.isNewline}),!text.hasPrefix("[") else{return "unknown"}
    if abs(height-57)<0.5{return "out"}
    if abs(height-79)<0.5{return "in"}
    return "unknown"
}

func receipt(_ rows:[MessageRow],prior:Set<String>,reply:String)->String? {
    rows.first{!prior.contains($0.id) && $0.side=="out" && $0.text==reply}?.id
}

// Access only session names while listing. A detached chat keeps its own
// history, input, and send control even when the main window changes chats.
let bundleID="com.tencent.xinWeChat"
func matches(_ tree:[AX],_ key:String)->AX?{
    let found=tree.filter{ident($0)==key}
    return found.count==1 ? found.first:nil
}
func caption(_ tree:[AX])->String{
    guard let t=matches(tree,"current_chat_name_label") else{return ""}
    return string(t,"AXValue")
}
func headerOf(_ tree:[AX])->String{
    guard let h=matches(tree,"big_title_line_h_view") else{return ""}
    return string(h,"AXValue")
}
func sleepFor(_ seconds:Double){ Thread.sleep(forTimeInterval:seconds) }
func hit(_ expected:AX,_ p:CGPoint)->Bool{
    var a:AX?
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&a) == .success else{return false}
    for _ in 0..<10 {
        guard let e=a else{return false}
        if CFEqual(e,expected){return true}
        guard let parent=attr(e,"AXParent"),CFGetTypeID(parent)==AXUIElementGetTypeID() else{return false}
        a=(parent as! AX)
    }
    return false
}
func minimized(_ w:AX)->Bool{attr(w,"AXMinimized") as? Bool == true}
func mini(_ w:AX,_ value:Bool){
    _=AXUIElementSetAttributeValue(w,"AXMinimized" as CFString,value ? kCFBooleanTrue:kCFBooleanFalse)
}
func front(_ app:NSRunningApplication)->Bool{
    attr(AXUIElementCreateApplication(app.processIdentifier),"AXFrontmost") as? Bool == true
}
func raiseWindow(_ w:AX,_ app:NSRunningApplication)throws{
    if minimized(w){ mini(w,false); sleepFor(0.42) }
    if app.isHidden {app.unhide()}
    if !front(app) {
        app.activate(options:[])
        _=AXUIElementSetAttributeValue(AXUIElementCreateApplication(app.processIdentifier),"AXFrontmost" as CFString,kCFBooleanTrue)
    }
    _=AXUIElementPerformAction(w,"AXRaise" as CFString)
    for _ in 0..<14 {
        if front(app) && !minimized(w){sleepFor(0.18);return}
        sleepFor(0.08)
    }
    throw Failure.focus
}
func scrollAt(_ list:AX,_ distance:Int32)throws{
    let r=frame(list), p=CGPoint(x:r.midX,y:r.midY)
    for _ in 0..<6 where !hit(list,p){ sleepFor(0.1) }
    guard r.width>60,r.height>50,hit(list,p),
          let ev=CGEvent(scrollWheelEvent2Source:nil,units:.pixel,wheelCount:1,wheel1:distance,wheel2:0,wheel3:0) else{throw Failure.focus}
    ev.location=p
    ev.post(tap:.cghidEventTap)
    sleepFor(0.36)
}
struct Desktop {
    let app:NSRunningApplication, windows:[AX], main:[AX], list:AX?
    var scope:String{"\(app.processIdentifier):\(app.launchDate?.timeIntervalSince1970 ?? 0)"}
    init()throws{
        guard AXIsProcessTrusted() else{throw Failure.ax}
        let apps=NSRunningApplication.runningApplications(withBundleIdentifier:bundleID)
        guard apps.count==1,let a=apps.first,let wins=attr(AXUIElementCreateApplication(a.processIdentifier),"AXWindows") as? [AX] else{throw Failure.chat}
        app=a;windows=wins
        let trees=wins.map{scan($0)}.filter{matches($0,"session_list") != nil}
        guard trees.count<=1 else{throw Failure.ambiguous}
        main=trees.first ?? [];list=matches(main,"session_list")
    }
    var rows:[AX]{list.map{children($0).filter{ident($0).hasPrefix("session_item_")}} ?? []}
    func rowsFor(_ name:String)->[AX]{rows.filter{ident($0)=="session_item_"+name}}
    func popups(_ name:String)->[AX]{
        windows.filter{w in
            guard string(w,"AXTitle")==name else{return false}
            let tree=scan(w)
            return matches(tree,"session_list")==nil && caption(tree)==name && matches(tree,"chat_message_list") != nil
        }
    }
    func options()->[[String:String]]{
        var names=rows.map{String(ident($0).dropFirst("session_item_".count))}
        for w in windows {
            let name=string(w,"AXTitle")
            if !name.isEmpty && !names.contains(name) && !popups(name).isEmpty {names.append(name)}
        }
        var seen=Set<String>()
        return names.filter{!$0.isEmpty && seen.insert($0).inserted}.map{name in
            ["name":name,"id":digest(scope+"\0"+name)]
        }
    }
    func detach(_ name:String)throws->AX{
        guard rowsFor(name).count<=1,popups(name).count<=1 else{throw Failure.ambiguous}
        if let existing=popups(name).first{return existing}
        guard let w=main.first,let l=list,rowsFor(name).count==1 else{throw Failure.missing}
        try raiseWindow(w,app)
        for _ in 0..<2 {
            let current=rowsFor(name)
            guard current.count==1,let row=current.first else{throw Failure.missing}
            let rect=frame(row).intersection(frame(l))
            let p=CGPoint(x:rect.midX,y:rect.midY)
            guard rect.height>22,rect.width>45 else{throw Failure.missing}
            for i in 1...2 {
                guard front(app),ident(row)=="session_item_"+name,hit(row,p) else{throw Failure.missing}
                guard let down=CGEvent(mouseEventSource:nil,mouseType:.leftMouseDown,mouseCursorPosition:p,mouseButton:.left),
                      let up=CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:p,mouseButton:.left) else{throw Failure.focus}
                for ev in [down,up] {ev.setIntegerValueField(.mouseEventClickState,value:Int64(i));ev.post(tap:.cghidEventTap);sleepFor(0.045)}
            }
            for _ in 0..<9 {
                sleepFor(0.13)
                let found=try Desktop().popups(name)
                if found.count>1 {throw Failure.ambiguous}
                if let ready=found.first {return ready}
            }
        }
        throw Failure.detached
    }
}
final class Binding {
    let name:String, pin:String, scope:String, group:Int, window:AX, history:AX, app:NSRunningApplication
    let knownLayout:Bool
    var armed=false, proactive=false, listen=false, speak=false
    var speaker="qingyu"
    var manual=false
    var pictures=false
    var photoCache=[String:MessageRow]()
    var observedMembers=[String:String]()
    var armID=UUID()
    var reading=false, earlier=false, restoreMini=false, inspectHistory=false
    var previousApp:NSRunningApplication?
    var historyCursor=HistoryCursor()
    var last="", lastPreview="", lastBottom:CGFloat=0, activity:NSObjectProtocol?
    var sides=[String:String]()
    init(_ desktop:Desktop,_ name:String,_ w:AX)throws{
        let tree=scan(w)
        guard caption(tree)==name,let n=kind(name,headerOf(tree)),let history=matches(tree,"chat_message_list"),
            matches(tree,"chat_input_field") != nil, matches(tree,"session_list")==nil else{throw Failure.chat}
        self.name=name;group=n;window=w;self.history=history;app=desktop.app
        scope=desktop.scope+":"+name
        pin=digest(scope+":\(CFHash(w)):\(CFHash(history)):"+UUID().uuidString)
        knownLayout=app.bundleURL.flatMap{Bundle(url:$0)}?.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String=="4.2.1"
    }
    func validate()throws{
        guard !app.isTerminated,string(window,"AXTitle")==name else{throw Failure.changed}
        let t=scan(window)
        guard caption(t)==name,kind(name,headerOf(t))==group,let h=matches(t,"chat_message_list"),CFEqual(h,history),matches(t,"session_list")==nil else{throw Failure.changed}
    }
    func bottom()throws{
        try validate()
        try raiseWindow(window,app)
        try validate()
        // A wheel event covers only a finite distance. After long imports
        // verify that the visible tail stopped moving and is fully in view.
        func position()->(String,Bool) {
            let area=frame(history)
            let visible=children(history).filter {
                ident($0)=="chat_bubble_item_view" && area.intersects(frame($0))
            }
            let marks=visible.map {
                String(Int(frame($0).minY-area.minY))+"|"+string($0,"AXTitle")
            }
            let clipped=visible.last.map{frame($0).maxY>area.maxY+2} ?? false
            return (digest(marks.joined(separator:"\0")),clipped)
        }
        var last=position()
        var stable=0
        let deadline=ProcessInfo.processInfo.systemUptime+30
        repeat {
            guard front(app),!minimized(window) else {throw Failure.focus}
            try validate()
            try scrollAt(history,-32000)
            try validate()
            let now=position()
            stable = now.0==last.0 ? stable+1:0
            if stable>=(earlier ? 2:1) && !now.1 {return}
            if stable>=3 && now.1 {throw Failure.side}
            last=now
        } while ProcessInfo.processInfo.systemUptime<deadline
        throw Failure.side
    }
    func arm()throws{
        guard !reading else{throw Failure.denied}
        try validate()
        if group==0 && !CGPreflightScreenCaptureAccess(){_ = CGRequestScreenCaptureAccess();throw Failure.screen}
        let prev=NSWorkspace.shared.frontmostApplication
        try bottom()
        // The user keeps the main window for normal conversations.
        mini(window,true)
        sleepFor(0.35)
        if prev?.bundleIdentifier != bundleID {prev?.activate(options:[])}
        last=""; lastPreview=""; sides.removeAll();observedMembers.removeAll();photoCache.removeAll()
        if activity==nil {activity=ProcessInfo.processInfo.beginActivity(options:[.userInitiatedAllowingIdleSystemSleep],reason:"用户开启微信会话自动回复")}
        armID=UUID()
        armed=true
    }
    func stop(){
        armed=false;proactive=false;pictures=false;photoCache.removeAll()
        if let a=activity{ProcessInfo.processInfo.endActivity(a);activity=nil}
    }
    deinit{stop()}
}
var bindings=[String:Binding]()
let nativeLock=NSLock()
func selectedChat(_ pin:String)throws->Binding{
    guard let b=bindings[pin],b.pin==pin else{throw Failure.changed}
    return b
}
func direction(_ image:CGImage)->String {
    let w=image.width,h=image.height
    guard w>200,h>=32 else{return "unknown"}
    var data=[UInt8](repeating:0,count:w*h*4)
    guard let ctx=CGContext(data:&data,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else{return "unknown"}
    ctx.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
    func variation(_ x0:Int)->Int {
        var count=0
        for y in 2..<h-2 {
            for x in x0..<x0+46 {
                let i=(y*w+x)*4
                if data[i+3]<220{return -1}
                if (0..<3).contains(where:{abs(Int(data[i+$0])-Int(data[i+4+$0]))>9}) {count+=1}
            }
        }
        return count
    }
    let left=variation(8),right=variation(w-54)
    if left>65 && right>=0 && right<6{return "in"}
    if right>65 && left>=0 && left<6{return "out"}
    return "unknown"
}
@available(macOS 14.0,*)
func inspect(_ rect:CGRect,_ window:CGRect,_ pid:pid_t,_ title:String)throws->String {
    guard CGPreflightScreenCaptureAccess() else{throw Failure.screen}
    let wait=DispatchSemaphore(value:0)
    var result="unknown"
    SCShareableContent.getExcludingDesktopWindows(true,onScreenWindowsOnly:true){ content,_ in
        let matches=content?.windows.filter{$0.owningApplication?.processID==pid && $0.title==title && abs($0.frame.minX-window.minX)<2 && abs($0.frame.minY-window.minY)<2 && abs($0.frame.width-window.width)<3} ?? []
        guard matches.count==1,let w=matches.first else{wait.signal();return}
        let filter=SCContentFilter(desktopIndependentWindow:w)
        let cfg=SCStreamConfiguration()
        cfg.showsCursor=false
        cfg.ignoreShadowsSingleWindow=true
        cfg.sourceRect=CGRect(x:rect.minX-window.minX,y:rect.minY-window.minY+3,width:rect.width,height:38)
        cfg.width=Int(rect.width);cfg.height=38
        SCScreenshotManager.captureImage(contentFilter:filter,configuration:cfg){ image,_ in
            if let img=image{result=direction(img)}
            wait.signal()
        }
    }
    guard wait.wait(timeout:.now()+4) == .success else{throw Failure.side}
    return result
}
// WeChat replaces the text composer during a manual recording. This is
// transient only after the bound window and chat identity have been verified.
func composerState(_ sendCount:Int,_ hasField:Bool,_ recording:Bool)->Failure? {
    if recording { return .recording }
    return sendCount==1 && hasField ? nil : .changed
}

// Only take an explicitly identified, fully visible image from this chat.
// Avatar and ambiguous layouts are intentionally ineligible. The original
// image is never serialized or sent across the webview bridge.
func photoBounds(_ frames:[CGRect],bubble:CGRect,history:CGRect)->CGRect? {
    let valid=frames.filter {
        $0.width>=58 && $0.height>=58 && $0.width<=min(620,bubble.width*0.8) &&
        $0.height<=630 && $0.width/$0.height<6 && $0.height/$0.width<6 &&
        bubble.contains($0) && history.contains($0) && $0.minX>=bubble.minX+40
    }
    return valid.count==1 ? valid[0] : nil
}
func photoLabel(_ text:String)->String? {
    switch text {
    case "图片","[图片]":return "图片"
    case "表情","动画表情","[表情]","[动画表情]":return "表情"
    default:return nil
    }
}
func photoMember(_ preview:String,_ name:String,_ label:String)->String? {
    for token in (label=="图片" ? ["[图片]"] : ["[动画表情]","[表情]"]) {
        var author=""
        if messageSide(preview,token,name,&author)=="in" && !author.isEmpty{return author}
    }
    return nil
}
func photoDescription(_ caption:String,label:String)->String? {
    let trimmed=caption.trimmingCharacters(in:.whitespacesAndNewlines)
    guard !trimmed.isEmpty,trimmed.range(of:#"验证码|动态口令|密码|密钥|身份证|银行卡|住址|sk-[a-z0-9_-]{10,}|gh[pousr]_|github_pat_|BEGIN .*PRIVATE KEY|(?:\d[\s-]*){7,}|https?://|[^\s]+@[^\s]+"#,options:[.regularExpression,.caseInsensitive])==nil else{return nil}
    return "[\(label) · 本机识别，可能有误]\n"+String(trimmed.prefix(450))
}
private final class ImageCrop: @unchecked Sendable {
    var image: CGImage?
    let done=DispatchSemaphore(value:0)
}
func cropPhoto(_ rect:CGRect,_ window:CGRect,_ pid:pid_t,_ title:String)->CGImage? {
    guard CGPreflightScreenCaptureAccess(),window.contains(rect) else{return nil}
    let output=ImageCrop()
    SCShareableContent.getExcludingDesktopWindows(true,onScreenWindowsOnly:true){ content,_ in
        let matches=content?.windows.filter{$0.owningApplication?.processID==pid && $0.title==title &&
           abs($0.frame.minX-window.minX)<2 && abs($0.frame.minY-window.minY)<2 &&
           abs($0.frame.width-window.width)<3 && abs($0.frame.height-window.height)<3} ?? []
        guard matches.count==1,let w=matches.first else{output.done.signal();return}
        let filter=SCContentFilter(desktopIndependentWindow:w)
        let cfg=SCStreamConfiguration()
        cfg.showsCursor=false
        cfg.ignoreShadowsSingleWindow=true
        cfg.sourceRect=rect.offsetBy(dx:-window.minX,dy:-window.minY)
        cfg.width=Int(rect.width*2);cfg.height=Int(rect.height*2)
        SCScreenshotManager.captureImage(contentFilter:filter,configuration:cfg){ image,_ in
            output.image=image
            output.done.signal()
        }
    }
    guard output.done.wait(timeout:.now()+3) == .success else{return nil}
    return output.image
}
func readPhoto(_ b:Binding,_ bubble:AX,_ id:String,_ label:String,_ preview:String)->MessageRow? {
    guard b.armed,b.pictures,!b.reading,!minimized(b.window),CGPreflightScreenCaptureAccess(),
        (try? b.validate()) != nil else{return nil}
    let f=frame(bubble), w=frame(b.window), area=frame(b.history)
    guard area.contains(f), f.height>85 else{return nil}
    var member=""
    if b.group>0 {
        guard let author=photoMember(preview,b.name,label) else{return nil}
        member=author
    } else if (try? inspect(f,w,b.app.processIdentifier,b.name)) != "in" {return nil}
    func bounds()->CGRect?{
        let images=scan(bubble).filter{string($0,"AXRole")=="AXImage"}.map{frame($0)}
        return photoBounds(images,bubble:f,history:area)
    }
    guard let rect=bounds(),let image=cropPhoto(rect,w,b.app.processIdentifier,b.name),
        frame(b.window)==w,frame(bubble)==f,bounds()==rect, bubbleKey(b,bubble)==id,
        (try? b.validate()) != nil else{return nil}
    var caption=Material.describe(image)
    if label=="表情" {
        // Sample one further pose only while the very same bubble is visible.
        // The second capture is bounded to the original media rectangle.
        sleepFor(0.16)
        guard !minimized(b.window),frame(b.window)==w,frame(bubble)==f,bounds()==rect,
              bubbleKey(b,bubble)==id,(try? b.validate()) != nil,
              let second=cropPhoto(rect,w,b.app.processIdentifier,b.name),
              frame(b.window)==w,frame(bubble)==f,bounds()==rect,bubbleKey(b,bubble)==id,
              (try? b.validate()) != nil else {return nil}
        let change=Material.Frame(image,"").distance(Material.Frame(second,""))
        if change>4 {
            let next=Material.describe(second)
            if !next.isEmpty && next != caption {
                caption += "\n后一帧 · "+next
            }
        }
    }
    guard let text=photoDescription(caption,label:label) else{return nil}
    return MessageRow(id:id,text:text,side:"in",member:member,picture:true)
}


struct Conversation {
    var binding:Binding, latest:String
    var field:AX,send:AX,window:AX
    var rows:[MessageRow]
    var pin:String{binding.pin}
    var draft:String{string(field,"AXValue")}
    var enabled:Bool{attr(send,"AXEnabled") as? Bool == true}
    init(_ b:Binding,_ adjust:Bool=false)throws {
        try b.validate()
        guard b.armed || b.reading else{throw Failure.denied}
        binding=b;window=b.window
        let tree=scan(b.window)
        let buttons=tree.filter{string($0,"AXRole")=="AXButton" && [string($0,"AXTitle"),string($0,"AXDescription")].contains("发送")}
        let composer=matches(tree,"chat_input_field")
        if let failure=composerState(buttons.count,composer != nil,voiceButtonIn(tree,"发送语音") != nil) {throw failure}
        guard let button=buttons.first,let input=composer else{throw Failure.changed}
        field=input;send=button
        let desktop=try Desktop(), sessions=desktop.rowsFor(b.name)
        guard sessions.count<=1,desktop.popups(b.name).count==1 else{throw Failure.ambiguous}
        let preview=sessions.first.flatMap{r in ["AXTitle","AXDescription","AXValue"].map{string(r,$0)}.first{$0.hasPrefix(b.name+"\n")}} ?? ""
        let revision=preview.components(separatedBy:"\n").dropFirst().prefix(2).joined(separator:"\n")
        let area=frame(b.history)
        guard area.width>200,area.height>50 else{throw Failure.side}
        let visible=children(b.history).filter{ident($0)=="chat_bubble_item_view" && area.intersects(frame($0)) && frame($0).height>0}
        func key(_ bubble:AX)->String{bubbleKey(b,bubble)}
        let end=visible.last.map(key) ?? ""
        let bottom=visible.last.map{frame($0).maxY-area.maxY} ?? 0
        let wasMini=minimized(b.window)
        let prev=NSWorkspace.shared.frontmostApplication
        var raised=false
        defer{
            if raised && wasMini {mini(b.window,true)}
            if raised && front(b.app) && prev?.bundleIdentifier != bundleID {prev?.activate(options:[])}
        }
        let moved = !b.last.isEmpty && (end != b.last || abs(bottom-b.lastBottom)>2)
        let changedPreview = !revision.isEmpty && revision != b.lastPreview
        // Scroll only the pinned chat. Never process the temporary rows visible
        // during a manual scroll or a change to the main conversation.
        if adjust && !b.last.isEmpty && (moved || changedPreview) {
            let tail=visible.last.map{string($0,"AXTitle")} ?? ""
            let newest = b.group>0 && messageSide(preview,tail,b.name) != "unknown"
            if !newest || bottom>2 || (end==b.last && abs(bottom-b.lastBottom)>2) {
                raised=true
                try b.bottom()
                self=try Conversation(b,false)
                return
            }
        }
        var buffer:[MessageRow]=[]
        for bubble in visible.suffix(48) {
            let f=frame(bubble), text=string(bubble,"AXTitle"), id=key(bubble)
            let clip=voiceClip(text)
            var side="unknown"
            if let label=photoLabel(text),f.height>85 {
                // No media backlog. Require a previous visible tail from this
                // same arming, and a genuinely new last row at the bottom.
                if b.armed && b.pictures && !b.reading {
                    if let item=b.photoCache[id]{buffer.append(item);continue}
                    let fresh=id==end && !b.last.isEmpty && id != b.last && bottom<=2 &&
                        visible.dropLast().contains{key($0)==b.last}
                    if fresh,let item=readPhoto(b,bubble,id,label,preview) {
                        b.photoCache[id]=item
                        buffer.append(item);continue
                    }
                }
                buffer.append(MessageRow(id:id,text:"",side:"unknown"));continue
            }
            let nonText=["视频","语音","文件","[视频]","[文件]"].contains(text) && f.height>85
            if !nonText && !text.isEmpty && f.height>=41 && !(b.reading && clip?.text.isEmpty==true) {
                if b.group>0 {
                    side=rowSide(preview:!b.earlier && id==end ? preview:nil,text:text,height:f.height,width:f.width,knownLayout:b.knownLayout,name:b.name)
                }
                if side=="unknown" && (b.group==0 || (b.reading && b.inspectHistory)) {
                    // Only the top 41 points are inspected. During history paging
                    // an entire long message might never fit in the viewport.
                    func fits(_ rect:CGRect)->Bool {
                        var crop=rect
                        if b.reading {crop.size.height=41}
                        return frame(b.history).insetBy(dx:-1,dy:-1).contains(crop)
                    }
                    if let cached=b.sides[id] {side=cached}
                    else if fits(f) {
                        if minimized(b.window){raised=true;try raiseWindow(b.window,b.app)}
                        try b.validate()
                        let actual=frame(bubble)
                        guard key(bubble)==id,fits(actual) else{throw Failure.side}
                        side=try inspect(actual,frame(b.window),b.app.processIdentifier,b.name)
                        guard frame(bubble)==actual,key(bubble)==id else{throw Failure.side}
                        if side != "unknown" {b.sides[id]=side}
                    }
                }
            }
            var author=""
            if b.group>0 && !b.earlier && id==end && side=="in" {
                _=messageSide(preview,text,b.name,&author)
            }
            if let clip=clip {
                if b.group>0 {
                    author=""
                    let latest = !b.earlier && id==end
                    side=voiceDirection(clip.seconds,latest ? preview:"",b.name,f.height,b.knownLayout,clip.text.isEmpty,&author)
                    if side=="unknown"{side=b.sides[id] ?? "unknown"}
                    if side != "unknown"{b.sides[id]=side}
                    if !author.isEmpty{b.observedMembers[id]=author}
                    else{author=b.observedMembers[id] ?? ""}
                }
                buffer.append(MessageRow(id:id,text:clip.text,side:side,member:author,voice:true))
            }else{
                if b.group>0 && side=="in" {
                    if !author.isEmpty{b.observedMembers[id]=author}
                    else{author=b.observedMembers[id] ?? ""}
                }
                buffer.append(MessageRow(id:id,text:text,side:side,member:author))
            }
        }
        try b.validate()
        guard Set(buffer.map{$0.id}).count==buffer.count else{throw Failure.side}
        if !b.photoCache.isEmpty {
            let present=Set(buffer.map{$0.id})
            b.photoCache=b.photoCache.filter{present.contains($0.key)}
        }
        rows=buffer; latest=end
        b.last=end; b.lastBottom=bottom; b.lastPreview=revision
    }
    func checkSource(_ expected:String,_ id:String,_ body:String,_ proof:String)throws {
        guard pin==expected,matchesSource(rows,pin:pin,id:id,body:body,proof:proof) else{throw Failure.changed}
    }
}
// WeChat sometimes rebuilds the visible accessibility rows when it loads
// older messages. Match only the adjoining page edges. A single repeated
// phrase, an anonymous voice placeholder or a direction conflict is not an
// anchor. Never use this heuristic for the live send queue.
struct HistoryCursor {
    private var previous:[MessageRow]=[]
    private var emitted=Set<String>()

    private func overlap(_ rows:[MessageRow])->Int {
        let previousIDs=Set(previous.map(\.id))
        let currentIDs=Set(rows.map(\.id))
        for size in stride(from:min(rows.count,previous.count),through:1,by:-1) {
            var stable=false, compatible=true
            var phrases=Set<String>()
            for (left,right) in zip(rows.suffix(size),previous.prefix(size)) {
                guard left.voice==right.voice,
                      left.side==right.side || left.side=="unknown" || right.side=="unknown",
                      left.member.isEmpty || right.member.isEmpty || left.member==right.member
                else {compatible=false;break}
                if left.id==right.id {
                    stable=true
                } else if previousIDs.contains(left.id) || currentIDs.contains(right.id) ||
                          left.text != right.text {
                    compatible=false
                    break
                }
                if !left.text.isEmpty && left.side != "unknown" && right.side != "unknown" {
                    phrases.insert(left.text)
                }
            }
            if compatible && (stable || (size>=3 && phrases.count>=2)) {return size}
        }
        return 0
    }

    mutating func fresh(_ rows:[MessageRow],usable:Set<String>)->[MessageRow] {
        let start=rows.count-overlap(rows)
        var result=[MessageRow]()
        for (index,row) in rows.enumerated() {
            if index>=start && emitted.contains(previous[index-start].id) {
                emitted.insert(row.id)
            } else if usable.contains(row.id) && emitted.insert(row.id).inserted {
                result.append(row)
            }
        }
        previous=rows
        return result
    }
}

// Read-only paging never arms the sender or issues an incoming-message proof.
@discardableResult
func endHistory(_ b:Binding)->Bool {
    guard b.reading else{return true}
    defer {
        b.earlier=false;b.reading=false;b.inspectHistory=false;b.previousApp=nil;b.sides.removeAll();b.historyCursor=HistoryCursor()
        b.last="";b.lastPreview=""
    }
    var restored=false
    if (try? b.validate()) != nil {
        restored = !b.earlier || (try? b.bottom()) != nil
        if b.restoreMini {mini(b.window,true);sleepFor(0.35)}
    }
    if front(b.app),b.previousApp?.bundleIdentifier != bundleID {b.previousApp?.activate(options:[])}
    return restored
}
func historyPage(_ b:Binding,_ move:String,_ remaining:Int=0,_ inspectHistory:Bool=false)throws->[String:Any] {
    guard !b.armed else{throw Failure.denied}
    if move=="finish" {guard endHistory(b) else{throw Failure.side};return ["status":"ok"]}
    try b.validate()
    if move=="start" {
        guard !b.reading else{throw Failure.denied}
        if (b.group==0 || inspectHistory) && !CGPreflightScreenCaptureAccess(){_ = CGRequestScreenCaptureAccess();throw Failure.screen}
        b.inspectHistory=inspectHistory
        b.restoreMini=minimized(b.window)
        b.previousApp=NSWorkspace.shared.frontmostApplication
        b.reading=true
        b.historyCursor=HistoryCursor()
        b.sides.removeAll()
        try b.bottom()
    } else {
        guard b.reading,move=="older" else{throw Failure.denied}
        b.earlier=true
        try raiseWindow(b.window,b.app)
        try b.validate()
        try scrollAt(b.history,Int32(max(50,frame(b.history).height*0.64)))
    }
    let c=try Conversation(b)
    let known=c.rows.filter{ row in
        ["in","out"].contains(row.side) && !row.text.isEmpty && row.text.count<=8000 &&
        row.text.range(of:#"验证码|动态口令|密码|sk-[a-z0-9_-]{16,}|BEGIN .*PRIVATE KEY|\d{11,}"#,options:[.regularExpression,.caseInsensitive]) == nil
    }
    let page=digest(c.rows.map{$0.side+"|"+$0.text}.joined(separator:"\0"))
    let fresh=b.historyCursor.fresh(c.rows,usable:Set(known.map(\.id)))
    let items=fresh.suffix(remaining>0 ? remaining:fresh.count).map{["id":$0.id,"side":$0.side,"text":$0.text,"member":$0.member]}
    return ["page":page,"items":items]
}
func matchesAnchor(_ rows:[MessageRow],_ anchor:String)->Bool {
    guard !anchor.isEmpty,let last=rows.last else{return false}
    // An unsolicited opener is not a reply to this row. An attachment
    // can guard against intervening activity without exposing its contents.
    return last.id==anchor
}
func submit(_ args:[String:String]) throws ->[String:Any] {
    guard let pin=args["pin"],let source=args["id"],let body=args["body"],let proof=args["proof"],!body.isEmpty,
          let reply=args["text"],reply.count<=(args["op"]=="send" && args["detailed"]=="yes" ? 1800:90),!reply.isEmpty,!reply.contains(where:{$0.isNewline}) else{throw Failure.input}
    let b=try selectedChat(pin)
    guard !b.speak else{throw Failure.mode}
    let initiating=args["op"]=="initiate"
    func verify(_ chat:Conversation)throws {
        if initiating {
            guard b.proactive, pin==chat.pin else{throw Failure.denied}
            guard matchesAnchor(chat.rows,source) else{throw Failure.advanced}
        }else{
            try chat.checkSource(pin,source,body,proof)
            if let edge=args["edge"],!edge.isEmpty,!matchesAnchor(chat.rows,edge){throw Failure.advanced}
        }
    }
    let original=try Conversation(b,true)
    let wasMini=minimized(b.window), prev=NSWorkspace.shared.frontmostApplication
    try verify(original)
    guard original.draft.isEmpty || (args["resume"]=="yes" && original.draft==reply) else{throw Failure.draft}
    defer {
        if wasMini && !minimized(b.window){mini(b.window,true)}
        if prev?.bundleIdentifier != bundleID && front(b.app) {prev?.activate(options:[])}
    }
    try raiseWindow(b.window,b.app)
    let fresh=try Conversation(b)
    try verify(fresh)
    _=try buttonPoint(fresh)
    if fresh.draft.isEmpty {
        guard !fresh.enabled else{throw Failure.draft}
        guard AXUIElementSetAttributeValue(fresh.field,"AXValue" as CFString,reply as CFString) == .success else{throw Failure.input}
    }else if args["resume"] != "yes" || fresh.draft != reply {throw Failure.draft}
    for _ in 0..<12 {
        if fresh.draft==reply && fresh.enabled{break}
        Thread.sleep(forTimeInterval:0.1)
    }
    Thread.sleep(forTimeInterval:0.12)
    let before:Set<String>
    do {
        let check=try Conversation(b)
        try verify(check)
        guard check.draft==reply,check.enabled else{throw Failure.input}
        before=Set(check.rows.map{$0.id})
        try clickDraft(check,reply)
    } catch let failure as Failure where [.focus,.advanced,.side,.recording].contains(failure) {
        return ["error":failure.rawValue,"retry":true,"resume":fresh.draft==reply]
    }
    // Once a click has been submitted, a timeout is not evidence of failure.
    // Reconcile on subsequent scans rather than pressing Send twice.
    for _ in 0..<24 {
        Thread.sleep(forTimeInterval:0.22)
        guard let next=try? Conversation(b),next.pin==pin else{break}
        if next.draft.isEmpty,let echo=receipt(next.rows,prior:before,reply:reply) {
            return ["status":"confirmed","id":echo]
        }
    }
    return ["status":"uncertain"]
}
func requirePreviewOutput(_ device:String)throws->String {
    guard !device.isEmpty,device != voiceUID else{throw Failure.input}
    return device
}
// A preview only takes a local sentence. It has no conversation or send target.
func previewSentence(_ source:String?, sample:(String,String))throws->(String,String) {
    let text=(source ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
    if text.isEmpty { return sample }
    guard text.unicodeScalars.count<=90, !text.contains("<|"), !text.contains("|||"),
          !text.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
          text.range(of:"[㐀-鿿a-zA-Z0-9]",options:.regularExpression) != nil
    else { throw Failure.input }
    return (text,"")
}
func run(_ args:[String:String])throws->[String:Any]{
    let op=args["op"] ?? ""
    if op=="stop" || op=="release"{interruptVoice(args["pin"] ?? "")}
    if op=="voiceMeter" {return PreviewMeter.shared.read(args["meter"] ?? "")}
    if op=="warmVoice" {return try warmVoice(args)}
    if op=="blindMake" {return try BlindListening.shared.make(args)}
    if op=="blindPlay" {return try BlindListening.shared.play(args)}
    if op=="blindDrop" {
        if let token=args["session"] {BlindListening.shared.drop(token)}
        return ["status":"ok"]
    }
    if op=="quickPreview" {return try QuickSend.shared.play(args)}
    if op=="quickVoice" {return try QuickSend.shared.send(args)}
    if op=="materialPick" { return try Material.choose() }
    if op=="speak" {return try synthesizeReply(args)}
    if op.hasPrefix("studio") {
        if ["studioStart","studioInstall","studioDelete"].contains(op) {
            nativeLock.lock(); defer { nativeLock.unlock() }
            guard !bindings.values.contains(where: {$0.armed && $0.speak}) else {
                throw StudioError("请先把运行中的会话切到文字回复，再操作音色。")
            }
            Audition.shared.forget()
            BlindListening.shared.drop()
            unloadSpeechWhenIdle()
            if op=="studioStart" && !hasQingyuVoice() { throw StudioError("请先安装语音包。") }
            return try VoiceStudio.shared.run(op,args:args).merging(["installed":hasQingyuVoice()]){_,new in new}
        }
        return try VoiceStudio.shared.run(op,args:args).merging(["installed":hasQingyuVoice()]){_,new in new}
    }
    if op=="voiceStatus" {return ["ready":virtualInput() != nil,"qingyu":hasQingyuVoice(),"voices":VoiceStudio.shared.voices()]}
    if op=="listenDemo" {
        guard let out=channels(systemAudio,kAudioHardwarePropertyDefaultOutputDevice).first,deviceUID(out) != voiceUID else{throw Failure.input}
        let examples=[("今天天气挺好，出去走走吧。","发个测试"),("哈？你都到门口了他才跟你说啊？","白跑一趟"),("嗯，你先别急，慢慢跟我说。","我有点难受"),("哦，你说那个啊，我以为你说的是昨天呢。","你记错了")]
        let example=try previewSentence(args["text"],sample:examples.randomElement() ?? examples[0])
        let context = args["context"] ?? example.1
        guard context.unicodeScalars.count<=160,!context.contains("<|"),!context.contains("|||") else{throw Failure.input}
        let demo=try naturalSpeech(example.0,args["voice"] ?? "qingyu",context,comparison:args["comparison"]=="yes",options:args["speechOptions"])
        guard let current=channels(systemAudio,kAudioHardwarePropertyDefaultOutputDevice).first,
              current==out,deviceUID(current) != voiceUID else{throw Failure.input}
        try playPreview(demo,meter:args["meter"])
        return demo.summary.merging(["status":"ok","sentence":example.0]) { old,_ in old }
    }
    nativeLock.lock();defer{nativeLock.unlock()}
    if op=="quickChoose" {return try QuickSend.shared.choose(args)}
    if op=="quickRelease" {try QuickSend.shared.release(args["pin"]);return ["status":"ok"]}
    if op=="permission" {
        if !AXIsProcessTrusted(){_ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt":true] as CFDictionary);throw Failure.ax}
        return ["status":"ok"]
    }
    if op=="list" || op=="choose" {
        let d=try Desktop()
        if op=="list" {
            if let move=args["move"],["next","previous"].contains(move),let w=d.main.first,let l=d.list {
                let previous=NSWorkspace.shared.frontmostApplication
                defer {if previous?.bundleIdentifier != bundleID {previous?.activate(options:[])}}
                try raiseWindow(w,d.app)
                try scrollAt(l,Int32(max(40,frame(l).height-95))*(move=="next" ? -1:1))
            }
            return ["items":try Desktop().options()]
        }
        let name:String
        if let id=args["id"],!id.isEmpty {
            guard let item=d.options().first(where:{$0["id"]==id}),let n=item["name"] else{throw Failure.missing}
            name=n
        }else{
            let focused=d.windows.first(where:{attr($0,"AXMain") as? Bool == true})
            name=focused.map{caption(scan($0))}.flatMap{$0.isEmpty ? nil:$0} ?? caption(d.main)
        }
        guard !name.isEmpty else{throw Failure.chat}
        guard !bindings.values.contains(where:{$0.name==name}) else{throw Failure.duplicate}
        let previous=NSWorkspace.shared.frontmostApplication
        defer {if previous?.bundleIdentifier != bundleID {previous?.activate(options:[])}}
        let w=try d.detach(name)
        let b=try Binding(d,name,w)
        guard !bindings.values.contains(where:{CFEqual($0.window,b.window) || CFEqual($0.history,b.history)}) else{throw Failure.duplicate}
        bindings[b.pin]=b
        return ["name":name+(b.group>0 ? "（\(b.group)人）": "（单聊）"),"pin":b.pin,"direct":b.group==0,"memoryId":digest("\(b.group)\0"+name)]
    }
    let b=try selectedChat(args["pin"] ?? "")
    if op=="history"{return try historyPage(b,args["move"] ?? "",Int(args["remaining"] ?? "") ?? 0,args["avatars"]=="yes")}
    if op=="release"{
        endHistory(b)
        guard !b.armed else{throw Failure.denied}
        bindings.removeValue(forKey:b.pin)
        resetVoice(b.pin)
        return ["status":"ok"]
    }
    if op=="stop"{b.stop();return ["status":"ok"]}
    if op=="arm" {
        let speaker=args["voice"] ?? "qingyu"
        if args["speak"]=="yes" { try checkSpeaker(speaker) }
        if args["pictures"]=="yes" && !CGPreflightScreenCaptureAccess(){_ = CGRequestScreenCaptureAccess();throw Failure.screen}
        try b.arm(); resetVoice(b.pin)
        b.pictures=args["pictures"]=="yes"
        b.listen=args["listen"]=="yes"
        b.speak=args["speak"]=="yes"
        b.speaker=speaker
        b.proactive=args["proactive"]=="yes"
        return ["status":"ok"]
    }
    guard b.armed else{throw Failure.denied}
    if op=="setSpeech" {
        guard let next=speechMode(args["speak"]) else{throw Failure.input}
        try b.validate()
        if next { try checkSpeaker(b.speaker) }
        if b.speak != next {
            b.speak=next
            b.armID=UUID() // Also invalidate work if voice was switched off then back on.
        }
        return ["status":"ok","speak":b.speak ? "yes":"no"]
    }
    if op=="transcribe" {
        guard b.listen else{throw Failure.denied}
        return ["status":try transcribe(b,args["id"] ?? "") ? "requested":"unavailable"]
    }
    if op=="send" || op=="initiate"{return try submit(args)}
    guard op=="scan" else{throw Failure.changed}
    let c=try Conversation(b,true)
    return ["items":c.rows.map{$0.json(pin:c.pin)},"draft":c.draft]
}
@_cdecl("wechat_operation")
public func operation(_ ptr:UnsafePointer<CChar>)->UnsafeMutablePointer<CChar>? {
    autoreleasepool {
        let result:[String:Any]
        do{
            let args=try JSONDecoder().decode([String:String].self,from:Data(String(cString:ptr).utf8))
            result=try run(args)
        }catch let e as Failure {
            // submit never throws once mouseDown has been dispatched.
            result=["error":e.rawValue,"retry":[Failure.focus,.draft,.side,.advanced,.recording,.mode].contains(e)]
        }
        catch let e as StudioError {result=["error":e.message]}
        catch {result=["error":"会话识别失败"]}
        return strdup(String(data:try! JSONSerialization.data(withJSONObject:result),encoding:.utf8)!)
    }
}

// AXPress can return success in WeChat without submitting the field.
// Only dispatch one physical click, after checking the actual topmost control.
func buttonPoint(_ c:Conversation)throws->CGPoint {
    let rect=frame(c.send)
    guard rect.width>=20,rect.height>=14,frame(c.window).contains(rect) else{throw Failure.focus}
    let point=CGPoint(x:rect.midX,y:rect.midY)
    var hit:AX?
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(point.x),Float(point.y),&hit) == .success,
          var node=hit else{throw Failure.focus}
    for _ in 0...2 {
        if CFEqual(node,c.send){return point}
        guard let parent=attr(node,"AXParent"),CFGetTypeID(parent)==AXUIElementGetTypeID() else{break}
        node=parent as! AX
    }
    throw Failure.focus
}
func clickDraft(_ c:Conversation,_ reply:String)throws {
    let fresh=try Conversation(c.binding)
    guard fresh.pin==c.pin else{throw Failure.changed}
    guard fresh.latest==c.latest else{throw Failure.advanced}
    guard !reply.isEmpty, string(fresh.field,"AXValue")==reply,attr(fresh.send,"AXEnabled") as? Bool==true else{throw Failure.input}
    let point=try buttonPoint(fresh)
    guard let down=CGEvent(mouseEventSource:nil,mouseType:.leftMouseDown,mouseCursorPosition:point,mouseButton:.left),
          let up=CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:point,mouseButton:.left) else{throw Failure.focus}
    guard string(fresh.field,"AXValue")==reply,try buttonPoint(fresh)==point else{throw Failure.changed}
    down.setIntegerValueField(.mouseEventClickState,value:1)
    up.setIntegerValueField(.mouseEventClickState,value:1)
    down.post(tap:.cghidEventTap)
    Thread.sleep(forTimeInterval:0.055)
    up.post(tap:.cghidEventTap)
}

@_cdecl("wechat_active")
public func wechatActive()->Int32 {
    // The main thread must not wait on a worker using AX.
    guard nativeLock.try() else{return 1}
    defer{nativeLock.unlock()}
    return (bindings.values.contains(where:{$0.armed}) || VoiceStudio.shared.busy) ? 1:0
}
import CoreAudio

let systemAudio=AudioObjectID(kAudioObjectSystemObject)
func channels(_ object:AudioObjectID, _ selector:AudioObjectPropertySelector, _ scope:AudioObjectPropertyScope=kAudioObjectPropertyScopeGlobal)->[UInt32] {
 var addr=AudioObjectPropertyAddress(mSelector:selector,mScope:scope,mElement:kAudioObjectPropertyElementMain)
 var bytes:UInt32=0
 guard AudioObjectGetPropertyDataSize(object,&addr,0,nil,&bytes)==noErr,bytes>0,bytes%4==0 else{return []}
 var values=[UInt32](repeating:0,count:Int(bytes/4))
 guard AudioObjectGetPropertyData(object,&addr,0,nil,&bytes,&values)==noErr else{return []}
 return values
}
func deviceUID(_ id:AudioObjectID)->String{
 var addr=AudioObjectPropertyAddress(mSelector:kAudioDevicePropertyDeviceUID,mScope:kAudioObjectPropertyScopeGlobal,mElement:kAudioObjectPropertyElementMain)
 var bytes=UInt32(MemoryLayout<CFString>.size)
 var uid:Unmanaged<CFString>?
 guard AudioObjectGetPropertyData(id,&addr,0,nil,&bytes,&uid)==noErr,let uid=uid else{return ""}
 return uid.takeRetainedValue() as String
}
func inputClients(_ id:AudioObjectID)->[UInt32]{
 channels(systemAudio,kAudioHardwarePropertyProcessObjectList).compactMap{ client in
 guard channels(client,kAudioProcessPropertyIsRunningInput).first==1,channels(client,kAudioProcessPropertyDevices,kAudioObjectPropertyScopeInput).contains(id) else{return nil}
 return channels(client,kAudioProcessPropertyPID).first
 }}
func outputClients(_ id:AudioObjectID)->[UInt32]{
 channels(systemAudio,kAudioHardwarePropertyProcessObjectList).compactMap{ client in
 guard channels(client,kAudioProcessPropertyIsRunningOutput).first==1,channels(client,kAudioProcessPropertyDevices,kAudioObjectPropertyScopeOutput).contains(id) else{return nil}
 return channels(client,kAudioProcessPropertyPID).first
 }}

// Synthesize off-line. Keep the system output untouched and play only to
// the dedicated virtual endpoint while WeChat is its sole input client.
let voiceUID="BlackHole2ch_UID"
func virtualInput()->AudioObjectID?{
    guard let id=channels(systemAudio,kAudioHardwarePropertyDefaultInputDevice).first,
          deviceUID(id)==voiceUID,
          channels(systemAudio,kAudioHardwarePropertyDefaultOutputDevice).first != id,
          channels(systemAudio,kAudioHardwarePropertyDefaultSystemOutputDevice).first != id
    else{return nil}
    return id
}
func voiceButton(_ w:AX,_ label:String)->AX?{voiceButtonIn(scan(w),label)}
func voiceButtonIn(_ tree:[AX],_ label:String)->AX?{
    let matches=tree.filter{e in
        string(e,"AXRole")=="AXButton" && ["AXTitle","AXDescription","AXHelp"].contains{key in
            let s=string(e,key).filter{!$0.isWhitespace}
            return label=="发语音" ? (s=="发语音" || s=="发语音(按住右⌥)") : s==label
        }
    }
    return matches.count==1 ? matches.first:nil
}
func voiceClick(_ b:Binding,_ label:String,canSubmit:()->Bool={true})throws{
    try b.validate()
    guard front(b.app),attr(b.window,"AXMain") as? Bool==true,
          let btn=voiceButton(b.window,label),attr(btn,"AXEnabled") as? Bool==true
    else{throw Failure.focus}
    let f=frame(btn),p=CGPoint(x:f.midX,y:f.midY)
    func onButton()->Bool{
        if hit(btn,p){return true}
        // 4.2.1 exposes the recording waveform as the hit target even on the
        // green arrow. Verify its exact bounds and the owning detached window.
        guard label=="发送语音",b.knownLayout,hit(b.window,p),let cancel=voiceButton(b.window,"取消") else{return false}
        var actual:AX?
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&actual) == .success,
              let area=actual,string(area,"AXRole")=="AXButton" else{return false}
        let bar=frame(area)
        return abs(bar.maxX-f.maxX-4)<1 && abs(bar.midY-f.midY)<1 && abs(bar.minX-frame(cancel).maxX-6)<1 &&
               abs(bar.height-36)<1 && abs(bar.width-200)<1 && abs(f.width-28)<1 && abs(f.height-28)<1
    }
    guard f.width>10,frame(b.window).contains(f),onButton(),
          let down=CGEvent(mouseEventSource:nil,mouseType:.leftMouseDown,mouseCursorPosition:p,mouseButton:.left),
          let up=CGEvent(mouseEventSource:nil,mouseType:.leftMouseUp,mouseCursorPosition:p,mouseButton:.left)
    else{throw Failure.focus}
    for ev in [down,up] {ev.setIntegerValueField(.mouseEventClickState,value:1)}
    guard canSubmit(),onButton(),frame(btn)==f,front(b.app) else{throw Failure.focus}
    down.post(tap:.cghidEventTap);sleepFor(0.065);up.post(tap:.cghidEventTap)
}
func sameRecording(_ b:Binding,_ id:AudioObjectID)->Bool{
    virtualInput()==id && inputClients(id)==[UInt32(b.app.processIdentifier)] &&
    front(b.app) && attr(b.window,"AXMain") as? Bool==true && string(b.window,"AXTitle")==b.name
}
func recordSpeech(_ b:Binding,_ audio:NSSound,_ id:AudioObjectID,canSubmit:()->Bool)throws{
    guard virtualInput()==id,inputClients(id).isEmpty, outputClients(id).isEmpty,
          let field=matches(scan(b.window),"chat_input_field"),string(field,"AXValue").isEmpty,
          voiceButton(b.window,"发送语音")==nil else{throw Failure.draft}
    audio.playbackDeviceIdentifier=voiceUID
    guard audio.playbackDeviceIdentifier==voiceUID else{throw Failure.input}
    try voiceClick(b,"发语音")
    var committed=false
    defer{
        audio.stop()
        if !committed && voiceButton(b.window,"发送语音") != nil {try? voiceClick(b,"取消"); sleepFor(0.35)}
    }
    for _ in 0..<25{
        if sameRecording(b,id) && voiceButton(b.window,"发送语音") != nil {break}
        sleepFor(0.09)
    }
    sleepFor(0.32)
    guard sameRecording(b,id),canSubmit(),voiceButton(b.window,"发送语音") != nil,
          outputClients(id).allSatisfy({$0==UInt32(b.app.processIdentifier)}),audio.play() else{throw Failure.input}
    let start=ProcessInfo.processInfo.systemUptime
    var routed=false
    repeat{
        let elapsed=ProcessInfo.processInfo.systemUptime-start
        guard sameRecording(b,id),canSubmit(),elapsed<audio.duration+2 else{throw Failure.changed}
        let outputs=outputClients(id).filter{$0 != UInt32(b.app.processIdentifier)}
        if outputs==[UInt32(getpid())] {routed=true}
        else if !outputs.isEmpty {throw Failure.input}
        RunLoop.current.run(until:Date().addingTimeInterval(0.055))
    }while audio.isPlaying
    let elapsed=ProcessInfo.processInfo.systemUptime-start
    guard routed,elapsed>=audio.duration-0.15 else{throw Failure.input}
    sleepFor(max(0.4,1.3-elapsed))
    guard sameRecording(b,id),canSubmit(),voiceButton(b.window,"取消") != nil else{throw Failure.changed}
    try voiceClick(b,"发送语音",canSubmit:canSubmit)
    committed=true
}

private let voiceLock=NSLock()
private var interrupted=Set<String>()
func interruptVoice(_ pin:String){voiceLock.lock();interrupted.insert(pin);voiceLock.unlock()}
func resetVoice(_ pin:String){voiceLock.lock();interrupted.remove(pin);voiceLock.unlock()}
func permittedVoice(_ pin:String)->Bool{voiceLock.lock();defer{voiceLock.unlock()};return !interrupted.contains(pin)}

func voiceClip(_ raw:String)->(seconds:Int,text:String)?{
    // WeChat appends the transcript to the AX title, keeping the same row.
    guard raw.hasPrefix("语音"),let end=raw.range(of:"\"秒"),
          let n=Int(raw[raw.index(raw.startIndex,offsetBy:2)..<end.lowerBound]),(1...60).contains(n) else{return nil}
    var transcript=String(raw[end.upperBound...]).trimmingCharacters(in:.whitespacesAndNewlines)
    if ["正在转文字","转换中","转文字失败","无法识别","未识别出","语音转文字失败","暂时无法"].contains(where:{transcript.hasPrefix($0)}){transcript=""}
    return (n,transcript)
}
func bubbleKey(_ b:Binding,_ row:AX)->String{
    let raw=string(row,"AXTitle")
    let stable=voiceClip(raw).map{"voice-\($0.seconds)"} ?? raw
    return digest("\(b.scope):\(CFHash(row)):\(stable)")
}
func voiceDirection(_ seconds:Int,_ preview:String,_ name:String,_ height:CGFloat,_ known:Bool,_ bare:Bool,_ member:inout String)->String{
    if !preview.isEmpty{
        for token in ["[语音] \(seconds)\"","[语音]\(seconds)\"","[语音]"]{
            let side=messageSide(preview,token,name,&member)
            if side != "unknown"{return side}
        }
        return "unknown"
    }
    if known && bare {
        if abs(height-79)<0.5{return "in"}
        if abs(height-57)<0.5{return "out"}
    }
    return "unknown"
}
func clickPoint(_ point:CGPoint,_ right:Bool)throws{
    let button:CGMouseButton=right ? .right:.left
    guard let down=CGEvent(mouseEventSource:nil,mouseType:right ? .rightMouseDown:.leftMouseDown,mouseCursorPosition:point,mouseButton:button),
          let up=CGEvent(mouseEventSource:nil,mouseType:right ? .rightMouseUp:.leftMouseUp,mouseCursorPosition:point,mouseButton:button) else{throw Failure.focus}
    for ev in [down,up]{ev.setIntegerValueField(.mouseEventClickState,value:1)}
    down.post(tap:.cghidEventTap);sleepFor(0.055);up.post(tap:.cghidEventTap)
}
func transcribe(_ b:Binding,_ id:String)throws->Bool{
    let prev=NSWorkspace.shared.frontmostApplication, wasMini=minimized(b.window)
    defer{
        if wasMini && !minimized(b.window){mini(b.window,true)}
        if prev?.bundleIdentifier != bundleID && front(b.app){prev?.activate(options:[])}
    }
    try b.validate()
    try raiseWindow(b.window,b.app)
    let c=try Conversation(b)
    guard c.draft.isEmpty,c.rows.contains(where:{$0.id==id && $0.side=="in" && $0.voice && $0.text.isEmpty}),
          let row=children(b.history).first(where:{bubbleKey(b,$0)==id}),
          b.knownLayout,front(b.app),attr(b.window,"AXMain") as? Bool==true else{return false}
    let rect=frame(row),p=CGPoint(x:rect.minX+98,y:rect.minY+(b.group>0 ? 50:28))
    guard rect.contains(p),frame(b.history).contains(p),hit(row,p),permittedVoice(b.pin) else{return false}
    try clickPoint(p,true)
    sleepFor(0.28)
    let root=AXUIElementCreateApplication(b.app.processIdentifier)
    let entries=scan(root).filter{ident($0)=="XMenuItem" && string($0,"AXRole")=="AXMenuItem" && string($0,"AXTitle")=="语音转文字" && frame($0).width>0}
    var selected=false
    defer{
        if !selected && front(b.app) && hit(b.window,p)==false {
            var top:AX?
            AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&top)
            if let e=top,string(e,"AXRole")=="AXMenu" { _=AXUIElementPerformAction(e,"AXCancel" as CFString) }
        }
    }
    try b.validate()
    guard entries.count==1,let item=entries.first,attr(item,"AXEnabled") as? Bool==true,
          bubbleKey(b,row)==id,front(b.app),permittedVoice(b.pin) else{return false}
    let f=frame(item),q=CGPoint(x:f.midX,y:f.midY)
    var top:AX?,pid:pid_t=0
    guard abs(q.x-p.x)<255,abs(q.y-p.y)<470,AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(q.x),Float(q.y),&top) == .success,
          let el=top,AXUIElementGetPid(el,&pid) == .success,pid==b.app.processIdentifier,
          hit(item,q) || (string(el,"AXRole")=="AXMenu" && frame(el).contains(f)) else{return false}
    try clickPoint(q,false)
    selected=true
    sleepFor(0.3)
    return true
}
func speechMode(_ raw:String?)->Bool? {
    switch raw {
    case "yes": return true
    case "no": return false
    default: return nil
    }
}

func voiceRequestAllowed(_ args:[String:String],proactive:Bool,latest:String)->Bool {
    guard let pin=args["pin"],let id=args["id"],!id.isEmpty,
          let proof=args["proof"],let body=args["body"],!body.isEmpty else{return false}
    if args["initiating"]=="yes" {
        return proactive && body=="initiate" && proof.isEmpty && latest==id
    }
    return observation(pin,id,body)==proof
}

// During recording WeChat replaces the composer, so a full Conversation
// cannot be constructed. Read the newest bubble of the bound history directly.
func recordingAnchor(_ b:Binding,_ expected:String)->Bool {
    if b.manual && b.proactive && expected==manualEmpty {
        return !children(b.history).contains {ident($0)=="chat_bubble_item_view"}
    }
    guard b.proactive, !expected.isEmpty,
          let last=children(b.history).last(where:{ident($0)=="chat_bubble_item_view"})
    else{return false}
    return bubbleKey(b,last)==expected && frame(last).intersects(frame(b.history))
}

func submitVoice(_ b:Binding,_ args:[String:String],_ rendered:NSSound?)throws->[String:Any]{
    guard let id=args["id"],let proof=args["proof"],let body=args["body"],let text=args["text"],!text.isEmpty,text.count<=90 else{throw Failure.input}
    let initiating=args["initiating"]=="yes"
    func verify(_ chat:Conversation)throws {
        guard b.speak else{throw Failure.mode}
        if initiating {
            guard b.proactive && chat.pin==b.pin else{throw Failure.denied}
            guard validAnchor(b,chat.rows,id) else{throw Failure.advanced}
        }else{
            try chat.checkSource(b.pin,id,body,proof)
            if let edge=args["edge"],!edge.isEmpty,!matchesAnchor(chat.rows,edge){throw Failure.advanced}
        }
    }
    let original=try Conversation(b,true)
    try verify(original)
    guard original.draft.isEmpty,!original.enabled else{throw Failure.draft}
    let fallback=["status":"fallback"]
    guard let device=virtualInput(),inputClients(device).isEmpty,outputClients(device).isEmpty,let sound=rendered else{return fallback}
    let prev=NSWorkspace.shared.frontmostApplication,wasMini=minimized(b.window)
    defer{
        if wasMini && !minimized(b.window){mini(b.window,true)}
        if prev?.bundleIdentifier != bundleID && front(b.app){prev?.activate(options:[])}
    }
    try raiseWindow(b.window,b.app)
    let current=try Conversation(b)
    try verify(current)
    guard current.draft.isEmpty,!current.enabled,permittedVoice(b.pin) else{throw Failure.draft}
    let before=Set(current.rows.map{$0.id})
    do{
        try recordSpeech(b,sound,device){
            guard b.armed,b.speak,permittedVoice(b.pin),!b.app.isTerminated else{return false}
            return !initiating || recordingAnchor(b,id)
        }
    }catch{
        // recordSpeech only throws before clicking the final voice arrow.
        guard permittedVoice(b.pin),voiceButton(b.window,"发送语音")==nil else{throw Failure.changed}
        if initiating && !recordingAnchor(b,id){throw Failure.advanced}
        return fallback
    }
    for _ in 0..<18{
        sleepFor(0.24)
        if let next=try? Conversation(b),let echo=next.rows.first(where:{$0.voice && $0.side=="out" && !before.contains($0.id)}){
            return ["status":"confirmed","id":echo.id]
        }
    }
    return ["status":"uncertain"]
}

// Render outside the UI lock. Each job gets a private temporary directory;
// only the synthesized samples enter the WeChat recording session.
private let renderLock=NSLock()
let engineRoot=FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/XiaohuiOpen/voice/1",isDirectory:true)
func hasQingyuVoice()->Bool {
    guard FileManager.default.fileExists(atPath:engineRoot.appendingPathComponent("ready-v1").path),
          let file=Bundle.main.url(forResource:"qingyu",withExtension:"wav",subdirectory:"Voice"),
          Bundle.main.url(forResource:"render",withExtension:"py",subdirectory:"Voice") != nil,
          Bundle.main.url(forResource:"prosody",withExtension:"py",subdirectory:"Voice") != nil,
          FileManager.default.isExecutableFile(atPath:engineRoot.appendingPathComponent("python/bin/python3").path),
          let data=try? Data(contentsOf:file) else{return false}
    let files=["model.safetensors","config.json","tokenizer.json","special_tokens_map.json","tokenizer_config.json"]
    guard Bundle.main.url(forResource:"expression",withExtension:"py",subdirectory:"Voice") != nil,
        ["ask","bright","calm","reflect"].allSatisfy({Bundle.main.url(forResource:"qingyu-"+$0,withExtension:"wav",subdirectory:"Voice") != nil}) else{return false}
    let checker=["model.safetensors","config.json","tokenizer_config.json","preprocessor_config.json","vocab.json","merges.txt"]
    return files.allSatisfy { FileManager.default.fileExists(atPath:engineRoot.appendingPathComponent("qingyu/"+$0).path) }
        && checker.allSatisfy { FileManager.default.fileExists(atPath:engineRoot.appendingPathComponent("proofread/"+$0).path) }
        && SHA256.hash(data:data).map { String(format:"%02x",$0) }.joined()=="029fac0dbefa89b0282d7252ec4f60abd15dceac530e523b872aa5f615f7f9c0"
}
func checkSpeaker(_ speaker:String)throws {
    guard !VoiceStudio.shared.busy else { throw StudioError("请等待语音包安装或训练完成。") }
    guard hasQingyuVoice() else { throw StudioError("请先在声音工作室安装语音包。") }
    guard VoiceStudio.shared.available(speaker) else { throw StudioError("所选音色已移除，请重新选择。") }
}
// Serial access under renderLock. Keep at most one MLX model hot. The child
// exits on EOF or two minutes of inactivity. Frames never touch the disk.
final class VoicePipe {
    private var process: Process?
    private var requests: FileHandle?
    private var frames: FileHandle?
    private var used: TimeInterval = 0
    private var now:TimeInterval { ProcessInfo.processInfo.systemUptime }
    func stop() {
        try? requests?.close()
        try? frames?.close()
        if let running=process,running.isRunning {running.terminate()}
        process=nil;requests=nil;frames=nil;used=0
    }
    deinit { stop() }
    func frame(_ payload:Data, python:URL, script:URL, root:URL, environment:[String:String],
               warming:Bool=false, permitted:()->Bool, timeout:TimeInterval=55) throws -> Data {
        guard permitted(),payload.count<=8190 else{throw Failure.input}
        if process?.isRunning != true || now-used>100 {
            stop()
            let proc=Process(), commands=Pipe(), audio=Pipe()
            proc.executableURL=python
            proc.arguments=["-IB",script.path,"--worker"]
            proc.currentDirectoryURL=root
            proc.environment=environment
            proc.standardInput=commands
            proc.standardOutput=audio
            proc.standardError=FileHandle.nullDevice
            try proc.run()
            process=proc;requests=commands.fileHandleForWriting;frames=audio.fileHandleForReading
        }
        guard let writer=requests,let reader=frames else{throw Failure.input}
        let end=now+timeout
        func bytes(_ count:Int)throws->Data{
            var data=Data()
            var fd=pollfd(fd:reader.fileDescriptor,events:Int16(POLLIN),revents:0)
            while data.count<count {
                guard permitted(),now<end else{throw Failure.input}
                let n=Darwin.poll(&fd,1,80)
                if n==0 || (n<0 && errno==EINTR){continue}
                guard n>0,(fd.revents & Int16(POLLIN)) != 0 else{throw Failure.input}
                // availableData reads only the bytes currently available, but
                // may consume part of the next frame. Use read(2) for an exact cap.
                var buf=[UInt8](repeating:0,count:min(count-data.count,32768))
                let got=buf.withUnsafeMutableBytes{raw in
                    Darwin.read(fd.fd,raw.baseAddress,raw.count)
                }
                if got < 0 && errno==EINTR{continue}
                guard got>0 else {throw Failure.input}
                data.append(contentsOf:buf.prefix(got))
            }
            return data
        }
        do {
            var line=payload;line.append(10)
            try writer.write(contentsOf:line)
            let size=try bytes(4).reduce(0){$0*256+Int($1)}
            if warming {
                guard size==5,try bytes(5)==Data("READY".utf8),permitted() else {throw Failure.input}
                used=now
                return Data()
            }
            guard size>44,size<4_100_000 else{throw Failure.input}
            let data=try bytes(size)
            guard data.starts(with:Data("RIFF".utf8)),data.subdata(in:8..<12)==Data("WAVE".utf8),permitted() else{throw Failure.input}
            used=now
            return data
        }catch{stop();throw error}
    }
}

private let speechEngine=VoicePipe()
func unloadSpeechWhenIdle() {
    if renderLock.try(){defer{renderLock.unlock()};speechEngine.stop()}
}
func warmVoice(_ args:[String:String])throws->[String:Any]{
    guard let speaker=args["voice"] else{throw Failure.input}
    try VoiceStudio.shared.reserveRender()
    defer {VoiceStudio.shared.endRender()}
    try checkSpeaker(speaker)
    guard renderLock.try() else {throw StudioError("正在合成其他语音，请稍后再预热。")}
    defer {renderLock.unlock()}
    guard let script=Bundle.main.url(forResource:"render",withExtension:"py",subdirectory:"Voice") else{throw Failure.input}
    let job=try JSONSerialization.data(withJSONObject:["voice":speaker,"warm":true])
    do {
        _=try speechEngine.frame(job,python:engineRoot.appendingPathComponent("python/bin/python3"),
            script:script,root:engineRoot,environment:VoiceStudio.shared.environment,warming:true,permitted:{true})
        return ["status":"ready"]
    } catch {throw StudioError("预热失败，请检查语音包和可用内存。")}
}
func naturalSpeech(_ text:String,_ speaker:String,_ context:String,_ pin:String="",comparison:Bool=false,options:String?=nil)throws->SpeechFrame{
    try SpeechFrame(speechBytes(text,speaker,context,pin,comparison:comparison,options:options))
}
func speechBytes(_ text:String,_ speaker:String,_ context:String,_ pin:String="",comparison:Bool=false,options:String?=nil,trial:String?=nil)throws->Data{
    guard !text.isEmpty,text.count<=90 else{throw Failure.input}
    if let trial {
        guard pin.isEmpty,!comparison,["tempo","color","pauses"].contains(trial) else{throw Failure.input}
    }
    try VoiceStudio.shared.reserveRender()
    defer { VoiceStudio.shared.endRender() }
    try checkSpeaker(speaker)
    renderLock.lock();defer{renderLock.unlock()}
    guard pin.isEmpty || permittedVoice(pin) else{throw Failure.changed}
    guard let script=Bundle.main.url(forResource:"render",withExtension:"py",subdirectory:"Voice") else{throw Failure.input}
    var request:[String:Any]=["voice":speaker,"text":text,"context":String(context.suffix(160)),"comparison":comparison]
    if let trial {request["trial"]=trial}
    if let raw=options {
        guard raw.utf8.count<=2800, let opts=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any] else { throw Failure.input }
        request["speechOptions"]=opts
    }
    let job=try JSONSerialization.data(withJSONObject:request)
    guard job.count < 8192 else { throw Failure.input }
    let frame=try speechEngine.frame(job,python:engineRoot.appendingPathComponent("python/bin/python3"),
        script:script,root:engineRoot,environment:VoiceStudio.shared.environment,
        permitted:{pin.isEmpty || permittedVoice(pin)})
    return frame
}
func synthesizeReply(_ args:[String:String])throws->[String:Any]{
    guard let pin=args["pin"],let text=args["text"],let body=args["body"],!text.isEmpty,text.count<=90 else{throw Failure.denied}
    let armID:UUID
    do {
        nativeLock.lock();defer{nativeLock.unlock()}
        let b=try selectedChat(pin)
        guard b.armed,permittedVoice(pin) else{throw Failure.denied}
        guard b.speak else{throw Failure.mode}
        guard args["voice"] == b.speaker else{throw Failure.mode}
        guard voiceRequestAllowed(args,proactive:b.proactive,latest:b.last) else{throw Failure.denied}
        if args["initiating"]=="yes" {
            let original=try Conversation(b,true)
            guard matchesAnchor(original.rows,args["id"] ?? "") else{throw Failure.advanced}
        }
        armID=b.armID
    }
    let sound=virtualInput()==nil ? nil : try? naturalSpeech(text,args["voice"] ?? "qingyu",args["toneContext"] ?? body,pin,options:args["speechOptions"])
    nativeLock.lock();defer{nativeLock.unlock()}
    let b=try selectedChat(pin)
    guard b.armed,permittedVoice(pin) else{throw Failure.denied}
    guard b.speak,b.armID==armID else{throw Failure.mode}
    var reply=try submitVoice(b,args,try sound?.sound())
    if let sound {reply.merge(sound.summary){old,_ in old}}
    return reply
}

@_cdecl("studio_stop")
public func studioStop() { VoiceStudio.shared.cancel();unloadSpeechWhenIdle() }
