# JNI-мост в Rust-ядро
-keepclasseswithmembernames class com.xloneroom.xlmusic.RustCore { native <methods>; }
-keep class com.xloneroom.xlmusic.RustCore { *; }

# JavascriptInterface нельзя обфусцировать
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.xloneroom.xlmusic.MainActivity$AndroidBridge { *; }

# Виджеты создаются системой по имени из манифеста
-keep class com.xloneroom.xlmusic.widget.** { *; }
