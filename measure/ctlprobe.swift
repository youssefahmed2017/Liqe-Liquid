import Cocoa
import ScreenCaptureKit
import CoreMedia
// Native controls on a backdrop image, for measuring Liquid Glass controls.
// Holds every macOS 27 control, glass or not, plus glass views, a compose box and a glass toolbar.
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
class App: NSObject, NSApplicationDelegate, NSTableViewDataSource, NSToolbarDelegate {
  let rec = Rec()
  // crop: optional [x, y, w, h] in screen points, top-left origin (as ctl.json gives them): records only that rect at 2x
  func startRec(_ n: Int, _ crop: [Double] = []) {
    rec.frames = []; rec.want = n; evlog = ""
    let sem = DispatchSemaphore(value: 0)
    SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: false) { c, e in
      guard let w = c?.windows.first(where: { $0.windowID == CGWindowID(self.win.windowNumber) }) else { print("no window", e as Any); sem.signal(); return }
      let f = SCContentFilter(desktopIndependentWindow: w); let cfg = SCStreamConfiguration()
      cfg.width = Int(w.frame.width * 2); cfg.height = Int(w.frame.height * 2)
      if crop.count == 4 {   // sourceRect is in window points from the window's top-left; SCWindow.frame is top-left screen points
        cfg.sourceRect = CGRect(x: crop[0] - w.frame.minX, y: crop[1] - w.frame.minY, width: crop[2], height: crop[3])
        cfg.width = Int(crop[2] * 2); cfg.height = Int(crop[3] * 2)
      }
      cfg.minimumFrameInterval = CMTime(value: 1, timescale: 120)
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
  var items: [(String, NSView)] = []
  func numberOfRows(in t: NSTableView) -> Int { 4 }
  func tableView(_ t: NSTableView, objectValueFor c: NSTableColumn?, row: Int) -> Any? { "Row \(row + 1)" }
  @objc func flipAppearance() {
    let dark = NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
    let ap = NSAppearance(named: dark ? .aqua : .darkAqua)!; NSApp.appearance = ap
    // the window colour is a layer colour, resolved once: resolve it again in the new appearance (skipped over a backdrop image)
    if iv == nil { ap.performAsCurrentDrawingAppearance { self.win.contentView?.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor } }
  }
  func sym(_ n: String) -> NSImage { NSImage(systemSymbolName: n, accessibilityDescription: n)! }
  func btn(_ k: String, _ t: String, _ f: (NSButton) -> Void) { let b = NSButton(title: t, target: nil, action: nil); f(b); b.sizeToFit(); add(k, b) }
  func add(_ k: String, _ c: NSView, _ size: NSSize? = nil) { if let s = size { c.setFrameSize(s) } else if c.frame.size == .zero { (c as? NSControl)?.sizeToFit() }; items.append((k, c)) }
  func applicationDidFinishLaunching(_ n: Notification) {
    let W: CGFloat = 1240
    // every macOS 27 control, glass or not, laid out left to right in rows
    add("switch_off", NSSwitch()); let swOn = NSSwitch(); swOn.state = .on; add("switch_on", swOn)
    for (k, s) in [("switch_small", NSControl.ControlSize.small), ("switch_mini", .mini), ("switch_large", .large)] { let w = NSSwitch(); w.controlSize = s; add(k, w) }
    func slider(_ k: String, _ v: Double, _ f: (NSSlider) -> Void = { _ in }) { let s = NSSlider(value: v, minValue: 0, maxValue: 100, target: nil, action: nil); f(s); add(k, s, s.sliderType == .circular || s.isVertical ? nil : NSSize(width: 240, height: 28)) }
    slider("slider", 40); slider("slider_ticks", 60) { $0.numberOfTickMarks = 11 }; slider("slider_small", 30) { $0.controlSize = .small }
    slider("slider_v", 50) { $0.isVertical = true; $0.setFrameSize(NSSize(width: 28, height: 120)) }
    slider("slider_v_ticks", 50) { $0.isVertical = true; $0.numberOfTickMarks = 11; $0.setFrameSize(NSSize(width: 28, height: 120)) }; slider("slider_circular", 25) { $0.sliderType = .circular }
    add("check_off", NSButton(checkboxWithTitle: "Checkbox", target: nil, action: nil))
    let c1 = NSButton(checkboxWithTitle: "Checked", target: nil, action: nil); c1.state = .on; add("check_on", c1)
    let c2 = NSButton(checkboxWithTitle: "Mixed", target: nil, action: nil); c2.allowsMixedState = true; c2.state = .mixed; add("check_mixed", c2)
    let r1 = NSButton(radioButtonWithTitle: "Radio", target: nil, action: nil); r1.state = .on; add("radio_on", r1)
    add("radio_off", NSButton(radioButtonWithTitle: "Radio", target: nil, action: nil))
    func seg(_ k: String, _ f: (NSSegmentedControl) -> Void) { let s = NSSegmentedControl(labels: ["One", "Two", "Three", "Four"], trackingMode: .selectOne, target: nil, action: nil); s.selectedSegment = 1; f(s); add(k, s) }
    seg("segmented") { _ in }; seg("segmented_capsule") { $0.borderShape = .capsule }; seg("segmented_separated") { $0.segmentStyle = .separated }
    seg("segmented_multi") { $0.trackingMode = .selectAny; $0.setSelected(true, forSegment: 2) }
    let si = NSSegmentedControl(images: [sym("list.bullet"), sym("square.grid.2x2"), sym("rectangle.grid.1x2")], trackingMode: .selectOne, target: nil, action: nil); si.selectedSegment = 0; add("segmented_icons", si)
    btn("push", "Push") { $0.bezelStyle = .push }; btn("push_default", "Default") { $0.bezelStyle = .push; $0.keyEquivalent = "\r" }
    btn("push_destructive", "Delete") { $0.bezelStyle = .push; $0.hasDestructiveAction = true }; btn("push_tinted", "Tinted") { $0.bezelStyle = .push; $0.bezelColor = .systemGreen }
    btn("push_small", "Small") { $0.controlSize = .small }; btn("push_large", "Large") { $0.controlSize = .large }; btn("push_disabled", "Disabled") { $0.isEnabled = false }
    btn("glass", "Glass") { $0.bezelStyle = .glass }; btn("glass_prominent", "Prominent") { $0.bezelStyle = .glass; $0.tintProminence = .primary }
    btn("glass_capsule", "Capsule") { $0.bezelStyle = .glass; $0.borderShape = .capsule }
    btn("glass_circle", "") { $0.bezelStyle = .glass; $0.borderShape = .circle; $0.image = self.sym("plus"); $0.imagePosition = .imageOnly }
    btn("circular", "") { $0.bezelStyle = .circular; $0.image = self.sym("star"); $0.imagePosition = .imageOnly }
    btn("help", "") { $0.bezelStyle = .helpButton }; btn("push_disclosure", "") { $0.bezelStyle = .pushDisclosure; $0.setButtonType(.pushOnPushOff) }
    btn("disclosure", "") { $0.bezelStyle = .disclosure; $0.setButtonType(.pushOnPushOff) }
    btn("toolbar", "Toolbar") { $0.bezelStyle = .toolbar }; btn("accessory_action", "Action") { $0.bezelStyle = .accessoryBarAction }
    btn("accessory_bar", "Bar") { $0.bezelStyle = .accessoryBar; $0.setButtonType(.pushOnPushOff) }; btn("badge", "Badge") { $0.bezelStyle = .badge }
    btn("small_square", "") { $0.bezelStyle = .smallSquare; $0.image = self.sym("minus") }; btn("flexible", "Flexible\nPush") { $0.bezelStyle = .flexiblePush }
    btn("borderless", "") { $0.isBordered = false; $0.image = self.sym("gearshape"); $0.imagePosition = .imageOnly }
    let pop = NSPopUpButton(); pop.addItems(withTitles: ["Popup", "Two"]); add("popup", pop)
    let pull = NSPopUpButton(frame: .zero, pullsDown: true); pull.addItems(withTitles: ["Pull-down", "One", "Two"]); add("pulldown", pull)
    let combo = NSComboBox(); combo.addItems(withObjectValues: ["Combo", "Two"]); combo.stringValue = "Combo"; add("combobox", combo, NSSize(width: 130, height: 26))
    add("stepper", NSStepper()); let st2 = NSStepper(); st2.controlSize = .small; add("stepper_small", st2)
    func field(_ k: String, _ f: NSTextField, _ ph: String, _ w: CGFloat = 160) { f.placeholderString = ph; add(k, f, NSSize(width: w, height: 24)) }
    field("textfield", NSTextField(), "Text field"); let rf = NSTextField(); rf.bezelStyle = .roundedBezel; field("textfield_rounded", rf, "Rounded")
    field("search", NSSearchField(), "Search"); field("secure", NSSecureTextField(), "Password"); let tk = NSTokenField(); tk.objectValue = ["Token", "Field"]; field("token", tk, "", 180)
    add("label", NSTextField(labelWithString: "Label"))
    let tvs = NSTextView.scrollableTextView(); (tvs.documentView as? NSTextView)?.string = "Text view\nin a scroll view"; add("textview", tvs, NSSize(width: 180, height: 60))
    let d1 = NSDatePicker(); d1.datePickerStyle = .textFieldAndStepper; d1.dateValue = Date(); add("date_text", d1)
    let d2 = NSDatePicker(); d2.datePickerStyle = .clockAndCalendar; d2.dateValue = Date(); add("date_graphical", d2)
    add("colorwell", NSColorWell(style: .default), NSSize(width: 44, height: 24)); add("colorwell_minimal", NSColorWell(style: .minimal), NSSize(width: 44, height: 24))
    add("colorwell_expanded", NSColorWell(style: .expanded), NSSize(width: 64, height: 24))
    let pr = NSProgressIndicator(); pr.isIndeterminate = false; pr.doubleValue = 45; add("progress", pr, NSSize(width: 200, height: 20))
    let pi = NSProgressIndicator(); pi.isIndeterminate = true; pi.startAnimation(nil); add("progress_indeterminate", pi, NSSize(width: 200, height: 20))
    let sp = NSProgressIndicator(); sp.style = .spinning; sp.startAnimation(nil); add("spinner", sp, NSSize(width: 32, height: 32))
    let sps = NSProgressIndicator(); sps.style = .spinning; sps.controlSize = .small; sps.startAnimation(nil); add("spinner_small", sps, NSSize(width: 16, height: 16))
    for (k, s, v) in [("level_continuous", NSLevelIndicator.Style.continuousCapacity, 6.0), ("level_discrete", .discreteCapacity, 6), ("level_rating", .rating, 3), ("level_relevancy", .relevancy, 7)] {
      let l = NSLevelIndicator(); l.levelIndicatorStyle = s; l.maxValue = s == .rating ? 5 : 10; l.doubleValue = v; l.warningValue = 8; l.criticalValue = 9; add(k, l, NSSize(width: s == .rating ? 80 : 140, height: 18)) }
    let path = NSPathControl(); path.url = URL(fileURLWithPath: NSHomeDirectory() + "/Desktop"); add("pathcontrol", path, NSSize(width: 200, height: 24))
    let well = NSImageView(); well.imageFrameStyle = .grayBezel; well.isEditable = true; well.image = sym("photo"); add("imagewell", well, NSSize(width: 60, height: 60))
    let box = NSBox(); box.title = "Box"; add("box", box, NSSize(width: 140, height: 70))
    let tabs = NSTabView(); for t in ["Tab One", "Tab Two"] { let i = NSTabViewItem(identifier: t); i.label = t; tabs.addTabViewItem(i) }; add("tabview", tabs, NSSize(width: 220, height: 90))
    let table = NSTableView(); let col = NSTableColumn(identifier: .init("c")); col.title = "Table"; col.width = 150; table.addTableColumn(col); table.dataSource = self
    let tsv = NSScrollView(); tsv.documentView = table; tsv.hasVerticalScroller = true; add("table", tsv, NSSize(width: 170, height: 100))
    // glass surfaces: plain, clear, a merging container, and a compose ("send") box
    func glass(_ k: String, _ style: NSGlassEffectView.Style, _ text: String) { let g = NSGlassEffectView(); g.style = style; g.cornerRadius = 18; g.contentView = NSTextField(labelWithString: text); add(k, g, NSSize(width: 120, height: 44)) }
    glass("glass_view", .regular, "  Glass view"); glass("glass_clear", .clear, "  Clear glass")
    let gc = NSGlassEffectContainerView(); gc.spacing = 12; let gcv = NSView(frame: NSRect(x: 0, y: 0, width: 120, height: 44))
    for i in 0..<2 { let b = NSButton(title: "", target: nil, action: nil); b.bezelStyle = .glass; b.borderShape = .circle; b.image = sym(i == 0 ? "play.fill" : "forward.fill"); b.imagePosition = .imageOnly; b.frame = NSRect(x: 8 + CGFloat(i) * 46, y: 2, width: 40, height: 40); gcv.addSubview(b) }
    gc.contentView = gcv; add("glass_container", gc, NSSize(width: 120, height: 44))
    let send = NSGlassEffectView(); send.cornerRadius = 18; let sv = NSView(frame: NSRect(x: 0, y: 0, width: 300, height: 36))
    let msg = NSTextField(frame: NSRect(x: 14, y: 8, width: 240, height: 20)); msg.isBordered = false; msg.drawsBackground = false; msg.focusRingType = .none; msg.placeholderString = "Message"; sv.addSubview(msg)
    let sb = NSButton(title: "", target: nil, action: nil); sb.bezelStyle = .glass; sb.borderShape = .circle; sb.tintProminence = .primary; sb.image = sym("arrow.up"); sb.imagePosition = .imageOnly; sb.frame = NSRect(x: 266, y: 4, width: 28, height: 28); sv.addSubview(sb)
    send.contentView = sv; add("sendbox", send, NSSize(width: 300, height: 36))
    // flow layout, top-down
    // last, so the other controls keep their places: flips the whole app between light and dark for recording both
    let ap = NSButton(title: "Light / Dark", target: self, action: #selector(flipAppearance)); ap.bezelStyle = .push; ap.sizeToFit(); add("appearance", ap)
    var x: CGFloat = 20, y: CGFloat = 16, rowH: CGFloat = 0; var top: [CGFloat] = []
    for (_, c) in items {
      if x + c.frame.width > W - 20 { x = 20; y += rowH + 14; rowH = 0 }
      top.append(y); c.setFrameOrigin(NSPoint(x: x, y: 0)); x += c.frame.width + 18; rowH = max(rowH, c.frame.height)
    }
    let H = y + rowH + 16
    for (i, (_, c)) in items.enumerated() { c.setFrameOrigin(NSPoint(x: c.frame.minX, y: H - top[i] - c.frame.height)) }
    let ox = Double(ProcessInfo.processInfo.environment["CTL_X"] ?? "20") ?? 20
    let titled = ProcessInfo.processInfo.environment["CTL_X"] == nil
    win = NSWindow(contentRect: NSRect(x: ox, y: 40, width: W, height: H), styleMask: titled ? [.titled, .closable] : [.borderless], backing: .buffered, defer: false)
    win.title = "ctlprobe"; win.isMovable = false; let hidden = ProcessInfo.processInfo.environment["CTL_BACK"] != nil
    if titled { let tb = NSToolbar(identifier: "ctl"); tb.delegate = self; tb.displayMode = .iconOnly; win.toolbar = tb }
    win.level = hidden ? .normal : .floating; win.collectionBehavior = hidden ? [] : [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]; win.hidesOnDeactivate = false
    let v = NSView(frame: NSRect(x: 0, y: 0, width: W, height: H)); v.wantsLayer = true
    let args = CommandLine.arguments
    if args.count > 1, args[1] != "-", let img = NSImage(contentsOfFile: args[1]) {
      let iv = NSImageView(frame: v.bounds); iv.image = img; iv.imageScaling = .scaleAxesIndependently; v.addSubview(iv)
    } else { v.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor }
    for (_, c) in items { v.addSubview(c) }
    win.contentView = v; if hidden { win.orderBack(nil) } else { win.orderFrontRegardless() }; win.setFrameOrigin(NSPoint(x: ox, y: 40)); self.iv = v.subviews.first as? NSImageView
    let items = self.items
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
  // window toolbar (glass in macOS 27): two buttons, a flexible space and a search item
  let tbIDs: [NSToolbarItem.Identifier] = [.init("back"), .init("share"), .flexibleSpace, .init("search")]
  func toolbarDefaultItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { tbIDs }
  func toolbarAllowedItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { tbIDs }
  func toolbar(_ t: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier, willBeInsertedIntoToolbar f: Bool) -> NSToolbarItem? {
    if id.rawValue == "search" { return NSSearchToolbarItem(itemIdentifier: id) }
    let i = NSToolbarItem(itemIdentifier: id); i.image = sym(id.rawValue == "back" ? "chevron.left" : "square.and.arrow.up"); i.label = id.rawValue; return i
  }
  var down = false
  var evlog = ""
  func post(_ t: NSEvent.EventType, _ x: Double, _ y: Double) {
    let H = Double(self.win.contentView!.bounds.height)
    let p = NSPoint(x: x, y: H - y)
    let e = NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
      windowNumber: self.win.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: t == .leftMouseUp ? 0 : 1)!
    NSApp.postEvent(e, atStart: false)
    let sp = DispatchQueue.main.sync { self.win.convertPoint(toScreen: p) }, sh = Double(NSScreen.main!.frame.height)   // also log screen points, top-left
    evlog += String(format: "%d %.1f %.1f %.5f %.1f %.1f\n", t.rawValue, x, y, e.timestamp, sp.x, sh - sp.y)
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
          case "front": DispatchQueue.main.sync { NSApp.activate(); self.win.makeKeyAndOrderFront(nil) }   // active: glass and accents draw in full colour
          case "back": DispatchQueue.main.sync { self.win.orderOut(nil) }
          case "down": down = true; post(.leftMouseDown, a[0], a[1])
          case "up": down = false; post(.leftMouseUp, a[0], a[1])
          case "move": post(down ? .leftMouseDragged : .mouseMoved, a[0], a[1])
          case "wait": usleep(useconds_t(a[0] * 1000))
          case "rec": startRec(Int(a[0]), Array(a.dropFirst()))
          case "bg": let path = f[1]; DispatchQueue.main.sync { self.iv?.image = NSImage(contentsOfFile: path); self.iv?.needsDisplay = true }
          case "shot": snap(f[1])
          case "stop": stopRec(f[1])
          case "log": try? evlog.write(toFile: f[1], atomically: true, encoding: .utf8); evlog = ""   // event log alone, for an outside recorder
          default: break
          }
        }
        try? "done".write(toFile: "cmd_done.txt", atomically: true, encoding: .utf8)
      }
      usleep(5000)
    }
  }
}
let app = NSApplication.shared; app.setActivationPolicy(.regular)
if let a = ProcessInfo.processInfo.environment["CTL_APPEARANCE"] { app.appearance = NSAppearance(named: a == "light" ? .aqua : .darkAqua) }   // CTL_APPEARANCE=light|dark
let d = App(); app.delegate = d; app.run()
