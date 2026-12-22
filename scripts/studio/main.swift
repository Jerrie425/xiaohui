// Offline native integration checks. The test creates a disposable HOME and
// borrows an already installed engine read-only. It never calls WeChat.
import Foundation

let fm = FileManager.default
let args = CommandLine.arguments
guard args.count >= 2 else { fatalError("Provide the installed engine directory") }
let source = URL(fileURLWithPath: args[1], isDirectory: true)
let home = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let engine = home.appendingPathComponent("Library/Application Support/XiaohuiOpen/voice/1")
try fm.createDirectory(at: engine, withIntermediateDirectories: true)
defer { try? fm.removeItem(at: home) }
for file in ["python", "qingyu", "proofread"] {
    let from = source.appendingPathComponent(file)
    guard fm.fileExists(atPath: from.path) else { fatalError("Missing engine file") }
    try fm.createSymbolicLink(at: engine.appendingPathComponent(file), withDestinationURL: from)
}
let scripts = URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent("scripts/voice")
let studio = VoiceStudio(home: home, resources: scripts)
let quick = scripts.appendingPathComponent("qingyu.wav")
let payload = ["mode": "quick", "name": "Study", "consent": "yes"]
func rejected(_ action: () throws -> Void) {
    do { try action(); fatalError("Unexpected success") } catch { }
}
func waitForJob(_ maxSeconds: Double = 300) -> [String: Any] {
    let deadline = Date().addingTimeInterval(maxSeconds)
    while studio.busy {
        precondition(Date() < deadline)
        Thread.sleep(forTimeInterval: 0.05)
    }
    return (studio.snapshot()["job"] as? [String: Any]) ?? [:]
}
rejected { _ = try studio.run("studioStart", args: payload.merging(["files":quick.path]) { _,v in v }) }
precondition(!studio.available("../voices"))
rejected { _ = try studio.run("studioDelete", args:["id":"qingyu"]) }
try studio.select([quick])
let selection = studio.snapshot()["selection"] as! [String: Any]
precondition((selection["peaks"] as? [Int])?.count == 96)
precondition(!String(describing:selection).contains(scripts.path))
rejected { _ = try studio.run("studioStart",args:["mode":"quick","name":"Study"]) }
try studio.reserveRender()
rejected { _ = try studio.run("studioStart",args:payload) }
studio.endRender()
_ = try studio.run("studioStart", args:payload)
rejected { _ = try studio.run("studioStart",args:payload) }
rejected { try studio.reserveRender() }
Thread.sleep(forTimeInterval: 0.5)
studio.cancel()
precondition(waitForJob()["stage"] as? String == "cancelled" && studio.voices().isEmpty)
print("Local selection, path confinement, consent, mutual exclusion and cancellation passed")
func imported(_ args: [String:String]) throws -> String {
    _ = try studio.run("studioStart", args:args)
    let state = waitForJob()
    guard let id = state["id"] as? String, state["stage"] as? String == "complete",
          studio.available(id) else { fatalError("Import failed: \(state)") }
    let dir = engine.appendingPathComponent("voices/"+id)
    let files = Set(try fm.contentsOfDirectory(atPath:dir.path))
    var expected: Set<String> = ["reference.wav","manifest.json"]
    if args["mode"] == "tune" { expected.insert("adapter.safetensors") }
    precondition(files == expected)
    let json = try String(contentsOf:dir.appendingPathComponent("manifest.json"),encoding:.utf8)
    precondition(!json.contains(scripts.path) && !json.contains("transcript"))
    print("Created",args["mode"]!,"profile with",files.count,"files")
    return id
}
let quickID = try imported(payload)
if args.count == 3 {
    try studio.select([URL(fileURLWithPath:args[2])])
    let tuned = try imported(["name":"Study 2","mode":"tune","consent":"yes"])
    precondition(studio.voices().count == 2)
    _ = try studio.run("studioDelete",args:["id":tuned])
    precondition(!studio.available(tuned) && studio.available(quickID))
}
_ = try studio.run("studioDelete",args:["id":quickID])
precondition(studio.voices().isEmpty && !studio.available(quickID))
print("Profile deletion and isolation passed")
