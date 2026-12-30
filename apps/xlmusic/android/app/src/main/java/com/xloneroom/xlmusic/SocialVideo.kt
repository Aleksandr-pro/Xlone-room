package com.xloneroom.xlmusic

import android.app.Activity
import android.content.ContentValues
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

/** One bounded export at a time. Only a user-requested PNG atlas enters the encoder. */
object SocialVideo {
    private const val MAX=20_000_000L
    private const val MAX_CHUNK=140_000
    private const val TTL=24*60*60*1000L
    private val jobs=ConcurrentHashMap<String,Job>()
    private val worker=Executors.newSingleThreadExecutor()
    private data class Job(
        val token:String,val atlas:File,val output:File,val bytes:Long,val theme:String,val duration:Int,val quality:Int,val created:Long,
        var next:Int=0,var written:Long=0,
        @Volatile var phase:String="uploading",@Volatile var progress:Int=0,@Volatile var cancelled:Boolean=false,
        @Volatile var error:String="",@Volatile var gallery:Uri?=null,
    )
    private fun errorJson(message:String)=JSONObject().put("ok",false).put("error",message).toString()
    private fun reply(j:Job)=JSONObject().put("ok",j.phase!="error").put("token",j.token).put("phase",j.phase).put("progress",j.progress)
        .put("error",j.error).put("savedToGallery",j.gallery!=null).put("fileName",j.output.name).toString()
    private fun job(json:String)=jobs[JSONObject(json).optString("token")]

    @Synchronized fun start(context:Context,json:String):String {
        val o=JSONObject(json);val n=o.optLong("size",-1);val duration=o.optInt("duration");val theme=o.optString("theme");val quality=o.optInt("quality",720)
        if(n !in 100L..MAX || duration !in SocialVideoPolicy.durations||theme !in SocialVideoPolicy.themes||quality !in SocialVideoPolicy.qualities)return errorJson("Invalid visual export")
        val now=System.currentTimeMillis()
        for(j in jobs.values.toList()){
            if(now-j.created>TTL&&j.phase !in setOf("encoding","saving")){
                jobs.remove(j.token,j);j.atlas.delete();j.output.delete()
            }
        }
        if(jobs.values.any{it.phase in setOf("uploading","encoding","saving")&&!it.cancelled})return errorJson("Another video is being prepared")
        // Only the most recent cached exports are shareable in this session. MediaStore copies remain intact.
        jobs.values.filter{it.phase in setOf("ready","error","cancelled")}.sortedByDescending{it.created}.drop(5).forEach{old->
            if(jobs.remove(old.token,old)){old.atlas.delete();old.output.delete()}
        }
        val dir=File(context.cacheDir,"stories/social")
        if(!dir.exists()&&!dir.mkdirs())return errorJson("Cannot create video directory")
        dir.listFiles()?.filter{now-it.lastModified()>TTL}?.forEach{it.delete()}
        val reserve=SocialVideoPolicy.reserveBytes(duration,quality)+n
        if(dir.usableSpace>0L&&dir.usableSpace<reserve)return errorJson("Недостаточно свободной памяти / Not enough free storage")
        val token=UUID.randomUUID().toString()
        val atlas=File(dir,"atlas-$token.part")
        if(!atlas.createNewFile())return errorJson("Cannot create visual file")
        val output=File(dir,"XLMusic-Social-${now}-${token.take(6)}.mp4")
        val j=Job(token,atlas,output,n,theme,duration,quality,now)
        jobs[token]=j
        return reply(j)
    }
    fun chunk(json:String):String{
        val o=JSONObject(json);val j=jobs[o.optString("token")]?:return errorJson("Unknown export")
        val raw=o.optString("data")
        if(raw.isEmpty()||raw.length>MAX_CHUNK)return errorJson("Invalid chunk size")
        synchronized(j){
            if(j.cancelled||j.phase!="uploading"||o.optInt("index",-1)!=j.next)return errorJson("Invalid chunk order")
            val b=try{Base64.decode(raw,Base64.NO_WRAP)}catch(t:Throwable){return errorJson("Invalid chunk")}
            if(b.isEmpty()||j.written+b.size>j.bytes)return errorJson("Visual file is too large")
            FileOutputStream(j.atlas,true).use{it.write(b)};j.written+=b.size;j.next++
            j.progress=(j.written*10/j.bytes).toInt()
            return reply(j)
        }
    }
    fun commit(context:Context,json:String):String{
        val j=job(json)?:return errorJson("Unknown export")
        synchronized(j){
            if(j.cancelled||j.phase!="uploading"||j.written!=j.bytes)return errorJson("Incomplete visual file")
            val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
            BitmapFactory.decodeFile(j.atlas.absolutePath,bounds)
            if(bounds.outWidth!=j.quality||bounds.outHeight!=SocialVideoPolicy.height(j.quality)*2||bounds.outMimeType!="image/png"){
                j.phase="error";j.error="Invalid PNG layers";j.atlas.delete();return reply(j)
            }
            j.phase="encoding";j.progress=10
        }
        val app=context.applicationContext
        worker.execute {
            val part=File(j.output.parentFile,j.output.name+".part")
            try{
                if(j.cancelled)throw InterruptedException()
                val options=BitmapFactory.Options().apply{inPreferredConfig=android.graphics.Bitmap.Config.ARGB_8888;inScaled=false}
                val bitmap=BitmapFactory.decodeFile(j.atlas.absolutePath,options)?:error("Cannot decode visual layers")
                try{
                    SocialVideoEncoder.encode(bitmap,part,j.theme,j.duration,j.quality,{j.cancelled}){j.progress=it}
                }finally{bitmap.recycle()}
                if(j.cancelled)throw InterruptedException()
                check(part.renameTo(j.output)){"Cannot finalize MP4"}
                j.phase="saving";j.progress=95
                j.gallery=saveGallery(app,j)
                if(j.cancelled)throw InterruptedException()
                j.progress=100;j.phase="ready"
            }catch(t:Throwable){
                j.error=if(j.cancelled)"Cancelled" else (t.message?:"Video encoding failed").take(180)
                j.phase=if(j.cancelled)"cancelled"else "error"
                j.gallery?.let{runCatching{app.contentResolver.delete(it,null,null)}}
                j.gallery=null;j.output.delete()
            }finally{j.atlas.delete();part.delete()}
        }
        return reply(j)
    }
    fun status(json:String):String=job(json)?.let(::reply)?:errorJson("Unknown export")
    fun cancel(json:String):String{
        val j=job(json)?:return errorJson("Unknown export")
        synchronized(j){
            if(j.phase in setOf("ready","error","cancelled"))return reply(j)
            j.cancelled=true
            if(j.phase=="uploading"){j.phase="cancelled";j.atlas.delete();j.output.delete()}
            return reply(j)
        }
    }
    private fun saveGallery(context:Context,j:Job):Uri?{
        if(Build.VERSION.SDK_INT<29)return null
        var uri:Uri?=null
        try{
            val values=ContentValues().apply{
                put(MediaStore.Video.Media.DISPLAY_NAME,j.output.name)
                put(MediaStore.Video.Media.MIME_TYPE,"video/mp4")
                put(MediaStore.Video.Media.RELATIVE_PATH,Environment.DIRECTORY_MOVIES+"/XLMusic")
                put(MediaStore.Video.Media.IS_PENDING,1)
            }
            uri=context.contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI,values)?:return null
            context.contentResolver.openOutputStream(uri)?.use{out->
                j.output.inputStream().use{input->
                    val b=ByteArray(64*1024)
                    while(true){if(j.cancelled)throw InterruptedException();val n=input.read(b);if(n<0)break;out.write(b,0,n)}
                }
            }?:error("Cannot write Gallery video")
            if(j.cancelled)throw InterruptedException()
            context.contentResolver.update(uri,ContentValues().apply{put(MediaStore.Video.Media.IS_PENDING,0)},null,null)
            return uri
        }catch(t:Throwable){uri?.let{runCatching{context.contentResolver.delete(it,null,null)}};return null}
    }
    /** Only title/artist plain text is written, and only after a deliberate button press. */
    private fun query(json:String):String=JSONObject(json).optString("query")
        .replace(Regex("[\\p{Cc}\\s]+")," ").trim().take(500)

    private fun copyQuery(activity:Activity,query:String):Boolean {
        if(query.isBlank())return false
        val clipboard=activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager?:return false
        clipboard.setPrimaryClip(ClipData.newPlainText("XLMusic track",query))
        return true
    }

    // The async bridge uses a worker. Acknowledge the actual UI operation, not merely its scheduling.
    private fun onUi(activity:Activity,action:()->String):String {
        val task=FutureTask<String>{action()}
        return try{activity.runOnUiThread(task);task.get(8,TimeUnit.SECONDS)}
        catch(t:Throwable){task.cancel(false);errorJson("Не удалось выполнить действие / Action could not be completed")}
    }

    fun copyTrack(activity:Activity,json:String):String {
        val j=job(json)?:return errorJson("Unknown export")
        if(j.phase!="ready"||!j.output.isFile)return errorJson("Video not ready")
        val text=query(json)
        if(text.isBlank())return errorJson("Название трека отсутствует / No track name")
        return onUi(activity){
            if(copyQuery(activity,text))JSONObject(reply(j)).put("copied",true).toString()
            else errorJson("Не удалось скопировать / Could not copy")
        }
    }

    fun share(activity:Activity,json:String):String{
        val j=job(json)?:return errorJson("Unknown export")
        if(j.phase!="ready"||!j.output.isFile)return errorJson("Video not ready")
        val text=query(json)
        val uri=j.gallery?:FileProvider.getUriForFile(activity,"${activity.packageName}.files",j.output)
        return onUi(activity){
            // Copy the search text while XLMusic is still foreground, then open the user's chooser.
            val copied=runCatching{copyQuery(activity,text)}.getOrDefault(false)
            val intent=Intent(Intent.ACTION_SEND).apply{
                type="video/mp4";putExtra(Intent.EXTRA_STREAM,uri)
                clipData=ClipData.newRawUri("XLMusic",uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            // Never send the music itself or invoke a specific social app's private interfaces.
            activity.startActivity(Intent.createChooser(intent,"XLMusic"))
            JSONObject(reply(j)).put("copied",copied).toString()
        }
    }
}
