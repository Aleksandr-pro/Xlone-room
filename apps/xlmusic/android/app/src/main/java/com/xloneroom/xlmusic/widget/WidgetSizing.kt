package com.xloneroom.xlmusic.widget

import kotlin.math.min
import kotlin.math.roundToInt

/** The widget host supplies dimensions in dp. Keep measurements testable without Android. */
internal enum class WidgetKind { WIDE, VINYL, MINI, STRIP, CRATE }
internal data class WidgetMetrics(
    val pad: Int, val title: Float, val artist: Float, val status: Float,
    val art: Int, val play: Int, val secondary: Int, val artistLines: Int,
    val showStatus: Boolean, val radius: Int, val progress: Int,
    val emptyIcon: Int = 0, val emptyTitle: Float = 16f,
    val header: Float = 14f, val mixWidth: Int = 76, val mixHeight: Int = 32,
)

internal object WidgetSizing {
    fun measure(kind: WidgetKind, width: Int, height: Int, fontScale: Float = 1f, resizeViews: Boolean = true): WidgetMetrics {
        val w = width.coerceAtLeast(70)
        val h = height.coerceAtLeast(44)
        val fs = fontScale.coerceIn(.85f, 2f)
        fun fit(v: Float, low: Float, high: Float) = v.coerceIn(low, high)
        fun px(v: Float) = v.roundToInt()
        when(kind) {
            WidgetKind.WIDE -> {
                val pad=px(fit(h*.066f,7f,16f))
                val art=if(resizeViews) px(minOf(w*.39f,(h-2*pad).toFloat(),184f).coerceAtLeast(52f)) else 84
                val right=(w-2*pad-art-10).coerceAtLeast(72)
                val play=if(resizeViews) px(minOf(56f,(right-4)/3f,h*.34f).coerceAtLeast(26f)) else 40
                val other=if(resizeViews) (play-4).coerceAtLeast(24) else 36
                var title=fit(h*.15f,17f,30f)
                var artist=fit(h*.095f,12f,19f)
                var status=fit(h*.07f,10f,14f)
                val progress=if(h>=162)5 else 3
                val fixed=2+2+5+5+progress
                val budget=(h-2*pad-play-fixed).coerceAtLeast(22)
                var lines=if(h>=164 && right>=120) 2 else 1
                var show=true
                fun need() = (title+artist*lines+(if(show)status else 0f))*1.18f*fs
                if(need()>budget && lines==2)lines=1
                if(need()>budget)show=false
                if(need()>budget){
                    val ratio=budget/need()
                    title=(title*ratio).coerceAtLeast(11f);artist=(artist*ratio).coerceAtLeast(9f)
                }
                return WidgetMetrics(pad,title,artist,status,art,play,other,lines,show,24,progress)
            }
            WidgetKind.VINYL -> {
                val pad=px(fit(w*.065f,10f,17f))
                val inner=(w-2*pad).coerceAtLeast(70)
                val play=if(resizeViews) px(minOf(56f,(inner-8)/3f,h*.19f).coerceAtLeast(27f)) else 40
                val other=if(resizeViews) (play-4).coerceAtLeast(24) else 36
                val title=fit(min(w*.104f,h*.085f),18f,28f)
                val artist=fit(w*.066f,12f,17f)
                val status=fit(w*.06f,10f,14f)
                val lines=if(h>=275 && w>=175)2 else 1
                // Keep the portrait record area available even with larger accessibility text.
                val textBudget=(h-2*pad-play-35-70).coerceAtLeast(35)
                val scale=min(1f,textBudget/((title+artist*lines+status*2)*1.18f*fs))
                return WidgetMetrics(pad,title*scale,artist*scale,status*scale,inner,play,other,lines,true,24,if(h>=270)5 else 4)
            }
            WidgetKind.MINI -> {
                val pad=px(fit(w*.07f,7f,13f))
                val title=fit(min(w*.116f,h*.135f),14f,23f)
                val artist=fit(w*.08f,11f,16f)
                val play=if(resizeViews)px(fit(min(w,h)*.37f,36f,52f)) else 40
                val budget=(h-2*pad-play-12).coerceAtLeast(20)
                val scale=min(1f,budget/((title+artist)*1.18f*fs))
                return WidgetMetrics(pad,title*scale,artist*scale,0f,w-2*pad,play,0,1,false,22,4)
            }
            WidgetKind.STRIP -> {
                val pad=px(fit(h*.09f,4f,7f))
                val art=if(resizeViews) (h-2*pad-7).coerceIn(30,54) else 38
                val play=if(resizeViews) art else 38
                val other=if(resizeViews) (art-2).coerceAtLeast(28) else 38
                val title=fit(h*.26f,14f,21f)
                val artist=fit(h*.19f,11f,16f)
                val scale=min(1f,(h-2*pad-8)/((title+artist)*1.18f*fs))
                return WidgetMetrics(pad,title*scale,artist*scale,0f,art,play,other,1,false,16,3)
            }
            WidgetKind.CRATE -> {
                val pad=px(fit(min(w,h)*.055f,9f,18f))
                val header=fit(w*.057f,14f,21f)
                val mixHeight=px(fit(h*.16f,30f,48f))
                val row=((h-2*pad-mixHeight-15)/3f).coerceAtLeast(22f)
                val cover=if(resizeViews)px(fit(row-8,24f,54f))else 30
                val title=fit(min(w*.058f,row*.42f),14f,21f)
                val artist=fit(min(w*.046f,row*.29f),11f,16f)
                val factor=min(1f,(row-3)/((title+artist)*1.18f*fs))
                val emptyAvailable=(h-2*pad-mixHeight).coerceAtLeast(60)
                val emptyIcon=if(resizeViews)px(fit(emptyAvailable*.36f,24f,100f))else 42
                val emptyTitle=fit(w*.065f,16f,23f)
                return WidgetMetrics(pad,title*factor,artist*factor,0f,cover,0,0,1,false,25,0,emptyIcon,emptyTitle,header,px(fit(w*.30f,72f,112f)),mixHeight)
            }
        }
    }

    /** Bitmap budget is per alternative; never allocate full device-resolution backdrops. */
    fun bitmapSize(width: Int, height: Int, density: Float): Pair<Int,Int> {
        val w=width.coerceAtLeast(1);val h=height.coerceAtLeast(1)
        val scale=minOf(density.coerceIn(1f,2f),512f/w,352f/h)
        return Pair((w*scale).roundToInt().coerceAtLeast(48),(h*scale).roundToInt().coerceAtLeast(48))
    }
}
