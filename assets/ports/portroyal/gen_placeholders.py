# Генератор ПЛЕЙСХОЛДЕР-слоёв порта (back/mid/front + poi.json).
# Замена настоящему арту: когда появятся сгенерированные растры, просто
# перезапиши back.png/mid.png/front.png теми же именами (2048x1024, прозрачность
# у mid/front), поправь координаты в poi.json — код трогать не нужно.
from PIL import Image, ImageDraw, ImageFilter
import json, math, os

W, H = 2048, 1024
OUT = os.path.dirname(os.path.abspath(__file__))

def lerp(a, b, k):
    return tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))

# ---------- BACK: небо, солнце, море ----------
back = Image.new('RGB', (W, H))
d = ImageDraw.Draw(back)
top = (38, 22, 58); mid = (176, 58, 42); hor = (255, 154, 92)
sea_top = (60, 40, 48); sea_bot = (16, 42, 60)
horizon = int(H * 0.58)
for y in range(H):
    if y < horizon:
        k = y / horizon
        c = lerp(top, mid, k * 1.6) if k < 0.62 else lerp(mid, hor, (k - 0.62) / 0.38)
    else:
        c = lerp(sea_top, sea_bot, (y - horizon) / (H - horizon))
    d.line([(0, y), (W, y)], fill=c)

# солнце и свечение
sun = Image.new('RGBA', (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(sun)
sx, sy, sr = int(W * 0.60), int(horizon * 0.94), 46
for r, a in [(220, 26), (140, 46), (80, 80)]:
    sd.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 190, 120, a))
sd.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(255, 240, 205, 255))
sun = sun.filter(ImageFilter.GaussianBlur(6))
back = Image.alpha_composite(back.convert('RGBA'), sun)

# бликовая дорожка на воде
d = ImageDraw.Draw(back, 'RGBA')
for i in range(90):
    yy = horizon + 8 + i * 5
    wdt = int(30 + i * 2.2)
    d.line([(sx - wdt, yy), (sx + wdt, yy)], fill=(255, 190, 120, max(12, 90 - i)))
back.save(f'{OUT}/back.png')

# ---------- MID: холмы, город, маяк (силуэты + окна) ----------
midimg = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(midimg)
hill = (42, 34, 46, 255)
d.ellipse([-200, horizon - 210, 700, horizon + 100], fill=hill)
d.ellipse([500, horizon - 260, 1500, horizon + 100], fill=(36, 28, 40, 255))
d.ellipse([1300, horizon - 180, 2200, horizon + 100], fill=hill)

town = (26, 18, 24, 255)
roof = (20, 13, 18, 255)
win = (255, 179, 92, 255)

def house(x, y, w, h, roof_h):
    d.rectangle([x, y, x + w, y + h], fill=town)
    d.polygon([(x - 6, y), (x + w + 6, y), (x + w // 2, y - roof_h)], fill=roof)
    for wx in range(x + 12, x + w - 10, 26):
        d.rectangle([wx, y + h // 3, wx + 9, y + h // 3 + 13], fill=win)

base = horizon - 6
house(620, base - 130, 150, 130, 54)
house(800, base - 100, 120, 100, 44)
house(950, base - 150, 170, 150, 62)
house(1150, base - 96, 110, 96, 40)
house(1290, base - 120, 140, 120, 50)
# маяк
d.rectangle([420, base - 230, 460, base], fill=(46, 36, 44, 255))
d.rectangle([414, base - 246, 466, base - 230], fill=(60, 30, 34, 255))
d.ellipse([430, base - 262, 450, base - 242], fill=(255, 217, 138, 255))
# пальмы-силуэты
for px, ph in [(560, 120), (1480, 140), (1560, 110)]:
    d.line([(px, base), (px + 14, base - ph)], fill=town, width=8)
    for a in range(-2, 3):
        d.arc([px + 14 - 44, base - ph - 24, px + 14 + 44, base - ph + 30],
              start=200 + a * 18, end=300 + a * 18, fill=town, width=7)
midimg.save(f'{OUT}/mid.png')

# ---------- FRONT: ближний причал (тёмные силуэты по краям кадра) ----------
front = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(front)
dark = (14, 9, 8, 255)
# сваи слева и справа
for x, top_y in [(60, 520), (150, 560), (1900, 540), (1990, 500)]:
    d.rectangle([x, top_y, x + 26, H], fill=dark)
    d.ellipse([x - 3, top_y - 14, x + 29, top_y + 10], fill=dark)
# канат между левыми сваями
d.arc([60, 480, 190, 640], start=20, end=160, fill=dark, width=10)
# бочки и ящик внизу
d.rectangle([300, H - 150, 420, H - 40], fill=dark)
d.ellipse([300, H - 170, 420, H - 130], fill=dark)
d.rectangle([1640, H - 120, 1780, H - 20], fill=dark)
d.rectangle([1662, H - 210, 1758, H - 120], fill=dark)
# чайки
for bx, by, s in [(900, 300, 26), (990, 260, 18), (840, 240, 14)]:
    d.arc([bx - s, by - s // 2, bx, by + s // 2], start=200, end=340, fill=dark, width=4)
    d.arc([bx, by - s // 2, bx + s, by + s // 2], start=200, end=340, fill=dark, width=4)
front.save(f'{OUT}/front.png')

# ---------- poi.json ----------
pois = {
    'pois': [
        {'id': 'tavern', 'x': 31, 'y': 52},
        {'id': 'governor', 'x': 49, 'y': 46},
        {'id': 'market', 'x': 60, 'y': 56},
        {'id': 'shipyard', 'x': 68, 'y': 52},
        {'id': 'sail', 'x': 50, 'y': 88},
    ]
}
with open(f'{OUT}/poi.json', 'w', encoding='utf-8') as f:
    json.dump(pois, f, ensure_ascii=False, indent=2)

print('OK: back.png mid.png front.png poi.json ->', OUT)
