# Decode the horizontal warp of real Control Center glass in every frame of its open / close animation.
# Backdrops: 4-step phase-shifted cosines (I_k = A + B cos(theta + k pi/2)) at periods 512 and 96 px,
# each recorded 3x (rec_cc.py). Runs are aligned on the first changed frame of each animation.
import numpy as np, subprocess
Y0, Y1 = 130, 430           # rows kept (Wi-Fi + Now Playing tiles)
def load(path, W=720, H=1100):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W)[:, Y0:Y1].copy()
def onsets(F):
    d = np.abs(np.diff(F.astype(np.int16), axis=0)).mean(axis=(1, 2))
    o = int(np.nonzero(d[60:] > 0.08)[0][0]) + 61
    c = int(np.nonzero(d[o + 40:] > 0.08)[0][0]) + o + 41
    return o, c
N = 34
seq = {}
for P in (512, 96):
    for k in range(4):
        acc = {'open': [], 'close': [], 'rest': []}
        for r in range(3):
            F = load('px%d_%d_%d.mkv' % (P, k, r)); o, c = onsets(F)
            acc['open'].append(F[o - 2:o - 2 + N].astype(np.float32)); acc['close'].append(F[c - 2:c - 2 + N].astype(np.float32))
            acc['rest'].append(F[30:40].mean(0))
        for ph in acc: seq[(P, k, ph)] = np.mean(acc[ph], 0)
def theta(P, ph):
    I = [seq[(P, k, ph)] for k in range(4)]
    return np.arctan2(I[3] - I[1], I[0] - I[2]), np.hypot(I[3] - I[1], I[0] - I[2]) / 2
out = {}
for ph in ('open', 'close'):
    t512, a512 = theta(512, ph); t96, a96 = theta(96, ph)
    r512, _ = theta(512, 'rest'); r96, _ = theta(96, 'rest')
    # coarse shift from the 512 period, refined with the 96 period (relative to the closed state)
    c = np.angle(np.exp(1j * (t512 - r512))) / (2 * np.pi) * 512
    f = np.angle(np.exp(1j * (t96 - r96))) / (2 * np.pi) * 96
    n = np.round((c - f) / 96)
    out[ph] = dict(dx=f + n * 96, amp=a96 / theta(96, 'rest')[1])
np.save('warp_anim.npy', out, allow_pickle=True)
print('saved', out['open']['dx'].shape)
