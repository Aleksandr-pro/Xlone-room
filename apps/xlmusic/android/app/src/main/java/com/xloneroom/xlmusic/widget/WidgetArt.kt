package com.xloneroom.xlmusic.widget

import android.graphics.*
import android.util.LruCache

/** Original Vinyl Noir glass, pressed record and cover sleeves. No audio or remote images generated. */
internal object WidgetArt {
    private val cache = object : LruCache<String, Bitmap>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.allocationByteCount
    }
    private fun cached(key: String, render: () -> Bitmap): Bitmap =
        cache.get(key) ?: render().also { cache.put(key,it) }
    private fun c(v: Long) = v.toInt()
    private val gold = c(0xFFE9BD84)
    private val light = c(0xFFF9E5C3)
    private val accents = intArrayOf(c(0xFF8E5D41),c(0xFF755986),c(0xFF437B78),c(0xFF9C6550),c(0xFF5A6591))
    private fun tint(seed: String): Int = accents[(seed.hashCode() and Int.MAX_VALUE) % accents.size]
    private fun alpha(color: Int, a: Int) = (color and 0x00ffffff) or (a.coerceIn(0,255) shl 24)
    private fun p() = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private fun artworkKey(image: Bitmap?, url: String) = if (image == null) "none" else url + "|" + System.identityHashCode(image)

    fun backdrop(image: Bitmap?, url: String, seed: String, w: Int, h: Int, tone: String, cornerPx: Float): Bitmap =
        cached("bg|${artworkKey(image,url)}|$seed|$w|$h|$tone|$cornerPx") {
            val out=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
            val cv=Canvas(out)
            val paint=p()
            val rect=RectF(0f,0f,w.toFloat(),h.toFloat())
            val radius=cornerPx.coerceIn(1f,minOf(w,h)/2f)
            val path=Path().apply { addRoundRect(rect,radius,radius,Path.Direction.CW) }
            cv.clipPath(path)
            paint.shader=LinearGradient(0f,0f,w.toFloat(),h.toFloat(),intArrayOf(c(0xFF29232B),c(0xFF161722),c(0xFF0E1018)),floatArrayOf(0f,.48f,1f),Shader.TileMode.CLAMP)
            cv.drawRect(rect,paint)
            paint.shader=null
            if(image!=null){
                // Downsample to a tiny blurred color wash, never stretch the original cover itself.
                val tiny=Bitmap.createScaledBitmap(image,12,12,true)
                paint.alpha=40;cv.drawBitmap(tiny,null,rect,paint);paint.alpha=255
            }
            val accent = when(tone) { "MINI","CRATE" -> accents[1]; "STRIP" -> accents[2]; "WIDE","VINYL" -> accents[0]; else -> tint(seed) }
            paint.shader=RadialGradient(w*.78f,h*.02f,maxOf(w,h)*.7f,intArrayOf(alpha(accent,150),alpha(accent,28),0),floatArrayOf(0f,.55f,1f),Shader.TileMode.CLAMP)
            cv.drawRect(rect,paint)
            paint.shader=RadialGradient(0f,h.toFloat(),maxOf(w,h)*.68f,intArrayOf(c(0x4D986442),0),null,Shader.TileMode.CLAMP)
            cv.drawRect(rect,paint)
            paint.shader=LinearGradient(0f,0f,w.toFloat(),h.toFloat(),intArrayOf(c(0x79E7CFB5),c(0x15848BAA),c(0x5D919DBB)),null,Shader.TileMode.CLAMP)
            paint.style=Paint.Style.STROKE;paint.strokeWidth=1.5f
            cv.drawRoundRect(RectF(.9f,.9f,w-.9f,h-.9f),radius,radius,paint)
            out
        }

    fun cover(image: Bitmap?, url: String, seed: String, size: Int, record: Boolean): Bitmap =
        cached("cover|${artworkKey(image,url)}|$seed|$size|$record") {
            val out=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888)
            val cv=Canvas(out);val paint=p()
            val side=if(record) size*.70f else size*.96f
            val left=if(record) size*.025f else size*.02f
            val top=(size-side)/2f
            if(record) drawVinyl(cv,size*.68f,size*.5f,size*.31f,paint)
            val box=RectF(left,top,left+side,top+side)
            paint.color=c(0xB5000000);paint.setShadowLayer(side*.045f,0f,side*.027f,c(0xC0000000))
            cv.drawRoundRect(box,side*.095f,side*.095f,paint);paint.clearShadowLayer();paint.color=Color.WHITE
            val save=cv.save()
            cv.clipPath(Path().apply { addRoundRect(box,side*.095f,side*.095f,Path.Direction.CW) })
            if(image!=null){
                val square=minOf(image.width,image.height)
                val src=Rect((image.width-square)/2,(image.height-square)/2,(image.width+square)/2,(image.height+square)/2)
                paint.color=Color.WHITE;cv.drawBitmap(image,src,box,paint)
            }else{
                paint.shader=LinearGradient(box.left,box.top,box.right,box.bottom,c(0xFF3F3B40),c(0xFF151820),Shader.TileMode.CLAMP)
                cv.drawRect(box,paint);paint.shader=null
                paint.style=Paint.Style.STROKE;paint.strokeWidth=maxOf(.8f,side*.004f);paint.color=c(0x24F5DFCB)
                for(i in 1..14)cv.drawCircle(box.centerX(),box.centerY(),side*i/23f,paint)
                paint.style=Paint.Style.FILL;paint.color=Color.WHITE
                val initials=seed.trim().split(Regex("\\s+")).filter{it.isNotEmpty()}.take(2).joinToString(""){String(Character.toChars(it.codePointAt(0))).uppercase()}.ifBlank{"XL"}
                paint.textSize=side*.28f;paint.typeface=Typeface.create("sans-serif-medium",Typeface.BOLD);paint.textAlign=Paint.Align.CENTER
                paint.shader=LinearGradient(0f,box.top+side*.35f,0f,box.top+side*.65f,light,gold,Shader.TileMode.CLAMP)
                cv.drawText(initials,box.centerX(),box.centerY()-(paint.ascent()+paint.descent())/2,paint);paint.shader=null
            }
            cv.restoreToCount(save)
            paint.style=Paint.Style.STROKE;paint.strokeWidth=maxOf(1f,side*.007f);paint.color=c(0x55F3DDCC)
            cv.drawRoundRect(box,side*.095f,side*.095f,paint)
            out
        }

    private fun drawVinyl(cv: Canvas,x: Float,y: Float,r: Float,paint: Paint) {
        paint.color=c(0xFF080A10);paint.setShadowLayer(r*.07f,0f,r*.05f,c(0xBA000000));cv.drawCircle(x,y,r,paint);paint.clearShadowLayer()
        paint.shader=SweepGradient(x,y,intArrayOf(c(0xFF141923),c(0xFF4A5360),c(0xFF0B0E15),c(0xFF11151D),c(0xFF404853),c(0xFF090B10),c(0xFF141923)),floatArrayOf(0f,.10f,.23f,.47f,.60f,.78f,1f))
        cv.drawCircle(x,y,r-1,paint);paint.shader=null
        paint.style=Paint.Style.STROKE;paint.strokeWidth=.8f
        for(i in 0..63){paint.color=if(i%6==0)c(0x38AAB6CA) else c(0x1695A4BF);cv.drawCircle(x,y,r*(.30f+.68f*i/63),paint)}
        paint.style=Paint.Style.FILL;paint.color=Color.WHITE;paint.shader=LinearGradient(x-r*.3f,y-r*.3f,x+r*.3f,y+r*.3f,c(0xFFA66F50),light,Shader.TileMode.CLAMP)
        cv.drawCircle(x,y,r*.34f,paint);paint.shader=null;paint.color=c(0xFF1F161B);cv.drawCircle(x,y,maxOf(1.5f,r*.039f),paint)
    }
}
