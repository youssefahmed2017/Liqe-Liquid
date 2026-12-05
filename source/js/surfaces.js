import { state } from './state.js';
import { buildFilter, fallbackVeil, thickDispMap } from './refraction.js';
import { PROFILES, refractSupported } from './profiles.js';
import { bindViscosity, dockBottom, render, spring } from './motion.js';
import { domSampler, guard } from './contrast.js';

var surfaces = [];
var uid = 0, loopOn = false, lastTick = 0;

/* Control Center glass appearing and leaving, measured at 60 fps on macOS 27 (phase-shifted
   gratings behind the real panel, 3 runs each, aligned on the first changed frame).
   - The lens grows rather than fading: the warp keeps its shape and scales in strength and
     width together (lam). Opening: 0 for 2 frames, then 0.18, 0.33, 0.48 ... 1 by ~350 ms.
     Closing: eases for 2 frames, then shrinks ~26% per frame (tau ~55 ms).
   - Glass and its content fade with A (one frame behind lam when opening); the rim light goes
     with A squared.
   - Blur: on at full strength from the first frame of the open; off on the first frame of the
     close, so the leaving glass is sharp. */
var CC_OPEN_L = [0, 0, 0.045, 0.18, 0.33, 0.48, 0.605, 0.72, 0.775, 0.835, 0.88, 0.915, 0.94, 0.955, 0.97, 0.98, 0.985, 0.99, 0.995, 0.995, 0.995, 1];
var CC_OPEN_A = [0, 0, 0, 0.045, 0.18, 0.33, 0.48, 0.605, 0.72, 0.775, 0.835, 0.88, 0.915, 0.94, 0.955, 0.97, 0.98, 0.985, 0.99, 0.995, 0.995, 0.995, 1];
var CC_CLOSE_L = [1, 0.975, 0.865, 0.725, 0.58, 0.45, 0.34, 0.25, 0.185, 0.135, 0.095, 0.07, 0.05, 0.04, 0];
var CC_CLOSE_A = [1, 0.974, 0.879, 0.703, 0.491, 0.374, 0.276, 0.182, 0.135, 0.089, 0.065, 0.045, 0.03, 0.02, 0];
function curveAt(tab, ms) {
  var f = Math.max(0, ms) * 0.06, i = Math.floor(f);
  return i >= tab.length - 1 ? tab[tab.length - 1] : tab[i] + (tab[i + 1] - tab[i]) * (f - i);
}
function pose(s, lam, a, closing) {
  s.pose = { lam: lam, a: a, closing: !!closing };
  var fx = s.fx; if (!fx || !fx.mix) return;
  var q = Math.round(Math.max(0, Math.min(1, lam)) * 40) / 40, m = fx.lamMaps[q];
  if (!m) m = fx.lamMaps[q] = q > 0 ? thickDispMap(fx.w, fx.h, fx.r, q) : { disp: fx.lamMaps[1].disp, max: 0 };
  fx.img.setAttribute('href', m.disp); fx.img.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', m.disp);
  if (fx.disp) fx.disp.setAttribute('scale', (2 * m.max).toFixed(2));
  fx.blur.setAttribute('stdDeviation', closing ? 0 : fx.frost);
  fx.mix.setAttribute('in2', closing ? 'SourceGraphic' : 'b');
  fx.mix.setAttribute('k2', a.toFixed(4)); fx.mix.setAttribute('k3', (1 - a).toFixed(4));
  if (fx.rim) { fx.rim.setAttribute('k1', a.toFixed(4)); fx.rim.setAttribute('k3', (0.85 * a).toFixed(4)); }
  s.el.style.setProperty('--liqe-appear', a.toFixed(4));
  if (lam >= 1 && a >= 1 && !closing) { s.pose = null; s.el.removeAttribute('data-appearing'); }
  else s.el.setAttribute('data-appearing', '');
}
function playCC(s, open) {
  var L = open ? CC_OPEN_L : CC_CLOSE_L, A = open ? CC_OPEN_A : CC_CLOSE_A, dur = (Math.max(L.length, A.length) - 1) / 0.06;
  if (s.ccRaf) cancelAnimationFrame(s.ccRaf);
  pose(s, L[0], A[0], !open);
  return new Promise(function (done) {
    var t0 = null;
    function f(now) {
      if (t0 === null) t0 = now;
      var ms = now - t0;
      pose(s, curveAt(L, ms), curveAt(A, ms), !open);
      if (ms < dur) s.ccRaf = requestAnimationFrame(f); else { s.ccRaf = 0; done(); }
    }
    s.ccRaf = requestAnimationFrame(f);
  });
}

// The refraction budget counts only surfaces on screen, so a glass button scrolled out of
// view frees its slot for the sheet or bar that's actually visible.
function inView(el) {
  var r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
}
function applyRefraction(s) {
  var rank = 0;
  for (var i = 0; i < surfaces.length && surfaces[i] !== s; i++) if (surfaces[i].refracting && inView(surfaces[i].el)) rank++;
  var can = refractSupported && !state.reducedT && !!PROFILES[s.profile] && rank < state.maxRefract && s.w > 0 && s.h > 0 && inView(s.el);
  if (can === s.refracting && (!can || s.key)) { if (can) buildFilter(s); else fallbackVeil(s); return; }
  if (can) { buildFilter(s); s.el.style.backdropFilter = 'url(#' + s.id + ')'; }
  else { s.el.style.backdropFilter = ''; fallbackVeil(s); }
  s.refracting = can;
  s.el.classList.toggle('liqe--refract', can);
}
function refresh(s) {
  s.w = s.el.offsetWidth; s.h = s.el.offsetHeight;
  s.profile = s.el.getAttribute('data-meniscus') || 'soft';
  s.refracting = s.refracting && !!s.key;
  applyRefraction(s);
  s.el.classList.toggle('liqe--solid', state.reducedT);
  if (s.snapBottom) { s.ty = dockBottom(s.el); render(s); }
  guard(s, true);
}
var budgetQueued = false;
window.addEventListener('scroll', function () {
  if (budgetQueued) return; budgetQueued = true;
  requestAnimationFrame(function () { budgetQueued = false; surfaces.forEach(applyRefraction); });
}, { passive: true });
function refreshAll() { surfaces.forEach(refresh); }
function loop(now) {
  if (now - lastTick > 50) {
    lastTick = now;
    for (var i = 0; i < surfaces.length; i++) if (surfaces[i].opts.sample && surfaces[i].el.offsetWidth) guard(surfaces[i], false);
  }
  requestAnimationFrame(loop);
}
var ro = window.ResizeObserver ? new ResizeObserver(function (entries) {
  entries.forEach(function (en) { var s = find(en.target); if (s) refresh(s); });
}) : null;
function find(node) { for (var i = 0; i < surfaces.length; i++) if (surfaces[i].el === node) return surfaces[i]; return null; }

function mount(node, opts) {
  if (!node || find(node)) return find(node);
  var o = {}; for (var key in (opts || {})) o[key] = opts[key];
  if (o.sample === 'dom') o.sample = domSampler(node);
  var s = { el: node, opts: o, id: 'liqe-f-' + (++uid), tx: 0, ty: 0, mx: 0, my: 0, sx: 1, ang: 0, pr: 0, alpha: null };
  surfaces.push(s);
  if (node.hasAttribute('data-viscous') || node.hasAttribute('data-drag') || node.hasAttribute('data-press')) { s.glows = true; bindViscosity(s); }
  refresh(s);
  if (ro) ro.observe(node);
  if (s.opts.sample && !loopOn) { loopOn = true; requestAnimationFrame(loop); }
  return s;
}

// Liqe.group(container, { spacing, blobs }) -> { set(blobs), animateTo(blobs, opts) }
// blobs: [{ x, y, w, h, r }] in the container's CSS px. Keep ~2 px of margin inside the container.
function group(node, opts) {
  opts = opts || {};
  var rimEl = document.createElement('div');
  rimEl.className = 'liqe-group-rim'; rimEl.setAttribute('aria-hidden', 'true');
  node.parentNode.insertBefore(rimEl, node.nextSibling);
  function placeRim() {
    rimEl.style.cssText = 'position:absolute;pointer-events:none;background-size:100% 100%;left:' + node.offsetLeft + 'px;top:' + node.offsetTop + 'px;width:' + node.offsetWidth + 'px;height:' + node.offsetHeight + 'px;z-index:' + (getComputedStyle(node).zIndex === 'auto' ? 1 : getComputedStyle(node).zIndex) + ';background-image:' + rimEl.style.backgroundImage;
  }
  var G = { blobs: (opts.blobs || []).map(function (b) { return { x: b.x, y: b.y, w: b.w, h: b.h, r: b.r == null ? Math.min(b.w, b.h) / 2 : b.r }; }),
    k: 0.77 * (opts.spacing == null ? 30 : opts.spacing), ver: 0, moving: false, splitting: false, rimEl: rimEl };
  node.classList.add('liqe--group');
  var s = mount(node, opts.mountOpts || {});
  s.group = G; G.ver++; refresh(s); placeRim();
  var raf = 0, anims = [];
  function redraw() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; G.ver++; s.key = null; buildFilter(s); }); }
  function gapOf(bl) { if (bl.length < 2) return 0; var a = bl[0], b = bl[1]; return Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h)); }
  return {
    set: function (blobs) { G.blobs = blobs.map(function (b) { return { x: b.x, y: b.y, w: b.w, h: b.h, r: b.r == null ? Math.min(b.w, b.h) / 2 : b.r }; }); G.ver++; s.key = null; buildFilter(s); placeRim(); },
    animateTo: function (blobs, o) {
      o = o || {};
      anims.forEach(function (a) { a.stop(); }); anims = [];
      G.splitting = gapOf(blobs) > gapOf(G.blobs);
      G.moving = true;
      var pending = 0;
      blobs.forEach(function (tb, qi) {
        ['x', 'y', 'w', 'h'].forEach(function (key) {
          var from = G.blobs[qi][key], to = tb[key];
          if (from === to) return;
          pending++;
          anims.push(spring({ from: from, to: to, k: o.k || 170, c: o.c || 26, eps: 0.05,
            onUpdate: function (v) { G.blobs[qi][key] = v; redraw(); },
            onDone: function () { if (--pending === 0) { G.moving = false; G.splitting = false; G.ver++; s.key = null; buildFilter(s); } } }));
        });
      });
      if (!pending) { G.moving = false; G.splitting = false; }
    }
  };
}

export { find, group, mount, playCC, pose, refresh, refreshAll, ro, surfaces };
