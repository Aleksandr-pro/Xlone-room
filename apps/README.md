# Приложения Xlone-room

Индекс всего, что лежит в `apps/`. Каждое приложение — нативный Android `.apk`
(Kotlin-хост + WebView + своё ядро) и собирается автоматически в GitHub Actions.

| Компонент | Что это | Оригинал (Windows) | Размер APK | Версия | Скачать |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **[XL3D](./xl3d)** | Blender 5.x: моделирование, скульптинг, ноды, рендер, анимация, VSE | ~1.2 GB | **103 KB** | `1.5.x` | [XL3D.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/xl3d-latest/XL3D.apk) |
| **[StudioEffect(SU)](./studio-effect-su)** | After Effects: слои, кейфреймы, кривые Безье, эффекты, экспорт видео | ~4.5 GB | **82 KB** | `1.3.x` | [StudioEffect-SU.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/studioeffect-latest/StudioEffect-SU.apk) |
| **[XLMusic](./xlmusic)** | Spotify / Яндекс Музыка: библиотека, плейлисты, открытый поиск, миксы | ~200 MB | **3.3 MB** | `1.0.x` | [XLMusic.apk](https://github.com/Aleksandr-pro/Xlone-room/releases/download/xlmusic-latest/XLMusic.apk) |
| **[xl3d-mcp](./xl3d-mcp)** | Cloudflare Worker: мост MCP/WebSocket для управления сценой XL3D из ИИ-агентов. Не APK | — | — | `main` | — |

## Как это устроено

- **Оболочка**: `android/` в каждом приложении — Kotlin без фреймворков (`android.app.Activity` + системный `WebView` + `AndroidBridge` для файлов, MediaStore, виджетов и плеера).
- **Интерфейс**: TypeScript + React/OpenUI из `src/`, собирается `vite build` и кладётся в `assets/public` APK. Работает офлайн.
- **Ядра**: у XLMusic — Rust (`rust-core/`, JNI, только std + `jni`), у XL3D и StudioEffect — TypeScript-движки внутри интерфейса.
- **Сборка**: каждое приложение собирается своим workflow из `.github/workflows/`, публикует подписанный APK в GitHub Releases с тегом `<app>-vX.Y.Z`.

## Локальная разработка

```bash
npm install                     # один раз, воркспейсы из корня

npm run dev                     # XL3D
npm run dev:su                  # StudioEffect(SU)
npm run dev:music               # XLMusic

npm run build:xl3d              # сборка интерфейса XL3D
npm run build:su                # сборка интерфейса StudioEffect(SU)
npm run build:music             # сборка интерфейса XLMusic

npm run test:xl3d               # тесты XL3D
npm run test:su                 # тесты StudioEffect(SU)
npm run test:music              # тесты XLMusic (TS-зеркало ядра + интерфейс)
cargo test --manifest-path apps/xlmusic/rust-core/Cargo.toml   # ядро XLMusic
```

## Версии и обновления

- Тег релиза = `<app>-vX.Y.Z`; в XLMusic `X.Y.Z` берётся из номера сборки CI, и тот же номер вшивается в APK (`versionName` / `versionCode`), поэтому обновление ставится поверх предыдущей версии.
- У каждого приложения есть **постоянный релиз** `<app>-latest`: CI перезаписывает в нём APK при каждой сборке. Ссылки в документации ведут туда, поэтому не ломаются, когда «Latest» становится другой проект.
- Каждый workflow собирает только своё приложение (`paths`: `apps/<app>/**`), чтобы правка в одном проекте не выпускала релизы остальных.
- Все сборки: [github.com/Aleksandr-pro/Xlone-room/releases](https://github.com/Aleksandr-pro/Xlone-room/releases)
