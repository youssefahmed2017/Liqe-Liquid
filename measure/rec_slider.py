# Record a ctlprobe slider at 60 fps with ffmpeg (lossless, host-clock pts that match ctlprobe's event times)
# while ctlprobe presses it with posted events. Run from the folder ctlprobe runs in (it reads cmd.txt there).
# The probe's own ScreenCaptureKit recorder reaches only ~30 fps in Low Power Mode, so this records the screen instead.
# Keep the screen unlocked and awake (caffeinate -d): a locked screen records black.
# usage: python3 rec_slider.py "take('press0', 108, 108, 0)"   (vertical: content-y from, to, drag ms; axis='h' for horizontal)
import subprocess, time, os, sys
def run(lines):
    if os.path.exists('cmd_done.txt'): os.remove('cmd_done.txt')
    open('cmd.tmp','w').write('\n'.join(lines)+'\n'); os.rename('cmd.tmp','cmd.txt')
    while not os.path.exists('cmd_done.txt'): time.sleep(0.02)
CROP = 'crop=120:304:2316:280'   # device px around slider_v: screen points (1158,140,60,152) x2; screen = content + (20, 104)
CX = 1168
HCROP, HY = 'crop=520:100:780:281', 62   # horizontal slider: device px around its track; content y of its centre line
def take(name, y0, y1, ms, hold=400, settle=1000, axis='v'):
    crop = CROP if axis == 'v' else HCROP
    pt = (lambda v: f'{CX} {v:.2f}') if axis == 'v' else (lambda v: f'{v:.2f} {HY}')
    L = ['front', 'wait 300', f'move {pt(y0)}', 'wait 50', 'log /dev/null']
    run(L)
    p = subprocess.Popen(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'avfoundation', '-framerate', '60', '-capture_cursor', '0',
        '-pixel_format', 'bgr0', '-i', '1:none', '-copyts', '-vf', crop, '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', name + '.mkv'],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    steps = max(1, int(ms / 8)); L = [f'down {pt(y0)}', f'wait {hold}']
    for i in range(1, steps + 1): L += [f'move {pt(y0 + (y1 - y0) * i / steps)}', 'wait 8']
    L += ['wait 40', f'up {pt(y1)}', f'wait {settle}', f'log {os.path.abspath(name)}.ev']
    run(L); time.sleep(0.3)
    p.stdin.write(b'q'); p.stdin.flush(); p.wait()
    subprocess.run(f'ffprobe -v error -select_streams v -show_entries frame=pts_time -of csv=p=0 {name}.mkv > {name}.pts', shell=True)
if __name__ == '__main__': exec(sys.argv[1])
