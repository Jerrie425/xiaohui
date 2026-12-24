import AppKit
import AVFAudio
import UniformTypeIdentifiers

struct StudioError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct StudioInput {
    let url: URL
    let size: Int
    let seconds: Double
    let modified: Date
    let number: UInt64

    init(_ url: URL) throws {
        let details = try url.resourceValues(forKeys: [
            .isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey, .contentModificationDateKey
        ])
        guard url.isFileURL, VoiceStudio.formats.contains(url.pathExtension.lowercased()),
              details.isRegularFile == true, details.isSymbolicLink != true,
              let bytes = details.fileSize, bytes > 0, bytes <= 350 * 1024 * 1024,
              let date = details.contentModificationDate else {
            throw StudioError("请选取本机上的常规音频文件，最大 350 MB。")
        }
        let file = try AVAudioFile(forReading: url)
        let duration = Double(file.length) / file.processingFormat.sampleRate
        guard duration.isFinite, duration > 0, duration <= 720.05 else {
            throw StudioError("请将录音长度控制在 12 分钟以内。")
        }
        self.url = url
        size = bytes
        seconds = duration
        modified = date
        let info = try FileManager.default.attributesOfItem(atPath: url.path)
        number = (info[.systemFileNumber] as? NSNumber)?.uint64Value ?? 0
    }

    func isUnchanged() -> Bool {
        guard let fresh = try? StudioInput(url) else { return false }
        return fresh.size == size && fresh.modified == modified && fresh.number == number
    }

    // Only coarse peak levels are exposed to the webview. No file URLs or audio bytes.
    func levels() throws -> [Int] {
        let file = try AVAudioFile(forReading: url)
        let frames = min(file.length, Int64(file.processingFormat.sampleRate * 18))
        guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 8192)
        else { return [] }
        var peaks = Array(repeating: Float.zero, count: 96)
        var n: Int64 = 0
        while n < frames {
            try file.read(into: buffer, frameCount: AVAudioFrameCount(min(8192, frames - n)))
            guard buffer.frameLength > 0, let channel = buffer.floatChannelData?[0] else { break }
            for i in stride(from: 0, to: Int(buffer.frameLength), by: 4) {
                let b = min(95, Int((n + Int64(i)) * 96 / frames))
                let level = abs(channel[i])
                if level.isFinite { peaks[b] = max(peaks[b], min(level, 1)) }
            }
            n += Int64(buffer.frameLength)
        }
        let peak = max(peaks.max() ?? 0, 0.001)
        return peaks.map { Int(100 * sqrt($0 / peak)) }
    }
}

final class VoiceStudio: @unchecked Sendable {
    static let formats = ["wav", "m4a", "mp3", "flac", "aiff", "aif", "caf"]
    static let shared = VoiceStudio(
        home: FileManager.default.homeDirectoryForCurrentUser,
        resources: Bundle.main.resourceURL?.appendingPathComponent("Voice")
    )
    private let home: URL
    private let root: URL
    private let resources: URL?
    private let lock = NSLock()
    private var selected = [StudioInput]()
    private var selection = [String: Any]()
    private var job: [String: Any] = ["stage": "idle"]
    private var process: Process?
    private var cancelling = false
    private var previewCount = 0

    init(home: URL, resources: URL?) {
        self.home = home
        root = home.appendingPathComponent("Library/Application Support/XiaohuiOpen/voice/1")
        self.resources = resources
    }

    var environment: [String: String] {
        ["HOME": home.path, "LANG": "en_US.UTF-8", "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
         "TMPDIR": FileManager.default.temporaryDirectory.path]
    }

    private var library: URL { root.appendingPathComponent("voices") }
    var busy: Bool {
        lock.lock(); defer { lock.unlock() }
        return process != nil
    }

    func reserveRender() throws {
        lock.lock(); defer { lock.unlock() }
        guard process == nil else { throw StudioError("正在处理录音或安装语音包，请稍后试听。") }
        previewCount += 1
    }

    func endRender() {
        lock.lock(); defer { lock.unlock() }
        previewCount = max(0, previewCount - 1)
    }

    static func valid(_ id: String) -> Bool {
        id.utf8.count == 34 && id.range(of: #"^v_[0-9a-f]{32}$"#, options: .regularExpression) != nil
    }

    private func folder(_ id: String) -> URL? {
        guard Self.valid(id),
              (try? library.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false else { return nil }
        let path = library.appendingPathComponent(id, isDirectory: true)
        guard let info = try? path.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
              info.isSymbolicLink == false, info.isDirectory == true else { return nil }
        return path
    }

    func profile(_ id: String) -> [String: Any]? {
        guard let dir = folder(id) else { return nil }
        let file = dir.appendingPathComponent("manifest.json")
        guard let attrs = try? file.resourceValues(forKeys: [.isSymbolicLinkKey, .fileSizeKey, .isRegularFileKey]),
              attrs.isRegularFile == true, attrs.isSymbolicLink == false, (attrs.fileSize ?? 99999) <= 8192,
              let data = try? Data(contentsOf: file),
              let meta = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              meta["id"] as? String == id, meta["version"] as? Int == 1, meta["consent"] as? Bool == true,
              let name = meta["name"] as? String, !name.isEmpty, name.unicodeScalars.count <= 32,
              let mode = meta["mode"] as? String, ["quick", "tune"].contains(mode) else { return nil }
        let files = ["reference.wav"] + (mode == "tune" ? ["adapter.safetensors"] : [])
        let usable = files.allSatisfy { name in
            let info = try? dir.appendingPathComponent(name).resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            return info?.isRegularFile == true && info?.isSymbolicLink == false
        }
        var item: [String: Any] = ["id": id, "name": name, "mode": mode, "usable": usable,
                                  "seconds": meta["seconds"] as? Double ?? 0, "clips": meta["clips"] as? Int ?? 0,
                                  "created": meta["created"] as? Int ?? 0]
        if let metrics = meta["metrics"] as? [String: Any] {
            item["metrics"] = metrics.filter { ["parameters", "steps", "bestStep", "baseline", "validation"].contains($0.key) && $0.value is NSNumber }
        }
        return item
    }

    func available(_ id: String) -> Bool {
        id == "qingyu" || profile(id)?["usable"] as? Bool == true
    }

    func voices() -> [[String: Any]] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: library.path)) ?? []
        return names.compactMap(profile).sorted { ($0["created"] as? Int ?? 0) > ($1["created"] as? Int ?? 0) }
    }

    func snapshot() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        return ["voices": voices(), "selection": selection, "job": job, "busy": process != nil]
    }

    private func pick() throws {
        guard !busy else { throw StudioError("请先等待当前任务结束。") }
        let show: () -> [URL] = {
            let panel = NSOpenPanel()
            panel.title = "导入你有权使用的声音"
            panel.prompt = "选择录音"
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = true
            panel.resolvesAliases = false
            panel.allowedContentTypes = Self.formats.compactMap { UTType(filenameExtension: $0) }
            return panel.runModal() == .OK ? panel.urls : []
        }
        let urls = Thread.isMainThread ? show() : DispatchQueue.main.sync(execute: show)
        guard !urls.isEmpty else { return }
        do { try select(urls) }
        catch let e as StudioError { throw e }
        catch { throw StudioError("无法读取录音，请换用常规 WAV 或 M4A 文件。") }
    }

    // Called only with URLs chosen by the native panel. The webview supplies no paths.
    func select(_ urls: [URL]) throws {
        guard (1...24).contains(urls.count) else { throw StudioError("一次可选 1 至 24 个录音。") }
        let items = try urls.map(StudioInput.init)
        let seconds = items.reduce(0) { $0 + $1.seconds }
        guard seconds <= 720.05, items.reduce(0, { $0 + $1.size }) <= 350 * 1024 * 1024 else {
            throw StudioError("录音总长最多 12 分钟，大小最多 350 MB。")
        }
        let peaks = (try? items[0].levels()) ?? []
        lock.lock(); defer { lock.unlock() }
        guard process == nil else { throw StudioError("等待当前任务结束再选录音。") }
        selected = items
        selection = ["count": items.count, "seconds": seconds, "peaks": peaks,
                     "label": String(items[0].url.lastPathComponent.prefix(80))]
        job = ["stage": "idle"]
    }

    private func start(_ args: [String: String], install: Bool) throws {
        lock.lock(); defer { lock.unlock() }
        guard process == nil, previewCount == 0 else { throw StudioError("请稍等，语音引擎正在使用中。") }
        guard let resources else { throw StudioError("未找到应用内的语音脚本。") }
        let proc = Process()
        proc.currentDirectoryURL = resources
        proc.environment = environment
        proc.standardError = FileHandle.nullDevice
        var payload = Data()
        let input = Pipe(), output = Pipe()
        proc.standardInput = input
        proc.standardOutput = output
        if install {
            proc.executableURL = URL(fileURLWithPath: "/bin/bash")
            proc.arguments = [resources.appendingPathComponent("bootstrap.sh").path]
        } else {
            let name = (args["name"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard args["consent"] == "yes", let mode = args["mode"], ["quick", "tune"].contains(mode),
                  !name.isEmpty, name.unicodeScalars.count <= 32,
                  name.rangeOfCharacter(from: .controlCharacters) == nil else {
                throw StudioError("请填写音色名，并确认你有权合成和使用该声音。")
            }
            guard !selected.isEmpty, selected.allSatisfy({ $0.isUnchanged() }) else {
                throw StudioError("录音已发生变化，请重新选择。")
            }
            guard !voices().contains(where: { ($0["name"] as? String)?.lowercased() == name.lowercased() }),
                  name != "清语" else { throw StudioError("已有这个音色名，请换个名字。") }
            let id = "v_" + UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
            payload = try JSONSerialization.data(withJSONObject: [
                "files": selected.map { $0.url.path }, "name": name, "id": id,
                "mode": mode, "consent": true
            ])
            payload.append(10)
            proc.executableURL = root.appendingPathComponent("python/bin/python3")
            proc.arguments = ["-IB", resources.appendingPathComponent("studio.py").path]
        }
        do { try proc.run() } catch { throw StudioError("无法启动本机语音环境，请先安装语音包。") }
        job = ["stage": install ? "runtime" : "preparing", "done": 0, "total": 1, "mode": install ? "install" : (args["mode"] ?? "quick")]
        cancelling = false
        process = proc
        let request = payload
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            try? input.fileHandleForWriting.write(contentsOf: request)
            try? input.fileHandleForWriting.close()
            drain(proc, output: output.fileHandleForReading, install: install)
        }
    }

    private func drain(_ proc: Process, output: FileHandle, install: Bool) {
        var buffer = Data(), finished = false, message = "本机处理未完成，请重试。", id: String?
        if install { message = "安装中断，请检查网络和剩余空间。重试会复用已校验的文件。" }
        while true {
            let chunk = output.availableData
            if chunk.isEmpty { break }
            buffer.append(chunk)
            while let newline = buffer.firstIndex(of: 10) {
                let line = Data(buffer[..<newline])
                buffer.removeSubrange(...newline)
                guard let event = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { continue }
                if let error = event["error"] as? String { message = String(error.prefix(160)) }
                if let stage = event["stage"] as? String {
                    if stage == "complete" {
                        finished = true
                        id = event["id"] as? String
                    } else {
                        lock.lock()
                        if !cancelling {
                            job = ["stage": stage, "mode": job["mode"] as? String ?? "", "done": event["done"] as? Int ?? 0,
                                   "total": event["total"] as? Int ?? 1]
                        }
                        lock.unlock()
                    }
                }
            }
            if buffer.count > 16_384 { buffer.removeAll() }
        }
        proc.waitUntilExit()
        lock.lock(); defer { lock.unlock() }
        if finished && proc.terminationStatus == 0 && (install || profile(id ?? "") != nil) {
            job = ["stage": "complete", "id": id ?? ""]
            if !install { selected = []; selection = [:] }
        } else if cancelling {
            job = ["stage": "cancelled"]
        } else {
            job = ["stage": "failed", "message": message]
        }
        process = nil
        cancelling = false
    }

    func cancel() {
        lock.lock(); defer { lock.unlock() }
        guard let process, process.isRunning, !cancelling else { return }
        cancelling = true
        job = ["stage": "cancelling"]
        let pid = process.processIdentifier
        // Foundation normally creates a dedicated process group. Never signal
        // the host's group. Installer children should stop along with bash.
        if pid > 1 && getpgid(pid) == pid { kill(-pid, SIGTERM) }
        else { process.terminate() }
    }

    func run(_ op: String, args: [String: String]) throws -> [String: Any] {
        switch op {
        case "studioStatus": break
        case "studioPick": try pick()
        case "studioClear":
            lock.lock()
            if process == nil { selected = []; selection = [:]; job = ["stage": "idle"] }
            lock.unlock()
        case "studioStart", "studioInstall": try start(args, install: op == "studioInstall")
        case "studioCancel": cancel()
        case "studioDelete":
            try remove(args["id"] ?? "")
        default: throw StudioError("未知的音色操作。")
        }
        return snapshot()
    }

    private func remove(_ id: String) throws {
        lock.lock(); defer { lock.unlock() }
        guard process == nil, previewCount == 0, let target = folder(id) else {
            throw StudioError("音色正在使用中，或已经移除。")
        }
        do { try FileManager.default.removeItem(at: target) }
        catch { throw StudioError("无法移除音色，请检查本机文件权限。") }
        job = ["stage": "idle"]
    }
}
