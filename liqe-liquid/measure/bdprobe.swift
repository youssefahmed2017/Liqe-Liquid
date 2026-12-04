// Full-screen backdrop for measuring real macOS glass: shows the PNG named in ./show.txt,
// reloads when that file changes, and writes ./shown.txt once the new image is on screen.
import Cocoa
let dir = FileManager.default.currentDirectoryPath
class V: NSView { var img: NSImage?; override func draw(_ r: NSRect) { NSColor.black.setFill(); bounds.fill(); img?.draw(in: bounds) } }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let scr = NSScreen.main!.frame
let w = NSWindow(contentRect: scr, styleMask: .borderless, backing: .buffered, defer: false)
w.level = .floating
w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
w.ignoresMouseEvents = true
let v = V(frame: scr); w.contentView = v
w.orderFrontRegardless()
var last = ""
Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { _ in
  guard let s = try? String(contentsOfFile: dir + "/show.txt", encoding: .utf8) else { return }
  let p = s.trimmingCharacters(in: .whitespacesAndNewlines)
  if p == last || p.isEmpty { return }
  last = p; v.img = NSImage(contentsOfFile: p); v.display()
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { try? p.write(toFile: dir + "/shown.txt", atomically: true, encoding: .utf8) }
}
app.run()
