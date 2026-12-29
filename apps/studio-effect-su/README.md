# StudioEffect(SU)

**StudioEffect(SU)** — сверхлёгкий клон Adobe After Effects для Android (`.apk`) в рамках проекта **Xlone-room**.

## Сравнение веса
- **Adobe After Effects (Windows)**: ~4.5 GB
- **StudioEffect(SU) (Android APK)**: **~80 KB** (актуально `1.3.95`, релиз `studioeffect-v1.3.95`)

## Скачать APK
Прямая ссылка на актуальный релиз:
- **[StudioEffect-SU.apk (последняя сборка)](https://github.com/Aleksandr-pro/Xlone-room/releases/download/studioeffect-latest/StudioEffect-SU.apk)** — постоянная ссылка, CI перезаписывает её при каждой сборке. История: [теги `studioeffect-v*`](https://github.com/Aleksandr-pro/Xlone-room/releases?q=studioeffect)

## Структура
- `src/core/` — типы данных, интерполяция, кривые Безье, выражения AE (`wiggle`, `loopOut`, `time`), иерархия `Parenting`, `Undo/Redo`, демо-пресеты.
- `src/engine/` — многослойный композитор Canvas, 11 визуальных эффектов, экспорт видео (`WebM/MP4`), кадров (`PNG`) и проектов (`.suep`).
- `src/state/` — реактивное состояние и автосохранение.
- `src/ui/` — мобильный интерфейс AE (`Viewport` + `Gizmo`, `Timeline`, `Inspector`, `Effects`, `Graph Editor`).
- `android/` — нативный Kotlin Android-хост (`MainActivity.kt` + `AndroidBridge` для MediaStore/Downloads и системного выбора медиафайлов).
