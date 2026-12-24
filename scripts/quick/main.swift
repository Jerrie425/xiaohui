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
