// Native checks with a shipped fixture. Never connects to WeChat or a device.
import AppKit

let fixture = URL(fileURLWithPath: "scripts/voice/qingyu.wav")
let raw = try Data(contentsOf: fixture)
func pcmFixture(_ data: Data) throws -> Data {
  // Our reference may be 48 kHz. Use the existing recording's bytes with
  // the transport sample-rate field for an in-memory parser test only.
  let h = Data("data".utf8)
  guard let start = data.range(of: h) else { throw Failure.input }
  let payload = data.suffix(from: start.upperBound + 4)
  let n = UInt32(payload.count)
  var out = Data("RIFF".utf8)
  func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { out.append(contentsOf: $0) } }
  u32(n + 36)
  out.append(Data("WAVEfmt ".utf8))
  u32(16)
  out.append(contentsOf: [1, 0, 1, 0])
  u32(24000)
  u32(48000)
  out.append(contentsOf: [2, 0, 16, 0])
  out.append(h)
  u32(n)
  out.append(payload)
  return out
}
let data = try pcmFixture(raw)
let frame = try SpeechFrame(data)
precondition(frame.duration > 0.15 && frame.levels.count == 64 && frame.levels.max() == 100)
for bad in [
  Data(), Data(data.prefix(44)), Data(data.dropLast(2)), Data(repeating: 0, count: 50000),
] {
  let parsed = try? SpeechFrame(bad)
  precondition(parsed == nil)
}
let meter = PreviewMeter()
let client = UUID().uuidString
meter.start(client, frame)
precondition(meter.read(client)["levels"] as? [Int] == frame.levels)
precondition(meter.read("other").isEmpty)
meter.finish(client)
precondition(meter.read(client).isEmpty)
let vault = Audition()
let job = ["pin": "one", "voice": "qingyu", "text": "周六下午见。", "speechOptions": "{}"]
var args = job
args["ticket"] = vault.store(frame, for: job)
for k in ["pin", "voice", "text", "speechOptions", "ticket"] {
  var bad = args
  bad[k] = "anything"
  let found = try? vault.take(bad)
  precondition(found == nil)
}
let same = try vault.take(args)
precondition(same.bytes == frame.bytes)
let duplicate = try? vault.take(args)
precondition(duplicate == nil)
args["ticket"] = vault.store(frame, for: job, lifetime: 0)
let expired = try? vault.take(args)
precondition(expired == nil)
args["ticket"] = vault.store(frame, for: job)
vault.forget("one")
let released = try? vault.take(args)
precondition(released == nil)
for text in ["", " ", "\n", "<|context", "|||", "你好\n再见", "🌱", String(repeating: "哈", count: 91)] {
  var bad = job
  bad["text"] = text
  let pair = try? quickText(bad)
  precondition(pair == nil)
}
let (said, voice) = try quickText(job)
precondition(said == job["text"] && voice == job["voice"])
for op in ["quickPreview", "quickVoice"] {
  let output = try? run(job.merging(["op": op]) { $1 })
  precondition(output == nil)
}
print(
  "Quick voice: PCM envelope, invalid frames, meter isolation, stale tickets, replay, empty target and copy checked."
)

// Two bounded PCM frames. No contact, capture, speech synthesis or playback.
let compare = BlindListening()
let alternate = try pcmFixture(
  Data(contentsOf: URL(fileURLWithPath: "scripts/voice/qingyu-calm.wav")))
for malformed in [data, data + data, data + alternate + data, Data((data + alternate).dropLast())] {
  let invalid = try? BlindListening.unpack(malformed)
  precondition(invalid == nil)
}
let both = data + alternate
let session = try compare.install(both, voice: "qingyu", axis: "tempo")
let info = ["session": session, "voice": "qingyu", "axis": "tempo"]
for k in ["session", "voice", "axis", "pin", "ticket"] {
  var bad = info
  bad[k] = "other"
  let refused = try? compare.sample(bad, 0)
  precondition(refused == nil)
}
let picked = try compare.sample(info, 0)
let again = try compare.sample(info, 0)
let other = try compare.sample(info, 1)
precondition(picked.bytes == again.bytes && other.bytes != picked.bytes)
let listened = try compare.mark(session, index: 0)
let replayed = try compare.mark(session, index: 0)
precondition(listened["first"] == nil && replayed["first"] == nil)
let done = try compare.mark(session, index: 1)
precondition(done["first"] as? Int == (picked.bytes == data ? -1 : 1))
let second = try compare.install(both, voice: "qingyu", axis: "pauses")
compare.drop(session)
let stale = try? compare.sample(info, 0)
let newest = try? compare.sample(["session": second, "voice": "qingyu", "axis": "pauses"], 1)
precondition(stale == nil && newest != nil)
let timeout = try compare.install(both, voice: "qingyu", axis: "tempo", lifetime: 0)
let late = try? compare.mark(timeout, index: 1)
precondition(late == nil)
let wrong = try? run([
  "op": "blindMake", "pin": "chat", "voice": "qingyu", "text": "我想先听一听。", "axis": "tempo",
])
precondition(wrong == nil)
print("Blind pair framing, isolation, expiry, replay and two-listen gating passed")
