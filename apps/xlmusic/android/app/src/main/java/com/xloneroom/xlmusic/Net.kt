package com.xloneroom.xlmusic

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.zip.GZIPInputStream

/**
 * Открытый поиск треков: Audius (полные треки), Internet Archive (публичное
 * аудио), iTunes (превью 30 c). Запросы идут из нативной части, поэтому CORS
 * не мешает, а в WebView попадает уже нормализованный JSON.
 */
object Net {

    private const val USER_AGENT = "XLMusic/1.0 (Android; Rust core)"

    @Volatile
    private var audiusHost: String? = null

    fun httpGet(url: String): String {
        return try {
            val body = fetch(url)
            JSONObject().put("ok", true).put("body", body).toString()
        } catch (t: Throwable) {
            JSONObject()
                .put("ok", false)
                .put("error", t.message ?: t.toString())
                .toString()
        }
    }

    /**
     * Открытый поиск: все источники опрашиваются параллельно, каждый присылает
     * свой статус (сколько нашёл, за сколько миллисекунд, что сломалось).
     * Интерфейс показывает это как живые индикаторы у источников.
     */
    fun search(query: String, sourcesRaw: String): String {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            return JSONObject()
                .put("ok", true)
                .put("items", JSONArray())
                .put("stats", JSONArray())
                .toString()
        }
        val requested = sourcesRaw.split(',')
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("audius", "archive", "itunes", "deezer") }
        val known = listOf("audius", "archive", "itunes", "deezer")
        val sources = requested.filter { known.contains(it) }.ifEmpty { known }

        val executor = Executors.newFixedThreadPool(sources.size.coerceAtLeast(1))
        val tasks = sources.map { id ->
            Callable {
                val startedAt = System.currentTimeMillis()
                try {
                    val list = attempt(2) {
                        when (id) {
                            "audius" -> audiusSearch(trimmed)
                            "itunes" -> itunesSearch(trimmed)
                            "archive" -> archiveSearch(trimmed)
                            "deezer" -> deezerSearch(trimmed)
                            else -> emptyList()
                        }
                    }
                    SourceResult(id, list, null, System.currentTimeMillis() - startedAt)
                } catch (t: Throwable) {
                    SourceResult(id, emptyList(), t.message ?: t.toString(), System.currentTimeMillis() - startedAt)
                }
            }
        }

        val items = JSONArray()
        val stats = JSONArray()
        val errors = JSONArray()
        try {
            executor.invokeAll(tasks).forEach { future ->
                val result = try {
                    future.get()
                } catch (t: Throwable) {
                    SourceResult("unknown", emptyList(), t.message ?: "failed", 0)
                }
                result.items.forEach { items.put(it) }
                val stat = JSONObject()
                    .put("id", result.id)
                    .put("ok", result.error == null)
                    .put("count", result.items.size)
                    .put("ms", result.ms)
                if (result.error != null) {
                    stat.put("error", result.error)
                    errors.put("${result.id}: ${result.error}")
                }
                stats.put(stat)
            }
        } finally {
            executor.shutdown()
        }

        return JSONObject()
            .put("ok", true)
            .put("items", items)
            .put("stats", stats)
            .put("errors", errors)
            .toString()
    }

    /** Одна повторная попытка: мобильная сеть часто отдаёт ошибку «на секунду». */
    private fun <T> attempt(times: Int, block: () -> T): T {
        var lastError: Throwable? = null
        for (index in 0 until times) {
            try {
                return block()
            } catch (t: Throwable) {
                lastError = t
                if (index < times - 1) {
                    try {
                        Thread.sleep(350)
                    } catch (ignored: InterruptedException) {
                        Thread.currentThread().interrupt()
                    }
                }
            }
        }
        throw lastError ?: IllegalStateException("empty attempt")
    }

    private class SourceResult(
        val id: String,
        val items: List<JSONObject>,
        val error: String?,
        val ms: Long,
    )

    /** Подбирает прямой аудио-URL для трека, если его не было в результатах поиска. */
    fun resolveStream(trackJson: String): String {
        return try {
            val track = JSONObject(trackJson)
            val existing = track.optString("streamUrl", "")
            if (existing.isNotEmpty()) {
                return JSONObject().put("ok", true).put("url", existing).toString()
            }
            val source = track.optString("source", "")
            val sourceId = track.optString("sourceId", "")
            val url = when (source) {
                "archive" -> archiveStreamUrl(sourceId)
                "audius" -> {
                    val host = audiusHost() ?: ""
                    if (host.isEmpty()) "" else "$host/v1/tracks/$sourceId/stream?app_name=XLMusic"
                }
                else -> ""
            }
            JSONObject().put("ok", url.isNotEmpty()).put("url", url).toString()
        } catch (t: Throwable) {
            JSONObject().put("ok", false).put("error", t.message ?: "resolve failed").toString()
        }
    }

    // ------------------------------------------------------------- Audius

    private fun audiusHost(): String? {
        val cached = audiusHost
        if (!cached.isNullOrEmpty()) return cached
        return try {
            val payload = JSONObject(fetch("https://api.audius.co"))
            val hosts = payload.optJSONArray("data")
            val host = if (hosts != null && hosts.length() > 0) hosts.getString(0) else ""
            if (host.isNotEmpty()) {
                audiusHost = host
                host
            } else {
                null
            }
        } catch (t: Throwable) {
            null
        }
    }

    /**
     * Поиск в Audius с обходом узлов: если текущий discovery-узел лёг или
     * отвечает ошибкой, пробуем следующий — из-за одного узла открытый поиск
     * не должен «терять интернет».
     */
    private fun audiusSearch(query: String): List<JSONObject> {
        val candidates = LinkedHashSet<String>()
        audiusHost()?.let { candidates.add(it) }
        candidates.add("https://discoveryprovider.audius.co")
        candidates.add("https://api.audius.co/v1")
        var lastError: Throwable? = null
        for (host in candidates) {
            try {
                val url = "$host/v1/tracks/search?query=${URLEncoder.encode(query, "UTF-8")}" +
                    "&app_name=XLMusic&limit=25"
                val payload = JSONObject(fetch(url))
                audiusHost = host
                val data = payload.optJSONArray("data") ?: return emptyList()
                return mapAudius(data, host)
            } catch (t: Throwable) {
                lastError = t
                audiusHost = null
            }
        }
        throw lastError ?: IllegalStateException("Audius недоступен")
    }

    private fun mapAudius(data: org.json.JSONArray, host: String): List<JSONObject> {
        val out = ArrayList<JSONObject>(data.length())
        for (i in 0 until data.length()) {
            val raw = data.optJSONObject(i) ?: continue
            val track = JSONObject()
            val id = raw.optString("id", "")
            if (id.isEmpty()) continue
            val artwork = raw.optJSONObject("artwork")
            val artworkUrl = artwork?.optString("480x480", "")?.takeIf { it.isNotEmpty() }
                ?: artwork?.optString("150x150", "") ?: ""
            val user = raw.optJSONObject("user")
            track.put("id", "audius:$id")
            track.put("source", "audius")
            track.put("sourceId", id)
            track.put("title", raw.optString("title", "Без названия"))
            track.put("artist", user?.optString("name", "") ?: "Audius")
            track.put("album", "")
            track.put(
                "durationMs",
                Math.round((raw.optDouble("duration", 0.0)) * 1000.0)
            )
            track.put("artworkUrl", artworkUrl)
            track.put("streamUrl", "$host/v1/tracks/$id/stream?app_name=XLMusic")
            track.put("preview", false)
            track.put("year", 0)
            track.put("genre", raw.optString("genre", ""))
            track.put("addedAt", 0)
            track.put("playCount", raw.optInt("play_count", 0))
            out.add(track)
        }
        return out
    }

    // ------------------------------------------------------------- iTunes

    private fun itunesSearch(query: String): List<JSONObject> {
        val url = "https://itunes.apple.com/search?term=${URLEncoder.encode(query, "UTF-8")}" +
            "&media=music&entity=song&limit=25"
        val payload = JSONObject(fetch(url))
        val results = payload.optJSONArray("results") ?: return emptyList()
        val out = ArrayList<JSONObject>(results.length())
        for (i in 0 until results.length()) {
            val raw = results.optJSONObject(i) ?: continue
            val preview = raw.optString("previewUrl", "")
            if (preview.isEmpty()) continue
            val artwork = raw.optString("artworkUrl100", "").replace("100x100", "400x400")
            val track = JSONObject()
            track.put("id", "itunes:${raw.optString("trackId", "")}")
            track.put("source", "itunes")
            track.put("sourceId", raw.optString("trackId", ""))
            track.put("title", raw.optString("trackName", ""))
            track.put("artist", raw.optString("artistName", ""))
            track.put("album", raw.optString("collectionName", ""))
            track.put("durationMs", raw.optInt("trackTimeMillis", 30000))
            track.put("artworkUrl", artwork)
            track.put("streamUrl", preview)
            track.put("preview", true)
            track.put("year", 0)
            track.put("genre", raw.optString("primaryGenreName", ""))
            track.put("addedAt", 0)
            track.put("playCount", 0)
            out.add(track)
        }
        return out
    }

    // ------------------------------------------------------------- Deezer

    private fun deezerSearch(query: String): List<JSONObject> {
        val url = "https://api.deezer.com/search?q=${URLEncoder.encode(query, "UTF-8")}&limit=25"
        val payload = JSONObject(fetch(url))
        val data = payload.optJSONArray("data") ?: return emptyList()
        val out = ArrayList<JSONObject>(data.length())
        for (i in 0 until data.length()) {
            val raw = data.optJSONObject(i) ?: continue
            val preview = raw.optString("preview", "")
            if (preview.isEmpty()) continue
            val album = raw.optJSONObject("album")
            val artist = raw.optJSONObject("artist")
            val track = JSONObject()
            track.put("id", "deezer:${raw.optString("id", "")}")
            track.put("source", "deezer")
            track.put("sourceId", raw.optString("id", ""))
            track.put("title", raw.optString("title", ""))
            track.put("artist", artist?.optString("name", "") ?: "")
            track.put("album", album?.optString("title", "") ?: "")
            track.put("durationMs", Math.round(raw.optDouble("duration", 0.0) * 1000.0))
            track.put(
                "artworkUrl",
                album?.optString("cover_medium", "")?.takeIf { it.isNotEmpty() }
                    ?: album?.optString("cover_big", "") ?: ""
            )
            track.put("streamUrl", preview)
            track.put("preview", true)
            track.put("year", 0)
            track.put("genre", "")
            track.put("addedAt", 0)
            track.put("playCount", 0)
            out.add(track)
        }
        return out
    }

    // ------------------------------------------------------------ Archive

    private fun archiveSearch(query: String): List<JSONObject> {
        val q = URLEncoder.encode("$query AND mediatype:(audio)", "UTF-8")
        val url = "https://archive.org/advancedsearch.php?q=$q" +
            "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=year" +
            "&rows=15&page=1&output=json"
        val payload = JSONObject(fetch(url))
        val docs = payload.optJSONObject("response")?.optJSONArray("docs") ?: return emptyList()
        val out = ArrayList<JSONObject>(docs.length())
        for (i in 0 until docs.length()) {
            val raw = docs.optJSONObject(i) ?: continue
            val identifier = raw.optString("identifier", "")
            if (identifier.isEmpty()) continue
            val creator = when (val value = raw.opt("creator")) {
                is JSONArray -> (0 until value.length()).joinToString(", ") { value.optString(it) }
                else -> raw.optString("creator", "Internet Archive")
            }
            val track = JSONObject()
            track.put("id", "archive:$identifier")
            track.put("source", "archive")
            track.put("sourceId", identifier)
            track.put("title", raw.optString("title", identifier))
            track.put("artist", creator)
            track.put("album", "")
            track.put("durationMs", 0)
            track.put("artworkUrl", "https://archive.org/services/img/$identifier")
            track.put("streamUrl", "")
            track.put("preview", false)
            track.put("year", raw.optInt("year", 0))
            track.put("genre", "")
            track.put("addedAt", 0)
            track.put("playCount", 0)
            out.add(track)
        }
        return out
    }

    private fun archiveStreamUrl(identifier: String): String {
        if (identifier.isEmpty()) return ""
        val payload = JSONObject(fetch("https://archive.org/metadata/$identifier"))
        val files = payload.optJSONArray("files") ?: return ""
        for (i in 0 until files.length()) {
            val file = files.optJSONObject(i) ?: continue
            val name = file.optString("name", "")
            if (!name.lowercase().endsWith(".mp3")) continue
            if (name.startsWith("._")) continue
            return "https://archive.org/download/$identifier/${Uri.encode(name)}"
        }
        return ""
    }

    // --------------------------------------------------------------- HTTP

    private fun fetch(url: String): String {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8_000
            readTimeout = 14_000
            instanceFollowRedirects = true
            requestMethod = "GET"
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/json, text/plain, */*")
        }
        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code для $url")
            }
            val encoding = connection.contentEncoding ?: ""
            val raw = connection.inputStream
            val stream = if (encoding.contains("gzip", ignoreCase = true)) GZIPInputStream(raw) else raw
            val reader = BufferedReader(InputStreamReader(stream, Charsets.UTF_8))
            val builder = StringBuilder()
            val buffer = CharArray(8192)
            while (true) {
                val read = reader.read(buffer)
                if (read <= 0) break
                builder.append(buffer, 0, read)
                if (builder.length > 4_000_000) break
            }
            reader.close()
            return builder.toString()
        } finally {
            connection.disconnect()
        }
    }
}
