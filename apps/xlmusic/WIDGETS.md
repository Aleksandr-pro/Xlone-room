# Vinyl Noir — Android widgets

Five native Android AppWidgetProvider/RemoteViews components, using XLMusic's existing playback service and existing local library:

| Widget | Suggested grid | Interaction |
|---|---|---|
| Studio | 4×2 | Current album sleeve and record, artist, track, precise progress, previous/play/pause/next |
| Vinyl | 3×4 | Large record and sleeve, title, artist, elapsed and duration, three controls |
| Pocket | 2×2 | Compact cover, progress, play/pause |
| Pulse | 4×1 | Thin horizontal player with cover, progress, play/pause and next |
| Crate | 4×3 | Three playlists, their track counts and a direct daily-mix shortcut |

The widget artwork uses original pressed-vinyl grooves, shaded sleeves, warm foil and muted glass. Existing cover images are cropped, never distorted; absent artwork gets a geometric initialled sleeve. No artwork network calls run inside app-widget broadcasts. Native bitmaps have bounded dimensions and a 6 MiB LRU cache. Widget redraws follow media-state changes (at most every 4 seconds for playback progress); playlist widgets update independently. Existing PlayerWidget/PlaylistsWidget class identities and preference keys remain so upgrades preserve placements. Pin requests are available from Settings on launchers that support Android's requestPinAppWidget (the launcher confirms placement); other launchers can use their regular Widgets picker.

The five PNGs under drawable-nodpi are **static sample-data picker previews**, regenerated with scripts/render_widget_previews.py. They are not emulator screenshots; live widgets use res/layout/widget_*.xml and WidgetArt.kt. Android 12+ also gets native previewLayout resources. The layout-contract check is scripts/verify_widgets.py; it verifies all five receiver declarations, labels, bound view IDs, preview image dimensions, supported RemoteViews types and minimum control geometry. JS tests cover the five pin routes, playlist ID deeplink, cold start and library navigation. Browser checks exercise the settings catalog at 320, 390 and 820px. Launch and placement on a physical launcher are not tested in cloud.
