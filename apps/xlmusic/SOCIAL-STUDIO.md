# Social Studio — opt-in vertical social-video mode

Disabled by default. The user enables **Settings → Social Studio**, selects the default look and length (10, 15, 30, 60, 120, 180, or 240 seconds), then taps the video icon next to any search result, playlist entry, or in the current player. The selected track metadata is snapshotted; recording of the generated **visual-only** video starts without opening playback or prompting for files. Normal track rows remain unchanged until the mode is enabled. The recording status and Share button stay visible at the bottom.

Four visual editions: Vinyl Noir (record sleeve), Aurora (glass and light ribbons), Golden Hour (editorial sunset), and Deep Blue (cool orbital field). Artwork, typography, safe story framing, and static background are drawn once into a 720×2560 two-layer transparent PNG atlas. The preview and the native encoder use the same static pixels and equivalent deterministic light/orbit/particle/equalizer geometry. Decorative bars are not an audio waveform. The clip never requests, downloads, copies, captures or encodes catalog audio; no microphone, recording of another app, or stream URL is passed to the feature. The user can add licensed music independently in a social app's own editor.

Android native encoder: 720×1280 H.264/MP4, 24 frames/s, recordable EGL surface with presentation timestamps, MediaCodec/MediaMuxer, bounded 96 KiB transport chunks, one job at a time, cancellable and polled progress, up to four minutes with bounded reusable frame memory, bitrate and free-storage checks. The finalized file is validated with MediaExtractor (one video track, correct dimensions/runtime), then saved to Movies/XLMusic via MediaStore on Android 10+, or shared from app cache on older Android. Sharing is explicitly initiated by the user; no automatic social posting.

Verification:
- 72 frontend tests, including default disabled, track metadata isolation, no playback command, exact transfer bytes and cancellation.
- Browser QA with fictional tracks and a mock Android bridge at 320×640, 390×844 and 820×1180: enable mode, choose search and playlist tracks, automatic recording, correct atlas dimensions, ready/share, no playback commands or external audio requests.
- Four rendered template previews plus long Russian text stress test; atlas sizes under 2.1 MB.
- Seven duration choices checked against production Kotlin policy, including 5,760 monotonic frame timestamps, storage reserve, and 4-minute cap. Browser mock exercised four-minute setup on all three viewport sizes.
- A separate 10-second demonstration MP4 rendered from the exact frontend Canvas motion with FFmpeg, verified H.264, 720×1280, 24fps, one silent video track. This demonstrates visual composition but is not a recording from a physical Android device.
- Android build/packaging verified by existing CI; actual hardware encoder and Gallery insertion still require device testing.
