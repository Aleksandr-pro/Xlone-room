# XLMusic — stability and responsive widgets

User's actual launcher screenshot showed that Studio text/art stayed at the minimum sizes when expanded, while Crate and Studio both drew two different rounded outlines. The empty Crate had only a tiny centered sentence.

## Changes
- Five widgets calculate fonts and artwork/control geometry from the allocated dp dimensions. Android 12+ uses exact responsive RemoteViews alternatives from the launcher; older hosts use orientation-specific dimensions. At a representative 370×196 Studio, the title grows from 16sp to ~29sp, artist from 11sp to ~19sp, art width from 84dp to 144dp, play button from 40dp to 56dp. Smaller cells keep bounded geometry; large cells may show two artist lines.
- A single background image owns the outline, avoiding the double frame visible in the screenshot. Rounded pixel radius is based on dp, not a percentage of the resized rectangle. Corrected Canvas paint-alpha leakage from the translucent record grooves into the gold label and fallback sleeve initials.
- Crate uses larger playlist names and a separate counts line. The empty state has a visible illustration, title and direct library shortcut. No fictitious playlists appear.
- Playback: generation tokens reject delayed responses and retries for superseded selections. Old audio is released when a new track is requested. Pausing during preparation invalidates the request. Re-buffering cannot restart a paused track or duplicate its play count. Media-session play is idempotent. Old notification artwork cannot overwrite new metadata. Stats tick only during actual playback and begin after one second, rather than incrementing immediately.
- Queue: native state includes queue IDs; the app restores order and index after relaunch and does not send a stale unrelated queue into the native service. Invalid start indices are clamped.
- Stats: old versions stored only lifetime starts, although daily/weekly cards displayed them next to period-specific seconds. New starts are recorded by day. Legacy totals are preserved and explicitly marked as lifetime where historical attribution is unknown; no old counts are invented.

## Verification
- TypeScript, Vite, 67 frontend tests including restored native queue and legacy/period count semantics.
- Actual production Kotlin helper classes compiled with Kotlin 2.0.21 and exercised on 66 size/font-scale combinations; generation and period-count invariants passed.
- Actual Stats.kt compiled on JVM with an in-memory preferences test double: old seconds/lifetime counts preserved, new day starts and migration fields persisted correctly.
- Five compiled-resource contracts, IDs, previews, single-root-background and limits checked locally.
- APK will be signed and built by the existing Android/Rust CI. Launcher previews are illustrations from local generated assets, not screenshots of a physical Android device. Hardware launcher placement, audio focus and real playback still require a physical device.
