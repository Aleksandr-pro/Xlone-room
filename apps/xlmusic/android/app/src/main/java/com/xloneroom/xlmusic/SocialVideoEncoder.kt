package com.xloneroom.xlmusic

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.opengl.GLUtils
import android.os.SystemClock
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.cos
import kotlin.math.sin

/** Native encoder of _silent_ visual clips. No audio capture, decoder, URL or media-stream input. */
internal object SocialVideoEncoder {
    const val WIDTH=720
    const val HEIGHT=1280
    const val FPS=SocialVideoPolicy.FPS

    fun encode(atlas: Bitmap, out: File, theme: String, seconds: Int, quality:Int, cancelled: ()->Boolean, progress:(Int)->Unit) {
        val width=quality;val height=SocialVideoPolicy.height(quality)
        require(atlas.width==width && atlas.height==height*2 && seconds in SocialVideoPolicy.durations)
        val format=MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC,width,height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE,SocialVideoPolicy.bitrate(seconds,quality))
            setInteger(MediaFormat.KEY_FRAME_RATE,FPS)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1)
            setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
        }
        val codec=MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        var input:Surface?=null
        var gl:EncoderSurface?=null
        var muxer:MediaMuxer?=null
        var codecRunning=false
        var muxStarted=false
        var track=-1
        var framesWritten=0
        var success=false
        var lastTime=-1L
        val frame=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
        val scene=FrameScene(atlas,frame,theme)
        val info=MediaCodec.BufferInfo()
        fun checkCancel(){if(cancelled())throw InterruptedException("Cancelled")}
        fun drain(end:Boolean):Boolean {
            val started=SystemClock.elapsedRealtime()
            while(true){
                checkCancel()
                val index=codec.dequeueOutputBuffer(info,if(end)10_000L else 0L)
                when {
                    index==MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if(!end)return false
                        check(SystemClock.elapsedRealtime()-started<20_000){"Encoder did not finish"}
                    }
                    index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        check(!muxStarted){"Encoder format changed twice"}
                        track=muxer!!.addTrack(codec.outputFormat)
                        muxer!!.start();muxStarted=true
                    }
                    index>=0 -> {
                        val eos=(info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0
                        try{
                            if(info.size>0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                                check(muxStarted && track>=0){"Missing video format"}
                                val buffer=codec.getOutputBuffer(index)?:error("Missing encoder buffer")
                                buffer.position(info.offset);buffer.limit(info.offset+info.size)
                                // Baseline H.264 has no B-frame reordering. Reject nonmonotonic vendor timestamps.
                                check(info.presentationTimeUs>=lastTime){"Unexpected video timestamp"}
                                muxer!!.writeSampleData(track,buffer,info)
                                lastTime=info.presentationTimeUs;framesWritten++
                            }
                        }finally{codec.releaseOutputBuffer(index,false)}
                        if(eos)return true
                    }
                }
            }
        }
        try {
            codec.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE)
            val surface=codec.createInputSurface()
            input=surface
            codec.start();codecRunning=true
            val fileMuxer=MediaMuxer(out.absolutePath,MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer=fileMuxer
            val renderer=EncoderSurface(surface,width,height)
            gl=renderer
            val count=SocialVideoPolicy.frames(seconds)
            val started=SystemClock.elapsedRealtime()
            for(i in 0 until count){
                checkCancel()
                check(SystemClock.elapsedRealtime()-started<SocialVideoPolicy.timeoutMs(seconds)){"Video rendering timed out"}
                drain(false)
                scene.draw(i.toDouble()/FPS)
                renderer.draw(frame,SocialVideoPolicy.timestampNs(i))
                drain(false)
                if(i%6==0)progress(10+((i+1)*83/count))
            }
            codec.signalEndOfInputStream()
            check(drain(true)){"Encoder end-of-stream missing"}
            check(muxStarted && framesWritten>0){"No video frames encoded"}
            fileMuxer.stop();muxStarted=false
            success=true
        }finally{
            runCatching{gl?.close()}
            runCatching{input?.release()}
            if(codecRunning)runCatching{codec.stop()}
            runCatching{codec.release()}
            if(muxStarted)runCatching{muxer?.stop()}
            runCatching{muxer?.release()}
            frame.recycle()
            if(!success)out.delete()
        }
        validate(out,seconds,width,height)
    }

    /** Check that the MP4 contains only the expected AVC visual track and correct duration. */
    private fun validate(file:File,seconds:Int,width:Int,height:Int){
        check(file.isFile&&file.length()>1024){"Video was not saved"}
        val ex=MediaExtractor()
        try{
            ex.setDataSource(file.absolutePath)
            check(ex.trackCount==1){"Unexpected audio or extra track"}
            val f=ex.getTrackFormat(0)
            check(f.getString(MediaFormat.KEY_MIME)==MediaFormat.MIMETYPE_VIDEO_AVC){"Video is not H.264"}
            check(f.getInteger(MediaFormat.KEY_WIDTH)==width&&f.getInteger(MediaFormat.KEY_HEIGHT)==height){"Incorrect video size"}
            if(f.containsKey(MediaFormat.KEY_DURATION)){
                val duration=f.getLong(MediaFormat.KEY_DURATION)
                check(kotlin.math.abs(duration-seconds*1_000_000L)<=350_000L){"Incorrect video duration"}
            }
        }finally{ex.release()}
    }

    /** Two prepared Canvas layers and procedural movement shared with the web preview. */
    private class FrameScene(val atlas:Bitmap,frame:Bitmap,theme:String){
        val c=Canvas(frame)
        val p=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val scale=frame.width.toFloat()/WIDTH
        val background=Rect(0,0,atlas.width,atlas.height/2)
        val foreground=Rect(0,atlas.height/2,atlas.width,atlas.height)
        val moving=RectF();val recordClip=Path().apply{addCircle(360f,452f,281f,Path.Direction.CW)}
        val key=theme
        val cinematic=theme in setOf("night","dream","vinyl","minimal")
        val dst=Rect(0,0,WIDTH,HEIGHT)
        val palette=when(theme){
            "night"->intArrayOf(Color.parseColor("#8EB4FF"),Color.parseColor("#F5D7B5"),Color.parseColor("#D58B82"))
            "dream"->intArrayOf(Color.parseColor("#FFC8A3"),Color.parseColor("#FFEDD6"),Color.parseColor("#FFCE9E"))
            "vinyl"->intArrayOf(Color.parseColor("#F4B97B"),Color.parseColor("#FFF1D0"),Color.parseColor("#F0B976"))
            "minimal"->intArrayOf(Color.parseColor("#BBD6F5"),Color.parseColor("#F7F4ED"),Color.parseColor("#BBD6F5"))
            "aurora"->intArrayOf(Color.parseColor("#A6E4DE"),Color.parseColor("#E3F4FD"),Color.parseColor("#8E73FF"))
            "dusk"->intArrayOf(Color.parseColor("#FFBA83"),Color.parseColor("#FFF1D2"),Color.parseColor("#E87568"))
            "blue"->intArrayOf(Color.parseColor("#6CC9EE"),Color.parseColor("#D9F6FF"),Color.parseColor("#5279BE"))
            else->intArrayOf(Color.parseColor("#E6AE76"),Color.parseColor("#FCE5BE"),Color.parseColor("#5279BE"))
        }
        fun alpha(color:Int,a:Double)=(color and 0x00ffffff) or ((a*255).toInt().coerceIn(0,255) shl 24)
        fun pool(x:Double,y:Double,r:Float,color:Int,a:Double){
            p.color=Color.WHITE;p.style=Paint.Style.FILL
            p.shader=RadialGradient(x.toFloat(),y.toFloat(),r,intArrayOf(alpha(color,a),alpha(color,a*.33),alpha(color,0.0)),floatArrayOf(0f,.5f,1f),Shader.TileMode.CLAMP)
            c.drawRect(0f,0f,WIDTH.toFloat(),HEIGHT.toFloat(),p);p.shader=null
        }
        private fun drawCinema(t:Double){
            val phase=t*Math.PI/4
            val z=if(key=="vinyl")1.0 else 1.075+.025*sin(phase)
            val dx=if(key=="vinyl")0.0 else sin(phase)*12
            val dy=if(key=="vinyl")0.0 else cos(phase)*17
            val left=((WIDTH-WIDTH*z)/2+dx).toFloat();val top=((HEIGHT-HEIGHT*z)/2+dy).toFloat()
            moving.set(left,top,left+(WIDTH*z).toFloat(),top+(HEIGHT*z).toFloat())
            c.drawBitmap(atlas,background,moving,p)
            if(key=="vinyl"){
                c.save();c.clipPath(recordClip);c.rotate((t*45%360).toFloat(),360f,452f);c.drawBitmap(atlas,background,dst,p);c.restore()
            }
            p.strokeCap=Paint.Cap.ROUND
            when(key){
                "night"->{
                    for(i in 0 until 42){
                        val speed=1+i%4
                        val x=((i*143.9+sin(phase+i)*68+WIDTH)%WIDTH).toFloat()
                        val y=((i*167.3+phase/(2*Math.PI)*HEIGHT*speed)%HEIGHT+HEIGHT).rem(HEIGHT).toFloat()
                        p.strokeWidth=(.7+i%3*.65).toFloat()
                        p.color=alpha(if(i%4==0)Color.parseColor("#FAD5AE")else palette[0],.08+i%5*.032)
                        c.drawLine(x,y,x-6-i%4*2,y+9+i%6*8,p)
                    }
                    pool(310+sin(phase)*105,590.0,235f,palette[2],.08)
                }
                "dream"->{
                    pool(480+sin(phase)*44,400+cos(phase)*32,330f,palette[2],.12)
                    for(i in 0 until 32){
                        val x=(90+(i*97.1)%540).toFloat();val y=(650+(i*39.8)%510).toFloat()
                        p.color=alpha(palette[1],.03+.07*(.5+.5*sin(phase+i*.8)));p.strokeWidth=(1+i%2).toFloat()
                        c.drawLine(x-8-i%7*4,y,x+8+i%7*4,y,p)
                    }
                }
                "vinyl"->pool(360+cos(phase)*190,452+sin(phase)*180,230f,palette[2],.13)
                else->pool(360+sin(phase)*245,395+cos(phase)*140,405f,palette[0],.15)
            }
            for(i in 0 until 19){
                val x=((i*153.23+35+sin(phase+i)*52+WIDTH)%WIDTH).toFloat()
                val y=((i*96.71+80+cos(phase+i*.3)*42+HEIGHT)%HEIGHT).toFloat()
                p.color=alpha(palette[1],.035+.11*(.5+.5*sin(phase+i)));c.drawCircle(x,y,(1+i%3*.8).toFloat(),p)
            }
            val intro=minOf(1.0,t/.75);val rem=1-intro;val ease=1-rem*rem*rem
            p.color=Color.WHITE;p.alpha=((.6+.4*ease)*255).toInt()
            c.save();c.translate(0f,((1-ease)*14).toFloat());c.drawBitmap(atlas,foreground,dst,p);c.restore();p.alpha=255
        }
        fun draw(t:Double){
            p.color=Color.WHITE;p.style=Paint.Style.FILL;p.shader=null
            c.save();c.scale(scale,scale)
            if(cinematic){drawCinema(t);c.restore();return}
            c.drawBitmap(atlas,background,dst,p)
            val q=t*.7
            pool(360+sin(q*.58)*280,260+cos(q*.43)*145,390f,palette[0],.13)
            pool(100+cos(q*.57)*90,930+sin(q*.35)*120,360f,palette[2],.15)
            p.strokeWidth=1.8f;p.style=Paint.Style.STROKE;p.color=alpha(palette[0],.12)
            for(i in 0..4){
                val angle=q*.18+i*.16
                c.save();c.rotate((angle*180/Math.PI).toFloat(),360f,455f)
                val rx=260f+i*21;val ry=184f+i*28
                c.drawOval(RectF(360-rx,455-ry,360+rx,455+ry),p);c.restore()
            }
            p.style=Paint.Style.FILL
            for(i in 0 until 38){
                val x=((i*173.17+31+12*t*(1+i%3))%WIDTH+WIDTH)%WIDTH
                val y=((i*97.71+sin(t*.35+i)*28-16*t)%HEIGHT+HEIGHT)%HEIGHT
                val a=.10+.25*(.5+.5*sin(t*.8+i*1.7))
                p.color=alpha(if(i%5==0)palette[1]else palette[0],a)
                c.drawCircle(x.toFloat(),y.toFloat(),(1+(i%4)*.68).toFloat(),p)
            }
            // Decorative kinetic bars, using the same formula as the Canvas preview.
            for(i in 0 until 54){
                val env=.28+.72*kotlin.math.abs(sin(i*.19+.8)*cos(i*.071))
                val amp=.35+.65*kotlin.math.abs(sin(t*2.7+i*.51)*cos(t*1.4-i*.22))
                val h=(6+env*amp*38).toFloat();val x=(77+i*10.5).toFloat()
                p.color=alpha(if(i<27)palette[0]else palette[1],if(i<27).65 else .29)
                c.drawRoundRect(x,976-h/2,x+4.5f,976+h/2,2.2f,2.2f,p)
            }
            p.color=Color.WHITE;p.shader=null
            c.drawBitmap(atlas,foreground,dst,p);c.restore()
        }
    }

    /** EGL recordable surface so MediaCodec receives exact frame timestamps. */
    private class EncoderSurface(surface:Surface,val width:Int,val height:Int):AutoCloseable {
        private var display:EGLDisplay=EGL14.EGL_NO_DISPLAY
        private var context:EGLContext=EGL14.EGL_NO_CONTEXT
        private var window:EGLSurface=EGL14.EGL_NO_SURFACE
        private var program=0
        private var tex=0
        private var pos=0
        private var uv=0
        private var sampler=0
        private var initialized=false
        private val vertices=ByteBuffer.allocateDirect(4*4*4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply{
            // Bottom-left GL origin; Bitmap row zero is top.
            put(floatArrayOf(-1f,-1f,0f,1f, 1f,-1f,1f,1f, -1f,1f,0f,0f, 1f,1f,1f,0f));position(0)
        }
        init {
            try{
                display=EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
                check(display!=EGL14.EGL_NO_DISPLAY){"No EGL display"}
                val version=IntArray(2)
                check(EGL14.eglInitialize(display,version,0,version,1)){"EGL init failed"}
                val attrs=intArrayOf(EGL14.EGL_RED_SIZE,8,EGL14.EGL_GREEN_SIZE,8,EGL14.EGL_BLUE_SIZE,8,EGL14.EGL_ALPHA_SIZE,8,EGL14.EGL_SURFACE_TYPE,EGL14.EGL_WINDOW_BIT,EGL14.EGL_RENDERABLE_TYPE,EGL14.EGL_OPENGL_ES2_BIT,EGLExt.EGL_RECORDABLE_ANDROID,1,EGL14.EGL_NONE)
                val configs=arrayOfNulls<EGLConfig>(1);val num=IntArray(1)
                check(EGL14.eglChooseConfig(display,attrs,0,configs,0,1,num,0)&&num[0]>0){"No recordable surface"}
                val config=configs[0]?:error("No EGL config")
                context=EGL14.eglCreateContext(display,config,EGL14.EGL_NO_CONTEXT,intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION,2,EGL14.EGL_NONE),0)
                check(context!=EGL14.EGL_NO_CONTEXT){"EGL context failed"}
                window=EGL14.eglCreateWindowSurface(display,config,surface,intArrayOf(EGL14.EGL_NONE),0)
                check(window!=EGL14.EGL_NO_SURFACE){"EGL encoder surface failed"}
                check(EGL14.eglMakeCurrent(display,window,window,context)){"EGL make current failed"}
                val vs=shader(GLES20.GL_VERTEX_SHADER,"attribute vec2 aPos; attribute vec2 aUv; varying vec2 vUv; void main(){gl_Position=vec4(aPos,0.0,1.0);vUv=aUv;}")
                val fs=shader(GLES20.GL_FRAGMENT_SHADER,"precision mediump float; varying vec2 vUv; uniform sampler2D uTex; void main(){gl_FragColor=texture2D(uTex,vUv);}")
                program=GLES20.glCreateProgram();GLES20.glAttachShader(program,vs);GLES20.glAttachShader(program,fs);GLES20.glLinkProgram(program)
                val ok=IntArray(1);GLES20.glGetProgramiv(program,GLES20.GL_LINK_STATUS,ok,0)
                GLES20.glDeleteShader(vs);GLES20.glDeleteShader(fs)
                check(ok[0]!=0){"Video shader link failed"}
                pos=GLES20.glGetAttribLocation(program,"aPos");uv=GLES20.glGetAttribLocation(program,"aUv");sampler=GLES20.glGetUniformLocation(program,"uTex")
                check(pos>=0&&uv>=0&&sampler>=0)
                val id=IntArray(1);GLES20.glGenTextures(1,id,0);tex=id[0]
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,tex)
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR)
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR)
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_S,GLES20.GL_CLAMP_TO_EDGE)
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_T,GLES20.GL_CLAMP_TO_EDGE)
                GLES20.glViewport(0,0,width,height)
            }catch(t:Throwable){close();throw t}
        }
        private fun shader(type:Int,source:String):Int{
            val s=GLES20.glCreateShader(type);GLES20.glShaderSource(s,source);GLES20.glCompileShader(s)
            val ok=IntArray(1);GLES20.glGetShaderiv(s,GLES20.GL_COMPILE_STATUS,ok,0)
            if(ok[0]==0){GLES20.glDeleteShader(s);error("Video shader compile failed")}
            return s
        }
        fun draw(bitmap:Bitmap,ns:Long){
            GLES20.glUseProgram(program);GLES20.glActiveTexture(GLES20.GL_TEXTURE0);GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,tex)
            if(!initialized){GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,bitmap,0);initialized=true}
            else GLUtils.texSubImage2D(GLES20.GL_TEXTURE_2D,0,0,0,bitmap)
            GLES20.glUniform1i(sampler,0)
            vertices.position(0);GLES20.glVertexAttribPointer(pos,2,GLES20.GL_FLOAT,false,16,vertices)
            vertices.position(2);GLES20.glVertexAttribPointer(uv,2,GLES20.GL_FLOAT,false,16,vertices)
            GLES20.glEnableVertexAttribArray(pos);GLES20.glEnableVertexAttribArray(uv)
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP,0,4)
            check(GLES20.glGetError()==GLES20.GL_NO_ERROR){"Video frame drawing failed"}
            check(EGLExt.eglPresentationTimeANDROID(display,window,ns)){"Video frame timestamp failed"}
            check(EGL14.eglSwapBuffers(display,window)){"Encoder surface swap failed"}
        }
        override fun close(){
            if(display==EGL14.EGL_NO_DISPLAY)return
            if(window!=EGL14.EGL_NO_SURFACE&&context!=EGL14.EGL_NO_CONTEXT){
                if(EGL14.eglMakeCurrent(display,window,window,context)){
                    if(tex!=0)GLES20.glDeleteTextures(1,intArrayOf(tex),0)
                    if(program!=0)GLES20.glDeleteProgram(program)
                }
            }
            EGL14.eglMakeCurrent(display,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_CONTEXT)
            if(window!=EGL14.EGL_NO_SURFACE)EGL14.eglDestroySurface(display,window)
            if(context!=EGL14.EGL_NO_CONTEXT)EGL14.eglDestroyContext(display,context)
            EGL14.eglReleaseThread();EGL14.eglTerminate(display)
            display=EGL14.EGL_NO_DISPLAY
        }
    }
}
