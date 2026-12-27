package com.xloneroom.xlmusic.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.xloneroom.xlmusic.Artwork
import com.xloneroom.xlmusic.MainActivity
import com.xloneroom.xlmusic.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Общее состояние для виджетов: сейчас играет и список плейлистов.
 * Данные складываются в SharedPreferences, чтобы виджеты работали даже
 * когда приложение и сервис не запущены.
 */
object WidgetSupport {

    const val PREFS = "xlmusic_widgets"

    const val KEY_TITLE = "title"
    const val KEY_ARTIST = "artist"
    const val KEY_ARTWORK = "artwork"
    const val KEY_PLAYING = "playing"
    const val KEY_SUMMARY = "summary"

    private val executor = Executors.newSingleThreadExecutor()

    fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun savePlayerState(context: Context, stateJson: String) {
        try {
            val state = JSONObject(stateJson)
            val track = state.optJSONObject("track")
            prefs(context).edit()
                .putString(KEY_TITLE, track?.optString("title", "") ?: "")
                .putString(KEY_ARTIST, track?.optString("artist", "") ?: "")
                .putString(KEY_ARTWORK, track?.optString("artworkUrl", "") ?: "")
                .putBoolean(KEY_PLAYING, state.optBoolean("playing", false))
                .apply()
        } catch (t: Throwable) {
            // состояние не критично
        }
        updateAll(context)
    }

    fun saveSummary(context: Context, summaryJson: String) {
        prefs(context).edit().putString(KEY_SUMMARY, summaryJson).apply()
        updateAll(context)
    }

    fun updateAll(context: Context) {
        val appContext = context.applicationContext
        executor.execute {
            updatePlayer(appContext)
            updatePlaylists(appContext)
        }
    }

    fun updatePlayer(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, PlayerWidget::class.java))
        if (ids.isEmpty()) return
        val prefs = prefs(context)
        val title = prefs.getString(KEY_TITLE, "") ?: ""
        val artist = prefs.getString(KEY_ARTIST, "") ?: ""
        val artworkUrl = prefs.getString(KEY_ARTWORK, "") ?: ""
        val playing = prefs.getBoolean(KEY_PLAYING, false)

        val views = RemoteViews(context.packageName, R.layout.widget_player)
        views.setTextViewText(
            R.id.widget_title,
            title.ifEmpty { context.getString(R.string.app_name) },
        )
        views.setTextViewText(
            R.id.widget_artist,
            artist.ifEmpty { context.getString(R.string.widget_empty) },
        )
        views.setImageViewResource(
            R.id.widget_toggle,
            if (playing) R.drawable.ic_w_pause else R.drawable.ic_w_play,
        )
        if (artworkUrl.isNotEmpty()) {
            Artwork.load(artworkUrl)?.let { bitmap ->
                views.setImageViewBitmap(R.id.widget_art, bitmap)
            }
        }
        views.setOnClickPendingIntent(R.id.widget_root, openApp(context, null))
        views.setOnClickPendingIntent(R.id.widget_prev, broadcast(context, PlayerWidget.ACTION_PREV, 101))
        views.setOnClickPendingIntent(R.id.widget_toggle, broadcast(context, PlayerWidget.ACTION_TOGGLE, 102))
        views.setOnClickPendingIntent(R.id.widget_next, broadcast(context, PlayerWidget.ACTION_NEXT, 103))
        manager.updateAppWidget(ids, views)
    }

    fun updatePlaylists(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, PlaylistsWidget::class.java))
        if (ids.isEmpty()) return
        val raw = prefs(context).getString(KEY_SUMMARY, "") ?: ""
        val playlists = ArrayList<Pair<String, Int>>()
        try {
            if (raw.isNotEmpty()) {
                val json = JSONObject(raw)
                val array: JSONArray = json.optJSONArray("playlists") ?: JSONArray()
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    playlists.add(item.optString("name", "Плейлист") to item.optInt("count", 0))
                }
            }
        } catch (t: Throwable) {
            // пустой список — не ошибка
        }

        val views = RemoteViews(context.packageName, R.layout.widget_playlists)
        val nameIds = intArrayOf(R.id.widget_pl_name_1, R.id.widget_pl_name_2, R.id.widget_pl_name_3)
        val countIds = intArrayOf(R.id.widget_pl_count_1, R.id.widget_pl_count_2, R.id.widget_pl_count_3)
        val rowIds = intArrayOf(R.id.widget_pl_row_1, R.id.widget_pl_row_2, R.id.widget_pl_row_3)

        val header = prefs(context).getString(KEY_TITLE, "") ?: ""
        views.setTextViewText(
            R.id.widget_pl_header,
            if (header.isEmpty()) context.getString(R.string.app_name) else header,
        )
        views.setTextViewText(R.id.widget_pl_likes, context.getString(R.string.widget_mix))
        views.setOnClickPendingIntent(R.id.widget_pl_likes, openApp(context, "openMix"))

        for (index in 0 until 3) {
            val item = playlists.getOrNull(index)
            if (item == null) {
                views.setViewVisibility(rowIds[index], android.view.View.GONE)
                continue
            }
            views.setViewVisibility(rowIds[index], android.view.View.VISIBLE)
            views.setTextViewText(nameIds[index], item.first)
            views.setTextViewText(countIds[index], "${item.second} трек(ов)")
            views.setOnClickPendingIntent(rowIds[index], openApp(context, "playlist:${item.first}"))
        }
        manager.updateAppWidget(ids, views)
    }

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
}
