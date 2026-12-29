plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Версию задаёт CI из номера сборки: иначе каждый APK назывался бы 1.0.0
// и обновиться поверх предыдущего было бы нельзя.
val xlVersionName = (project.findProperty("xlVersionName") as String?) ?: "1.0.0"
val xlVersionCode = ((project.findProperty("xlVersionCode") as String?) ?: "1").toInt()

android {
    namespace = "com.xloneroom.xlmusic"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.xloneroom.xlmusic"
        minSdk = 24
        targetSdk = 35
        versionCode = xlVersionCode
        versionName = xlVersionName
        resourceConfigurations += listOf("ru", "en")
        // Ровно те ABI, под которые собирается ядро: без x86 лишних
        // нативных копий Tesseract в APK не будет.
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
        }
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                storeFile = file(ksPath)
                // Постоянный ключ лежит как PKCS12: подпись не меняется от сборки
                // к сборке, поэтому обновление ставится поверх без удаления.
                storeType = System.getenv("KEYSTORE_TYPE") ?: "JKS"
                storePassword = System.getenv("KEYSTORE_PASS") ?: "xloneroom"
                keyAlias = System.getenv("KEY_ALIAS") ?: "xlmusic"
                keyPassword = System.getenv("KEY_PASS") ?: "xloneroom"
            }
        }
    }

    buildTypes {
        release {
            // R8 держим выключенным: JNI-мост и JavascriptInterface ломаются
            // от обфускации, а размер APK и без неё небольшой.
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            val ksPath = System.getenv("KEYSTORE_PATH")
            signingConfig = if (!ksPath.isNullOrBlank()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf("META-INF/*.kotlin_module")
        }
        // Tesseract4Android < 5.x распаковывает .so при первом запуске:
        // без этого флага библиотеки не находятся на части устройств.
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

dependencies {
    // Только то, что реально нужно: без Compose и Room — логика живёт в ядре.
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.media:media:1.7.0")
    // ExoPlayer: поток каталога иногда приходит как HLS (fMP4), обычный
    // MediaPlayer такое не открывает. Тянет и mp3, и m4a, и m3u8.
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.exifinterface:exifinterface:1.3.7")
    // OCR скриншота: Tesseract 5 с русской и английской моделями.
    implementation("cz.adaptech.tesseract4android:tesseract4android:4.9.0")
}
