# Xlone 1C — WebView + AndroidBridge: не вырезать мост и MainActivity.
-keep class com.xloneroom.xlone1c.MainActivity { *; }
-keep class com.xloneroom.xlone1c.MainActivity$AndroidBridge { *; }
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
