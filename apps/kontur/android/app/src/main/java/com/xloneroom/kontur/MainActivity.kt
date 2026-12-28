package com.xloneroom.kontur

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.InputStream

/**
 * Нативная оболочка «Контура».
 *
 * Внутри — Rust-ядро в WebAssembly и интерфейс на HTML/CSS. Оболочка даёт то,
 * чего нет у веба: «Поделиться», импорт файла, установку обновления поверх
 * старой версии и системную кнопку «Назад».
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private var downloadId: Long = -1
    private var pendingApk: File? = null

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != downloadId) return
            pendingApk?.let { installApk(it) }
        }
    }

    companion object {
        private const val HOST = "kontur.local"
        private const val BASE_URL = "https://$HOST/index.html"
        private const val PICK_FILE_CODE = 2001
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val container = FrameLayout(this)
        container.setBackgroundColor(0xFFF4F6F7.toInt())
        container.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom
                )
            }
            insets
        }

        webView = createWebView()
        container.addView(
            webView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        setContentView(container)
        container.requestApplyInsets()
        webView.loadUrl(BASE_URL)

        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(downloadReceiver, filter)
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(downloadReceiver)
        } catch (_: Exception) {
            // приёмник мог быть не зарегистрирован
        }
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        WebView.setWebContentsDebuggingEnabled(false)
        val view = WebView(this)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = true
            textZoom = 100
            setSupportZoom(false)
        }
        view.isVerticalScrollBarEnabled = false
        view.setBackgroundColor(0xFFF4F6F7.toInt())
        view.addJavascriptInterface(Bridge(), "KonturBridge")
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                if (url.host != HOST) return null
                val path = url.path?.trimStart('/') ?: return null
                val assetPath = "public/" + if (path.isEmpty()) "index.html" else path
                return try {
                    val stream: InputStream = assets.open(assetPath)
                    val mime = when {
                        assetPath.endsWith(".wasm") -> "application/wasm"
                        assetPath.endsWith(".js") -> "text/javascript"
                        assetPath.endsWith(".css") -> "text/css"
                        assetPath.endsWith(".html") -> "text/html"
                        assetPath.endsWith(".json") -> "application/json"
                        else -> "application/octet-stream"
                    }
                    WebResourceResponse(mime, "utf-8", stream)
                } catch (_: Exception) {
                    null
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == HOST) return false
                startActivity(Intent(Intent.ACTION_VIEW, url))
                return true
            }
        }
        return view
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK_FILE_CODE || resultCode != RESULT_OK) return
        val uri = data?.data ?: return
        try {
            val text = contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() } ?: return
            val escaped = JSONObject.quote(text)
            webView.evaluateJavascript("window.konturFileText && window.konturFileText($escaped);", null)
        } catch (error: Exception) {
            Toast.makeText(this, "Не удалось прочитать файл", Toast.LENGTH_SHORT).show()
        }
    }

    @Deprecated("Кнопка «Назад» обрабатывается интерфейсом")
    override fun onBackPressed() {
        webView.evaluateJavascript("window.konturBack ? window.konturBack() : false") { result ->
            if (result != "true") {
                runOnUiThread { this.finish() }
            }
        }
    }

    private fun installApk(file: File) {
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (error: Exception) {
            Toast.makeText(this, "Не удалось открыть установщик: ${error.message}", Toast.LENGTH_LONG).show()
        }
    }

    /** Мост для интерфейса. */
    inner class Bridge {
        @JavascriptInterface
        fun versionCode(): Int = BuildConfig.VERSION_CODE

        @JavascriptInterface
        fun versionName(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun shareFile(name: String, text: String) {
            runOnUiThread {
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, name)
                    putExtra(Intent.EXTRA_TEXT, text)
                }
                startActivity(Intent.createChooser(intent, "Отправить"))
            }
        }

        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Контур", text))
                Toast.makeText(this@MainActivity, "Скопировано", Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun pickTextFile() {
            runOnUiThread {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "text/plain"
                }
                startActivityForResult(intent, PICK_FILE_CODE)
            }
        }

        @JavascriptInterface
        fun installApk(url: String) {
            runOnUiThread {
                try {
                    val target = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "kontur-update.apk")
                    if (target.exists()) target.delete()
                    val request = DownloadManager.Request(Uri.parse(url))
                        .setTitle("Контур")
                        .setDescription("Загрузка обновления")
                        .setDestinationUri(Uri.fromFile(target))
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    val manager = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    downloadId = manager.enqueue(request)
                    pendingApk = target
                    Toast.makeText(this@MainActivity, "Обновление загружается…", Toast.LENGTH_SHORT).show()
                } catch (error: Exception) {
                    Toast.makeText(this@MainActivity, "Ошибка загрузки: ${error.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun appVersion(): String = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
    }
}
