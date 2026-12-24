import AppKit
import CoreAudio

// Renderer supplies a canonical mono little-endian PCM16 WAV at 24 kHz.
// Only a coarse envelope goes to the view. Audio never crosses the webview.
struct SpeechFrame {
  let bytes: Data
  let duration: Double
  let levels: [Int]

  init(_ data: Data) throws {
    let head = [UInt8](data.prefix(44))
    guard data.count > 44, data.count < 4_100_000, data.count.isMultiple(of: 2),
      head.starts(with: "RIFF".utf8), head[8..<16].elementsEqual("WAVEfmt ".utf8),
      head[20..<28].elementsEqual([1, 0, 1, 0, 192, 93, 0, 0]),
      head[34..<36].elementsEqual([16, 0]),
      head[36..<40].elementsEqual("data".utf8),
      head[40..<44].reversed().reduce(0, { $0 * 256 + Int($1) }) == data.count - 44
    else { throw StudioError("语音格式异常，请重新生成。") }
    duration = Double(data.count - 44) / 48000
    guard duration > 0.15, duration < 41 else { throw StudioError("请把语音控制在 40 秒以内。") }
    bytes = data
    let bars = 64
    let count = (data.count - 44) / 2
    var energy = [Double](repeating: 0, count: bars)
    data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
      for i in 0..<count {
        let v = Double(raw.loadUnaligned(fromByteOffset: 44 + i * 2, as: Int16.self))
        energy[i * bars / count] += v * v
      }
    }
    let peak = energy.max() ?? 0
    guard peak > 0 else { throw StudioError("语音为空，请重新生成。") }
    levels = energy.map { Int((100 * pow($0 / peak, 0.32)).rounded()) }
  }
  func sound() throws -> NSSound {
    guard let sound = NSSound(data: bytes), abs(sound.duration - duration) < 0.05
    else { throw StudioError("无法载入语音。") }
    return sound
  }
  var summary: [String: Any] { ["seconds": duration, "levels": levels] }
}

final class PreviewMeter: @unchecked Sendable {
  static let shared = PreviewMeter()
  private let lock = NSLock()
  private var playing: [String: ([String: Any], TimeInterval)] = [:]
  private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

  func start(_ id: String?, _ frame: SpeechFrame) {
    guard let id, UUID(uuidString: id) != nil else { return }
    lock.lock()
    defer { lock.unlock() }
    playing[id] = (frame.summary, now)
  }
  func finish(_ id: String?) {
    guard let id else { return }
    lock.lock()
    defer { lock.unlock() }
    playing.removeValue(forKey: id)
  }
  func read(_ id: String) -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    guard let (summary, started) = playing[id] else { return [:] }
    return summary.merging(["elapsed": now - started]) { _, value in value }
  }
}

// One short-lived, single-use capability per preview. Changing the chat, voice,
// text or any synthesis option invalidates it. Never substitute a fresh render
// if the user is trying to send the clip they heard.
final class Audition: @unchecked Sendable {
  static let shared = Audition()
  private let lock = NSLock()
  private var saved:
    (key: String, pin: String, fingerprint: String, audio: SpeechFrame, expiry: TimeInterval)?
  private func signature(_ args: [String: String]) -> String {
    digest(
      ["pin", "voice", "text", "speechOptions"].map { args[$0] ?? "" }.joined(separator: "\0"))
  }
  func store(_ clip: SpeechFrame, for args: [String: String], lifetime: TimeInterval = 90) -> String
  {
    let key = UUID().uuidString
    lock.lock()
    defer { lock.unlock() }
    saved = (
      key, args["pin"] ?? "", signature(args), clip, ProcessInfo.processInfo.systemUptime + lifetime
    )
    DispatchQueue.global().asyncAfter(deadline: .now() + lifetime) { [weak self] in
      self?.expire(key)
    }
    return key
  }
  private func expire(_ key: String) {
    lock.lock()
    defer { lock.unlock() }
    if saved?.key == key { saved = nil }
  }
  func forget(_ pin: String? = nil) {
    lock.lock()
    defer { lock.unlock() }
    if pin == nil || saved?.pin == pin { saved = nil }
  }
  func take(_ args: [String: String]) throws -> SpeechFrame {
    lock.lock()
    defer { lock.unlock() }
    guard let s = saved, s.key == args["ticket"], !s.pin.isEmpty,
      s.expiry > ProcessInfo.processInfo.systemUptime,
      s.fingerprint == signature(args)
    else { throw StudioError("试听已过期或设置已更改，请重新试听。") }
    saved = nil
    return s.audio
  }
}

func quickText(_ args: [String: String]) throws -> (String, String) {
  guard let speaker = args["voice"], speaker == "qingyu" || VoiceStudio.valid(speaker),
    let pin = args["pin"], !pin.isEmpty,
    let text = args["text"], !text.isEmpty,
    let sentence = try? previewSentence(text, sample: ("", "")), sentence.0 == text
  else { throw StudioError("请选择会话和音色，输入 1 至 90 个可朗读的字符。") }
  return (text, speaker)
}

final class QuickSend {
  // All accesses to this state are serialized by nativeLock. Its window is
  // never registered for automatic replies or conversation history.
  static let shared = QuickSend()
  private var target: Binding?
  private var created = false
  private var inFlight = false
  private var consumed = false

  func bound(_ pin: String?) throws -> Binding {
    guard let b = target, b.pin == pin, !inFlight, !consumed else {
      throw StudioError("请重新选择收件人，每次选择只能发送一条语音。")
    }
    try b.validate()
    return b
  }

  func choose(_ args: [String: String]) throws -> [String: Any] {
    let d = try Desktop()
    guard let id = args["id"], !id.isEmpty,
      let item = d.options().first(where: { $0["id"] == id }), let name = item["name"],
      !name.isEmpty
    else { throw Failure.missing }
    if let active = target { try release(active.pin) }
    let previous = NSWorkspace.shared.frontmostApplication
    defer { if previous?.bundleIdentifier != bundleID { previous?.activate(options: []) } }
    let opening = d.popups(name).isEmpty
    let w = try d.detach(name)
    let b = try Binding(d, name, w)
    try b.validate()
    target = b
    created = opening
    consumed = false
    let display = b.name + (b.group > 0 ? "（\(b.group)人）" : "（单聊）")
    return ["pin": b.pin, "name": display, "direct": b.group == 0, "count": b.group]
  }

  func release(_ pin: String?) throws {
    guard let b = target, b.pin == pin else { return }
    guard !inFlight else { throw StudioError("请等待本次语音处理完成。") }
    Audition.shared.forget(b.pin)
    target = nil
    b.stop()
    resetVoice(b.pin)
    // Leave an existing window, a new draft, an active room or a changed
    // window alone. Never use Cmd-W or rely on the frontmost application.
    if created, (try? b.validate()) != nil,
      !bindings.values.contains(where: { CFEqual($0.window, b.window) }),
      let field = matches(scan(b.window), "chat_input_field"), string(field, "AXValue").isEmpty,
      voiceButton(b.window, "发送语音") == nil,
      let close = attr(b.window, "AXCloseButton"), CFGetTypeID(close) == AXUIElementGetTypeID()
    {
      _ = AXUIElementPerformAction(close as! AX, kAXPressAction as CFString)
    }
  }

  func play(_ args: [String: String]) throws -> [String: Any] {
    let (text, speaker) = try quickText(args)
    nativeLock.lock()
    let b: Binding
    do {
      b = try bound(args["pin"])
      inFlight = true
      Audition.shared.forget(b.pin)
    } catch {
      nativeLock.unlock()
      throw error
    }
    nativeLock.unlock()
    defer {
      nativeLock.lock()
      inFlight = false
      nativeLock.unlock()
    }
    let clip = try naturalSpeech(text, speaker, "", options: args["speechOptions"])
    try playPreview(clip, meter: args["meter"])
    var result = clip.summary
    result["ticket"] = Audition.shared.store(clip, for: args)
    result["status"] = "ok"
    return result
  }

  func send(_ args: [String: String]) throws -> [String: Any] {
    let (text, speaker) = try quickText(args)
    let b: Binding
    let anchor: String
    do {
      nativeLock.lock()
      defer { nativeLock.unlock() }
      b = try bound(args["pin"])
      guard !bindings.values.contains(where: { $0.name == b.name && $0.reading })
      else { throw StudioError("正在读取这个会话，请稍后再发送。") }
      try checkSpeaker(speaker)
      try checkRouting()
      if b.group == 0 && !CGPreflightScreenCaptureAccess() {
        _ = CGRequestScreenCaptureAccess()
        throw Failure.screen
      }
      let previous = NSWorkspace.shared.frontmostApplication
      let small = minimized(b.window)
      defer {
        if small && !minimized(b.window) { mini(b.window, true) }
        if previous?.bundleIdentifier != bundleID && front(b.app) {
          previous?.activate(options: [])
        }
      }
      try b.bottom()
      b.manual = true
      b.armed = true
      b.speak = true
      b.proactive = true
      b.speaker = speaker
      do {
        let current = try Conversation(b)
        guard current.draft.isEmpty, !current.enabled else { throw Failure.draft }
        anchor = current.latest.isEmpty ? manualEmpty : current.latest
        guard validAnchor(b, current.rows, anchor) else { throw Failure.advanced }
        inFlight = true
      } catch {
        b.stop()
        throw error
      }
    }
    defer {
      nativeLock.lock()
      b.stop()
      inFlight = false
      nativeLock.unlock()
    }

    let clip: SpeechFrame
    if args["ticket"] != nil {
      clip = try Audition.shared.take(args)
    } else {
      clip = try naturalSpeech(text, speaker, "", options: args["speechOptions"])
    }
    nativeLock.lock()
    defer { nativeLock.unlock() }
    guard target === b, !consumed,
      !bindings.values.contains(where: { $0.name == b.name && $0.reading })
    else { throw Failure.changed }
    try b.validate()
    try checkSpeaker(speaker)
    try checkRouting()
    let request = [
      "pin": b.pin, "text": text, "initiating": "yes", "body": "initiate", "proof": "",
      "id": anchor,
    ]
    let audio = try clip.sound()
    // submitVoice never throws after the final click. Seal the pin for
    // both a verified receipt and a missing one. No automatic retry.
    var result = try submitVoice(b, request, audio)
    guard let status = result["status"] as? String, ["confirmed", "uncertain"].contains(status)
    else { throw StudioError("语音未发送，请检查微信的录音权限和虚拟麦克风。") }
    consumed = true
    result.merge(clip.summary) { old, _ in old }
    return result
  }

  private func checkRouting() throws {
    guard let device = virtualInput(), inputClients(device).isEmpty, outputClients(device).isEmpty
    else { throw StudioError("请把空闲的 BlackHole 2ch 设为麦克风，扬声器保持正常输出。") }
  }
}

let manualEmpty = "empty-chat"
func validAnchor(_ b: Binding, _ rows: [MessageRow], _ anchor: String) -> Bool {
  if b.manual && anchor == manualEmpty {
    return rows.isEmpty && !children(b.history).contains { ident($0) == "chat_bubble_item_view" }
  }
  return matchesAnchor(rows, anchor)
}

func playPreview(_ frame: SpeechFrame, meter: String?) throws {
  guard let out = channels(systemAudio, kAudioHardwarePropertyDefaultOutputDevice).first else {
    throw Failure.input
  }
  let output = try requirePreviewOutput(deviceUID(out))
  let sound = try frame.sound()
  sound.playbackDeviceIdentifier = output
  guard sound.playbackDeviceIdentifier == output, sound.play() else { throw Failure.input }
  PreviewMeter.shared.start(meter, frame)
  defer { PreviewMeter.shared.finish(meter) }
  RunLoop.current.run(until: Date().addingTimeInterval(sound.duration + 0.2))
}

// Blind listening uses separate, replayable memory. A listening session is
// never a send ticket. No chat, draft or virtual input is needed for playback.
final class BlindListening: @unchecked Sendable {
  static let shared = BlindListening()
  private let lock = NSLock()
  private var pair: Pair?
  private var active = false

  private struct Pair {
    let token: String
    let voice: String
    let axis: String
    let expires: TimeInterval
    let samples: [SpeechFrame]
    let secondFirst: Bool
    var heard = Set<Int>()
  }
  private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

  static func unpack(_ data: Data) throws -> [SpeechFrame] {
    guard data.count > 88, data.count < 4_100_000 else { throw Failure.input }
    let cut = 44 + data.dropFirst(40).prefix(4).reversed().reduce(0) { $0 * 256 + Int($1) }
    guard cut > 44, cut < data.count - 44 else { throw Failure.input }
    let first = try SpeechFrame(Data(data.prefix(cut)))
    let second = try SpeechFrame(Data(data.dropFirst(cut)))
    guard first.bytes != second.bytes else { throw Failure.input }
    return [first, second]
  }

  func drop(_ token: String? = nil) {
    lock.lock()
    defer { lock.unlock() }
    if token == nil || token == pair?.token { pair = nil }
  }

  private func start() throws {
    lock.lock()
    defer { lock.unlock() }
    guard !active else { throw StudioError("请等待本次盲听完成。") }
    active = true
  }

  private func finish() {
    lock.lock()
    active = false
    lock.unlock()
  }

  func install(_ data: Data, voice: String, axis: String, lifetime: TimeInterval = 300) throws
    -> String
  {
    let clips = try Self.unpack(data)
    let token = UUID().uuidString
    let flip = Bool.random()
    lock.lock()
    pair = Pair(
      token: token, voice: voice, axis: axis, expires: now + lifetime,
      samples: flip ? [clips[1], clips[0]] : clips, secondFirst: flip)
    lock.unlock()
    DispatchQueue.global().asyncAfter(deadline: .now() + lifetime) { [weak self] in
      self?.drop(token)
    }
    return token
  }

  func make(_ args: [String: String]) throws -> [String: Any] {
    guard let voice = args["voice"], let axis = args["axis"],
      ["tempo", "color", "pauses"].contains(axis),
      let line = args["text"], (4...48).contains(line.count),
      let checked = try? previewSentence(line, sample: ("", "")), checked.0 == line,
      args["pin"] == nil, args["ticket"] == nil
    else { throw StudioError("请填入 4 至 48 字的盲听台词。") }
    let scene = args["context"] ?? ""
    guard scene.unicodeScalars.count <= 160, !scene.contains("<|"), !scene.contains("|||") else {
      throw Failure.input
    }
    try start()
    defer { finish() }
    drop()
    try VoiceStudio.shared.reserveRender()
    defer { VoiceStudio.shared.endRender() }
    try checkSpeaker(voice)
    do {
      let bytes = try speechBytes(line, voice, scene, options: args["speechOptions"], trial: axis)
      let token = try install(bytes, voice: voice, axis: axis)
      return ["status": "ok", "session": token]
    } catch {
      throw StudioError("没有生成两段清晰且有差异的语音，试试换句带停顿的台词。")
    }
  }

  func sample(_ args: [String: String], _ index: Int) throws -> SpeechFrame {
    lock.lock()
    defer { lock.unlock() }
    guard let p = pair, p.token == args["session"], p.voice == args["voice"],
      p.axis == args["axis"], p.expires > now, p.samples.indices.contains(index),
      args["pin"] == nil, args["ticket"] == nil
    else { throw StudioError("盲听已过期，请重新生成。") }
    return p.samples[index]
  }

  func mark(_ token: String, index: Int) throws -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    guard var p = pair, p.token == token, p.expires > now, p.samples.indices.contains(index) else {
      throw StudioError("盲听已过期，请重新生成。")
    }
    p.heard.insert(index)
    pair = p
    var result = p.samples[index].summary
    result["status"] = "ok"
    // Expose the mapping only after both clips have finished.
    if p.heard.count == 2 { result["first"] = p.secondFirst ? 1 : -1 }
    return result
  }

  func play(_ args: [String: String]) throws -> [String: Any] {
    guard let token = args["session"], let which = args["which"], ["0", "1"].contains(which),
      let index = Int(which), let voice = args["voice"]
    else { throw Failure.input }
    try start()
    defer { finish() }
    try VoiceStudio.shared.reserveRender()
    defer { VoiceStudio.shared.endRender() }
    try checkSpeaker(voice)
    let frame = try sample(args, index)
    try playPreview(frame, meter: args["meter"])
    return try mark(token, index: index)
  }
}
