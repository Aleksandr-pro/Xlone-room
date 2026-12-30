package com.xloneroom.xlmusic

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Загрузка обложек для уведомления, экрана блокировки и виджетов.
 * Кэш в памяти небольшой: 12 обложек в размере до 512 px.
 */
object Artwork {

    private val cache = LruCache<String, Bitmap>(12)

    fun cached(url: String): Bitmap? = if (url.isEmpty()) null else cache.get(url)

    fun load(url: String): Bitmap? {
        if (url.isEmpty()) return null
        cache.get(url)?.let { return it }
        return try {
            val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000
                readTimeout = 12_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "XLMusic/1.0 (Android)")
            }
            val bytes = connection.inputStream.use { stream ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val read = stream.read(buffer)
                    if (read <= 0) break
                    out.write(buffer, 0, read)
                    total += read
                    if (total > 4_000_000) break
                }
                out.toByteArray()
            }
            connection.disconnect()

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / sample > 512 || bounds.outHeight / sample > 512) {
                sample *= 2
            }
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            if (bitmap != null) cache.put(url, bitmap)
            bitmap
        } catch (t: Throwable) {
            null
        }
    }
}
