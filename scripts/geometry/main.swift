import AppKit
let groupName="合成测试群"
precondition(kind(groupName,groupName+"(3)")==3)
precondition(kind(groupName,groupName)==0)
precondition(kind(groupName,groupName+" （24）")==24)
precondition(kind(groupName,"其他会话(3)")==nil)
precondition(kind(groupName,groupName+"(0)")==nil)
let cases=[("Alex: 你好","你好","in"),("小林🌱: 晚安","晚安","in"),("你好","你好","out"),("另一位: 你好","你好","in"),("Alex: 你好","晚安","unknown"),("Alex: 你好","你好\n晚安","unknown")]
for (preview,text,expected) in cases {
    precondition(messageSide(groupName+"\n"+preview+"\n12:00",text,groupName)==expected)
}
print("11 group and sender checks passed")
let counters=[
    ("[1条] \nAlex: 你好","in"),
    ("[1条]\n小林🌱: 你好","in"),
    ("[1条] Alex: 你好","in"),
    ("[1条] \n新成员: 你好","in"),
    ("[1条] \nAlex: 晚安","unknown"),
    ("[2条] \nAlex: 你好","in"),
    ("[5条] \n小林🌱: 你好","in"),
    ("[105条] Alex: 你好","in"),
    ("[99+条]\n小林🌱: 你好","in"),
    ("[0条]\nAlex: 你好","unknown"),
    ("[5条]\n新成员: 你好","in"),
    ("[5条]\n小林🌱: 不是原文","unknown"),
    ("[1条] \n你好","unknown"),
    ("其他\nAlex: 你好","unknown")]
for (preview,expected) in counters {
    precondition(messageSide(groupName+"\n"+preview+"\n14:01\n","你好",groupName)==expected)
}
print("14 unread preview checks passed")
let incoming=MessageRow(id:"in",text:"你好",side:"in")
let previous=MessageRow(id:"old",text:"好呀",side:"out")
let sent=MessageRow(id:"new",text:"好呀",side:"out")
let interleaved=MessageRow(id:"another",text:"好呀",side:"in")
let baseline:Set<String>=["old","in"]
precondition(receipt([previous,incoming,interleaved],prior:baseline,reply:"好呀")==nil)
precondition(receipt([previous,incoming,sent,interleaved],prior:baseline,reply:"好呀")=="new")
precondition(receipt([incoming,interleaved,sent],prior:baseline,reply:"好呀")=="new")
precondition(receipt([sent],prior:baseline,reply:"其他")==nil)
precondition(rowSide(preview:nil,text:"你好",height:79,width:704,knownLayout:true,name:groupName)=="in")
precondition(rowSide(preview:nil,text:"你好",height:57,width:704,knownLayout:true,name:groupName)=="out")
precondition(rowSide(preview:nil,text:"你好",height:79,width:704,knownLayout:false,name:groupName)=="unknown")
precondition(rowSide(preview:nil,text:"你好",height:79,width:180,knownLayout:true,name:groupName)=="unknown")
print("8 receipt and row layout checks passed")
let token=observation("group","in","你好")
precondition(matchesSource([incoming],pin:"group",id:"in",body:"你好",proof:token))
precondition(matchesSource([sent],pin:"group",id:"in",body:"你好",proof:token))
precondition(!matchesSource([],pin:"elsewhere",id:"in",body:"你好",proof:token))
precondition(!matchesSource([],pin:"group",id:"in",body:"改动",proof:token))
precondition(!matchesSource([],pin:"group",id:"different",body:"你好",proof:token))
precondition(!matchesSource([],pin:"group",id:"in",body:"你好",proof:""))
precondition(!matchesSource([MessageRow(id:"in",text:"你好",side:"out")],pin:"group",id:"in",body:"你好",proof:token))
print("7 source verification checks passed")

func mockAvatar(_ left:Bool,_ right:Bool)->CGImage {
    let c=CGContext(data:nil,width:420,height:38,bitsPerComponent:8,bytesPerRow:420*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.setFillColor(CGColor(gray:1,alpha:1))
    c.fill(CGRect(x:0,y:0,width:420,height:38))
    c.setFillColor(CGColor(gray:0,alpha:1))
    for x in stride(from:16,to:43,by:3){
        if left{c.fill(CGRect(x:x,y:6,width:1,height:26))}
        if right{c.fill(CGRect(x:420-x,y:6,width:1,height:26))}
    }
    return c.makeImage()!
}
precondition(direction(mockAvatar(true,false))=="in")
precondition(direction(mockAvatar(false,true))=="out")
precondition(direction(mockAvatar(true,true))=="unknown")
precondition(direction(mockAvatar(false,false))=="unknown")
print("4 private chat direction checks passed")
var author=""
precondition(messageSide(groupName+"\n张三: 测试","测试",groupName,&author)=="in")
let previousMember=author
precondition(author.count==16 && !author.contains("张三"))
precondition(messageSide(groupName+"\n李四: 测试","测试",groupName,&author)=="in" && author != previousMember)
precondition(messageSide(groupName+"\n测试","测试",groupName,&author)=="out" && author.isEmpty)
precondition(matchesAnchor([incoming],"in"))
precondition(!matchesAnchor([incoming,sent],"in"))
precondition(!matchesAnchor([],""))
print("7 member and proactive checks passed")
precondition(matchesAnchor([MessageRow(id:"file",text:"",side:"unknown")],"file"))
print("1 attachment anchor check passed")
let longAnswer=String(repeating:"长段落中文文本",count:35)
precondition(messageSide(groupName+"\n"+String(longAnswer.prefix(38))+"…",longAnswer,groupName)=="out")
precondition(messageSide(groupName+"\n成员: "+String(longAnswer.prefix(38))+"…",longAnswer,groupName)=="unknown")
precondition(messageSide(groupName+"\n"+String(longAnswer.prefix(12))+"…",longAnswer,groupName)=="unknown")
print("3 long answer checks passed")

precondition(voiceClip("语音5\"秒")?.text=="")
precondition(voiceClip("语音5\"秒你好，我是小回。")?.text=="你好，我是小回。")
precondition(voiceClip("语音12\"秒正在转文字…")?.text=="")
precondition(voiceClip("语音61\"秒")==nil)
precondition(voiceClip("我发了语音5\"秒")==nil)
var speakerId=""
precondition(voiceDirection(5,"测试\n[语音] 5\"","测试",94,true,false,&speakerId)=="out")
precondition(voiceDirection(5,"测试\n小张: [语音] 5\"","测试",125,true,false,&speakerId)=="in")
precondition(speakerId.count==16)
precondition(voiceDirection(5,"测试\n[语音] 6\"","测试",79,true,true,&speakerId)=="unknown")
precondition(voiceDirection(3,"","测试",79,true,true,&speakerId)=="in")
precondition(voiceDirection(3,"","测试",94,true,false,&speakerId)=="unknown")
let bare=MessageRow(id:"test",text:"",side:"in",voice:true).json(pin:"a")
precondition(bare["kind"]=="voice" && bare["proof"]==nil)
print("12 voice and transcription checks passed")
precondition(composerState(1,true,false)==nil)
precondition(composerState(0,false,true) == .recording)
precondition(composerState(1,true,true) == .recording)
precondition(composerState(0,true,false) == .changed)
precondition(composerState(2,true,false) == .changed)
precondition(composerState(1,false,false) == .changed)
print("6 composer checks passed")

precondition(speechMode("yes")==true)
precondition(speechMode("no")==false)
precondition(speechMode("")==nil)
precondition(speechMode(nil)==nil)
let opening=["pin":"group","id":"anchor","proof":"","body":"initiate","initiating":"yes"]
precondition(voiceRequestAllowed(opening,proactive:true,latest:"anchor"))
precondition(!voiceRequestAllowed(opening,proactive:false,latest:"anchor"))
precondition(!voiceRequestAllowed(opening,proactive:true,latest:"later"))
var ambiguousVoice=opening
ambiguousVoice["initiating"]="no"
precondition(!voiceRequestAllowed(ambiguousVoice,proactive:true,latest:"anchor"))
var observedVoice=["pin":"group","id":"in","proof":token,"body":"你好"]
precondition(voiceRequestAllowed(observedVoice,proactive:false,latest:"later"))
observedVoice["body"]="changed"
precondition(!voiceRequestAllowed(observedVoice,proactive:true,latest:"later"))
print("10 speech switching and proactive voice checks passed")
let demoPair=("测试句","本地")
let customDemo=try previewSentence("  诶，你咋来了？ ",sample:demoPair)
precondition(customDemo.0=="诶，你咋来了？" && customDemo.1.isEmpty)
let fallbackDemo=try previewSentence(" ",sample:demoPair)
precondition(fallbackDemo==demoPair)
for invalid in ["…", "<|end|>","非法|||切分",String(repeating:"啊", count:91),"断\n行"] {
    precondition((try? previewSentence(invalid,sample:demoPair))==nil)
}
precondition((try? requirePreviewOutput(voiceUID))==nil)
precondition((try? requirePreviewOutput(""))==nil)
precondition((try? requirePreviewOutput("speaker"))=="speaker")
print("10 local preview checks passed")

func pageSample(_ id:String,_ text:String,_ side:String="in",_ voice:Bool=false)->MessageRow {
    MessageRow(id:id,text:text,side:side,voice:voice)
}
func pageIDs(_ cursor:inout HistoryCursor,_ page:[MessageRow])->[String]{
    cursor.fresh(page,usable:Set(page.filter{!$0.text.isEmpty && $0.side != "unknown"}.map(\.id))).map(\.id)
}
do {
    let tail=[pageSample("1","在吗"),pageSample("2","在","out"),pageSample("3","下楼吗"),pageSample("4","嗯","out")]
    var cursor=HistoryCursor()
    precondition(pageIDs(&cursor,[])==[])
    precondition(pageIDs(&cursor,tail)==["1","2","3","4"])
    precondition(pageIDs(&cursor,tail).isEmpty)
    let overlap=[pageSample("x","好"),pageSample("n1","在吗"),pageSample("n2","在","out"),pageSample("n3","下楼吗")]
    precondition(pageIDs(&cursor,overlap)==["x"])
    precondition(pageIDs(&cursor,[pageSample("y","好"),pageSample("z","在吗"),pageSample("v","在","out")]).isEmpty)
    precondition(pageIDs(&cursor,[pageSample("x0","好"),pageSample("x1","好"),pageSample("y","好")])==["x0","x1"])
    precondition(pageIDs(&cursor,[pageSample("x2","好"),pageSample("x3","好"),pageSample("x4","好")])==["x2","x3","x4"])
    var different=HistoryCursor()
    _=pageIDs(&different,tail)
    precondition(pageIDs(&different,[pageSample("a","在吗","out"),pageSample("b","在","out"),pageSample("c","下楼吗")])==["a","b","c"])
    var later=HistoryCursor()
    precondition(pageIDs(&later,[pageSample("a","","unknown",true),pageSample("b","第二条"),pageSample("c","第三条")])==["b","c"])
    precondition(pageIDs(&later,[pageSample("x","较早一条"),pageSample("a","后来才转写","in",true),pageSample("b","第二条")])==["x","a"])
    var separate=HistoryCursor()
    precondition(pageIDs(&separate,tail)==["1","2","3","4"])
}
print("10 history overlap checks passed")
