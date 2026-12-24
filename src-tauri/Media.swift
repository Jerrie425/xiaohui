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
      let frames = AVAudioFrameCount(min(file.length, Int64(format.sampleRate * 60)))
      guard frames > 0, let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else {
        throw StudioError("无法读取这段录音。")
      }
      try file.read(into: buf, frameCount: frames)
      guard let channels = buf.floatChannelData, buf.frameLength > 0 else {
        throw StudioError("无法读取这段录音。")
      }
      let samples = Array(UnsafeBufferPointer(start: channels[0], count: Int(buf.frameLength)))
      if let stats = prosody(samples, rate: format.sampleRate) { blocks.append(stats) }
      if let transcript = localASR(samples, rate: Int(format.sampleRate)) {
        blocks.append("转写（可能有误）\n" + transcript)
      } else if !blocks.isEmpty {
        blocks.append("未得到语音转写，仅分析了音量和停顿。")
      }
    default:
      guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else {
        throw StudioError("无法读取这张图片。")
      }
      let count = CGImageSourceGetCount(src)
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1600,
      ]
      var seen = Set<String>()
      let animated = count > 1 && ["gif", "webp"].contains(ext)
      if animated {
        kind = "sticker"
        limited = count > 3
      }
      for idx in (animated ? [0, count / 2, count - 1] : [0]) {
        guard let image = CGImageSourceCreateThumbnailAtIndex(src, idx, options as CFDictionary)
        else { continue }
        let text = describe(image)
        if !text.isEmpty, seen.insert(text).inserted { blocks.append(text) }
      }
    }
    let output = blocks.joined(separator: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !output.isEmpty else { throw StudioError("没有识别到可用内容，换一份更清晰的文件试试。") }
    return [
      "kind": kind, "text": String(output.prefix(limit)),
      "limited": limited || output.count > limit,
    ]
  }

  private final class ResultBox: @unchecked Sendable {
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
        let asset = AVURLAsset(url: url)
        let duration = try await asset.load(.duration).seconds
        guard duration.isFinite, duration > 0, duration <= 3600 else {
          box.failure = StudioError("请选择一小时以内的视频。")
          return
        }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 1152, height: 1152)
        var seen = Set<String>()
        for point in samplePoints(duration, 6) {
          if Task.isCancelled { return }
          guard
            let frame = try? await generator.image(
              at: CMTime(seconds: point, preferredTimescale: 600))
          else { continue }
          let text = autoreleasepool { describe(frame.image) }
          if !text.isEmpty, seen.insert(text).inserted {
            box.blocks.append(String(format: "[%.1fs] ", frame.actualTime.seconds) + text)
          }
        }
      } catch { box.failure = StudioError("无法读取这个文件，请检查格式后重试。") }
    }
    if box.done.wait(timeout: .now() + 40) != .success {
      task.cancel()
      throw StudioError("无法读取这个文件，请检查格式后重试。")
    }
    if let failure = box.failure { throw failure }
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
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    var lines = [String]()
    if (try? handler.perform([ocr])) != nil {
      for item in (ocr.results ?? []).prefix(90) {
        if let result = item.topCandidates(1).first, result.confidence >= 0.43 {
          lines.append(String(result.string.prefix(420)))
        }
      }
    }
    if labels && lines.count < 4 {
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
    process.arguments = ["-I", "-B", script.path, String(rate)]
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
