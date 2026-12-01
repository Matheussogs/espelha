import mss, time, subprocess
from mss.tools import to_png

electron = r"C:/Users/Matheus/Radar/espelha/node_modules/electron/dist/electron.exe"
script = r"C:/Users/Matheus/Radar/espelha/build/cena-secundaria.js"
p = subprocess.Popen([electron, script])
time.sleep(5)

with mss.mss() as s:
    print("monitores:", s.monitors)
    m = s.monitors[2] if len(s.monitors) > 2 else s.monitors[1]
    img = s.grab(m)
    to_png(img.rgb, img.size, output=r"C:/Users/Matheus/Radar/espelha/.teste/cena-sec.png")
    print("salvo:", m)

p.terminate()