import { KNOB, Knob, SLIDE, hideInput, knobEl } from './control-knob.js';
import { state } from './state.js';
import { ro } from './surfaces.js';

var DRAG_DELAY = 50;   // ms from the colour flip to the lens starting to slide (3 frames at 60 fps)
/* Slider settle bounce (measured, macOS 27, fast drag released mid-track): the lens tracks the pointer
   1:1, and when the pointer stops it carries on ~2pt the way it was going and eases back over ~0.5 s.
   Modelled as an offset spring kicked by changes in knob velocity (fit rms 0.9 device px). */
var SETTLE = { w: 5.5, z: 0.55, c: 0.035 };

function makeSwitch(input) {
  if (input.__liqe) return input.__liqe;
  var small = input.classList.contains('liqe-switch--small') || input.getAttribute('data-size') === 'small';
  var wrap = document.createElement('span'); wrap.className = 'liqe-switch' + (small ? ' liqe-switch--small' : '');
  input.parentNode.insertBefore(wrap, input);
  var track = document.createElement('span'); track.className = 'liqe-switch-track';
  wrap.appendChild(input); wrap.appendChild(track);
  hideInput(input); input.setAttribute('role', 'switch');
  var spec = KNOB.sw;
  if (small) spec = { rest: [26, 16], lens: [42, 26.5], travel: 14, pressW: spec.pressW, pressG: spec.pressG, relW: spec.relW, relG: spec.relG };
  var k = new Knob(knobEl('sw'), spec); wrap.appendChild(k.el);
  var travel = spec.travel, pos = input.checked ? 1 : 0, vel = 0, target = pos, slideT = 0, from = pos;
  var dragging = false, sx0 = 0, moved = false, side = null, delay = SLIDE.delay;
  function sync() {
    wrap.classList.toggle('is-on', side === null ? input.checked : side);
    input.setAttribute('aria-checked', input.checked ? 'true' : 'false');
  }
  function slideTo(t, d) { from = pos; target = t; slideT = performance.now(); delay = d == null ? SLIDE.delay : d; k.kick(); }
  k.onframe = function (now) {
    if (pos !== target) {
      var tt = (now - slideT - delay) / 1000;
      if (state.calm) { pos = target; }
      else if (tt > 0) {
        var w = SLIDE.w, z = SLIDE.z, wd = w * Math.sqrt(1 - z * z);
        var e = 1 - Math.exp(-z * w * tt) * (Math.cos(wd * tt) + z * w / wd * Math.sin(wd * tt));
        pos = from + (target - from) * e;
        if (tt > 1.2) pos = target;
      }
    }
    k.x = pos * travel;
    return pos !== target;
  };
  wrap.addEventListener('pointerdown', function (e) {
    if (input.disabled || e.button !== 0) return;
    e.preventDefault(); wrap.setAttribute('data-mouse', ''); input.focus({ preventScroll: true, focusVisible: false });
    wrap.setPointerCapture(e.pointerId); dragging = true; moved = false; sx0 = e.clientX; side = null;
    k.press(true);
  });
  /* Dragging (measured, macOS 27): the knob does not follow the pointer. The track colour flips the
     frame the pointer crosses the track's midpoint, and DRAG_DELAY later the lens slides to that end
     on the release spring (overshoots ~5%, the micro-bounce), the colour under the lens flipping too. */
  wrap.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    if (Math.abs(e.clientX - sx0) > 3) moved = true;
    if (!moved) return;
    var r = wrap.getBoundingClientRect(), on = e.clientX > r.left + r.width / 2;
    if (side === null) side = input.checked;
    if (on !== side) { side = on; sync(); slideTo(on ? 1 : 0, DRAG_DELAY); }
  });
  function end(e, cancel) {
    if (!dragging) return; dragging = false;
    var next = moved && side !== null ? side : !input.checked;
    side = null;
    if (cancel) next = input.checked;
    if (next !== input.checked) {
      input.checked = next; sync();
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    sync();
    if ((input.checked ? 1 : 0) !== target) slideTo(input.checked ? 1 : 0);
    k.press(false);
  }
  wrap.addEventListener('pointerup', function (e) { end(e, false); });
  wrap.addEventListener('pointercancel', function (e) { end(e, true); });
  input.addEventListener('keydown', function () { wrap.removeAttribute('data-mouse'); });
  input.addEventListener('blur', function () { wrap.removeAttribute('data-mouse'); });
  input.addEventListener('click', function (e) { if (e.detail !== 0) e.preventDefault(); });
  input.addEventListener('change', function () { sync(); if (!dragging && (input.checked ? 1 : 0) !== target) slideTo(input.checked ? 1 : 0); });
  sync(); k.x = pos * travel; k.paint();
  input.__liqe = { wrap: wrap, knob: k };
  return input.__liqe;
}

function makeSlider(input) {
  if (input.__liqe) return input.__liqe;
  var wrap = document.createElement('span'); wrap.className = 'liqe-slider';
  input.parentNode.insertBefore(wrap, input);
  var track = document.createElement('span'); track.className = 'liqe-slider-track';
  var fill = document.createElement('span'); fill.className = 'liqe-slider-fill'; track.appendChild(fill);
  wrap.appendChild(track); wrap.appendChild(input); hideInput(input);
  var k = new Knob(knobEl('sl'), KNOB.sl); wrap.appendChild(k.el);
  var vx = 0, b = 0, bv = 0, lastX = null, lastT = 0, live = false;
  function place() {
    var min = +input.min || 0, max = input.max === '' ? 100 : +input.max, v = (+input.value - min) / ((max - min) || 1);
    var W = wrap.clientWidth, kw = KNOB.sl.rest[0], x = v * (W - kw);
    k.base = x; fill.style.width = (x + kw / 2).toFixed(2) + 'px';
    k.x = x + b; k.paint();
    if (live) k.kick();
  }
  k.onframe = function (now) {
    var x = k.base, dt = lastX === null ? 0 : Math.min(0.05, (now - lastT) / 1000);
    if (state.calm || !dt) { b = bv = 0; vx = 0; }
    else {
      var v = (x - lastX) / dt, pv = vx;
      vx += (v - vx) * Math.min(1, dt * 30);      // pointer events are coarser than frames
      if (live) bv -= SETTLE.c * (vx - pv);        // a stop (velocity lost) throws the lens on
      var steps = 4, h = dt / steps;
      for (var i = 0; i < steps; i++) { var a = -SETTLE.w * SETTLE.w * b - 2 * SETTLE.z * SETTLE.w * bv; bv += a * h; b += bv * h; }
    }
    lastX = x; lastT = now;
    k.x = x + b;
    var busy = live && (Math.abs(b) > 0.05 || Math.abs(bv) > 0.5 || Math.abs(vx) > 1);
    if (!busy && !k.down) { live = false; b = bv = 0; lastX = null; }
    return busy || k.down;
  };
  input.addEventListener('input', place); input.addEventListener('change', place);
  input.addEventListener('pointerdown', function (e) { if (!input.disabled && e.button === 0) { live = true; lastX = null; k.press(true); } });
  function up() { k.press(false); }
  input.addEventListener('pointerup', up); input.addEventListener('pointercancel', up); input.addEventListener('lostpointercapture', up);
  if (ro) new ResizeObserver(place).observe(wrap);
  place();
  input.__liqe = { wrap: wrap, knob: k, place: place };
  return input.__liqe;
}

/* Checkbox (invented: macOS 27 only tints it for one frame). The box is the knob: pressing lifts it
   into a glass lens 16 -> 22 px on the slider's measured press curve, the fill fades to clear glass and
   a tick already there stays, magnified. On release the lens lands on the slider's release curve while
   the new value is revealed: blue spreads from the centre and the tick draws short stroke then long
   stroke, finishing as the box lands; turning off un-draws the tick and drains the blue. */

export { makeSlider, makeSwitch };
