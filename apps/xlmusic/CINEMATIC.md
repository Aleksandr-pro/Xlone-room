# Social Studio Cinematic

Four new visual presets alongside the previous four. Opt-in and duration controls are unchanged.
- Night Drive: custom rain-soaked skyline artwork, looping virtual camera drift, individual rain streaks and lens glow.
- Dreamscape: original ocean sunset artwork, gently looping camera motion and light glints.
- Vinyl 3D: procedural record with shaded thickness, groove detail, rotating label and moving light.
- Minimal: softly blurred artwork-derived palette, floating sleeve and gentle ambient light.

The two WebP scene assets were generated for this project (original imagery, no external footage). The 665 × 1182 source panels are resampled into the selected HD or Full HD composition; typography and animation are generated at the actual output resolution. No copyrighted audio is used or captured.

Select 720p (720 × 1280) or 1080p (1080 × 1920), both at 24 FPS and 10 s to 4 min. The preview renders a lower-resolution Canvas using the same normalized scene layout; export transfers the full-resolution background/foreground PNG atlas and renders native H.264. 1080p uses 6 Mbps for short clips, 4 Mbps for 60 s or longer. Long exports reserve enough space for temporary and Gallery copies; devices that cannot encode Full HD can choose HD. The file contains only a visual track.

Scene camera motion and rotating detail use an eight-second cycle; a short title entrance occurs at the start. Song metadata is bounded to two title and two artist lines, placed with margins for common vertical-video UI overlays. No stream URL or audio payload is passed to the encoder. Gallery and share behavior are unchanged.

## Publishing with a platform soundtrack
After a clip is ready, **Copy & share** copies the cleaned title and artist as plain text and opens the standard Android video chooser. A separate **Copy track** action is available if the user opens the social app themselves. The app only reports a successful copy after the native clipboard operation; if sharing succeeds but copying fails, the user can select the search text manually. The target's own editor supplies the licensed soundtrack (when available for that account, country, and clip length) and controls its volume. The MP4 stays silent; no catalog audio, URL or playback capture enters the export or share pipeline. No specific app or post is selected automatically.
