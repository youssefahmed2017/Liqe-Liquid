# Per-frame amplitude/phase of a vertical-stripe sine grating inside windows of the Control Center.
import numpy as np, sys
from vid import load
P = float(sys.argv[1]); files = sys.argv[2:]
WIN = {'np_tile': (190, 250, 560, 680),    # y0,y1,x0,x1 inside the Now Playing tile, right of the art
       'panel_gap': (160, 400, 394, 408),  # strip between left tiles and the Now Playing tile
       'outside': (1070, 1098, 20, 700)}   # below the panel: bare backdrop
def demod(img, w):
    y0, y1, x0, x1 = w; x = np.arange(x0, x1); sub = img[y0:y1, x0:x1].mean(0)
    A = np.vstack([np.ones_like(x), np.cos(2*np.pi*x/P), np.sin(2*np.pi*x/P)]).T
    c = np.linalg.lstsq(A, sub, rcond=None)[0]; return np.hypot(c[1], c[2]), np.degrees(np.arctan2(c[2], c[1])), c[0]
for f in files:
    t, F = load(f); d = np.abs(np.diff(F, axis=0)).mean(axis=(1, 2))
    act = np.nonzero(d > 0.08)[0];
    R0 = {k: demod(F[2], w)[0] for k, w in WIN.items()}
    print('==', f, 'frames', len(F), 'R0', {k: round(v, 1) for k, v in R0.items()})
    # print around the two activity bursts
    groups = [];
    for i in act:
        if groups and i - groups[-1][-1] <= 6: groups[-1].append(i)
        else: groups.append([i])
    for g in groups:
        if len(g) < 3: continue
        for i in range(g[0] - 1, g[-1] + 3):
            vals = [demod(F[i], w) for w in WIN.values()]
            print('  %3d t=%.3f ' % (i, t[i]) + '  '.join('%s R%.3f ph%+5.0f' % (k[:5], v[0] / R0[k], v[1]) for k, v in zip(WIN, vals)))
