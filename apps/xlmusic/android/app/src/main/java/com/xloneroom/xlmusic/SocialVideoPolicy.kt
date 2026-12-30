package com.xloneroom.xlmusic

/** Long exports are still bounded, use one reusable frame, and reserve temporary + Gallery space. */
internal object SocialVideoPolicy {
    val durations=setOf(10,15,30,60,120,180,240)
    val qualities=setOf(720,1080)
    val themes=setOf("night","dream","vinyl","minimal","noir","aurora","dusk","blue")
    fun height(width:Int):Int {require(width in qualities);return width*16/9}
    const val FPS=24
    fun bitrate(seconds:Int,quality:Int=720)=if(quality==1080){if(seconds>=60)4_000_000 else 6_000_000}else{if(seconds>=60)2_400_000 else 3_200_000}
    fun frames(seconds:Int):Int {require(seconds in durations);return seconds*FPS}
    fun timestampNs(frame:Int):Long=frame*1_000_000_000L/FPS
    fun timeoutMs(seconds:Int)=maxOf(240_000L,seconds*3_000L+120_000L)
    fun reserveBytes(seconds:Int,quality:Int=720):Long=bitrate(seconds,quality).toLong()*seconds/8*2+32*1024*1024L
}
