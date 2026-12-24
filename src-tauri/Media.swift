import AVFoundation
import AppKit
import ImageIO
import PDFKit
import UniformTypeIdentifiers
import Vision

// File URLs never enter web content. The only source for an attachment is
// the system open panel. All extraction is local and bounded.
enum Material {
  static let files = [
    "png", "jpg", "jpeg", "heic", "webp", "gif", "tif", "tiff",
    "pdf", "txt", "md", "csv", "html", "htm", "wav", "m4a", "mp3",
    "caf", "flac", "aif", "aiff", "mp4", "mov", "m4v",
  ]
  static let limit = 4000
  static let gate = NSLock()

  static func choose() throws -> [String: Any] {
    guard gate.try() else { throw StudioError("请先等待当前任务结束。") }
    defer { gate.unlock() }
    let pick: () -> URL? = {
      let panel = NSOpenPanel()
      panel.title = "在这台 Mac 上提取文字"
      panel.prompt = "读取并预览"
      panel.canChooseDirectories = false
      panel.allowsMultipleSelection = false
      panel.resolvesAliases = false
      panel.allowedContentTypes = files.compactMap { UTType(filenameExtension: $0) }
      return panel.runModal() == .OK ? panel.url : nil
    }
    guard let url = Thread.isMainThread ? pick() : DispatchQueue.main.sync(execute: pick) else {
      return ["cancelled": true]
    }
    do { return try extract(url) } catch let e as StudioError { throw e } catch {
      throw StudioError("无法读取这个文件，请检查格式后重试。")
    }
  }

  static func extract(_ url: URL) throws -> [String: Any] {
    let ext = url.pathExtension.lowercased()
    let attrs = try url.resourceValues(forKeys: [
      .isRegularFileKey, .isSymbolicLinkKey, .isAliasFileKey, .fileSizeKey,
    ])
    guard url.isFileURL, files.contains(ext), attrs.isRegularFile == true,
      attrs.isAliasFile != true, attrs.isSymbolicLink != true,
      let size = attrs.fileSize, size > 0, size <= 250 * 1024 * 1024
    else {
      throw StudioError("请选择 250 MB 以内的本机文件。")
    }
    var blocks = [String]()
    var kind = "image"
    var limited = false
    switch ext {
    case "txt", "md", "csv", "html", "htm":
      guard size <= 8 * 1024 * 1024 else { throw StudioError("文本文件最大 8 MB。") }
      let raw = try String(contentsOf: url, encoding: .utf8)
      if ext == "html" || ext == "htm" {
        kind = "page"
        // Never instantiate a web view or fetch subresources.
        blocks = [plainPage(String(raw.prefix(160000)))]
        limited = raw.count > 160000
      } else {
        kind = "text"
        blocks = [String(raw.prefix(limit + 1))]
      }
    case "pdf":
      kind = "pdf"
      guard let doc = PDFDocument(url: url), !doc.isLocked, doc.pageCount > 0 else {
        throw StudioError("无法读取加密或损坏的 PDF。")
      }
      limited = doc.pageCount > 12
      for i in 0..<min(12, doc.pageCount) {
        if blocks.reduce(0, { $0 + $1.count }) >= limit {
          limited = true
          break
        }
        guard let page = doc.page(at: i) else { continue }
        var body = page.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if body.isEmpty {
          let image = page.thumbnail(of: NSSize(width: 1250, height: 1550), for: .mediaBox)
          if let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) {
            body = describe(cg, labels: false)
          }
        }
        if !body.isEmpty { blocks.append("[\(i+1)] " + String(body.prefix(limit + 1))) }
      }
    case "mp4", "mov", "m4v":
      kind = "video"
      blocks = try film(url)
      limited = true
    case "wav", "m4a", "mp3", "caf", "flac", "aif", "aiff":
      kind = "audio"
      let file = try AVAudioFile(forReading: url)
      let format = file.processingFormat
      guard format.sampleRate >= 8000, format.sampleRate <= 192000, format.channelCount > 0,
        format.channelCount <= 8
      else { throw StudioError("无法读取这段录音。") }
      let duration = Double(file.length) / format.sampleRate
      limited = duration > 60
      guard file.length > 0, let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192)
      else {
        throw StudioError("无法读取这段录音。")
      }
      var samples = [Float]()
      let cap = Int(min(Double(file.length), format.sampleRate * 60))
      while samples.count < cap {
        let n = AVAudioFrameCount(min(8192, cap - samples.count))
        try file.read(into: buf, frameCount: n)
        guard let channels = buf.floatChannelData, buf.frameLength > 0 else { break }
        let data = (0..<Int(format.channelCount)).map {
          Array(UnsafeBufferPointer(start: channels[$0], count: Int(buf.frameLength)))
        }
        samples.append(contentsOf: mono(data))
      }
      guard !samples.isEmpty, samples.allSatisfy({ $0.isFinite }) else {
        throw StudioError("无法读取这段录音。")
      }
      blocks = voiceBlocks(samples, rate: Int(format.sampleRate))
    default:
      guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else {
        throw StudioError("无法读取这张图片。")
      }
      let count = CGImageSourceGetCount(src)
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1600,
      ]
      let animated = count > 1 && ["gif", "webp"].contains(ext)
      if animated {
        kind = "sticker"
        limited = count > 6
        var frames = [Frame]()
        var small = options
        small[kCGImageSourceThumbnailMaxPixelSize] = 800
        for i in indices(count, maxCount: 16) {
          guard let image = CGImageSourceCreateThumbnailAtIndex(src, i, small as CFDictionary)
          else { continue }
          frames.append(Frame(image, "[帧 \(i+1)/\(count)]"))
        }
        blocks = timeline(frames, maxCount: 6, budget: limit)
      } else if let image = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary) {
        blocks = [describe(image)]
      }
    }
    let output = blocks.joined(separator: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !output.isEmpty else { throw StudioError("没有识别到可用内容，换一份更清晰的文件试试。") }
    return [
      "kind": kind, "text": String(output.prefix(limit)),
      "limited": limited || output.count > limit,
    ]
  }

  // Focus the OCR budget on changing frames. The first and last frames
  // establish direction. Intermediate frames are picked by novelty at low
  // resolution, then returned in time order to keep captions intelligible.
  struct Frame {
    let image: CGImage
    let caption: String
    let signature: [UInt8]

    init(_ image: CGImage, _ caption: String) {
      self.image = image
      self.caption = caption
      var data = [UInt8](repeating: 0, count: 32 * 24)
      data.withUnsafeMutableBytes { bytes in
        if let ctx = CGContext(
          data: bytes.baseAddress, width: 32, height: 24, bitsPerComponent: 8, bytesPerRow: 32,
          space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        {
          ctx.interpolationQuality = .medium
          ctx.draw(image, in: CGRect(x: 0, y: 0, width: 32, height: 24))
        }
      }
      signature = data
    }

    func distance(_ other: Frame) -> Double {
      Double(zip(signature, other.signature).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) })
        / Double(signature.count)
    }
  }

  static func indices(_ count: Int, maxCount: Int) -> [Int] {
    guard count > 0, maxCount > 0 else { return [] }
    let n = min(count, maxCount)
    if n == 1 { return [0] }
    return (0..<n).map { Int((Double($0) * Double(count - 1) / Double(n - 1)).rounded()) }
  }

  static func highlights(_ frames: [Frame], maxCount: Int) -> [Int] {
    if frames.count <= maxCount { return Array(frames.indices) }
    if maxCount < 2 { return indices(frames.count, maxCount: maxCount) }
    var selected = Set([0, frames.count - 1])
    while selected.count < maxCount {
      var chosen: Int?
      var high = -1.0
      for i in frames.indices where !selected.contains(i) {
        let diff = selected.map { frames[i].distance(frames[$0]) }.min() ?? 0
        let spacing = selected.map { abs(i - $0) }.min() ?? 0
        // Keep small subtitle and facial movements in a mostly static scene.
        let value = diff + Double(spacing) * 0.85
        if value > high {
          high = value
          chosen = i
        }
      }
      if let chosen { selected.insert(chosen) } else { break }
    }
    return selected.sorted()
  }

  static func timeline(_ frames: [Frame], maxCount: Int, budget: Int) -> [String] {
    let chosen = highlights(frames, maxCount: maxCount)
    var last = Set<String>()
    var blocks = [String]()
    var remaining = budget
    for i in chosen {
      guard remaining > 25 else { break }
      let f = frames[i]
      let description = autoreleasepool { describe(f.image) }
      let rows = description.split(separator: "\n").map { String($0) }
      let novel = rows.filter { !last.contains($0) }
      if !rows.isEmpty { last = Set(rows) }
      if novel.isEmpty { continue }
      let room = max(160, budget / max(1, chosen.count))
      let value = f.caption + " " + novel.joined(separator: "\n")
      let unit = String(value.prefix(min(remaining, room + 70)))
      blocks.append(unit)
      remaining -= unit.count + 2
    }
    return blocks
  }

  // Mix available channels in chunks. If they cancel each other, keep the
  // loudest channel rather than losing all speech from a stereo recording.
  static func mono(_ channels: [[Float]]) -> [Float] {
    guard let first = channels.first, !first.isEmpty, channels.count <= 8,
      channels.allSatisfy({ $0.count == first.count })
    else { return [] }
    if channels.count == 1 { return first }
    var mixed = [Float](repeating: 0, count: first.count)
    var loudest = first
    var peak = Double(0)
    for channel in channels {
      var level = Double(0)
      for i in mixed.indices {
        mixed[i] += channel[i] / Float(channels.count)
        level += Double(channel[i]) * Double(channel[i])
      }
      if level > peak {
        peak = level
        loudest = channel
      }
    }
    return mixed.reduce(0.0) { $0 + Double($1) * Double($1) } < peak * 0.01 ? loudest : mixed
  }

  private static func voiceBlocks(_ samples: [Float], rate: Int) -> [String] {
    guard rate > 0, !samples.isEmpty else { return [] }
    var blocks = [String]()
    if let stats = prosody(samples, rate: Double(rate)) { blocks.append(stats) }
    if let text = localASR(samples, rate: rate) {
      blocks.append("语音转写（可能有误）\n" + text)
    } else if !blocks.isEmpty {
      blocks.append("未得到语音转写，仅分析了音量和停顿。")
    }
    return blocks
  }

  // Decode only the first audio track of a user-selected local video. Keep
  // the original timeline (including silence preceding the first sample).
  static func soundtrack(_ asset: AVAsset, track: AVAssetTrack, duration: Double) throws -> [Float]
  {
    let rate = 16000
    guard duration.isFinite, duration > 0 else { return [] }
    let capacity = Int(min(60, duration) * Double(rate))
    let reader = try AVAssetReader(asset: asset)
    let audio = AVAssetReaderAudioMixOutput(
      audioTracks: [track],
      audioSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
        AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false,
      ])
    guard reader.canAdd(audio) else { return [] }
    audio.alwaysCopiesSampleData = false
    reader.add(audio)
    reader.timeRange = CMTimeRange(
      start: .zero, duration: CMTime(value: Int64(capacity), timescale: CMTimeScale(rate)))
    guard reader.startReading() else { return [] }
    defer { reader.cancelReading() }
    var result = [Float](repeating: 0, count: capacity)
    var end = 0
    for _ in 0..<32768 {
      if Task.isCancelled { return [] }
      guard let buffer = audio.copyNextSampleBuffer() else { break }
      guard let block = CMSampleBufferGetDataBuffer(buffer),
        let desc = CMSampleBufferGetFormatDescription(buffer),
        let format = CMAudioFormatDescriptionGetStreamBasicDescription(desc)?.pointee,
        format.mSampleRate == Double(rate), format.mChannelsPerFrame == 1,
        format.mBytesPerFrame == 4,
        format.mFormatFlags & kAudioFormatFlagIsFloat != 0
      else { return [] }
      let time = CMSampleBufferGetPresentationTimeStamp(buffer).seconds
      guard time.isFinite, time >= (-2), time < 60 else { continue }
      let first = Int((time * Double(rate)).rounded())
      let offset = max(0, -first)
      let dest = max(0, first)
      let count = min(CMBlockBufferGetDataLength(block) / 4 - offset, capacity - dest)
      if count <= 0 { continue }
      let code = result.withUnsafeMutableBytes { raw in
        CMBlockBufferCopyDataBytes(
          block, atOffset: offset * 4, dataLength: count * 4,
          destination: raw.baseAddress!.advanced(by: dest * 4))
      }
      if code != kCMBlockBufferNoErr { return [] }
      end = max(end, dest + count)
      if end >= capacity { break }
    }
    guard reader.status != .failed && end > 0 && result.allSatisfy({ $0.isFinite }) else {
      return []
    }
    return Array(result.prefix(end))
  }

  private final class ResultBox: @unchecked Sendable {
    var audio = [Float]()
    var hasTrack = false
    var blocks = [String]()
    var failure: StudioError?
    let done = DispatchSemaphore(value: 0)
  }

  private static func film(_ url: URL) throws -> [String] {
    let box = ResultBox()
    // Invoked on Tauri's blocking pool, never on the UI thread.
    let task = Task.detached {
      defer { box.done.signal() }
      do {
        let asset = AVURLAsset(
          url: url,
          options: [
            AVURLAssetReferenceRestrictionsKey: AVAssetReferenceRestrictions.forbidAll.rawValue
          ])
        let duration = try await asset.load(.duration).seconds
        guard duration.isFinite, duration > 0, duration <= 3600 else {
          box.failure = StudioError("请选择一小时以内的视频。")
          return
        }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 1152, height: 1152)
        generator.requestedTimeToleranceBefore = CMTime(seconds: 0.12, preferredTimescale: 600)
        generator.requestedTimeToleranceAfter = generator.requestedTimeToleranceBefore
        var frames = [Frame]()
        let count = max(3, min(18, Int(ceil(duration / 0.8))))
        for i in 0..<count {
          if Task.isCancelled { return }
          let point = duration * (Double(i) + 0.45) / Double(count)
          guard
            let frame = try? await generator.image(
              at: CMTime(seconds: point, preferredTimescale: 600)),
            frame.actualTime.seconds.isFinite
          else { continue }
          frames.append(Frame(frame.image, String(format: "[%.1fs] ", frame.actualTime.seconds)))
        }
        if let track = try? await asset.loadTracks(withMediaType: .audio).first {
          box.hasTrack = true
          box.audio = (try? soundtrack(asset, track: track, duration: duration)) ?? []
        }
        box.blocks = timeline(frames, maxCount: 9, budget: box.audio.isEmpty ? limit : 2050)
      } catch { box.failure = StudioError("无法读取这个文件，请检查格式后重试。") }
    }
    if box.done.wait(timeout: .now() + 40) != .success {
      task.cancel()
      throw StudioError("无法读取这个文件，请检查格式后重试。")
    }
    if let failure = box.failure { throw failure }
    if box.hasTrack {
      let speech = voiceBlocks(box.audio, rate: 16000)
      if !speech.isEmpty {
        let available = max(1650, limit - box.blocks.joined(separator: "\n\n").count - 80)
        box.blocks.append(
          "视频音轨（最多前 60 秒）\n" + String(speech.joined(separator: "\n").prefix(available)))
      } else if !box.blocks.isEmpty {
        box.blocks.append("音轨未能转写，请只参考已抽取的画面。")
      }
    }
    return box.blocks
  }

  static func samplePoints(_ duration: Double, _ maxCount: Int) -> [Double] {
    guard duration.isFinite, duration > 0, maxCount > 0 else { return [] }
    let count = min(maxCount, max(1, Int(ceil(duration / 1.5))))
    return (0..<count).map { duration * (Double($0) + 0.5) / Double(count) }
  }

  static func plainPage(_ source: String) -> String {
    var text = source
    for tag in ["head", "script", "style", "noscript", "template", "svg"] {
      text = text.replacingOccurrences(
        of: "(?is)<" + tag + "\\b[^>]*>.*?</" + tag + "\\s*>", with: " ",
        options: .regularExpression)
    }
    text = text.replacingOccurrences(
      of: "(?is)<!--.*?-->|<[^>]+>", with: " ", options: .regularExpression)
    for (k, v) in [
      ("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"),
      ("&amp;", "&"),
    ] {
      text = text.replacingOccurrences(of: k, with: v)
    }
    return text.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  static func describe(_ image: CGImage, labels: Bool = true) -> String {
    let ocr = VNRecognizeTextRequest()
    ocr.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
    ocr.recognitionLevel = .accurate
    ocr.usesLanguageCorrection = true
    ocr.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
    ocr.automaticallyDetectsLanguage = true
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    var lines = [String]()
    if (try? handler.perform([ocr])) != nil {
      let observations = (ocr.results ?? []).sorted { a, b in
        let ay = Int((a.boundingBox.midY * 65).rounded())
        let by = Int((b.boundingBox.midY * 65).rounded())
        return ay == by ? a.boundingBox.minX < b.boundingBox.minX : ay > by
      }
      for item in observations.prefix(90) {
        if let result = item.topCandidates(1).first, result.confidence >= 0.43 {
          let line = String(result.string.prefix(420)).trimmingCharacters(
            in: .whitespacesAndNewlines)
          if !line.isEmpty && lines.last != line { lines.append(line) }
        }
      }
    }
    if labels && !lines.isEmpty { lines[0] = "画面文字 · " + lines[0] }
    if labels && lines.count < 5 {
      let classify = VNClassifyImageRequest()
      if (try? handler.perform([classify])) != nil {
        let tags = (classify.results ?? []).filter { $0.confidence > 0.50 }.prefix(4).map {
          $0.identifier
        }
        if !tags.isEmpty { lines.append("可能的画面元素（仅供参考） " + tags.joined(separator: ", ")) }
      }
    }
    return String(lines.joined(separator: "\n").prefix(limit))
  }

  static func prosody(_ samples: [Float], rate: Double) -> String? {
    let hop = max(1, Int(rate * 0.025))
    var envelope = [Double]()
    for i in stride(from: 0, to: samples.count - hop + 1, by: hop) {
      let energy = samples[i..<(i + hop)].reduce(0.0) { $0 + Double($1) * Double($1) }
      envelope.append(sqrt(energy / Double(hop)))
    }
    let levels = envelope.sorted()
    guard levels.count > 4 else { return nil }
    let loud = levels[levels.count * 95 / 100]
    guard loud.isFinite, loud > 0.001 else { return nil }
    let threshold = max(0.001, min(loud * 0.3, max(loud * 0.06, levels[levels.count / 10] * 2)))
    guard let start = envelope.firstIndex(where: { $0 > threshold }),
      let end = envelope.lastIndex(where: { $0 > threshold })
    else { return nil }
    var gaps = 0
    var blank = 0
    for amp in envelope[start...end] {
      if amp <= threshold {
        blank += 1
      } else {
        if blank >= 12 { gaps += 1 }
        blank = 0
      }
    }
    let active = levels.filter { $0 > threshold }
    let range = 20 * log10(loud / max(0.0001, active[active.count / 4]))
    return String(
      format: "约 %.1f 秒，中间停顿 ≥ 0.3 秒共 %d 次。音量起伏约 %.0f dB，不能凭此判断情绪。", Double(samples.count) / rate,
      gaps, max(0, range))
  }

  static func localASR(_ samples: [Float], rate: Int) -> String? {
    guard hasQingyuVoice(),
      let script = Bundle.main.url(
        forResource: "transcribe", withExtension: "py", subdirectory: "Voice"),
      (try? VoiceStudio.shared.reserveRender()) != nil
    else { return nil }
    defer { VoiceStudio.shared.endRender() }
    let process = Process()
    let input = Pipe()
    let output = Pipe()
    process.executableURL = engineRoot.appendingPathComponent("python/bin/python3")
    process.arguments = ["-I", "-B", script.path, String(rate), "--timestamps"]
    process.environment = VoiceStudio.shared.environment
    process.standardError = FileHandle.nullDevice
    process.standardInput = input
    process.standardOutput = output
    do { try process.run() } catch { return nil }
    let timeout = DispatchWorkItem { if process.isRunning { process.terminate() } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 65, execute: timeout)
    defer { timeout.cancel() }
    let pcm = samples.withUnsafeBytes { Data($0) }
    DispatchQueue.global().async {
      try? input.fileHandleForWriting.write(contentsOf: pcm)
      try? input.fileHandleForWriting.close()
    }
    let data = output.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    guard process.terminationStatus == 0, data.count < 32000,
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: String],
      let text = json["text"], !text.isEmpty
    else { return nil }
    return String(text.prefix(limit))
  }
}
