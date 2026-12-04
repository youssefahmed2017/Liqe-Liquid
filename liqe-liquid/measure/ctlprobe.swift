import Cocoa
import ScreenCaptureKit
import CoreMedia
// Native controls on a backdrop image, for measuring Liquid Glass controls.
// usage: ctlprobe <backdrop.png|-> ; writes ./ctl.json with control frames (screen points, top-left origin)
class Rec: NSObject, SCStreamOutput {
  var frames: [(Double, CGImage)] = []; var stream: SCStream?; var want = 0; let ci = CIContext()
  func stream(_ s: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, frames.count < want, let pb = sb.imageBuffer else { return }
    if let att = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
       let st = att.first?[.status] as? Int, st != SCFrameStatus.complete.rawValue { return }
    let img = CIImage(cvPixelBuffer: pb)
    if let cg = ci.createCGImage(img, from: img.extent) { frames.append((CMSampleBufferGetPresentationTimeStamp(sb).seconds, cg)) }
  }
}
class App: NSObject, NSApplicationDelegate {
  let rec = Rec()
  func startRec(_ n: Int) {
    rec.frames = []; rec.want = n; evlog = ""
    let sem = DispatchSemaphore(value: 0)
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { c, e in
      guard let w = c?.windows.first(where: { $0.windowID == CGWindowID(self.win.windowNumber) }) else { print("no window", e as Any); sem.signal(); return }
      let f = SCContentFilter(desktopIndependentWindow: w); let cfg = SCStreamConfiguration()
      cfg.width = Int(w.frame.width * 2); cfg.height = Int(w.frame.height * 2); cfg.minimumFrameInterval = CMTime(value: 1, timescale: 120)
      cfg.showsCursor = false; cfg.queueDepth = 8; cfg.pixelFormat = kCVPixelFormatType_32BGRA
      let st = SCStream(filter: f, configuration: cfg, delegate: nil)
      try! st.addStreamOutput(self.rec, type: .screen, sampleHandlerQueue: DispatchQueue(label: "rec"))
      st.startCapture { err in if let err = err { print("cap err", err) }; sem.signal() }
      self.rec.stream = st
    }
    sem.wait(); usleep(300000)
  }
  func snap(_ path: String) {
    let sem = DispatchSemaphore(value: 0)
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { c, _ in
      guard let w = c?.windows.first(where: { $0.windowID == CGWindowID(self.win.windowNumber) }) else { print("snap: window not listed", c?.windows.count ?? -1); fflush(stdout); sem.signal(); return }
      let f = SCContentFilter(desktopIndependentWindow: w); let cfg = SCStreamConfiguration()
      cfg.width = Int(w.frame.width * 2); cfg.height = Int(w.frame.height * 2); cfg.showsCursor = false
      SCScreenshotManager.captureImage(contentFilter: f, configuration: cfg) { img, err in
        if let img = img { let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, "public.png" as CFString, 1, nil)!; CGImageDestinationAddImage(d, img, nil); CGImageDestinationFinalize(d) } else { print("shot err", err as Any); fflush(stdout) }
        sem.signal() }
    }
    sem.wait()
  }
  func stopRec(_ dir: String) {
    let sem = DispatchSemaphore(value: 0)
    rec.stream?.stopCapture { _ in sem.signal() }; sem.wait()
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    var log = ""
    for (i, (t, cg)) in rec.frames.enumerated() {
      let url = URL(fileURLWithPath: String(format: "%@/%04d.png", dir, i))
      let d = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil)!
      CGImageDestinationAddImage(d, cg, nil); CGImageDestinationFinalize(d); log += String(format: "%d %.5f\n", i, t)
    }
    try? log.write(toFile: dir + "/pts.txt", atomically: true, encoding: .utf8)
    try? evlog.write(toFile: dir + "/events.txt", atomically: true, encoding: .utf8); evlog = ""
  }
  var win: NSWindow!
  var iv: NSImageView?
  func applicationDidFinishLaunching(_ n: Notification) {
    let W: CGFloat = 720, H: CGFloat = 560
    let ox = Double(ProcessInfo.processInfo.environment["CTL_X"] ?? "200") ?? 200
    win = NSWindow(contentRect: NSRect(x: ox, y: 200, width: W, height: H), styleMask: (ProcessInfo.processInfo.environment["CTL_X"] != nil ? [.borderless] : [.titled]), backing: .buffered, defer: false)
    win.title = "ctlprobe"; let hidden = ProcessInfo.processInfo.environment["CTL_BACK"] != nil
    win.level = hidden ? .normal : .floating; win.collectionBehavior = hidden ? [] : [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]; win.hidesOnDeactivate = false
    let v = NSView(frame: NSRect(x: 0, y: 0, width: W, height: H)); v.wantsLayer = true
    let args = CommandLine.arguments
    if args.count > 1, args[1] != "-", let img = NSImage(contentsOfFile: args[1]) {
      let iv = NSImageView(frame: v.bounds); iv.image = img; iv.imageScaling = .scaleAxesIndependently; v.addSubview(iv)
    } else { v.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor }
    var items: [(String, NSView)] = []
    let sw = NSSwitch(frame: NSRect(x: 40, y: 480, width: 60, height: 30)); sw.state = .off; items.append(("switch_off", sw))
    let sw2 = NSSwitch(frame: NSRect(x: 140, y: 480, width: 60, height: 30)); sw2.state = .on; items.append(("switch_on", sw2))
    let swS = NSSwitch(frame: NSRect(x: 240, y: 480, width: 60, height: 30)); swS.controlSize = .small; items.append(("switch_small", swS))
    let sl = NSSlider(value: 40, minValue: 0, maxValue: 100, target: nil, action: nil); sl.frame = NSRect(x: 40, y: 410, width: 300, height: 30); items.append(("slider", sl))
    let slt = NSSlider(value: 60, minValue: 0, maxValue: 100, target: nil, action: nil); slt.frame = NSRect(x: 380, y: 410, width: 300, height: 30); slt.numberOfTickMarks = 11; items.append(("slider_ticks", slt))
    let cb = NSButton(checkboxWithTitle: "Checkbox", target: nil, action: nil); cb.frame.origin = NSPoint(x: 40, y: 350); items.append(("check_off", cb))
    let cb2 = NSButton(checkboxWithTitle: "Checked", target: nil, action: nil); cb2.state = .on; cb2.frame.origin = NSPoint(x: 180, y: 350); items.append(("check_on", cb2))
    let rb = NSButton(radioButtonWithTitle: "Radio", target: nil, action: nil); rb.state = .on; rb.frame.origin = NSPoint(x: 320, y: 350); items.append(("radio_on", rb))
    let rb2 = NSButton(radioButtonWithTitle: "Radio", target: nil, action: nil); rb2.frame.origin = NSPoint(x: 440, y: 350); items.append(("radio_off", rb2))
    let seg = NSSegmentedControl(labels: ["One", "Two", "Three", "Four"], trackingMode: .selectOne, target: nil, action: nil); seg.selectedSegment = 1; seg.frame.origin = NSPoint(x: 40, y: 290); items.append(("segmented", seg))
    let st = NSStepper(frame: NSRect(x: 400, y: 290, width: 20, height: 28)); items.append(("stepper", st))
    let pb = NSButton(title: "Push", target: nil, action: nil); pb.bezelStyle = .push; pb.frame.origin = NSPoint(x: 40, y: 230); items.append(("push", pb))
    let pd = NSButton(title: "Default", target: nil, action: nil); pd.bezelStyle = .push; pd.keyEquivalent = "\r"; pd.frame.origin = NSPoint(x: 160, y: 230); items.append(("push_default", pd))
    let pop = NSPopUpButton(frame: NSRect(x: 300, y: 230, width: 140, height: 28)); pop.addItems(withTitles: ["Popup", "Two"]); items.append(("popup", pop))
    let pr = NSProgressIndicator(frame: NSRect(x: 40, y: 180, width: 300, height: 20)); pr.isIndeterminate = false; pr.doubleValue = 45; items.append(("progress", pr))
    let tf = NSTextField(frame: NSRect(x: 380, y: 175, width: 200, height: 24)); tf.placeholderString = "Text field"; items.append(("textfield", tf))
    let vs = NSSlider(value: 50, minValue: 0, maxValue: 100, target: nil, action: nil); vs.isVertical = true; vs.frame = NSRect(x: 640, y: 180, width: 30, height: 150); items.append(("slider_v", vs))
    for (_, c) in items { if c.frame.size == .zero || c is NSButton || c is NSSegmentedControl { (c as? NSControl)?.sizeToFit() }; v.addSubview(c) }
    win.contentView = v; if hidden { win.orderBack(nil) } else { win.orderFrontRegardless() }; win.setFrameOrigin(NSPoint(x: ox, y: 200)); self.iv = v.subviews.first as? NSImageView
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
      let scr = NSScreen.main!.frame.height
      var out: [String: [String: Double]] = [:]
      for (k, c) in items {
        let r = self.win.convertToScreen(c.convert(c.bounds, to: nil))
        out[k] = ["x": Double(r.minX), "y": Double(scr - r.maxY), "w": Double(r.width), "h": Double(r.height)]
      }
      let d = try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
      try! d.write(to: URL(fileURLWithPath: "ctl.json"))
      print("wid", self.win.windowNumber); fflush(stdout)
      Thread { self.poll() }.start()
    }
  }
  var down = false
  var evlog = ""
  func post(_ t: NSEvent.EventType, _ x: Double, _ y: Double) {
    let H = Double(self.win.contentView!.bounds.height)
    let p = NSPoint(x: x, y: H - y)
    let e = NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
      windowNumber: self.win.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: t == .leftMouseUp ? 0 : 1)!
    NSApp.postEvent(e, atStart: false); evlog += String(format: "%d %.1f %.1f %.5f\n", t.rawValue, x, y, e.timestamp)
  }
  func poll() {
    let fm = FileManager.default
    while true {
      if let txt = try? String(contentsOfFile: "cmd.txt", encoding: .utf8), !txt.isEmpty {
        try? fm.removeItem(atPath: "cmd.txt")
        for line in txt.split(separator: "\n") {
          let f = line.split(separator: " ").map(String.init); if f.isEmpty { continue }
          let a = f.dropFirst().compactMap { Double($0) }
          switch f[0] {
          case "front": DispatchQueue.main.sync { self.win.orderFrontRegardless() }
          case "back": DispatchQueue.main.sync { self.win.orderOut(nil) }
          case "down": down = true; post(.leftMouseDown, a[0], a[1])
          case "up": down = false; post(.leftMouseUp, a[0], a[1])
          case "move": post(down ? .leftMouseDragged : .mouseMoved, a[0], a[1])
          case "wait": usleep(useconds_t(a[0] * 1000))
          case "rec": startRec(Int(a[0]))
          case "bg": let path = f[1]; DispatchQueue.main.sync { self.iv?.image = NSImage(contentsOfFile: path); self.iv?.needsDisplay = true }
          case "shot": snap(f[1])
          case "stop": stopRec(f[1])
          default: break
          }
        }
        try? "done".write(toFile: "cmd_done.txt", atomically: true, encoding: .utf8)
      }
      usleep(5000)
    }
  }
}
let app = NSApplication.shared; app.setActivationPolicy(.regular); let d = App(); app.delegate = d; app.run()
