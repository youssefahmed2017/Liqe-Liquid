/* Liqe-Liquid v0.7 (preview) · UMake Design · MIT
   Meniscus (edge refraction), Guard (worst-case contrast tint),
   and Viscosity (squash, stretch, settle).
   No dependencies. Exposes window.Liqe. */
(function (global) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var LEVELS = { none: 0, clear: 0.06, tint: 0.34, frost: 0.62, solid: 0.94 };
  // Material presets (data-meniscus). Every value can be overridden with a --liqe-* custom property.
  // shape: 0 = squircle rim (bending hugs the edge), 1 = lens (a rounded profile across the whole
  // half-height, so lines bend in S-curves through the control while its centre line stays put).
  // reach: how much of the half-height the curved rim may cover (1 = all of it).
  var PROFILES = {
    off: null,
    soft: { thickness: 18, ior: 1.5, bezel: 16, reach: 0.6, shape: 0, frost: 3, dispersion: 0.04, specular: 0.55, sat: 1.7 },
    deep: { thickness: 34, ior: 1.65, bezel: 26, reach: 0.6, shape: 0, frost: 2, dispersion: 0.1, specular: 0.75, sat: 1.8 },
    // liquid ("clear"): controls floating over content. Tuned to Apple's own Liquid Glass preview
    // recorded on macOS 27.2: light frost, a milky slightly desaturated wash, and a full-height lens.
    // depth: lens thickness as a fraction of the curve's width, so the lens scales with the control
    // (a fixed px thickness makes big controls look flat). 1.0 ≈ a quarter-height shift near the rim.
    liquid: { thickness: 22, depth: 1, ior: 1.5, bezel: 999, reach: 1, shape: 1, frost: 1.6, dispersion: 0.03, specular: 0.75, sat: 1.15 },
    // panel: sheets, menus and sidebars. Heavy frost that keeps colour rich, lensing at the rim.
    panel: { thickness: 28, ior: 1.6, bezel: 24, reach: 0.6, shape: 0, frost: 9, dispersion: 0.04, specular: 0.8, sat: 2 },
    // native / native-clear: measured from Apple's own glass (macOS 27.2) by rendering it over
    // position-coded backdrops and decoding where every pixel sampled from. Warp comes from the
    // measured lookup tables below; blur and veil come from the same measurement.
    native: { native: 1, frost: 6, dispersion: 0, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
    // thick: Control Center tiles (macOS 27.2), measured with phase-shifted sine backdrops under the
    // real panel. A fixed 14px bezel that bends light hard (63px inward at the rim), 3px blur, a flat
    // linear tone with 1.08x colour, a bright top/bottom rim and a dark hairline outside the sides.
    // pressed switch / slider knob: clear lens that shrinks what is under it (measured, see KNOB_LENS)
    knob: { native: 4, inset: 0, strength: 1, frost: 0, dispersion: 0.05, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
    thick: { native: 3, frost: 3, dispersion: 0, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
    'native-clear': { native: 2, frost: 13, dispersion: 0, specular: 0, sat: 1.32, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 }
  };
  var surfaces = [];
  var uid = 0, svg = null, calm = false, reducedT = false, maxRefract = 6, loopOn = false, lastTick = 0;

  var mqT = global.matchMedia ? global.matchMedia('(prefers-reduced-transparency: reduce)') : null;
  if (mqT) {
    reducedT = mqT.matches;
    if (mqT.addEventListener) mqT.addEventListener('change', function (e) { reducedT = e.matches; refreshAll(); });
  }

  // SVG filters as backdrop-filter only render in Chromium today.
  var refractSupported = (function () {
    var b = navigator.userAgentData && navigator.userAgentData.brands;
    if (b && b.length) return b.some(function (x) { return /Chromium/i.test(x.brand); });
    return /Chrome\/\d+/.test(navigator.userAgent) && !/Firefox|FxiOS|CriOS|EdgiOS/.test(navigator.userAgent);
  })();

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

  /* ---------- Meniscus optics ----------
     The rim is a convex squircle of height `thickness` over `bezel` px.
     A vertical view ray hits the tilted rim, refracts by Snell's law
     (air n=1 → glass n=ior) and shifts sideways before reaching the
     backdrop. That shift is the displacement we encode. */
  function edgeOptics(dist, bezel, thickness, ior, shape) {
    if (dist >= bezel || thickness <= 0) return { disp: 0, grazing: 0 };
    var u = 1 - Math.max(dist, 0) / bezel;            // 1 at the outer edge, 0 where the curve ends
    var dydu;
    if (shape === 1) {
      // lens: circular profile y = sqrt(1 - u^2), so the surface tilts everywhere off the centre line
      var c = 1 - u * u;
      dydu = c <= 1e-6 ? 40 : u / Math.sqrt(c);
    } else {
      var base = 1 - Math.pow(u, 4);                   // squircle: y = (1 - u^4)^(1/4)
      dydu = base <= 1e-6 ? 40 : Math.pow(u, 3) * Math.pow(base, -0.75);
    }
    var slope = Math.min(dydu * thickness / bezel, 40); // surface rise per px of run
    var t1 = Math.atan(slope);                         // angle between view ray and surface normal
    var t2 = Math.asin(Math.sin(t1) / Math.max(ior, 1)); // Snell's law
    return { disp: thickness * Math.tan(t1 - t2), grazing: Math.sin(t1) };
  }

  // Measured warp: inward displacement (CSS px) at every 0.5 CSS px from the edge, for shapes
  // whose half-height (S, CSS px) was measured. Between sizes we interpolate; outside, we scale.
  var NATIVE = {"regular":{"18.0":[3.58,17.91,8.15,8.15,6.41,5.45,4.49,3.7,2.9,2.36,1.81,1.27,0.93,0.6,0.26,0.22,0.18,0.15,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.11,0.0,0.0,0.0],"26.0":[9.52,25.91,13.36,13.36,11.82,10.6,9.38,8.21,7.04,6.19,5.34,4.49,3.88,3.27,2.66,2.22,1.78,1.34,0.9,0.75,0.6,0.45,0.3,0.15,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"36.0":[44.2,27.83,24.58,21.9,19.35,17.45,15.54,14.03,12.52,11.63,10.74,9.85,9.1,8.36,7.61,7.0,6.39,5.79,5.18,4.7,4.21,3.73,3.25,2.76,2.28,1.99,1.71,1.42,1.14,0.85,0.57,0.28,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"50.0":[55.38,38.8,35.39,31.28,28.59,26.16,23.72,21.89,20.07,18.64,17.21,15.78,14.49,13.2,11.91,10.95,10.0,9.04,8.08,7.42,6.76,6.1,5.43,4.77,4.11,3.68,3.24,2.81,2.38,1.94,1.51,1.07,0.64,0.58,0.51,0.45,0.38,0.32,0.26,0.19,0.13,0.06,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"70.0":[32.35,32.35,32.35,32.35,32.35,28.38,24.41,24.41,24.41,22.4,20.39,18.38,17.09,15.8,14.51,13.14,11.77,10.39,9.02,8.24,7.47,6.7,5.92,5.14,4.37,3.87,3.36,2.85,2.35,1.85,1.34,0.83,0.33,0.3,0.26,0.23,0.2,0.17,0.13,0.1,0.07,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]},"clear":{"18.0":[42.52,28.73,12.11,12.11,12.11,11.13,10.16,8.7,7.23,6.6,5.96,5.33,4.94,4.54,4.15,3.54,2.92,2.31,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,1.69,0.0,0.0,0.0],"26.0":[41.18,39.78,17.14,17.14,17.14,16.05,14.95,12.02,9.08,7.45,5.82,4.19,2.79,1.4,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"36.0":[35.93,34.01,35.45,24.58,24.58,22.52,20.46,19.3,18.14,16.97,15.8,14.63,12.95,11.28,9.6,8.56,7.52,6.48,5.44,4.89,4.35,3.8,3.25,2.71,2.16,1.89,1.62,1.35,1.08,0.81,0.54,0.27,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}};
  function tableAt(t, dist) {
    var i = dist * 2, i0 = Math.floor(i), f = i - i0;
    if (i0 >= t.length - 1) return 0;
    return t[i0] * (1 - f) + t[i0 + 1] * f;
  }
  var NATIVE_SETS = {};
  ['regular', 'clear'].forEach(function (k) {
    NATIVE_SETS[k] = Object.keys(NATIVE[k]).map(function (key) { return [Number(key), NATIVE[k][key]]; })
      .sort(function (a, b) { return a[0] - b[0]; });
  });
  // Control Center glass: inward shift (CSS px) per device px of depth (entry i = depth i/2 CSS px, i.e. one entry per device px).
  // Identical for every tile size measured (64-280px), so it is absolute, not relative to size.
  var THICK = [66.53, 59.2, 51.72, 45.43, 40.06, 35.53, 31.64, 28.2, 25.14, 22.28, 19.74, 17.45, 15.29, 13.35, 11.62, 10.03, 8.57, 7.28, 6.1, 5.0, 4.05, 3.21, 2.45, 1.8, 1.26, 0.83, 0.48, 0.23, 0.1, 0.03, 0];
  function thickDisp(S, dist, lam) {
    // measured on half-heights >= 32px; smaller shapes scale down so the bend stays inside the glass.
    // lam scales the whole lens (strength and width together), which is how it grows in and out.
    var k = Math.min(1, S / 32) * (lam == null ? 1 : lam);
    if (k <= 0) return 0;
    var i = Math.max(0, dist / k * 2), i0 = Math.floor(i), f = i - i0;
    if (i0 >= THICK.length - 1) return 0;
    return (THICK[i0] * (1 - f) + THICK[i0 + 1] * f) * k;
  }
  // Pressed knob lens (NSSwitch on macOS 27, phase-shifted gratings behind the window): the backdrop
  // is pulled OUTWARD, so the lens shows a shrunken view (about 0.75 at the centre line).
  // Device px of outward pull per device px of depth, for a lens 33 device px in half-height.
  var KNOB_LENS = [0, 0, 3.33, 5.74, 7.31, 8.37, 8.91, 8.95, 8.61, 8.18, 7.76, 7.31, 6.97, 6.63, 6.3, 6.0, 5.68, 5.38, 4.93,
    4.6, 4.27, 3.94, 3.6, 3.27, 2.94, 2.6, 2.27, 1.94, 1.6, 1.27, 0.94, 0.6, 0.27, 0];
  function knobDisp(S, dist) {
    var i = Math.max(0, dist / S * 33), i0 = Math.floor(i), f = i - i0;
    if (i0 >= KNOB_LENS.length - 1) return 0;
    return (KNOB_LENS[i0] * (1 - f) + KNOB_LENS[i0 + 1] * f) / 33 * S;
  }
  function nativeDisp(kind, S, dist, lam) {
    if (kind === 4) return -knobDisp(S, dist);
    if (kind === 3) return thickDisp(S, dist, lam);
    var e = NATIVE_SETS[kind === 2 ? 'clear' : 'regular'], n = e.length;
    if (S <= e[0][0]) { var k = S / e[0][0]; return tableAt(e[0][1], dist / k) * k; }
    if (S >= e[n - 1][0]) return tableAt(e[n - 1][1], dist);
    for (var i = 0; i < n - 1; i++) if (S <= e[i + 1][0]) {
      var f = (S - e[i][0]) / (e[i + 1][0] - e[i][0]);
      return tableAt(e[i][1], dist) * (1 - f) + tableAt(e[i + 1][1], dist) * f;
    }
    return 0;
  }
  // measured veil: grey level and opacity laid over the content, by size
  function nativeVeil(kind, S) {
    if (kind === 2) return { c: 85, a: 0.281 };
    var pts = [[18, 123, 0.375], [26, 123, 0.375], [36, 116, 0.406], [50, 104, 0.516], [70, 104, 0.531]];
    if (S <= pts[0][0]) return { c: pts[0][1], a: pts[0][2] };
    for (var i = 0; i < pts.length - 1; i++) if (S <= pts[i + 1][0]) {
      var f = (S - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
      return { c: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, a: pts[i][2] + (pts[i + 1][2] - pts[i][2]) * f };
    }
    return { c: 104, a: 0.531 };
  }
  // Measured rim: one device pixel just outside the shape darkens the backdrop, more where the
  // edge faces sideways (|normal.x| = 1) than where it faces up or down:
  // regular ~0.28 at the top rising to ~0.42 at the sides; clear ~0 at the top, ~0.55 at the sides.
  function nativeRimDark(kind, nx) {
    var a = Math.abs(nx);
    if (kind === 3) return 0.6 * Math.pow(a, 5);
    return kind === 2 ? 0.55 * Math.pow(a, 2.5) : 0.28 + 0.14 * a * a;
  }
  // knob lens edge, measured per device pixel inward from the outline (2x): a dark ring two device px
  // wide, then white light falling off over ~6 px
  var KNOB_RING = 0.5, KNOB_LIGHT = [0.21, 0.16, 0.056, 0.042, 0.03, 0.024, 0.018, 0.012, 0.008, 0.006, 0];
  function makeKnobRim(w, h, r, dpr, ins) {
    ins = ins || 0;
    var pad = 1, W = Math.ceil((w + 2 * pad) * dpr), H = Math.ceil((h + 2 * pad) * dpr), sc = dpr / 2;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d'), img = ctx.createImageData(W, H), d = img.data, hw = w / 2 - ins, hh = h / 2 - ins, rr = Math.max(0, Math.min(r - ins, hw, hh));
    for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) {
      var g = roundedRect((i + 0.5) / dpr - pad - w / 2, (j + 0.5) / dpr - pad - h / 2, hw, hh, rr);
      var u = g.dist * dpr / sc;                       // depth in 2x device px
      if (u < -0.5) continue;
      // ring: two device px, darker where the edge faces sideways (with a faint third px there);
      // light: only on edges facing up or down
      var ax = Math.abs(g.nx), ay = Math.abs(g.ny);
      var ring = Math.max(0, Math.min(1, u + 0.5)) * Math.max(0, Math.min(1, 2.5 - u)) * (KNOB_RING + 0.12 * ax)
        + Math.max(0, Math.min(1, u - 1.5)) * Math.max(0, Math.min(1, 3.5 - u)) * 0.2 * ax;
      var t = u - 2.5, k = (j * W + i) * 4, la = 0;
      if (t > -0.5 && t < KNOB_LIGHT.length - 1) { var t0 = Math.max(0, Math.floor(t)), f = Math.max(0, t - t0); la = (KNOB_LIGHT[t0] * (1 - f) + KNOB_LIGHT[t0 + 1] * f) * ay * ay; }
      var da = Math.min(1, ring), a = da + la * (1 - da);
      if (a <= 0) continue;
      var v = a > 0 ? Math.round(255 * la * (1 - da) / a) : 0;
      d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = Math.round(255 * a);
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }
  function makeRim(w, h, r, kind, dpr, ins) {
    if (kind === 4) return makeKnobRim(w, h, r, dpr, ins);
    var pad = 1, W = Math.ceil((w + 2 * pad) * dpr), H = Math.ceil((h + 2 * pad) * dpr);
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
    var hw = w / 2, hh = h / 2, rr = Math.min(r, hw, hh), px = 1 / dpr, band = 1 / dpr; // the line is one device pixel wide
    for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) {
      var X = (i + 0.5) / dpr - pad - hw, Y = (j + 0.5) / dpr - pad - hh;
      var g = kind === 3 ? contRect(X, Y, hw, hh, rr) : roundedRect(X, Y, hw, hh, rr);
      // overlap of this device pixel [dist - px/2, dist + px/2] with the band [-band, 0] outside the edge
      var lo = Math.max(g.dist - px / 2, -band), hi = Math.min(g.dist + px / 2, 0);
      var cov = Math.max(0, hi - lo) / px;
      if (cov <= 0) continue;
      var k = (j * W + i) * 4;
      d[k + 3] = Math.round(255 * cov * nativeRimDark(kind, g.nx));
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  // Measured tone response of regular glass (input 0..255 in steps of 8 -> output 0..1), by size.
  // Not a flat veil: content below ~115 passes almost unchanged, highlights compress toward a
  // ceiling that drops as the glass gets bigger, and the deepest shadows lift slightly.
  var NATIVE_TONE = {"18":[0.0784,0.109,0.1396,0.1663,0.193,0.2197,0.2463,0.2691,0.2919,0.3166,0.3413,0.3616,0.3769,0.4059,0.4337,0.4608,0.4988,0.5114,0.52,0.529,0.5353,0.5416,0.5485,0.5544,0.5603,0.5672,0.574,0.5789,0.5838,0.5887,0.5936,0.5968,0.5995],"26":[0.0784,0.109,0.1396,0.1663,0.193,0.2197,0.2463,0.2691,0.2919,0.3166,0.3413,0.3616,0.3769,0.4059,0.4337,0.4608,0.4988,0.5114,0.52,0.529,0.5353,0.5416,0.5485,0.5544,0.5603,0.5672,0.574,0.5789,0.5838,0.5887,0.5936,0.5968,0.5995],"36":[0.0784,0.1092,0.14,0.1668,0.1937,0.2185,0.2434,0.2683,0.2932,0.3161,0.339,0.358,0.3769,0.4059,0.4337,0.4588,0.491,0.5035,0.511,0.5173,0.5255,0.5333,0.5368,0.5426,0.5485,0.5534,0.5583,0.5632,0.5681,0.5721,0.576,0.5781,0.5799],"50":[0.0784,0.1099,0.1413,0.1688,0.1963,0.2199,0.2434,0.267,0.2906,0.3122,0.3338,0.3515,0.3692,0.3863,0.4141,0.4392,0.4635,0.4733,0.4796,0.4859,0.4922,0.4975,0.5024,0.5063,0.5102,0.5132,0.5161,0.5171,0.5181,0.5191,0.52,0.52,0.52],"70":[0.0784,0.111,0.1437,0.1723,0.201,0.2258,0.2506,0.2753,0.3001,0.3229,0.3457,0.3646,0.3835,0.4004,0.4149,0.4353,0.4596,0.4694,0.4757,0.4784,0.4839,0.4888,0.4938,0.4967,0.4996,0.5016,0.5036,0.5045,0.5055,0.5055,0.5055,0.5055,0.5055]};
  var TONE_SETS = Object.keys(NATIVE_TONE).map(function (k) { return [Number(k), NATIVE_TONE[k]]; }).sort(function (a, b) { return a[0] - b[0]; });
  function nativeTone(S) {
    var e = TONE_SETS, n = e.length;
    if (S <= e[0][0]) return e[0][1];
    if (S >= e[n - 1][0]) return e[n - 1][1];
    for (var i = 0; i < n - 1; i++) if (S <= e[i + 1][0]) {
      var f = (S - e[i][0]) / (e[i + 1][0] - e[i][0]);
      return e[i][1].map(function (v, j) { return v * (1 - f) + e[i + 1][1][j] * f; });
    }
  }

  // Adaptive tone of regular glass. The response slides with the local average brightness (mu,
  // a 20 px blur of the backdrop): out = C(in - mu) - C(0) + U(mu). C passes content darker than
  // its surroundings almost unchanged and compresses brighter content; U is the response to a
  // flat field. Both were measured per size; C is stored on x = 0.5 + 0.5*(in - mu).
  var NATIVE_ADAPT = {"18":{"C":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0049,0.0237,0.0424,0.0612,0.0799,0.0987,0.1174,0.1362,0.1549,0.1737,0.1924,0.2112,0.2299,0.2487,0.2674,0.2862,0.3049,0.3237,0.3424,0.3612,0.3809,0.4121,0.4394,0.4742,0.5,0.5121,0.5211,0.5285,0.5348,0.541,0.5473,0.5535,0.5598,0.566,0.5723,0.5785,0.5848,0.591,0.5973,0.6035,0.6098,0.616,0.6223,0.6285,0.6348,0.641,0.6473,0.6535,0.6598,0.666,0.6723,0.6785,0.6847,0.691,0.6972,0.7035,0.7097],"U":[0.0784,0.095,0.1116,0.1282,0.1448,0.1595,0.1742,0.1888,0.2035,0.2181,0.2328,0.2474,0.2621,0.2748,0.2875,0.3002,0.3129,0.3265,0.3402,0.3539,0.3676,0.3794,0.3911,0.4029,0.4146,0.4254,0.4362,0.4469,0.4576,0.4675,0.4773,0.487,0.4968,0.5066,0.5163,0.5261,0.5359,0.5448,0.5536,0.5624,0.5712,0.5791,0.5869,0.5948,0.6026,0.6088,0.6146,0.6205,0.6263,0.633,0.6398,0.6467,0.6535,0.6588,0.6637,0.6686,0.6734,0.6783,0.6832,0.6881,0.693,0.6965,0.6996,0.7028,0.7059]},"26":{"C":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0049,0.0237,0.0424,0.0612,0.0799,0.0987,0.1174,0.1362,0.1549,0.1737,0.1924,0.2112,0.2299,0.2487,0.2674,0.2862,0.3049,0.3237,0.3424,0.3612,0.3843,0.4121,0.4382,0.4703,0.5,0.5125,0.5223,0.5296,0.5387,0.541,0.5473,0.5535,0.5598,0.566,0.5723,0.5785,0.5848,0.591,0.5973,0.6035,0.6098,0.616,0.6223,0.6285,0.6348,0.641,0.6473,0.6535,0.6598,0.666,0.6723,0.6785,0.6848,0.691,0.6972,0.7035,0.7097],"U":[0.0784,0.095,0.1116,0.1282,0.1448,0.1595,0.1742,0.1888,0.2035,0.2181,0.2328,0.2474,0.2621,0.2748,0.2875,0.3002,0.3129,0.3265,0.3402,0.3539,0.3676,0.3794,0.3911,0.4029,0.4146,0.4254,0.4362,0.4469,0.4576,0.4675,0.4773,0.487,0.4968,0.5066,0.5163,0.5261,0.5359,0.5448,0.5536,0.5624,0.5712,0.5791,0.5869,0.5948,0.6026,0.6088,0.6146,0.6205,0.6263,0.633,0.6398,0.6467,0.6535,0.6588,0.6637,0.6686,0.6734,0.6783,0.6832,0.6881,0.693,0.6965,0.6996,0.7028,0.7059]},"36":{"C":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0049,0.0237,0.0424,0.0612,0.0799,0.0987,0.1174,0.1362,0.1549,0.1737,0.1924,0.2112,0.2299,0.2487,0.2674,0.2862,0.3049,0.3237,0.3424,0.3612,0.3804,0.4083,0.4395,0.4707,0.5,0.5121,0.5211,0.5286,0.5348,0.5411,0.5473,0.5535,0.5598,0.566,0.5723,0.5785,0.5848,0.591,0.5973,0.6035,0.6098,0.616,0.6223,0.6285,0.6348,0.641,0.6473,0.6535,0.6597,0.666,0.6722,0.6785,0.6847,0.691,0.6972,0.7035,0.7097],"U":[0.0784,0.095,0.1116,0.1282,0.1448,0.1595,0.1742,0.1888,0.2035,0.2172,0.2308,0.2445,0.2582,0.2719,0.2855,0.2992,0.3129,0.3256,0.3383,0.351,0.3637,0.3746,0.3853,0.3961,0.4068,0.4176,0.4283,0.4391,0.4498,0.4597,0.4694,0.4792,0.489,0.4979,0.5067,0.5155,0.5242,0.5322,0.54,0.5478,0.5556,0.5634,0.5713,0.5791,0.5869,0.5931,0.5989,0.6048,0.6107,0.6157,0.6206,0.6255,0.6304,0.6353,0.6401,0.645,0.6499,0.654,0.6579,0.6618,0.6657,0.6683,0.6703,0.6724,0.6745]},"50":{"C":[0.0564,0.069,0.0815,0.094,0.1065,0.119,0.1315,0.1441,0.1566,0.1691,0.1816,0.1941,0.2066,0.2191,0.2317,0.2442,0.2567,0.2692,0.2817,0.2942,0.3067,0.3193,0.3318,0.3443,0.3568,0.3693,0.3818,0.3943,0.4069,0.4278,0.4539,0.4789,0.5,0.5082,0.5145,0.5207,0.5235,0.525,0.5265,0.5281,0.5297,0.5312,0.5328,0.5344,0.5359,0.5375,0.539,0.5406,0.5422,0.5437,0.5453,0.5469,0.5484,0.55,0.5515,0.5531,0.5547,0.5562,0.5578,0.5594,0.5609,0.5625,0.564,0.5656,0.5672],"U":[0.0784,0.095,0.1116,0.1282,0.1448,0.1595,0.1742,0.1888,0.2035,0.2162,0.2289,0.2416,0.2543,0.267,0.2797,0.2924,0.3051,0.3169,0.3286,0.3403,0.352,0.3619,0.3717,0.3815,0.3912,0.401,0.4108,0.4205,0.4303,0.4383,0.4461,0.454,0.4618,0.4687,0.4756,0.4824,0.4892,0.4952,0.5011,0.5069,0.5128,0.5178,0.5227,0.5276,0.5325,0.5366,0.5405,0.5444,0.5483,0.5514,0.5543,0.5573,0.5602,0.5616,0.5625,0.5635,0.5645,0.5655,0.5664,0.5674,0.5684,0.5678,0.5668,0.5657,0.5647]},"70":{"C":[0.0804,0.0929,0.1054,0.1179,0.1304,0.1429,0.1554,0.1679,0.1804,0.1929,0.2054,0.2179,0.2304,0.2429,0.2554,0.2679,0.2804,0.2929,0.3054,0.3179,0.3304,0.3429,0.3554,0.3679,0.3804,0.3929,0.4054,0.4179,0.4304,0.4429,0.4579,0.4793,0.5,0.5082,0.5145,0.516,0.5175,0.5191,0.5206,0.5222,0.5238,0.5253,0.5269,0.5285,0.53,0.5316,0.5331,0.5347,0.5363,0.5378,0.5394,0.541,0.5425,0.5441,0.5456,0.5472,0.5488,0.5503,0.5519,0.5535,0.555,0.5566,0.5581,0.5597,0.5613],"U":[0.0784,0.095,0.1116,0.1282,0.1448,0.1595,0.1742,0.1888,0.2035,0.2162,0.2289,0.2416,0.2543,0.267,0.2797,0.2924,0.3051,0.3169,0.3286,0.3403,0.352,0.3619,0.3717,0.3815,0.3912,0.4001,0.4089,0.4177,0.4265,0.4344,0.4422,0.45,0.4578,0.4648,0.4716,0.4785,0.4853,0.4913,0.4972,0.503,0.5089,0.5139,0.5188,0.5237,0.5286,0.5318,0.5348,0.5377,0.5406,0.5428,0.5447,0.5467,0.5486,0.5498,0.5508,0.5518,0.5527,0.5529,0.5529,0.5529,0.5529,0.5521,0.5511,0.5501,0.549]}};
  var ADAPT_SETS = Object.keys(NATIVE_ADAPT).map(function (k) { return [Number(k), NATIVE_ADAPT[k]]; }).sort(function (a, b) { return a[0] - b[0]; });
  function nativeAdapt(S) {
    var e = ADAPT_SETS, n = e.length, mix = function (a, b, f) { return a.map(function (v, j) { return v * (1 - f) + b[j] * f; }); };
    if (S <= e[0][0]) return e[0][1];
    if (S >= e[n - 1][0]) return e[n - 1][1];
    for (var i = 0; i < n - 1; i++) if (S <= e[i + 1][0]) {
      var f = (S - e[i][0]) / (e[i + 1][0] - e[i][0]);
      return { C: mix(e[i][1].C, e[i + 1][1].C, f), U: mix(e[i][1].U, e[i + 1][1].U, f) };
    }
  }

  // measured colour retention of regular glass (chroma inside / chroma of the same colour outside)
  function nativeChroma(S) { return S <= 18 ? 1.08 : S <= 36 ? 1.08 - (S - 18) / 18 * 0.015 : S <= 50 ? 1.065 - (S - 36) / 14 * 0.065 : 0.99; }

  // Blur (CSS px). Measured from a real macOS 27 screen recording: content scrolling under a toolbar
  // capsule (half-height 18) traced frame by frame back to the uncovered content. Best fit is ~1px:
  // the glass is nearly sharp, which is what lets the edge warp read as liquid. (An earlier capture
  // from an off-screen test window measured ~6px; that look buried the warp and is no longer used.)
  function nativeBlur(kind, S) { if (kind === 4) return 0; if (kind === 3) return 3; return kind === 2 ? 0.6 : (S <= 26 ? 1 : Math.min(2, 1 + (S - 26) / 44)); }

  // Signed distance and outward normal for a rounded rectangle centred at 0,0.
  function roundedRect(px, py, hw, hh, rr) {
    var qx = Math.abs(px) - (hw - rr), qy = Math.abs(py) - (hh - rr), sd, nx, ny;
    if (qx > 0 && qy > 0) { var L = Math.hypot(qx, qy); sd = L - rr; nx = qx / L; ny = qy / L; }
    else if (qx > qy) { sd = qx - rr; nx = 1; ny = 0; }
    else { sd = qy - rr; nx = 0; ny = 1; }
    return { dist: -sd, nx: px < 0 ? -nx : nx, ny: py < 0 ? -ny : ny };
  }

  // Continuous ("squircle") corners, measured on Control Center tiles: the outline leaves the straight
  // edge 1.52866 r from the corner and curves in through three cubic Beziers (no curvature jump).
  // Used where a side is long enough to hold that run; when neither side is (a circle button), the
  // corner stays circular. The curve lies inside the circular corner of the same radius.
  var CONT = [[1.52866483, 0, 1.08849323, 0, 0.86840689, 0, 0.66993427, 0.065496],
    [0.66993427, 0.065496, 0.37282392, 0.16905899, 0.16905899, 0.37282392, 0.065496, 0.66993427],
    [0.065496, 0.66993427, 0, 0.86840689, 0, 1.08849323, 0, 1.52866483]];
  var contCache = {};
  function contPoly(hw, hh, r) {
    var key = hw + '|' + hh + '|' + r;
    if (contCache[key]) return contCache[key];
    var E = 1.52866483 * r, pts = null;
    if (r > 0 && (E <= hw || E <= hh)) {
      // corner frame: u along the horizontal edge from the corner, v down from it
      pts = [[hw, 0]];
      for (var q = 0; q < 3; q++) {
        var c = CONT[q];
        for (var t = (q ? 1 : 0); t <= 24; t++) {
          var a = t / 24, b = 1 - a, u = r * (b * b * b * c[0] + 3 * b * b * a * c[2] + 3 * b * a * a * c[4] + a * a * a * c[6]),
            v = r * (b * b * b * c[1] + 3 * b * b * a * c[3] + 3 * b * a * a * c[5] + a * a * a * c[7]);
          if (u > hw || v > hh) continue;
          pts.push([u, v]);
        }
      }
      var last = pts[pts.length - 1]; pts.push([last[0], hh]);
    }
    contCache[key] = pts;
    return pts;
  }
  // Signed distance (positive inside) and outward normal, like roundedRect, for continuous corners.
  function contRect(px, py, hw, hh, rr) {
    var P = contPoly(hw, hh, rr);
    if (!P) return roundedRect(px, py, hw, hh, rr);
    var u = hw - Math.abs(px), v = hh - Math.abs(py), E = 1.52866483 * rr;
    if (u >= E && v >= E) return roundedRect(px, py, hw, hh, rr);
    var best = 1e9, bu = 0, bv = 0;
    for (var i = 0; i < P.length - 1; i++) {
      var ax = P[i][0], ay = P[i][1], dx = P[i + 1][0] - ax, dy = P[i + 1][1] - ay, L = dx * dx + dy * dy;
      var t = L > 0 ? Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / L)) : 0;
      var qx = ax + dx * t, qy = ay + dy * t, d2 = (u - qx) * (u - qx) + (v - qy) * (v - qy);
      if (d2 < best) { best = d2; bu = qx; bv = qy; }
    }
    // inside test: below the curve at this u (the curve is monotone in u)
    var inside = u > 0 && v > 0, yc = 0;
    if (inside) {
      for (i = 0; i < P.length - 1; i++) {
        var u0 = P[i][0], u1 = P[i + 1][0];
        if ((u <= u0 && u >= u1) || (u >= u0 && u <= u1)) { yc = u0 === u1 ? Math.min(P[i][1], P[i + 1][1]) : P[i][1] + (P[i + 1][1] - P[i][1]) * (u - u0) / (u1 - u0); break; }
        if (i === P.length - 2) yc = hh;
      }
      inside = v >= yc;
    }
    var d = Math.sqrt(best), nu, nv;
    if (d > 1e-6) { nu = (bu - u) / d; nv = (bv - v) / d; if (!inside) { nu = -nu; nv = -nv; } }
    else { nu = 0; nv = -1; }
    // (nu, nv) points toward the outer edge (smaller u / v); map back to screen axes per quadrant
    return { dist: inside ? d : -d, nx: px < 0 ? nu : -nu, ny: py < 0 ? nv : -nv };
  }

  var LIGHT = { x: -0.55, y: -0.835 }; // key light from the upper left

  // The macOS glass edge: a thin bright lip just inside the rim that brightens whatever is behind
  // it (blue backdrop -> light-blue lip), strongest where the edge faces the upper-left or the
  // lower-right, plus a faint lighter band a few px deep where the glass reads as thick. Static.
  function edgeLight(dist, nx, ny) {
    if (dist < 0) return 0;
    var a = Math.abs(nx * -0.7071 + ny * -0.7071), lip = Math.exp(-dist / 0.8), band = Math.exp(-dist / 4);
    return lip * (0.4 + 0.6 * a * a * a) + band * 0.11;
  }
  // Control Center rim, measured per device px of depth (0..16) and per edge direction (elevation
  // of the outward normal above horizontal: 0, 15, ..., 90 deg). Applied as out = in*(1 + L) + 0.85*L:
  // a bright 1-2px lip on edges facing up or down, nothing on edges facing sideways.
  var THICK_LT = [[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],[0.02,0.02,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],[0.06,0.037,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],[0.1,0.07,0.005,0.004,0.004,0.005,0.004,0.003,0.001,0.001,0.001,0.001,0,0,0,0,0],[0.14,0.119,0.023,0.016,0.014,0.011,0.01,0.008,0.006,0.005,0.004,0.003,0.002,0.001,0.001,0,0],[0.25,0.193,0.092,0.036,0.028,0.023,0.018,0.014,0.011,0.009,0.007,0.005,0.003,0.001,0.001,0,0],[0.384,0.206,0.071,0.053,0.041,0.031,0.024,0.019,0.015,0.012,0.009,0.006,0.004,0.001,0.001,0,0]];
  function thickLight(distDev, nx, ny) {
    if (distDev < 0) return 0;
    var i = distDev - 0.5, i0 = Math.max(0, Math.floor(i)), f = Math.min(1, Math.max(0, i - i0));
    if (i0 >= 16) return 0;
    var e = Math.atan2(Math.abs(ny), Math.abs(nx)) / (Math.PI / 12), e0 = Math.min(5, Math.floor(e)), g = Math.min(1, e - e0);
    var row = function (r) { return r[i0] * (1 - f) + r[i0 + 1] * f; };
    return row(THICK_LT[e0]) * (1 - g) + row(THICK_LT[e0 + 1]) * g;
  }
  function lightURL(ctx, w, h, LT) {
    var img = ctx.createImageData(w, h), d = img.data;
    for (var k = 0; k < w * h; k++) { var v = Math.round(255 * Math.min(1, LT[k])); d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v; d[k * 4 + 3] = 255; }
    ctx.clearRect(0, 0, w, h); ctx.putImageData(img, 0, 0);
    return ctx.canvas.toDataURL();
  }
  function makeMaps(cw, ch, r, p) {
    // the map is built at the screen's real pixel density so edge detail survives on Retina
    var k0 = p.native ? Math.max(1, Math.min(3, Math.round(global.devicePixelRatio || 1))) : 1;
    var w = Math.round(cw * k0), h = Math.round(ch * k0);
    var n = w * h, DX = new Float32Array(n), DY = new Float32Array(n), SP = new Float32Array(n), LT = (p.edge || p.native === 3) ? new Float32Array(n) : null, CV = p.native === 3 ? new Float32Array(n) : null, max = 0.0001;
    // inset: the visible lens sits this far inside the element, so an outward-pulling lens has backdrop to pull from
    var ins = p.inset || 0, hw = cw / 2 - ins, hh = ch / 2 - ins, rr = Math.max(0, Math.min(r - ins, hw, hh)), S1 = Math.min(cw, ch) / 2 - ins;
    for (var j = 0; j < h; j++) {
      for (var i = 0; i < w; i++) {
        var g = roundedRect((i + 0.5) / k0 - cw / 2, (j + 0.5) / k0 - ch / 2, hw, hh, rr);
        var o = p.native ? { disp: g.dist < 0 && ins ? 0 : nativeDisp(p.native, S1, Math.max(0, g.dist)) * (p.native === 4 ? p.strength : 1), grazing: 0 }
          : edgeOptics(g.dist, p.bezel, p.thickness, p.ior, p.shape), idx = j * w + i;
        // light bends toward the inward normal, so we sample the backdrop further in
        DX[idx] = -g.nx * o.disp; DY[idx] = -g.ny * o.disp;
        if (p.native === 3) {
          var gc = contRect((i + 0.5) / k0 - hw, (j + 0.5) / k0 - hh, hw, hh, rr);
          LT[idx] = thickLight(gc.dist * k0, gc.nx, gc.ny);
          CV[idx] = Math.min(1, Math.max(0, gc.dist * k0 + 0.5));
        } else if (LT) LT[idx] = edgeLight(g.dist, g.nx, g.ny);
        if (Math.abs(o.disp) > max) max = Math.abs(o.disp);
        var facing = g.nx * LIGHT.x + g.ny * LIGHT.y;
        // Fresnel-like: reflection grows toward grazing angles; the far rim gets a weaker internal bounce
        SP[idx] = Math.pow(o.grazing, 3) * (facing > 0 ? facing : -facing * 0.35);
      }
    }
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
    for (var k = 0; k < n; k++) {
      d[k * 4] = 128 + DX[k] / max * 127; d[k * 4 + 1] = 128 + DY[k] / max * 127; d[k * 4 + 2] = 128; d[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    var dispURL = c.toDataURL();
    img = ctx.createImageData(w, h); d = img.data;
    for (k = 0; k < n; k++) { d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = 255; d[k * 4 + 3] = Math.min(1, SP[k]) * 255; }
    ctx.clearRect(0, 0, w, h); ctx.putImageData(img, 0, 0);
    var specURL = c.toDataURL();
    var maskURL = null;
    if (CV) {
      img = ctx.createImageData(w, h); d = img.data;
      for (k = 0; k < n; k++) { d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = 255; d[k * 4 + 3] = Math.round(255 * CV[k]); }
      ctx.clearRect(0, 0, w, h); ctx.putImageData(img, 0, 0); maskURL = c.toDataURL();
    }
    return { disp: dispURL, spec: specURL, light: LT ? lightURL(ctx, w, h, LT) : null, mask: maskURL, max: max };
  }

  // Displacement map alone, for Control Center glass at lens scale lam (used while it grows in / out).
  function thickDispMap(cw, ch, r, lam) {
    var k0 = Math.max(1, Math.min(3, Math.round(global.devicePixelRatio || 1)));
    var w = Math.round(cw * k0), h = Math.round(ch * k0), n = w * h, DX = new Float32Array(n), DY = new Float32Array(n), max = 0.0001;
    var hw = cw / 2, hh = ch / 2, rr = Math.min(r, hw, hh), S = Math.min(cw, ch) / 2;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var g = roundedRect((i + 0.5) / k0 - hw, (j + 0.5) / k0 - hh, hw, hh, rr), d = thickDisp(S, Math.max(0, g.dist), lam), idx = j * w + i;
      DX[idx] = -g.nx * d; DY[idx] = -g.ny * d; if (d > max) max = d;
    }
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'), img = ctx.createImageData(w, h), dd = img.data;
    for (var t = 0; t < n; t++) { dd[t * 4] = 128 + DX[t] / max * 127; dd[t * 4 + 1] = 128 + DY[t] / max * 127; dd[t * 4 + 2] = 128; dd[t * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return { disp: c.toDataURL(), max: max };
  }

  function ensureSvg() {
    if (svg) return svg;
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    svg.appendChild(document.createElementNS(NS, 'defs'));
    document.body.appendChild(svg);
    return svg;
  }
  function el(name, attrs) { var n = document.createElementNS(NS, name); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }
  function radiusPx(s) {
    var v = getComputedStyle(s.el).borderTopLeftRadius || '0';
    var n = parseFloat(v) || 0;
    return /%/.test(v) ? n / 100 * Math.min(s.w, s.h) : n;
  }
  // Preset from data-meniscus, overridden by --liqe-thickness, --liqe-ior, --liqe-bezel,
  // --liqe-frost, --liqe-dispersion and --liqe-specular (custom properties inherit).
  function params(s) {
    var base = PROFILES[s.profile], out = {}, cs = getComputedStyle(s.el);
    for (var k in base) {
      var v = parseFloat(cs.getPropertyValue('--liqe-' + k));
      out[k] = isFinite(v) ? v : base[k];
    }
    return out;
  }
  var KEEP = {
    R: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    G: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    B: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
  };
  /* ---------- Fusion: several shapes rendered as one liquid surface ----------
     Measured on native glass (two 72 pt circles in one container): shapes bulge toward each other
     before touching, a neck forms and keeps growing as they settle, and when they separate the neck
     stretches before it snaps. Modelled as a smooth union of rounded rectangles, k = 0.77 x spacing,
     doubled while the shapes move apart. */
  function sminPoly(a, b, k) { if (k <= 0) return Math.min(a, b); var h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; }
  function makeGroupMaps(cw, ch, blobs, k, kind, k0, edge) {
    var w = Math.max(1, Math.round(cw * k0)), h = Math.max(1, Math.round(ch * k0)), n = w * h;
    var SD = new Float32Array(n), SZ = new Float32Array(n);
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var X = (i + 0.5) / k0, Y = (j + 0.5) / k0, d = 1e9, best = 1e9, size = 0;
      for (var q = 0; q < blobs.length; q++) {
        var b = blobs[q], g = roundedRect(X - (b.x + b.w / 2), Y - (b.y + b.h / 2), b.w / 2, b.h / 2, Math.min(b.r, b.w / 2, b.h / 2));
        var sd = -g.dist;
        d = q === 0 ? sd : sminPoly(d, sd, k);
        if (sd < best) { best = sd; size = Math.min(b.w, b.h) / 2; }
      }
      SD[j * w + i] = d; SZ[j * w + i] = size;
    }
    var DX = new Float32Array(n), DY = new Float32Array(n), LT = new Float32Array(n), max = 0.0001;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'), mimg = ctx.createImageData(w, h), md = mimg.data, rimg = ctx.createImageData(w, h), rd = rimg.data;
    for (j = 0; j < h; j++) for (i = 0; i < w; i++) {
      var idx = j * w + i, sdv = SD[idx];
      // outward normal from the distance field's gradient
      var gx = SD[j * w + Math.min(w - 1, i + 1)] - SD[j * w + Math.max(0, i - 1)];
      var gy = SD[Math.min(h - 1, j + 1) * w + i] - SD[Math.max(0, j - 1) * w + i];
      // un-normalised gradient (central difference over 2 cells): its length is ~1 on smooth edges and
      // falls toward 0 on ridges (e.g. the symmetry line of a neck), so the warp fades there instead of
      // flipping direction and leaving a seam
      gx *= k0 / 2; gy *= k0 / 2;
      var gl = Math.hypot(gx, gy), sc = gl > 1 ? 1 / gl : 1, nx = gx * sc, ny = gy * sc;
      var dist = Math.max(0, -sdv), disp = sdv < 0.5 ? nativeDisp(kind, SZ[idx], dist) : 0;
      DX[idx] = -nx * disp; DY[idx] = -ny * disp; if (disp > max) max = disp;
      LT[idx] = sdv < 0 ? (kind === 3 ? thickLight(-sdv * k0, nx, ny) : edgeLight(-sdv, nx, ny)) * Math.min(1, gl) : 0;
      var cov = Math.min(1, Math.max(0, 0.5 - sdv * k0));           // shape coverage for the mask
      md[idx * 4] = md[idx * 4 + 1] = md[idx * 4 + 2] = 255; md[idx * 4 + 3] = Math.round(255 * cov);
      // rim: one device pixel just outside the edge, darker where the edge faces sideways
      var lo = Math.max(sdv - 0.5 / k0, 0), hi2 = Math.min(sdv + 0.5 / k0, 1 / k0), rc = Math.max(0, hi2 - lo) * k0;
      if (rc > 0) rd[idx * 4 + 3] = Math.round(255 * rc * nativeRimDark(kind, nx));
    }
    ctx.putImageData(mimg, 0, 0); var maskURL = c.toDataURL();
    ctx.clearRect(0, 0, w, h); ctx.putImageData(rimg, 0, 0); var rimURL = c.toDataURL();
    var dimg = ctx.createImageData(w, h), dd = dimg.data;
    for (var t = 0; t < n; t++) { dd[t * 4] = 128 + DX[t] / max * 127; dd[t * 4 + 1] = 128 + DY[t] / max * 127; dd[t * 4 + 2] = 128; dd[t * 4 + 3] = 255; }
    ctx.putImageData(dimg, 0, 0); var dispURL = c.toDataURL();
    return { disp: dispURL, mask: maskURL, rim: rimURL, light: (edge || kind === 3) ? lightURL(ctx, w, h, LT) : null, max: max };
  }

  function buildFilter(s) {
    var p = params(s), w = Math.max(1, Math.round(s.w)), h = Math.max(1, Math.round(s.h)), r = Math.round(radiusPx(s));
    // keep the centre optically flat: the rim never covers more than 60% of the half-height
    p.bezel = Math.max(4, Math.min(p.bezel, Math.min(w, h) / 2 * (p.reach || 0.6)));
    if (p.depth > 0) p.thickness = p.depth * p.bezel;
    if (p.native) {
      var S0 = s.group && s.group.blobs.length ? Math.min(s.group.blobs[0].w, s.group.blobs[0].h) / 2 : Math.min(w, h) / 2, veil = p.native === 2 ? nativeVeil(p.native, S0) : { c: 0, a: 0 };
      p.frost = nativeBlur(p.native, S0);
      s.el.style.setProperty('--liqe-veil', veil.a.toFixed(3));
      s.el.style.setProperty('--liqe-veil-c', Math.round(veil.c) + ',' + Math.round(veil.c) + ',' + Math.round(veil.c));
      var rimKey = [w, h, r, p.native, global.devicePixelRatio].join('|');
      if (!s.group && s.rimKey !== rimKey) {
        s.rimKey = rimKey;
        s.el.style.setProperty('--liqe-rim-img', 'url(' + makeRim(w, h, r, p.native, Math.max(1, Math.round(global.devicePixelRatio || 1)), p.inset) + ')');
      }
    }
    // Edge lip is opt-in: data-edge="lip" on the glass or any ancestor (macOS doesn't draw it everywhere)
    var edgeHost = s.el.closest ? s.el.closest('[data-edge]') : null;
    p.edge = !!(p.native && p.native !== 3 && edgeHost && edgeHost.getAttribute('data-edge') === 'lip');
    p.noEdge = !!(edgeHost && edgeHost.getAttribute('data-edge') === 'none');
    s.el.classList.toggle('liqe--native', !!p.native);
    var key = [w, h, r, p.thickness, p.ior, p.bezel, p.shape, p.frost, p.dispersion, p.specular, p.sat, p.edge ? 1 : 0, p.noEdge ? 1 : 0, s.group ? s.group.ver : 0].join('|');
    s.params = p;
    if (s.key === key) return;
    s.key = key;
    var maps;
    if (s.group) {
      var G = s.group, k0 = G.moving ? 1 : Math.max(1, Math.min(2, Math.round(global.devicePixelRatio || 1)));
      maps = makeGroupMaps(w, h, G.blobs, G.k * (G.splitting ? 2 : 1), p.native || 1, k0, p.edge);
      s.el.style.webkitMaskImage = s.el.style.maskImage = 'url(' + maps.mask + ')';
      s.el.style.webkitMaskSize = s.el.style.maskSize = '100% 100%';
      if (G.rimEl) G.rimEl.style.backgroundImage = 'url(' + maps.rim + ')';
    } else maps = makeMaps(w, h, r, p);
    var S = (2 * maps.max).toFixed(2);
    if (!s.filter) { s.filter = el('filter', { id: s.id }); ensureSvg().firstChild.appendChild(s.filter); }
    var f = s.filter;
    while (f.firstChild) f.removeChild(f.firstChild);
    f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
    f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
    function add(name, attrs) { var n = el(name, attrs); f.appendChild(n); return n; }
    function image(href, result) {
      var n = add('feImage', { x: 0, y: 0, width: w, height: h, result: result, preserveAspectRatio: 'none' });
      n.setAttribute('href', href); n.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
      return n;
    }
    var fx = s.fx = { w: w, h: h, r: r, frost: p.frost, lamMaps: {} };
    fx.blur = add('feGaussianBlur', { 'in': 'SourceGraphic', stdDeviation: p.frost, result: 'b' });
    fx.img = image(maps.disp, 'm'); fx.lamMaps[1] = { disp: maps.disp, max: maps.max };
    if (p.dispersion > 0.001) {
      // chromatic dispersion: red bends least, blue bends most
      [['R', 1 - p.dispersion], ['G', 1], ['B', 1 + p.dispersion]].forEach(function (c) {
        add('feDisplacementMap', { 'in': 'b', in2: 'm', scale: (S * c[1]).toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + c[0] });
        add('feColorMatrix', { 'in': 'd' + c[0], type: 'matrix', values: KEEP[c[0]], result: 'k' + c[0] });
      });
      add('feBlend', { 'in': 'kR', in2: 'kG', mode: 'screen', result: 'kRG' });
      add('feBlend', { 'in': 'kRG', in2: 'kB', mode: 'screen', result: 'd' });
    } else {
      fx.disp = add('feDisplacementMap', { 'in': 'b', in2: 'm', scale: S, xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' });
    }
    add('feColorMatrix', { 'in': 'd', type: 'saturate', values: p.sat, result: 'sat' });
    if (p.native === 3) {
      // measured: luminance -> 32/255 + 0.61 Y, colour around it x1.08 (one linear matrix)
      var kk = 1.08, kl = 0.61 - kk, LR = 0.2126, LG = 0.7152, LB = 0.0722, off = (32 / 255).toFixed(4);
      var row = function (c) { return [kl * LR + (c === 0 ? kk : 0), kl * LG + (c === 1 ? kk : 0), kl * LB + (c === 2 ? kk : 0)].map(function (v) { return v.toFixed(4); }).join(' ') + ' 0 ' + off; };
      add('feColorMatrix', { 'in': 'sat', type: 'matrix', values: row(0) + '  ' + row(1) + '  ' + row(2) + '  0 0 0 1 0', result: 'sat' });
    }
    if (p.native === 1) {
      var tb = nativeAdapt(S0 || Math.min(w, h) / 2);
      var table = function (inp, res, values) {
        var ct = add('feComponentTransfer', { 'in': inp, result: res });
        ['feFuncR', 'feFuncG', 'feFuncB'].forEach(function (fn) { ct.appendChild(el(fn, typeof values === 'string' ? { type: 'table', tableValues: values } : values)); });
      };
      // tone-map brightness only; colour is carried over separately (measured: Apple keeps chroma)
      var LUMA = '0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 0 1';
      add('feColorMatrix', { 'in': 'sat', type: 'matrix', values: LUMA, result: 'Y' });
      add('feGaussianBlur', { 'in': 'SourceGraphic', stdDeviation: 20, edgeMode: 'duplicate', result: 'mu0' });
      add('feColorMatrix', { 'in': 'mu0', type: 'matrix', values: LUMA, result: 'mu' });
      table('mu', 'muInv', { type: 'linear', slope: -1, intercept: 1 });
      // 0.5*Y + 0.5*(1 - mu) = 0.5 + 0.5*(Y - mu), with alpha staying exactly 1
      add('feComposite', { 'in': 'Y', in2: 'muInv', operator: 'arithmetic', k1: 0, k2: 0.5, k3: 0.5, k4: 0, result: 'dmix' });
      table('dmix', 'cd', tb.C.join(' '));
      table('mu', 'um', tb.U.join(' '));
      add('feComposite', { 'in': 'cd', in2: 'um', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: -0.5, result: 'Yt' });
      // chroma = 0.5 + 0.5*(in - Y); out = Yt + k*(in - Y)
      table('Y', 'Yinv', { type: 'linear', slope: -1, intercept: 1 });
      add('feComposite', { 'in': 'sat', in2: 'Yinv', operator: 'arithmetic', k1: 0, k2: 0.5, k3: 0.5, k4: 0, result: 'chr' });
      var kc = nativeChroma(S0 || Math.min(w, h) / 2);
      add('feComposite', { 'in': 'Yt', in2: 'chr', operator: 'arithmetic', k1: 0, k2: 1, k3: 2 * kc, k4: -kc, result: 'sat' });
    }
    if (p.native === 3 && maps.light && !p.noEdge) {
      image(maps.light, 'lt');
      fx.rim = add('feComposite', { 'in': 'sat', in2: 'lt', operator: 'arithmetic', k1: 1, k2: 1, k3: 0.85, k4: 0, result: 'sat' });
    } else if (p.edge && maps.light) {
      // edge lip: out = in * (1 + 1.1 L) + 0.38 L  (keeps the backdrop's hue, lifts it toward white)
      image(maps.light, 'lt');
      add('feComposite', { 'in': 'sat', in2: 'lt', operator: 'arithmetic', k1: 1.1, k2: 1, k3: 0.38, k4: 0, result: 'sat' });
    }
    if (p.native === 3 && !s.group) {
      // appear / dismiss mix: glass over what is behind it (k2 = glass amount); 1 at rest
      fx.mix = add('feComposite', { 'in': 'sat', in2: 'b', operator: 'arithmetic', k1: 0, k2: 1, k3: 0, k4: 0, result: 'sat' });
    }
    if (!s.group && maps.mask) {
      // clip to the continuous outline (the CSS circular corner, slightly larger, stays as the outer clip)
      image(maps.mask, 'cm');
      add('feComposite', { 'in': 'sat', in2: 'cm', operator: 'in', result: 'sat' });
    }
    if (p.specular > 0.001) {
      image(maps.spec, 'sp');
      add('feColorMatrix', { 'in': 'sp', type: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ' + p.specular + ' 0', result: 'spk' });
      add('feComposite', { 'in': 'spk', in2: 'sat', operator: 'over' });
    }
    if (s.pose) pose(s, s.pose.lam, s.pose.a, s.pose.closing);
  }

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

  /* ---------- Guard ---------- */
  // Adaptive ink (data-ink="auto"): real glass stays clear and changes its text instead of
  // turning opaque. Guard tries light ink on a dark wash and dark ink on a light wash, and
  // keeps whichever needs the least tint. A small margin stops it flickering between the two.
  var INK = {
    light: { ink: '#ffffff', tint: '#0b0d1a', halo: 'rgba(0, 0, 0, .35)', inkL: 1, tintL: 0.0037 },
    dark: { ink: '#0b0d1a', tint: '#ffffff', halo: 'rgba(255, 255, 255, .45)', inkL: 0.0037, tintL: 1 }
  };
  function guard(s, immediate) {
    var lvl = reducedT ? 'solid' : (s.el.getAttribute('data-guard') || 'auto');
    var cs = getComputedStyle(s.el);
    var samples = null;
    if (s.opts.sample) { try { samples = s.opts.sample(s.el.getBoundingClientRect()); } catch (e) { samples = null; } }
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
        var srt = samples.slice().sort(function (x, y) { return x - y; }), med = srt[srt.length >> 1];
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
    s.alpha = (immediate || calm || s.alpha == null) ? a : s.alpha + (a - s.alpha) * (a > s.alpha ? 0.85 : 0.2);
    s.el.style.setProperty('--liqe-tint-a', s.alpha.toFixed(3));
    s.ratio = samples && samples.length ? worstRatio(samples, textL, tintL, s.alpha, glow) : null;
    s.target = target;
    s.level = lvl;
  }

  // Guard for ordinary pages: probe a grid of points under the surface and read what's
  // behind it. An element can declare its average luminance with data-liqe-lum (images,
  // canvases); otherwise the first solid background colour underneath is used.
  function domSampler(el) {
    return function (rect) {
      var out = [], cols = 6, rows = 3;
      for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
        var x = rect.left + (i + 0.5) / cols * rect.width, y = rect.top + (j + 0.5) / rows * rect.height;
        if (x < 0 || y < 0 || x >= global.innerWidth || y >= global.innerHeight) continue;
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

  /* ---------- springs ---------- */
  function spring(o) {
    var x = o.from, v = o.v || 0, k = o.k || 300, c = o.c || 26, to = o.to, eps = o.eps || 0.01, last = performance.now(), acc = 0, alive = true, raf;
    if (calm && !o.ignoreCalm) { o.onUpdate(to, 0); if (o.onDone) o.onDone(); return { stop: function () {}, get v() { return 0; } }; }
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
    if (calm || !s.el.hasAttribute('data-ripple')) return;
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
      if (s.crisp || calm) return;
      anim('pr', { from: s.pr, to: 1, k: 900, c: 48, eps: 0.002, onUpdate: function (x) { s.pr = x; render(s); } });
    }
    function pressOut() {
      e0.classList.remove('liqe--lit');
      if (s.crisp && s.pr === 0) return;
      if (calm) { s.pr = 0; render(s); return; }
      // a quick tap barely presses in before release, so give it a push: it still dips visibly, then swells and settles
      var v = s.pr < 0.5 ? 16 * (1 - s.pr) : 0;
      anim('pr', { from: s.pr, to: 0, v: v, k: 420, c: 13, eps: 0.002, onUpdate: function (x) { s.pr = x; render(s); } });
    }
    e0.addEventListener('pointerdown', function (e) {
      if ((e.button !== 0 && e.pointerType === 'mouse') || disabled()) return;
      // follow the pointer on window so fast drags and outside releases are never lost
      pressed = e.pointerId;
      s.crisp = e.pointerType === 'mouse';
      global.addEventListener('pointermove', move);
      global.addEventListener('pointerup', up);
      global.addEventListener('pointercancel', up);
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
        if (calm || pressed != null || e.pointerType !== 'mouse') return;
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
      if (!calm) {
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
      global.removeEventListener('pointermove', move);
      global.removeEventListener('pointerup', up);
      global.removeEventListener('pointercancel', up);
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
    if (calm) return node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 }).finished;
    if (s && s.fx && s.fx.mix && s.el.style.backdropFilter) return playCC(s, true);
    node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60, easing: 'linear' });
    return node.animate([{ transform: 'scale(1.06)' }, { transform: 'none' }], { duration: 120, easing: SETTLE }).finished;
  }
  function hide(node) {
    var s = find(node);
    if (!calm && s && s.fx && s.fx.mix && s.el.style.backdropFilter) {
      return playCC(s, false).then(function () { node.hidden = true; s.pose = null; s.el.removeAttribute('data-appearing'); s.key = null; refresh(s); });
    }
    var a = calm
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
        target[i] = calm ? 1 : (dd < reach ? 1 + (max - 1) * Math.pow(Math.cos(dd / reach * Math.PI / 2), 2) : 1);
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
  // The funnel lives in screen space: straight sides near the window that curve into the target's
  // width just above it. The window slides down through it, so each slice narrows only when it
  // reaches the neck (the top edge stays wide until it gets there), as in the native effect.
  function smooth(x) { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }
  function genieFrames(E, T, steps, rows) {
    var W = E.width, H = E.height, frames = [];
    var neckTop = Math.min(T.top, E.bottom + 1), span = Math.max(1, neckTop - E.top);
    for (var k = 0; k <= steps; k++) {
      var t = k / steps;
      var form = smooth(t / 0.4);                 // the funnel forms during the first 40%
      var move = smooth((t - 0.22) / 0.78);       // then the window travels down into the target
      var sy = 1 + (Math.max(0.04, T.height / H) - 1) * move;
      var ty = (T.bottom - E.bottom) * move;
      var left = [], right = [];
      for (var j = 0; j <= rows; j++) {
        var v = j / rows, y = E.bottom + ty - (1 - v) * H * sy;        // this slice's screen y
        var f = smooth(Math.pow(Math.max(0, (y - E.top) / span), 1.6)) * form; // curve tightens near the neck
        var L = E.left + (T.left - E.left) * f, R = E.right + (T.right - E.right) * f;
        left.push((L - E.left).toFixed(1) + 'px ' + (v * H).toFixed(1) + 'px');
        right.push((R - E.left).toFixed(1) + 'px ' + (v * H).toFixed(1) + 'px');
      }
      frames.push({
        clipPath: 'polygon(' + left.concat(right.reverse()).join(', ') + ')',
        transform: 'translateY(' + ty.toFixed(1) + 'px) scaleY(' + sy.toFixed(4) + ')',
        opacity: t > 0.9 ? (1 - (t - 0.9) / 0.1 * 0.7).toFixed(3) : 1,
        offset: t
      });
    }
    return frames;
  }
  function genie(node, targetEl, opts) {
    opts = opts || {};
    var reverse = !!opts.reverse, dur = opts.duration || 520, fill = opts.fill || 'none';
    if (calm) {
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
    if (calm) return node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }).finished;
    return node.animate([{ transform: off }, { transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.16, .84, .3, 1)' }).finished;
  }
  function slideOut(node, to) {
    var off = to === 'left' ? 'translateX(calc(-100% - 24px))' : to === 'top' ? 'translateY(calc(-100% - 24px))' : 'translateX(calc(100% + 24px))';
    var a = calm ? node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 })
      : node.animate([{ transform: 'none' }, { transform: off }], { duration: 260, easing: 'cubic-bezier(.5, 0, .9, .5)' });
    a.onfinish = function () { node.hidden = true; };
    return a.finished;
  }

  /* ---------- lifecycle ---------- */
  // The refraction budget counts only surfaces on screen, so a glass button scrolled out of
  // view frees its slot for the sheet or bar that's actually visible.
  function inView(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < global.innerHeight && r.left < global.innerWidth;
  }
  function applyRefraction(s) {
    var rank = 0;
    for (var i = 0; i < surfaces.length && surfaces[i] !== s; i++) if (surfaces[i].refracting && inView(surfaces[i].el)) rank++;
    var can = refractSupported && !reducedT && !!PROFILES[s.profile] && rank < maxRefract && s.w > 0 && s.h > 0 && inView(s.el);
    if (can === s.refracting && (!can || s.key)) { if (can) buildFilter(s); return; }
    if (can) { buildFilter(s); s.el.style.backdropFilter = 'url(#' + s.id + ')'; }
    else { s.el.style.backdropFilter = ''; }
    s.refracting = can;
    s.el.classList.toggle('liqe--refract', can);
  }
  function refresh(s) {
    s.w = s.el.offsetWidth; s.h = s.el.offsetHeight;
    s.profile = s.el.getAttribute('data-meniscus') || 'soft';
    s.refracting = s.refracting && !!s.key;
    applyRefraction(s);
    s.el.classList.toggle('liqe--solid', reducedT);
    if (s.snapBottom) { s.ty = dockBottom(s.el); render(s); }
    guard(s, true);
  }
  var budgetQueued = false;
  global.addEventListener('scroll', function () {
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
  var ro = global.ResizeObserver ? new ResizeObserver(function (entries) {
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
    this.x = 0; this.y = 0; this.onframe = null;
  }
  Knob.prototype.press = function (on) {
    if (on === this.down) return;
    this.down = on; var sp = this.spec;
    this.t0 = performance.now();
    this.offW = tabFind(on ? sp.pressW : sp.relW, this.w);
    this.offG = tabFind(on ? sp.pressG : sp.relG, this.g);
    if (on && !this.mounted && !calm) {
      this.glass.classList.add('liqe'); this.glass.setAttribute('data-meniscus', 'knob'); this.glass.setAttribute('data-guard', 'none');
      mount(this.glass); this.mounted = true;
    }
    this.kick();
  };
  Knob.prototype.kick = function () { var me = this; if (!this.raf) this.raf = requestAnimationFrame(function f(now) { me.raf = 0; me.frame(now); }); };
  Knob.prototype.frame = function (now) {
    var sp = this.spec, ms = now - this.t0;
    if (calm) { this.w = this.down ? 0.2 : 1; this.g = 0; }
    else {
      this.w = tab(this.down ? sp.pressW : sp.relW, ms + this.offW);
      this.g = tab(this.down ? sp.pressG : sp.relG, ms + this.offG);
    }
    var busy = this.onframe ? this.onframe(now) : false;
    this.paint();
    var settled = this.down ? (this.g >= 1 && this.w <= 0) : (this.g <= 0 && this.w >= 1);
    if (!settled || busy) this.kick();
    else if (!this.down && this.mounted) {
      global.Liqe.unmount(this.glass); this.glass.className = 'liqe-knob-glass'; this.glass.removeAttribute('style'); this.mounted = false;
    }
  };
  Knob.prototype.paint = function () {
    var sp = this.spec, g = this.g;
    var sx = (sp.rest[0] + (sp.lens[0] - sp.rest[0]) * g) / sp.lens[0], sy = (sp.rest[1] + (sp.lens[1] - sp.rest[1]) * g) / sp.lens[1];
    this.el.style.transform = 'translate(' + this.x.toFixed(2) + 'px,' + this.y.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    this.face.style.opacity = this.w.toFixed(3);
    var host = this.el.parentNode || this.el;
    host.style.setProperty('--liqe-press', (1 - this.w).toFixed(3));
    host.style.setProperty('--liqe-lens', g.toFixed(3));
  };

  function hideInput(input) { input.classList.add('liqe-ctl-input'); }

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
        if (calm) { pos = target; }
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
  var CHECK = { rest: [16, 16], lens: [22, 22], pressW: KNOB.sl.pressW, pressG: KNOB.sl.pressG, relW: KNOB.sl.relW, relG: KNOB.sl.relG,
    fillOn: [0, 250], tickOn: [90, 300], tickOff: [0, 120], fillOff: [0, 170], tint: 0.3,
    // radio: the dot drops in on a spring once the blue has started, and shrinks out on the way off
    dotDelay: 70, dotW: 24, dotZ: 0.5, dotOff: [0, 140] };
  function springStep(t, w, z) {
    if (t <= 0) return 0; if (t > 0.6) return 1;
    var wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t));
  }
  var TICK_LEN = 13.4;   // M3.9 8.6 L6.95 12.05 L11.3 5.45: 4.6 + 7.9
  function ease(x) { x = Math.max(0, Math.min(1, x)); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  function easeOut(x) { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3); }
  /* Radio: the same lift; on release the white dot drops in on a small spring while the blue spreads,
     and the radio that loses the selection shrinks its dot out and drains at the same moment. */
  function makeCheck(input) { return makeMark(input, false); }
  function makeRadio(input) { return makeMark(input, true); }
  function makeMark(input, radio) {
    if (input.__liqe) return input.__liqe;
    var wrap = document.createElement('span'); wrap.className = 'liqe-checkbox' + (radio ? ' liqe-checkbox--radio' : '');
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input); hideInput(input);
    var el = document.createElement('span'); el.className = 'liqe-knob liqe-knob--cb' + (radio ? ' liqe-knob--rb' : ''); el.setAttribute('aria-hidden', 'true');
    var glass = document.createElement('span'); glass.className = 'liqe-knob-glass';
    var fill = document.createElement('span'); fill.className = 'liqe-check-fill';
    var blue = document.createElement('span'); blue.className = 'liqe-check-on'; fill.appendChild(blue);
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'liqe-check-tick');
    var path = document.createElementNS(NS, 'path'); path.setAttribute('d', 'M3.9 8.6L6.95 12.05L11.3 5.45'); svg.appendChild(path);
    var dash = document.createElementNS(NS, 'path'); dash.setAttribute('d', 'M4 8H12'); dash.setAttribute('class', 'liqe-check-dash'); svg.appendChild(dash);
    var dot = document.createElement('span'); dot.className = 'liqe-radio-dot';
    el.appendChild(glass); el.appendChild(fill); el.appendChild(radio ? dot : svg); wrap.appendChild(el);
    var k = new Knob(el, CHECK); k.face = fill;
    // v = blue coverage 0..1, d = tick drawn 0..1; animated from the value they had when the change came
    var on = input.checked || input.indeterminate, v = on ? 1 : 0, d = on ? 1 : 0, v0 = v, d0 = d, tc = -1e9, dir = on;
    function draw() {
      if (radio) {
        dot.style.transform = d >= 1 ? '' : 'scale(' + Math.max(0, d).toFixed(3) + ')';
        dot.style.visibility = d <= 0.01 ? 'hidden' : '';
      }
      blue.style.clipPath = v >= 1 ? '' : 'circle(' + (v * 72).toFixed(2) + '% at 50% 50%)';
      blue.style.visibility = v <= 0 ? 'hidden' : '';
      var tickShown = input.indeterminate ? 0 : d, dashShown = input.indeterminate ? d : 0;
      // the round cap would show a dot before the stroke has length: fade the first 15% in
      path.style.strokeDashoffset = (TICK_LEN * (1 - tickShown)).toFixed(2);
      path.style.visibility = tickShown <= 0 ? 'hidden' : ''; path.style.opacity = Math.min(1, tickShown / 0.15).toFixed(3);
      dash.style.strokeDashoffset = (8 * (1 - dashShown)).toFixed(2);
      dash.style.visibility = dashShown <= 0.04 ? 'hidden' : '';
      // the pressed box stays faintly the colour of its value, so the glass reads as that box lifted
      wrap.style.setProperty('--liqe-cb-tint', (CHECK.tint * (1 - k.w)).toFixed(3)); wrap.style.setProperty('--liqe-cb-v', v.toFixed(3));
    }
    k.onframe = function (now) {
      var ms = now - tc, C = CHECK;
      if (calm) { v = dir ? 1 : 0; d = v; }
      else if (dir) {
        v = v0 + (1 - v0) * easeOut((ms - C.fillOn[0]) / (C.fillOn[1] - C.fillOn[0]));
        if (radio) { var st = (ms - C.dotDelay) / 1000; d = st > 0.6 ? 1 : d0 + (1 - d0) * springStep(st, C.dotW, C.dotZ); }
        else d = d0 + (1 - d0) * ease((ms - C.tickOn[0]) / (C.tickOn[1] - C.tickOn[0]));
      } else {
        var off = radio ? C.dotOff : C.tickOff;
        d = d0 * (1 - ease((ms - off[0]) / (off[1] - off[0])));
        v = v0 * (1 - ease((ms - C.fillOff[0]) / (C.fillOff[1] - C.fillOff[0])));
      }
      draw();
      return dir ? (v < 1 || d !== 1 || (radio && ms < C.dotDelay + 600)) : (v > 0 || d > 0);
    };
    function change() {
      var next = input.checked || (!radio && input.indeterminate);
      // a radio that gains the selection tells the rest of its group: the browser fires no change on them
      if (radio && next && input.name) {
        var scope = input.form || input.ownerDocument;
        scope.querySelectorAll('input[type="radio"]').forEach(function (o) {
          if (o !== input && o.name === input.name && o.form === input.form && o.__liqe) o.__liqe.sync();
        });
      }
      if (next === dir) { draw(); return; }
      dir = next; v0 = v; d0 = d; tc = performance.now(); k.kick();
    }
    input.addEventListener('change', change);
    // the press belongs to the whole label, as on macOS: pressing the text lifts the box too
    var hit = input.closest('label') || wrap, held = false;
    hit.addEventListener('pointerdown', function (e) {
      if (input.disabled || e.button !== 0) return;
      held = true; k.press(true);
      document.addEventListener('pointerup', function up() { held = false; k.press(false); document.removeEventListener('pointerup', up, true); }, true);
    });
    hit.addEventListener('pointerleave', function () { if (held) k.press(false); });
    hit.addEventListener('pointerenter', function () { if (held) k.press(true); });
    hit.addEventListener('pointercancel', function () { held = false; k.press(false); });
    draw(); k.paint();
    input.__liqe = { wrap: wrap, knob: k, sync: change };
    return input.__liqe;
  }

  /* Segmented (invented: macOS 27 swaps the blue in one frame). The blue pill is the knob. Pressing
     lifts it into a glass lens (4px wider each side, 3px taller) above the labels, so they bend under it.
     Grabbed, it follows the pointer and stretches with speed; released, it snaps to the nearest segment on
     the switch's measured slide spring and lands as solid blue. Pressing another segment lifts the pill
     and slides it there on release. The label under the solid pill turns white in proportion to how much
     of the pill covers it, and a separator fades as the pill nears it. */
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
        if (calm || tt > 1.2) e = 1;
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

  function controls(root) {
    root = root || document;
    root.querySelectorAll('input.liqe-switch').forEach(makeSwitch);
    root.querySelectorAll('input.liqe-slider').forEach(makeSlider);
    root.querySelectorAll('input.liqe-check').forEach(makeCheck);
    root.querySelectorAll('input.liqe-radio').forEach(makeRadio);
    // segmented glass is parked (unfinished): call Liqe.segmented(el) to try it
  }

  global.Liqe = {
    version: '0.7.0-preview',
    supportsRefraction: refractSupported,
    mount: mount,
    controls: controls,
    switch: makeSwitch,
    slider: makeSlider,
    checkbox: makeCheck,
    radio: makeRadio,
    segmented: makeSegmented,
    autoMount: function (opts) { document.querySelectorAll('.liqe').forEach(function (n) { mount(n, opts); }); },
    unmount: function (node) {
      var s = find(node); if (!s) return;
      surfaces.splice(surfaces.indexOf(s), 1);
      if (s.filter && s.filter.parentNode) s.filter.parentNode.removeChild(s.filter);
      if (ro) ro.unobserve(node);
    },
    refresh: function (node) { if (node) { var s = find(node); if (s) refresh(s); } else refreshAll(); },
    get: function (node) { var s = find(node); return s && { ink: s.ink || null, ratio: s.ratio, target: s.target, alpha: s.alpha, level: s.level, refracting: s.refracting }; },
    setCalm: function (v) { calm = !!v; },
    setReducedTransparency: function (v) { reducedT = !!v; refreshAll(); },
    get reducedTransparency() { return reducedT; },
    set maxRefracting(n) { maxRefract = n; refreshAll(); },
    config: function (node) { var s = find(node); return s && s.params ? JSON.parse(JSON.stringify(s.params)) : null; },
    show: show,
    _pose: function (node, lam, a, closing) { var s = find(node); if (s) pose(s, lam, a, closing); },
    hide: hide,
    dock: dock,
    group: group,
    genie: genie,
    slideIn: slideIn,
    slideOut: slideOut,
    spring: spring,
    optics: { PRESS_GLOW: PRESS_GLOW, genieFrames: genieFrames, edgeOptics: edgeOptics, roundedRect: roundedRect, contRect: contRect, solveAlpha: solveAlpha, worstRatio: worstRatio, blend: blend },
    contrast: { lum: lum, ratio: ratio, parseColor: parseColor }
  };
})(window);
