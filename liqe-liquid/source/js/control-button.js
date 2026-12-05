import { state } from './state.js';

/* Glass push button (NSButton bezelStyle .glass: Glass, Capsule, Prominent; macOS 27).
   Measured from a 60 fps, 2x screen recording of ctlprobe driven by hand ("Screen Recording 2026-12-05 at
   3.53.18 PM", dark then light), cursor tracked in every frame, plus posted presses (measure/rec_button.py).
   The look changes by brightness: every pixel of the button (not its label) is multiplied, so grey turns lighter
   grey and blue turns cyan (green rises, red stays 0, blue is already full).
   - hover: x1.33 grey / x1.18 blue in dark, x0.956 grey / x0.90 blue in light; on and off within one frame;
   - press: on top of hover, x(B + P g) where g is a gaussian around the pointer's x (sigma 30 px, even top to
     bottom) that follows the pointer while held: dark B 1.10 P .33 (both buttons), light B 1.05 P .05;
     it comes in within 2 frames and the button grows 3 px wide and 1 px tall (174 -> 180, 146 -> 152 device px);
   - dragged out while held: the near edge follows the pointer, at most 6 px; past 7 px sideways or 12 px above
     or below it snaps back to the pressed size and the pointer light goes (the x B part stays);
   - release: the size eases back over ~5 frames; the light holds ~40 ms, then fades back to hover with a ~130 ms
     time constant (188 -> 138 green over ~0.5 s).
   shortcut: the stretch is symmetric; the recording reads as the right edge leading the pointer by ~7 px, which
   may be the arrow cursor's shape in the tracking. Light-appearance B and P are from band median and max
   in the recording (grey clips at white there). */
var SIGMA = 30, GROW_W = 3, GROW_H = 1, STRETCH = 6, OUT_X = 7, OUT_Y = 12, HOLD = 40, TAU = 130, ATTACK = 33;
function num(cs, n, d) { var v = parseFloat(cs.getPropertyValue(n)); return isNaN(v) ? d : v; }
function makeGlassButton(btn) {
  if (btn.__liqe) return btn.__liqe;
  var dim = document.createElement('span'), glow = document.createElement('span');
  dim.className = 'liqe-glass-btn-dim'; glow.className = 'liqe-glass-btn-glow';
  dim.setAttribute('aria-hidden', 'true'); glow.setAttribute('aria-hidden', 'true');
  btn.insertBefore(glow, btn.firstChild); btn.insertBefore(dim, glow);
  var hover = false, pressed = false, near = false, px = 0, stretch = 0, p = 0, p0 = 0, t0 = 0, raf = 0, pid = null, P;
  function params() {
    var cs = getComputedStyle(btn);
    P = { face: cs.getPropertyValue('--liqe-gb-face').trim() || 'rgb(62,62,62)', H: num(cs, '--liqe-gb-hover', 1),
      B: num(cs, '--liqe-gb-press-base', 1), K: num(cs, '--liqe-gb-press-peak', 0) };
  }
  function face(a) { return 'color-mix(in srgb, ' + P.face + ' ' + (Math.max(0, Math.min(1, a)) * 100).toFixed(2) + '%, transparent)'; }
  function paint() {
    if (!P) params();
    var H = hover || pressed ? P.H : 1, u = H * (1 + p * (P.B - 1)), k = near ? H * p * P.K : 0;
    dim.style.opacity = Math.max(0, 1 - u).toFixed(3);
    var lift = Math.max(0, u - 1);
    if (k < 0.002) glow.style.background = lift > 0.002 ? face(lift) : 'none';
    else glow.style.background = 'linear-gradient(90deg,' + [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map(function (s) {
      return face(lift + k * Math.exp(-s * s)) + ' ' + (px + s * SIGMA).toFixed(1) + 'px';
    }).join(',') + ')';
    if (state.calm) { btn.style.transform = ''; return; }
    var w = btn.offsetWidth, h = btn.offsetHeight, g = pressed ? 1 : 0;
    btn.style.transform = g || stretch ? 'translateX(' + (stretch / 2).toFixed(2) + 'px) scale(' + ((w + GROW_W * g + Math.abs(stretch)) / w).toFixed(4) + ',' + ((h + GROW_H * g) / h).toFixed(4) + ')' : '';
  }
  function tick(now) {
    raf = 0;
    var dt = now - t0;
    p = pressed ? Math.min(1, p0 + dt / ATTACK) : dt < HOLD ? p0 : p0 * Math.exp(-(dt - HOLD) / TAU);
    if (!pressed && p < 0.004) p = 0;
    paint();
    if (pressed ? p < 1 : p > 0) raf = requestAnimationFrame(tick);
  }
  function run() { if (state.calm) { p = pressed ? 1 : 0; paint(); return; } if (!raf) raf = requestAnimationFrame(tick); }
  function track(e) {
    // pointer in the button's own (untransformed) box: the transform keeps its centre, shifted by stretch / 2
    var r = btn.getBoundingClientRect(), w = btn.offsetWidth, h = btn.offsetHeight;
    var x = e.clientX - ((r.left + r.right) / 2 - stretch / 2 - w / 2), y = e.clientY - ((r.top + r.bottom) / 2 - h / 2);
    var ox = x < 0 ? -x : x > w ? x - w : 0, oy = y < 0 ? -y : y > h ? y - h : 0;
    near = ox <= OUT_X && oy <= OUT_Y;
    stretch = near && ox > 0 ? (x < 0 ? -1 : 1) * Math.min(STRETCH, ox) : 0;
    px = Math.max(0, Math.min(w, x));
  }
  btn.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !btn.disabled) { params(); hover = true; paint(); } });   // params: the theme may have changed
  btn.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { hover = false; paint(); } });
  btn.addEventListener('pointerdown', function (e) {
    if (btn.disabled || e.button !== 0) return;
    params(); pressed = true; pid = e.pointerId; stretch = 0; track(e); p0 = p; t0 = performance.now();
    btn.style.transition = 'transform 33ms linear';
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    run();
  });
  function move(e) { if (e.pointerId !== pid) return; track(e); paint(); }
  function up(e) {
    if (e.pointerId !== pid) return;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    end();
  }
  function end() {
    if (!pressed) return;
    pressed = false; pid = null; stretch = 0; p0 = p; t0 = performance.now();
    btn.style.transition = 'transform 80ms cubic-bezier(.3, 0, .2, 1)';
    run();
  }
  // keyboard: pressed from the centre, no pointer to follow
  btn.addEventListener('keydown', function (e) {
    if ((e.key === ' ' || e.key === 'Enter') && !pressed && !e.repeat && !btn.disabled) {
      params(); pressed = true; near = true; stretch = 0; px = btn.offsetWidth / 2; p0 = p; t0 = performance.now();
      btn.style.transition = 'transform 33ms linear'; run();
    }
  });
  btn.addEventListener('keyup', function (e) { if ((e.key === ' ' || e.key === 'Enter') && pid == null) end(); });
  btn.addEventListener('blur', function () { if (pid == null) end(); });
  return (btn.__liqe = { el: btn });
}

export { makeGlassButton };
