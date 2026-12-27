package com.xloneroom.xlmusic

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.PowerManager
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource

/**
 * Движок воспроизведения.
 *
 * Схема намеренно консервативная: обычные mp3/m4a играет системный MediaPlayer —
 * он проверен и не тянет за собой лишнего. ExoPlayer включается только для HLS
 * (SoundCloud отдаёт полные треки как fMP4-плейлист, MediaPlayer такое на части
 * устройств не открывает), причём тип источника задаётся явно, без угадывания
 * по расширению ссылки. Если ExoPlayer почему-то не поднялся, тот же поток
 * пробует системный плеер — музыка не должна молчать ни при каком раскладе.
 */
interface AudioEngine {
    var onReady: (() -> Unit)?
    var onEnded: (() -> Unit)?
    var onError: ((String) -> Unit)?
    var onBuffering: ((Boolean) -> Unit)?

    val isPlaying: Boolean
    val position: Int
    val duration: Int

    fun open(url: String, headers: Map<String, String>, autoplay: Boolean)
    fun play()
    fun pause()
    fun seekTo(ms: Int)
    fun setVolume(value: Float)
    fun release()
}

/** HLS — это .m3u8 в пути или явный признак в самой ссылке. */
fun isHlsUrl(url: String): Boolean {
    val lower = url.lowercase()
    return lower.contains(".m3u8") || lower.contains("mpegurl") || lower.contains("format=m3u8")
}

const val BROWSER_USER_AGENT =
    "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

fun createAudioEngine(context: Context, url: String, forceMedia: Boolean = false): AudioEngine {
    if (!forceMedia && isHlsUrl(url)) {
        try {
            return HlsEngine(context)
        } catch (t: Throwable) {
            // ExoPlayer недоступен — ниже поднимем системный плеер.
        }
    }
    return MediaEngine(context)
}

/** Системный плеер: mp3, m4a, всё, что умеет сама платформа. */
class MediaEngine(private val context: Context) : AudioEngine {

    private var player: MediaPlayer? = MediaPlayer()

    override var onReady: (() -> Unit)? = null
    override var onEnded: (() -> Unit)? = null
    override var onError: ((String) -> Unit)? = null
    override var onBuffering: ((Boolean) -> Unit)? = null

    override val isPlaying: Boolean
        get() = try {
            player?.isPlaying == true
        } catch (t: Throwable) {
            false
        }

    override val position: Int
        get() = try {
            player?.currentPosition ?: 0
        } catch (t: Throwable) {
            0
        }

    override val duration: Int
        get() = try {
            player?.duration ?: 0
        } catch (t: Throwable) {
            0
        }

    override fun open(url: String, headers: Map<String, String>, autoplay: Boolean) {
        val mediaPlayer = player ?: MediaPlayer().also { player = it }
        mediaPlayer.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build()
        )
        mediaPlayer.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
        mediaPlayer.setOnPreparedListener {
            if (autoplay) it.start()
            onReady?.invoke()
        }
        mediaPlayer.setOnCompletionListener { onEnded?.invoke() }
        mediaPlayer.setOnErrorListener { _, what, extra ->
            onError?.invoke("код $what/$extra")
            true
        }
        mediaPlayer.setOnInfoListener { _, what, _ ->
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) onBuffering?.invoke(true)
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) onBuffering?.invoke(false)
            false
        }
        try {
            // Заголовки передаём трёхаргументной перегрузкой: вариант
            // (String, Map) в свежих SDK разрешается в (Context, Uri).
            if (headers.isEmpty()) {
                mediaPlayer.setDataSource(context, android.net.Uri.parse(url))
            } else {
                mediaPlayer.setDataSource(context, android.net.Uri.parse(url), headers)
            }
            mediaPlayer.prepareAsync()
        } catch (t: Throwable) {
            onError?.invoke(t.message ?: "поток не открылся")
        }
    }

    override fun play() {
        try {
            player?.start()
        } catch (t: Throwable) {
            // уже освобождён
        }
    }

    override fun pause() {
        try {
            player?.pause()
        } catch (t: Throwable) {
            // уже освобождён
        }
    }

    override fun seekTo(ms: Int) {
        try {
            player?.seekTo(ms.coerceAtLeast(0))
        } catch (t: Throwable) {
            // уже освобождён
        }
    }

    override fun setVolume(value: Float) {
        try {
            player?.setVolume(value.coerceIn(0f, 1f), value.coerceIn(0f, 1f))
        } catch (t: Throwable) {
            // уже освобождён
        }
    }

    override fun release() {
        try {
            player?.reset()
            player?.release()
        } catch (t: Throwable) {
            // уже освобождён
        }
        player = null
    }
}

/** ExoPlayer: HLS с fMP4-сегментами, заголовки запроса, редиректы. */
class HlsEngine(context: Context) : AudioEngine {

    private val httpFactory = DefaultHttpDataSource.Factory()
        .setUserAgent(BROWSER_USER_AGENT)
        .setConnectTimeoutMs(8_000)
        .setReadTimeoutMs(20_000)
        .setAllowCrossProtocolRedirects(true)

    private val dataSourceFactory = DefaultDataSource.Factory(context, httpFactory)

    private val player: ExoPlayer = ExoPlayer.Builder(context)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .setHandleAudioBecomingNoisy(true)
        .build()

    override var onReady: (() -> Unit)? = null
    override var onEnded: (() -> Unit)? = null
    override var onError: ((String) -> Unit)? = null
    override var onBuffering: ((Boolean) -> Unit)? = null

    init {
        player.setAudioAttributes(
            androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true,
        )
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                when (playbackState) {
                    Player.STATE_READY -> onReady?.invoke()
                    Player.STATE_ENDED -> onEnded?.invoke()
                    Player.STATE_BUFFERING -> onBuffering?.invoke(true)
                    else -> Unit
                }
            }

            override fun onIsLoadingChanged(isLoading: Boolean) {
                if (!isLoading) onBuffering?.invoke(false)
            }

            override fun onPlayerError(error: PlaybackException) {
                onError?.invoke(error.errorCodeName + ": " + (error.message ?: "поток недоступен"))
            }
        })
    }

    override val isPlaying: Boolean
        get() = player.isPlaying

    override val position: Int
        get() = try {
            player.currentPosition.toInt()
        } catch (t: Throwable) {
            0
        }

    override val duration: Int
        get() = try {
            if (player.duration == C.TIME_UNSET) 0 else player.duration.toInt()
        } catch (t: Throwable) {
            0
        }

    override fun open(url: String, headers: Map<String, String>, autoplay: Boolean) {
        if (headers.isNotEmpty()) httpFactory.setDefaultRequestProperties(headers)
        val item = MediaItem.fromUri(url)
        // Тип источника задаём сами: у SoundCloud ссылка приходит без .m3u8 на
        // конце, и угадывание по расширению молча ломалось.
        val source = if (isHlsUrl(url)) {
            HlsMediaSource.Factory(dataSourceFactory).createMediaSource(item)
        } else {
            ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(item)
        }
        player.setMediaSource(source)
        player.prepare()
        player.playWhenReady = autoplay
    }

    override fun play() {
        player.play()
    }

    override fun pause() {
        player.pause()
    }

    override fun seekTo(ms: Int) {
        player.seekTo(ms.coerceAtLeast(0).toLong())
    }

    override fun setVolume(value: Float) {
        player.volume = value.coerceIn(0f, 1f)
    }

    override fun release() {
        try {
            player.release()
        } catch (t: Throwable) {
            // уже освобождён
        }
    }
}
