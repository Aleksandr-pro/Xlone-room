// JVM test-only Android preference stub. Never included in the Android app.
package android.content

open class Context {
    companion object { const val MODE_PRIVATE=0 }
    open val applicationContext: Context get()=this
    open fun getSharedPreferences(name: String,mode: Int): SharedPreferences=error("not implemented")
}
interface SharedPreferences {
    fun getString(key: String, fallback: String?): String?
    fun edit(): Editor
    interface Editor {
        fun putString(key: String,value: String?): Editor
        fun remove(key: String): Editor
        fun apply()
    }
}
