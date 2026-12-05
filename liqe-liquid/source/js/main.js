import { state } from './state.js';
import { find, group, mount, pose, refresh, refreshAll, ro, surfaces } from './surfaces.js';
import { makeSlider, makeSwitch } from './control-inputs.js';
import { makeCheck, makeRadio } from './control-marks.js';
import { refractSupported } from './profiles.js';
import { makeSegmented } from './control-segmented.js';
import { makeGlassButton } from './control-button.js';
import { dock, genie, hide, show, slideIn, slideOut, spring } from './motion.js';
import { PRESS_GLOW, blend, lum, parseColor, ratio, solveAlpha, worstRatio } from './contrast.js';
import { contRect, genieFrames, roundedRect } from './geometry.js';
import { edgeOptics } from './refraction.js';

var mqT = window.matchMedia ? window.matchMedia('(prefers-reduced-transparency: reduce)') : null;
if (mqT) {
  state.reducedT = mqT.matches;
  if (mqT.addEventListener) mqT.addEventListener('change', function (e) { state.reducedT = e.matches; refreshAll(); });
}

// light or dark, as liqe.css decides it: <html data-theme="light|dark">, else the system preference
var mqL = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
function readTheme() {
  var de = document.documentElement, t = de && de.getAttribute('data-theme'), light = t === 'light' || (t !== 'dark' && !!(mqL && mqL.matches));
  if (light !== state.light) { state.light = light; refreshAll(); }
}
readTheme();
if (mqL && mqL.addEventListener) mqL.addEventListener('change', readTheme);
if (window.MutationObserver && document.documentElement) new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

function controls(root) {
  root = root || document;
  root.querySelectorAll('input.liqe-switch').forEach(makeSwitch);
  root.querySelectorAll('input.liqe-slider').forEach(makeSlider);
  root.querySelectorAll('input.liqe-check').forEach(makeCheck);
  root.querySelectorAll('input.liqe-radio').forEach(makeRadio);
  root.querySelectorAll('.liqe-glass-btn').forEach(makeGlassButton);
  // segmented glass is parked (unfinished): call Liqe.segmented(el) to try it
}

window.Liqe = {
  version: '0.7.0-preview',
  supportsRefraction: refractSupported,
  mount: mount,
  controls: controls,
  switch: makeSwitch,
  slider: makeSlider,
  checkbox: makeCheck,
  radio: makeRadio,
  segmented: makeSegmented,
  glassButton: makeGlassButton,
  autoMount: function (opts) { document.querySelectorAll('.liqe').forEach(function (n) { mount(n, opts); }); },
  unmount: function (node) {
    var s = find(node); if (!s) return;
    surfaces.splice(surfaces.indexOf(s), 1);
    if (s.filter && s.filter.parentNode) s.filter.parentNode.removeChild(s.filter);
    if (ro) ro.unobserve(node);
  },
  refresh: function (node) { if (node) { var s = find(node); if (s) refresh(s); } else refreshAll(); },
  get: function (node) { var s = find(node); return s && { ink: s.ink || null, ratio: s.ratio, target: s.target, alpha: s.alpha, level: s.level, refracting: s.refracting }; },
  setCalm: function (v) { state.calm = !!v; },
  setReducedTransparency: function (v) { state.reducedT = !!v; refreshAll(); },
  get reducedTransparency() { return state.reducedT; },
  set maxRefracting(n) { state.maxRefract = n; refreshAll(); },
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

export default window.Liqe;
