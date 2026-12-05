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
          if s.6 < 0 { Color.clear.frame(width: s.4, height: s.5).glassEffect(g, in: Capsule()) }
          else { Color.clear.frame(width: s.4, height: s.5).glassEffect(g, in: RoundedRectangle(cornerRadius: s.6)) }
        }.offset(x: s.2, y: s.3)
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
