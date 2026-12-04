import { KNOB, Knob, SLIDE } from './control-knob.js';
import { state } from './state.js';
import { ro } from './surfaces.js';

var SEG = { padX: 4, padY: 3, pressW: KNOB.sl.pressW, pressG: KNOB.sl.pressG, relW: KNOB.sl.relW, relG: KNOB.sl.relG, tint: 0.3, stretch: 3000 };
function makeSegmented(box) {
  if (box.__liqe) return box.__liqe;
  var labels = [].slice.call(box.querySelectorAll(':scope > label'));
  var inputs = labels.map(function (l) { return l.querySelector('input'); });
  var spans = labels.map(function (l) { return l.querySelector('span'); });
  if (!labels.length) return null;
  box.classList.add('is-glass');
  var face = document.createElement('span'); face.className = 'liqe-seg-face'; face.setAttribute('aria-hidden', 'true');
  var el = document.createElement('span'); el.className = 'liqe-knob liqe-knob--seg'; el.setAttribute('aria-hidden', 'true');
  var glass = document.createElement('span'); glass.className = 'liqe-knob-glass'; el.appendChild(glass);
  box.insertBefore(face, box.firstChild); box.appendChild(el);
  var spec = { rest: [60, 24], lens: [68, 30], pressW: SEG.pressW, pressG: SEG.pressG, relW: SEG.relW, relG: SEG.relG };
  var k = new Knob(el, spec); k.face = face;
  var H = 24, segs = [];
  function measure() {
    H = box.clientHeight || 24;
    segs = labels.map(function (l) { return { x: l.offsetLeft, w: l.offsetWidth }; });
  }
  function sel() { for (var i = 0; i < inputs.length; i++) if (inputs[i].checked) return i; return -1; }
  // indicator geometry at rest size: x = left edge, w = width
  var x = 0, w = 0, from = null, to = null, slideT = 0, sliding = false, lastX = 0, lastT = 0, vel = 0, shown = sel() >= 0;
  function widthAt(cx) {
    // a dragged pill takes the width of the segment under its centre, blended between neighbours
    for (var i = 0; i < segs.length - 1; i++) {
      var a = segs[i].x + segs[i].w / 2, b = segs[i + 1].x + segs[i + 1].w / 2;
      if (cx <= b) { var t = Math.max(0, Math.min(1, (cx - a) / (b - a))); return segs[i].w + (segs[i + 1].w - segs[i].w) * t; }
    }
    return segs[segs.length - 1].w;
  }
  function nearest(cx) {
    var best = 0, bd = 1e9;
    segs.forEach(function (sg, i) { var d = Math.abs(sg.x + sg.w / 2 - cx); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function under(px) { for (var i = 0; i < segs.length; i++) if (px >= segs[i].x && px < segs[i].x + segs[i].w) return i; return -1; }
  function snap() { var i = sel(); shown = i >= 0; if (shown) { x = segs[i].x; w = segs[i].w; } }
  function slideTo(i) {
    from = { x: x, w: w }; to = { x: segs[i].x, w: segs[i].w }; slideT = performance.now(); sliding = true; k.kick();
  }
  k.onframe = function (now) {
    if (sliding) {
      var tt = (now - slideT - SLIDE.delay) / 1000, e = 0;
      if (state.calm || tt > 1.2) e = 1;
      else if (tt > 0) { var sw = SLIDE.w * 1.6, z = SLIDE.z, wd = sw * Math.sqrt(1 - z * z); e = 1 - Math.exp(-z * sw * tt) * (Math.cos(wd * tt) + z * sw / wd * Math.sin(wd * tt)); }
      x = from.x + (to.x - from.x) * e; w = from.w + (to.w - from.w) * e;
      if (e === 1) sliding = false;
    }
    var dt = Math.max(1, now - lastT); vel = vel * 0.6 + 0.4 * ((x - lastX) / dt * 1000); lastX = x; lastT = now;
    if (Math.abs(vel) < 5) vel = 0;
    return sliding || vel !== 0;
  };
  k.paint = function () {
    var g = this.g, fw = this.w;
    face.style.transform = 'translateX(' + x.toFixed(2) + 'px)'; face.style.width = w.toFixed(2) + 'px';
    face.style.opacity = shown ? fw.toFixed(3) : '0';
    if (this.mounted || g > 0) {
      var W0 = spec.lens[0], H0 = spec.lens[1];
      var st = Math.min(0.12, Math.abs(vel) / SEG.stretch);
      var sx = (w + 2 * SEG.padX * g) / W0 * (1 + st), sy = (H + 2 * SEG.padY * g) / H0 * (1 - st * 0.5);
      el.style.transform = 'translate(' + (x + w / 2 - W0 / 2).toFixed(2) + 'px,' + ((H - H0) / 2).toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    }
    box.style.setProperty('--liqe-seg-tint', (SEG.tint * (1 - fw)).toFixed(3));
    // labels: white where the solid pill covers them; separators: fade within 6px of the pill (or lens)
    var reach = SEG.padX * g;
    spans.forEach(function (sp, i) {
      var a = segs[i].x, b = a + segs[i].w, ov = Math.max(0, Math.min(b, x + w) - Math.max(a, x)) / segs[i].w;
      sp.style.setProperty('--on', shown ? (ov * fw).toFixed(3) : '0');
      if (i > 0) {
        var sxp = a, d = sxp < x - reach ? x - reach - sxp : (sxp > x + w + reach ? sxp - x - w - reach : 0);
        sp.style.setProperty('--sep', shown ? Math.min(1, d / 6).toFixed(3) : '1');
      }
    });
  };
  function commit(i) {
    if (i < 0 || inputs[i].checked) return;
    inputs[i].checked = true;
    inputs[i].dispatchEvent(new Event('input', { bubbles: true })); inputs[i].dispatchEvent(new Event('change', { bubbles: true }));
  }
  var down = false, grab = false, moved = false, gx = 0, px0 = 0, pid = 0;
  function localX(e) { return e.clientX - box.getBoundingClientRect().left; }
  box.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || box.matches(':disabled, [aria-disabled="true"]')) return;
    measure(); if (!shown) snap();
    var px = localX(e), i = under(px); if (i < 0 || inputs[i].disabled) return;
    e.preventDefault(); box.setAttribute('data-mouse', '');
    (inputs[sel()] || inputs[i]).focus({ preventScroll: true, focusVisible: false });
    down = true; moved = false; px0 = px; pid = e.pointerId; try { box.setPointerCapture(pid); } catch (err) { }
    grab = shown && px >= x && px <= x + w; gx = px - x;
    // size the lens to the pill it lifts from; the glass is mounted at this size and scaled from then on
    spec.rest = [w, H]; spec.lens = [Math.round(w + 2 * SEG.padX), H + 2 * SEG.padY];
    el.style.width = spec.lens[0] + 'px'; el.style.height = spec.lens[1] + 'px';
    el.style.setProperty('--r', (spec.lens[1] / 4).toFixed(2) + 'px'); el.style.borderRadius = (spec.lens[1] / 4).toFixed(2) + 'px';
    sliding = false; k.press(true);
  });
  box.addEventListener('pointermove', function (e) {
    if (!down) return;
    var px = localX(e); if (Math.abs(px - px0) > 3) moved = true;
    if (grab && moved) {
      var total = segs[segs.length - 1].x + segs[segs.length - 1].w;
      w = widthAt(px - gx + w / 2); x = Math.max(0, Math.min(total - w, px - gx)); k.kick();
    }
  });
  function end(e, cancel) {
    if (!down) return; down = false;
    var px = e ? localX(e) : px0, i;
    if (cancel) i = sel();
    else if (grab && moved) i = nearest(x + w / 2);
    else { i = under(px); if (i < 0) i = sel(); }
    if (i >= 0 && !inputs[i].disabled) { commit(i); slideTo(i); }
    k.press(false);
  }
  box.addEventListener('pointerup', function (e) { end(e, false); });
  box.addEventListener('pointercancel', function (e) { end(e, true); });
  // the pointer handles the selection; stop the label's own click from re-selecting
  labels.forEach(function (l) { l.addEventListener('click', function (e) { if (e.detail !== 0) e.preventDefault(); }); });
  inputs.forEach(function (inp) {
    inp.addEventListener('keydown', function () { box.removeAttribute('data-mouse'); });
    inp.addEventListener('change', function () {
      measure(); var i = sel(); if (i < 0) return;
      if (!shown) { snap(); k.paint(); return; }
      if (!down && (!to || to.x !== segs[i].x || !sliding) && (x !== segs[i].x || w !== segs[i].w)) slideTo(i);
    });
  });
  if (ro) new ResizeObserver(function () { if (!down && !sliding) { measure(); snap(); k.paint(); } }).observe(box);
  measure(); snap(); k.paint();
  box.__liqe = { knob: k, measure: measure };
  return box.__liqe;
}

export { makeSegmented };
