package com.xloneroom.xlmusic

import android.content.Context
import java.io.File

/**
 * Простое файловое хранилище библиотеки. В отличие от localStorage WebView,
 * данные переживают очистку кэша и доступны сервису и виджетам.
 */
object Storage {

    private fun file(context: Context, key: String): File {
        val safe = key.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return File(context.filesDir, safe)
    }

    fun read(context: Context, key: String): String? = try {
        val target = file(context, key)
        if (target.exists()) target.readText() else null
    } catch (t: Throwable) {
        null
    }

    fun write(context: Context, key: String, value: String) {
        try {
            file(context, key).writeText(value)
        } catch (t: Throwable) {
            // Молча: библиотека останется в памяти, попробуем в следующий раз.
        }
    }
}
