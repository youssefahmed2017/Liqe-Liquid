import { state } from './state.js';
import { LEVELS } from './profiles.js';

/* ---------- colour ---------- */
var cx = document.createElement('canvas').getContext('2d');
function parseColor(str) {
  cx.fillStyle = '#000';
  try { cx.fillStyle = (str || '').trim() || '#000'; } catch (e) {}
  var v = cx.fillStyle;
  if (v.charAt(0) === '#') return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
  var m = v.match(/[\d.]+/g) || [0, 0, 0];
  return [+m[0], +m[1], +m[2]];
}
function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function lum(rgb) { return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]); }
function enc(L) { return L <= 0.0031308 ? 12.92 * L : 1.055 * Math.pow(L, 1 / 2.4) - 0.055; }
function ratio(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
// Browsers composite alpha in gamma-encoded sRGB, so blend there.
function blend(a, Lt, Lb) { var g = 1 / 2.2; return Math.pow(a * Math.pow(Lt, g) + (1 - a) * Math.pow(Lb, g), 2.2); }
// PRESS_GLOW must match the white overlay in liqe.css (.liqe--lit::before)
var PRESS_GLOW = 0.16;
// Worst contrast over every backdrop sample. With `glow`, the pressed state (a white
// overlay on top of the tinted glass) must pass too, so a press never makes text unreadable.
function worstRatio(samples, textL, tintL, a, glow) {
  var worst = Infinity;
  for (var i = 0; i < samples.length; i++) {
    var bg = blend(a, tintL, samples[i]);
    var r = ratio(textL, bg);
    if (glow) r = Math.min(r, ratio(textL, blend(glow, 1, bg)));
    if (r < worst) worst = r;
  }
  return worst;
}
function solveAlpha(samples, textL, tintL, target, glow) {
  for (var a = 0.04; a <= 0.94; a += 0.02) if (worstRatio(samples, textL, tintL, a, glow) >= target + 0.15) return a;
  return 0.94;
}

/* ---------- Guard ---------- */
// Adaptive ink (data-ink="auto"): real glass stays clear and changes its text instead of
// turning opaque. Guard tries light ink on a dark wash and dark ink on a light wash, and
// keeps whichever needs the least tint. A small margin stops it flickering between the two.
var INK = {
  light: { ink: '#ffffff', tint: '#0b0d1a', halo: 'rgba(0, 0, 0, .35)', inkL: 1, tintL: 0.0037 },
  dark: { ink: '#0b0d1a', tint: '#ffffff', halo: 'rgba(255, 255, 255, .45)', inkL: 0.0037, tintL: 1 }
};
function guard(s, immediate) {
  var lvl = state.reducedT ? 'solid' : (s.el.getAttribute('data-guard') || 'auto');
  var cs = getComputedStyle(s.el);
  var samples = null;
  if (s.opts.sample) { try { samples = s.opts.sample(s.el.getBoundingClientRect()); } catch (e) { samples = null; } }
  // contrast is judged against what the glass shows, not the raw backdrop: light glass lifts black to ~0.4
  var raw = samples;
  if (samples && s.flat && s.refracting) samples = samples.map(function (L) { return lin(255 * s.flat(enc(L))); });
  var target = s.opts.target || 4.5, glow = s.glows ? PRESS_GLOW : 0, a, textL, tintL;
  var adaptive = s.el.getAttribute('data-ink') === 'auto' && samples && samples.length;
  if (adaptive) {
    var aL = solveAlpha(samples, INK.light.inkL, INK.light.tintL, target, glow);
    var aD = solveAlpha(samples, INK.dark.inkL, INK.dark.tintL, target, glow);
    var want = aL <= aD ? 'light' : 'dark';
    if (s.params && s.params.native) {
      // Measured glass picks its ink from how bright the backdrop is overall (as macOS does),
      // not from the single worst patch: one bright card must not flip a dark bar to dark text
      // and a white wash. Median luminance with a hysteresis band.
      // light: from what the glass shows (raw mid grey reads ~171 there); dark keeps the raw median it was tuned on
      var srt = (state.light ? samples : raw).slice().sort(function (x, y) { return x - y; }), med = srt[srt.length >> 1];
      want = s.ink === 'dark' ? (med < 0.26 ? 'light' : 'dark') : (med > 0.36 ? 'dark' : 'light');
      if (!s.ink) s.ink = med > 0.31 ? 'dark' : 'light'; else s.ink = want;
    } else if (!s.ink) s.ink = want;
    else if (want !== s.ink && Math.abs(aL - aD) > 0.08) s.ink = want;
    var k = INK[s.ink];
    s.el.style.setProperty('--liqe-ink', k.ink);
    s.el.style.setProperty('--liqe-tint', k.tint);
    s.el.style.setProperty('--liqe-halo', k.halo);
    textL = k.inkL; tintL = k.tintL;
    // the first ink applies instantly; only later changes glide
    if (!s.inkReady) { s.inkReady = true; var el0 = s.el; requestAnimationFrame(function () { requestAnimationFrame(function () { el0.classList.add('liqe--ink-ready'); }); }); }
  } else {
    textL = lum(parseColor(cs.color));
    tintL = lum(parseColor(cs.getPropertyValue('--liqe-tint') || '#ffffff'));
  }
  var nat = s.params && s.params.native;
  if (lvl === 'auto') a = samples && samples.length ? solveAlpha(samples, textL, tintL, target, glow) : (nat ? 0.12 : LEVELS.frost);
  else a = LEVELS[lvl] != null ? LEVELS[lvl] : LEVELS.frost;
  // Measured glass never washes over: Apple keeps the backdrop visible and leans on ink colour
  // and a soft halo for legibility, so auto tint on native materials stops at 20%.
  if (nat && lvl === 'auto') a = Math.min(a, 0.2);
  // fast attack, slow release: when text is at risk the tint arrives within a frame or two,
  // and it fades back gently once the backdrop calms down
  s.alpha = (immediate || state.calm || s.alpha == null) ? a : s.alpha + (a - s.alpha) * (a > s.alpha ? 0.85 : 0.2);
  s.el.style.setProperty('--liqe-tint-a', s.alpha.toFixed(3));
  s.ratio = samples && samples.length ? worstRatio(samples, textL, tintL, s.alpha, glow) : null;
  s.target = target;
  s.level = lvl;
  vibrancy(s, samples, textL, tintL, target);
}

/* Vibrancy, measured on macOS 27 glass (glassprobe GP_SWATCH=glyph, icons and text alike): primary labels are solid
   ink; secondary, tertiary and quaternary labels are what the glass shows shifted toward the ink, by
   +76 / +51 / +38 sRGB levels under white ink (plus-lighter) and -102 / -77 / -64 under black ink (plus-darker).
   Fixed colours are drawn unchanged, so only .liqe-secondary / -tertiary / -quaternary get it.
   Guard floor (the user's call): a level that would fall under its floor is pushed toward the ink until it passes:
   secondary keeps the text target (4.5:1), tertiary and quaternary use 3:1, the rule for large text and icons, so
   they're meant for icons, large text and placeholders (with 4.5:1 for all three, all three came out the same grey).
   shortcut: one colour per surface, from the median of what the glass shows; macOS shifts every pixel by its own
   backdrop (the web can't: children of a backdrop-filter don't blend with it, and Chrome has no plus-darker).
   System colours (blue, red, ...) shift with the glass too; not fitted, left as they are. */
var VIB_LIGHT_INK = [76, 51, 38], VIB_DARK_INK = [-102, -77, -64];
function vibrancy(s, samples, textL, tintL, target) {
  if (!samples || !samples.length) return;
  var srt = samples.slice().sort(function (x, y) { return x - y; }), lightInk = textL > 0.5;
  var g = 255 * enc(blend(s.alpha, tintL, srt[srt.length >> 1])), off = lightInk ? VIB_LIGHT_INK : VIB_DARK_INK;
  for (var i = 0; i < 3; i++) {
    var v = Math.max(0, Math.min(255, g + off[i])), step = lightInk ? 3 : -3, floor = i ? Math.min(3, target) : target;
    while (worstRatio(samples, lum([v, v, v]), tintL, s.alpha, 0) < floor && v > 0 && v < 255) v = Math.max(0, Math.min(255, v + step));
    s.el.style.setProperty('--liqe-label-' + (i + 2), 'rgb(' + Math.round(v) + ',' + Math.round(v) + ',' + Math.round(v) + ')');
  }
}

// Guard for ordinary pages: probe a grid of points under the surface and read what's
// behind it. An element can declare its average luminance with data-liqe-lum (images,
// canvases); otherwise the first solid background colour underneath is used.
function domSampler(el) {
  return function (rect) {
    var out = [], cols = 6, rows = 3;
    for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
      var x = rect.left + (i + 0.5) / cols * rect.width, y = rect.top + (j + 0.5) / rows * rect.height;
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
      var stack = document.elementsFromPoint(x, y), L = null;
      for (var n = 0; n < stack.length && L === null; n++) {
        var node = stack[n];
        if (node.closest('.liqe')) continue;
        var tagged = node.closest('[data-liqe-lum]');
        if (tagged) {
          // data-liqe-lum-grid: an N×N row-major luminance map, so Guard sees the exact patch
          var grid = tagged.getAttribute('data-liqe-lum-grid');
          if (grid) {
            var g = grid.split(',').map(parseFloat), size = Math.round(Math.sqrt(g.length)), tr = tagged.getBoundingClientRect();
            var cx = Math.min(size - 1, Math.max(0, Math.floor((x - tr.left) / tr.width * size)));
            var cy = Math.min(size - 1, Math.max(0, Math.floor((y - tr.top) / tr.height * size)));
            L = g[cy * size + cx];
          } else L = parseFloat(tagged.getAttribute('data-liqe-lum'));
          break;
        }
        var m = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
        if (m && m.length >= 3 && (m.length < 4 || +m[3] > 0.5)) L = lum([+m[0], +m[1], +m[2]]);
      }
      if (L !== null && isFinite(L)) out.push(L);
    }
    return out;
  };
}

export { PRESS_GLOW, blend, domSampler, guard, lum, parseColor, ratio, solveAlpha, worstRatio };
