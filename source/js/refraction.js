import { contRect, roundedRect } from './geometry.js';
import { state } from './state.js';
import { NS, PROFILES } from './profiles.js';
import { pose } from './surfaces.js';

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
  if (kind === 2) return state.light ? { c: 220, a: 0.322 } : { c: 85, a: 0.281 };   // light: 71 + 0.678 in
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
  if (state.light) return 0.75 * (kind === 2 ? 0.55 * Math.pow(a, 2.5) : 0.28 + 0.14 * a * a);   // light: same line, ~0.75x as dark (flat 128 and 255)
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
  if (state.light) return LIGHT_ADAPT;
  var e = ADAPT_SETS, n = e.length, mix = function (a, b, f) { return a.map(function (v, j) { return v * (1 - f) + b[j] * f; }); };
  if (S <= e[0][0]) return e[0][1];
  if (S >= e[n - 1][0]) return e[n - 1][1];
  for (var i = 0; i < n - 1; i++) if (S <= e[i + 1][0]) {
    var f = (S - e[i][0]) / (e[i + 1][0] - e[i][0]);
    return { C: mix(e[i][1].C, e[i + 1][1].C, f), U: mix(e[i][1].U, e[i + 1][1].U, f) };
  }
}

// Light appearance (NSApp .aqua), measured with measure/glassprobe.swift: the same SwiftUI .glassEffect shapes
// as the dark tables (capsules 36-100 pt, a 260x140 rect), whose dark captures reproduce the stored dark tables
// (regular 20..180 at S 18, clear 24 + 0.719 in). Regular light glass is the same at every size.
// U: flat greys 0, 16, ..., 240, 255 -> output (out ~ 102 + 0.525 in: a milky veil).
var LIGHT_FLAT = [102, 111, 120, 128, 137, 146, 155, 163, 171, 180, 188, 196, 205, 213, 221, 229, 236];
// C: mirror of the dark S 18 curve (light passes brighter detail, compresses darker). shortcut: this probe blurs
// ~6 px so its stripes can't fit C; the mirror matches the slopes of sharp in-window glass (ctlprobe NSGlassEffectView,
// light: 0.58 above the local mean, 0.20 below; stored dark C: 0.60 below, 0.24 above). Fit C properly if detail
// under light glass looks off.
var LIGHT_ADAPT = (function () {
  var C = ADAPT_SETS[0][1].C, U = [];
  for (var i = 0; i <= 64; i++) {
    var v = i * 4 - (i === 64 ? 1 : 0), j = Math.min(15, Math.floor(v / 16)), x0 = j * 16, x1 = j === 15 ? 255 : x0 + 16;
    U.push(+((LIGHT_FLAT[j] + (LIGHT_FLAT[j + 1] - LIGHT_FLAT[j]) * (v - x0) / (x1 - x0)) / 255).toFixed(4));
  }
  return { C: C.map(function (c, i) { return +(1 - C[64 - i]).toFixed(4); }), U: U };
})();
// measured colour retention of regular glass (chroma inside / chroma of the same colour outside);
// light: ~1.07 at every size (red, green, blue, yellow flats; some channels clip, so approximate)
function nativeChroma(S) { if (state.light) return 1.07; return S <= 18 ? 1.08 : S <= 36 ? 1.08 - (S - 18) / 18 * 0.015 : S <= 50 ? 1.065 - (S - 36) / 14 * 0.065 : 0.99; }

// Blur (CSS px). Measured from a real macOS 27 screen recording: content scrolling under a toolbar
// capsule (half-height 18) traced frame by frame back to the uncovered content. Best fit is ~1px:
// the glass is nearly sharp, which is what lets the edge warp read as liquid. (An earlier capture
// from an off-screen test window measured ~6px; that look buried the warp and is no longer used.)
function nativeBlur(kind, S) { if (kind === 4) return 0; if (kind === 3) return 3; return kind === 2 ? 0.6 : (S <= 26 ? 1 : Math.min(2, 1 + (S - 26) / 44)); }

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
  var k0 = p.native ? Math.max(1, Math.min(3, Math.round(window.devicePixelRatio || 1))) : 1;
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
  var k0 = Math.max(1, Math.min(3, Math.round(window.devicePixelRatio || 1)));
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
  if (state.svg) return state.svg;
  state.svg = document.createElementNS(NS, 'svg');
  state.svg.setAttribute('aria-hidden', 'true'); state.svg.setAttribute('width', '0'); state.svg.setAttribute('height', '0');
  state.svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  state.svg.appendChild(document.createElementNS(NS, 'defs'));
  document.body.appendChild(state.svg);
  return state.svg;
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

// Safari and Firefox can't refract, so they get blur and a veil. In light appearance the veil is the measured
// flat response of light glass: regular 102 + 0.525 in (LIGHT_FLAT, as c 215 at a .475), clear from nativeVeil.
// Dark keeps the CSS default veil. Also tells Guard what the glass shows.
function fallbackVeil(s) {
  var n = (PROFILES[s.profile] || {}).native;
  var v = state.light && (n === 1 || n === 2) ? (n === 2 ? nativeVeil(2) : { c: 215, a: 0.475 }) : null;
  s.flat = v ? function (x) { return x * (1 - v.a) + v.c / 255 * v.a; } : null;
  if (v) {
    s.el.style.setProperty('--liqe-veil', v.a.toFixed(3));
    s.el.style.setProperty('--liqe-veil-c', v.c + ',' + v.c + ',' + v.c);
  } else { s.el.style.removeProperty('--liqe-veil'); s.el.style.removeProperty('--liqe-veil-c'); }
}
function buildFilter(s) {
  var p = params(s), w = Math.max(1, Math.round(s.w)), h = Math.max(1, Math.round(s.h)), r = Math.round(radiusPx(s));
  // keep the centre optically flat: the rim never covers more than 60% of the half-height
  p.bezel = Math.max(4, Math.min(p.bezel, Math.min(w, h) / 2 * (p.reach || 0.6)));
  if (p.depth > 0) p.thickness = p.depth * p.bezel;
  s.flat = null;
  if (p.native) {
    var S0 = s.group && s.group.blobs.length ? Math.min(s.group.blobs[0].w, s.group.blobs[0].h) / 2 : Math.min(w, h) / 2, veil = p.native === 2 ? nativeVeil(p.native, S0) : { c: 0, a: 0 };
    p.frost = nativeBlur(p.native, S0);
    // flat response, for Guard: what a backdrop grey v (0..1, sRGB) looks like through this glass
    var tbF = p.native === 1 ? nativeAdapt(S0) : null;
    s.flat = p.native === 1 ? function (v) { var i = Math.max(0, Math.min(64, v * 64)), i0 = Math.min(63, Math.floor(i)); return tbF.U[i0] + (tbF.U[i0 + 1] - tbF.U[i0]) * (i - i0); }
      : p.native === 2 ? function (v) { return v * (1 - veil.a) + veil.c / 255 * veil.a; } : null;
    s.el.style.setProperty('--liqe-veil', veil.a.toFixed(3));
    s.el.style.setProperty('--liqe-veil-c', Math.round(veil.c) + ',' + Math.round(veil.c) + ',' + Math.round(veil.c));
    var rimKey = [w, h, r, p.native, window.devicePixelRatio, state.light].join('|');
    if (!s.group && s.rimKey !== rimKey) {
      s.rimKey = rimKey;
      s.el.style.setProperty('--liqe-rim-img', 'url(' + makeRim(w, h, r, p.native, Math.max(1, Math.round(window.devicePixelRatio || 1)), p.inset) + ')');
    }
  }
  // Edge lip is opt-in: data-edge="lip" on the glass or any ancestor (macOS doesn't draw it everywhere)
  var edgeHost = s.el.closest ? s.el.closest('[data-edge]') : null;
  p.edge = !!(p.native && p.native !== 3 && edgeHost && edgeHost.getAttribute('data-edge') === 'lip');
  p.noEdge = !!(edgeHost && edgeHost.getAttribute('data-edge') === 'none');
  s.el.classList.toggle('liqe--native', !!p.native);
  var key = [w, h, r, p.thickness, p.ior, p.bezel, p.shape, p.frost, p.dispersion, p.specular, p.sat, p.edge ? 1 : 0, p.noEdge ? 1 : 0, s.group ? s.group.ver : 0, state.light ? 1 : 0].join('|');
  s.params = p;
  if (s.key === key) return;
  s.key = key;
  var maps;
  if (s.group) {
    var G = s.group, k0 = G.moving ? 1 : Math.max(1, Math.min(2, Math.round(window.devicePixelRatio || 1)));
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
    // measured: luminance -> 32/255 + 0.61 Y, colour around it x1.08 (one linear matrix). The same in light appearance
    // (macOS 27, system set to Light, 21 backdrops: 32 + 0.604 in), so thick glass doesn't follow the theme.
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

export { buildFilter, edgeOptics, fallbackVeil, nativeAdapt, nativeVeil, thickDispMap };
