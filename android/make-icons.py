"""Android icons of «Мой Тандем» from the Пульт icon (src-tauri/icons/icon.png).

python3 android/make-icons.py  — writes app/src/main/res/{mipmap-*,drawable-*} and prints the tile colour.
The launcher icon is the Пульт tile as is; the adaptive one (Android 8+) is the orange background plus the
white «Т» of Gantt bars; the notification icon is that «Т» in white on transparent (Android draws it in one colour).
"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, '..', 'src-tauri', 'icons', 'icon.png')
RES = os.path.join(ROOT, 'app', 'src', 'main', 'res')
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

src = Image.open(SRC).convert('RGBA')
W, H = src.size
orange = src.getpixel((W // 2, H - 20))[:3]

# The «Т»: how far each pixel went from the tile's orange towards white (green channel) — white with that alpha.
glyph = Image.new('RGBA', src.size, (0, 0, 0, 0))
gp, sp = glyph.load(), src.load()
for y in range(H):
    for x in range(W):
        r, g, b, a = sp[x, y]
        if a < 250: continue
        k = max(0.0, min(1.0, (g - orange[1]) / (255 - orange[1])))
        if k > 0.04: gp[x, y] = (255, 255, 255, round(255 * k))

def save(img, folder, name, px):
    d = os.path.join(RES, folder); os.makedirs(d, exist_ok=True)
    img.resize((px, px), Image.LANCZOS).save(os.path.join(d, name), optimize=True)

for dens, f in DENS.items():
    save(src, f'mipmap-{dens}', 'ic_launcher.png', round(48 * f))
    # adaptive foreground: 108dp canvas, the tile's 512 px mapped onto its central 72dp (the «Т» stays in the safe 66dp)
    fg = Image.new('RGBA', (432, 432), (0, 0, 0, 0)); fg.alpha_composite(glyph.resize((288, 288), Image.LANCZOS), (72, 72))
    save(fg, f'mipmap-{dens}', 'ic_launcher_foreground.png', round(108 * f))
    # notification: the «Т» cropped to its box with a margin, 24dp
    box = glyph.getbbox(); side = max(box[2] - box[0], box[3] - box[1]) + 64
    n = Image.new('RGBA', (side, side), (0, 0, 0, 0)); n.alpha_composite(glyph.crop(box), ((side - box[2] + box[0]) // 2, (side - box[3] + box[1]) // 2))
    save(n, f'drawable-{dens}', 'ic_notification.png', round(24 * f))
print('#%02X%02X%02X' % orange)
