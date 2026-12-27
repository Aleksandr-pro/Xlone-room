package com.xloneroom.xlmusic

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.Random

/**
 * Карточки для соцсетей: рисуются нативно в 1080×1920 (сторис), поэтому
 * обложка не зависит от CORS и картинка получается ровной на любом экране.
 *
 * В PNG идут: тёплый градиент, свечение, зерно, обложка с тенью, крупный
 * заголовок, реально прослушанное время и подпись XLMusic. Файл кладётся в
 * кэш и отдаётся в системное «Поделиться», плюс копия в Галерею.
 */
object ShareCard {

    private const val W = 1080
    private const val H = 1920
    private const val PAD = 96f

    private val GOLD = Color.parseColor("#FFD968")
    private val INK = Color.parseColor("#FFF8E8")
    private val MUTED = Color.parseColor("#B9AE95")

    fun share(context: Context, payloadJson: String): String {
        val payload = try {
            JSONObject(payloadJson)
        } catch (t: Throwable) {
            return errorJson("не понял запрос")
        }
        val kind = payload.optString("kind", "track")
        val bitmap = try {
            render(context, kind, payload)
        } catch (t: Throwable) {
            return errorJson(t.message ?: "не удалось нарисовать")
        }
        val dir = File(context.cacheDir, "stories")
        if (!dir.exists()) dir.mkdirs()
        val file = File(dir, "xlmusic-$kind-${System.currentTimeMillis()}.png")
        try {
            FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        } catch (t: Throwable) {
            return errorJson(t.message ?: "не удалось сохранить")
        }
        saveToGallery(context, file)
        return try {
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_TEXT, payload.optString("caption", "XLMusic"))
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, "Поделиться карточкой")
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            // Мост зовёт нас из фонового пула — показываем шторку на главном потоке.
            android.os.Handler(android.os.Looper.getMainLooper()).post { context.startActivity(chooser) }
            JSONObject().put("ok", true).put("path", file.absolutePath).toString()
        } catch (t: Throwable) {
            errorJson(t.message ?: "нет приложения для отправки")
        }
    }

    private fun errorJson(message: String): String =
        JSONObject().put("ok", false).put("error", message).toString()

    /** Копия в Галерею — чтобы карточку можно было выложить и вручную. */
    private fun saveToGallery(context: Context, file: File) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        try {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, file.name)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/XLMusic")
            }
            val uri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return
            context.contentResolver.openOutputStream(uri)?.use { out ->
                file.inputStream().use { input -> input.copyTo(out) }
            }
        } catch (t: Throwable) {
            // галерея не обязательна: файл уже есть для «Поделиться»
        }
    }

    // ------------------------------------------------------------------ отрисовка

    private fun render(context: Context, kind: String, payload: JSONObject): Bitmap {
        val bitmap = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        paintBackground(canvas)

        val label = payload.optString("label", "MUSIC").uppercase(Locale.ROOT)
        val title = payload.optString("title", "")
        val artist = payload.optString("artist", "")
        val seconds = payload.optLong("seconds", 0L)
        val plays = payload.optInt("plays", 0)
        val coverUrl = payload.optString("art", "")

        // Шапка
        drawBrand(canvas, label)

        when (kind) {
            "artists" -> drawArtistsCard(canvas, context, payload, seconds)
            "totals" -> drawTotalsCard(canvas, payload, seconds)
            else -> drawTrackCard(canvas, context, coverUrl, title, artist, seconds, plays)
        }

        drawFooter(canvas)
        return bitmap
    }

    private fun paintBackground(canvas: Canvas) {
        val base = Paint(Paint.ANTI_ALIAS_FLAG)
        base.shader = LinearGradient(
            0f, 0f, W.toFloat(), H.toFloat(),
            intArrayOf(Color.parseColor("#07060A"), Color.parseColor("#171006"), Color.parseColor("#2B1C06")),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), base)

        // Тёплое свечение сверху
        val glow = Paint(Paint.ANTI_ALIAS_FLAG)
        glow.shader = RadialGradient(
            W * 0.22f, H * 0.06f, W * 0.85f,
            intArrayOf(Color.parseColor("#66FFD968"), Color.parseColor("#1AFFC061"), Color.TRANSPARENT),
            floatArrayOf(0f, 0.45f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), glow)

        // Тёмный низ — чтобы подписи читались
        val bottom = Paint(Paint.ANTI_ALIAS_FLAG)
        bottom.shader = LinearGradient(
            0f, H * 0.55f, 0f, H.toFloat(),
            intArrayOf(Color.TRANSPARENT, Color.parseColor("#99000000")),
            floatArrayOf(0f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRect(0f, H * 0.55f, W.toFloat(), H.toFloat(), bottom)

        // Зерно
        val noise = Paint(Paint.ANTI_ALIAS_FLAG)
        val random = Random(42)
        noise.color = Color.WHITE
        for (i in 0 until 2600) {
            noise.alpha = 4 + random.nextInt(9)
            canvas.drawCircle(
                random.nextFloat() * W,
                random.nextFloat() * H,
                0.8f + random.nextFloat() * 1.4f,
                noise,
            )
        }
    }

    private fun drawBrand(canvas: Canvas, label: String) {
        val brand = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = INK
            textSize = 44f
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            letterSpacing = 0.02f
        }
        canvas.drawText("XLMusic", PAD, PAD + 30f, brand)

        val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        val width = brand.measureText("XLMusic")
        canvas.drawCircle(PAD + width + 14f, PAD + 16f, 7f, dot)

        val tag = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = GOLD
            textSize = 30f
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            letterSpacing = 0.14f
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText(label, W - PAD, PAD + 28f, tag)
    }

    private fun drawFooter(canvas: Canvas) {
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#33FFFFFF")
            strokeWidth = 1.5f
        }
        canvas.drawLine(PAD, H - 200f, W - PAD, H - 200f, line)

        val caption = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 32f
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }
        canvas.drawText("Слушаю в XLMusic", PAD, H - 132f, caption)

        val date = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 32f
            textAlign = Paint.Align.RIGHT
        }
        val stamp = SimpleDateFormat("d MMMM yyyy", Locale("ru")).format(Date())
        canvas.drawText(stamp, W - PAD, H - 132f, date)

        val gold = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        canvas.drawCircle(PAD + 7f, H - 84f, 6f, gold)
        val hint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#8A8271")
            textSize = 27f
        }
        canvas.drawText("реальные секунды прослушивания", PAD + 24f, H - 73f, hint)
    }

    private fun drawTrackCard(
        canvas: Canvas,
        context: Context,
        coverUrl: String,
        title: String,
        artist: String,
        seconds: Long,
        plays: Int,
    ) {
        val size = 620f
        val left = (W - size) / 2f
        val top = 300f
        val rect = RectF(left, top, left + size, top + size)
        drawCover(canvas, context, coverUrl, rect, title.ifBlank { artist }, 44f)

        var cursor = top + size + 130f
        cursor = drawWrapped(
            canvas, title.ifBlank { "Без названия" }, PAD, cursor, W - PAD * 2,
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = INK
                textSize = 82f
                typeface = Typeface.create("sans-serif", Typeface.BOLD)
                letterSpacing = -0.02f
            },
            2,
            96f,
        )
        if (artist.isNotBlank()) {
            val artistPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#D9C79A")
                textSize = 46f
                typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            }
            cursor += 22f
            canvas.drawText(ellipsize(artist, artistPaint, W - PAD * 2), PAD, cursor, artistPaint)
        }

        // Главная цифра — реально прослушанное время
        cursor += 40f
        val big = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 132f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.03f
            shader = LinearGradient(
                0f, cursor - 100f, 0f, cursor + 20f,
                Color.parseColor("#FFFDF4"), GOLD,
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawText(humanSeconds(seconds), PAD, cursor + 60f, big)

        val note = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 34f
        }
        canvas.drawText(
            if (plays > 0) "прослушано · $plays ${plural(plays)}" else "прослушано",
            PAD,
            cursor + 118f,
            note,
        )
    }

    private fun drawArtistsCard(canvas: Canvas, context: Context, payload: JSONObject, seconds: Long) {
        val heading = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = INK
            textSize = 76f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.02f
        }
        canvas.drawText("Топ артистов", PAD, 360f, heading)

        val sub = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 34f
        }
        canvas.drawText(humanSeconds(seconds), PAD, 418f, sub)

        val artists = payload.optJSONArray("artists") ?: JSONArray()
        var top = 480f
        for (i in 0 until minOf(artists.length(), 3)) {
            val item = artists.optJSONObject(i) ?: continue
            val rect = RectF(PAD, top, PAD + 220f, top + 220f)
            drawCover(
                canvas,
                context,
                item.optString("art", ""),
                rect,
                item.optString("name", "—"),
                28f,
            )
            val namePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = INK
                textSize = 52f
                typeface = Typeface.create("sans-serif", Typeface.BOLD)
            }
            val secondsPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = GOLD
                textSize = 40f
            }
            val rankPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#66FFFFFF")
                textSize = 40f
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            }
            canvas.drawText("${i + 1}", PAD + 24f, top - 24f, rankPaint)
            canvas.drawText(
                ellipsize(item.optString("name", "—"), namePaint, W - PAD * 2 - 250f),
                PAD + 260f,
                top + 110f,
                namePaint,
            )
            canvas.drawText(
                humanSeconds(item.optLong("seconds", 0L)),
                PAD + 260f,
                top + 168f,
                secondsPaint,
            )
            top += 280f
        }
    }

    private fun drawTotalsCard(canvas: Canvas, payload: JSONObject, seconds: Long) {
        val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 36f
            letterSpacing = 0.1f
        }
        canvas.drawText("ПРОСЛУШАНО ВСЕГО", PAD, 380f, label)

        val big = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 168f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.04f
            shader = LinearGradient(
                0f, 420f, 0f, 620f,
                Color.parseColor("#FFFDF4"), GOLD,
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawText(humanSeconds(seconds), PAD, 560f, big)

        val note = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = MUTED
            textSize = 34f
        }
        canvas.drawText("реального звука, не сумма длительностей", PAD, 616f, note)

        val rows = listOf(
            "сегодня" to payload.optLong("today", 0L),
            "за неделю" to payload.optLong("week", 0L),
            "за месяц" to payload.optLong("month", 0L),
        )
        var top = 760f
        val valuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = INK
            textSize = 58f
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            textAlign = Paint.Align.RIGHT
        }
        val keyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#C6BAA0")
            textSize = 42f
        }
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#22FFFFFF")
            strokeWidth = 1.5f
        }
        for ((key, value) in rows) {
            canvas.drawText(key, PAD, top, keyPaint)
            canvas.drawText(humanSeconds(value), W - PAD, top, valuePaint)
            canvas.drawLine(PAD, top + 42f, W - PAD, top + 42f, line)
            top += 130f
        }

        val count = payload.optInt("tracks", 0)
        if (count > 0) {
            val countPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = GOLD
                textSize = 44f
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            }
            canvas.drawText("$count ${pluralTracks(count)} в статистике", PAD, top + 60f, countPaint)
        }
    }

    // ------------------------------------------------------------------ детали

    private fun drawCover(canvas: Canvas, context: Context?, url: String, rect: RectF, seed: String, radius: Float) {
        val path = Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) }

        val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#66000000")
            setShadowLayer(60f, 0f, 28f, Color.parseColor("#99000000"))
        }
        canvas.drawPath(path, shadow)

        val bitmap = if (url.isNotEmpty()) download(url) else null
        if (bitmap != null) {
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
            }
            // Масштабируем шейдер под размер рамки (кроп по центру)
            val scale = maxOf(rect.width() / bitmap.width, rect.height() / bitmap.height)
            val dx = rect.left - (bitmap.width * scale - rect.width()) / 2f
            val dy = rect.top - (bitmap.height * scale - rect.height()) / 2f
            val matrix = android.graphics.Matrix().apply {
                setScale(scale, scale)
                postTranslate(dx, dy)
            }
            paint.shader.setLocalMatrix(matrix)
            canvas.drawPath(path, paint)
        } else {
            // Нарисованная обложка: тот же дуотон, что в приложении.
            val theme = themeFor(seed)
            val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    rect.left, rect.top, rect.right, rect.bottom,
                    theme.first, theme.second,
                    Shader.TileMode.CLAMP,
                )
            }
            canvas.drawPath(path, fill)

            val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = RadialGradient(
                    rect.left + rect.width() * 0.24f, rect.top + rect.height() * 0.12f, rect.width() * 0.8f,
                    intArrayOf(Color.parseColor("#8CFFF2C4"), Color.TRANSPARENT),
                    floatArrayOf(0f, 1f),
                    Shader.TileMode.CLAMP,
                )
            }
            canvas.drawPath(path, glow)

            val rings = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 1.6f
                color = Color.parseColor("#26FFFFFF")
            }
            val step = rect.width() / 17f
            for (i in 1..16) {
                canvas.drawCircle(rect.centerX(), rect.centerY(), step * i, rings)
            }

            val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#F2FFF8E8")
                textSize = rect.width() * 0.26f
                typeface = Typeface.create("sans-serif", Typeface.BOLD)
                textAlign = Paint.Align.CENTER
                setShadowLayer(18f, 0f, 8f, Color.parseColor("#66000000"))
            }
            canvas.drawText(monogram(seed), rect.centerX(), rect.centerY() + mark.textSize * 0.35f, mark)
        }
    }

    private fun themeFor(seed: String): Pair<Int, Int> {
        var hash = 0
        for (char in seed) hash = (hash * 31 + char.code) % 99731
        return when (hash % 6) {
            0 -> Color.parseColor("#0E0A02") to Color.parseColor("#F5C73C")
            1 -> Color.parseColor("#080808") to Color.parseColor("#C9A227")
            2 -> Color.parseColor("#140D05") to Color.parseColor("#FFD968")
            3 -> Color.parseColor("#0A1012") to Color.parseColor("#9FC2B7")
            4 -> Color.parseColor("#190D04") to Color.parseColor("#FFC061")
            else -> Color.parseColor("#0C0F05") to Color.parseColor("#DFE77E")
        }
    }

    private fun monogram(seed: String): String {
        val words = seed.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val letters = words.take(2).mapNotNull { it.firstOrNull()?.uppercaseChar() }
        return if (letters.isEmpty()) "XL" else letters.joinToString("")
    }

    private fun download(url: String): Bitmap? {
        return try {
            val connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000
                readTimeout = 10_000
                setRequestProperty("User-Agent", BROWSER_USER_AGENT)
                setRequestProperty("Accept", "image/*")
                if (url.contains("sefon.pro")) setRequestProperty("Referer", "https://sefon.pro/")
            }
            if (connection.responseCode !in 200..299) return null
            val bytes = connection.inputStream.use { it.readBytes() }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= 900) sample *= 2
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        } catch (t: Throwable) {
            null
        }
    }

    private fun drawWrapped(
        canvas: Canvas,
        text: String,
        x: Float,
        y: Float,
        maxWidth: Float,
        paint: Paint,
        maxLines: Int,
        lineHeight: Float,
    ): Float {
        val words = text.split(" ")
        var line = ""
        var cursor = y
        var lines = 0
        for (word in words) {
            val candidate = if (line.isEmpty()) word else "$line $word"
            if (paint.measureText(candidate) <= maxWidth) {
                line = candidate
                continue
            }
            if (line.isNotEmpty()) {
                canvas.drawText(line, x, cursor, paint)
                lines += 1
                cursor += lineHeight
                if (lines >= maxLines) {
                    canvas.drawText(ellipsize(word, paint, maxWidth), x, cursor, paint)
                    return cursor
                }
            }
            line = word
        }
        if (line.isNotEmpty()) {
            canvas.drawText(ellipsize(line, paint, maxWidth), x, cursor, paint)
            cursor += lineHeight
        }
        return cursor
    }

    private fun ellipsize(text: String, paint: Paint, maxWidth: Float): String {
        if (paint.measureText(text) <= maxWidth) return text
        var end = text.length
        while (end > 1 && paint.measureText(text.substring(0, end) + "…") > maxWidth) end -= 1
        return text.substring(0, end) + "…"
    }

    private fun humanSeconds(seconds: Long): String {
        val total = if (seconds < 0) 0 else seconds
        val hours = total / 3600
        val minutes = (total % 3600) / 60
        val rest = total % 60
        return when {
            hours > 0 -> "$hours ч $minutes мин"
            minutes > 0 -> "$minutes мин $rest с"
            else -> "$rest с"
        }
    }

    private fun plural(count: Int): String {
        val mod100 = count % 100
        val mod10 = count % 10
        return when {
            mod100 in 11..14 -> "раз"
            mod10 == 1 -> "раз"
            mod10 in 2..4 -> "раза"
            else -> "раз"
        }
    }

    private fun pluralTracks(count: Int): String {
        val mod100 = count % 100
        val mod10 = count % 10
        return when {
            mod100 in 11..14 -> "треков"
            mod10 == 1 -> "трек"
            mod10 in 2..4 -> "трека"
            else -> "треков"
        }
    }
}
