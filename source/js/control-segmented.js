/* Segmented drag (Liqe's own; NSSegmentedControl has none): press any segment and drag sideways, and a blue pill,
   as wide as the segment you pressed, follows the pointer; let go and it moves into the closest segment, resizing to
   it, and that segment becomes the selection. The landing uses the same 200 ms ease-out as the hover and click fades
   in liqe.css. A press without a drag is a plain click.
   Lens (NSTabView, macOS 27, 60 fps recording of real presses and drags, frame by frame): pressing a segment lifts
   the selection off as a clear lens, the pill inflated by 7 pt on every side (pill 75-78 x 20 -> lens 89-91 x 34),
   that slides to the pressed segment; dragged, it rides on the pill; on release it deflates into the segment and the
   blue comes back. Its optics, measured from stripes under it: flat through the middle (stripe edges within 1 pt of
   where they are outside), bending only in a rim about 7 pt wide, up to 3.5 pt at the top and bottom; a dark hairline
   outline. It does not stretch with speed (width 88-91.5 pt still or at 6.6 pt per frame). From the approved design
   (Dec 4): the separators fade where the lens passes. */
import { mount } from './surfaces.js';
import { state } from './state.js';
var DRAG_PX = 3;   // movement before a press counts as a drag
var GROW = 7;      // lens outset per side, pt (NSTabView: height 20 -> 34, width +14 and +16.5 on two presses)
// lens amount per 60 fps frame from the press: 1 - exp(-f / 5) (NSTabView height per frame: 61%, 75%, 89%, 96% at frames 5, 7, 11, 15)
var PRESS_G = [0, .18, .33, .45, .55, .63, .70, .75, .80, .83, .86, .89, .91, .93, .94, .95, .96, .97, .98, .99, 1];
// after release (NSTabView width per frame, two releases averaged): about 135 ms, easing in and out
var REL_G = [1, .94, .78, .62, .42, .28, .16, .08, .02, 0];
var TRAVEL = 83;   // ms: the lens closes on its target exponentially (NSTabView centre per frame: 34%, 62%, 75% at frames 2, 5, 7)
function tab(t, ms) { var f = Math.max(0, ms) * 0.06, i = Math.floor(f); return i >= t.length - 1 ? t[t.length - 1] : t[i] + (t[i + 1] - t[i]) * (f - i); }
// where on a falling or rising table a value sits (ms), so a release mid-press carries on from where it is
function find(t, v) {
  for (var i = 0; i < t.length - 1; i++) { var a = t[i], b = t[i + 1]; if ((v - a) * (v - b) <= 0) return (i + (b === a ? 0 : (v - a) / (b - a))) / 0.06; }
  return 0;
}

function makeSegmented(box) {
  if (box.__liqe) return box.__liqe;
  var labels = [].slice.call(box.querySelectorAll(':scope > label'));
  if (!labels.length) return null;
  var inputs = labels.map(function (l) { return l.querySelector('input'); });
  var spans = labels.map(function (l) { var s = l.querySelector('span'); if (s) s.setAttribute('data-liqe-t', s.textContent); return s; });
  var pill = document.createElement('span'); pill.className = 'liqe-seg-pill'; pill.setAttribute('aria-hidden', 'true');
  box.insertBefore(pill, box.firstChild);
  var down = false, dragging = false, x0 = 0, near = -1, timer = 0, swallow = false, dw = 0, held = -1;
  // the lens: one glass element, mounted on the first press and kept, moved and scaled with transforms only
  var glass = document.createElement('span'); glass.className = 'liqe-seg-lens'; glass.setAttribute('aria-hidden', 'true');
  box.appendChild(glass);
  var H = box.clientHeight || 24, lw = 0, rw = 0, x = 0, tx = 0, g = 0, on = false, t0 = 0, off = 0, last = 0, raf = 0, mounted = false;
  var landA = 0, landB = 0, landT = 0, pc = 0;
  // cubic-bezier(.333, .667, .667, 1), liqe.css --liqe-seg-in: solve x(s) = k by Newton, return y(s)
  function easeOut(k) {
    var s = k;
    for (var n = 0; n < 6; n++) { var xs = 3 * (1 - s) * (1 - s) * s * .333 + 3 * (1 - s) * s * s * .667 + s * s * s - k, dx = 3 * (1 - s) * (1 - s) * .333 + 6 * (1 - s) * s * (.667 - .333) + 3 * s * s * (1 - .667); if (Math.abs(dx) < 1e-6) break; s = Math.max(0, Math.min(1, s - xs / dx)); }
    return 3 * (1 - s) * (1 - s) * s * .667 + 3 * (1 - s) * s * s + s * s * s;
  }
  function centre(i) { return labels[i].offsetLeft + labels[i].offsetWidth / 2; }
  function checked() { return inputs.findIndex(function (inp) { return inp.checked; }); }
  // the glass is built once, when the pointer first comes near, at the widest segment's size, and kept: a press
  // never waits on building it, and a narrower lens is the same glass scaled (it doesn't stretch, so x scale is fine)
  function prepare() {
    if (mounted || state.calm) return;
    lw = Math.max.apply(null, labels.map(function (l) { return l.offsetWidth; })) + 2 * GROW;
    glass.style.width = lw + 'px';
    glass.classList.add('liqe'); glass.setAttribute('data-meniscus', 'soft'); glass.setAttribute('data-guard', 'none');
    mount(glass); mounted = true;
  }
  box.addEventListener('pointerenter', prepare);
  function paint() {
    var pw = (labels[held >= 0 ? held : Math.max(0, checked())] || labels[0]).offsetWidth + 2 * GROW;   // lens width for the pressed segment
    var sx = (rw + (pw - rw) * g) / lw, sy = (H + 2 * GROW * g) / (H + 2 * GROW);
    glass.style.transform = 'translate(' + x.toFixed(2) + 'px,0) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    // Liqe's own: the glass fades only in its last eighth, when it is within a pixel of the segment's size, so it
    // never shows the returning blue bent out past the segment
    glass.style.opacity = Math.min(1, g * 8).toFixed(3);
    // separators fade where the lens covers them, across its 7 pt rim
    var l = x + lw * (1 - sx) / 2, r = l + lw * sx;
    labels.forEach(function (lab, i) {
      if (!i || !spans[i]) return;
      var s = lab.offsetLeft, d = g > 0 ? Math.max(l - s, s - r) : GROW;
      spans[i].style.setProperty('--liqe-sep-a', Math.max(0, Math.min(1, d / GROW)).toFixed(3));
    });
  }
  function frame(now) {
    raf = 0;
    var dt = last ? now - last : 16; last = now;
    g = state.calm ? 0 : tab(on ? PRESS_G : REL_G, now - t0 + off);
    var to = tx - lw / 2, ride = dragging || landT;
    // landing, it rides the pill on the pill's own curve (the 200 ms ease-out in liqe.css), computed, not read a frame late
    if (!dragging && landT) { var k = Math.min(1, (now - landT) / 200); to = landA + (landB - landA) * easeOut(k) - lw / 2; if (k >= 1) landT = 0; }
    x = ride ? to : x + (to - x) * (1 - Math.exp(-dt / TRAVEL));   // dragged or landing, it sits on the pill
    paint();
    // the blue fades as the glass grows, gone at half the lens (NSTabView: the tint is gone ~4 frames into the press)
    box.style.setProperty('--liqe-seg-tint', Math.max(0, 1 - 2 * g).toFixed(3));
    if (on || g > 0) raf = requestAnimationFrame(frame); else last = 0;
  }
  function run(v) { on = v; t0 = performance.now(); off = find(v ? PRESS_G : REL_G, g); if (!raf) raf = requestAnimationFrame(frame); }
  function lensUp(i) {
    if (state.calm || i < 0) return;
    prepare();
    if (g <= 0) {   // lift off the current selection (or the pressed segment if none)
      var c = checked(); if (c < 0) c = i;
      rw = labels[c].offsetWidth; x = centre(c) - lw / 2;
    }
    tx = centre(i); last = 0; landT = 0;
    box.style.setProperty('--liqe-seg-tint', '1'); box.classList.add('is-lensed'); run(true);
  }
  function lensDown(i) {
    if (!on) return;
    box.classList.remove('is-lensed');
    if (i >= 0) { tx = centre(i); rw = labels[i].offsetWidth; }
    last = 0; run(false);
  }

  function nearest(cx) {
    var best = -1, bd = 1e9;
    labels.forEach(function (l, i) { var d = Math.abs(l.offsetLeft + l.offsetWidth / 2 - cx); if (d < bd && !inputs[i].disabled) { bd = d; best = i; } });
    return best;
  }
  function mark(i) {
    if (i === near) return;
    if (near >= 0) labels[near].classList.remove('liqe-seg-near');
    near = i; if (i >= 0) labels[i].classList.add('liqe-seg-near');
  }
  function place(cx, w) {
    var max = box.clientWidth - w;
    pill.style.width = w + 'px';
    var x = Math.max(0, Math.min(max, cx - w / 2));
    pill.style.transform = 'translateX(' + x.toFixed(2) + 'px)';
    pc = x + w / 2;
    return x;
  }
  function local(e) { return e.clientX - box.getBoundingClientRect().left; }
  // each label is white exactly where the pill covers it: a white copy of the text clipped to the pill (liqe.css)
  function clips() {
    var p = pill.getBoundingClientRect();
    labels.forEach(function (l, i) {
      if (!spans[i]) return;
      var r = l.getBoundingClientRect(), a = Math.max(0, Math.min(r.width, p.left - r.left)), b = Math.max(a, Math.min(r.width, p.right - r.left));
      spans[i].style.setProperty('--a', a.toFixed(2) + 'px'); spans[i].style.setProperty('--b', b.toFixed(2) + 'px');
    });
  }
  // while the pill eases in (a CSS transition), keep the clips on it
  var follow = 0;
  function track(until) { cancelAnimationFrame(follow); (function f() { clips(); if (performance.now() < until) follow = requestAnimationFrame(f); })(); }

  box.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || box.matches('[aria-disabled="true"]')) return;
    down = true; dragging = false; x0 = e.clientX;
    var i = nearest(local(e)); dw = i >= 0 ? labels[i].offsetWidth : 0;   // the pill keeps this width while dragged
    held = i; lensUp(i);
  });
  box.addEventListener('pointermove', function (e) {
    if (!down) return;
    if (!(e.buttons & 1)) { end(e, true); return; }   // released outside before we captured: no stale drag
    if (!dragging) {
      if (Math.abs(e.clientX - x0) <= DRAG_PX) return;
      dragging = true; clearTimeout(timer);
      try { box.setPointerCapture(e.pointerId); } catch (err) { }
      box.classList.remove('is-landing'); box.classList.add('is-dragging');
    }
    var cx = local(e), i = nearest(cx);
    mark(i);
    tx = place(cx, dw) + dw / 2; clips();   // the lens rides on the pill
  });
  // land the pill in segment i (taking its width) and select it, then hand over to the segment's own blue
  function land(i) {
    box.classList.add('is-landing');
    landA = pc; landB = centre(i); landT = performance.now();
    place(centre(i), labels[i].offsetWidth);
    if (!inputs[i].checked) {
      inputs[i].checked = true;
      inputs[i].dispatchEvent(new Event('input', { bubbles: true })); inputs[i].dispatchEvent(new Event('change', { bubbles: true }));
    }
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    track(performance.now() + (reduce ? 0 : 220));
    clearTimeout(timer);
    timer = setTimeout(function () {
      // swap pill for segment with no fade (they're the same blue in the same place), then fades come back
      box.classList.add('is-still'); box.classList.remove('is-dragging', 'is-landing');
      void box.offsetWidth; box.classList.remove('is-still');
    }, reduce ? 0 : 200);
  }
  function end(e, cancel) {
    if (!down) return;
    down = false;
    if (!dragging) {
      // a click lands the lens in the pressed segment; released over another one, the browser sends no click
      var lt = e && e.target && e.target.closest ? e.target.closest('label') : null;
      var hit = !cancel && held >= 0 && lt === labels[held] && !inputs[held].disabled;
      var c = checked();
      if (hit && c >= 0 && c !== held) {
        // a click on another segment: the blue slides there, from wherever the lens has got to (on a quick click
        // that is still the old selection), the same landing as a drag
        // the blue comes out of the glass, where the lens has got to (with no lens, from the old segment)
        var from = lw && on ? x + lw / 2 : centre(c);
        var fw = labels[c].offsetWidth + (labels[held].offsetWidth - labels[c].offsetWidth) * Math.min(1, g);
        pill.style.transition = 'none'; lensDown(held); box.classList.remove('is-landing'); box.classList.add('is-dragging');
        place(from, fw); clips(); void pill.offsetWidth; pill.style.transition = '';
        swallow = true; land(held);
        return;
      }
      lensDown(hit ? held : c);
      return;
    }
    dragging = false; swallow = true;   // the label under the release would otherwise click
    var i = cancel ? checked() : near;
    mark(-1); lensDown(i);
    if (i < 0) { box.classList.remove('is-dragging'); return; }
    land(i);
  }
  // on the window: a press released outside the control must still end (and the lens deflate)
  window.addEventListener('pointerup', function (e) { end(e, false); });
  window.addEventListener('pointercancel', function (e) { end(e, true); });
  box.addEventListener('click', function (e) { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
  box.addEventListener('pointerdown', function () { swallow = false; }, true);
  return (box.__liqe = { el: box });
}

export { makeSegmented };
