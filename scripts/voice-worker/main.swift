// Standalone bridge checks. No device routing, WeChat or network access.
import AppKit
import CryptoKit

let args = CommandLine.arguments
precondition(args.count >= 2, "Pass the absolute path to Python 3.12. Add the isolated voice-pack HOME for an MLX run.")
let python = URL(fileURLWithPath: args[1])
let work = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: work, withIntermediateDirectories: false, attributes:[.posixPermissions:0o700])
let pipe=VoicePipe()
defer { pipe.stop();try? FileManager.default.removeItem(at:work) }
let fake=work.appendingPathComponent("fake.py")
try """
import sys,time
for job in sys.stdin.buffer:
    if job==b"warm\\n":
        sys.stdout.buffer.write((5).to_bytes(4,"big")+b"READY")
        sys.stdout.buffer.flush()
        continue
    if job==b"hang\\n":time.sleep(3)
    if job==b"exit\\n":sys.exit(0)
    n=9007 if job!=b"corrupt\\n" else 9000000
    sys.stdout.buffer.write(n.to_bytes(4,"big")+b"RIFF...!WAVE"+b"x"*8995)
    sys.stdout.buffer.flush()
""".write(to:fake,atomically:true,encoding:.utf8)
func request(_ s:String, permitted:Bool=true)throws->Data{
    try pipe.frame(Data(s.utf8),python:python,script:fake,root:work,environment:["HOME":work.path],
                   permitted:{ permitted },timeout:0.75)
}
let loaded=try pipe.frame(Data("warm".utf8),python:python,script:fake,root:work,environment:["HOME":work.path],warming:true,permitted:{true},timeout:1)
precondition(loaded.isEmpty)
let wrongFrame=try? request("warm")
precondition(wrongFrame==nil)
let wrongWarm=try? pipe.frame(Data("ok".utf8),python:python,script:fake,root:work,environment:["HOME":work.path],warming:true,permitted:{true},timeout:1)
precondition(wrongWarm==nil)
for name in ["ok","ok","corrupt","ok","exit","ok","hang","ok","stop"] {
    let ok = name=="ok"
    do {let bytes=try request(name,permitted:name != "stop");precondition(ok && bytes.count==9007)}
    catch {precondition(!ok)}
}
pipe.stop()
print("Voice transport: repeated, corrupted, closed, timed-out and cancelled requests checked.")
fflush(stdout)
if args.count >= 3 {
    let script=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("scripts/voice/render.py")
    let jobs=[
        ("我终于拿到录取通知了","真的啊，快给我看看！"),
        ("我终于拿到录取通知了","真的啊，快给我看看！"),
        ("我今天心里特别难受","嗯，先别急，我在听呢。"),
        ("今天没赶上车，又白跑一趟","刚到车站就开走了啊？"),
        ("我先睡了","好，晚安，做个好梦。")
    ]
    var previous=Data()
    for (i,job) in jobs.enumerated() {
        let start=ProcessInfo.processInfo.systemUptime
        let data=try JSONSerialization.data(withJSONObject:["text":job.1,"context":job.0,"voice":"qingyu"])
        let result=try pipe.frame(data,python:python,script:script,root:work,environment:["HOME":args[2],"LANG":"en_US.UTF-8","PATH":"/usr/bin:/bin"],permitted:{true})
        let sound=NSSound(data:result)!
        precondition(sound.duration>0.15 && sound.duration<41)
        let elapsed=ProcessInfo.processInfo.systemUptime-start
        print("Voice fixture \(i+1): \(String(format:"%.2f",elapsed)) s, waveform \(String(format:"%.2f",sound.duration)) s, repeat \(result==previous)")
        fflush(stdout)
        fflush(stdout)
        previous=result
    }
}
