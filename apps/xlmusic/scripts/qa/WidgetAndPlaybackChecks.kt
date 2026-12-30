package com.xloneroom.xlmusic

import com.xloneroom.xlmusic.widget.WidgetKind
import com.xloneroom.xlmusic.widget.WidgetSizing

/** Executed against the production pure Kotlin helpers, not a reimplementation. */
fun main() {
    var layouts=0
    val sizes=mapOf(
        WidgetKind.WIDE to listOf(240 to 112, 294 to 138, 370 to 196, 420 to 230, 580 to 260, 330 to 145),
        WidgetKind.VINYL to listOf(156 to 248, 216 to 306, 290 to 400, 400 to 460),
        WidgetKind.MINI to listOf(100 to 108, 140 to 138, 200 to 200, 260 to 260),
        WidgetKind.STRIP to listOf(220 to 54, 294 to 58, 370 to 72, 600 to 84),
        WidgetKind.CRATE to listOf(240 to 160, 294 to 207, 300 to 310, 550 to 400),
    )
    for((kind,dimensions) in sizes)for((w,h)in dimensions)for(scale in listOf(1f,1.3f,1.6f)) {
        val m=WidgetSizing.measure(kind,w,h,scale)
        check(m.title>0 && m.artist>0 && m.art>0)
        val (bw,bh)=WidgetSizing.bitmapSize(w,h,3.5f)
        check(bw<=512 && bh<=352)
        when(kind) {
            WidgetKind.WIDE -> {
                val right=w-2*m.pad-m.art-10
                check(m.play+2*m.secondary+12<=right+2){"$kind $w×$h $scale horizontal: $m right=$right"}
                val vertical=(m.title+m.artist*m.artistLines+(if(m.showStatus)m.status else 0f))*1.18f*scale+2*m.pad+m.play+m.progress+14
                check(vertical<=h+4){"$kind $w×$h $scale vertical=$vertical $m"}
            }
            WidgetKind.VINYL -> {
                check(m.play+2*m.secondary+16<=w-2*m.pad+2)
                check(h-2*m.pad-m.play-35-(m.title+m.artist*m.artistLines+m.status*2)*1.18f*scale>=66)
            }
            WidgetKind.MINI -> check(h-2*m.pad-m.play-12-(m.title+m.artist)*1.18f*scale>=-2)
            WidgetKind.STRIP -> check(m.play<=h-2*m.pad-5)
            WidgetKind.CRATE -> {
                val row=(h-2*m.pad-m.mixHeight-15)/3f
                check(m.art<=row+1)
                check((m.title+m.artist)*1.18f*scale+2<=row+1)
            }
        }
        layouts++
    }
    val small=WidgetSizing.measure(WidgetKind.WIDE,240,112)
    val screenshot=WidgetSizing.measure(WidgetKind.WIDE,370,196)
    check(screenshot.title>=26 && screenshot.artist>=17 && screenshot.art>=140 && screenshot.play>=48)
    check(screenshot.title>small.title && screenshot.art>small.art)
    println("Widget layouts: $layouts geometry/font-scale cases; resized Studio: title=${screenshot.title}sp, artist=${screenshot.artist}sp, cover=${screenshot.art}dp, play=${screenshot.play}dp")
    val g=PlaybackGeneration()
    val first=g.begin()
    val second=g.begin()
    check(!g.isCurrent(first) && g.isCurrent(second))
    check(!g.markStarted(first));check(g.markStarted(second));check(!g.markStarted(second))
    g.restart(second);check(g.markStarted(second));g.cancel();check(!g.isCurrent(second))
    val third=g.begin();check(g.isCurrent(third) && g.markStarted(third))
    println("Playback generations: late answer, retry, rebuffer, repeat, stop")
    val legacy=PlayCountLedger(17,legacyThrough="2026-12-29")
    legacy.record("2026-12-30");legacy.record("2026-12-30")
    check(legacy.within(setOf("2026-12-29","2026-12-30"))==PlayCount(19,"lifetime"))
    check(legacy.within(setOf("2026-12-30"))==PlayCount(2,"period"))
    val fresh=PlayCountLedger()
    fresh.record("2026-12-29");fresh.record("2026-12-30");fresh.record("2026-12-30")
    check(fresh.within(setOf("2026-12-30"))==PlayCount(2,"period"))
    check(fresh.within(setOf("2026-12-28"))==PlayCount(0,"period"))
    check(fresh.within(setOf("2026-12-29","2026-12-30"))==PlayCount(3,"period"))
    println("Listening counts: preserved legacy totals, exact new-day windows, empty period, multi-day period")
}
