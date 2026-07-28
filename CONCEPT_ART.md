# CONCEPT_ART.md — концепт-план целевого визуала
## «Пираты: Море Легенд» — как игра будет выглядеть после замены моков

Этот документ — договор о визуале. Порядок работы:
1. Согласуем стилевой замок, палитру и композиции (правим этот файл).
2. Генерируем ОДИН эталонный кадр (№1 «Море») → утверждаем.
3. По эталону генерируем остальное тем же замком — стиль не распадётся.
4. Я встраиваю арт в игру по готовым контрактам (ниже), логику не трогаем.
5. Каждая подмена = запуск + кадр на сверку с этим документом.

Важно: все кадры ниже — это ЦЕЛИ, а не текущее состояние. Текущие примитивы —
заглушки под эти цели; слои замены уже заложены в код (`js/assets.js`).

---

## 0. СТИЛЕВОЙ ЗАМОК (добавляется в КАЖДЫЙ промпт)

**УТВЕРЖДЕНО направление: яркая аниме-живопись (Ghibli/Sea of Thieves настроение).**
Образцы-эталоны: панорама порта (бирюзовое море, город полосой, маяк) и key art
с капитаном на корме (золото заката, лавандовые облака, арка с водопадом).
Первый flat-вариант (тёмный, векторный) — отклонён.

```
2D anime game illustration, hand-painted cel-shaded background art, Ghibli-inspired
lush colors, bright saturated palette, turquoise sea, golden sunset lighting,
lavender clouds, clean thick ink outlines, chunky simplified cartoon shapes,
large painted color blocks, clean readable silhouettes, mobile game key art,
no text, no watermark
```

Негатив-промпт (всегда):
```
photorealistic, realistic sailing ship, ornate historical galleon, intricate
rigging, dense ropes, realistic wood grain, gritty, dark fantasy, flat vector,
low-poly 3D render, text, watermark, logo, UI elements, clutter, muted colors
```

Палитра (токены, сверять каждый кадр; совпадает с игровыми шейдерами):
- горизонт заката `#ff9a5c`, солнце `#fff2c8`, зенит лавандово-синий `#5a5aa8`
- море глубокое `#0b3d5c`, море светлое `#2387a0`, пена `#eaf6f4`
- острова: зелень `#4a9a44`, песок `#e3cf9a`, скалы `#6d6a63`
- паруса `#f2e3c6`, дерево `#6b4226`, золото UI `#e8b54a`, акцент `#c8372d`
- шторм: небо `#1c2733`, вода `#0a2430`, молния `#dfeeff`

Правила читаемости на мобилке: один кадр = один фокус; фон проще фронта;
контровой свет заката оставляет героя тёмным силуэтом со светлым контуром.

---

## 1. КЛЮЧЕВОЙ КАДР — МОРЕ (эталон всего проекта)

Что продаём: фантазия «я пират» за 3 секунды. Это икону/скрин стора тоже из него возьмём.

- Композиция: камера за кормой 3/4. Корабль на правой трети, идёт на закат.
  Солнце у горизонта левее центра, бликовая дорожка ведёт взгляд к кораблю.
  Остров-силуэт на левом краю, 3 чайки. Низкий горизонт (2/3 кадра — небо).
- Свет: контровой, паруса просвечивают кремом, корпус — тёмный с золотым контуром.
- Промпт:
```
stylized cartoon pirate brig sailing toward a low sunset over a turquoise sea,
chunky simplified dark hull with a clear silhouette, two large cream square sail
shapes, minimal clean rigging, golden light path on water, small tropical island
silhouette on the left edge, warm rim light, three seagulls, 2D anime cel-shaded
game illustration, 16:9
```
- В игру: НЕ растр — это референс-мишень для шейдера воды/неба (настройка
  под кадр) и для вида корабля. Текущий рендер уже ~70% от него.

## 2. МОРСКОЙ БОЙ

- Композиция: два корабля бортами по диагонали кадра, между ними дым залпа
  и фонтаны брызг. Наш корабль ближе и крупнее, враг — силуэт с алыми парусами.
- Читаемость: дым светлый на тёмном море; вспышки орудий — тёплые точки.
- Промпт:
```
two chunky cartoon pirate brigs exchanging broadside cannon fire at sunset,
simple readable hull and sail shapes, minimal rigging, cannon smoke drifting
over turquoise water, water splashes near dark hulls, enemy ship with dark red
sails as silhouette, dramatic golden backlight, diagonal composition, 2D anime
cel-shaded game illustration, 16:9
```
- В игру: референс для VFX (дым залпа, брызги, вспышки) — доработка эффектов в
  `combat.js` под кадр. HUD поверх (бары, снаряды) остаётся кодовым.

## 3. АБОРДАЖ (вид сверху)

- Композиция: две палубы сцеплены вертикально по центру кадра, трапы-мостики,
  крючья на канатах, две группировки фигурок (наши синие / враг алые).
  Море вокруг — тёмное, палубы тёплые.
- Промпт:
```
top-down view of two simplified cartoon wooden pirate ships grappled side by
side, broad readable deck shapes, boarding planks, a few grappling hooks on
clean ropes, two crews clashing on warm lit decks, dark sea around, 2D anime
cel-shaded tactical game view, sunset ambient, 16:9
```
- В игру: референс подсветки палуб и жетонов; сцена уже есть в 3D — подтянуть
  свет/цвет под кадр. Опционально: сгенерированный фон-подложка под тактику.

## 4. ПОРТ-ПАНОРАМА (главный потребитель растра)

Целевой вид: «открытка» порта — живая картинка с POI, НЕ 3D-город.
Технически — 3 слоя с параллаксом (контракт уже работает: `assets/ports/<id>/`):

- `back.png` (2048×1024): небо, дальние холмы, море у горизонта.
```
tropical pirate port bay at sunset seen from the sea, distant green hills,
calm water at the horizon line lower third, painterly, flat game background, 2:1
```
- `mid.png` (2048×1024, прозрачность): город-силуэт с тёплыми окнами, маяк,
  пальмы. Строения крупные, читаемые, сгруппированы по POI.
```
pirate port town silhouette with warm glowing windows, lighthouse on the left,
palm trees, colonial buildings with red roofs, painterly, game parallax layer,
isolated on transparent background, 2:1
```
- `front.png` (2048×1024, прозрачность): ближний план-рамушка — сваи, канаты,
  бочки по нижним углам, тёмные.
```
dark wooden dock posts, hanging ropes, barrels, foreground frame elements at
the bottom corners, silhouette style, game parallax front layer, transparent
background, 2:1
```
- `poi.json` — координаты POI в % кадра: размечаю по готовому арту за один проход.

Вариации по темам островов (Этап 4): ледяной, вулканический, небесный, джунгли —
тот же 3-слойный контракт, меняется палитра и силуэты. Список тем фиксируем здесь
перед генерацией.

## 5. АНОМАЛИЯ (шторм + водоворот)

- Композиция: водоворот в левой трети, кораблик на его краю — масштаб-контраст.
  Молния бьёт в воронку. Палитра: тёмная бирюза + электрические блики.
- Промпт:
```
giant ocean whirlpool under black storm clouds, lightning bolt striking the
vortex, small pirate ship on the rim for scale, dark teal palette with electric
blue highlights, stylized painterly, dramatic, mobile game key art, 16:9
```
- В игру: референс штормовой палитры для шейдеров (уже есть uStorm) и формы
  воронки; остаётся рендером, не растром.

## 6. КОРАБЛИ (4 класса) — решается формат

Нужно ОДНО решение (влияет на пайплайн):
- **Вариант А — твои GLB**: low-poly модели (Quaternius-стиль). Слот готов в
  `js/assets.js`: кладёшь `assets/ships/<class>.glb` + запись в manifest.
- **Вариант Б — сгенерированные спрайты**: side-view PNG по классам, корабль
  становится билбордом (дешевле, но теряем качку/крен 3D).
Рекомендую А: качка и абордаж сверху уже живут в 3D.
Референс для моделлера/генератора:
```
low-poly pirate brig, two masts, cream square sails, black flag, warm brown
hull with dark trim, stylized mobile game asset, clean geometry, studio
render on neutral background
```
Классы: шлюп (1 мачта, малый), бриг (2, базовый), галеон Дозорных (3, серо-синий),
фрегат-охотник (пост-MVP).

## 7. ПОРТРЕТЫ (офицеры, капитаны, плакат)

Единый шаблон: бюст по плечи, фон тёмная бирюза, тёплый контровой.
- Боцман Гром: `burly pirate boatswain, thick beard, red bandana, painterly avatar portrait, dark teal background, character concept art`
- Эсми «Карта»: `young woman navigator, dark hair, brass compass in hand, sly smile, painterly avatar portrait, dark teal background`
- Одноухий Джо: `old pirate gunner, eyepatch, grey stubble, scar, painterly avatar portrait, dark teal background`
- Капитан Морган Слейд (враг): `sinister pirate captain, black tricorn, goatee, painterly avatar portrait, dark red background`
- Плакат «РАЗЫСКИВАЕТСЯ»: тот же шаблон + намеренная ошибка (усы/шрам не туда) —
  фирменный гэг механики №1.
Формат: PNG 512×640, в UI вместо SVG из `ui.js` (слот: `portraitSVG` → `<img>`).

## 8. ИКОНКИ РЕЛИКВИЙ (5 шт.)

Шаблон: артефакт на тёмном фоне, бирюзовое свечение, одна форма = одна сила.
Пример: `glowing conch shell artifact, teal bioluminescent glow, dark background, game item icon, painterly, 1:1`

Список (предложение — правим тут, промпты уже в `tools/generate_art.py`):
1. **Голос Глубины** (`relic_voice`, раковина) — дышишь под водой / на суше не больше суток
2. **Око Шторма** (`relic_stormeye`, сфера с молнией) — гонишь ветер в паруса / шторм охотится за тобой
3. **Кровавый Компас** (`relic_compass`) — указывает ближайшую добычу / Дозорные чуют тебя издалека
4. **Пепел Кракена** (`relic_krakenash`, кувшин с туманом) — зовёшь туман-укрытие / в нём прячутся и враги
5. **Чёрный Жемчуг** (`relic_pearl`) — цены в портах в твою пользу / награда за голову растёт вдвое

## 9. КАРТА МИРА (Этап 4, ранний референс)

```
old parchment treasure map of a fantasy archipelago, hand-drawn islands with
themed landmarks, compass rose, sea monster doodle in the corner, warm sepia,
game world map, 4:3
```

---

## Таблица ассетов и контрактов подмены

| Ассет | Формат | Куда класть | Что включается |
|---|---|---|---|
| Порт back/mid/front | PNG 2048×1024 | `assets/ports/<id>/` | уже работает (raster-режим) |
| POI порта | % кадра | `assets/ports/<id>/poi.json` | уже работает |
| Корабли ×4 | GLB | `assets/ships/<class>.glb` | слот в `assets.js` (вариант А) |
| Портреты ×4+ | PNG 512×640 | `assets/portraits/<id>.png` | замена `portraitSVG` в `ui.js` |
| Иконки реликвий ×5 | PNG 512 | `assets/icons/relic_<id>.png` | карточка реликвии в `ui.js` |
| Плакат | PNG 512×640 | `assets/portraits/poster.png` | `#poster` в `index.html` |
| Карта мира | PNG 2048 | `assets/map/worldmap.png` | экран карты (Этап 4) |
| VFX-референсы | PNG/JPG | `CONCEPT_ART.md` (ссылки) | настройка шейдеров/эффектов |

## Чеклист согласования (отметь/поправь — и начинаем генерацию)

- [ ] Стилевой замок и негатив-промпт
- [ ] Палитра (9 токенов + штормовые 3)
- [ ] Композиции кадров 1–5
- [x] Формат кораблей: **А (GLB)** — выбрано; слот готов (`assets/ships/<class>.glb` + manifest)
- [x] Производство арта: **генерирует владелец проекта** по промптам из этого файла,
      файлы кладутся в `assets/` по таблице контрактов — код не трогаем
- [ ] Набор тем островов для портов (Этап 4)
- [ ] Список 5 реликвий (название/сила/проклятие)
- [ ] Эталонный кадр №1 утверждён после генерации

### Порядок первой партии (минимум для «по красоте»)
1. Порт: `back.png mid.png front.png` в `assets/ports/portroyal/` → игра сама
   переключится на растр (PIL-плейсхолдеры заменятся), затем правлю `poi.json` под арт.
2. Портреты: `grom esmi joe poster` (512×640) в `assets/portraits/` + записи
   в `assets/manifest.json` → `"images"`.
3. Кадр №1 «Море» — как референс для подстройки шейдеров (растр не нужен).
