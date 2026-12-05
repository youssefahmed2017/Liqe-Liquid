import { KNOB, Knob, hideInput } from './control-knob.js';
import { state } from './state.js';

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
    if (state.calm) { v = dir ? 1 : 0; d = v; }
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

export { makeCheck, makeRadio };
