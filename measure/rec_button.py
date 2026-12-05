# Record ctlprobe's glass buttons at 60 fps with ffmpeg (lossless, host-clock pts that match ctlprobe's event times)
# while ctlprobe presses them with posted events. Same method as rec_slider.py; run from the folder ctlprobe runs in.
# Keep the probe window on top, the screen awake (caffeinate -d) and unlocked: check with screencapture first.
# usage: python3 rec_button.py "take('prom_hold', 63, 348, 500)"   (content x, y of the press; hold ms)
import subprocess, time, os, sys
def run(lines):
    if os.path.exists('cmd_done.txt'): os.remove('cmd_done.txt')
    open('cmd.tmp','w').write('\n'.join(lines)+'\n'); os.rename('cmd.tmp','cmd.txt')
    while not os.path.exists('cmd_done.txt'): time.sleep(0.02)
CROP = 'crop=400:72:60:858'   # device px around glass_prominent and glass_capsule (screen = content + (20, 104), x2)
GCROP = 'crop=150:72:2290:784'   # around glass
def take(name, x, y, hold, settle=800, crop=CROP):
    run(['front', 'wait 300', f'move {x} {y}', 'wait 50', 'log /dev/null'])
    p = subprocess.Popen(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'avfoundation', '-framerate', '60', '-capture_cursor', '0',
        '-pixel_format', 'bgr0', '-i', '1:none', '-copyts', '-vf', crop, '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', name + '.mkv'],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    run([f'down {x} {y}', f'wait {hold}', f'up {x} {y}', f'wait {settle}', f'log {os.path.abspath(name)}.ev'])
    time.sleep(0.3)
    p.stdin.write(b'q'); p.stdin.flush(); p.wait()
    subprocess.run(f'ffprobe -v error -select_streams v -show_entries frame=pts_time -of csv=p=0 {name}.mkv > {name}.pts', shell=True)
if __name__ == '__main__': exec(sys.argv[1])
