#!/usr/bin/env python3
# generate_audio.py — генерация музыки/звука через ElevenLabs API прямо в assets/audio/.
# Ключ: ELEVENLABS_API_KEY в окружении или строкой в .env (рядом с проектом).
#
#   python tools/generate_audio.py --list            план без генерации
#   python tools/generate_audio.py                   всё, чего нет на диске
#   python tools/generate_audio.py --only music_sea  подмножество (через запятую)
#   python tools/generate_audio.py --force           поверх существующих
#
# Музыка: POST /v1/music (prompt + music_length_ms + force_instrumental).
# Файлы кладутся по контракту assets/manifest.json -> "audio" (см. js/assets.js);
# игра сама подхватывает файлы, код не трогаем.
import json, os, sys, time, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'audio')
API = 'https://api.elevenlabs.io/v1/music'

# План: 4 темы под переключатель в js/sound.js (sea/port/battle/storm).
# Промпты просят «seamless loop» — треки крутятся в <audio loop>.
PLAN = [
  dict(id='music_sea', ms=90000, prompt=
    'Epic orchestral pirate adventure theme, majestic calm sailing on the open sea at sunset, '
    'warm strings, french horns, gentle cinematic percussion, adventurous and free mood, '
    'seamless loop, instrumental, no vocals'),
  dict(id='music_port', ms=90000, prompt=
    'Cozy medieval port town atmosphere music, cheerful acoustic sea shanty without vocals, '
    'accordion, fiddle, acoustic guitar, light tavern percussion, dockside evening mood, '
    'seamless loop, instrumental, no vocals'),
  dict(id='music_battle', ms=90000, prompt=
    'Intense naval battle orchestral music, pounding war drums, urgent staccato strings, '
    'heroic brass stabs, cinematic action tension, pirates boarding fight, '
    'seamless loop, instrumental, no vocals'),
  dict(id='music_storm', ms=90000, prompt=
    'Dark ominous supernatural storm at sea, low brooding drones, tense tremolo strings, '
    'distant thunderous percussion, mystical whirlpool danger, '
    'seamless loop, instrumental, no vocals'),
]


def api_key():
    key = os.environ.get('ELEVENLABS_API_KEY')
    if key:
        return key
    env = os.path.join(ROOT, '.env')
    if os.path.exists(env):
        for line in open(env, encoding='utf-8'):
            if line.startswith('ELEVENLABS_API_KEY='):
                return line.split('=', 1)[1].strip()
    sys.exit('Нет ELEVENLABS_API_KEY: задай в окружении или в .env')


def compose(item, key):
    body = json.dumps({
        'prompt': item['prompt'],
        'music_length_ms': item['ms'],
        'model_id': 'music_v1',
        'force_instrumental': True,
    }).encode()
    req = urllib.request.Request(API, data=body, method='POST', headers={
        'xi-api-key': key, 'Content-Type': 'application/json',
    })
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f'ElevenLabs {e.code}: {e.read().decode()[:400]}')


def update_manifest(done_ids):
    """Прописывает сгенерированные треки в assets/manifest.json -> "audio"."""
    path = os.path.join(ROOT, 'assets', 'manifest.json')
    try:
        man = json.load(open(path, encoding='utf-8'))
    except FileNotFoundError:
        man = {}
    audio = man.setdefault('audio', {})
    for i in done_ids:
        audio[i] = f'assets/audio/{i}.mp3'
    json.dump(man, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')  # Windows cp1252
    args = sys.argv[1:]
    if '--list' in args:
        for it in PLAN:
            have = os.path.exists(os.path.join(OUT, it['id'] + '.mp3'))
            print(f"{'[есть]' if have else '[нет] '} {it['id']}  ({it['ms']//1000}с)  {it['prompt'][:70]}...")
        return
    only = None
    if '--only' in args:
        i = args.index('--only')
        only = set(args[i + 1].split(','))
    force = '--force' in args

    os.makedirs(OUT, exist_ok=True)
    key = api_key()
    todo = [it for it in PLAN if (not only or it['id'] in only)]
    done = []
    for it in todo:
        path = os.path.join(OUT, it['id'] + '.mp3')
        if os.path.exists(path) and not force:
            print(f"пропуск {it['id']} (уже есть, --force переписать)")
            done.append(it['id'])  # файл на месте — пусть будет в манифесте
            continue
        print(f"генерация {it['id']} ({it['ms']//1000}с)...", flush=True)
        mp3 = compose(it, key)
        with open(path, 'wb') as f:
            f.write(mp3)
        done.append(it['id'])
        print(f"  → {path} ({len(mp3)//1024} КБ)")
        time.sleep(1)  # не долбим API
    if done:
        update_manifest(done)
    print('готово')


if __name__ == '__main__':
    main()
