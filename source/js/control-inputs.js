import { KNOB, Knob, SLIDE, hideInput, knobEl } from './control-knob.js';
import { state } from './state.js';
import { ro } from './surfaces.js';

var DRAG_DELAY = 50;   // ms from the colour flip to the lens starting to slide (3 frames at 60 fps)
/* Slider lens motion, measured from a macOS 27 recording ("Screen Recording 2026-12-04 at 3.39.59 PM",
   60 fps, 2x, pointer visible), lens rim tracked frame by frame over two drags (125-700, 1110-1495):
   - FOLLOW: the lens and blue fill trail the pointer on a spring (fit w 22.4 / 23.0, z 0.77 / 0.82,
     rms 3.5-5.6 device px) and ease into the track ends without passing them.
   - SQUASH: the lens stretches along the track with its speed and bounces back past round when it
     brakes: width 51 px pressed, up to 58 px fast, down to 45 px after a stop, height doing the
     opposite (area kept). A spring on the width, driven by lens speed: w 16.7 rad/s, z 0.16,
     0.0035 pt of width per pt/s (joint fit rms 2.0 px). Clamped to the measured 45-58 px range. */
var FOLLOW = { w: 23, z: 0.8 };
var SQUASH = { w: 16.7, z: 0.16, c: 0.0035, lo: 45 / 51, hi: 58 / 51 };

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

/* Vertical slider (orient="vertical" or a vertical writing-mode): ctlprobe's NSSlider (isVertical, 28x120 pt),
   recorded at 60 fps, 2x, with measure/rec_slider.py beside the horizontal one, same posted presses:
   - knob 38x32 -> lens 52x44 device px in both, and press and release frame for frame the same, so it is the
     horizontal slider turned 90 degrees, filling from the bottom, on the same KNOB.sl tables;
   - FOLLOW / SQUASH are the horizontal fits, scored with the shipped w 23 z 0.8 on the same tracker, rms device px:
     slow drag (60 pt / 900 ms) vertical 4.9, 5.9 vs horizontal 4.9; drag from the track end 0.55-0.64 vs 0.52;
     quick drag (80 pt / 250 ms) 14.6-15.9 vs 15.6; flick (90 pt / 80 ms) 7.9-10.9 vs 16.3 (one run).
     The axes agree, so one spring serves both. Quick drags misfit on both axes and a free fit does no better
     (12 px), so that is a limit of the follow model itself, not of the vertical slider.
   shortcut: 3 vertical passes but 1 horizontal pass (the probe's horizontal slider stopped taking posted drags);
     re-record the horizontal side with rec_slider.py if the flick numbers matter. */
var KNOB_V = Object.assign({}, KNOB.sl, { rest: [KNOB.sl.rest[1], KNOB.sl.rest[0]], lens: [KNOB.sl.lens[1], KNOB.sl.lens[0]] });
function makeSlider(input) {
  if (input.__liqe) return input.__liqe;
  var vert = input.getAttribute('orient') === 'vertical' || /^vertical/.test(getComputedStyle(input).writingMode);
  var spec = vert ? KNOB_V : KNOB.sl, kl = vert ? spec.rest[1] : spec.rest[0];   // knob length along the track
  var wrap = document.createElement('span'); wrap.className = 'liqe-slider' + (vert ? ' liqe-slider--v' : '');
  input.parentNode.insertBefore(wrap, input);
  var track = document.createElement('span'); track.className = 'liqe-slider-track';
  var fill = document.createElement('span'); fill.className = 'liqe-slider-fill'; track.appendChild(fill);
  wrap.appendChild(track);
  if (input.list) {   // tick marks: a dot per <datalist> value; shortcut: read once, re-mount after changing min/max or the list
    var ticks = document.createElement('span'); ticks.className = 'liqe-slider-ticks'; ticks.setAttribute('aria-hidden', 'true');
    var lo = +input.min || 0, hi = input.max === '' ? 100 : +input.max;
    [].forEach.call(input.list.options, function (o) {
      var t = document.createElement('i'); t.style.setProperty('--v', Math.min(1, Math.max(0, (+o.value - lo) / ((hi - lo) || 1))));
      ticks.appendChild(t);
    });
    wrap.appendChild(ticks);
  }
  wrap.appendChild(input); hideInput(input);
  var k = new Knob(knobEl('sl'), spec); wrap.appendChild(k.el);
  // x: knob offset along the track from its start (left, or bottom when vertical)
  var x = null, xv = 0, d = 0, dv = 0, lastT = 0, live = false, lensW = KNOB.sl.lens[0];
  function paint() {
    var q = Math.min(SQUASH.hi, Math.max(SQUASH.lo, 1 + d / lensW));
    /* the fill ends at the lens centre, except at the value's ends: measured ("Screen Recording 2026-12-05 at
       12.42.24 PM", vertical NSSlider, 60 fps, 2x), at max the blue reaches the track end and at min it is gone,
       from the frame the value gets there, while the lens may still be travelling. Seen only through the glass. */
    var f = k.base >= k.end ? k.end + kl : k.base <= 0 ? 0 : x + kl / 2;
    if (vert) { k.y = k.end - x; k.squash = 1 / q; fill.style.height = f.toFixed(2) + 'px'; }
    else { k.x = x; k.squash = q; fill.style.width = f.toFixed(2) + 'px'; }
    k.paint();
  }
  function place() {
    var min = +input.min || 0, max = input.max === '' ? 100 : +input.max, v = (+input.value - min) / ((max - min) || 1);
    var L = vert ? wrap.clientHeight : wrap.clientWidth;
    k.base = v * (L - kl); k.end = L - kl;
    if (live && !state.calm && x !== null) k.kick();
    else { x = k.base; xv = d = dv = 0; paint(); }
  }
  k.onframe = function (now) {
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0; lastT = now;
    if (state.calm || !live) { x = k.base; xv = d = dv = 0; }
    else {
      var steps = 4, h = dt / steps;
      for (var i = 0; i < steps; i++) {
        var a = FOLLOW.w * FOLLOW.w * (k.base - x) - 2 * FOLLOW.z * FOLLOW.w * xv; xv += a * h; x += xv * h;
        if (x < 0 || x > k.end) { x = Math.max(0, Math.min(k.end, x)); xv = 0; }
        var e = SQUASH.w * SQUASH.w * (SQUASH.c * Math.abs(xv) - d) - 2 * SQUASH.z * SQUASH.w * dv; dv += e * h; d += dv * h;
      }
    }
    paint();
    var busy = live && (Math.abs(k.base - x) > 0.05 || Math.abs(xv) > 0.5 || Math.abs(d) > 0.05 || Math.abs(dv) > 0.5);
    if (!busy && !k.down) { live = false; x = k.base; xv = d = dv = 0; lastT = 0; paint(); }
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
