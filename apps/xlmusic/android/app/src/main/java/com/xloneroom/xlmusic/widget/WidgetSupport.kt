package com.xloneroom.xlmusic.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.os.Build
import android.content.res.Configuration
import android.util.SizeF
import android.util.TypedValue
import android.util.Log
import kotlin.math.roundToInt
import android.view.View
import android.widget.RemoteViews
import com.xloneroom.xlmusic.Artwork
import com.xloneroom.xlmusic.MainActivity
import com.xloneroom.xlmusic.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Real Android widgets, not WebViews. Each instance is updated independently. */
object WidgetSupport {
    private const val PREFS = "xlmusic_widgets"
    private const val TITLE = "title"
    private const val ARTIST = "artist"
    private const val ARTWORK = "artwork"
    private const val PLAYING = "playing"
    private const val SUMMARY = "summary"
    private const val POSITION = "position"
    private const val DURATION = "duration"
    private const val INDEX = "index"
    private const val LENGTH = "length"

    private val worker = Executors.newSingleThreadExecutor()
    private val playerQueued = AtomicBoolean(false)
    private val libraryQueued = AtomicBoolean(false)
    @Volatile private var lastUpdateAt = 0L

    private enum class Format(val provider: Class<*>, val layout: Int, val minW: Int, val minH: Int, val kind: WidgetKind) {
        WIDE(PlayerWidget::class.java, R.layout.widget_player, 240, 112, WidgetKind.WIDE),
        VINYL(VinylWidget::class.java, R.layout.widget_vinyl, 156, 248, WidgetKind.VINYL),
        MINI(MiniWidget::class.java, R.layout.widget_mini, 100, 108, WidgetKind.MINI),
        STRIP(StripWidget::class.java, R.layout.widget_strip, 220, 54, WidgetKind.STRIP),
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun savePlayerState(context: Context, stateJson: String) {
        val p = prefs(context)
        val state = runCatching { JSONObject(stateJson) }.getOrNull() ?: return
        val track = state.optJSONObject("track")
        val title = track?.optString("title", "") ?: ""
        val artist = track?.optString("artist", "") ?: ""
        val artwork = track?.optString("artworkUrl", "") ?: ""
        val playing = state.optBoolean("playing", false)
        val position = state.optInt("positionMs", 0).coerceAtLeast(0)
        val duration = state.optInt("durationMs", 0).coerceAtLeast(0)
        val index = state.optInt("index", -1)
        val length = state.optInt("queueLength", 0).coerceAtLeast(0)
        val changed = title != p.getString(TITLE, "") || artist != p.getString(ARTIST, "") ||
            artwork != p.getString(ARTWORK, "") || playing != p.getBoolean(PLAYING, false) ||
            duration != p.getInt(DURATION, 0) || index != p.getInt(INDEX, -1) ||
            length != p.getInt(LENGTH, 0)
        val positionChanged = position != p.getInt(POSITION, 0)
        p.edit().putString(TITLE, title).putString(ARTIST, artist)
            .putString(ARTWORK, artwork).putBoolean(PLAYING, playing)
            .putInt(POSITION, position).putInt(DURATION, duration)
            .putInt(INDEX, index).putInt(LENGTH, length).apply()
        val now = SystemClock.elapsedRealtime()
        // No periodic redraw of a paused track or of the unrelated library.
        if (changed || (positionChanged && now - lastUpdateAt >= 4_000)) {
            lastUpdateAt = now
            updatePlayerAsync(context)
        }
    }

    fun saveSummary(context: Context, summaryJson: String) {
        val p = prefs(context)
        if (p.getString(SUMMARY, "") == summaryJson) return
        p.edit().putString(SUMMARY, summaryJson).apply()
        updatePlaylistsAsync(context)
    }

    fun requestPin(context: Context, kind: String): Boolean {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return false
        val provider = when(kind) {
            "studio" -> PlayerWidget::class.java
            "vinyl" -> VinylWidget::class.java
            "pocket" -> MiniWidget::class.java
            "pulse" -> StripWidget::class.java
            "crate" -> PlaylistsWidget::class.java
            else -> return false
        }
        return runCatching {
            val manager=AppWidgetManager.getInstance(context)
            manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(context,provider),null,null)
        }.getOrDefault(false)
    }

    fun updateAll(context: Context) {
        updatePlayerAsync(context)
        updatePlaylistsAsync(context)
    }
    fun updatePlayerAsync(context: Context) = enqueue(context, playerQueued, ::updatePlayer)
    fun updatePlaylistsAsync(context: Context) = enqueue(context, libraryQueued, ::updatePlaylists)

    private fun enqueue(context: Context, queued: AtomicBoolean, action: (Context) -> Unit) {
        if (!queued.compareAndSet(false, true)) return
        val app = context.applicationContext
        worker.execute {
            queued.set(false)
            runCatching { action(app) }.onFailure { Log.w("XLMusicWidget","Widget update failed",it) }
        }
    }

    /** Broadcast lifetime is retained until RemoteViews are sent. No network I/O here. */
    fun refreshFromReceiver(context: Context, pending: BroadcastReceiver.PendingResult?, library: Boolean) {
        val app = context.applicationContext
        worker.execute {
            try {
                if (library) updatePlaylists(app) else updatePlayer(app)
            } catch (_: Exception) {
                // A removed widget or stopped launcher must not crash the process.
            } finally { pending?.finish() }
        }
    }

    private fun updatePlayer(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val p = prefs(context)
        val title = p.getString(TITLE, "").orEmpty()
        val artist = p.getString(ARTIST, "").orEmpty()
        val url = p.getString(ARTWORK, "").orEmpty()
        // Existing media-session artwork cache supplies the image. Widgets never block on network.
        val cover = Artwork.cached(url)
        val seed = artist.ifEmpty { title.ifEmpty { "XLMusic" } }
        val playing = p.getBoolean(PLAYING, false)
        val position = p.getInt(POSITION, 0)
        val duration = p.getInt(DURATION, 0)
        val index = p.getInt(INDEX, -1)
        val length = p.getInt(LENGTH, 0)
        val progress = if (duration > 0) (position.toLong() * 1000 / duration).toInt().coerceIn(0, 1000) else 0

        for (format in Format.values()) {
            val ids = manager.getAppWidgetIds(ComponentName(context, format.provider))
            for (id in ids) runCatching {
                val responsive = makeResponsive(manager, id, context, format.minW, format.minH) { width,height ->
                val views = RemoteViews(context.packageName, format.layout)
                val metrics = WidgetSizing.measure(format.kind,width,height,context.resources.configuration.fontScale,Build.VERSION.SDK_INT>=31)
                val density=context.resources.displayMetrics.density
                val (w,h)=WidgetSizing.bitmapSize(width,height,density)
                val radius=metrics.radius*minOf(w.toFloat()/width,h.toFloat()/height)
                views.setImageViewBitmap(R.id.widget_backdrop, WidgetArt.backdrop(cover, url, seed, w, h, format.name,radius))
                val record = format == Format.VINYL || format == Format.WIDE
                val artPixels=(metrics.art*density.coerceIn(1f,2f)).roundToInt().coerceIn(96,352)
                views.setImageViewBitmap(R.id.widget_art, WidgetArt.cover(cover, url, seed, artPixels, record))
                applyPlayerMetrics(context,views,format,metrics)
                views.setTextViewText(R.id.widget_title, title.ifEmpty { context.getString(R.string.app_name) })
                views.setTextViewText(R.id.widget_artist, artist.ifEmpty { context.getString(R.string.widget_empty) })
                views.setImageViewResource(R.id.widget_toggle, if (playing) R.drawable.ic_w_pause_dark else R.drawable.ic_w_play_dark)
                views.setContentDescription(R.id.widget_toggle, context.getString(if (playing) R.string.widget_pause else R.string.widget_play))
                views.setProgressBar(R.id.widget_progress, 1000, progress, false)
                views.setOnClickPendingIntent(R.id.widget_root, openApp(context, null))
                // On an empty queue open the app instead of starting a service without a track.
                views.setOnClickPendingIntent(R.id.widget_toggle, if (title.isEmpty()) openApp(context, null) else command(context, PlayerWidget.ACTION_TOGGLE, 102))
                if (format != Format.MINI) {
                    views.setOnClickPendingIntent(R.id.widget_next, if (title.isEmpty()) openApp(context, null) else command(context, PlayerWidget.ACTION_NEXT, 103))
                }
                if (format == Format.VINYL || format == Format.WIDE) {
                    views.setOnClickPendingIntent(R.id.widget_prev, if (title.isEmpty()) openApp(context, null) else command(context, PlayerWidget.ACTION_PREV, 101))
                    views.setTextViewText(R.id.widget_counter, if(index in 0 until length) "${index + 1} / $length" else "")
                    views.setTextViewText(R.id.widget_status, context.getString(if (playing) R.string.widget_now_playing else if(title.isNotEmpty()) R.string.widget_paused else R.string.widget_brand))
                }
                if (format == Format.VINYL) {
                    views.setTextViewText(R.id.widget_elapsed, time(position.coerceIn(0, duration.coerceAtLeast(0))))
                    views.setTextViewText(R.id.widget_duration, if(duration>0) time(duration) else "–:–")
                }
                views
                }
                manager.updateAppWidget(id,responsive)
            }.onFailure { Log.w("XLMusicWidget","Could not update ${format.name}",it) }
        }
    }

    private fun applyPlayerMetrics(context: Context,views: RemoteViews,format: Format,m: WidgetMetrics) {
        val density=context.resources.displayMetrics.density
        val pad=(m.pad*density).roundToInt()
        // Strip has to remain short; its original padding is intentionally asymmetric.
        if(format!=Format.STRIP) views.setViewPadding(R.id.widget_content,pad,pad,pad,pad)
        fun font(id:Int,sp:Float) = views.setTextViewTextSize(id,TypedValue.COMPLEX_UNIT_SP,sp)
        font(R.id.widget_title,m.title);font(R.id.widget_artist,m.artist)
        views.setInt(R.id.widget_artist,"setMaxLines",m.artistLines)
        if(format==Format.WIDE || format==Format.VINYL) {
            font(R.id.widget_status,m.status);font(R.id.widget_counter,m.status)
            views.setViewVisibility(R.id.widget_status,if(m.showStatus)View.VISIBLE else View.GONE)
            views.setViewVisibility(R.id.widget_counter,if(m.showStatus)View.VISIBLE else View.GONE)
        }
        if(format==Format.VINYL){font(R.id.widget_elapsed,m.status);font(R.id.widget_duration,m.status)}
        if(Build.VERSION.SDK_INT>=31) {
            fun dimension(id:Int,w:Int,h:Int) {
                views.setViewLayoutWidth(id,w.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                views.setViewLayoutHeight(id,h.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
            }
            fun control(id:Int,size:Int) {
                dimension(id,size,size)
                val inset=(size*.26f*density).roundToInt()
                views.setViewPadding(id,inset,inset,inset,inset)
            }
            if(format==Format.WIDE) views.setViewLayoutWidth(R.id.widget_art,m.art.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
            if(format==Format.STRIP) dimension(R.id.widget_art,m.art,m.art)
            control(R.id.widget_toggle,m.play)
            if(format!=Format.MINI)control(R.id.widget_next,m.secondary)
            if(format==Format.WIDE || format==Format.VINYL)control(R.id.widget_prev,m.secondary)
            views.setViewLayoutHeight(R.id.widget_progress,m.progress.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
        }
    }

    private fun updatePlaylists(context: Context) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, PlaylistsWidget::class.java))
        if (ids.isEmpty()) return
        val summary = runCatching { JSONObject(prefs(context).getString(SUMMARY, "{}").orEmpty()) }.getOrElse { JSONObject() }
        val list = summary.optJSONArray("playlists") ?: JSONArray()
        val rows = (0 until minOf(list.length(), 3)).mapNotNull { list.optJSONObject(it) }
        val nameIds = intArrayOf(R.id.widget_pl_name_1,R.id.widget_pl_name_2,R.id.widget_pl_name_3)
        val countIds = intArrayOf(R.id.widget_pl_count_1,R.id.widget_pl_count_2,R.id.widget_pl_count_3)
        val rowIds = intArrayOf(R.id.widget_pl_row_1,R.id.widget_pl_row_2,R.id.widget_pl_row_3)
        val coverIds = intArrayOf(R.id.widget_pl_cover_1,R.id.widget_pl_cover_2,R.id.widget_pl_cover_3)
        for(id in ids) runCatching {
            val responsive=makeResponsive(manager,id,context,240,160) { width,height ->
            val m=WidgetSizing.measure(WidgetKind.CRATE,width,height,context.resources.configuration.fontScale,Build.VERSION.SDK_INT>=31)
            val density=context.resources.displayMetrics.density
            val (w,h)=WidgetSizing.bitmapSize(width,height,density)
            val radius=m.radius*minOf(w.toFloat()/width,h.toFloat()/height)
            val views = RemoteViews(context.packageName,R.layout.widget_playlists)
            views.setImageViewBitmap(R.id.widget_pl_backdrop,WidgetArt.backdrop(null,"","Library",w,h,"CRATE",radius))
            val pad=(m.pad*density).roundToInt()
            views.setViewPadding(R.id.widget_pl_content,pad,pad,pad,pad)
            fun font(vid:Int,sp:Float)=views.setTextViewTextSize(vid,TypedValue.COMPLEX_UNIT_SP,sp)
            font(R.id.widget_pl_header,m.header)
            font(R.id.widget_pl_likes,m.artist)
            font(R.id.widget_pl_empty_title,m.emptyTitle)
            font(R.id.widget_pl_empty_action,m.artist)
            val showIcon=height>=190 && context.resources.configuration.fontScale<=1.4f
            views.setViewVisibility(R.id.widget_pl_empty_art,if(showIcon)View.VISIBLE else View.GONE)
            if(Build.VERSION.SDK_INT>=31) {
                views.setViewLayoutWidth(R.id.widget_pl_likes,m.mixWidth.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                views.setViewLayoutHeight(R.id.widget_pl_likes,m.mixHeight.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                views.setViewLayoutWidth(R.id.widget_pl_empty_art,m.emptyIcon.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                views.setViewLayoutHeight(R.id.widget_pl_empty_art,m.emptyIcon.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
            }
            views.setOnClickPendingIntent(R.id.widget_pl_root,openApp(context,"openLibrary"))
            views.setOnClickPendingIntent(R.id.widget_pl_likes,openApp(context,"openMix"))
            views.setOnClickPendingIntent(R.id.widget_pl_empty,openApp(context,"openLibrary"))
            views.setOnClickPendingIntent(R.id.widget_pl_empty_action,openApp(context,"openLibrary"))
            views.setViewVisibility(R.id.widget_pl_empty, if(rows.isEmpty()) View.VISIBLE else View.GONE)
            for(n in rowIds.indices) {
                val row = rows.getOrNull(n)
                views.setViewVisibility(rowIds[n],if(row==null) View.GONE else View.VISIBLE)
                if(row==null)continue
                val name=row.optString("name",context.getString(R.string.widget_playlists_name))
                val key=row.optString("id","").ifEmpty { name }
                val count=row.optInt("count",0).coerceAtLeast(0)
                views.setTextViewText(nameIds[n],name)
                views.setTextViewText(countIds[n],context.resources.getQuantityString(R.plurals.widget_track_count,count,count))
                font(nameIds[n],m.title)
                font(countIds[n],m.artist)
                if(Build.VERSION.SDK_INT>=31){
                    views.setViewLayoutWidth(coverIds[n],m.art.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                    views.setViewLayoutHeight(coverIds[n],m.art.toFloat(),TypedValue.COMPLEX_UNIT_DIP)
                }
                views.setImageViewBitmap(coverIds[n],WidgetArt.cover(null,"",name,(m.art*density.coerceIn(1f,2f)).roundToInt().coerceIn(64,144),false))
                views.setOnClickPendingIntent(rowIds[n],openApp(context,"playlist:$key"))
            }
            views
            }
            manager.updateAppWidget(id,responsive)
        }.onFailure { Log.w("XLMusicWidget","Could not update Crate",it) }
    }

    private fun time(ms: Int): String {
        val s=ms.coerceAtLeast(0)/1000
        return String.format(Locale.ROOT,"%d:%02d",s/60,s%60)
    }

    /**
     * Android 12+ lets the launcher choose an exact size instead of stretching the min-size
     * view to a different orientation. Keep alternatives bounded because each contains
     * a bitmap. Older launchers use the orientation-specific min/max pair.
     */
    @Suppress("DEPRECATION")
    private fun makeResponsive(manager: AppWidgetManager, id: Int, context: Context, minW: Int, minH: Int, render: (Int,Int)->RemoteViews): RemoteViews {
        val options=manager.getAppWidgetOptions(id)
        if(Build.VERSION.SDK_INT>=31) {
            val sizes=options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                .orEmpty().filter{it.width.isFinite() && it.height.isFinite() && it.width>0 && it.height>0}
                .distinct().sortedBy{it.width*it.height}
            val alternatives=if(sizes.size<=4)sizes else listOf(sizes.first(),sizes[sizes.size/3],sizes[sizes.size*2/3],sizes.last()).distinct()
            if(alternatives.isNotEmpty()) {
                val mapping=alternatives.associateWith{render(it.width.roundToInt().coerceAtLeast(1),it.height.roundToInt().coerceAtLeast(1))}
                return if(mapping.size==1)mapping.values.first() else RemoteViews(mapping)
            }
        }
        val landscape=context.resources.configuration.orientation==Configuration.ORIENTATION_LANDSCAPE
        fun value(key:String,fallback:Int)=options.getInt(key).takeIf{it>0}?:fallback
        val w=value(if(landscape)AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,minW)
        val h=value(if(landscape)AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,value(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,minH))
        return render(w,h)
    }

    private fun openApp(context: Context, link: String?): PendingIntent {
        val intent=Intent(context,MainActivity::class.java).apply {
            flags=Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if(link!=null) {
                data=android.net.Uri.parse("xlmusic://widget/"+android.net.Uri.encode(link))
                putExtra(MainActivity.EXTRA_DEEPLINK,link)
            }
        }
        return PendingIntent.getActivity(context, link?.hashCode() ?: 7,intent,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    private fun command(context: Context, action: String, code: Int): PendingIntent =
        PendingIntent.getBroadcast(context,code,Intent(context,PlayerWidget::class.java).setAction(action),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}
