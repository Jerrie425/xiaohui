import AppKit
import Foundation
import PDFKit

// The tests create their own local documents. No picker, microphone, network
// request or live chat is involved.
let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(
  at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
defer { try? FileManager.default.removeItem(at: dir) }
func check(_ ext: String, _ text: String, kind: String, expected: String) throws {
  let file = dir.appendingPathComponent("example." + ext)
  try text.write(to: file, atomically: true, encoding: .utf8)
  let r = try Material.extract(file)
  precondition(r["kind"] as? String == kind)
  precondition(r["text"] as? String == expected)
  precondition(r["url"] == nil && r["path"] == nil)
}
try check("md", "hello", kind: "text", expected: "hello")
try check(
  "txt", String(repeating: "甲", count: 4601), kind: "text",
  expected: String(repeating: "甲", count: 4000))
try check(
  "HTML",
  "<head><style>secret</style></head><script src='https://example.org'>skip()</script><b>coffee &amp; tea</b><!--junk-->",
  kind: "page", expected: "coffee & tea")
let alias = dir.appendingPathComponent("alias.txt")
try FileManager.default.createSymbolicLink(
  at: alias, withDestinationURL: dir.appendingPathComponent("example.md"))
precondition((try? Material.extract(alias)) == nil)
precondition(Material.samplePoints(.infinity, 6).isEmpty)
precondition(Material.samplePoints(16, 6).count == 6)
precondition(Material.samplePoints(1, 6) == [0.5])
precondition(Material.prosody([0.0, 0.0], rate: 24000) == nil)
precondition(Material.indices(1, maxCount: 6) == [0])
precondition(Material.indices(12, maxCount: 0).isEmpty)
precondition(Material.indices(29, maxCount: 3) == [0, 14, 28])
let mono: [Float] = [0.5, -0.5, 0.4]
precondition(Material.mono([mono, mono]) == mono)
precondition(Material.mono([mono, mono.map { -$0 }]) == mono)
precondition(Material.mono([[0, 0, 0], mono]) == mono.map { $0 / 2 })
precondition(Material.mono([[], mono]).isEmpty)
precondition(Material.prosody([Float](repeating: 0.0, count: 48000), rate: 24000) == nil)
let area = CGRect(x: 0, y: 0, width: 720, height: 500)
let bubble = CGRect(x: 6, y: 60, width: 700, height: 220)
let photo = CGRect(x: 78, y: 99, width: 140, height: 130)
let portrait = CGRect(x: 12, y: 65, width: 42, height: 42)
precondition(photoBounds([photo, portrait], bubble: bubble, history: area) == photo)
precondition(photoBounds([portrait], bubble: bubble, history: area) == nil)
precondition(photoBounds([photo, photo], bubble: bubble, history: area) == nil)
precondition(photoBounds([photo.offsetBy(dx: -60, dy: 0)], bubble: bubble, history: area) == nil)
precondition(photoBounds([photo.offsetBy(dx: 0, dy: 200)], bubble: bubble, history: area) == nil)
precondition(photoMember("小组\n星星: [图片]", "小组", "图片")?.count == 16)
precondition(photoMember("小组\n[图片]", "小组", "图片") == nil)
precondition(photoMember("小组\n星星: [图片]", "小组", "表情") == nil)
precondition(photoDescription("密码 1234", label: "图片") == nil)
precondition(photoDescription("130 0000 0000", label: "图片") == nil)
precondition(photoDescription("a@demo.invalid", label: "图片") == nil)
precondition(photoDescription(" ", label: "图片") == nil)
precondition(photoDescription("图书馆下午闭馆", label: "图片")?.contains("闭馆") == true)
precondition(photoLabel("[视频]") == nil)
precondition(photoLabel("[动画表情]") == "表情")
let pic = NSImage(size: NSSize(width: 800, height: 320))
pic.lockFocus()
NSColor.white.setFill()
NSRect(x: 0, y: 0, width: 800, height: 320).fill()
("Weekend Book Club" as NSString).draw(
  at: NSPoint(x: 58, y: 100),
  withAttributes: [
    .font: NSFont.systemFont(ofSize: 59, weight: .medium), .foregroundColor: NSColor.black,
  ])
pic.unlockFocus()
let png = dir.appendingPathComponent("card.png")
let rep = NSBitmapImageRep(data: pic.tiffRepresentation!)!
try rep.representation(using: .png, properties: [:])!.write(to: png)
let frame = Material.Frame(rep.cgImage!, "[1]")
let series = [frame, frame, frame]
precondition(Material.highlights(series, maxCount: 2) == [0, 2])
precondition(Material.timeline(series, maxCount: 3, budget: 2000).count == 1)
let local = try Material.extract(png)
precondition((local["text"] as? String)?.contains("Book Club") == true)
let pdf = PDFDocument()
pdf.insert(PDFPage(image: pic)!, at: 0)
let doc = dir.appendingPathComponent("card.pdf")
precondition(pdf.write(to: doc))
let imagePDF = try Material.extract(doc)
precondition((imagePDF["text"] as? String)?.contains("Book Club") == true)
print("Materials, boundaries, no aliases, local OCR and scanned PDF passed")
if CommandLine.arguments.count > 1 {
  for input in CommandLine.arguments.dropFirst() {
    let result = try Material.extract(URL(fileURLWithPath: input))
    let text = result["text"] as? String ?? ""
    precondition(!text.isEmpty)
    print("Media", result["kind"] ?? "unknown", text.count, "characters")
  }
}
