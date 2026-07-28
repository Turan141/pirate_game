#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generate_art.py — генерация арта по CONCEPT_ART.md прямо в assets/.

Запуск:
  set OPENAI_API_KEY=sk-...          (или STABILITY_API_KEY, или локальный SD WebUI)
  python tools/generate_art.py --list                 показать план
  python tools/generate_art.py                        сгенерировать всё (пропуская существующие)
  python tools/generate_art.py --only port,portraits  подмножество
  python tools/generate_art.py --force                перегенерировать поверх

Провайдеры (автовыбор, можно принудить --provider):
  webui     — локальный SD WebUI (A1111): SD_WEBUI_URL, по умолч. http://127.0.0.1:7860
  openai    — OpenAI Images: OPENAI_API_KEY (модель --model, по умолч. gpt-image-1)
  stability — Stability SDXL: STABILITY_API_KEY

Зависимости: только Pillow (pip install pillow). Всё остальное — stdlib.
Прозрачность: gpt-image-1 умеет background=transparent; остальные — генерируем
на однородном фоне и вырезаем хромакей в PIL (см. key_out).
"""
import argparse, base64, io, json, os, sys, time, urllib.request, urllib.error

if hasattr(sys.stdout, 'reconfigure'):  # Windows-консоль: выводим кириллицу без падений
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# --- стилевой замок из CONCEPT_ART.md §0 (править там — и здесь) ---
# УТВЕРЖДЕНО: яркая аниме-живопись (Ghibli/Sea of Thieves). Flat-вариант отклонён.
STYLE = ("2D anime game illustration, hand-painted cel-shaded background art, Ghibli-inspired "
         "lush colors, bright saturated palette, turquoise sea, golden sunset lighting, "
         "lavender clouds, clean thick ink outlines, chunky simplified cartoon shapes, large "
         "painted color blocks, clean readable silhouettes, mobile game key art, no text, no watermark")
NEGATIVE = ("photorealistic, realistic sailing ship, ornate historical galleon, intricate rigging, "
            "dense ropes, realistic wood grain, gritty, dark fantasy, flat vector, low-poly 3D render, "
            "text, watermark, logo, UI elements, clutter, muted colors")

P = lambda prompt: f"{prompt}, {STYLE}"  # полный промпт со замком

# --- план генерации ---
# kind: ref — референс (не в игру, в assets/refs/), asset — игровой файл
# transparent=True — вырезать фон (для слоёв параллакса)
PLAN = [
  # ---- референсы для настройки шейдеров (не игровые файлы) ----
  dict(id='ref_sea', kind='ref', path='assets/refs/ref_sea.png', size=(1792, 1024),
       prompt=P("stylized cartoon pirate brig sailing toward a low sunset over a turquoise sea, "
                "chunky simplified dark hull with a clear silhouette, two large cream square sail "
                "shapes, minimal clean rigging, golden light path on water, small tropical island "
                "silhouette on the left edge, warm rim light, three seagulls, 16:9")),
  dict(id='ref_combat', kind='ref', path='assets/refs/ref_combat.png', size=(1792, 1024),
       prompt=P("two chunky cartoon pirate brigs exchanging broadside cannon fire at sunset, simple "
                "readable hull and sail shapes, minimal rigging, cannon smoke drifting over turquoise "
                "water, water splashes near dark hulls, enemy ship with dark red sails as silhouette, "
                "dramatic golden backlight, diagonal composition, 16:9")),
  dict(id='ref_boarding', kind='ref', path='assets/refs/ref_boarding.png', size=(1792, 1024),
       prompt=P("top-down view of two simplified cartoon wooden pirate ships grappled side by side, "
                "broad readable deck shapes, boarding planks, a few grappling hooks on clean ropes, "
                "two crews clashing on warm lit decks, dark sea around, 2D anime cel-shaded tactical "
                "game view, sunset ambient, 16:9")),
  dict(id='ref_storm', kind='ref', path='assets/refs/ref_storm.png', size=(1792, 1024),
       prompt=P("giant ocean whirlpool under black storm clouds, lightning bolt striking the vortex, "
                "small pirate ship on the rim for scale, dark teal palette with electric blue "
                "highlights, dramatic, 16:9")),

  # ---- порт Порт-Рояль: 3 слоя параллакса (контракт assets/ports/<id>/) ----
  dict(id='port_back', kind='asset', group='port', path='assets/ports/portroyal/back.png',
       size=(1792, 1024), out_size=(2048, 1024),
       prompt=P("tropical pirate port town panorama seen from the sea at sunset, town in a "
                "horizontal band along the shore, lush green mountains behind, lighthouse on the "
                "right cliff, two ships at the pier, warm glowing windows, turquoise sea in the "
                "foreground, horizon line around the middle of the frame, 2:1")),
  dict(id='port_mid', kind='asset', group='port', path='assets/ports/portroyal/mid.png',
       size=(1792, 1024), out_size=(2048, 1024), transparent=True,
       prompt=P("pirate port town row with warm glowing windows, lighthouse tower, palm trees, "
                "colonial buildings with red roofs, buildings arranged in a horizontal band, "
                "game parallax layer, isolated on a plain solid magenta background, 2:1")),
  dict(id='port_front', kind='asset', group='port', path='assets/ports/portroyal/front.png',
       size=(1792, 1024), out_size=(2048, 1024), transparent=True,
       prompt=P("dark wooden dock posts, hanging ropes, barrels and a coiled hawser, foreground "
                "frame elements along the bottom edge and corners only, empty center, game "
                "parallax front layer, plain solid magenta background, 2:1")),

  # ---- портреты (контракт manifest images; 512x640) ----
  dict(id='grom', kind='asset', group='portraits', path='assets/portraits/grom.png',
       size=(1024, 1536), out_size=(512, 640),
       prompt=P("burly pirate boatswain, thick beard, red bandana, bust portrait, warm rim light, "
                "dark teal background, character concept art")),
  dict(id='esmi', kind='asset', group='portraits', path='assets/portraits/esmi.png',
       size=(1024, 1536), out_size=(512, 640),
       prompt=P("young woman navigator pirate, dark hair, brass compass in hand, sly smile, bust "
                "portrait, dark teal background, character concept art")),
  dict(id='joe', kind='asset', group='portraits', path='assets/portraits/joe.png',
       size=(1024, 1536), out_size=(512, 640),
       prompt=P("old pirate gunner, eyepatch, grey stubble, scar on cheek, bust portrait, dark teal "
                "background, character concept art")),
  dict(id='slade', kind='asset', group='portraits', path='assets/portraits/slade.png',
       size=(1024, 1536), out_size=(512, 640),
       prompt=P("sinister pirate captain, black tricorn hat, goatee, cold eyes, bust portrait, dark "
                "red background, character concept art")),
  dict(id='poster', kind='asset', group='portraits', path='assets/portraits/poster.png',
       size=(1024, 1536), out_size=(512, 640),
       prompt=P("rough sketch portrait of a pirate with a big moustache on aged parchment paper, "
                "wanted poster style, sepia ink drawing, slightly wrong caricature")),

  # ---- иконки реликвий (512x512; список согласуем в CONCEPT_ART.md §8) ----
  dict(id='relic_voice', kind='asset', group='icons', path='assets/icons/relic_voice.png',
       size=(1024, 1024), out_size=(512, 512),
       prompt=P("glowing conch shell artifact, teal bioluminescent glow, dark background, game item icon, 1:1")),
  dict(id='relic_stormeye', kind='asset', group='icons', path='assets/icons/relic_stormeye.png',
       size=(1024, 1024), out_size=(512, 512),
       prompt=P("glass orb with a tiny lightning storm inside, electric blue glow, dark background, game item icon, 1:1")),
  dict(id='relic_compass', kind='asset', group='icons', path='assets/icons/relic_compass.png',
       size=(1024, 1024), out_size=(512, 512),
       prompt=P("brass compass with a blood-red needle, eerie red glow, dark background, game item icon, 1:1")),
  dict(id='relic_krakenash', kind='asset', group='icons', path='assets/icons/relic_krakenash.png',
       size=(1024, 1024), out_size=(512, 512),
       prompt=P("small obsidian jar with swirling grey mist escaping, faint tentacle shapes in the "
                "mist, dark background, game item icon, 1:1")),
  dict(id='relic_pearl', kind='asset', group='icons', path='assets/icons/relic_pearl.png',
       size=(1024, 1024), out_size=(512, 512),
       prompt=P("large lustrous black pearl with golden reflections, dark background, game item icon, 1:1")),

  # ---- карта мира (Этап 4, дёшево — сразу в копилку) ----
  dict(id='worldmap', kind='asset', group='map', path='assets/map/worldmap.png',
       size=(1536, 1024), out_size=(2048, 1366),
       prompt=P("old parchment treasure map of a fantasy archipelago, hand-drawn islands: icy, "
                "volcanic, sky island, jungle island, compass rose, sea monster doodle in the "
                "corner, warm sepia, game world map, 3:2")),
]

# ---------- провайдеры ----------
def http_json(url, body, headers, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())

def gen_webui(prompt, negative, w, h, transparent):
    base = os.environ.get('SD_WEBUI_URL', 'http://127.0.0.1:7860')
    resp = http_json(f'{base}/sdapi/v1/txt2img', {
        'prompt': prompt, 'negative_prompt': negative,
        'width': min(w, 1344), 'height': min(h, 768) if w > h else min(h, 1344),
        'steps': 25, 'cfg_scale': 7, 'sampler_name': 'DPM++ 2M Karras',
    }, {})
    return base64.b64decode(resp['images'][0])

def gen_openai(prompt, negative, w, h, transparent, model):
    key = os.environ['OPENAI_API_KEY']
    sizes = {(1536, 1024): (1536, 1024), (1024, 1536): (1024, 1536), (1024, 1024): (1024, 1024)}
    sw, sh = min(sizes, key=lambda s: abs(s[0] / s[1] - w / h))
    body = {'model': model, 'prompt': f"{prompt}\n\nAvoid: {negative}", 'size': f'{sw}x{sh}', 'n': 1}
    if transparent and model.startswith('gpt-image'):
        body['background'] = 'transparent'
    resp = http_json('https://api.openai.com/v1/images/generations', body,
                     {'Authorization': f'Bearer {key}'})
    d = resp['data'][0]
    if d.get('b64_json'):
        return base64.b64decode(d['b64_json'])
    with urllib.request.urlopen(d['url'], timeout=120) as r:
        return r.read()

def gen_stability(prompt, negative, w, h, transparent):
    key = os.environ['STABILITY_API_KEY']
    ratios = {21 / 9: '21:9', 16 / 9: '16:9', 3 / 2: '3:2', 4 / 3: '4:3', 1: '1:1', 2 / 3: '2:3', 9 / 16: '9:16'}
    ar = min(ratios, key=lambda r: abs(r - w / h))
    boundary = '----artgen' + str(int(time.time() * 1000))
    fields = {'prompt': prompt, 'negative_prompt': negative, 'aspect_ratio': ratios[ar],
              'output_format': 'png'}
    blob = b''
    for k, v in fields.items():
        blob += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    blob += f'--{boundary}--\r\n'.encode()
    req = urllib.request.Request(
        'https://api.stability.ai/v2beta/stable-image/generate/sdxl', data=blob, method='POST',
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}',
                 'Authorization': f'Bearer {key}', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=300) as r:
        return base64.b64decode(json.loads(r.read().decode())['image'])

def pick_provider(forced, model):
    if forced:
        return forced
    try:
        urllib.request.urlopen(os.environ.get('SD_WEBUI_URL', 'http://127.0.0.1:7860')
                               + '/sdapi/v1/options', timeout=2)
        return 'webui'
    except Exception:
        pass
    if os.environ.get('OPENAI_API_KEY'):
        return 'openai'
    if os.environ.get('STABILITY_API_KEY'):
        return 'stability'
    sys.exit('Нет провайдера: задай SD_WEBUI_URL / OPENAI_API_KEY / STABILITY_API_KEY '
             'или --provider. См. шапку файла.')

# ---------- постобработка ----------
def key_out(im, tol=72):
    """хромакей: вырезает однородный фон по цвету углов (для слоёв параллакса)"""
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    corners = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    bg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
    out = []
    for r, g, b, a in im.getdata():
        d2 = (r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2
        out.append((r, g, b, 0) if d2 < tol * tol else (r, g, b, a))
    im.putdata(out)
    # обрезаем пустые поля, чтобы слой не «плыл»
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

def postprocess(png_bytes, item, provider):
    from PIL import Image
    im = Image.open(io.BytesIO(png_bytes))
    if item.get('transparent') and not (provider == 'openai' and 'gpt-image' in (model or '')):
        im = key_out(im)
    out_size = item.get('out_size')
    if out_size:
        if item.get('transparent'):
            im.thumbnail((out_size[0] - 40, out_size[1] - 40), Image.LANCZOS)
            canvas = Image.new('RGBA', out_size, (0, 0, 0, 0))
            canvas.paste(im, ((out_size[0] - im.width) // 2, out_size[1] - im.height - 6), im)
            im = canvas
        else:
            im = im.convert('RGB').resize(out_size, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'PNG')
    return buf.getvalue()

# ---------- манифест ----------
def update_manifest(done_items):
    mpath = os.path.join(ROOT, 'assets/manifest.json')
    manifest = {}
    if os.path.exists(mpath):
        manifest = json.load(open(mpath, encoding='utf-8'))
    images = manifest.setdefault('images', {})
    for it in done_items:
        if it.get('group') in ('portraits', 'icons') and it.get('added'):
            images[it['id']] = it['path']
    json.dump(manifest, open(mpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

# ---------- main ----------
model = None
def main():
    global model
    ap = argparse.ArgumentParser(description='Генерация арта по CONCEPT_ART.md')
    ap.add_argument('--provider', choices=['webui', 'openai', 'stability'])
    ap.add_argument('--model', default='gpt-image-1', help='модель OpenAI Images')
    ap.add_argument('--only', help='подмножество: ref,port,portraits,icons,map или id через запятую')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--list', action='store_true')
    args = ap.parse_args()
    model = args.model

    only = set(args.only.split(',')) if args.only else None
    items = [it for it in PLAN if not only or it.get('group') in only or it['kind'] in only or it['id'] in only]
    if args.list:
        for it in items:
            mark = 'ЕСТЬ' if os.path.exists(os.path.join(ROOT, it['path'])) else '    '
            print(f"[{mark}] {it['id']:16s} -> {it['path']}")
        print(f"\nВсего: {len(items)}. Запуск без --list начнёт генерацию.")
        return

    provider = pick_provider(args.provider, model)
    print(f'Провайдер: {provider}' + (f' ({model})' if provider == 'openai' else ''))

    gens = {'webui': gen_webui, 'openai': lambda *a: gen_openai(*a, model), 'stability': gen_stability}
    done = []
    for i, it in enumerate(items, 1):
        dst = os.path.join(ROOT, it['path'])
        if os.path.exists(dst) and not args.force:
            print(f'[{i}/{len(items)}] {it["id"]}: уже есть, пропуск (--force перезапишет)')
            it['added'] = True
            done.append(it)
            continue
        print(f'[{i}/{len(items)}] {it["id"]}: генерация...', flush=True)
        try:
            raw = gens[provider](it['prompt'], NEGATIVE, *it['size'], it.get('transparent', False))
            png = postprocess(raw, it, provider)
        except urllib.error.HTTPError as e:
            print(f'  !! HTTP {e.code}: {e.read()[:300]}'); continue
        except Exception as e:
            print(f'  !! {type(e).__name__}: {e}'); continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, 'wb') as f:
            f.write(png)
        it['added'] = True
        done.append(it)
        print(f'  ok -> {it["path"]} ({len(png) // 1024} КБ)')
        time.sleep(1)  # бережём rate-limit

    update_manifest(done)
    ok = sum(1 for it in done if it.get('added'))
    print(f'\nГотово: {ok}/{len(items)}. Манифест обновлён. Проверь кадры: python -m http.server 8123')

if __name__ == '__main__':
    main()
