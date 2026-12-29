package com.xloneroom.xlmusic

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import com.googlecode.tesseract.android.TessBaseAPI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Распознавание текста со скриншота — целиком на телефоне.
 *
 * Модели (русская и английская) лежат в assets/tessdata и при первом запуске
 * копируются в приватную папку приложения: Tesseract читает данные только
 * оттуда. Движок поднимается один раз и переиспользуется, а распознавание
 * идёт в фоновом потоке моста — интерфейс не подвисает.
 *
 * Наружу отдаём не просто текст, а строки с рамками (координаты нормализованы
 * к 0…1), чтобы JS мог собрать из них пары «исполнитель — трек» по геометрии
 * строки, а не по порядку слов.
 */
object Ocr {

    private const val LANGS = "rus+eng"

    @Volatile
    private var engine: TessBaseAPI? = null

    fun recognize(context: Context, payloadJson: String): String {
        val payload = try {
            JSONObject(payloadJson)
        } catch (t: Throwable) {
            return error("плохой запрос")
        }
        val uri = payload.optString("uri")
        if (uri.isEmpty()) return error("картинка не выбрана")

        val bitmap = decode(context, uri) ?: return error("не удалось открыть картинку")
        val api = try {
            ensure(context)
        } catch (t: Throwable) {
            bitmap.recycle()
            return error(t.message ?: "распознавание недоступно")
        }

        var prepared: Bitmap? = null
        return try {
            synchronized(api) {
                val image = downscale(bitmap, 2400)
                prepared = image
                api.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO)
                api.setImage(image)
                val width = image.width.toFloat().coerceAtLeast(1f)
                val height = image.height.toFloat().coerceAtLeast(1f)
                val lines = JSONArray()
                val iterator = api.resultIterator
                if (iterator != null) {
                    do {
                        val text = iterator.getUTF8Text(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE)?.trim().orEmpty()
                        val box = iterator.getBoundingRect(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE)
                        if (text.isNotEmpty() && box != null) {
                            lines.put(
                                JSONObject()
                                    .put("text", text)
                                    .put("x", (box.left / width).toDouble())
                                    .put("y", (box.top / height).toDouble())
                                    .put("w", (box.width() / width).toDouble())
                                    .put("h", (box.height() / height).toDouble()),
                            )
                        }
                    } while (iterator.next(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE))
                }
                api.clear()
                JSONObject()
                    .put("ok", true)
                    .put("lines", lines)
                    .put("count", lines.length())
                    .toString()
            }
        } catch (t: Throwable) {
            error(t.message ?: "не удалось прочитать текст")
        } finally {
            prepared?.takeIf { it !== bitmap }?.recycle()
            bitmap.recycle()
        }
    }

    /** Освобождает нативную память — вызывается при закрытии экрана приложения. */
    fun release() {
        synchronized(this) {
            engine?.recycle()
            engine = null
        }
    }

    private fun error(message: String): String =
        JSONObject().put("ok", false).put("error", message).toString()

    private fun ensure(context: Context): TessBaseAPI {
        engine?.let { return it }
        synchronized(this) {
            engine?.let { return it }
            val root = File(context.filesDir, "tesseract")
            val data = File(root, "tessdata")
            if (!data.isDirectory && !data.mkdirs()) {
                throw IllegalStateException("нет доступа к папке моделей")
            }
            copyAsset(context, data, "rus")
            copyAsset(context, data, "eng")

            val api = TessBaseAPI()
            if (!api.init(root.absolutePath, LANGS)) {
                api.recycle()
                throw IllegalStateException("движок не инициализировался")
            }
            engine = api
            return api
        }
    }

    private fun copyAsset(context: Context, data: File, lang: String) {
        val target = File(data, "$lang.traineddata")
        if (target.isFile && target.length() > 0) return
        val temp = File.createTempFile(lang, ".tmp", data)
        try {
            context.assets.open("tessdata/$lang.traineddata").use { input ->
                FileOutputStream(temp).use { output -> input.copyTo(output) }
            }
            if (temp.length() == 0L || !temp.renameTo(target)) {
                throw IllegalStateException("не удалось установить модель $lang")
            }
        } finally {
            if (temp.exists()) temp.delete()
        }
    }

    /** Длинные скриншоты ужимаем: OCR читает крупный UI-текст и так. */
    private fun downscale(bitmap: Bitmap, maxSide: Int): Bitmap {
        val longest = maxOf(bitmap.width, bitmap.height)
        if (longest <= maxSide) return bitmap
        val ratio = maxSide.toFloat() / longest
        return Bitmap.createScaledBitmap(
            bitmap,
            (bitmap.width * ratio).toInt().coerceAtLeast(1),
            (bitmap.height * ratio).toInt().coerceAtLeast(1),
            true,
        )
    }

    private fun decode(context: Context, uriString: String): Bitmap? {
        return try {
            val uri = Uri.parse(uriString)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, bounds)
            }
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= 1600) sample *= 2
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            val bitmap = context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, options)
            } ?: return null
            applyExif(context, uri, bitmap)
        } catch (t: Throwable) {
            null
        }
    }

    /** Скриншоты обычно без поворота, но фото экрана бывает боком. */
    private fun applyExif(context: Context, uri: Uri, bitmap: Bitmap): Bitmap {
        return try {
            val stream = context.contentResolver.openInputStream(uri) ?: return bitmap
            val rotation = stream.use { input ->
                val exif = androidx.exifinterface.media.ExifInterface(input)
                when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
                    6 -> 90f
                    3 -> 180f
                    8 -> 270f
                    else -> 0f
                }
            }
            if (rotation == 0f) bitmap
            else Bitmap.createBitmap(
                bitmap,
                0,
                0,
                bitmap.width,
                bitmap.height,
                Matrix().apply { postRotate(rotation) },
                true,
            )
        } catch (t: Throwable) {
            bitmap
        }
    }
}
