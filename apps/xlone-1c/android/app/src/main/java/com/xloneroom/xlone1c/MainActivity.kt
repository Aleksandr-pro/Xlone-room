package com.xloneroom.xlone1c

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream

/**
 * Нативный Android-хост Xlone 1C: WebView с локальными ассетами из APK,
 * AndroidBridge для сохранения CSV/бэкапов в Downloads/Xlone1C, выбора файлов
 * (импорт, фото) и камеры для сканера штрихкодов. Данные приложения
 * (localStorage WebView) живут только на телефоне.
 */
class MainActivity : Activity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    companion object {
        private const val HOST = "xlone1c.local"
        private const val BASE_URL = "https://$HOST/index.html"
        private const val FILE_CHOOSER_REQUEST_CODE = 1001
        private const val CAMERA_REQUEST_CODE = 1002
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        rootContainer = FrameLayout(this)
        rootContainer.setBackgroundColor(0xFF0B1220.toInt())

        // Учитываем системные панели и вырезы экрана (Android 15 edge-to-edge).
        rootContainer.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val sysBars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
                )
                v.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom
                )
            }
            insets
        }

        webView = createConfiguredWebView()
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)
        rootContainer.requestApplyInsets()
        webView.loadUrl(BASE_URL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(): WebView {
        val wv = WebView(this)
        wv.setBackgroundColor(0xFF0B1220.toInt())

        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)

        wv.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        wv.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host != HOST) return super.shouldInterceptRequest(view, request)

                var path = url.path?.trimStart('/') ?: ""
                if (path.isEmpty()) path = "index.html"

                return try {
                    val stream: InputStream = assets.open("public/$path")
                    val mime = guessMimeType(path)
                    val headers = mapOf(
                        "Access-Control-Allow-Origin" to "*",
                        "Cache-Control" to "no-cache"
                    )
                    WebResourceResponse(mime, "UTF-8", 200, "OK", headers, stream)
                } catch (_: Exception) {
                    WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        404,
                        "Not Found",
                        emptyMap(),
                        ByteArrayInputStream(ByteArray(0))
                    )
                }
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                rootContainer.removeView(webView)
                webView.destroy()
                webView = createConfiguredWebView()
                rootContainer.addView(
                    webView,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                webView.loadUrl(BASE_URL)
                return true
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    val accept = fileChooserParams?.acceptTypes?.filter { it.isNotBlank() }
                    if (!accept.isNullOrEmpty()) {
                        putExtra(Intent.EXTRA_MIME_TYPES, accept.toTypedArray())
                    }
                }
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(
                        Intent.createChooser(intent, "Выбрать файл"),
                        FILE_CHOOSER_REQUEST_CODE
                    )
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }

            // Доступ к камере для сканера штрихкодов (если разрешение выдано).
            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.grant(request.resources)
            }
        }

        return wv
    }

    /** Запрашивает разрешение камеры по запросу из JS (при открытии сканера). */
    fun requestCameraPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_REQUEST_CODE)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            val cb = filePathCallback
            filePathCallback = null
            if (cb != null) {
                val uris: Array<Uri>? =
                    if (resultCode == RESULT_OK && data?.data != null) arrayOf(data.data!!) else null
                cb.onReceiveValue(uris)
            }
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private fun guessMimeType(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/json"
            lower.endsWith(".woff2") -> "font/woff2"
            else -> "application/octet-stream"
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun saveBase64File(fileName: String, mimeType: String, base64Data: String) {
            try {
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                        put(MediaStore.Downloads.MIME_TYPE, mimeType)
                        put(
                            MediaStore.Downloads.RELATIVE_PATH,
                            "${Environment.DIRECTORY_DOWNLOADS}/Xlone1C"
                        )
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Cannot create download entry")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                } else {
                    val dir = File(
                        getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        "Xlone1C"
                    )
                    if (!dir.exists()) dir.mkdirs()
                    val outFile = File(dir, cleanName)
                    FileOutputStream(outFile).use { it.write(bytes) }
                }

                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "Сохранено в Загрузки/Xlone1C: $cleanName",
                        Toast.LENGTH_LONG
                    ).show()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "Ошибка сохранения: ${e.message}",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }

        @JavascriptInterface
        fun showToast(message: String) {
            runOnUiThread {
                Toast.makeText(this@MainActivity, message, Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun requestCamera() {
            runOnUiThread { this@MainActivity.requestCameraPermission() }
        }

        @JavascriptInterface
        fun getAppVersion(): String = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
        } catch (e: Exception) {
            "1.0.0"
        }

        /** Скачать новый APK через DownloadManager и предложить установку поверх. */
        @JavascriptInterface
        fun downloadUpdate(url: String) {
            runOnUiThread {
                try {
                    val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                    val destFile = File(
                        getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        "XLONE-1C-update.apk"
                    )
                    if (destFile.exists()) destFile.delete()
                    val request = DownloadManager.Request(Uri.parse(url))
                        .setTitle("Xlone 1C — обновление")
                        .setDescription("XLONE-1C.apk")
                        .setMimeType("application/vnd.android.package-archive")
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        .setDestinationInExternalFilesDir(
                            this@MainActivity,
                            Environment.DIRECTORY_DOWNLOADS,
                            "XLONE-1C-update.apk"
                        )
                    val downloadId = dm.enqueue(request)
                    Toast.makeText(this@MainActivity, "Загружаем обновление…", Toast.LENGTH_SHORT).show()
                    pollDownload(dm, downloadId, destFile, System.currentTimeMillis(), 300)
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "Не удалось начать загрузку: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    /** Опрос статуса загрузки: по готовности открываем установщик APK. */
    private fun pollDownload(dm: DownloadManager, id: Long, apkFile: File, startedAt: Long, attemptsLeft: Int) {
        Handler(Looper.getMainLooper()).postDelayed({
            var finished = false
            try {
                val q = DownloadManager.Query().setFilterById(id)
                dm.query(q).use { c ->
                    if (c.moveToFirst()) {
                        val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                        when (status) {
                            DownloadManager.STATUS_SUCCESSFUL -> {
                                finished = true
                                launchInstaller(apkFile)
                            }
                            DownloadManager.STATUS_FAILED -> {
                                finished = true
                                Toast.makeText(this, "Загрузка обновления не удалась. Проверьте интернет и попробуйте ещё раз.", Toast.LENGTH_LONG).show()
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                // Продолжаем опрос ниже.
            }
            if (!finished) {
                if (attemptsLeft > 0 && System.currentTimeMillis() - startedAt < 10 * 60 * 1000L) {
                    pollDownload(dm, id, apkFile, startedAt, attemptsLeft - 1)
                } else {
                    Toast.makeText(this, "Загрузка обновления затянулась. Файл будет здесь: Android/data/com.xloneroom.xlone1c/files/Download/XLONE-1C-update.apk", Toast.LENGTH_LONG).show()
                }
            }
        }, 2000)
    }

    /** Открыть системный установщик скачанного APK (FileProvider, без file://). */
    private fun launchInstaller(apkFile: File) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                val settingsIntent = Intent(
                    android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(settingsIntent)
                Toast.makeText(this, "Разрешите установку из приложения Xlone 1C — обновление встанет поверх, данные сохранятся.", Toast.LENGTH_LONG).show()
                return
            }
            val uri = FileProvider.getUriForFile(this, "$packageName.provider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(installIntent)
        } catch (e: Exception) {
            Toast.makeText(this, "Обновление скачано. Установите APK из папки Android/data/com.xloneroom.xlone1c/files/Download/XLONE-1C-update.apk", Toast.LENGTH_LONG).show()
        }
    }
}
