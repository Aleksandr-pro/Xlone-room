# Xlone-room

**Xlone-room** — репозиторий сверхлёгких нативных Android-клонов (`.apk`) тяжёлых программ для Windows.

> Наша цель: сохранить ключевые профессиональные инструменты и рабочие процессы оригинальных десктопных программ, упаковав их в нативный Android `.apk`, который весит в **сотни и тысячи раз меньше** оригинала.

---

## Каталог программ (APK)

| Приложение | Клон чего | Размер оригинала (Windows) | Размер клона (Android APK) | Версия | Скачать APK | Что внутри |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **XL3D** | Blender 5.x (5.0–5.3) | ~1.2 GB | **103 KB** | `1.5.x` | [XL3D.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/xl3d-latest/XL3D.apk) | моделирование, скульптинг, ноды, рендер, VSE, AI MCP-мост |
| **StudioEffect(SU)** | Adobe After Effects | ~4.5 GB | **82 KB** | `1.3.x` | [StudioEffect-SU.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/studioeffect-latest/StudioEffect-SU.apk) | слои, кейфреймы, Безье, 11 эффектов, экспорт видео |
| **XLMusic** | Spotify / Яндекс Музыка | ~200 MB | **3.3 MB** | `1.0.x` | [XLMusic.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/xlmusic-latest/XLMusic.apk) | Rust-ядро, поиск через VK/Яндекс/Spotify, тренды СНГ, страницы исполнителей |
| **xl3d-mcp** | — (сервер) | — | — | `main` | — | Cloudflare Worker: MCP/WebSocket-мост для ИИ-агентов |

Ссылки постоянные: `releases/download/<app>-latest/<App>.apk` — CI перезаписывает APK в этом релизе при каждой сборке, так что ссылка всегда ведёт на самую свежую версию и не ломается, когда «Latest» становится другой проект. Все версии и история — в [разделе релизов](https://github.com/Aleksandr-pro/Xlone-room/releases). Состав и команды сборки по каждому приложению: [`apps/README.md`](./apps/README.md).

---

## XL3D — Карманный Blender 5.x для Android

**XL3D** — нативное Android-приложение (`.apk`) для 3D-моделирования, скульптинга, текстурирования, нодовых шейдеров/геометрии, рендеринга, анимации и монтажа, строго следующее функциональной карте Blender 5.0–5.3 с комфортным мобильным тач-интерфейсом.

### Ключевые возможности (v1.0.0):
1. **Моделирование и геометрия**: все 12+ типов объектов (`Mesh`, `Curve`, `NURBS Surface`, `Metaball`, `3D Text`, `Lattice`, `Empty`, `Armature`, `Volume VDB`, `Point Cloud / Gaussian Splats SPZ`, `Grease Pencil 2D`, `Light`, `Camera`), Edit Mode (`Extrude`, `Inset`, `Bevel`, `Loop Cut`, `Knife`, `Bridge/Fill`, `Merge`, `Dissolve`, `Spin`, `Subdivide`, `Triangulate`, `Tris→Quads`, `Shrink/Fatten`, `Smooth`), **LoopTools 5.2** (`Circle`, `Flatten`, `Space`), стек модификаторов (Subsurf, Mirror, Solidify, Bevel, Array, Boolean, Decimate, Remesh, Displace, Cast, Weighted Normal, Geometry Nodes), UV/UDIM и авто-сглаживание нормалей.
2. **Скульптинг и ретопология**: 14 кистей включая **Scene Project (5.2)**, симметрия X/Y/Z + радиальная, маски, Face Sets, Dyntopo, Voxel/Quad Remesh, Multires.
3. **Покраска и запекание (Paint & Bake)**: Texture Paint, Vertex Paint, Weight Paint и запекание карт (`Combined`, `Diffuse`, `Normal`, `AO`, `Roughness`, `Position`, `UV`).
4. **Материалы и Shader Nodes**: Principled BSDF с **Thin Wall (5.2)** и **Glass Dispersion / Anisotropy (5.3)**, процедурные текстуры (`Noise`, `Voronoi`, `Wave`, `Musgrave`, `Checker`, `Brick`, `Magic`), `Shader to RGB`, OSL-флаг.
5. **Рендеринг и Color Management**: `Cycles`, `EEVEE (Next)`, `Workbench`, `Freestyle`, `AgX` / `Filmic` / `ACES` + `Camera Input Space (5.2)`, `Texture Cache (5.2)`, панорамные/360° проекции.
6. **Окружение и физика**: `Sky 5.3` + объемный туман, `Rigid Body`, `Cloth`, `Soft Body`, `Fluid`, `Particles`, `Hair`, `Force Fields`.
7. **Geometry Nodes 5.1–5.3 & Compositor**: `Mesh Bevel (5.2)`, `Raycast`, `Sample Sound`, `XPBD Physics`, `Point Cloud / SPZ`, GPU Compositor & String Nodes.
8. **Анимация, Риггинг и VSE 5.3**: Keyframes, F-Curves + **Gaussian Smooth (5.1)**, Shape Keys, Drivers, **Rigify Humanoid** + 2-bone IK, VSE 5.3 (`Blade 2.0`, `Ripple Delete`, экспорт **OTIO**).
9. **Asset Browser & Форматы**: импорт/экспорт `.OBJ`, `.STL`, `.PLY`, `.GLB`, `.SPZ`, плюс Spreadsheet, Outliner, Preferences (Dark/Light, RU/EN).
10. **Scripting & AI MCP Bridge (v1.2–v1.3)**: встроенный редактор кода (`bpy`/`bmesh` + JS) и WebSocket-мост `🤖 AI` для управления 3D-сценой через ИИ-агентов (Claude, ChatGPT Custom GPT Actions, Grok, Claude Code/Desktop) на базе бесплатного **Cloudflare Worker** (`apps/xl3d-mcp`) — см. [`docs/MCP_CLOUDFLARE_SETUP.md`](./docs/MCP_CLOUDFLARE_SETUP.md).

---

## StudioEffect(SU) — Карманный After Effects для Android

**StudioEffect(SU)** — нативное Android-приложение (`.apk`) для моушн-дизайна, кейфрейм-анимации, композитинга и визуальных эффектов в стиле Adobe After Effects.

---

## XLMusic — карманный Spotify / Яндекс Музыка на Rust

**XLMusic** — нативное Android-приложение (`.apk`) для музыки: библиотека, плейлисты, открытый поиск треков, умные миксы и перенос музыки с других платформ.

- **Ядро на Rust** (`libxlmusic_core.so`, JNI, только std + `jni`): нечёткий матчинг треков с транслитерацией RU↔LAT, разбор ссылок и выгрузок Spotify/Apple/Яндекс/VK/Deezer, CSV/JSON/M3U/текст, сортировка и умная дедупликация плейлистов, генератор миксов и очередь воспроизведения. Всё покрыто `cargo test`.
- **Интерфейс на OpenUI, дизайн liquid glass**: чёрная основа и жёлтый акцент, стеклянные панели с `backdrop-filter`, плавающие капсулы навигации и плеера, свой набор штриховых иконок (без эмодзи), генеративный экран микса собран из компонентов `@openuidev/react-ui` и токенов OpenUI.
- **Поиск как система**: сначала музыкальные сервисы (Яндекс Музыка — без ключа, гостевой выдачей; VK и Spotify — по ключам), затем открытые каталоги Audius, Internet Archive, iTunes и Deezer, если сервисы не ответили. Статусы по каждому источнику, разворот запроса в транслит и «чистый вид», склейка дубликатов, объяснение причин попадания в выдачу, фильтр «только полные», история и кэш.
- **Нативная оболочка**: Kotlin + `MediaSession` (экран блокировки, наушники), foreground-сервис, уведомление с обложкой.
- **Виджеты на главный экран**: «Сейчас играет» (⏮ ⏯ ⏭, размытая обложка в фоне, прогресс, счётчик очереди) и «Плейлисты» (три плейлиста с обложками + микс) — стеклянные карточки в чёрно-жёлтой палитре.
- **Обновления поверх и сохранность данных**: постоянный ключ подписи APK (обновление не требует удаления приложения), «Бэкап» и «Восстановить» библиотеки в настройках.
- **Поиск и воспроизведение через музыкальные сервисы**: основной путь — **Яндекс Музыка** (ищет и **без ключа**; трек играет внутри приложения — 30 c гостем, целиком с токеном), **VK** (прямые ссылки, играет целиком по токену) и **Spotify** (поиск и превью по Client ID + Secret); ключи хранятся только на телефоне. В браузер за треком не уводим — «Открыть в сервисе» осталось отдельной кнопкой.
- **Откуда берутся полные треки**: SoundCloud и SeFon — каталоги без подписки и без ключей, они всегда участвуют в выдаче; если сервис отдал только 30 секунд, приложение само подставляет полную версию из них.
- **Полный трек или 30 секунд**: Яндекс отдаёт полный поток только с Я.Плюсом, поэтому без подписки трек играет 30 секунд (плеер честно показывает «30 c»); VK-ключ играет целиком и бесплатно.
- **Резервные открытые каталоги**: Audius, Deezer, iTunes и Internet Archive — включаются автоматически, только если сервисы не вернули ни одного трека. Ядро разворачивает запрос в транслит и «ключевое слово», склеивает дубликаты и объясняет выдачу.
- **Тренды СНГ**: тикток-вирусное, хиты, рэп, казахстанская сцена (Скриптонит, Ирина Кайратовна, Димаш, q-pop) — подборки ротируются по дням; тап по исполнителю открывает его каталог.
- **Диагностика**: видно, какой каталог ответил, за сколько и с какой ошибкой — вместо общего «проверьте интернет».
- **Всё на телефоне**: без аккаунтов и подписок, бэкап библиотеки в JSON, экспорт плейлистов в M3U8/CSV/TXT.

Подробности: [`apps/xlmusic/README.md`](./apps/xlmusic/README.md)

---

## Разработка

```bash
npm install
npm run dev        # Предпросмотр XL3D в браузере
npm run dev:music  # Предпросмотр XLMusic в браузере
npm run dev:su     # Предпросмотр StudioEffect(SU) в браузере
npm test           # Юнит-тесты всех рабочих пространств
npm run build      # Сборка всех приложений для Android APK
npm run test:music # Тесты интерфейса XLMusic (vitest)
```

Нативные Android-проекты находятся в `apps/xl3d/android` и `apps/studio-effect-su/android`.
Подробнее см. [`PLAN.md`](./PLAN.md) и [`TODO.md`](./TODO.md).
