# Мост в JavaScript должен остаться доступным из WebView.
-keepclassmembers class com.xloneroom.kontur.MainActivity$Bridge {
    public *;
}
-keepattributes JavascriptInterface
