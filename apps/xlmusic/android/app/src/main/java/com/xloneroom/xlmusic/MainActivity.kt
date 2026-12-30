package com.xloneroom.xlmusic

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import com.xloneroom.xlmusic.widget.WidgetSupport
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.util.concurrent.Executors

/**
 * Нативный хост XLMusic.
 *
 * Оболочка на Kotlin + Rust-ядро + WebView-интерфейс из ассетов APK — то есть
 * обычное нативное приложение (не PWA): работает офлайн, ставится из APK,
 * имеет виджеты, foreground-сервис и системный экран блокировки.
 */
class MainActivity : Activity() {

    companion object {
        private const val HOST = "xlmusic.local"
        private const val BASE_URL = "https://$HOST/index.html"
        private const val FILE_PICKER_CODE = 2001
        private const val IMAGE_PICKER_CODE = 2002
        private const val MAX_IMPORT_BYTES = 4 * 1024 * 1024
        const val EXTRA_DEEPLINK = "xlmusic_deeplink"
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private var pageReady = false

    /** Сетевые вызовы из JS идут здесь, чтобы не замораживать WebView-поток. */
    private val bridgePool = Executors.newFixedThreadPool(4)
    private val pendingEvents = ArrayList<String>()
    private var lastStateJson = "{}"

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val state = intent?.getStringExtra(PlaybackService.EXTRA_STATE) ?: return
            lastStateJson = state
            pushEvent("playerState", state)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Ключи сервисов лежат в файловом хранилище — Net читает их сам,
        // чтобы плеер мог получить полный поток без участия интерфейса.
        Net.attach(this)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        rootContainer = FrameLayout(this)
        rootContainer.setBackgroundColor(0xFF07070B.toInt())
        rootContainer.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom,
                )
            }
            insets
        }

        webView = createWebView()
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(rootContainer)
        rootContainer.requestApplyInsets()
        webView.loadUrl(BASE_URL)

        registerStateReceiver()
        requestNotificationPermission()
        handleIntent(intent)
        WidgetSupport.updateAll(this)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        if (intent == null) return
        if (Intent.ACTION_SEND == intent.action) {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!text.isNullOrEmpty()) {
                pushEvent("shared", text)
            }
            return
        }
        val deeplink = intent.getStringExtra(EXTRA_DEEPLINK) ?: return
        when {
            deeplink.startsWith("playlist:") -> pushEvent("openPlaylistName", deeplink.removePrefix("playlist:"))
            deeplink == "openMix" -> pushEvent("openMix", "")
            deeplink == "openLibrary" -> pushEvent("openLibrary", "")
            else -> pushEvent("deeplink", deeplink)
        }
    }

    private fun registerStateReceiver() {
        val filter = IntentFilter(PlaybackService.ACTION_STATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(stateReceiver, filter)
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3101)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val view = WebView(this)
        view.setBackgroundColor(0xFF07070B.toInt())
        val settings = view.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)
        settings.userAgentString = "${settings.userAgentString} XLMusic/1.0"

        view.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                pageReady = true
                flushEvents()
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?,
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host != HOST) return super.shouldInterceptRequest(view, request)
                var path = url.path?.trimStart('/') ?: ""
                if (path.isEmpty()) path = "index.html"
                return try {
                    val stream: InputStream = assets.open("public/$path")
                    val headers = mapOf(
                        "Access-Control-Allow-Origin" to "*",
                        "Cache-Control" to "no-cache",
                    )
                    WebResourceResponse(guessMimeType(path), "UTF-8", 200, "OK", headers, stream)
                } catch (t: Throwable) {
                    WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        404,
                        "Not Found",
                        emptyMap(),
                        ByteArrayInputStream(ByteArray(0)),
                    )
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: android.webkit.WebResourceError?,
            ) {
                if (request?.isForMainFrame == true) {
                    view?.loadUrl(BASE_URL)
                }
            }
        }

        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                return false
            }
        }
        return view
    }

    private fun pushEvent(name: String, payload: String) {
        val script = "window.XLMusicNative && window.XLMusicNative.onNativeEvent && " +
            "window.XLMusicNative.onNativeEvent(${JSONObject.quote(name)}, ${JSONObject.quote(payload)})"
        runOnUiThread {
            if (pageReady) {
                webView.evaluateJavascript(script, null)
            } else {
                pendingEvents.add(script)
            }
        }
    }

    private fun flushEvents() {
        if (pendingEvents.isEmpty()) return
        val copy = pendingEvents.toList()
        pendingEvents.clear()
        copy.forEach { script -> webView.evaluateJavascript(script, null) }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!pageReady) {
            super.onBackPressed()
            return
        }
        val script = "(function(){try{return window.__xlBack?String(window.__xlBack()):'false'}catch(e){return 'false'}})()"
        webView.evaluateJavascript(script) { value ->
            val handled = value != null && value.contains("true")
            if (!handled) {
                @Suppress("DEPRECATION")
                super.onBackPressed()
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_PICKER_CODE) {
            if (resultCode == RESULT_OK && data?.data != null) {
                val uri = data.data!!
                Thread {
                    val payload = try {
                        val name = queryDisplayName(uri)
                        val content = readText(uri)
                        JSONObject().put("name", name).put("content", content).toString()
                    } catch (t: Throwable) {
                        JSONObject().put("error", t.message ?: "read failed").toString()
                    }
                    pushEvent("filePicked", payload)
                }.start()
            }
            return
        }
        if (requestCode == IMAGE_PICKER_CODE) {
            // Отмена тоже приходит событием: иначе ожидание висело бы до таймаута.
            val payload = if (resultCode == RESULT_OK && data?.data != null) {
                JSONObject().put("uri", data.data!!.toString()).toString()
            } else {
                JSONObject().toString()
            }
            pushEvent("imagePicked", payload)
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun queryDisplayName(uri: Uri): String {
        var name = "playlist.txt"
        try {
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val index = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (index >= 0 && cursor.moveToFirst()) {
                    name = cursor.getString(index) ?: name
                }
            }
        } catch (t: Throwable) {
            // оставим имя по умолчанию
        }
        return name
    }

    private fun readText(uri: Uri): String {
        val stream = contentResolver.openInputStream(uri) ?: throw IllegalStateException("Нет доступа к файлу")
        return stream.use { input ->
            val bytes = ByteArray(MAX_IMPORT_BYTES)
            var total = 0
            while (total < bytes.size) {
                val read = input.read(bytes, total, bytes.size - total)
                if (read <= 0) break
                total += read
            }
            String(bytes, 0, total, Charsets.UTF_8)
        }
    }

    private fun guessMimeType(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/json"
            lower.endsWith(".woff2") -> "font/woff2"
            else -> "application/octet-stream"
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(stateReceiver)
        } catch (t: Throwable) {
            // не был зарегистрирован
        }
        Ocr.release()
        webView.destroy()
        super.onDestroy()
    }

    inner class AndroidBridge {

        @JavascriptInterface
        fun core(request: String): String = RustCore.dispatch(request)

        @JavascriptInterface
        fun search(query: String, sources: String): String = Net.search(query, sources)

        /**
         * Асинхронный мост: JS получает ответ колбэком window.__xlAsync(id, json).
         * Синхронный вызов из @JavascriptInterface блокировал бы поток интерфейса
         * на всё время сетевого запроса — из-за этого не нажимались вкладки.
         */
        @JavascriptInterface
        fun callAsync(method: String, payload: String, requestId: String) {
            bridgePool.execute {
                val result = try {
                    when (method) {
                        "search" -> {
                            val request = JSONObject(payload)
                            Net.search(
                                request.optString("query"),
                                request.optString("sources"),
                                request.optString("secrets", "{}"),
                            )
                        }
                        "probe" -> {
                            val request = JSONObject(payload)
                            Net.probe(request.optString("sources"), request.optString("secrets", "{}"))
                        }
                        "httpPost" -> {
                            val request = JSONObject(payload)
                            Net.httpPost(
                                request.optString("url"),
                                request.optString("body"),
                                request.optString("headers", "{}"),
                            )
                        }
                        "audit" -> {
                            val request = JSONObject(payload)
                            Net.auditPlayback(
                                request.optString("query"),
                                request.optInt("limit", 12),
                            )
                        }
                        "shareStory" -> ShareCard.share(this@MainActivity, payload)
                        "storyArtwork" -> ShareCard.posterArtwork(payload)
                        "storyPngStart" -> ShareCard.startPrepared(this@MainActivity, payload)
                        "storyPngChunk" -> ShareCard.appendPrepared(payload)
                        "storyPngFinish" -> ShareCard.finishPrepared(this@MainActivity, payload)
                        "storyPngCancel" -> ShareCard.cancelPrepared(payload)
                        "socialVideoStart" -> SocialVideo.start(this@MainActivity, payload)
                        "socialVideoChunk" -> SocialVideo.chunk(payload)
                        "socialVideoCommit" -> SocialVideo.commit(this@MainActivity, payload)
                        "socialVideoStatus" -> SocialVideo.status(payload)
                        "socialVideoCancel" -> SocialVideo.cancel(payload)
                        "socialVideoShare" -> SocialVideo.share(this@MainActivity, payload)
                        "socialVideoCopyTrack" -> SocialVideo.copyTrack(this@MainActivity, payload)
                        "stats" -> {
                            Stats.attach(this@MainActivity)
                            Stats.snapshot()
                        }
                        "statsReset" -> {
                            Stats.attach(this@MainActivity)
                            Stats.reset()
                            JSONObject().put("ok", true).toString()
                        }
                        "verify" -> {
                            val request = JSONObject(payload)
                            Net.verifyBatch(request.optJSONArray("tracks")?.toString() ?: "[]", request.optInt("limit", 14))
                        }
                        "resolveStream" -> Net.resolveStream(payload)
                        "httpGet" -> Net.httpGet(payload)
                        // Распознавание скриншота: тяжёлая нативная работа, всегда в фоне.
                        "ocrImage" -> Ocr.recognize(this@MainActivity, payload)
                        else -> JSONObject().put("ok", false).put("error", "unknown method: $method").toString()
                    }
                } catch (t: Throwable) {
                    JSONObject().put("ok", false).put("error", t.message ?: t.toString()).toString()
                }
                // result — готовый JSON-текст. В JS он должен прийти СТРОКОЙ:
                // иначе window.__xlAsync получает объект, а JSON.parse(object)
                // падает с «[object Object] is not valid JSON» и поиск пустеет.
                val script = "window.__xlAsync && window.__xlAsync(" +
                    JSONObject.quote(requestId) + ", " + JSONObject.quote(result) + ")"
                runOnUiThread {
                    if (pageReady) {
                        webView.evaluateJavascript(script, null)
                    } else {
                        pendingEvents.add(script)
                    }
                }
            }
        }

        @JavascriptInterface
        fun resolveStream(trackJson: String): String = Net.resolveStream(trackJson)

        @JavascriptInterface
        fun httpGet(url: String): String = Net.httpGet(url)

        @JavascriptInterface
        fun storageRead(key: String): String? = Storage.read(this@MainActivity, key)

        @JavascriptInterface
        fun storageWrite(key: String, value: String) {
            Storage.write(this@MainActivity, key, value)
        }

        @JavascriptInterface
        fun playerCommand(json: String) {
            PlaybackService.sendCommand(this@MainActivity, json)
        }

        @JavascriptInterface
        fun playerState(): String {
            PlaybackService.sendCommand(this@MainActivity, """{"action":"state"}""")
            return lastStateJson
        }

        @JavascriptInterface
        fun setWidgetSummary(json: String) {
            WidgetSupport.saveSummary(this@MainActivity, json)
        }

        @JavascriptInterface
        fun pinWidget(kind: String): Boolean = WidgetSupport.requestPin(this@MainActivity, kind)

        @JavascriptInterface
        fun refreshWidgets() {
            WidgetSupport.updateAll(this@MainActivity)
        }

        @JavascriptInterface
        fun exportFile(name: String, mime: String, content: String) {
            try {
                val cleanName = name.replace(Regex("[^a-zA-Z0-9._\\- ]"), "_")
                val bytes = content.toByteArray(Charsets.UTF_8)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(
                            MediaStore.Downloads.RELATIVE_PATH,
                            "${Environment.DIRECTORY_DOWNLOADS}/XLMusic",
                        )
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Не удалось создать файл")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                } else {
                    val dir = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "XLMusic")
                    if (!dir.exists()) dir.mkdirs()
                    FileOutputStream(File(dir, cleanName)).use { it.write(bytes) }
                }
                showToast("Сохранено: Загрузки/XLMusic/$cleanName")
            } catch (t: Throwable) {
                showToast("Ошибка сохранения: ${t.message}")
            }
        }

        @JavascriptInterface
        fun pickFile() {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            arrayOf("text/plain", "text/csv", "application/json", "audio/x-mpegurl"),
                        )
                    }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, FILE_PICKER_CODE)
                } catch (t: Throwable) {
                    showToast("Не удалось открыть выбор файла")
                }
            }
        }

        @JavascriptInterface
        fun pickImage() {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, IMAGE_PICKER_CODE)
                } catch (t: Throwable) {
                    showToast("Не удалось открыть галерею")
                }
            }
        }

        @JavascriptInterface
        fun shareText(text: String) {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    startActivity(Intent.createChooser(intent, "Поделиться"))
                } catch (t: Throwable) {
                    showToast("Нет приложений для отправки")
                }
            }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (t: Throwable) {
                    showToast("Не удалось открыть ссылку")
                }
            }
        }

        @JavascriptInterface
        fun toast(message: String) {
            showToast(message)
        }

        @JavascriptInterface
        fun platform(): String {
            val info = JSONObject()
                .put("sdk", Build.VERSION.SDK_INT)
                .put("device", Build.MODEL)
                .put("android", Build.VERSION.RELEASE)
                .put("coreVersion", RustCore.version())
                .put("coreLoaded", RustCore.isLoaded())
                .put("version", appVersionName())
                .put("versionCode", appVersionCode())
            return info.toString()
        }
    }

    private fun appVersionName(): String = try {
        packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
    } catch (t: Throwable) {
        "1.0.0"
    }

    private fun appVersionCode(): Int = try {
        val info = packageManager.getPackageInfo(packageName, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode.toInt()
        } else {
            @Suppress("DEPRECATION")
            info.versionCode
        }
    } catch (t: Throwable) {
        1
    }

    private fun showToast(message: String) {
        runOnUiThread {
            Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        }
    }
}
