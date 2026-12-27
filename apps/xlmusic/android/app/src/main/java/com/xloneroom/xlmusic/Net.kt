package com.xloneroom.xlmusic

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.security.MessageDigest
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

    /** Контекст приложения: нужен, чтобы прочитать сохранённые ключи сервисов. */
    @Volatile
    private var appContext: Context? = null

    fun attach(context: Context) {
        appContext = context.applicationContext
        // Куки-сессия: SeFon (за фильтром) и SoundCloud ожидают, что клиент их
        // сохраняет и возвращает, как браузер.
        if (java.net.CookieHandler.getDefault() == null) {
            java.net.CookieHandler.setDefault(
                java.net.CookieManager().apply { setCookiePolicy(java.net.CookiePolicy.ACCEPT_ORIGINAL_SERVER) }
            )
        }
        // client_id SoundCloud тянется из нескольких мегабайт JS: лучше один раз
        // прогреть его в фоне на старте, чем ждать в первом поиске.
        Thread {
            try {
                soundcloudClientId()
            } catch (t: Throwable) {
                // сеть недоступна — догрузим при первом поиске
            }
        }.apply { isDaemon = true }.start()
    }

    /** Токен Яндекс Музыки из настроек (если пользователь его ввёл). */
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

    /** POST нужен для OAuth Spotify: токен выдаётся только обменом ключей. */
    fun httpPost(url: String, body: String, headersJson: String): String {
        return try {
            val response = request(
                url = url,
                method = "POST",
                headers = parseHeaders(headersJson),
                body = body,
            )
            JSONObject().put("ok", true).put("body", response).toString()
        } catch (t: Throwable) {
            JSONObject()
                .put("ok", false)
                .put("error", t.message ?: t.toString())
                .toString()
        }
    }

    private fun parseHeaders(json: String): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        if (json.isBlank()) return out
        try {
            val obj = JSONObject(json)
            obj.keys().forEach { key -> out[key] = obj.optString(key, "") }
        } catch (_: Throwable) {
            // кривые заголовки — работаем с дефолтными
        }
        return out
    }

    /**
     * Открытый поиск: все источники опрашиваются параллельно, каждый присылает
     * свой статус (сколько нашёл, за сколько миллисекунд, что сломалось).
     * Интерфейс показывает это как живые индикаторы у источников.
     */
    fun search(query: String, sourcesRaw: String): String = search(query, sourcesRaw, "{}")

    fun search(query: String, sourcesRaw: String, secretsJson: String): String {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            return JSONObject()
                .put("ok", true)
                .put("items", JSONArray())
                .put("stats", JSONArray())
                .toString()
        }
        val secrets = try {
            JSONObject(secretsJson)
        } catch (t: Throwable) {
            JSONObject()
        }
        val requested = sourcesRaw.split(',')
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("soundcloud", "sefon") }
        // Яндекс Музыка, VK, Spotify, а также превью-каталоги (iTunes, Deezer)
        // удалены из приложения: играют только полные треки.
        val known = listOf("soundcloud", "sefon")
        val sources = requested.filter { known.contains(it) }.ifEmpty { listOf("soundcloud", "sefon") }

        val executor = Executors.newFixedThreadPool(sources.size.coerceAtLeast(1))
        val tasks = sources.map { id ->
            Callable {
                val startedAt = System.currentTimeMillis()
                try {
                    val list = attempt(2) { runSource(id, trimmed, secrets) }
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

    /** Прямой поток: ссылка + признак «это только 30 секунд превью». */
    private data class ResolvedStream(val url: String, val preview: Boolean)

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
            val cacheKey = "$source:$sourceId"
            val hit = if (source == "soundcloud" || source == "sefon") cachedStream(cacheKey) else null
            if (hit != null) {
                return JSONObject()
                    .put("ok", true)
                    .put("url", hit.url)
                    .put("preview", hit.preview)
                    .put("cached", true)
                    .toString()
            }
            var stream = when (source) {
                "archive" -> ResolvedStream(archiveStreamUrl(sourceId), false)
                "audius" -> {
                    val host = audiusHost() ?: ""
                    val url = if (host.isEmpty()) "" else "$host/v1/tracks/$sourceId/stream?app_name=XLMusic"
                    ResolvedStream(url, false)
                }
                // SoundCloud: полный трек, отдаётся HLS-плейлистом.
                "soundcloud" -> ResolvedStream(soundcloudStream(sourceId), false)
                // SeFon: прямой mp3 320, ссылка спрятана в карточке трека.
                // Сбой SeFon не должен ломать воспроизведение — уступаем
                // подбору полной версии в другом каталоге.
                "sefon" -> ResolvedStream(
                    try {
                        sefonResolve(sourceId)
                    } catch (t: Throwable) {
                        ""
                    },
                    false
                )
                else -> ResolvedStream("", false)
            }
            // Каталог не отдал поток — пробуем найти тот же трек в другом
            // каталоге. Превью не включаем: только полные версии.
            if (stream.url.isEmpty()) {
                stream = fullTrackFallback(track)
            }
            if (stream.url.isNotEmpty() && (source == "soundcloud" || source == "sefon")) {
                streamCache[cacheKey] = CachedStream(stream.url, stream.preview, System.currentTimeMillis())
            }
            JSONObject()
                .put("ok", stream.url.isNotEmpty())
                .put("url", stream.url)
                .put("preview", stream.preview)
                .toString()
        } catch (t: Throwable) {
            JSONObject().put("ok", false).put("error", t.message ?: "resolve failed").toString()
        }
    }

    // --------------------------------------------------------- Яндекс Музыка

    /**
     * Прямая mp3-ссылка Яндекс Музыки.
     *
     * 1. `GET /tracks/{id}/download-info` → список вариантов (codec, bitrate, downloadInfoUrl);
     * 2. по `downloadInfoUrl` приходит XML с host / path / ts / s;
     * 3. подпись = md5("XGRlBW9FXlekgbPrRHuSiA" + path без первого символа + s),
     *    итог — `https://{host}/get-mp3/{sign}/{ts}{path}`.
     *
     * Гостевая выдача помечена `preview: true` — это те же первые 30 секунд,
     * что играет веб-плеер без аккаунта. Токен в настройках включает полный трек.
     */
/** Превью 30 c из iTunes — чтобы тап по треку всегда что-то включал. */
private fun xmlTag(xml: String, tag: String): String {
        val match = Regex("<$tag>([\\s\\S]*?)</$tag>").find(xml) ?: return ""
        return match.groupValues[1].trim()
    }

    private fun md5Hex(value: String): String {
        val digest = MessageDigest.getInstance("MD5").digest(value.toByteArray(Charsets.UTF_8))
        val builder = StringBuilder(digest.size * 2)
        digest.forEach { byte -> builder.append("%02x".format(byte.toInt() and 0xFF)) }
        return builder.toString()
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

// ------------------------------------------------------------- Deezer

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

    /** Один источник: без ключей или с ключом пользователя из payload. */
    private fun runSource(id: String, query: String, secrets: JSONObject): List<JSONObject> {
        return when (id) {
            "soundcloud" -> soundcloudSearch(query)
            "sefon" -> sefonSearch(query)
            else -> emptyList()
        }
    }

    /**
     * Быстрая проверка каталогов: по одному запросу на источник, параллельно.
     * Интерфейс показывает это как диагностику — видно, кто ответил, за сколько
     * и с какой ошибкой упал.
     */
    fun probe(sourcesRaw: String, secretsJson: String, query: String = "music"): String {
        val secrets = try {
            JSONObject(secretsJson)
        } catch (t: Throwable) {
            JSONObject()
        }
        val requested = sourcesRaw.split(',')
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("soundcloud", "sefon") }
        val known = listOf("soundcloud", "sefon")
        val sources = requested.filter { known.contains(it) }.ifEmpty { known }

        val executor = Executors.newFixedThreadPool(sources.size.coerceAtLeast(1))
        val results = JSONArray()
        val tasks = sources.map { id ->
            Callable {
                val startedAt = System.currentTimeMillis()
                val entry = JSONObject().put("id", id)
                try {
                    val found = runSource(id, query, secrets)
                    entry
                        .put("ok", true)
                        .put("count", found.size)
                        .put("ms", System.currentTimeMillis() - startedAt)
                } catch (t: Throwable) {
                    entry
                        .put("ok", false)
                        .put("count", 0)
                        .put("ms", System.currentTimeMillis() - startedAt)
                        .put("error", t.message ?: t.toString())
                }
                entry
            }
        }
        try {
            executor.invokeAll(tasks).forEach { future ->
                results.put(
                    try {
                        future.get()
                    } catch (t: Throwable) {
                        JSONObject().put("id", "unknown").put("ok", false).put("count", 0).put("ms", 0)
                            .put("error", t.message ?: "failed")
                    }
                )
            }
        } finally {
            executor.shutdown()
        }
        return JSONObject().put("ok", true).put("results", results).put("query", query).toString()
    }

    // ------------------------------------------------- сторонние каталоги

    /** Spotify Web API: нужен Client ID + Secret (client_credentials в интерфейсе). */
/**
     * Яндекс Музыка. Гостевой режим: без токена запрос уходит в тот же публичный
     * API, который обслуживает веб-плеер неавторизованного слушателя — нужен
     * только клиентский заголовок X-Yandex-Music-Client. Токен пользователя,
     * если он введён, просто расширяет выдачу.
     */
/** VK: audio.search с токеном пользователя; ссылка на аудио приходит в ответе. */
// --------------------------------------------------------------- HTTP

    // ------------------------------------------------- SoundCloud, SeFon и фуллы
    /**
     * Полные треки без подписки и без ключей.
     *
     * SoundCloud: client_id вытаскивается из JS-бандлов сайта и кешируется на
     * несколько часов, поиск идёт через api-v2, а поток — HLS-плейлист (его
     * открывает ExoPlayer). SeFon: mp3 320, прямая ссылка лежит в карточке
     * трека в атрибутах data-url/data-key — base64 плюс посимвольная
     * перестановка по ключу.
     */
    private const val BROWSER_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    private const val SC_CLIENT_KEY = "xlmusic.soundcloud.client.v1"

    @Volatile
    private var scClient: String = ""

    @Volatile
    private var scClientAt: Long = 0L

    /** SeFon за Cloudflare: если сеть получила отказ, 10 минут не дёргаем его. */
    /**
     * Кэш прямых ссылок. Ссылки SoundCloud и SeFon живут часами, поэтому
     * повторное включение трека и предзагрузка не ходят в сеть второй раз.
     */
    private data class CachedStream(val url: String, val preview: Boolean, val at: Long)

    private val streamCache = java.util.concurrent.ConcurrentHashMap<String, CachedStream>()

    private fun cachedStream(key: String): CachedStream? {
        val hit = streamCache[key] ?: return null
        if (System.currentTimeMillis() - hit.at > 10 * 60_000L) {
            streamCache.remove(key)
            return null
        }
        return hit
    }

    private fun soundcloudClientId(): String {
        val now = System.currentTimeMillis()
        if (scClient.length == 32 && now - scClientAt < 6 * 3_600_000L) return scClient
        val context = appContext
        if (context != null) {
            val cached = Storage.read(context, SC_CLIENT_KEY) ?: ""
            if (cached.startsWith("{")) {
                try {
                    val obj = JSONObject(cached)
                    val id = obj.optString("id", "")
                    val at = obj.optLong("at", 0L)
                    if (id.length == 32 && now - at < 6 * 3_600_000L) {
                        scClient = id
                        scClientAt = at
                        return id
                    }
                } catch (t: Throwable) {
                    // кеш битый — перезапишем
                }
            }
        }
        val home = try {
            fetch("https://soundcloud.com/", mapOf("User-Agent" to BROWSER_UA, "Accept" to "text/html"))
        } catch (t: Throwable) {
            return ""
        }
        val assets = Regex("src=\"(https://a-v2\\.sndcdn\\.com/assets/[^\"]+\\.js)\"")
            .findAll(home).map { it.groupValues[1] }.toList()
        var found = ""
        for (asset in assets.takeLast(8)) {
            val js = try {
                fetch(asset, mapOf("User-Agent" to BROWSER_UA))
            } catch (t: Throwable) {
                continue
            }
            val match = Regex("client_id[:=]\\s*\"([A-Za-z0-9]{32})\"").find(js) ?: continue
            found = match.groupValues[1]
            break
        }
        if (found.isEmpty()) {
            found = Regex("""client_id=([A-Za-z0-9]{32})""").find(home)?.groupValues?.get(1) ?: ""
        }
        if (found.length != 32) return ""
        scClient = found
        scClientAt = now
        if (context != null) {
            Storage.write(context, SC_CLIENT_KEY, JSONObject().put("id", found).put("at", now).toString())
        }
        return found
    }

    private fun soundcloudJson(url: String): JSONObject = JSONObject(
        fetch(url, mapOf("User-Agent" to BROWSER_UA, "Accept" to "application/json"))
    )

    private fun soundcloudSearch(query: String): List<JSONObject> {
        if (query.isBlank()) return emptyList()
        val client = soundcloudClientId()
        if (client.isEmpty()) return emptyList()
        val url = "https://api-v2.soundcloud.com/search/tracks?q=" +
            URLEncoder.encode(query, "UTF-8") + "&limit=25&client_id=" + client
        val collection = soundcloudJson(url).optJSONArray("collection") ?: return emptyList()
        val items = ArrayList<JSONObject>()
        for (i in 0 until collection.length()) {
            val wrapper = collection.optJSONObject(i) ?: continue
            val track = wrapper.optJSONObject("track") ?: wrapper
            val trackId = track.optString("id", "")
            if (trackId.isEmpty()) continue
            if (track.optBoolean("policy", false)) continue
            val user = track.optJSONObject("user")
            var art = track.optString("artwork_url", "")
            if (art.isEmpty()) art = user?.optString("avatar_url", "") ?: ""
            art = art.replace("-large", "-t500")
            items.add(
                JSONObject()
                    .put("id", "soundcloud-$trackId")
                    .put("source", "soundcloud")
                    .put("sourceId", trackId)
                    .put("title", track.optString("title", ""))
                    .put("artist", user?.optString("username", "") ?: "")
                    .put("album", "")
                    .put("durationMs", track.optLong("duration", 0L))
                    .put("artworkUrl", art)
                    .put("streamUrl", "")
                    .put("preview", false)
            )
        }
        return items
    }

    private fun soundcloudStream(trackId: String): String {
        val client = soundcloudClientId()
        if (client.isEmpty() || trackId.isEmpty()) return ""
        val track = soundcloudJson("https://api-v2.soundcloud.com/tracks/$trackId?client_id=$client")
        val transcodings = track.optJSONObject("media")?.optJSONArray("transcodings") ?: return ""
        var progressive = ""
        var hls = ""
        for (i in 0 until transcodings.length()) {
            val item = transcodings.optJSONObject(i) ?: continue
            val format = item.optJSONObject("format") ?: continue
            val url = item.optString("url", "")
            if (url.isEmpty()) continue
            when (format.optString("protocol", "")) {
                "progressive" -> if (progressive.isEmpty()) progressive = url
                "hls" -> if (hls.isEmpty()) hls = url
            }
        }
        val chosen = progressive.ifEmpty { hls }
        if (chosen.isEmpty()) return ""
        val separator = if (chosen.contains("?")) "&" else "?"
        val resolved = soundcloudJson(chosen + separator + "client_id=" + client)
        return resolved.optString("url", "")
    }

    /** Полный набор «браузерных» заголовков: дешёвый признак, а фильтры любят его проверять. */
    private fun sefonHeaders(query: String): Map<String, String> = mapOf(
        "User-Agent" to BROWSER_UA,
        "Accept" to "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language" to "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
        "Referer" to if (query.isEmpty()) "https://sefon.pro/" else "https://sefon.pro/search/?q=" + URLEncoder.encode(query, "UTF-8"),
        "sec-ch-ua" to "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
        "sec-ch-ua-mobile" to "?1",
        "sec-ch-ua-platform" to "\"Android\"",
        "sec-fetch-dest" to "document",
        "sec-fetch-mode" to "navigate",
        "sec-fetch-site" to "same-origin",
        "Upgrade-Insecure-Requests" to "1",
        "Priority" to "u=0, i",
    )

    /**
     * Запрос к SeFon с повторами. Одиночный сбой (таймаут, 429, 403 от фильтра)
     * раньше выключал источник на десять минут — теперь пробуем трижды с паузой
     * и сдаёмся только после этого, отдавая наверх текст ошибки.
     */
    private fun sefonGet(url: String, query: String): String {
        var lastError: Throwable? = null
        for (attempt in 0 until 3) {
            try {
                return fetch(url, sefonHeaders(query))
            } catch (t: Throwable) {
                lastError = t
                // Первый отказ часто значит «сессии ещё нет»: заходим на главную,
                // получаем куки и повторяем тот же запрос.
                if (attempt == 0) {
                    try {
                        fetch("https://sefon.pro/", sefonHeaders(""))
                    } catch (ignored: Throwable) {
                        // главная тоже недоступна — идём на повтор
                    }
                }
                if (attempt < 2) {
                    try {
                        Thread.sleep(400L + attempt * 500L)
                    } catch (ignored: InterruptedException) {
                        Thread.currentThread().interrupt()
                    }
                }
            }
        }
        throw IllegalStateException("sefon: " + (lastError?.message ?: "нет ответа"))
    }

    private fun sefonSearch(query: String): List<JSONObject> {
        if (query.isBlank()) return emptyList()
        val html = sefonGet(
            "https://sefon.pro/search/?q=" + URLEncoder.encode(query, "UTF-8"),
            query,
        )
        val items = sefonCards(html)
        // Страница пришла, но разметку не узнали: наверх уходит текст ошибки,
        // чтобы это было видно в диагностике, а не выглядело как «пусто».
        if (items.isEmpty() && html.length > 2_000) {
            throw IllegalStateException("sefon: страница получена, карточек не найдено (${html.length} байт)")
        }
        return items
    }

    /** Разбор карточек: два независимых способа, чтобы классы разметки не решали всё. */
    private fun sefonCards(html: String): List<JSONObject> {
        val items = ArrayList<JSONObject>()
        val marks = Regex("data-mp3_id=\"(\\d+)\"").findAll(html).toList()
        if (marks.isNotEmpty()) {
            for (index in marks.indices) {
                if (items.size >= 20) break
                val start = marks[index].range.first
                val end = if (index + 1 < marks.size) marks[index + 1].range.first else minOf(html.length, start + 9_000)
                if (end <= start) continue
                sefonCard(marks[index].groupValues[1], html.substring(start, end))?.let { items.add(it) }
            }
            if (items.isNotEmpty()) return items
        }
        // Запасной путь: ссылки на страницы треков с подписью внутри ссылки.
        val links = Regex("href=\"(/mp3/[^\"]+)\"[^>]*>(.*?)</a>", RegexOption.DOT_MATCHES_ALL)
            .findAll(html).take(20).toList()
        for (link in links) {
            val href = link.groupValues[1]
            val title = sefonText(link.groupValues[2])
            if (title.isEmpty()) continue
            val id = Regex("/mp3/(\\d+)").find(href)?.groupValues?.get(1) ?: href.hashCode().toString()
            items.add(
                JSONObject()
                    .put("id", "sefon-$id")
                    .put("source", "sefon")
                    .put("sourceId", href)
                    .put("title", title)
                    .put("artist", "")
                    .put("album", "")
                    .put("durationMs", 0L)
                    .put("artworkUrl", "")
                    .put("streamUrl", "")
                    .put("preview", false)
            )
        }
        return items
    }

    private fun sefonCard(id: String, block: String): JSONObject? {
        val songHtml = Regex("<div class=\"song_name\">(.*?)</div>", RegexOption.DOT_MATCHES_ALL)
            .find(block)?.groupValues?.get(1)
        val href = (songHtml?.let { Regex("href=\"(/mp3/[^\"]+)\"").find(it)?.groupValues?.get(1) })
            ?: Regex("href=\"(/mp3/[^\"]+)\"").find(block)?.groupValues?.get(1)
            ?: return null
        if (!href.startsWith("/mp3/")) return null
        val title = songHtml?.let { sefonText(it) } ?: return null
        if (title.isEmpty()) return null
        val artist = Regex("<div class=\"artist_name\">(.*?)</div>", RegexOption.DOT_MATCHES_ALL)
            .find(block)?.let { sefonText(it.groupValues[1]) } ?: ""
        val clock = Regex("(\\d{1,2}:\\d{2})").find(block)?.groupValues?.get(1) ?: ""
        val art = Regex("(?:data-src|src)=\"((?:https?:)?//[^\"]+\\.(?:jpe?g|png|webp)[^\"]*)\"")
            .find(block)?.groupValues?.get(1) ?: ""
        return JSONObject()
            .put("id", "sefon-" + id)
            .put("source", "sefon")
            .put("sourceId", href)
            .put("title", title)
            .put("artist", artist)
            .put("album", "")
            .put("durationMs", clockMs(clock))
            .put("artworkUrl", if (art.startsWith("//")) "https:$art" else art)
            .put("streamUrl", "")
            .put("preview", false)
    }

    private fun sefonText(raw: String): String {
        var out = raw.replace(Regex("<[^>]+>"), " ")
        val entities = mapOf(
            "&amp;" to "&", "&quot;" to "\"", "&#039;" to "'", "&#39;" to "'",
            "&apos;" to "'", "&lt;" to "<", "&gt;" to ">", "&nbsp;" to " ",
        )
        for ((from, to) in entities) out = out.replace(from, to)
        return out.replace(Regex("\\s+"), " ").trim()
    }

    private fun clockMs(value: String): Long {
        val parts = value.split(":").mapNotNull { it.trim().toLongOrNull() }
        if (parts.isEmpty()) return 0L
        var seconds = 0L
        for (part in parts) seconds = seconds * 60 + part
        return seconds * 1000
    }

    private fun sefonResolve(pagePath: String): String {
        if (pagePath.isEmpty()) return ""
        val pageUrl = if (pagePath.startsWith("http")) pagePath else "https://sefon.pro$pagePath"
        val html = sefonGet(pageUrl, "")
        val anchors = Regex("<a[^>]*url_protected[^>]*>").findAll(html).map { it.value }.toList()
        val ordered = anchors.filter { it.contains("download", true) } + anchors.filter { !it.contains("download", true) }
        for (anchor in ordered) {
            val key = Regex("data-key=[\"']([^\"']+)").find(anchor)?.groupValues?.get(1) ?: continue
            val raw = (
                Regex("data-url=[\"']([^\"']+)[\"']").find(anchor)
                    ?: Regex("href=[\"'](#[^\"']+)[\"']").find(anchor)
                )?.groupValues?.get(1) ?: continue
            val decoded = sefonDecode(raw, key)
            if (decoded.isEmpty()) continue
            val url = if (decoded.startsWith("/")) "https://sefon.pro$decoded" else decoded
            if (url.startsWith("https://")) return url
        }
        // Запасные пути: готовая ссылка на файл в разметке страницы.
        Regex("href=\"(/api/mp3_download/[^\"]+)\"").find(html)?.let { return "https://sefon.pro" + it.groupValues[1] }
        Regex("property=\"og:audio\"\\s+content=\"([^\"]+)\"").find(html)?.let { return it.groupValues[1] }
        Regex("(https?://[a-z0-9.-]*sefon\\.pro/(?:download|prev)/[^\"'\\s<>]+)").find(html)
            ?.let { return it.groupValues[1] }
        throw IllegalStateException("sefon: ссылка на файл не найдена")
    }

    /** base64 + перестановка: на каждый символ ключа справа налево режем и крутим. */
    private fun sefonDecode(value: String, key: String): String {
        var raw = if (value.startsWith("#")) value.substring(1) else value
        for (char in key.reversed()) {
            raw = raw.split(char).reversed().joinToString(char.toString())
        }
        return try {
            String(android.util.Base64.decode(raw, android.util.Base64.DEFAULT), Charsets.UTF_8)
        } catch (t: Throwable) {
            ""
        }
    }

    /**
     * Полная версия «чужого» трека: сначала SeFon (mp3), затем SoundCloud (HLS).
     * Так 30-секундная гостевая выдача Яндекса и Spotify перестаёт быть тупиком.
     */
    private fun fullTrackFallback(track: JSONObject): ResolvedStream {
        val title = track.optString("title", "")
        val artist = track.optString("artist", "")
        if (title.isBlank() && artist.isBlank()) return ResolvedStream("", false)
        val queries = listOf("$artist $title".trim(), title.trim())
            .filter { it.length >= 2 }.distinct()

        for (query in queries) {
            val found = try {
                sefonSearch(query)
            } catch (t: Throwable) {
                emptyList()
            }
            val best = found.firstOrNull { sameTrack(it, title, artist) }
            if (best != null) {
                val url = try {
                    sefonResolve(best.optString("sourceId", ""))
                } catch (t: Throwable) {
                    ""
                }
                if (url.isNotEmpty()) return ResolvedStream(url, false)
            }
        }
        for (query in queries) {
            val found = try {
                soundcloudSearch(query)
            } catch (t: Throwable) {
                emptyList()
            }
            val best = found.firstOrNull { sameTrack(it, title, artist) }
            if (best != null) {
                val url = try {
                    soundcloudStream(best.optString("sourceId", ""))
                } catch (t: Throwable) {
                    ""
                }
                if (url.isNotEmpty()) return ResolvedStream(url, false)
            }
        }
        return ResolvedStream("", false)
    }

    private fun sameTrack(candidate: JSONObject, title: String, artist: String): Boolean {
        val candidateTitle = norm(candidate.optString("title", ""))
        val candidateArtist = norm(candidate.optString("artist", ""))
        val wantedTitle = norm(title)
        val wantedArtist = norm(artist)
        if (candidateTitle.isEmpty() || wantedTitle.isEmpty()) return false
        val titleOk = candidateTitle.contains(wantedTitle) || wantedTitle.contains(candidateTitle)
        val artistOk = wantedArtist.isEmpty() || candidateArtist.isEmpty() ||
            candidateArtist.contains(wantedArtist) || wantedArtist.contains(candidateArtist)
        return titleOk && artistOk
    }

    private fun norm(value: String): String =
        value.lowercase().replace(Regex("[^a-zа-яё0-9]+"), " ").trim()

    private fun fetch(url: String, headers: Map<String, String> = emptyMap()): String =
        request(url, "GET", headers, null)

    private fun request(
        url: String,
        method: String,
        headers: Map<String, String> = emptyMap(),
        body: String? = null,
        connectTimeoutMs: Int = 8_000,
        readTimeoutMs: Int = 14_000,
    ): String {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            instanceFollowRedirects = true
            requestMethod = method
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/json, text/plain, */*")
            headers.forEach { (key, value) -> setRequestProperty(key, value) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            }
        }
        try {
            if (body != null) {
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = connection.responseCode
            if (code !in 200..299) {
                val detail = try {
                    connection.errorStream?.bufferedReader()?.use { it.readText().take(280) } ?: ""
                } catch (t: Throwable) {
                    ""
                }
                throw IllegalStateException(if (detail.isNotEmpty()) "HTTP $code: $detail" else "HTTP $code для $url")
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
