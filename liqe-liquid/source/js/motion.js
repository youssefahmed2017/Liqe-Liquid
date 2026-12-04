import { state } from './state.js';
import { find, mount, playCC, refresh } from './surfaces.js';
import { genieFrames } from './geometry.js';

/* ---------- springs ---------- */
function spring(o) {
  var x = o.from, v = o.v || 0, k = o.k || 300, c = o.c || 26, to = o.to, eps = o.eps || 0.01, last = performance.now(), acc = 0, alive = true, raf;
  if (state.calm && !o.ignoreCalm) { o.onUpdate(to, 0); if (o.onDone) o.onDone(); return { stop: function () {}, get v() { return 0; } }; }
  function f(now) {
    if (!alive) return;
    acc += Math.min((now - last) / 1000, 0.064); last = now;
    while (acc >= 1 / 240) { var a = -k * (x - to) - c * v; v += a / 240; x += v / 240; acc -= 1 / 240; }
    if (Math.abs(x - to) < eps && Math.abs(v) < eps * 10) { alive = false; o.onUpdate(to, 0); if (o.onDone) o.onDone(); return; }
    o.onUpdate(x, v); raf = requestAnimationFrame(f);
  }
  raf = requestAnimationFrame(f);
  return { stop: function () { alive = false; cancelAnimationFrame(raf); }, get v() { return v; } };
}

/* ---------- Viscosity ----------
   s.pr is the press amount (0 = resting, 1 = fully pressed). A squishy press
   (data-press="squish") keeps volume: it widens as it flattens. On release the
   spring overshoots below 0, so the surface briefly swells, like a drop settling. */
function render(s) {
  var a = s.ang, p = s.pr, squish = s.el.getAttribute('data-press') === 'squish';
  var px = squish ? 1 + 0.03 * p : 1 - 0.035 * p, py = squish ? 1 - 0.06 * p : 1 - 0.035 * p;
  s.el.style.transform = 'translate(' + (s.tx + s.mx).toFixed(2) + 'px,' + (s.ty + s.my).toFixed(2) + 'px) rotate(' + a + 'rad) scale(' + s.sx.toFixed(4) + ',' + (1 / s.sx).toFixed(4) + ') rotate(' + (-a) + 'rad) scale(' + px.toFixed(4) + ',' + py.toFixed(4) + ')';
  s.el.style.setProperty('--liqe-press', Math.max(0, p).toFixed(3));
}
// a soft ring of light that spreads from where the surface was touched
function ripple(s, x, y) {
  if (state.calm || !s.el.hasAttribute('data-ripple')) return;
  var r = s.el.getBoundingClientRect(), d = Math.hypot(Math.max(x - r.left, r.right - x), Math.max(y - r.top, r.bottom - y)) * 2;
  var n = document.createElement('span');
  n.className = 'liqe-ripple'; n.setAttribute('aria-hidden', 'true');
  n.style.cssText = 'left:' + (x - r.left - d / 2) + 'px;top:' + (y - r.top - d / 2) + 'px;width:' + d + 'px;height:' + d + 'px';
  s.el.appendChild(n);
  var an = n.animate([{ transform: 'scale(.05)', opacity: 0.55 }, { transform: 'scale(1)', opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.2,.7,.3,1)' });
  an.onfinish = function () { n.remove(); };
}
function bindViscosity(s) {
  var e0 = s.el, hist = [], start = null, anims = {}, pid = null, pressed = null, keyDown = false;
  function stop(name) { if (anims[name]) { anims[name].stop(); anims[name] = null; } }
  function anim(name, o) { stop(name); anims[name] = spring(o); }
  function disabled() { return e0.disabled || e0.getAttribute('aria-disabled') === 'true'; }
  // Measured on macOS: a native glass button pressed with a mouse brightens by about 19% within one
  // frame, keeps its exact size, and snaps back within one frame on release. So mouse and keyboard
  // presses are "crisp" (instant light, no motion); touch and pen keep the squish-and-swell response.
  function pressIn() {
    e0.classList.add('liqe--lit');
    if (s.crisp || state.calm) return;
    anim('pr', { from: s.pr, to: 1, k: 900, c: 48, eps: 0.002, onUpdate: function (x) { s.pr = x; render(s); } });
  }
  function pressOut() {
    e0.classList.remove('liqe--lit');
    if (s.crisp && s.pr === 0) return;
    if (state.calm) { s.pr = 0; render(s); return; }
    // a quick tap barely presses in before release, so give it a push: it still dips visibly, then swells and settles
    var v = s.pr < 0.5 ? 16 * (1 - s.pr) : 0;
    anim('pr', { from: s.pr, to: 0, v: v, k: 420, c: 13, eps: 0.002, onUpdate: function (x) { s.pr = x; render(s); } });
  }
  e0.addEventListener('pointerdown', function (e) {
    if ((e.button !== 0 && e.pointerType === 'mouse') || disabled()) return;
    // follow the pointer on window so fast drags and outside releases are never lost
    pressed = e.pointerId;
    s.crisp = e.pointerType === 'mouse';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    pressIn();
    if (!e0.hasAttribute('data-drag')) return;
    stop('tx'); stop('ty'); stop('sx');
    pid = e.pointerId; s.dragged = false;
    start = { x: e.clientX - s.tx, y: e.clientY - s.ty, cx: e.clientX, cy: e.clientY };
    hist = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
  });
  // keyboard gets the same press and release as touch
  e0.addEventListener('keydown', function (e) {
    if ((e.key === ' ' || e.key === 'Enter') && !keyDown && !disabled() && e.target === e0) { keyDown = true; s.crisp = true; pressIn(); }
  });
  e0.addEventListener('keyup', function (e) {
    if (!keyDown) return; keyDown = false; pressOut();
  });
  e0.addEventListener('blur', function () { if (keyDown) { keyDown = false; pressOut(); } });
  // magnetic hover: the surface leans a few px toward the pointer
  if (e0.hasAttribute('data-magnetic')) {
    e0.addEventListener('pointermove', function (e) {
      if (state.calm || pressed != null || e.pointerType !== 'mouse') return;
      var r = e0.getBoundingClientRect();
      var mx = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width / 2))) * 4;
      var my = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / (r.height / 2))) * 3;
      anim('mx', { from: s.mx, to: mx, k: 260, c: 26, eps: 0.02, onUpdate: function (v) { s.mx = v; render(s); } });
      anim('my', { from: s.my, to: my, k: 260, c: 26, eps: 0.02, onUpdate: function (v) { s.my = v; render(s); } });
    });
    e0.addEventListener('pointerleave', function () {
      anim('mx', { from: s.mx, to: 0, k: 220, c: 18, eps: 0.02, onUpdate: function (v) { s.mx = v; render(s); } });
      anim('my', { from: s.my, to: 0, k: 220, c: 18, eps: 0.02, onUpdate: function (v) { s.my = v; render(s); } });
    });
  }
  function move(e) {
    if (pid !== e.pointerId || !start) return;
    if (!s.dragged && Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 5) return;
    if (!s.dragged) { s.dragged = true; try { e0.setPointerCapture(pid); } catch (er) {} e0.classList.add('liqe--dragging'); }
    var parent = e0.offsetParent || document.body;
    var minX = -e0.offsetLeft, maxX = parent.clientWidth - e0.offsetWidth - e0.offsetLeft;
    var minY = -e0.offsetTop, maxY = parent.clientHeight - e0.offsetHeight - e0.offsetTop;
    var nx = e.clientX - start.x, ny = e.clientY - start.y;
    function band(v, lo, hi) { return v < lo ? lo + (v - lo) * 0.3 : v > hi ? hi + (v - hi) * 0.3 : v; }
    s.tx = band(nx, minX, maxX); s.ty = band(ny, minY, maxY);
    var now = performance.now(); hist.push({ x: e.clientX, y: e.clientY, t: now }); if (hist.length > 6) hist.shift();
    var h0 = hist[0], dt = Math.max((now - h0.t) / 1000, 0.016), vx = (e.clientX - h0.x) / dt, vy = (e.clientY - h0.y) / dt;
    if (!state.calm) {
      var speed = Math.hypot(vx, vy), want = 1 + Math.min(speed / 5200, 0.16);
      if (speed > 60) s.ang = Math.atan2(vy, vx);
      s.sx += (want - s.sx) * 0.35;
    }
    s.vx = vx; s.vy = vy;
    render(s);
  }
  function up(e) {
    if (e.pointerId !== pressed) return;
    pressed = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    pressOut();
    if (e.type === 'pointerup' && !s.dragged && !s.crisp) ripple(s, e.clientX, e.clientY);
    if (pid !== e.pointerId) return;
    pid = null; start = null; e0.classList.remove('liqe--dragging');
    if (!s.dragged) return;
    var parent = e0.offsetParent || document.body, mode = e0.getAttribute('data-drag');
    var tx = s.tx, ty = s.ty;
    if (mode === 'snap-y') {
      var bottom = dockBottom(e0);
      var proj = s.ty + (s.vy || 0) * 0.15;
      ty = proj > bottom / 2 ? bottom : 0; tx = 0; s.snapBottom = ty !== 0;
    } else {
      tx = Math.max(-e0.offsetLeft, Math.min(parent.clientWidth - e0.offsetWidth - e0.offsetLeft, tx));
      ty = Math.max(-e0.offsetTop, Math.min(parent.clientHeight - e0.offsetHeight - e0.offsetTop, ty));
    }
    anim('tx', { from: s.tx, to: tx, v: s.vx || 0, k: 260, c: 24, eps: 0.1, onUpdate: function (x) { s.tx = x; render(s); } });
    anim('ty', { from: s.ty, to: ty, v: s.vy || 0, k: 260, c: 24, eps: 0.1, onUpdate: function (y) { s.ty = y; render(s); } });
    // the wobble: stretch overshoots through 1 and settles, like a drop
    anim('sx', { from: s.sx, to: 1, v: -(s.sx - 1) * 12, k: 320, c: 9, eps: 0.0008, onUpdate: function (x) { s.sx = x; render(s); } });
  }
  e0.addEventListener('click', function (e) { if (s.dragged) { e.stopPropagation(); e.preventDefault(); s.dragged = false; } }, true);
}

// snap-y docks at the top or the bottom; data-dock-gap sets the distance from the bottom edge
function dockBottom(n) {
  var parent = n.offsetParent || document.body;
  var gap = parseFloat(n.getAttribute('data-dock-gap'));
  if (isNaN(gap)) gap = n.offsetTop;
  return parent.clientHeight - n.offsetHeight - n.offsetTop - gap;
}

/* ---------- Appear and disappear ----------
   Measured from a screen recording of native macOS Spotlight glass: it appears at about 106%
   scale and settles to 100% in about 0.1 s with a barely visible overshoot, fading in within
   about 50 ms; it leaves in about 0.13 s with a slight grow. System glass is snappy. */
var SETTLE = 'cubic-bezier(.3, 1.25, .55, 1)';
function show(node) {
  node.hidden = false;
  var s = find(node); if (s) refresh(s);
  if (state.calm) return node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 }).finished;
  if (s && s.fx && s.fx.mix && s.el.style.backdropFilter) return playCC(s, true);
  node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60, easing: 'linear' });
  return node.animate([{ transform: 'scale(1.06)' }, { transform: 'none' }], { duration: 120, easing: SETTLE }).finished;
}
function hide(node) {
  var s = find(node);
  if (!state.calm && s && s.fx && s.fx.mix && s.el.style.backdropFilter) {
    return playCC(s, false).then(function () { node.hidden = true; s.pose = null; s.el.removeAttribute('data-appearing'); s.key = null; refresh(s); });
  }
  var a = state.calm
    ? node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100 })
    : node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.015)' }], { duration: 130, easing: 'cubic-bezier(.4, 0, .9, .6)' });
  a.onfinish = function () { node.hidden = true; };
  return a.finished;
}

/* ---------- Dock magnification ----------
   Measured on macOS: the item under the pointer grows to about 1.5x, neighbours grow less
   out to about 2.5 items either side, items grow upward from the bar, and a small glass
   label appears above the item under the pointer. Calm mode turns magnification off. */
function dock(bar, opts) {
  opts = opts || {};
  var items = Array.prototype.slice.call(bar.querySelectorAll(opts.item || '.liqe-dock-item'));
  var max = opts.max || 1.5, base = opts.size || 48, reach = (opts.reach || 2.5) * base;
  var scale = items.map(function () { return 1; }), target = scale.slice(), raf = 0, px = null;
  var label = document.createElement('div');
  label.className = 'liqe liqe-dock-label'; label.setAttribute('data-ink', 'auto'); label.setAttribute('data-meniscus', 'liquid');
  label.setAttribute('aria-hidden', 'true'); label.hidden = true; label.setAttribute('data-meniscus', 'native');
  document.body.appendChild(label);
  mount(label, { sample: 'dom' });
  function layout() {
    items.forEach(function (it, i) {
      var sz = base * scale[i];
      it.style.width = sz + 'px'; it.style.height = sz + 'px';
    });
  }
  function frame() {
    var moving = false;
    for (var i = 0; i < items.length; i++) {
      var d = target[i] - scale[i];
      if (Math.abs(d) > 0.002) { scale[i] += d * 0.38; moving = true; } else scale[i] = target[i];
    }
    layout();
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function aim(x) {
    var hot = -1, best = Infinity;
    items.forEach(function (it, i) {
      var r = it.getBoundingClientRect(), c = r.left + r.width / 2, dd = Math.abs(x - c);
      // a cosine bump: full size at the pointer, back to normal at `reach`
      target[i] = state.calm ? 1 : (dd < reach ? 1 + (max - 1) * Math.pow(Math.cos(dd / reach * Math.PI / 2), 2) : 1);
      if (dd < best) { best = dd; hot = i; }
    });
    kick();
    var it = items[hot], text = it && (it.getAttribute('data-label') || it.getAttribute('aria-label'));
    if (text) {
      label.textContent = text; label.hidden = false;
      var r = it.getBoundingClientRect(), lw = label.offsetWidth;
      label.style.left = Math.round(r.left + r.width / 2 - lw / 2) + 'px';
      label.style.top = Math.round(bar.getBoundingClientRect().top - base * (max - 1) - label.offsetHeight - 10) + 'px';
      refresh(find(label));
    }
  }
  bar.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') { px = e.clientX; aim(px); } });
  bar.addEventListener('pointerleave', function () { px = null; target = target.map(function () { return 1; }); kick(); label.hidden = true; });
  layout();
  return { refresh: function () { items = Array.prototype.slice.call(bar.querySelectorAll(opts.item || '.liqe-dock-item')); scale = items.map(function () { return 1; }); target = scale.slice(); layout(); } };
}

/* ---------- Genie minimize ----------
   Measured on macOS: the window keeps its top edge wide while its sides curve and funnel
   down into the target's width, then it slides and squashes into the target; about 0.5 s.
   Built from a clip-path silhouette plus a transform, so it works on any element. */

function genie(node, targetEl, opts) {
  opts = opts || {};
  var reverse = !!opts.reverse, dur = opts.duration || 520, fill = opts.fill || 'none';
  if (state.calm) {
    return node.animate(reverse ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'none' }).finished;
  }
  var e = node.getBoundingClientRect(), t = targetEl.getBoundingClientRect();
  var prevOrigin = node.style.transformOrigin;
  node.style.transformOrigin = '50% 100%';
  var frames = genieFrames(e, t, 16, 24);
  if (reverse) frames = frames.reverse().map(function (f, i, arr) { f.offset = i / (arr.length - 1); return f; });
  var a = node.animate(frames, { duration: dur, easing: 'cubic-bezier(.45, 0, .35, 1)', fill: fill });
  return a.finished.then(function () { node.style.transformOrigin = prevOrigin; });
}

/* ---------- Slide-in panels ----------
   Measured on macOS Notification Center: it slides in from the screen edge, 95% of the way
   in about 0.3 s with a smooth ease-out and no overshoot, settled by about 0.4 s. */
function slideIn(node, from) {
  node.hidden = false;
  var s = find(node); if (s) refresh(s);
  var off = from === 'left' ? 'translateX(calc(-100% - 24px))' : from === 'top' ? 'translateY(calc(-100% - 24px))' : 'translateX(calc(100% + 24px))';
  if (state.calm) return node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }).finished;
  return node.animate([{ transform: off }, { transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.16, .84, .3, 1)' }).finished;
}
function slideOut(node, to) {
  var off = to === 'left' ? 'translateX(calc(-100% - 24px))' : to === 'top' ? 'translateY(calc(-100% - 24px))' : 'translateX(calc(100% + 24px))';
  var a = state.calm ? node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 })
    : node.animate([{ transform: 'none' }, { transform: off }], { duration: 260, easing: 'cubic-bezier(.5, 0, .9, .5)' });
  a.onfinish = function () { node.hidden = true; };
  return a.finished;
}

/* ---------- lifecycle ---------- */

export { bindViscosity, dock, dockBottom, genie, hide, render, show, slideIn, slideOut, spring };
