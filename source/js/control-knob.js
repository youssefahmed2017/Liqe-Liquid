import { state } from './state.js';
import { mount } from './surfaces.js';

/* ---------------------------------------------------------------------------------------------
   Controls, measured on macOS 27 (native NSSwitch / NSSlider recorded at 60 fps, lossless).
   Only the switch and slider knobs are glass: at rest they are opaque white; pressed, the white
   fades out while the knob swells into a thick-glass lens that bends the track under it.
   Checkbox, radio, segmented, push and progress are flat on macOS and live in liqe.css.
   Tables are per 60 fps frame from the mouse event.
   ------------------------------------------------------------------------------------------- */
var KNOB = {
  // white face amount while pressing / after release, and lens growth (0 = rest size, 1 = lens)
  sw: { rest: [32, 20], lens: [52, 33], travel: 18,
    pressW: [1, 1, 1, 0.99, 0.94, 0.85, 0.73, 0.60, 0.45, 0.31, 0.19, 0.10, 0.04, 0],
    pressG: [0, 0, 0, 0, 0, 0, 0.1, 0.22, 0.44, 0.56, 0.78, 0.89, 1],
    relW: [0, 0, 0, 0, 0.07, 0.13, 0.22, 0.31, 0.41, 0.51, 0.61, 0.69, 0.77, 0.84, 0.89, 0.94, 0.97, 1],
    relG: [1, 1, 1, 1, 0.89, 0.85, 0.67, 0.56, 0.44, 0.33, 0.22, 0.11, 0] },
  sl: { rest: [20, 16], lens: [26, 21.5],
    pressW: [1, 0.97, 0.9, 0.68, 0.51, 0.32, 0.19, 0.10, 0.06, 0.03, 0.01, 0],
    pressG: [0, 0.08, 0.17, 0.33, 0.5, 0.67, 0.83, 0.88, 0.94, 1],
    relW: [0, 0, 0, 0.02, 0.13, 0.30, 0.48, 0.66, 0.78, 0.89, 0.96, 1],
    relG: [1, 1, 1, 1, 0.83, 0.67, 0.5, 0.33, 0.17, 0.1, 0] }
};
// a released switch knob slides to its side on a spring (fit to two recordings, rms 1.9 dev px)
var SLIDE = { w: 11.5, z: 0.69, delay: 17 };
// Liqe's own rule for the controls it turns to glass (checkbox, radio; not measured): a press
// shorter than this is a click and changes the value without lifting anything, like macOS tabs.
var HOLD = 200;
function tab(t, ms) { var f = Math.max(0, ms) * 0.06, i = Math.floor(f); return i >= t.length - 1 ? t[t.length - 1] : t[i] + (t[i + 1] - t[i]) * (f - i); }
// where on a table a value sits, so an interrupted press or release carries on from where it is
function tabFind(t, v) {
  var rising = t[t.length - 1] > t[0];
  for (var i = 0; i < t.length - 1; i++) {
    var a = t[i], b = t[i + 1];
    if (rising ? (v >= a && v <= b) : (v <= a && v >= b)) return (i + (b === a ? 0 : (v - a) / (b - a))) / 0.06;
  }
  return rising ? (v <= t[0] ? 0 : (t.length - 1) / 0.06) : (v >= t[0] ? 0 : (t.length - 1) / 0.06);
}
function knobEl(kind) {
  var k = document.createElement('span'); k.className = 'liqe-knob liqe-knob--' + kind; k.setAttribute('aria-hidden', 'true');
  var g = document.createElement('span'); g.className = 'liqe-knob-glass';
  var f = document.createElement('span'); f.className = 'liqe-knob-face';
  k.appendChild(g); k.appendChild(f);
  return k;
}
// press state machine shared by both knobs: g = lens amount, w = white face amount
function Knob(el, spec) {
  this.el = el; this.spec = spec; this.glass = el.firstChild; this.face = el.lastChild;
  this.g = 0; this.w = 1; this.down = false; this.t0 = 0; this.offG = 0; this.offW = 0; this.raf = 0; this.mounted = false;
  this.x = 0; this.y = 0; this.squash = 1; this.onframe = null;
}
Knob.prototype.press = function (on) {
  if (on === this.down) return;
  this.down = on; var sp = this.spec;
  this.t0 = performance.now();
  this.offW = tabFind(on ? sp.pressW : sp.relW, this.w);
  this.offG = tabFind(on ? sp.pressG : sp.relG, this.g);
  if (on && !this.mounted && !state.calm) {
    this.glass.classList.add('liqe'); this.glass.setAttribute('data-meniscus', 'knob'); this.glass.setAttribute('data-guard', 'none');
    mount(this.glass); this.mounted = true;
  }
  this.kick();
};
Knob.prototype.kick = function () { var me = this; if (!this.raf) this.raf = requestAnimationFrame(function f(now) { me.raf = 0; me.frame(now); }); };
Knob.prototype.frame = function (now) {
  var sp = this.spec, ms = now - this.t0;
  if (state.calm) { this.w = this.down ? 0.2 : 1; this.g = 0; }
  else {
    this.w = tab(this.down ? sp.pressW : sp.relW, ms + this.offW);
    this.g = tab(this.down ? sp.pressG : sp.relG, ms + this.offG);
  }
  var busy = this.onframe ? this.onframe(now) : false;
  this.paint();
  var settled = this.down ? (this.g >= 1 && this.w <= 0) : (this.g <= 0 && this.w >= 1);
  if (!settled || busy) this.kick();
  else if (!this.down && this.mounted) {
    window.Liqe.unmount(this.glass); this.glass.className = 'liqe-knob-glass'; this.glass.removeAttribute('style'); this.mounted = false;
  }
};
Knob.prototype.paint = function () {
  var sp = this.spec, g = this.g;
  var sx = (sp.rest[0] + (sp.lens[0] - sp.rest[0]) * g) / sp.lens[0], sy = (sp.rest[1] + (sp.lens[1] - sp.rest[1]) * g) / sp.lens[1];
  sx *= this.squash; sy /= this.squash;   // squash keeps the lens area
  this.el.style.transform = 'translate(' + this.x.toFixed(2) + 'px,' + this.y.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
  this.face.style.opacity = this.w.toFixed(3);
  var host = this.el.parentNode || this.el;
  host.style.setProperty('--liqe-press', (1 - this.w).toFixed(3));
  host.style.setProperty('--liqe-lens', g.toFixed(3));
};

function hideInput(input) { input.classList.add('liqe-ctl-input'); }

export { HOLD, KNOB, Knob, SLIDE, hideInput, knobEl };
