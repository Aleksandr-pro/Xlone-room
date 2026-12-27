package com.xloneroom.xlmusic

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory

/**
 * Движок воспроизведения на ExoPlayer вместо системного MediaPlayer.
 *
 * Причина замены: SoundCloud (и часть других каталогов) отдаёт полные треки
 * только как HLS-плейлист с fMP4-сегментами — MediaPlayer такое на большинстве
 * устройств не открывает, из-за чего полные версии молча не играли. ExoPlayer
 * одинаково тянет mp3, m4a и HLS, умеет заголовки запроса (Referer для SeFon)
 * и кросс-протокольные редиректы.
 *
 * API намеренно повторяет то, что сервис уже использовал у MediaPlayer, чтобы
 * логика очереди, уведомления и виджетов осталась прежней.
 */
class AudioEngine(context: Context) {

    /** Заголовки меняются от трека к треку, поэтому фабрика живёт одна. */
    private val httpFactory = DefaultHttpDataSource.Factory()
        .setUserAgent(USER_AGENT)
        .setConnectTimeoutMs(8_000)
        .setReadTimeoutMs(20_000)
        .setAllowCrossProtocolRedirects(true)

    private val player: ExoPlayer = ExoPlayer.Builder(context)
        .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context, httpFactory)))
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .setHandleAudioBecomingNoisy(true)
        .build()

    var onReady: (() -> Unit)? = null
    var onEnded: (() -> Unit)? = null
    var onError: ((String) -> Unit)? = null
    var onBuffering: ((Boolean) -> Unit)? = null

    init {
        player.setAudioAttributes(
            AudioAttributes.Builder()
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

    val isPlaying: Boolean get() = player.isPlaying

    val position: Int
        get() = try {
            player.currentPosition.toInt()
        } catch (t: Throwable) {
            0
        }

    val duration: Int
        get() = try {
            if (player.duration == C.TIME_UNSET) 0 else player.duration.toInt()
        } catch (t: Throwable) {
            0
        }

    fun open(url: String, headers: Map<String, String> = emptyMap(), autoplay: Boolean) {
        if (headers.isNotEmpty()) httpFactory.setDefaultRequestProperties(headers)
        player.setMediaItem(MediaItem.fromUri(url))
        player.prepare()
        player.playWhenReady = autoplay
    }

    fun play() {
        player.play()
    }

    fun pause() {
        player.pause()
    }

    fun seekTo(ms: Int) {
        player.seekTo(ms.coerceAtLeast(0).toLong())
    }

    fun setVolume(value: Float) {
        player.volume = value.coerceIn(0f, 1f)
    }

    fun release() {
        try {
            player.release()
        } catch (t: Throwable) {
            // уже освобождён
        }
    }

    companion object {
        /** Часть каталогов (SeFon) отдаёт файл только браузерному клиенту. */
        const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
    }
}
