# Record the real Control Center opening and closing over a chosen backdrop, N times.
# usage: python3 rec_cc.py <backdrop.png> <out-prefix> [N]   (run from the folder that holds bdprobe's show.txt)
import subprocess, time, os, sys, pyautogui
pyautogui.PAUSE = 0; pyautogui.FAILSAFE = False
CC_ICON = (1279, 15)          # menu-bar Control Center icon, points
CROP = '720:1100:2160:0'      # device px region holding the panel
def show(path):
    if os.path.exists('shown.txt'): os.remove('shown.txt')
    open('show.txt', 'w').write(os.path.abspath(path))
    while not os.path.exists('shown.txt'): time.sleep(0.05)
def start(name):
    p = subprocess.Popen(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'avfoundation', '-framerate', '60',
        '-capture_cursor', '0', '-pixel_format', 'bgr0', '-i', '1:none', '-vf', 'crop=' + CROP,
        '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', name], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    time.sleep(1.5); return p
def stop(p): p.stdin.write(b'q'); p.stdin.flush(); p.wait()
bd, pre = sys.argv[1], sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 3
show(bd)
for k in range(N):
    pyautogui.moveTo(900, 1); time.sleep(1.0)
    p = start('%s_%d.mkv' % (pre, k))
    pyautogui.moveTo(*CC_ICON); time.sleep(0.3); pyautogui.click(); time.sleep(1.6)
    pyautogui.press('esc'); time.sleep(1.4)
    stop(p); time.sleep(0.5)
