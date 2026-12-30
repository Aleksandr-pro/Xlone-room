package com.xloneroom.xlmusic
fun main(){
 val p=SocialVideoPolicy
 check(p.qualities==setOf(720,1080))
 check(p.height(1080)==1920);check(p.height(720)==1280);check(p.themes.size==8)
 check(runCatching{p.height(1000)}.isFailure)
 check(p.reserveBytes(240,1080)==273_554_432L)
 check(p.bitrate(15,1080)==6_000_000)
 check(p.durations==setOf(10,15,30,60,120,180,240))
 for(s in p.durations){
   val frames=p.frames(s)
   check(frames==s*24)
   check(p.timestampNs(0)==0L)
   check(p.timestampNs(frames)==s*1_000_000_000L)
   for(i in 1 until frames)check(p.timestampNs(i)>p.timestampNs(i-1))
   check(p.reserveBytes(s)>p.bitrate(s).toLong()*s/8)
 }
 check(p.frames(240)==5760)
 check(p.timestampNs(5759)==239_958_333_333L)
 check(p.reserveBytes(240)==177_554_432L)
 check(p.timeoutMs(240)==840_000L)
 check(runCatching{p.frames(241)}.isFailure)
 println("7 lengths verified; 4min=5760 frames at 24 FPS, monotonic timestamps, 177554432 bytes reserved, bounded timeout")
}
