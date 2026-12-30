package com.xloneroom.xlmusic

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private class MemoryPrefs : SharedPreferences {
    val values=HashMap<String,String?>()
    override fun getString(key:String,fallback:String?):String?=values[key]?:fallback
    override fun edit()=object:SharedPreferences.Editor{
        override fun putString(key:String,value:String?):SharedPreferences.Editor{values[key]=value;return this}
        override fun remove(key:String):SharedPreferences.Editor{values.remove(key);return this}
        override fun apply(){}
    }
}
fun main(){
    val day=SimpleDateFormat("yyyy-MM-dd",Locale.US).format(Date())
    val store=MemoryPrefs()
    store.values["xlmusic.stats.v2"]=JSONObject().put("tracks",JSONArray().put(JSONObject()
        .put("id","old").put("title","Old fixture").put("artist","Example").put("plays",12)
        .put("total",180).put("days",JSONObject().put(day,180))))
        .put("days",JSONArray().put(JSONObject().put("d",day).put("s",180))).toString()
    val ctx=object:Context(){override fun getSharedPreferences(name:String,mode:Int)=store}
    Stats.attach(ctx)
    fun track(id:String):JSONObject {
        val list=JSONObject(Stats.snapshot()).getJSONObject("day").getJSONArray("tracks")
        return (0 until list.length()).map{list.getJSONObject(it)}.first{it.getString("id")==id}
    }
    check(track("old").getInt("plays")==12)
    check(track("old").getString("playsScope")=="lifetime")
    val old="""{"id":"old","title":"Old fixture","artist":"Example","durationMs":181000}"""
    val fresh="""{"id":"fresh","title":"Fresh fixture","artist":"Example","durationMs":181000}"""
    Stats.noteStart(old);Stats.noteListening(old)
    Stats.noteStart(fresh);Stats.noteListening(fresh);Stats.noteStart(fresh);Stats.noteListening(fresh)
    check(track("old").getInt("seconds")==181 && track("old").getInt("plays")==13)
    check(track("fresh").getInt("seconds")==2 && track("fresh").getInt("plays")==2 && track("fresh").getString("playsScope")=="period")
    Stats.save()
    val saved=JSONObject(store.values["xlmusic.stats.v2"]!!).getJSONArray("tracks")
    val storedOld=(0 until saved.length()).map{saved.getJSONObject(it)}.first{it.getString("id")=="old"}
    check(storedOld.getString("legacyThrough")==day && storedOld.getJSONObject("playDays").getInt(day)==1)
    check(storedOld.getInt("plays")==13)
    println("Real Stats.kt migration: old seconds/lifetime preserved, new daily counts and persisted migration fields verified")
}
