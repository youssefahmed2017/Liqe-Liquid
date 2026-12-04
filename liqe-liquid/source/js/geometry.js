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

export { contRect, genieFrames, roundedRect };
