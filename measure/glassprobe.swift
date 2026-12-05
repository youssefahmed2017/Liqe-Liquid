// Real SwiftUI glass (.glassEffect .regular / .clear) in fixed shapes over a swappable backdrop, captured at 2x.
// Rebuilds the v0.6 measurement app (README "How it was measured") so dark and light come from one pipeline.
// usage: CTL_APPEARANCE=light|dark ./glassprobe <outdir> <backdrop.png>...   writes <outdir>/<backdrop name>, shapes.json
// build: swiftc -O glassprobe.swift -o glassprobe
import SwiftUI
import ScreenCaptureKit

// x, y, w, h in points from the window's top-left; kind 0 regular, 1 clear; r < 0 = capsule
let shapes: [(String, Int, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat)] = [
  ("reg36", 0, 20, 20, 120, 36, -1), ("reg52", 0, 160, 20, 140, 52, -1), ("reg72", 0, 320, 20, 160, 72, -1),
  ("reg100", 0, 500, 20, 200, 100, -1), ("rect", 0, 20, 160, 260, 140, 24),
  ("clr36", 1, 320, 160, 120, 36, -1), ("clr72", 1, 460, 160, 160, 72, -1)]
let W: CGFloat = 800, H: CGFloat = 420
// GP_CONTENT=1: draw a fine grid and a line of text ON every shape (its content), and the same content bare at
// y + 220 beside it (bottom half is empty), to see whether the glass bends what sits on it
let content = ProcessInfo.processInfo.environment["GP_CONTENT"] != nil
struct Marks: View {
  var body: some View {
    ZStack {
      Canvas { c, sz in
        var p = Path(); var x: CGFloat = 0.5; while x < sz.width { p.move(to: CGPoint(x: x, y: 0)); p.addLine(to: CGPoint(x: x, y: sz.height)); x += 6 }
        var y: CGFloat = 0.5; while y < sz.height { p.move(to: CGPoint(x: 0, y: y)); p.addLine(to: CGPoint(x: sz.width, y: y)); y += 6 }
        if ProcessInfo.processInfo.environment["GP_ICONS"] == nil { c.stroke(p, with: .color(.red), lineWidth: 1) }
      }
      if ProcessInfo.processInfo.environment["GP_ICONS"] != nil {
        // SF Symbols edge to edge, so some sit on the rim
        HStack(spacing: 2) { ForEach(["play.fill", "wifi", "moon.fill", "speaker.wave.2.fill", "sun.max.fill", "bolt.fill", "heart.fill", "star.fill"], id: \.self) { Image(systemName: $0).font(.system(size: 16)) } }.foregroundStyle(.white)
      } else { Text("Hamburgefonstiv").font(.system(size: 13, weight: .regular)).foregroundStyle(.blue) }
    }
  }
}

// GP_SWATCH=1 (with GP_CONTENT): content is a row of colour patches 16 x 30 pt, centred, to measure vibrancy
let swatches: [(Double, Double, Double)] = [(0, 0, 0), (64, 64, 64), (128, 128, 128), (192, 192, 192), (255, 255, 255),
  (200, 40, 40), (40, 170, 60), (40, 80, 220), (0, 122, 255), (255, 200, 0)]
// GP_SWATCH=semantic: the system's own styles instead (primary, secondary, tertiary, quaternary, blue, red, green, orange,
// white, black), the way an app colours text and icons
let semantic: [AnyShapeStyle] = [AnyShapeStyle(.primary), AnyShapeStyle(.secondary), AnyShapeStyle(.tertiary), AnyShapeStyle(.quaternary),
  AnyShapeStyle(Color.blue), AnyShapeStyle(Color.red), AnyShapeStyle(Color.green), AnyShapeStyle(Color.orange), AnyShapeStyle(Color.white), AnyShapeStyle(Color.black)]
struct Swatches: View {
  var body: some View {
    HStack(spacing: 0) { ForEach(0..<swatches.count, id: \.self) { i in
      if ProcessInfo.processInfo.environment["GP_SWATCH"] == "semantic" { Rectangle().fill(semantic[i]).frame(width: 16, height: 30) }
      else if ProcessInfo.processInfo.environment["GP_SWATCH"] == "glyph" {   // the same styles as an icon and as text, the way labels use them
        VStack(spacing: 0) { Image(systemName: "square.fill").font(.system(size: 15)).foregroundStyle(semantic[i]); Text("█").font(.system(size: 14)).foregroundStyle(semantic[i]) }.frame(width: 16, height: 30) }
      else { Rectangle().fill(Color(.sRGB, red: swatches[i].0 / 255, green: swatches[i].1 / 255, blue: swatches[i].2 / 255)).frame(width: 16, height: 30) } } }
  }
}
final class Model: ObservableObject { @Published var img: NSImage? }
let model = Model()
struct Probe: View {
  @ObservedObject var m: Model
  var body: some View {
    ZStack(alignment: .topLeading) {
      if let i = m.img { Image(nsImage: i).resizable().frame(width: W, height: H) } else { Color.gray }
      ForEach(0..<shapes.count, id: \.self) { k in
        let s = shapes[k]
        let g: Glass = s.1 == 0 ? .regular : .clear
        Group {
          if s.6 < 0 { ZStack { if content { if ProcessInfo.processInfo.environment["GP_SWATCH"] != nil { Swatches() } else { Marks() } } }.frame(width: s.4, height: s.5).glassEffect(g, in: Capsule()) }
          else { ZStack { if content { if ProcessInfo.processInfo.environment["GP_SWATCH"] != nil { Swatches() } else { Marks() } } }.frame(width: s.4, height: s.5).glassEffect(g, in: RoundedRectangle(cornerRadius: s.6)) }
        }.offset(x: s.2, y: s.3)
        if content && s.3 < 100 && ProcessInfo.processInfo.environment["GP_SWATCH"] != nil { Swatches().frame(width: s.4, height: s.5).offset(x: s.2, y: s.3 + 220) }
        else if content && s.3 < 100 { Marks().frame(width: s.4, height: s.5).clipShape(Capsule()).offset(x: s.2, y: s.3 + 220) }
      }
    }.frame(width: W, height: H, alignment: .topLeading)
  }
}

let app = NSApplication.shared; app.setActivationPolicy(.regular)
if let a = ProcessInfo.processInfo.environment["CTL_APPEARANCE"] { app.appearance = NSAppearance(named: a == "light" ? .aqua : .darkAqua) }
let win = NSWindow(contentRect: NSRect(x: 40, y: 40, width: W, height: H), styleMask: [.borderless], backing: .buffered, defer: false)
win.contentView = NSHostingView(rootView: Probe(m: model)); win.level = .floating; win.orderFrontRegardless(); app.activate()
let args = Array(CommandLine.arguments.dropFirst()), out = args[0]
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
let js = shapes.map { "\"\($0.0)\": {\"kind\": \($0.1), \"x\": \($0.2), \"y\": \($0.3), \"w\": \($0.4), \"h\": \($0.5), \"r\": \($0.6)}" }.joined(separator: ", ")
try! "{\(js)}".write(toFile: out + "/shapes.json", atomically: true, encoding: .utf8)

func shoot(_ path: String, _ done: @escaping () -> Void) {
  SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { c, _ in
    let w = c!.windows.first { $0.windowID == CGWindowID(win.windowNumber) }!
    let cfg = SCStreamConfiguration(); cfg.width = Int(W * 2); cfg.height = Int(H * 2); cfg.showsCursor = false
    SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: w), configuration: cfg) { img, err in
      if let img = img { let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, "public.png" as CFString, 1, nil)!; CGImageDestinationAddImage(d, img, nil); CGImageDestinationFinalize(d) } else { print("shot err", err as Any) }
      done()
    }
  }
}
var i = 1
func next() {
  if i >= args.count { exit(0) }
  let p = args[i]; i += 1
  model.img = NSImage(contentsOfFile: p)
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
    shoot(out + "/" + (p as NSString).lastPathComponent) { DispatchQueue.main.async { next() } }
  }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { next() }
app.run()
