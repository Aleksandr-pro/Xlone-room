package com.xloneroom.xlmusic.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.LruCache
import android.widget.RemoteViews
import com.xloneroom.xlmusic.Artwork
import com.xloneroom.xlmusic.MainActivity
import com.xloneroom.xlmusic.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Общее состояние для виджетов: сейчас играет и плейлисты.
 *
 * Виджет рисует себя как «стеклянная карточка»: фон — размытая обложка трека
 * (или золотой градиент по названию, если обложки нет), сверху затемнение,
 * золотая искра, тонкий прогресс и круглые кнопки. RemoteViews не умеет
 * blur и градиенты в рантайме, поэтому все эффекты запекаются в Bitmap здесь.
 */
object WidgetSupport {

    const val PREFS = "xlmusic_widgets"

    const val KEY_TITLE = "title"
    const val KEY_ARTIST = "artist"
    const val KEY_ARTWORK = "artwork"
    const val KEY_PLAYING = "playing"
    const val KEY_SUMMARY = "summary"
    const val KEY_POSITION = "position"
    const val KEY_DURATION = "duration"
    const val KEY_INDEX = "index"
    const val KEY_LENGTH = "length"

    /** Обложки 512 px хватает на все виджеты; кэш небольшой, но переживает перерисовки. */
    private val bitmaps = LruCache<String, Bitmap>(16)
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var lastUpdateAt = 0L

    fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun savePlayerState(context: Context, stateJson: String) {
        val prefs = prefs(context)
        val changed = try {
            val state = JSONObject(stateJson)
            val track = state.optJSONObject("track")
            val title = track?.optString("title", "") ?: ""
            val playing = state.optBoolean("playing", false)
            val artwork = track?.optString("artworkUrl", "") ?: ""
            val wasTitle = prefs.getString(KEY_TITLE, "") ?: ""
            val wasPlaying = prefs.getBoolean(KEY_PLAYING, false)
            val wasArtwork = prefs.getString(KEY_ARTWORK, "") ?: ""
            prefs.edit()
                .putString(KEY_TITLE, title)
                .putString(KEY_ARTIST, track?.optString("artist", "") ?: "")
                .putString(KEY_ARTWORK, artwork)
                .putBoolean(KEY_PLAYING, playing)
                .putInt(KEY_POSITION, state.optInt("positionMs", 0))
                .putInt(KEY_DURATION, state.optInt("durationMs", 0))
                .putInt(KEY_INDEX, state.optInt("index", -1))
                .putInt(KEY_LENGTH, state.optInt("queueLength", 0))
                .apply()
            title != wasTitle || playing != wasPlaying || artwork != wasArtwork
        } catch (t: Throwable) {
            false
        }
        // Позиция приходит несколько раз в секунду: перерисовываем не чаще раза в 4 с.
        val now = System.currentTimeMillis()
        if (!changed && now - lastUpdateAt < 4_000) return
        lastUpdateAt = now
        updateAll(context)
    }

    fun saveSummary(context: Context, summaryJson: String) {
        prefs(context).edit().putString(KEY_SUMMARY, summaryJson).apply()
        updateAll(context)
    }

    fun updateAll(context: Context) {
        val appContext = context.applicationContext
        executor.execute {
            runCatching { updatePlayer(appContext) }
            runCatching { updatePlaylists(appContext) }
        }
    }

    // ------------------------------------------------------------------ плеер

    fun updatePlayer(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, PlayerWidget::class.java))
        if (ids.isEmpty()) return
        val prefs = prefs(context)
        val title = prefs.getString(KEY_TITLE, "") ?: ""
        val artist = prefs.getString(KEY_ARTIST, "") ?: ""
        val artworkUrl = prefs.getString(KEY_ARTWORK, "") ?: ""
        val playing = prefs.getBoolean(KEY_PLAYING, false)
        val position = prefs.getInt(KEY_POSITION, 0)
        val duration = prefs.getInt(KEY_DURATION, 0)
        val index = prefs.getInt(KEY_INDEX, -1)
        val length = prefs.getInt(KEY_LENGTH, 0)

        ids.forEach { id ->
            val views = RemoteViews(context.packageName, R.layout.widget_player)
            val size = widgetSize(manager, id, context)

            views.setImageViewBitmap(
                R.id.widget_backdrop,
                WidgetArt.backdrop(context, artworkUrl, title, size.first, size.second),
            )
            if (artworkUrl.isNotEmpty()) {
                WidgetArt.cover(artworkUrl, dp(context, 56f))
                    ?.let { views.setImageViewBitmap(R.id.widget_art, it) }
            } else {
                views.setImageViewResource(R.id.widget_art, R.drawable.ic_w_music)
            }

            views.setTextViewText(R.id.widget_title, title.ifEmpty { context.getString(R.string.app_name) })
            views.setTextViewText(R.id.widget_artist, artist.ifEmpty { context.getString(R.string.widget_empty) })
            views.setTextViewText(
                R.id.widget_counter,
                if (index >= 0 && length > 0) "${index + 1} / $length" else "",
            )
            views.setImageViewResource(
                R.id.widget_toggle,
                if (playing) R.drawable.ic_w_pause_dark else R.drawable.ic_w_play_dark,
            )

            val progress = if (duration > 0) (position.toLong() * 1000 / duration).toInt() else 0
            views.setProgressBar(R.id.widget_progress, 1000, progress.coerceIn(0, 1000), false)

            views.setOnClickPendingIntent(R.id.widget_root, openApp(context, null))
            views.setOnClickPendingIntent(R.id.widget_prev, broadcast(context, PlayerWidget.ACTION_PREV, 101))
            views.setOnClickPendingIntent(R.id.widget_toggle, broadcast(context, PlayerWidget.ACTION_TOGGLE, 102))
            views.setOnClickPendingIntent(R.id.widget_next, broadcast(context, PlayerWidget.ACTION_NEXT, 103))
            manager.updateAppWidget(id, views)
        }
    }

    // -------------------------------------------------------------- плейлисты

    fun updatePlaylists(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, PlaylistsWidget::class.java))
        if (ids.isEmpty()) return
        val raw = prefs(context).getString(KEY_SUMMARY, "") ?: ""
        val playlists = ArrayList<Triple<String, String, Int>>()
        try {
            if (raw.isNotEmpty()) {
                val array: JSONArray = JSONObject(raw).optJSONArray("playlists") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    playlists.add(
                        Triple(
                            item.optString("id", ""),
                            item.optString("name", "Плейлист"),
                            item.optInt("count", 0),
                        ),
                    )
                }
            }
        } catch (t: Throwable) {
            // пустой список — не ошибка
        }

        val nameIds = intArrayOf(R.id.widget_pl_name_1, R.id.widget_pl_name_2, R.id.widget_pl_name_3)
        val countIds = intArrayOf(R.id.widget_pl_count_1, R.id.widget_pl_count_2, R.id.widget_pl_count_3)
        val rowIds = intArrayOf(R.id.widget_pl_row_1, R.id.widget_pl_row_2, R.id.widget_pl_row_3)
        val coverIds = intArrayOf(R.id.widget_pl_cover_1, R.id.widget_pl_cover_2, R.id.widget_pl_cover_3)

        ids.forEach { id ->
            val views = RemoteViews(context.packageName, R.layout.widget_playlists)
            val size = widgetSize(manager, id, context)
            val header = prefs(context).getString(KEY_TITLE, "") ?: ""
            views.setImageViewBitmap(
                R.id.widget_pl_backdrop,
                WidgetArt.backdrop(
                    context,
                    prefs(context).getString(KEY_ARTWORK, "") ?: "",
                    header.ifEmpty { context.getString(R.string.app_name) },
                    size.first,
                    size.second,
                ),
            )
            views.setOnClickPendingIntent(R.id.widget_pl_root, openApp(context, null))
            views.setOnClickPendingIntent(R.id.widget_pl_likes, openApp(context, "openMix"))

            for (index in 0 until 3) {
                val item = playlists.getOrNull(index)
                if (item == null) {
                    views.setViewVisibility(rowIds[index], android.view.View.GONE)
                    continue
                }
                views.setViewVisibility(rowIds[index], android.view.View.VISIBLE)
                views.setTextViewText(nameIds[index], item.second)
                views.setTextViewText(countIds[index], "${item.third} ${tracksWord(item.third)}")
                views.setImageViewBitmap(
                    coverIds[index],
                    WidgetArt.tile(item.second, dp(context, 34f)),
                )
                views.setOnClickPendingIntent(
                    rowIds[index],
                    openApp(context, if (item.first.isEmpty()) "playlist:${item.second}" else "playlist:${item.first}"),
                )
            }
            manager.updateAppWidget(id, views)
        }
    }

    private fun tracksWord(count: Int): String {
        val rest100 = count % 100
        val rest10 = count % 10
        return when {
            rest100 in 11..14 -> "треков"
            rest10 == 1 -> "трек"
            rest10 in 2..4 -> "трека"
            else -> "треков"
        }
    }

    // ---------------------------------------------------------------- служебное

    /** Размер ячейки виджета в пикселях: фон печём ровно под него, чтобы углы не резались. */
    private fun widgetSize(manager: AppWidgetManager, id: Int, context: Context): Pair<Int, Int> {
        val options = manager.getAppWidgetOptions(id)
        val widthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).coerceAtLeast(250)
        val heightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT).coerceAtLeast(110)
        val density = context.resources.displayMetrics.density
        return Pair(
            (widthDp * density).toInt().coerceIn(320, 1400),
            (heightDp * density).toInt().coerceIn(180, 900),
        )
    }

    private fun dp(context: Context, value: Float): Int =
        (value * context.resources.displayMetrics.density).toInt()

    private fun openApp(context: Context, extra: String?): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (extra != null) putExtra(MainActivity.EXTRA_DEEPLINK, extra)
        }
        return PendingIntent.getActivity(
            context,
            extra?.hashCode() ?: 7,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun broadcast(context: Context, action: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, PlayerWidget::class.java).setAction(action)
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun bitmap(key: String, build: () -> Bitmap): Bitmap {
        bitmaps.get(key)?.let { return it }
        val created = build()
        bitmaps.put(key, created)
        return created
    }

    /**
     * Графика виджетов: размытый фон, обложки со скруглением и золотые плитки.
     * Всё считается один раз и кэшируется — виджет обновляется мгновенно.
     */
    private object WidgetArt {

        private val palettes = arrayOf(
            intArrayOf(0xFF2E2500.toInt(), 0xFF0A0A0C.toInt()),
            intArrayOf(0xFF3A2A06.toInt(), 0xFF08080A.toInt()),
            intArrayOf(0xFF151312.toInt(), 0xFF0A0A0D.toInt()),
            intArrayOf(0xFF241C00.toInt(), 0xFF101014.toInt()),
            intArrayOf(0xFF30280F.toInt(), 0xFF06060A.toInt()),
        )

        fun backdrop(context: Context, artworkUrl: String, seed: String, width: Int, height: Int): Bitmap {
            val key = "bd|$artworkUrl|$seed|$width|$height"
            return bitmap(key) {
                val source = if (artworkUrl.isNotEmpty()) Artwork.load(artworkUrl) else null
                val base = source ?: gradient(seed, width, height)
                // «Размытие» дешёвое: уменьшаем до 24 px и растягиваем обратно.
                val tinyWidth = 24
                val tinyHeight = (24 * height / width).coerceAtLeast(8)
                val tiny = Bitmap.createScaledBitmap(base, tinyWidth, tinyHeight, true)
                val blurred = Bitmap.createScaledBitmap(tiny, width, height, true)

                val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(output)
                canvas.drawBitmap(blurred, 0f, 0f, null)

                val paint = Paint(Paint.ANTI_ALIAS_FLAG)
                paint.shader = LinearGradient(
                    0f, 0f, 0f, height.toFloat(),
                    intArrayOf(0x8C000000.toInt(), 0xD9000000.toInt(), 0xF5070708.toInt()),
                    floatArrayOf(0f, 0.55f, 1f),
                    Shader.TileMode.CLAMP,
                )
                canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)

                paint.shader = RadialGradient(
                    width * 0.12f, 0f, width * 0.85f,
                    intArrayOf(0x40FFD60A, 0x00FFD60A),
                    null,
                    Shader.TileMode.CLAMP,
                )
                canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat() * 0.7f, paint)
                round(output, 28f * context.resources.displayMetrics.density)
            }
        }

        fun cover(artworkUrl: String, size: Int): Bitmap? {
            val key = "cv|$artworkUrl|$size"
            val source = Artwork.load(artworkUrl) ?: return null
            return bitmap(key) {
                val scaled = Bitmap.createScaledBitmap(source, size, size, true)
                round(scaled, size * 0.22f)
            }
        }

        fun tile(seed: String, size: Int): Bitmap {
            val key = "tl|$seed|$size"
            return bitmap(key) {
                val output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(output)
                val paint = Paint(Paint.ANTI_ALIAS_FLAG)
                paint.shader = LinearGradient(
                    0f, 0f, size.toFloat(), size.toFloat(),
                    palette(seed)[0], palette(seed)[1],
                    Shader.TileMode.CLAMP,
                )
                canvas.drawRect(0f, 0f, size.toFloat(), size.toFloat(), paint)
                // первая буква названия — как в приложении
                val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = 0xFFFFD60A.toInt()
                    textSize = size * 0.46f
                    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
                    textAlign = Paint.Align.CENTER
                }
                val letter = seed.trim().take(1).uppercase().ifEmpty { "X" }
                val baseline = size / 2f - (text.descent() + text.ascent()) / 2f
                canvas.drawText(letter, size / 2f, baseline, text)
                round(output, size * 0.26f)
            }
        }

        private fun gradient(seed: String, width: Int, height: Int): Bitmap {
            val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(output)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val colors = palette(seed)
            paint.shader = LinearGradient(
                0f, 0f, width.toFloat(), height.toFloat(),
                colors[0], colors[1],
                Shader.TileMode.CLAMP,
            )
            canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
            return output
        }

        private fun palette(seed: String): IntArray {
            var hash = 7
            seed.forEach { hash = hash * 31 + it.code }
            return palettes[(hash and 0x7fffffff) % palettes.size]
        }

        private fun round(source: Bitmap, radius: Float): Bitmap {
            val output = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(output)
            val path = Path().apply {
                addRoundRect(
                    RectF(0f, 0f, source.width.toFloat(), source.height.toFloat()),
                    radius,
                    radius,
                    Path.Direction.CW,
                )
            }
            canvas.clipPath(path)
            canvas.drawBitmap(source, 0f, 0f, null)
            return output
        }
    }
}
