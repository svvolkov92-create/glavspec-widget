"""Android icons of «Мой Тандем» from the Тандем logo (android/logo-tandem.png, transparent background).

python3 android/make-icons.py  — writes app/src/main/res/{mipmap-*,drawable-*}.
The launcher icon is the logo on a white rounded tile; the adaptive one (Android 8+) is a white background plus
the logo in the safe zone; the notification icon is the logo's silhouette in white (Android draws it in one colour).
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'logo-tandem.png')
RES = os.path.join(ROOT, 'app', 'src', 'main', 'res')
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
N = 1024  # the working size

logo = Image.open(SRC).convert('RGBA')
logo = logo.crop(logo.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())

def fit(img, box):
    """img scaled to fit a box×box square, centred, on transparent."""
    k = box / max(img.size)
    im = img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)
    out = Image.new('RGBA', (box, box), (0, 0, 0, 0)); out.alpha_composite(im, ((box - im.size[0]) // 2, (box - im.size[1]) // 2))
    return out

def canvas(inner, ratio):
    """the logo fitted in ratio of an N×N transparent canvas."""
    c = Image.new('RGBA', (N, N), (0, 0, 0, 0)); box = round(N * ratio)
    c.alpha_composite(fit(inner, box), ((N - box) // 2, (N - box) // 2)); return c

def save(img, folder, name, px):
    d = os.path.join(RES, folder); os.makedirs(d, exist_ok=True)
    img.resize((px, px), Image.LANCZOS).save(os.path.join(d, name), optimize=True)

# launcher (older Android): a white rounded tile, the logo at 70 %
tile = Image.new('RGBA', (N, N), (0, 0, 0, 0))
ImageDraw.Draw(tile).rounded_rectangle((8, 8, N - 8, N - 8), radius=round(N * 0.22), fill=(255, 255, 255, 255))
tile.alpha_composite(canvas(logo, 0.70))
# adaptive foreground: 108dp canvas, the logo within the central 60dp (the safe zone is 66dp)
fg = canvas(logo, 60 / 108)
# notification: the silhouette in white, 24dp with a margin
sil = Image.new('RGBA', logo.size, (255, 255, 255, 0)); sil.putalpha(logo.getchannel('A'))
note = canvas(sil, 0.86)

for dens, f in DENS.items():
    save(tile, f'mipmap-{dens}', 'ic_launcher.png', round(48 * f))
    save(fg, f'mipmap-{dens}', 'ic_launcher_foreground.png', round(108 * f))
    save(note, f'drawable-{dens}', 'ic_notification.png', round(24 * f))
print('ok')
