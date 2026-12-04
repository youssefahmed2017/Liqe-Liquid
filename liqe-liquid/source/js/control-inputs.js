import { KNOB, Knob, SLIDE, hideInput, knobEl } from './control-knob.js';
import { state } from './state.js';
import { ro } from './surfaces.js';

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
  var dragging = false, sx0 = 0, pos0 = 0, moved = false;
  function sync() {
    wrap.classList.toggle('is-on', input.checked);
    input.setAttribute('aria-checked', input.checked ? 'true' : 'false');
  }
  function slideTo(t) { from = pos; target = t; slideT = performance.now(); k.kick(); }
  k.onframe = function (now) {
    if (dragging) { k.x = pos * travel; return true; }
    if (pos !== target) {
      var tt = (now - slideT - SLIDE.delay) / 1000;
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
    wrap.setPointerCapture(e.pointerId); dragging = true; moved = false; sx0 = e.clientX; pos0 = pos;
    k.press(true);
  });
  wrap.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var dx = e.clientX - sx0; if (Math.abs(dx) > 3) moved = true;
    if (moved) { pos = Math.max(0, Math.min(1, pos0 + dx / travel)); k.kick(); }
  });
  function end(e, cancel) {
    if (!dragging) return; dragging = false;
    var next = moved ? pos > 0.5 : !input.checked;
    if (cancel) next = input.checked;
    if (next !== input.checked) {
      input.checked = next; sync();
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    slideTo(input.checked ? 1 : 0); k.press(false);
  }
  wrap.addEventListener('pointerup', function (e) { end(e, false); });
  wrap.addEventListener('pointercancel', function (e) { end(e, true); });
  input.addEventListener('keydown', function () { wrap.removeAttribute('data-mouse'); });
  input.addEventListener('blur', function () { wrap.removeAttribute('data-mouse'); });
  input.addEventListener('click', function (e) { if (e.detail !== 0) e.preventDefault(); });
  input.addEventListener('change', function () { sync(); if (!dragging) slideTo(input.checked ? 1 : 0); });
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
  function place() {
    var min = +input.min || 0, max = input.max === '' ? 100 : +input.max, v = (+input.value - min) / ((max - min) || 1);
    var W = wrap.clientWidth, kw = KNOB.sl.rest[0], x = v * (W - kw);
    k.x = x; fill.style.width = (x + kw / 2).toFixed(2) + 'px';
    k.paint();
  }
  input.addEventListener('input', place); input.addEventListener('change', place);
  input.addEventListener('pointerdown', function (e) { if (!input.disabled && e.button === 0) k.press(true); });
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
