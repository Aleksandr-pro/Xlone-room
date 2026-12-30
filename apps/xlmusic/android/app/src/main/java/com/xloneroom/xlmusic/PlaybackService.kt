package com.xloneroom.xlmusic

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import com.xloneroom.xlmusic.widget.WidgetSupport
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Нативное воспроизведение: ExoPlayer (mp3 + HLS, без превью-обрезки),
 * MediaSession для экрана блокировки и наушников, foreground-уведомление и
 * синхронизация с виджетами.
 *
 * Какая песня следующая — решает Rust-ядро (`queue.step`), с учётом повтора
 * и умного шаффла; при недоступности ядра используется простой фолбэк.
 */
class PlaybackService : Service() {

    companion object {
        const val ACTION_COMMAND = "com.xloneroom.xlmusic.action.COMMAND"
        const val ACTION_STATE = "com.xloneroom.xlmusic.action.STATE"
        const val EXTRA_COMMAND = "command"
        const val EXTRA_STATE = "state"

        private const val CHANNEL_ID = "xlmusic_playback"
        private const val NOTIFICATION_ID = 71
        private const val PREFS = "xlmusic_player"

        fun sendCommand(context: android.content.Context, command: String) {
            val intent = Intent(context, PlaybackService::class.java).apply {
                action = ACTION_COMMAND
                putExtra(EXTRA_COMMAND, command)
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (t: Throwable) {
                // фон-старт запрещён — молча игнорируем
            }
        }
    }

    private var player: AudioEngine? = null
    private var queue: JSONArray = JSONArray()
    private var index: Int = -1
    private var repeatMode: String = "off"
    /** Сколько треков подряд можно пропустить из-за отсутствия потока. */
    private var skipBudget: Int = 0
    /** Проверенные запасные ссылки текущего трека (переключаемся, а не пропускаем). */
    private var spareStreams: ArrayList<String> = ArrayList()
    /** Фоновое разрешение ссылок для соседних треков: «дальше» без ожидания. */
    private val prefetchExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val prefetching = java.util.Collections.synchronizedSet(HashSet<String>())
    private var shuffleEnabled: Boolean = false
    private var prepared: Boolean = false
    private var playing: Boolean = false
    private var buffering: Boolean = false
    private var lastError: String? = null
    private val generation = PlaybackGeneration()
    private var shuffleOrder: IntArray = IntArray(0)
    private var foreground = false
    private var currentArtwork: Bitmap? = null

    private lateinit var session: MediaSessionCompat
    private lateinit var audioManager: AudioManager
    private val handler = Handler(Looper.getMainLooper())
    private val artworkExecutor = Executors.newSingleThreadExecutor()
    private val resolverExecutor = Executors.newFixedThreadPool(2)
    private var lastPersist = 0L

    private val ticker = object : Runnable {
        override fun run() {
            // Реальные секунды прослушивания: считаем только когда звук идёт.
            if (playing && !buffering && player?.isPlaying == true) {
                val token=generation.current()
                val track=currentTrack()?.toString()
                if(generation.markStarted(token)) Stats.noteStart(track)
                Stats.noteListening(track)
            }
            broadcastState()
            if (playing) handler.postDelayed(this, 1000)
        }
    }

    @Suppress("DEPRECATION")
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> pauseInternal()
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> pauseInternal()
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> player?.setVolume(0.25f)
            AudioManager.AUDIOFOCUS_GAIN -> player?.setVolume(1f)
        }
    }

    override fun onCreate() {
        super.onCreate()
        Net.attach(this)
        Stats.attach(this)
        audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
        createChannel()
        setupSession()
        restoreState()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForeground()
        val raw = intent?.getStringExtra(EXTRA_COMMAND)
        val fallbackAction = intent?.action ?: ""
        if (raw.isNullOrEmpty() && fallbackAction.isEmpty()) {
            broadcastState()
            return START_NOT_STICKY
        }
        try {
            // Команда приходит либо JSON-ом в extra, либо обычным action интента
            // (кнопки уведомления и виджетов) — второй путь раньше терялся.
            val command = if (!raw.isNullOrEmpty()) JSONObject(raw) else JSONObject().put("action", fallbackAction)
            when (command.optString("action")) {
                "play" -> {
                    val list = command.optJSONArray("queue")
                    if (list != null) {
                        queue = list
                        shuffleOrder = IntArray(0)
                    }
                    index = command.optInt("index", 0)
                    if (command.has("repeat")) repeatMode = command.optString("repeat", repeatMode)
                    if (command.has("shuffle")) shuffleEnabled = command.optBoolean("shuffle", shuffleEnabled)
                    lastError = null
                    skipBudget = queue.length()
                    spareStreams = ArrayList()
                    prepareCurrent(autoplay = true)
                }
                "toggle" -> togglePlayback()
                "next" -> {
                    adoptQueue(command)
                    moveStep(forward = true)
                }
                "prev" -> {
                    adoptQueue(command)
                    moveStep(forward = false)
                }
                "seek" -> {
                    val position = command.optInt("positionMs", 0)
                    if (prepared) player?.seekTo(position)
                    broadcastState()
                }
                "repeat" -> {
                    repeatMode = command.optString("mode", "off")
                    broadcastState()
                }
                "shuffle" -> {
                    shuffleEnabled = command.optBoolean("enabled", false)
                    shuffleOrder = IntArray(0)
                    broadcastState()
                }
                "queue" -> {
                    val list = command.optJSONArray("queue")
                    if (list != null) {
                        queue = list
                        shuffleOrder = IntArray(0)
                    }
                    index = command.optInt("index", index)
                    broadcastState()
                }
                "state" -> broadcastState()
                "stop" -> {
                    stopPlayback()
                    return START_NOT_STICKY
                }
            }
        } catch (t: Throwable) {
            lastError = "Ошибка команды: ${t.message}"
            broadcastState()
        }
        return START_NOT_STICKY
    }

    // -------------------------------------------------------------- плеер

    private fun currentTrack(): JSONObject? {
        if (index < 0 || index >= queue.length()) return null
        return queue.optJSONObject(index)
    }

    private fun prepareCurrent(autoplay: Boolean) {
        val token=generation.begin()
        lastPersist=0L
        handler.removeCallbacks(ticker)
        // Do not keep playing the old track while its successor resolves.
        releasePlayer()
        val track=currentTrack()
        if(track==null){
            currentArtwork=null
            buffering=false
            lastError="Очередь пуста"
            broadcastState()
            return
        }
        lastError=null
        spareStreams=ArrayList()
        buffering=true
        currentArtwork=Artwork.cached(track.optString("artworkUrl",""))
        publishMetadata(track,currentArtwork)
        broadcastState()
        val directUrl=track.optString("streamUrl","")
        if(directUrl.isNotEmpty()){
            startStream(directUrl,track,autoplay,token)
            return
        }
        // Artwork cannot delay track resolution, and a late answer cannot steal the player.
        resolverExecutor.execute {
            if(!generation.isCurrent(token))return@execute
            val spare=ArrayList<String>()
            var resolveError=""
            val resolved=try {
                val response=JSONObject(Net.resolveStream(track.toString()))
                if(response.optBoolean("ok",false)){
                    val list=response.optJSONArray("alts")
                    if(list!=null)for(i in 0 until list.length()){
                        val alt=list.optString(i,"")
                        if(alt.isNotEmpty())spare.add(alt)
                    }
                    response.optString("url","")
                }else{
                    resolveError=response.optString("error","")
                    ""
                }
            }catch(t:Throwable){""}
            handler.post {
                if(!generation.isCurrent(token))return@post
                if(resolved.isEmpty()){
                    buffering=false
                    lastError=if(resolveError.isNotEmpty())"Поток не подтверждён: $resolveError" else "Поток недоступен"
                    broadcastState()
                    if(queue.length()>1 && skipBudget>0){
                        skipBudget-=1
                        moveStep(forward=true,manual=false)
                    }
                }else{
                    skipBudget=queue.length()
                    spareStreams=spare
                    track.put("streamUrl",resolved)
                    startStream(resolved,track,autoplay,token)
                }
            }
        }
    }

    private fun startStream(url: String, track: JSONObject, autoplay: Boolean, token: Long, forceMedia: Boolean = false) {
        if(!generation.isCurrent(token))return
        releasePlayer()
        buffering=true
        val engine=createAudioEngine(this,url,forceMedia)
        player=engine
        var readyOnce=false
        fun valid()=generation.isCurrent(token) && player===engine
        engine.onReady=ready@{
            if(!valid())return@ready
            prepared=true
            buffering=false
            if(!readyOnce){
                readyOnce=true
                if(autoplay) {
                    requestAudioFocus()
                    engine.play()
                    playing=true
                    if(engine.isPlaying && generation.markStarted(token))Stats.noteStart(track.toString())
                    handler.removeCallbacks(ticker)
                    handler.postDelayed(ticker,1000)
                }
                updateMetadata(track,token)
                prefetchNeighbours()
            }
            // HLS reports READY again after buffering. Never restart a paused
            // track or count another launch just because the buffer recovered.
            broadcastState()
        }
        engine.onBuffering=buffer@{active->
            if(!valid())return@buffer
            buffering=active && (!prepared || playing)
            broadcastState()
        }
        engine.onEnded=ended@{
            if(!valid())return@ended
            if(repeatMode=="one"){
                generation.restart(token)
                engine.seekTo(0)
                engine.play()
                if(engine.isPlaying && generation.markStarted(token))Stats.noteStart(track.toString())
            }else moveStep(forward=true,manual=false)
        }
        engine.onError=failed@{ message->
            if(!valid())return@failed
            buffering=false
            prepared=false
            playing=false
            handler.removeCallbacks(ticker)
            lastError="Ошибка воспроизведения: $message (${urlHost(url)})"
            broadcastState()
            when {
                spareStreams.isNotEmpty()->{
                    val next=spareStreams.removeAt(0)
                    handler.postDelayed({if(valid())startStream(next,track,autoplay,token)},150)
                }
                !forceMedia && isHlsUrl(url)->{
                    handler.postDelayed({if(valid())startStream(url,track,autoplay,token,forceMedia=true)},200)
                }
                queue.length()>1 && skipBudget>0->{
                    skipBudget-=1
                    handler.postDelayed({if(valid())moveStep(forward=true,manual=false)},400)
                }
            }
        }
        if(autoplay)armSilenceWatchdog(engine,url,track,autoplay,forceMedia,token)
        try {
            // Service owns autoplay; the engine cannot start from a stale callback.
            engine.open(url,streamHeaders(url),false)
        }catch(t:Throwable){
            if(!valid())return
            buffering=false
            lastError="Не удалось открыть поток: ${t.message}"
            broadcastState()
        }
    }

    private fun urlHost(url: String): String = try {
        java.net.URI(url).host ?: "источник"
    } catch (t: Throwable) {
        "источник"
    }

    /**
     * Сторож «тишины»: если через 12 секунд поток так и не пошёл, движок не
     * сообщил ошибку (бывает у HLS на части прошивок) — пробуем системный
     * плеер, а если и он молчит, идём дальше по очереди. Музыка не молчит.
     */
    private fun armSilenceWatchdog(
        engine: AudioEngine,
        url: String,
        track: JSONObject,
        autoplay: Boolean,
        forceMedia: Boolean,
        token: Long,
    ) {
        handler.postDelayed({
            if (!generation.isCurrent(token) || player !== engine || (prepared && !playing)) return@postDelayed
            val silent = !engine.isPlaying && engine.position <= 0
            if (!silent) return@postDelayed
            // Тишина при живых проверенных ссылках — это сеть/движок, а не
            // «трека нет»: переключаемся на запасную ссылку.
            if (spareStreams.isNotEmpty()) {
                lastError = "Поток не пошёл — беру запасную ссылку"
                broadcastState()
                startStream(spareStreams.removeAt(0), track, autoplay, token)
                return@postDelayed
            }
            if (!forceMedia && isHlsUrl(url)) {
                lastError = "HLS не открылся — пробую системный плеер"
                broadcastState()
                startStream(url, track, autoplay, token, forceMedia = true)
                return@postDelayed
            }
            buffering = false
            prepared = false
            playing = false
            lastError = "Поток не открылся (${urlHost(url)})"
            broadcastState()
            if (queue.length() > 1 && skipBudget > 0) {
                skipBudget -= 1
                moveStep(forward = true, manual = false)
            }
        }, 12_000)
    }

    /**
     * Прогреваем ссылки на следующие треки, пока играет текущий. Тогда кнопка
     * «дальше» и авто-переход срабатывают сразу: prepareCurrent находит готовый
     * streamUrl и не ждёт сеть.
     */
    private fun prefetchNeighbours() {
        val targets = listOf(index + 1, index + 2)
        for (target in targets) {
            if (target < 0 || target >= queue.length()) continue
            val track = queue.optJSONObject(target) ?: continue
            if (track.optString("streamUrl", "").isNotEmpty()) continue
            val key = track.optString("id", "") + "#" + target
            if (!prefetching.add(key)) continue
            prefetchExecutor.execute {
                try {
                    val response = JSONObject(Net.resolveStream(track.toString()))
                    if (response.optBoolean("ok", false)) {
                        val url = response.optString("url", "")
                        val preview = response.optBoolean("preview", false)
                        if (url.isNotEmpty()) {
                            handler.post {
                                track.put("streamUrl", url)
                                track.put("preview", preview)
                            }
                        }
                    }
                } catch (t: Throwable) {
                    // прогреем при следующем переходе
                } finally {
                    prefetching.remove(key)
                }
            }
        }
    }

    /** SeFon отдаёт файл только при наличии Referer, остальным он не мешает. */
    private fun streamHeaders(url: String): Map<String, String> {
        if (url.contains("sefon.pro")) {
            return mapOf(
                "User-Agent" to BROWSER_USER_AGENT,
                "Referer" to "https://sefon.pro/",
                "Accept" to "*/*",
            )
        }
        return mapOf("User-Agent" to BROWSER_USER_AGENT, "Accept" to "*/*")
    }

    private fun togglePlayback() {
        if(playing || buffering || player?.isPlaying==true) pauseInternal()
        else resumePlayback()
    }

    private fun resumePlayback() {
        if(playing || buffering)return
        val engine=player
        if(engine==null || !prepared){prepareCurrent(autoplay=true);return}
        requestAudioFocus()
        engine.play()
        playing=true
        if(engine.isPlaying && generation.markStarted(generation.current()))Stats.noteStart(currentTrack()?.toString())
        handler.removeCallbacks(ticker)
        handler.postDelayed(ticker,1000)
        broadcastState()
    }

    private fun pauseInternal() {
        Stats.save()
        if(!prepared){
            // Also cancels a still-resolving request or delayed retry.
            generation.cancel()
            releasePlayer()
        }else runCatching{player?.pause()}
        playing=false
        buffering=false
        handler.removeCallbacks(ticker)
        broadcastState()
    }

    /**
     * Оболочка присылает срез очереди вместе с next/prev. Если сервис успел
     * перезапуститься и очередь в памяти разошлась с интерфейсом — принимаем
     * присланную, чтобы кнопка не «не работала».
     */
    private fun adoptQueue(command: JSONObject) {
        val list = command.optJSONArray("queue") ?: return
        if (list.length() == 0 || queue.length()!=0) return
        queue = list
        val requested = command.optInt("index", index)
        index = requested.coerceIn(0, list.length() - 1)
    }

    private fun moveStep(forward: Boolean, manual: Boolean = true) {
        if (queue.length() == 0) {
            lastError = "Очередь пуста — включите трек заново"
            broadcastState()
            return
        }
        var next = nextIndex(forward)
        // Ручное «дальше» в конце списка начинает список заново, а не молчит.
        if (next < 0 && manual && queue.length() > 1) {
            next = if (forward) 0 else queue.length() - 1
        }
        if (next < 0) {
            pauseInternal()
            broadcastState()
            return
        }
        index = next
        if(manual)skipBudget=queue.length()
        prepareCurrent(autoplay = true)
    }

    private fun nextIndex(forward: Boolean): Int {
        val length = queue.length()
        if (length == 0) return -1
        try {
            val payload = JSONObject()
                .put("length", length)
                .put("index", index)
                .put("forward", forward)
                .put("repeat", repeatMode)
                .put("shuffle", shuffleEnabled)
                .put("order", JSONArray(shuffleOrder.toList()))
                .put("seed", 1L)
            val request = JSONObject().put("cmd", "queue.step").put("payload", payload)
            val response = JSONObject(RustCore.dispatch(request.toString()))
            if (response.optBoolean("ok", false)) {
                val result = response.optJSONObject("result")
                if (result != null) {
                    val order = result.optJSONArray("order")
                    if (order != null && order.length() == length) {
                        shuffleOrder = IntArray(order.length()) { order.optInt(it) }
                    }
                    return result.optInt("index", -1)
                }
            }
        } catch (t: Throwable) {
            // фолбэк ниже
        }
        return if (forward) {
            when {
                index + 1 < length -> index + 1
                repeatMode == "all" -> 0
                else -> -1
            }
        } else {
            when {
                index > 0 -> index - 1
                repeatMode == "all" -> length - 1
                else -> -1
            }
        }
    }

    private fun stopPlayback() {
        generation.cancel()
        pauseInternal()
        releasePlayer()
        index = -1
        queue = JSONArray()
        currentArtwork=null
        session.setMetadata(MediaMetadataCompat.Builder().build())
        lastPersist=0L
        broadcastState()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        foreground = false
        stopSelf()
    }

    private fun releasePlayer() {
        val previous=player
        player=null
        prepared=false
        playing=false
        if(previous!=null)runCatching {
            previous.onReady=null
            previous.onEnded=null
            previous.onError=null
            previous.onBuffering=null
            previous.release()
        }
    }

    @Suppress("DEPRECATION")
    private fun requestAudioFocus() {
        try {
            audioManager.requestAudioFocus(
                focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            )
        } catch (t: Throwable) {
            // не критично
        }
    }

    // ------------------------------------------------------ состояние/UI

    private fun stateJson(): String {
        val state = JSONObject()
        state.put("playing", playing)
        state.put("buffering", buffering)
        state.put("index", index)
        val position = try {
            if (prepared) player?.position ?: 0 else 0
        } catch (t: Throwable) {
            0
        }
        val duration = try {
            if (prepared) player?.duration ?: 0 else 0
        } catch (t: Throwable) {
            0
        }
        state.put("positionMs", position)
        state.put("durationMs", duration)
        state.put("queueLength", queue.length())
        val queueIds=JSONArray()
        for(i in 0 until queue.length())queueIds.put(queue.optJSONObject(i)?.optString("id","")?:"")
        state.put("queueIds",queueIds)
        state.put("repeat", repeatMode)
        state.put("shuffle", shuffleEnabled)
        val track = currentTrack()
        if (track != null) state.put("track", track) else state.put("track", JSONObject.NULL)
        if (!lastError.isNullOrEmpty()) state.put("error", lastError)
        return state.toString()
    }

    private fun broadcastState() {
        val json = stateJson()
        val intent = Intent(ACTION_STATE).setPackage(packageName).putExtra(EXTRA_STATE, json)
        sendBroadcast(intent)
        updateSessionState()
        updateNotification()
        WidgetSupport.savePlayerState(this, json)

        val now = System.currentTimeMillis()
        if (now - lastPersist > 2000) {
            lastPersist = now
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString("queue", queue.toString())
                .putInt("index", index)
                .putString("repeat", repeatMode)
                .putBoolean("shuffle", shuffleEnabled)
                .apply()
        }
    }

    private fun restoreState() {
        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        val stored = prefs.getString("queue", "") ?: ""
        if (stored.isNotEmpty()) {
            try {
                queue = JSONArray(stored)
            } catch (t: Throwable) {
                queue = JSONArray()
            }
        }
        index = prefs.getInt("index", -1)
        repeatMode = prefs.getString("repeat", "off") ?: "off"
        shuffleEnabled = prefs.getBoolean("shuffle", false)
    }

    // --------------------------------------------------------- уведомление

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = getString(R.string.notification_channel_desc)
                setShowBadge(false)
            }
            manager?.createNotificationChannel(channel)
        }
    }

    private fun setupSession() {
        session = MediaSessionCompat(this, "XLMusic").apply {
            setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS or
                    MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
            )
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() = resumePlayback()
                override fun onPause() = pauseInternal()
                override fun onSkipToNext() = moveStep(true)
                override fun onSkipToPrevious() = moveStep(false)
                override fun onSeekTo(pos: Long) {
                    if (prepared) player?.seekTo(pos.toInt())
                    broadcastState()
                }
                override fun onStop() = stopPlayback()
            })
            isActive = true
        }
    }

    private fun updateSessionState() {
        val playbackState = PlaybackStateCompat.Builder()
            .setActions(
                PlaybackStateCompat.ACTION_PLAY or
                    PlaybackStateCompat.ACTION_PAUSE or
                    PlaybackStateCompat.ACTION_PLAY_PAUSE or
                    PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
                    PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
                    PlaybackStateCompat.ACTION_SEEK_TO or
                    PlaybackStateCompat.ACTION_STOP
            )
            .setState(
                if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
                try {
                    if (prepared) (player?.position ?: 0).toLong() else 0L
                } catch (t: Throwable) {
                    0L
                },
                1f,
            )
            .build()
        session.setPlaybackState(playbackState)
    }

    private fun publishMetadata(track: JSONObject, bitmap: Bitmap?) {
        val duration=try{if(prepared)(player?.duration?:0).toLong() else track.optLong("durationMs",0L)}catch(t:Throwable){0L}
        val builder=MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE,track.optString("title",""))
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST,track.optString("artist",""))
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM,track.optString("album",""))
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION,duration)
        bitmap?.let{builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART,it)}
        session.setMetadata(builder.build())
    }

    private fun updateMetadata(track: JSONObject,token: Long) {
        val artworkUrl=track.optString("artworkUrl","")
        currentArtwork=Artwork.cached(artworkUrl)
        publishMetadata(track,currentArtwork)
        if(artworkUrl.isNotEmpty() && currentArtwork==null)artworkExecutor.execute {
            if(!generation.isCurrent(token))return@execute
            val bitmap=Artwork.load(artworkUrl)?:return@execute
            handler.post {
                if(!generation.isCurrent(token))return@post
                currentArtwork=bitmap
                publishMetadata(track,bitmap)
                WidgetSupport.updatePlayerAsync(this@PlaybackService)
                updateNotification()
            }
        }
    }

    private fun notificationAction(action: String, iconRes: Int, title: String, code: Int): NotificationCompat.Action {
        val intent = Intent(this, PlaybackService::class.java).apply {
            this.action = ACTION_COMMAND
            putExtra(EXTRA_COMMAND, """{"action":"$action"}""")
        }
        val pending = PendingIntent.getService(
            this,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Action(iconRes, title, pending)
    }

    private fun buildNotification(): Notification {
        val track = currentTrack()
        val openIntent = PendingIntent.getActivity(
            this,
            11,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_w_music)
            .setContentTitle(track?.optString("title", "") ?: getString(R.string.app_name))
            .setContentText(track?.optString("artist", "") ?: "")
            .setContentIntent(openIntent)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(notificationAction("prev", R.drawable.ic_w_prev, "Previous", 21))
            .addAction(
                if (playing) notificationAction("toggle", R.drawable.ic_w_pause, "Pause", 22)
                else notificationAction("toggle", R.drawable.ic_w_play, "Play", 23)
            )
            .addAction(notificationAction("next", R.drawable.ic_w_next, "Next", 24))
            .setStyle(
                MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
        currentArtwork?.let { builder.setLargeIcon(it) }
        return builder.build()
    }

    private fun ensureForeground() {
        if (foreground) return
        try {
            startForeground(NOTIFICATION_ID, buildNotification())
            foreground = true
        } catch (t: Throwable) {
            // Android 12+ может не разрешить foreground в фоне
        }
    }

    private fun updateNotification() {
        if (!foreground) return
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(NOTIFICATION_ID, buildNotification())
        } catch (t: Throwable) {
            // уведомление не критично
        }
    }

    override fun onDestroy() {
        Stats.save()
        handler.removeCallbacks(ticker)
        generation.cancel()
        resolverExecutor.shutdownNow()
        artworkExecutor.shutdownNow()
        prefetchExecutor.shutdownNow()
        releasePlayer()
        try {
            session.isActive = false
            session.release()
        } catch (t: Throwable) {
            // уже освобождена
        }
        audioManager.abandonAudioFocus(focusListener)
        super.onDestroy()
    }
}
