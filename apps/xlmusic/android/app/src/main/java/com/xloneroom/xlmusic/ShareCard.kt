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
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.ByteArrayOutputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.Random
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Карточки для соцсетей: 1080×1920 рисуются нативно, поэтому обложка не
 * зависит от CORS, а картинка получается стабильно резкой на любом экране.
 *
 * Композиция: фон — та же обложка, растянутая и размытая, поверх тёмный скрим;
 * сверху бренд и период; в середине крупная обложка с тенью; внизу плотный блок
 * «название → исполнитель → линия → время → подпись». Ничего не наезжает:
 * все строки эллипсируются, а блок прижат к низу, чтобы не было пустоты.
 */
object ShareCard {

    private const val W = 1080
    private const val H = 1920
    private const val PAD = 96f

    private val GOLD = Color.parseColor("#FFD968")
    private val INK = Color.parseColor("#FFF8E8")
    private val MUTED = Color.parseColor("#B9AE95")

    // The new editorial renderer is shared by the WebView preview and PNG.
    // These methods only transfer that prepared image, never render a different
    // design behind the user's back. Bounded chunks keep the JS bridge small.
    private const val MAX_PNG = 12_000_000L
    private const val MAX_CHUNK_BASE64 = 140_000
    private const val UPLOAD_TTL = 10 * 60 * 1000L

    private data class PreparedUpload(
        val file: File,
        val expected: Long,
        val kind: String,
        val caption: String,
        val created: Long,
        var written: Long = 0,
        var next: Int = 0,
    )
    private val prepared = ConcurrentHashMap<String, PreparedUpload>()

    fun posterArtwork(payloadJson: String): String {
        val url = JSONObject(payloadJson).optString("url", "")
        if (!url.startsWith("https://") && !url.startsWith("http://")) return errorJson("нет обложки")
        val bitmap = download(url) ?: return errorJson("обложка недоступна")
        return try {
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
            if (out.size() > 300_000) {
                out.reset()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 74, out)
            }
            if (out.size() > 350_000) {
                out.reset()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 60, out)
            }
            if (out.size() > 400_000) return errorJson("обложка слишком большая")
            val encoded = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            JSONObject().put("ok", true).put("data", "data:image/jpeg;base64,$encoded").toString()
        } finally {
            bitmap.recycle()
        }
    }

    fun startPrepared(context: Context, payloadJson: String): String {
        val payload = JSONObject(payloadJson)
        val size = payload.optLong("size", -1L)
        if (size !in 100L..MAX_PNG) return errorJson("неверный размер PNG")
        val kind = payload.optString("kind", "")
        if (kind !in setOf("track", "artists", "totals")) return errorJson("неверная карточка")
        val now = System.currentTimeMillis()
        prepared.entries.toList().forEach { (token, upload) ->
            if (now - upload.created > UPLOAD_TTL && prepared.remove(token, upload)) synchronized(upload) { upload.file.delete() }
        }
        if (prepared.size >= 3) return errorJson("слишком много карточек")
        val dir = File(context.cacheDir, "stories")
        if (!dir.isDirectory && !dir.mkdirs()) return errorJson("не удалось создать папку")
        dir.listFiles()?.filter { it.name.startsWith("prepared-") && it.name.endsWith(".part") && now - it.lastModified() > UPLOAD_TTL }
            ?.forEach { it.delete() }
        val token = UUID.randomUUID().toString()
        val file = File(dir, "prepared-$token.part")
        if (!file.createNewFile()) return errorJson("не удалось создать файл")
        prepared[token] = PreparedUpload(file, size, kind, payload.optString("caption", "XLMusic").take(2000), now)
        return JSONObject().put("ok", true).put("token", token).toString()
    }

    fun appendPrepared(payloadJson: String): String {
        val payload = JSONObject(payloadJson)
        val token = payload.optString("token", "")
        val upload = prepared[token] ?: return errorJson("карточка не начата")
        val data = payload.optString("data", "")
        if (data.isEmpty() || data.length > MAX_CHUNK_BASE64) return errorJson("неверный блок")
        val bytes = try { Base64.decode(data, Base64.NO_WRAP) } catch (_: Throwable) { return errorJson("неверный PNG") }
        synchronized(upload) {
            if (prepared[token] !== upload || payload.optInt("index", -1) != upload.next ||
                upload.written + bytes.size > upload.expected) return errorJson("неверный порядок блоков")
            FileOutputStream(upload.file, true).use { it.write(bytes) }
            upload.written += bytes.size
            upload.next += 1
        }
        return JSONObject().put("ok", true).toString()
    }

    fun finishPrepared(context: Context, payloadJson: String): String {
        val token = JSONObject(payloadJson).optString("token", "")
        val upload = prepared.remove(token) ?: return errorJson("карточка не найдена")
        synchronized(upload) {
            if (upload.written != upload.expected || upload.file.length() != upload.expected) {
                upload.file.delete()
                return errorJson("неполный PNG")
            }
            val signature = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
            val actual = ByteArray(8)
            val count = upload.file.inputStream().use { it.read(actual) }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(upload.file.absolutePath, bounds)
            if (count != 8 || !actual.contentEquals(signature) || bounds.outWidth != W || bounds.outHeight != H ||
                bounds.outMimeType != "image/png") {
                upload.file.delete()
                return errorJson("ожидался PNG 1080×1920")
            }
            val file = File(upload.file.parentFile, "xlmusic-${upload.kind}-${System.currentTimeMillis()}-${token.take(8)}.png")
            if (!upload.file.renameTo(file)) {
                upload.file.delete()
                return errorJson("не удалось сохранить карточку")
            }
            return publishPrepared(context, file, upload.caption)
        }
    }

    fun cancelPrepared(payloadJson: String): String {
        val token = JSONObject(payloadJson).optString("token", "")
        prepared.remove(token)?.let { upload -> synchronized(upload) { upload.file.delete() } }
        return JSONObject().put("ok", true).toString()
    }

    private fun publishPrepared(context: Context, file: File, caption: String): String {
        saveToGallery(context, file)
        return try {
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_TEXT, caption)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, "Поделиться карточкой")
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            android.os.Handler(android.os.Looper.getMainLooper()).post { context.startActivity(chooser) }
            JSONObject().put("ok", true).put("path", file.absolutePath).toString()
        } catch (t: Throwable) {
            errorJson(t.message ?: "нет приложения для отправки")
        }
    }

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
        bitmap.recycle()
        return publishPrepared(context, file, payload.optString("caption", "XLMusic"))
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
        val label = payload.optString("label", "MUSIC").uppercase(Locale.ROOT)
        val seconds = payload.optLong("seconds", 0L)

        when (kind) {
            "artists" -> {
                val artists = payload.optJSONArray("artists") ?: JSONArray()
                val covers = ArrayList<Bitmap?>()
                for (i in 0 until minOf(artists.length(), 3)) {
                    covers.add(download(artists.optJSONObject(i)?.optString("art", "") ?: ""))
                }
                drawBackdrop(canvas, covers.firstOrNull(), artists.optJSONObject(0)?.optString("name", "") ?: "XL")
                drawBrand(canvas, label)
                drawArtistsCard(canvas, artists, covers, seconds)
            }
            "totals" -> {
                drawBackdrop(canvas, null, payload.optString("title", "Итоги"))
                drawBrand(canvas, label)
                drawTotalsCard(canvas, payload, seconds)
            }
            else -> {
                val cover = download(payload.optString("art", ""))
                drawBackdrop(canvas, cover, payload.optString("title", "XL"))
                drawBrand(canvas, label)
                drawTrackCard(canvas, cover, payload)
            }
        }

        drawSheen(canvas)
        drawFrame(canvas)
        drawFooter(canvas)
        return bitmap
    }

    /** Фон: обложка, растянутая и «размытая» апскейлом с крошечного размера. */
    private fun drawBackdrop(canvas: Canvas, cover: Bitmap?, seed: String) {
        if (cover != null) {
            try {
                val tiny = Bitmap.createScaledBitmap(cover, 64, 64, true)
                val paint = Paint().apply {
                    isFilterBitmap = true
                    isAntiAlias = true
                }
                canvas.drawBitmap(tiny, null, RectF(0f, 0f, W.toFloat(), H.toFloat()), paint)
            } catch (t: Throwable) {
                // остаётся градиентная подложка
            }
            val scrim = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, 0f, 0f, H.toFloat(),
                    intArrayOf(
                        Color.parseColor("#D60A0806"),
                        Color.parseColor("#E6100B05"),
                        Color.parseColor("#F5070609"),
                    ),
                    floatArrayOf(0f, 0.5f, 1f),
                    Shader.TileMode.CLAMP,
                )
            }
            canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), scrim)
        } else {
            val base = Paint(Paint.ANTI_ALIAS_FLAG)
            val theme = themeFor(seed)
            base.shader = LinearGradient(
                0f, 0f, W.toFloat(), H.toFloat(),
                intArrayOf(Color.parseColor("#07060A"), theme.first, theme.second),
                floatArrayOf(0f, 0.62f, 1f),
                Shader.TileMode.CLAMP,
            )
            canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), base)
            val dim = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#A6080604") }
            canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), dim)
        }

        // Тёплое свечение сверху — фирменный акцент
        val glow = Paint(Paint.ANTI_ALIAS_FLAG)
        glow.shader = RadialGradient(
            W * 0.24f, H * 0.05f, W * 0.9f,
            intArrayOf(Color.parseColor("#59FFD968"), Color.parseColor("#14FFC061"), Color.TRANSPARENT),
            floatArrayOf(0f, 0.45f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), glow)

        // Зерно
        val noise = Paint(Paint.ANTI_ALIAS_FLAG)
        val random = Random(42)
        noise.color = Color.WHITE
        for (i in 0 until 2400) {
            noise.alpha = 4 + random.nextInt(9)
            canvas.drawCircle(
                random.nextFloat() * W,
                random.nextFloat() * H,
                0.8f + random.nextFloat() * 1.4f,
                noise,
            )
        }
    }

    /** Мягкий блик сверху — стеклянная глубина кадра без резких краёв. */
    private fun drawSheen(canvas: Canvas) {
        val sheen = Paint(Paint.ANTI_ALIAS_FLAG)
        sheen.shader = LinearGradient(
            0f, 0f, W * 0.72f, H * 0.58f,
            intArrayOf(Color.parseColor("#12FFFFFF"), Color.parseColor("#05FFFFFF"), Color.TRANSPARENT),
            floatArrayOf(0f, 0.4f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRect(0f, 0f, W.toFloat(), H.toFloat(), sheen)
    }

    /** Тонкая золотая рамка по краю — карточка сразу читается как «фирменная». */
    private fun drawFrame(canvas: Canvas) {
        val inset = 42f
        val rect = RectF(inset, inset, W - inset, H - inset)
        val frame = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
        }
        frame.shader = LinearGradient(
            0f, inset, 0f, H - inset,
            intArrayOf(Color.parseColor("#3DFFD968"), Color.parseColor("#14FFFFFF"), Color.parseColor("#0AFFD968")),
            floatArrayOf(0f, 0.5f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawRoundRect(rect, 46f, 46f, frame)
    }

    private fun drawBrand(canvas: Canvas, label: String) {
        val brand = textPaint(44f, INK, bold = true)
        canvas.drawText("XLMusic", PAD, PAD + 30f, brand)

        val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        val width = brand.measureText("XLMusic")
        canvas.drawCircle(PAD + width + 14f, PAD + 16f, 7f, dot)

        val tag = textPaint(30f, GOLD, bold = true).apply {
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

        val caption = textPaint(32f, MUTED)
        canvas.drawText("Слушаю в XLMusic", PAD, H - 132f, caption)

        val stamp = SimpleDateFormat("d MMMM yyyy", Locale("ru")).format(Date())
        val date = textPaint(32f, MUTED).apply { textAlign = Paint.Align.RIGHT }
        canvas.drawText(stamp, W - PAD, H - 132f, date)

        val gold = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        canvas.drawCircle(PAD + 7f, H - 84f, 6f, gold)
        val hint = textPaint(27f, Color.parseColor("#8A8271"))
        canvas.drawText("реальные секунды прослушивания", PAD + 24f, H - 73f, hint)
    }

    private fun drawTrackCard(canvas: Canvas, cover: Bitmap?, payload: JSONObject) {
        val title = payload.optString("title", "").ifBlank { "Без названия" }
        val artist = payload.optString("artist", "")
        val seconds = payload.optLong("seconds", 0L)
        val plays = payload.optInt("plays", 0)
        val seed = title

        val titlePaint = textPaint(84f, INK, bold = true).apply { letterSpacing = -0.02f }
        val artistPaint = textPaint(46f, Color.parseColor("#D9C79A"))
        val lines = wrapText(title, titlePaint, W - PAD * 2, 2)

        // Нижний блок прижат к низу: название → исполнитель → линия → время → подпись.
        val lh = 98f
        val titleH = lines.size * lh
        val artistBlock = if (artist.isNotBlank()) 58f else 0f
        val used = titleH + 26f + artistBlock + 22f + 132f + 62f + 16f
        var cursor = H - 250f - used

        for (line in lines) {
            cursor += lh * 0.72f
            canvas.drawText(line, PAD, cursor, titlePaint)
            cursor += lh * 0.28f
        }

        cursor += 26f
        if (artist.isNotBlank()) {
            cursor += 38f
            canvas.drawText(ellipsize(artist, artistPaint, W - PAD * 2), PAD, cursor, artistPaint)
            cursor += 20f
        }

        // Линия-разделитель с золотым акцентом
        cursor += 22f
        val divider = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeWidth = 1.6f }
        divider.shader = LinearGradient(
            PAD, 0f, W - PAD, 0f,
            intArrayOf(Color.parseColor("#66FFD968"), Color.parseColor("#1AFFFFFF"), Color.parseColor("#0DFFFFFF")),
            floatArrayOf(0f, 0.4f, 1f),
            Shader.TileMode.CLAMP,
        )
        canvas.drawLine(PAD, cursor, W - PAD, cursor, divider)

        // Главная цифра — реально прослушанное время; кегль подгоняется под ширину
        cursor += 132f
        val timeText = humanSeconds(seconds)
        val big = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 140f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.035f
        }
        var timeSize = 140f
        while (timeSize > 86f && big.measureText(timeText) > W - PAD * 2) {
            timeSize -= 4f
            big.textSize = timeSize
        }
        big.shader = LinearGradient(
            0f, cursor - timeSize * 0.84f, 0f, cursor + 14f,
            Color.parseColor("#FFFDF4"), GOLD,
            Shader.TileMode.CLAMP,
        )
        canvas.drawText(timeText, PAD, cursor, big)

        // Подпись-пилюля под временем
        cursor += 62f
        val captionText = if (plays > 0) "прослушано · $plays ${plural(plays)}" else "прослушано"
        val captionPaint = textPaint(31f, Color.parseColor("#E8DCC0")).apply { letterSpacing = 0.02f }
        val textWidth = captionPaint.measureText(captionText)
        val pill = RectF(PAD, cursor - 40f, PAD + textWidth + 60f, cursor + 16f)
        val pillFill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#1FFFFFFF")
            style = Paint.Style.FILL
        }
        canvas.drawRoundRect(pill, pill.height() / 2f, pill.height() / 2f, pillFill)
        val pillStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#3DFFD968")
            style = Paint.Style.STROKE
            strokeWidth = 1.6f
        }
        canvas.drawRoundRect(pill, pill.height() / 2f, pill.height() / 2f, pillStroke)
        val pillDot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        canvas.drawCircle(pill.left + 28f, pill.centerY(), 6f, pillDot)
        canvas.drawText(captionText, pill.left + 44f, pill.centerY() + 11f, captionPaint)

        // Обложка занимает всё свободное место между шапкой и блоком текста
        val areaTop = 250f
        val areaBottom = (H - 250f - used) - 120f
        val areaHeight = (areaBottom - areaTop).coerceAtLeast(440f)
        val size = minOf(720f, areaHeight)
        val coverTop = areaTop + (areaHeight - size) / 2f
        val coverLeft = (W - size) / 2f
        val coverRect = RectF(coverLeft, coverTop, coverLeft + size, coverTop + size)
        drawCover(canvas, cover, coverRect, 36f, seed, artist)
    }

    private fun drawArtistsCard(canvas: Canvas, artists: JSONArray, covers: List<Bitmap?>, seconds: Long) {
        val heading = textPaint(76f, INK, bold = true).apply { letterSpacing = -0.02f }
        canvas.drawText("Топ артистов", PAD, 352f, heading)

        val sub = textPaint(34f, MUTED)
        canvas.drawText(humanSeconds(seconds), PAD, 412f, sub)

        var top = 500f
        for (i in 0 until minOf(artists.length(), 3)) {
            val item = artists.optJSONObject(i) ?: continue
            val name = item.optString("name", "—")
            val rect = RectF(PAD, top, PAD + 220f, top + 220f)
            drawCover(canvas, covers.getOrNull(i), rect, 28f, name, "")

            val rankPaint = textPaint(38f, Color.parseColor("#80FFFFFF"), bold = true)
            canvas.drawText("0${i + 1}", PAD + 6f, top - 20f, rankPaint)

            val namePaint = textPaint(52f, INK, bold = true)
            canvas.drawText(ellipsize(name, namePaint, W - PAD * 2 - 270f), PAD + 262f, top + 104f, namePaint)

            val timePaint = textPaint(38f, GOLD, bold = true)
            canvas.drawText(humanSeconds(item.optLong("seconds", 0L)), PAD + 262f, top + 162f, timePaint)

            val plays = item.optInt("plays", 0)
            if (plays > 0) {
                val playsPaint = textPaint(28f, MUTED)
                canvas.drawText("$plays ${plural(plays)}", PAD + 262f, top + 204f, playsPaint)
            }

            if (i < minOf(artists.length(), 3) - 1) {
                val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.parseColor("#1FFFFFFF")
                    strokeWidth = 1.4f
                }
                canvas.drawLine(PAD, top + 256f, W - PAD, top + 256f, line)
            }
            top += 292f
        }

        // Итог периода — крупной цифрой под списком
        val totalLabel = textPaint(32f, MUTED).apply { letterSpacing = 0.12f }
        canvas.drawText("ВСЕГО ЗА ПЕРИОД", PAD, top + 40f, totalLabel)
        val total = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 116f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.03f
            shader = LinearGradient(
                0f, top + 60f, 0f, top + 190f,
                Color.parseColor("#FFFDF4"), GOLD,
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawText(humanSeconds(seconds), PAD, top + 170f, total)
    }

    private fun drawTotalsCard(canvas: Canvas, payload: JSONObject, seconds: Long) {
        val label = textPaint(34f, MUTED).apply { letterSpacing = 0.14f }
        canvas.drawText("ПРОСЛУШАНО ВСЕГО", PAD, 372f, label)

        val big = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 164f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.04f
            shader = LinearGradient(
                0f, 410f, 0f, 590f,
                Color.parseColor("#FFFDF4"), GOLD,
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawText(humanSeconds(seconds), PAD, 552f, big)

        val note = textPaint(33f, MUTED)
        canvas.drawText("реального звука, не сумма длительностей", PAD, 606f, note)

        val rows = listOf(
            "сегодня" to payload.optLong("today", 0L),
            "за неделю" to payload.optLong("week", 0L),
            "за месяц" to payload.optLong("month", 0L),
        )
        var top = 800f
        val keyPaint = textPaint(40f, Color.parseColor("#C6BAA0"))
        val valuePaint = textPaint(56f, INK, bold = true).apply { textAlign = Paint.Align.RIGHT }
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#22FFFFFF")
            strokeWidth = 1.5f
        }
        for ((key, value) in rows) {
            canvas.drawText(key, PAD, top, keyPaint)
            canvas.drawText(humanSeconds(value), W - PAD, top, valuePaint)
            canvas.drawLine(PAD, top + 46f, W - PAD, top + 46f, line)
            top += 140f
        }

        // Три показателя столбиками — чтобы карточка не была пустой
        val trackCount = payload.optInt("tracks", 0)
        val stats = listOf(
            "треков" to trackCount.toString(),
            "за день" to humanSeconds(payload.optLong("today", 0L)),
            "за месяц" to humanSeconds(payload.optLong("month", 0L)),
        )
        val cardTop = top + 40f
        val cardWidth = (W - PAD * 2 - 36f) / 3f
        for ((index, stat) in stats.withIndex()) {
            val left = PAD + index * (cardWidth + 18f)
            val rect = RectF(left, cardTop, left + cardWidth, cardTop + 210f)
            val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                color = Color.parseColor("#14FFFFFF")
            }
            canvas.drawRoundRect(rect, 26f, 26f, fill)
            val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 1.4f
                color = Color.parseColor("#24FFFFFF")
            }
            canvas.drawRoundRect(rect, 26f, 26f, stroke)

            val value = textPaint(44f, INK, bold = true)
            canvas.drawText(stat.second, left + 24f, cardTop + 106f, value)
            val key = textPaint(26f, MUTED)
            canvas.drawText(stat.first, left + 24f, cardTop + 156f, key)
        }

        val gold = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = GOLD }
        canvas.drawCircle(PAD + 7f, cardTop + 268f, 6f, gold)
        val hint = textPaint(29f, Color.parseColor("#B9AE95"))
        canvas.drawText("секунды считает плеер на телефоне", PAD + 24f, cardTop + 278f, hint)
    }

    // ------------------------------------------------------------------ детали

    private fun drawCover(canvas: Canvas, bitmap: Bitmap?, rect: RectF, radius: Float, seed: String, artist: String) {
        val path = Path().apply { addRoundRect(rect, radius, radius, Path.Direction.CW) }

        val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#66000000")
            setShadowLayer(64f, 0f, 30f, Color.parseColor("#A6000000"))
        }
        canvas.drawPath(path, shadow)

        canvas.save()
        canvas.clipPath(path)

        if (bitmap != null) {
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { isFilterBitmap = true }
            paint.shader = BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
            val scale = maxOf(rect.width() / bitmap.width, rect.height() / bitmap.height)
            val dx = rect.left - (bitmap.width * scale - rect.width()) / 2f
            val dy = rect.top - (bitmap.height * scale - rect.height()) / 2f
            val matrix = Matrix().apply {
                setScale(scale, scale)
                postTranslate(dx, dy)
            }
            paint.shader?.setLocalMatrix(matrix)
            canvas.drawPath(path, paint)
        } else {
            // Нарисованная обложка: тот же дуотон, свет, винильные дорожки и монограмма.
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
                    rect.left + rect.width() * 0.24f, rect.top + rect.height() * 0.12f, rect.width() * 0.85f,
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
            val step = rect.width() / 19f
            for (i in 1..18) {
                canvas.drawCircle(rect.centerX(), rect.centerY(), step * i, rings)
            }

            val mark = textPaint(rect.width() * 0.24f, Color.parseColor("#F2FFF8E8"), bold = true).apply {
                textAlign = Paint.Align.CENTER
                letterSpacing = 0.04f
                setShadowLayer(20f, 0f, 8f, Color.parseColor("#66000000"))
            }
            canvas.drawText(monogram(seed, artist), rect.centerX(), rect.centerY() + mark.textSize * 0.34f, mark)
        }

        canvas.restore()

        // Тонкая светлая обводка — стеклянный край
        val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
            color = Color.parseColor("#38FFFFFF")
        }
        canvas.drawPath(path, edge)
    }

    private fun themeFor(seed: String): Pair<Int, Int> {
        return when (seedHash(seed) % 6) {
            0 -> Color.parseColor("#0E0A02") to Color.parseColor("#F5C73C")
            1 -> Color.parseColor("#080808") to Color.parseColor("#C9A227")
            2 -> Color.parseColor("#140D05") to Color.parseColor("#FFD968")
            3 -> Color.parseColor("#0A1012") to Color.parseColor("#9FC2B7")
            4 -> Color.parseColor("#190D04") to Color.parseColor("#FFC061")
            else -> Color.parseColor("#0C0F05") to Color.parseColor("#DFE77E")
        }
    }

    private fun seedHash(seed: String): Int {
        var hash = 0
        for (char in seed) hash = (hash * 31 + char.code) % 99731
        return hash
    }

    private fun monogram(seed: String, artist: String): String {
        val words = seed.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val letters = words.take(2).mapNotNull { it.firstOrNull()?.uppercaseChar() }
        if (letters.size >= 2) return letters.joinToString("")
        val first = letters.firstOrNull() ?: 'X'
        val second = artist.trim().firstOrNull()?.uppercaseChar() ?: 'L'
        return "$first$second"
    }

    private fun download(url: String): Bitmap? {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return null
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 4_000
                readTimeout = 5_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", BROWSER_USER_AGENT)
                setRequestProperty("Accept", "image/*")
                if (url.contains("sefon.pro")) setRequestProperty("Referer", "https://sefon.pro/")
            }
            if (connection.responseCode !in 200..299 || connection.contentLength > 6_000_000) return null
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(16 * 1024)
            connection.inputStream.use { stream ->
                var total = 0
                while (true) {
                    val read = stream.read(buffer)
                    if (read <= 0) break
                    total += read
                    if (total > 6_000_000) return null
                    out.write(buffer, 0, read)
                }
            }
            val bytes = out.toByteArray()
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 900) sample *= 2
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        } catch (_: Throwable) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    private fun textPaint(size: Float, color: Int, bold: Boolean = false): Paint {
        return Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = size
            this.color = color
            typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
        }
    }

    private fun wrapText(text: String, paint: Paint, maxWidth: Float, maxLines: Int): List<String> {
        val words = text.split(" ")
        val lines = ArrayList<String>()
        var line = ""
        for (word in words) {
            val candidate = if (line.isEmpty()) word else "$line $word"
            if (paint.measureText(candidate) <= maxWidth) {
                line = candidate
                continue
            }
            if (line.isNotEmpty()) {
                lines.add(line)
                if (lines.size == maxLines) {
                    lines[maxLines - 1] = ellipsize("${lines[maxLines - 1]} $word", paint, maxWidth)
                    return lines
                }
            }
            line = word
        }
        if (line.isNotEmpty()) lines.add(ellipsize(line, paint, maxWidth))
        return if (lines.isEmpty()) listOf("Без названия") else lines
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
        return if (mod100 in 11..14 || mod10 == 1) "раз" else if (mod10 in 2..4) "раза" else "раз"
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
