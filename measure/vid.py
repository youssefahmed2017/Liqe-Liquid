# Load an ffmpeg recording as grey frames with presentation times.
import subprocess, numpy as np
def load(path, W=720, H=1100):
    pts = [float(t) for t in subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time',
            '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.split()]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
            capture_output=True).stdout
    F = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.float32)
    return np.array(pts[:len(F)]), F
def events(F, thr=0.05):
    d = np.abs(np.diff(F, axis=0)).mean(axis=(1, 2)); return d
