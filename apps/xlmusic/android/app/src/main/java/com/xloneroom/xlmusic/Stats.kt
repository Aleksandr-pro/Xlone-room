package com.xloneroom.xlmusic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Реальная статистика прослушивания: не сумма длительностей треков, а
 * фактически проигранные секунды. Счётчик тикает раз в секунду, пока звук
 * действительно идёт (пауза, буферизация и тишина не считаются), поэтому
 * недослушанный трек даёт ровно столько, сколько человек его слушал.
 *
 * Хранится по дням: на трек — карта «дата → секунды», плюс число запусков.
 * Из этого считаются итоги за день, неделю, месяц и год.
 */
object Stats {

    private const val STORE_KEY = "xlmusic.stats.v2"
    private const val KEEP_DAYS = 400
    private const val MAX_TRACKS = 400

    private var prefs: android.content.SharedPreferences? = null
    private val lock = Any()
    private var lastSave = 0L

    private class TrackStat {
        var title: String = ""
        var artist: String = ""
        var art: String = ""
        var durationMs: Long = 0L
        var playCounts = PlayCountLedger()
        var lastAt: Long = 0L
        var total: Long = 0L
        val days: HashMap<String, Long> = HashMap()
    }

    private val tracks = LinkedHashMap<String, TrackStat>()
    private val dayTotals = HashMap<String, Long>()

    fun attach(context: Context) {
        synchronized(lock) {
            if (prefs != null) return
            prefs = context.applicationContext.getSharedPreferences("xlmusic_stats", Context.MODE_PRIVATE)
            load()
        }
    }

    private fun today(): String {
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return format.format(Date())
    }

    private fun dayKey(daysAgo: Int): String {
        val calendar = Calendar.getInstance()
        calendar.add(Calendar.DAY_OF_YEAR, -daysAgo)
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(calendar.time)
    }

    /** Одна проигранная секунда: трек, исполнитель и день получают по +1. */
    fun noteListening(trackJson: String?) {
        if (trackJson == null) return
        val track = try {
            JSONObject(trackJson)
        } catch (t: Throwable) {
            return
        }
        val id = track.optString("id", "")
        if (id.isEmpty()) return
        val day = today()
        synchronized(lock) {
            val stat = tracks.getOrPut(id) { TrackStat() }
            stat.title = track.optString("title", stat.title)
            stat.artist = track.optString("artist", stat.artist)
            stat.art = track.optString("artworkUrl", stat.art)
            stat.durationMs = track.optLong("durationMs", stat.durationMs)
            if (stat.lastAt == 0L) stat.lastAt = System.currentTimeMillis()
            stat.days[day] = (stat.days[day] ?: 0L) + 1
            stat.total += 1
            dayTotals[day] = (dayTotals[day] ?: 0L) + 1
            val now = System.currentTimeMillis()
            if (now - lastSave > 10_000L) {
                lastSave = now
                saveLocked()
            }
        }
    }

    /** Трек реально пошёл — это запуск (для «сколько раз слушал»). */
    fun noteStart(trackJson: String?) {
        if (trackJson == null) return
        val track = try {
            JSONObject(trackJson)
        } catch (t: Throwable) {
            return
        }
        val id = track.optString("id", "")
        if (id.isEmpty()) return
        synchronized(lock) {
            val stat = tracks.getOrPut(id) { TrackStat() }
            stat.title = track.optString("title", stat.title)
            stat.artist = track.optString("artist", stat.artist)
            stat.art = track.optString("artworkUrl", stat.art)
            stat.durationMs = track.optLong("durationMs", stat.durationMs)
            stat.playCounts.record(today())
            stat.lastAt = System.currentTimeMillis()
            saveLocked()
        }
    }

    fun save() {
        synchronized(lock) { saveLocked() }
    }

    private fun saveLocked() {
        val store = prefs ?: return
        try {
            val arr = JSONArray()
            val ordered = tracks.entries.sortedByDescending { it.value.total }.take(MAX_TRACKS)
            for ((id, stat) in ordered) {
                val days = JSONObject()
                stat.days.forEach { (day, seconds) -> days.put(day, seconds) }
                val playDays=JSONObject()
                stat.playCounts.daily.forEach{(day,count)->playDays.put(day,count)}
                arr.put(
                    JSONObject()
                        .put("id", id)
                        .put("title", stat.title)
                        .put("artist", stat.artist)
                        .put("art", stat.art)
                        .put("durationMs", stat.durationMs)
                        .put("plays", stat.playCounts.lifetime)
                        .put("playDays",playDays)
                        .put("legacyThrough",stat.playCounts.legacyThrough)
                        .put("lastAt", stat.lastAt)
                        .put("total", stat.total)
                        .put("days", days)
                )
            }
            val dayArr = JSONArray()
            dayTotals.forEach { (day, seconds) -> dayArr.put(JSONObject().put("d", day).put("s", seconds)) }
            store.edit()
                .putString(STORE_KEY, JSONObject().put("tracks", arr).put("days", dayArr).toString())
                .apply()
        } catch (t: Throwable) {
            // статистика не должна ломать плеер
        }
    }

    private fun load() {
        val store = prefs ?: return
        val raw = store.getString(STORE_KEY, null) ?: return
        try {
            val root = JSONObject(raw)
            val arr = root.optJSONArray("tracks") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val id = item.optString("id", "")
                if (id.isEmpty()) continue
                val stat = TrackStat()
                stat.title = item.optString("title")
                stat.artist = item.optString("artist")
                stat.art = item.optString("art")
                stat.durationMs = item.optLong("durationMs")
                val daily=HashMap<String,Int>()
                val playDays=item.optJSONObject("playDays")
                playDays?.keys()?.forEach{day->daily[day]=playDays.optInt(day).coerceAtLeast(0)}
                stat.playCounts=PlayCountLedger(
                    item.optInt("plays").coerceAtLeast(0),daily,
                    if(playDays==null)today() else item.optString("legacyThrough",""),
                )
                stat.lastAt = item.optLong("lastAt")
                stat.total = item.optLong("total")
                val days = item.optJSONObject("days") ?: JSONObject()
                days.keys().forEach { day -> stat.days[day] = days.optLong(day) }
                tracks[id] = stat
            }
            val dayArr = root.optJSONArray("days") ?: JSONArray()
            for (i in 0 until dayArr.length()) {
                val item = dayArr.optJSONObject(i) ?: continue
                dayTotals[item.optString("d")] = item.optLong("s")
            }
        } catch (t: Throwable) {
            tracks.clear()
            dayTotals.clear()
        }
    }

    fun reset() {
        synchronized(lock) {
            tracks.clear()
            dayTotals.clear()
            prefs?.edit()?.remove(STORE_KEY)?.apply()
        }
    }

    /** Сколько секунд по треку попало в окно последних `days` дней. */
    private fun secondsWithin(stat: TrackStat, keys: Set<String>): Long {
        var total = 0L
        stat.days.forEach { (day, seconds) -> if (keys.contains(day)) total += seconds }
        return total
    }

    private fun windowKeys(days: Int): Set<String> {
        val keys = HashSet<String>()
        for (i in 0 until days) keys.add(dayKey(i))
        return keys
    }

    private fun ranking(keys: Set<String>, byArtist: Boolean, limit: Int): JSONArray {
        val out = JSONArray()
        val artists = LinkedHashMap<String, JSONObject>()
        if (byArtist) {
            for (stat in tracks.values) {
                val seconds = secondsWithin(stat, keys)
                if (seconds <= 0) continue
                val name = stat.artist.ifBlank { "—" }
                val entry = artists.getOrPut(name) {
                    JSONObject().put("name", name).put("seconds", 0L).put("plays", 0)
                }
                entry.put("seconds", entry.optLong("seconds") + seconds)
                if (entry.optString("art").isEmpty() && stat.art.isNotEmpty()) entry.put("art", stat.art)
            }
            artists.values.sortedByDescending { it.optLong("seconds") }.take(limit).forEach { out.put(it) }
            return out
        }
        val rows = ArrayList<Triple<Long, String, JSONObject>>()
        for ((id, stat) in tracks) {
            val seconds = secondsWithin(stat, keys)
            if (seconds <= 0) continue
            val playCount=stat.playCounts.within(keys)
            rows.add(
                Triple(
                    seconds,
                    id,
                    JSONObject()
                    .put("id", id)
                    .put("title", stat.title)
                    .put("artist", stat.artist)
                    .put("art", stat.art)
                    .put("seconds", seconds)
                    .put("plays", playCount.count)
                    .put("playsScope",playCount.scope)
                    .put("durationMs", stat.durationMs)
                )
            )
        }
        rows.sortedByDescending { it.first }.take(limit).forEach { out.put(it.third) }
        return out
    }

    private fun period(keys: Set<String>, limit: Int): JSONObject {
        var seconds = 0L
        for (key in keys) seconds += dayTotals[key] ?: 0L
        return JSONObject()
            .put("seconds", seconds)
            .put("tracks", ranking(keys, byArtist = false, limit = limit))
            .put("artists", ranking(keys, byArtist = true, limit = limit))
    }

    /** Срез для интерфейса: итоги за день/неделю/месяц/год и активность по дням. */
    fun snapshot(): String {
        synchronized(lock) {
            val day = period(windowKeys(1), 8)
            val week = period(windowKeys(7), 8)
            val month = period(windowKeys(30), 10)
            val year = period(windowKeys(365), 10)
            val days = JSONArray()
            for (i in 59 downTo 0) {
                val key = dayKey(i)
                days.put(JSONObject().put("d", key).put("s", dayTotals[key] ?: 0L))
            }
            val total = dayTotals.values.sum()
            return JSONObject()
                .put("ok", true)
                .put("totalSeconds", total)
                .put("trackCount", tracks.size)
                .put("today", day.optLong("seconds"))
                .put("day", day)
                .put("week", week)
                .put("month", month)
                .put("year", year)
                .put("days", days)
                .toString()
        }
    }
}
