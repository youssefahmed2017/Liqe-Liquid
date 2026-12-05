// Unit tests for Liqe-Liquid's pure maths. Run: node --test liqe-liquid/test
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const path = require('path');
const vm = require('vm');

// Minimal browser stubs: the optics and contrast maths don't touch the DOM.
const ctx = { fillStyle: '#000000' };
const sandbox = {
  navigator: { userAgent: 'node' },
  document: {
    createElement: () => ({ getContext: () => ctx }),
    addEventListener: () => {}
  },
  performance: { now: () => 0 },
  Math, JSON, isFinite, parseFloat, parseInt
};
sandbox.window = sandbox;
sandbox.addEventListener = () => {};
vm.createContext(sandbox);
const { outputFiles } = buildSync({
  entryPoints: [path.join(__dirname, '../source/js/main.js')],
  bundle: true,
  write: false,
  format: 'iife'
});
vm.runInContext(outputFiles[0].text, sandbox);
const { edgeOptics, roundedRect, contRect, solveAlpha, worstRatio } = sandbox.Liqe.optics;

test('the flat centre does not bend light', () => {
  assert.equal(edgeOptics(40, 16, 18, 1.5).disp, 0);
  assert.equal(edgeOptics(16, 16, 18, 1.5).disp, 0);
});

test('bending grows toward the outer edge', () => {
  const inner = edgeOptics(12, 16, 18, 1.5).disp;
  const mid = edgeOptics(6, 16, 18, 1.5).disp;
  const outer = edgeOptics(0.5, 16, 18, 1.5).disp;
  assert.ok(inner < mid && mid < outer, `${inner} < ${mid} < ${outer}`);
});

test('a refractive index of 1 means no bending (air into air)', () => {
  assert.ok(Math.abs(edgeOptics(2, 16, 18, 1).disp) < 1e-9);
});

test('higher index and thicker glass bend more', () => {
  assert.ok(edgeOptics(4, 16, 18, 1.8).disp > edgeOptics(4, 16, 18, 1.4).disp);
  assert.ok(edgeOptics(4, 16, 30, 1.5).disp > edgeOptics(4, 16, 10, 1.5).disp);
});

test('displacement stays bounded at the very edge', () => {
  const d = edgeOptics(0, 16, 18, 1.5).disp;
  assert.ok(Number.isFinite(d) && d > 0 && d < 18 * 2, String(d));
});

test('rounded-rect normals point outward', () => {
  const right = roundedRect(49, 0, 50, 20, 10);
  assert.equal(right.nx, 1); assert.equal(right.ny, 0);
  const top = roundedRect(0, -19, 50, 20, 10);
  assert.equal(top.ny, -1);
  const corner = roundedRect(-45, 15, 50, 20, 10);
  assert.ok(corner.nx < 0 && corner.ny > 0);
  assert.ok(roundedRect(0, 0, 50, 20, 10).dist > 0, 'centre is inside');
});

test('Guard picks a tint that passes on the worst patch', () => {
  // dark text (lum 0.02) over a backdrop with a near-black patch, white tint
  const samples = [0.9, 0.5, 0.01, 0.3];
  const a = solveAlpha(samples, 0.02, 1.0, 4.5);
  assert.ok(worstRatio(samples, 0.02, 1.0, a) >= 4.5);
  assert.ok(a < 0.94, 'should not need a solid surface here');
});

test('Guard needs no tint when the backdrop already passes', () => {
  const samples = [0.95, 0.9, 0.85];
  assert.equal(solveAlpha(samples, 0.01, 1.0, 4.5), 0.04);
});

test('Guard tints more as the backdrop gets busier', () => {
  const calm = solveAlpha([0.8, 0.7], 0.02, 1.0, 4.5);
  const busy = solveAlpha([0.8, 0.05], 0.02, 1.0, 4.5);
  assert.ok(busy > calm, `${busy} > ${calm}`);
});

// Press physics: same spring constants as pressOut(), integrated at 240 Hz.
function simulate(x, v, k, c, seconds) {
  const out = [];
  for (let t = 0; t < seconds; t += 1 / 240) { const a = -k * x - c * v; v += a / 240; x += v / 240; out.push(x); }
  return out;
}

test('a quick tap still produces a visible press, then a swell', () => {
  const xs = simulate(0, 16, 420, 13, 1);
  const peak = Math.max(...xs), swell = Math.min(...xs);
  assert.ok(peak > 0.4 && peak < 1, `peak press ${peak.toFixed(2)}`);
  assert.ok(swell < -0.1 && swell > -0.5, `swell ${swell.toFixed(2)}`);
  assert.ok(Math.abs(xs.at(-1)) < 0.01, 'settles within a second');
});

test('Guard keeps light text readable while the press glow is on', () => {
  // light label (dark theme) over a mid-grey backdrop with a dark tint
  const samples = [0.2, 0.35, 0.5];
  const textL = 0.9, tintL = 0.02, glow = sandbox.Liqe.optics.PRESS_GLOW;
  const restOnly = solveAlpha(samples, textL, tintL, 4.5);
  const withGlow = solveAlpha(samples, textL, tintL, 4.5, glow);
  assert.ok(withGlow >= restOnly, `${withGlow} >= ${restOnly}`);
  assert.ok(worstRatio(samples, textL, tintL, withGlow, glow) >= 4.5, 'pressed state passes');
});

test('adaptive ink: bright content wants dark ink, dark content wants light ink, both with little tint', () => {
  const bright = [0.7, 0.8, 0.9], dark = [0.01, 0.03, 0.06];
  const light = (s) => solveAlpha(s, 1, 0.0037, 4.5);       // white ink on a dark wash
  const darkInk = (s) => solveAlpha(s, 0.0037, 1, 4.5);     // near-black ink on a light wash
  assert.ok(darkInk(bright) < light(bright), 'dark ink over bright content');
  assert.ok(light(dark) < darkInk(dark), 'light ink over dark content');
  assert.ok(darkInk(bright) <= 0.1 && light(dark) <= 0.1, 'glass stays nearly clear');
});

test('lens shape bends light through the whole control, not just at the rim', () => {
  // halfway between the centre line and the edge of a 64 px tall capsule (bezel = 32)
  const lens = edgeOptics(16, 32, 22, 1.5, 1).disp;
  const rim = edgeOptics(16, 32, 22, 1.5, 0).disp;
  assert.ok(lens > rim * 3, `lens ${lens.toFixed(2)} vs squircle ${rim.toFixed(2)}`);
  assert.ok(edgeOptics(32, 32, 22, 1.5, 1).disp === 0, 'centre line stays put');
});

test('genie: the top stays wide while the bottom funnels, and it all ends inside the target', () => {
  const E = { left: 400, right: 860, top: 100, bottom: 700, width: 460, height: 600 };
  const T = { left: 500, right: 548, top: 740, bottom: 788, width: 48, height: 48 };
  const f = sandbox.Liqe.optics.genieFrames(E, T, 16, 24);
  const xsOf = fr => fr.clipPath.match(/-?[\d.]+(?=px)/g).map(Number).filter((_, i) => i % 2 === 0);
  const first = xsOf(f[0]);
  assert.equal(Math.min(...first), 0); assert.equal(Math.max(...first), 460);
  // at 40%: top slice still much wider than the bottom slice
  const mid = f[Math.round(16 * 0.4)].clipPath.match(/-?[\d.]+(?=px)/g).map(Number);
  const rows = 25, topW = mid[2 * (2 * rows - 1)] - mid[0], botW = mid[2 * rows] - mid[2 * (rows - 1)];
  assert.ok(topW > botW * 2, `top ${topW.toFixed(0)} vs bottom ${botW.toFixed(0)}`);
  // end: every slice inside the target's width, squashed to its height, resting on its bottom
  const last = xsOf(f[f.length - 1]);
  assert.ok(Math.min(...last) >= 99.9 && Math.max(...last) <= 148.1, 'inside target');
  assert.match(f[f.length - 1].transform, /translateY\(88\.0px\) scaleY\(0\.0800\)/);
});

test('continuous corners: flat edges match a plain rounded rect', () => {
  // 140 x 64 tile, radius 32 (a Control Center toggle); 20px in from the top, mid-width
  const a = contRect(0, -12, 70, 32, 32), b = roundedRect(0, -12, 70, 32, 32);
  assert.ok(Math.abs(a.dist - b.dist) < 1e-6);
  assert.equal(a.ny, -1);
});

test('continuous corners leave the edge 1.53 r from the corner and sit inside the circular corner', () => {
  // measured on macOS 27 Control Center: the top edge starts to curve 49px (1.52866 x 32) from the corner
  const hw = 70, hh = 32, r = 32;
  // 45px in from the left corner along the top edge, half a px down: inside a circle corner, outside the squircle
  const p = contRect(-hw + 45, -hh + 0.1, hw, hh, r), q = roundedRect(-hw + 45, -hh + 0.1, hw, hh, r);
  assert.ok(q.dist > 0 && p.dist < q.dist);
  // the squircle never pokes outside the circular corner
  for (let t = 0; t <= 1; t += 0.05) {
    const x = -hw + 49 * t, y = -hh + 32 * (1 - t);
    const s = contRect(x, y, hw, hh, r), c = roundedRect(x, y, hw, hh, r);
    assert.ok(s.dist <= c.dist + 1e-6);
  }
});

test('continuous corners fall back to a circle when no side can hold the curve', () => {
  // a 64 x 64 round button stays a true circle (measured)
  const a = contRect(-20, -20, 32, 32, 32), b = roundedRect(-20, -20, 32, 32, 32);
  assert.ok(Math.abs(a.dist - b.dist) < 1e-9);
});

test('continuous-corner normals point outward', () => {
  const g = contRect(-60, -28, 70, 32, 32);
  assert.ok(g.nx < 0 && g.ny < 0);
  const h = contRect(60, 28, 70, 32, 32);
  assert.ok(h.nx > 0 && h.ny > 0);
});

// Light appearance tables (measured with measure/glassprobe.swift): bundle the module on its own to reach them
const light = (() => {
  const { outputFiles: o } = buildSync({
    stdin: { contents: "export { nativeAdapt, nativeVeil } from './refraction.js'; export { state } from './state.js';", resolveDir: path.join(__dirname, '../source/js') },
    bundle: true, write: false, format: 'iife', globalName: 'LT'
  });
  vm.runInContext(o[0].text + ';this.LT = LT;', sandbox);
  return sandbox.LT;
})();

test('light glass follows the measured flat response and keeps the dark tables', () => {
  const dark = light.nativeAdapt(22);
  light.state.light = true;
  const t = light.nativeAdapt(22), clear = light.nativeVeil(2, 22);
  light.state.light = false;
  assert.equal(t.U.length, 65); assert.equal(t.C.length, 65);
  assert.ok(Math.abs(t.U[0] * 255 - 102) < 0.5 && Math.abs(t.U[64] * 255 - 236) < 0.5, `${t.U[0] * 255} ${t.U[64] * 255}`);
  assert.ok(Math.abs(t.U[32] * 255 - 171) < 1, `${t.U[32] * 255}`);
  assert.equal(t.C[32], 0.5);
  assert.notDeepEqual(t.U, dark.U);
  assert.ok(Math.abs(clear.a - 0.322) < 1e-9 && Math.abs(clear.c * clear.a - 71) < 0.5);
});
