package com.xloneroom.xlmusic

internal data class PlayCount(val count: Int, val scope: String)

/** Old versions stored only a lifetime count. Never fabricate historical per-day counts. */
internal class PlayCountLedger(
    var lifetime: Int = 0,
    val daily: MutableMap<String,Int> = HashMap(),
    var legacyThrough: String = "",
) {
    fun record(day: String) {
        lifetime=(lifetime.toLong()+1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        daily[day]=((daily[day]?:0).toLong()+1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    }
    fun within(keys: Set<String>): PlayCount {
        if(legacyThrough.isNotEmpty() && keys.any{it<=legacyThrough})
            return PlayCount(lifetime,"lifetime")
        return PlayCount(keys.sumOf{(daily[it]?:0).toLong()}.coerceIn(0L,Int.MAX_VALUE.toLong()).toInt(),"period")
    }
}
