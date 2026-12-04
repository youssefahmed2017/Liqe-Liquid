import { KNOB, Knob, SLIDE, hideInput, knobEl } from './control-knob.js';
import { state } from './state.js';
import { ro } from './surfaces.js';

var DRAG_DELAY = 50;   // ms from the colour flip to the lens starting to slide (3 frames at 60 fps)
/* Slider follow (measured, macOS 27, "Screen Recording 2026-12-04 at 3.39.59 PM", 60 fps, pointer
   visible): the lens and the blue fill trail the pointer on a spring and glide in when it stops; the
   gap reaches ~30pt on fast drags. Fit of lens centre to pointer over two drags (rms 2-3pt):
   w 26 rad/s, z 0.85 (about 0.7% overshoot). At the track ends the lens eases into its stop. */
var FOLLOW = { w: 26, z: 0.85 };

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
  var x = null, xv = 0, lastT = 0, live = false;
  function paint() { k.x = x; fill.style.width = (x + KNOB.sl.rest[0] / 2).toFixed(2) + 'px'; k.paint(); }
  function place() {
    var min = +input.min || 0, max = input.max === '' ? 100 : +input.max, v = (+input.value - min) / ((max - min) || 1);
    var W = wrap.clientWidth, kw = KNOB.sl.rest[0];
    k.base = v * (W - kw);
    if (live && !state.calm && x !== null) k.kick();
    else { x = k.base; xv = 0; paint(); }
  }
  k.onframe = function (now) {
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0; lastT = now;
    if (state.calm || !live) { x = k.base; xv = 0; }
    else {
      var steps = 4, h = dt / steps;
      for (var i = 0; i < steps; i++) { var a = FOLLOW.w * FOLLOW.w * (k.base - x) - 2 * FOLLOW.z * FOLLOW.w * xv; xv += a * h; x += xv * h; }
    }
    paint();
    var busy = live && (Math.abs(k.base - x) > 0.05 || Math.abs(xv) > 0.5);
    if (!busy && !k.down) { live = false; x = k.base; xv = 0; lastT = 0; paint(); }
    return busy || k.down;
  };
  input.addEventListener('input', place); input.addEventListener('change', place);
  input.addEventListener('pointerdown', function (e) { if (!input.disabled && e.button === 0) { live = true; lastT = 0; k.press(true); } });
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
