package com.mobileapp.anix.plugin

import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import android.net.Uri
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.StatFs
import android.media.AudioManager
import android.provider.Settings
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.mobileapp.anix.download.DownloadTracks
import kotlinx.coroutines.cancel
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.mobileapp.anix.push.AnixNotifications
import com.mobileapp.anix.download.AnixDownloadService
import com.mobileapp.anix.media.DirectDownload
import com.mobileapp.anix.media.MediaEngine
import com.mobileapp.anix.net.AnixBackClient
import com.mobileapp.anix.playback.PlaybackCoordinator
import com.mobileapp.anix.ui.PlayerActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Граница «веб ↔ нативный плеер/загрузки».
 * Веб: play(), download(), downloads(), removeDownload(), storage(), notify(); события: downloadState, network, notificationTap.
 */
@UnstableApi
@CapacitorPlugin(name = "AnixPlayer")
class AnixPlayerPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    private val dlListener = object : DownloadManager.Listener {
        override fun onDownloadChanged(downloadManager: DownloadManager, download: Download, finalException: Exception?) {
            notifyListeners("downloadState", download.toJs(if (finalException == null) null else "Не удалось скачать серию"))
        }

        override fun onDownloadRemoved(downloadManager: DownloadManager, download: Download) {
            notifyListeners("downloadState", download.toJs(null).put("state", "removed"))
        }
    }

    override fun load() {
        MediaEngine.init(context)
        MediaEngine.downloadManager.addListener(dlListener)
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = emitNetwork(cm)
            override fun onLost(network: Network) = emitNetwork(cm)
            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) = emitNetwork(cm)
        }
        cm.registerDefaultNetworkCallback(cb)
        netCallback = cb
        resumePendingDownloads()
        // холодный старт по нажатию на уведомление
        activity?.intent?.getStringExtra(EXTRA_DEEP_LINK)?.let { pendingDeepLink = it }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        intent.getStringExtra(EXTRA_DEEP_LINK)?.let { emitNotificationTap(it) }
    }

    /** Приложение запущено заново (процесс мог умереть) — докачиваем незавершённое, пока не вернули сеть/сервис. */
    private fun resumePendingDownloads() {
        val pending = runCatching {
            MediaEngine.downloadManager.downloadIndex.getDownloads(
                Download.STATE_QUEUED, Download.STATE_DOWNLOADING, Download.STATE_RESTARTING, Download.STATE_REMOVING,
            ).use { it.count > 0 }
        }.getOrDefault(false)
        if (pending) {
            runCatching { DownloadService.sendResumeDownloads(context, AnixDownloadService::class.java, false) }
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        MediaEngine.downloadManager.removeListener(dlListener)
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        netCallback?.let { runCatching { cm.unregisterNetworkCallback(it) } }
    }

    private fun online(cm: ConnectivityManager): Boolean {
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun netJs(cm: ConnectivityManager): JSObject {
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        return JSObject()
            .put("online", online(cm))
            .put("unmetered", caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == true)
    }

    private fun emitNetwork(cm: ConnectivityManager) = notifyListeners("network", netJs(cm))

    /**
     * Ориентация и системные панели для экрана просмотра: {mode: "landscape"} — альбомная + immersive,
     * {mode: "portrait"} — обычный режим с панелями: поворот снова свободный (как задан в системе).
     */
    @PluginMethod
    fun setOrientation(call: PluginCall) {
        val landscape = call.getString("mode") == "landscape"
        val act = activity
        if (act == null) { call.resolve(); return }
        act.runOnUiThread {
            act.requestedOrientation = if (landscape) {
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            } else {
                ActivityInfo.SCREEN_ORIENTATION_FULL_USER
            }
            val controller = WindowCompat.getInsetsController(act.window, act.window.decorView)
            if (landscape) {
                controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
            (act as? com.mobileapp.anix.MainActivity)?.setImmersiveVideo(landscape)
            call.resolve()
        }
    }

    /** Включить/выключить авто-переход в системное окно «Картинка в картинке» при сворачивании приложения. */
    @PluginMethod
    fun setPipEligible(call: PluginCall) {
        val eligible = call.getBoolean("eligible") ?: false
        val w = call.getInt("width") ?: 16
        val h = call.getInt("height") ?: 9
        val main = activity as? com.mobileapp.anix.MainActivity
        main?.setPipEligible(eligible, w, h)
        call.resolve()
    }

    /** Перевести MainActivity в системное плавающее окно Android Picture-in-Picture (как YouTube). */
    @PluginMethod
    fun enterPip(call: PluginCall) {
        val w = call.getInt("width") ?: 16
        val h = call.getInt("height") ?: 9
        val main = activity as? com.mobileapp.anix.MainActivity
        if (main == null) {
            call.resolve(JSObject().put("entered", false))
            return
        }
        main.runOnUiThread {
            val ok = main.enterNativePip(w, h)
            call.resolve(JSObject().put("entered", ok))
        }
    }

    // --- Системные громкость и яркость для веб-плеера ---------------------------------------

    /**
     * Текущие уровни: {volume, volumeMax} — индекс STREAM_MUSIC, {brightness} — 0..1
     * (яркость окна, если плеер её задал, иначе системная).
     */
    @PluginMethod
    fun getMediaLevels(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val act = activity
        val windowLevel = act?.window?.attributes?.screenBrightness ?: -1f
        val brightness = if (windowLevel >= 0f) {
            windowLevel
        } else {
            val raw = runCatching {
                Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
            }.getOrDefault(128)
            (raw / 255f).coerceIn(0f, 1f)
        }
        call.resolve(
            JSObject()
                .put("volume", am.getStreamVolume(AudioManager.STREAM_MUSIC))
                .put("volumeMax", am.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
                .put("brightness", brightness.toDouble()),
        )
    }

    /** {index} — громкость медиа, как кнопками; системная плашка не показывается (у плеера своя). */
    @PluginMethod
    fun setSystemVolume(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val index = (call.getInt("index") ?: 0).coerceIn(0, max)
        runCatching { am.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0) }
        call.resolve(JSObject().put("volume", am.getStreamVolume(AudioManager.STREAM_MUSIC)).put("volumeMax", max))
    }

    /**
     * {level} 0..1 — яркость экрана, пока открыто окно приложения (как в видеоплеерах, без WRITE_SETTINGS);
     * level < 0 — вернуть системную.
     */
    @PluginMethod
    fun setWindowBrightness(call: PluginCall) {
        val level = call.getFloat("level") ?: -1f
        val act = activity
        if (act == null) { call.resolve(); return }
        act.runOnUiThread {
            val attrs = act.window.attributes
            attrs.screenBrightness = if (level < 0f) {
                WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            } else {
                level.coerceIn(0.01f, 1f)
            }
            act.window.attributes = attrs
            call.resolve()
        }
    }

    @PluginMethod
    fun networkState(call: PluginCall) {
        call.resolve(netJs(context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager))
    }

    // --- Плеер -------------------------------------------------------------------------------

    @PluginMethod
    fun play(call: PluginCall) {
        val launch = call.data.toString()
        try {
            PlayerActivity.parseLaunch(launch)
        } catch (e: Exception) {
            call.reject("Неверные параметры запуска: " + e.message)
            return
        }
        val intent = Intent(context, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_LAUNCH, launch)
        startActivityForResult(call, intent, "playerResult")
    }

    @ActivityCallback
    private fun playerResult(call: PluginCall?, result: ActivityResult) {
        val json = result.data?.getStringExtra(PlayerActivity.EXTRA_RESULT)
        call?.resolve(if (json != null) JSObject(json) else JSObject().put("closed", true))
    }

    // --- Внешние плееры ----------------------------------------------------------------------

    private val anixPlayerPackages = listOf("com.anixapp.player", "com.anixapp.player.debug")

    /**
     * Открыть серию во внешнем плеере.
     * {mode: "anix"|"chooser", url, title?, label?, mime?, headers?: [name,value,…], startMs?}
     * "anix" — наш AnixApp Player по Intent API (docs/INTENT_API.md); если не установлен → {installed:false}.
     * "chooser" — системный выбор любого видеоплеера (ACTION_VIEW).
     */
    @PluginMethod
    fun openExternalPlayer(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) { call.reject("url обязателен"); return }
        val mode = call.getString("mode") ?: "chooser"
        val title = call.getString("title")
        val headers = call.getArray("headers")?.toList<String>()?.toTypedArray()
        val startMs = call.getLong("startMs") ?: 0L
        val view = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(Uri.parse(url), call.getString("mime") ?: "video/*")
        }
        val intent: Intent
        if (mode == "anix") {
            val pkg = anixPlayerPackages.firstOrNull { p ->
                try { context.packageManager.getPackageInfo(p, 0); true } catch (_: PackageManager.NameNotFoundException) { false }
            }
            if (pkg == null) { call.resolve(JSObject().put("installed", false)); return }
            intent = view.setClassName(pkg, "com.anixapp.player.ui.player.PlayerActivity").apply {
                title?.let { putExtra("com.anixapp.player.extra.TITLE", it) }
                call.getString("label")?.let { putExtra("com.anixapp.player.extra.EPISODE_LABEL", it) }
                headers?.let { putExtra("com.anixapp.player.extra.HEADERS", it) }
                if (startMs > 0) putExtra("com.anixapp.player.extra.START_POSITION_MS", startMs)
            }
        } else {
            val v = view.apply {
                title?.let { putExtra("title", it) }
                headers?.let { putExtra("headers", it) }
                if (startMs > 0) putExtra("position", startMs.toInt())
                putExtra("return_result", true)
            }
            intent = Intent.createChooser(v, title ?: "Открыть в плеере")
        }
        try {
            startActivityForResult(call, intent, "externalPlayerResult")
        } catch (e: Exception) {
            call.reject("Не удалось открыть плеер: " + e.message)
        }
    }

    @ActivityCallback
    private fun externalPlayerResult(call: PluginCall?, result: ActivityResult) {
        val d = result.data
        val out = JSObject().put("installed", true).put("closed", true)
        val pos = d?.getLongExtra("com.anixapp.player.extra.RESULT_POSITION_MS", -1L) ?: -1L
        if (pos >= 0) {
            out.put("positionMs", pos)
            out.put("durationMs", d?.getLongExtra("com.anixapp.player.extra.RESULT_DURATION_MS", 0L) ?: 0L)
            out.put("completed", d?.getBooleanExtra("com.anixapp.player.extra.RESULT_COMPLETED", false) ?: false)
        } else if (d?.hasExtra("position") == true) {
            out.put("positionMs", d.getIntExtra("position", 0).toLong())
            out.put("durationMs", d.getIntExtra("duration", 0).toLong())
        }
        call?.resolve(out)
    }

    // --- Офлайн -------------------------------------------------------------------------------

    /** {key, url} — сохранить постер в файл приложения, чтобы он был виден без сети. Возвращает {path}. */
    @PluginMethod
    fun savePoster(call: PluginCall) {
        val key = call.getString("key")?.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val url = call.getString("url")
        if (key.isNullOrBlank() || url.isNullOrBlank()) { call.reject("key и url обязательны"); return }
        scope.launch(Dispatchers.IO) {
            try {
                val dir = java.io.File(context.filesDir, "posters").apply { mkdirs() }
                val file = java.io.File(dir, "$key.img")
                if (!file.exists() || file.length() == 0L) {
                    val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 15_000; readTimeout = 20_000; instanceFollowRedirects = true
                    }
                    conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
                    conn.disconnect()
                }
                call.resolve(JSObject().put("path", file.absolutePath))
            } catch (e: Exception) {
                call.reject("savePoster: " + e.message)
            }
        }
    }

    /**
     * {title, items:[{downloadId, name}], index, startPositionMs?} — нативный плеер по скачанным сериям, без сети.
     * Серии без завершённой загрузки в плейлист не попадают.
     */
    @PluginMethod
    fun playOffline(call: PluginCall) {
        val items = call.getArray("items")
        if (items == null || items.length() == 0) { call.reject("items обязателен"); return }
        val episodes = org.json.JSONArray()
        val urls = org.json.JSONArray()
        var startIndex = call.getInt("index") ?: 0
        val wantedId = call.getString("startDownloadId")
        for (i in 0 until items.length()) {
            val o = items.getJSONObject(i)
            val did = o.optString("downloadId")
            val d = MediaEngine.downloadManager.downloadIndex.getDownload(did)
            if (d == null || d.state != Download.STATE_COMPLETED) continue
            if (wantedId != null && did == wantedId) startIndex = episodes.length()
            episodes.put(org.json.JSONObject().put("id", o.optString("id", did)).put("name", o.optString("name"))
                .put("embedUrl", "").put("downloadId", did))
            urls.put(d.request.uri.toString())
        }
        if (episodes.length() == 0) { call.reject("Нет скачанных серий"); return }
        val launch = org.json.JSONObject()
            .put("title", call.getString("title") ?: "")
            .put("episodes", episodes)
            .put("offlineUrls", urls)
            .put("index", startIndex.coerceIn(0, episodes.length() - 1))
            .put("startPositionMs", call.getLong("startPositionMs") ?: 0L)
            .toString()
        val intent = Intent(context, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_LAUNCH, launch)
        startActivityForResult(call, intent, "playerResult")
    }

    // --- Загрузки ----------------------------------------------------------------------------

    @PluginMethod
    fun probeDownloadQualities(call: PluginCall) {
        scope.launch {
            try {
                val uri = DirectDownload.uri(call.getString("url")) ?: throw IllegalArgumentException()
                val headers = DirectDownload.headers(call.getObject("downloadHeaders"))
                val tracks = DownloadTracks.inspect(uri, call.getString("format"), headers, null)
                call.resolve(JSObject().put("qualities", JSArray(tracks.heights)))
            } catch (_: Exception) {
                call.reject("Не удалось определить доступное качество")
            }
        }
    }

    private val queueLock = Mutex()

    /** Removal is asynchronous. Adding before this notification would resurrect the old request,
     * merge its StreamKeys into the replacement and leave the previous quality in the cache. */
    private suspend fun removeBeforeReplacement(id: String) {
        val manager = MediaEngine.downloadManager
        val removed = CompletableDeferred<Unit>()
        val listener = object : DownloadManager.Listener {
            override fun onDownloadRemoved(downloadManager: DownloadManager, download: Download) {
                if (download.request.id == id) removed.complete(Unit)
            }
        }
        manager.addListener(listener)
        try {
            DownloadService.sendRemoveDownload(context, AnixDownloadService::class.java, id, false)
            withTimeout(30_000) { removed.await() }
        } finally { manager.removeListener(listener) }
    }

    /** {id, embedUrl, quality?, title?}. The resolver returns metadata only; Media3 fetches the CDN. */
    @PluginMethod
    fun download(call: PluginCall) {
        val id = call.getString("id")
        val embed = call.getString("embedUrl")
        if (id == null || embed == null) {
            call.reject("id и embedUrl обязательны")
            return
        }
        val preferred = call.getString("quality")
        scope.launch {
            try {
                val input = DirectDownload.uri(embed) ?: throw IllegalArgumentException("Invalid source")
                val ready = call.getBoolean("resolved", false) == true || Regex("[.](?:m3u8|mpd|mp4|webm|mkv|mov|m4v)$", RegexOption.IGNORE_CASE).containsMatchIn(input.path.orEmpty())
                val r = if (ready) null else AnixBackClient.resolve(input.toString())
                val picked = if (r != null) AnixBackClient.pickNearest(r.qualityMap, preferred) else call.getString("selectedQuality")
                val uri = if (r == null) input else DirectDownload.uri(picked?.let { r.qualityMap[it] } ?: r.directUrl)
                if (uri == null) {
                    call.reject("Источник не отдаёт прямую ссылку (embed-only)")
                    return@launch
                }
                val headers = DirectDownload.headers(call.getObject("downloadHeaders")) +
                    DirectDownload.headers(r?.headers?.let { org.json.JSONObject(it) })
                val limit = preferred?.removeSuffix("p")?.toIntOrNull()?.takeIf { it > 0 }
                val tracks = DownloadTracks.inspect(uri, call.getString("format"), headers, limit)
                val q = tracks.selected?.toString() ?: picked ?: "auto"
                val retryId = call.getString("retryId")?.takeIf { it.startsWith("$id|") }
                val downloadId = PlaybackCoordinator.downloadId(id, q)
                queueLock.withLock {
                    val index = MediaEngine.downloadManager.downloadIndex
                    if (retryId != null && index.getDownload(retryId)?.state != Download.STATE_FAILED) {
                        call.reject("Загрузка уже обновлена или отменена")
                        return@withLock
                    }
                    if (retryId != null && retryId != downloadId) removeBeforeReplacement(retryId)
                    val existing = index.getDownload(downloadId)
                    if (existing != null && existing.state != Download.STATE_FAILED) {
                        call.resolve(JSObject().put("downloadId", downloadId).put("quality", q).put("skipped", true))
                        return@withLock
                    }
                    val replace = existing != null && (tracks.replaces(existing.request.id, downloadId, existing.request.streamKeys)
                        || tracks.mime != existing.request.mimeType)
                    if (replace) removeBeforeReplacement(downloadId)
                    val meta = call.getObject("meta") ?: JSObject()
                    meta.put("quality", q)
                    meta.put("title", call.getString("title") ?: id)
                    meta.put(DirectDownload.HEADERS_FIELD, org.json.JSONObject(headers))
                    meta.put(DirectDownload.CACHE_FIELD, existing == null || replace || runCatching {
                        org.json.JSONObject(existing.request.data.toString(Charsets.UTF_8)).optBoolean(DirectDownload.CACHE_FIELD)
                    }.getOrDefault(false))
                    val req = DownloadRequest.Builder(downloadId, uri)
                        .setMimeType(tracks.mime)
                        .setStreamKeys(tracks.keys)
                        .setData(meta.toString().toByteArray(Charsets.UTF_8))
                        .build()
                    DownloadService.sendAddDownload(context, AnixDownloadService::class.java, req, false)
                    call.resolve(JSObject().put("downloadId", downloadId).put("quality", q))
                }
            } catch (e: Exception) {
                call.reject("Не удалось подготовить загрузку серии")
            }
        }
    }

    // A stop reason persists in the Media3 index. A transient manager pause is lost on restart.
    private fun setPaused(call: PluginCall, id: String?, paused: Boolean) {
        try {
            DownloadService.sendSetStopReason(context, AnixDownloadService::class.java, id,
                if (paused) USER_PAUSED else Download.STOP_REASON_NONE, false)
            if (!paused) DownloadService.sendResumeDownloads(context, AnixDownloadService::class.java, false)
            call.resolve()
        } catch (_: Exception) { call.reject("Не удалось изменить состояние загрузки") }
    }

    @PluginMethod
    fun setDownloadPaused(call: PluginCall) {
        val id = call.getString("downloadId")
        val paused = call.getBoolean("paused")
        if (id.isNullOrBlank() || paused == null) { call.reject("Не указана загрузка"); return }
        setPaused(call, id, paused)
    }

    @PluginMethod
    fun retryDownload(call: PluginCall) {
        try {
            val id = call.getString("downloadId") ?: throw IllegalArgumentException()
            val item = MediaEngine.downloadManager.downloadIndex.getDownload(id)
            if (item?.state != Download.STATE_FAILED || DirectDownload.uri(item.request.uri.toString()) == null) {
                call.reject("Выберите серию заново, чтобы обновить ссылку")
                return
            }
            DownloadService.sendAddDownload(context, AnixDownloadService::class.java, item.request, false)
            call.resolve()
        } catch (_: Exception) { call.reject("Не удалось повторить загрузку") }
    }

    @PluginMethod
    fun pauseDownloads(call: PluginCall) = setPaused(call, null, true)

    @PluginMethod
    fun resumeDownloads(call: PluginCall) = setPaused(call, null, false)

    @PluginMethod
    fun removeDownload(call: PluginCall) {
        val id = call.getString("downloadId")
        if (id == null) {
            call.reject("downloadId обязателен")
            return
        }
        try {
            // Media3 removes the partial cache spans, not just the queue row.
            DownloadService.sendRemoveDownload(context, AnixDownloadService::class.java, id, false)
            call.resolve()
        } catch (_: Exception) { call.reject("Не удалось удалить загрузку") }
    }

    @PluginMethod
    fun downloads(call: PluginCall) {
        scope.launch {
            try {
                val manager = MediaEngine.downloadManager
                val index = manager.downloadIndex
                val saved = withContext(Dispatchers.IO) {
                    val rows = linkedMapOf<String, Download>()
                    index.getDownloads().use { c ->
                        while (c.moveToNext()) c.download.let { rows[it.request.id] = it }
                    }
                    rows
                }
                // The index checkpoints every few seconds; live progress is more recent.
                manager.currentDownloads.forEach { saved[it.request.id] = it }
                val arr = JSArray()
                saved.values.forEach { arr.put(it.toJs(null)) }
                call.resolve(JSObject().put("downloads", arr))
            } catch (_: Exception) { call.reject("Не удалось прочитать список загрузок") }
        }
    }

    @PluginMethod
    fun storage(call: PluginCall) {
        val stat = StatFs(context.filesDir.path)
        call.resolve(
            JSObject()
                .put("freeBytes", stat.availableBytes)
                .put("totalBytes", stat.totalBytes)
                .put("cacheBytes", MediaEngine.cache.cacheSpace),
        )
    }

    // --- Уведомления --------------------------------------------------------------------------

    private var pendingDeepLink: String? = null

    private fun emitNotificationTap(link: String) =
        notifyListeners("notificationTap", JSObject().put("deepLink", link), true)

    /** Веб забирает ссылку, с которой приложение открыли нажатием на уведомление (холодный старт). */
    @PluginMethod
    fun takeLaunchDeepLink(call: PluginCall) {
        call.resolve(JSObject().put("deepLink", pendingDeepLink))
        pendingDeepLink = null
    }

    /** Android 13+: системный запрос разрешения на уведомления. Возвращает текущее состояние. */
    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        val granted = AnixNotifications.granted(context)
        if (!granted && Build.VERSION.SDK_INT >= 33) {
            activity?.let {
                ActivityCompat.requestPermissions(it, arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS)
            }
        }
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun notify(call: PluginCall) {
        val shown = AnixNotifications.show(
            context,
            call.getString("id") ?: System.currentTimeMillis().toString(),
            call.getString("title") ?: "Anix",
            call.getString("body") ?: "",
            call.getString("deepLink"),
        )
        call.resolve(JSObject().put("shown", shown))
    }

    private fun metaObject(data: ByteArray): JSObject? =
        try { JSObject(data.toString(Charsets.UTF_8)).apply {
            remove(DirectDownload.HEADERS_FIELD)
            remove(DirectDownload.CACHE_FIELD)
        } } catch (_: Exception) { null }

    private fun metaText(data: ByteArray): String {
        val text = data.toString(Charsets.UTF_8)
        return metaObject(data)?.optString("title") ?: text
    }

    private fun Download.toJs(error: String?): JSObject = JSObject()
        .put("id", request.id)
        .put("title", metaText(request.data))
        .put("meta", metaObject(request.data))
        .put("totalBytes", contentLength)
        .put(
            "state",
            when (state) {
                Download.STATE_QUEUED -> "queued"
                Download.STATE_DOWNLOADING -> "downloading"
                Download.STATE_COMPLETED -> "completed"
                Download.STATE_FAILED -> "failed"
                Download.STATE_STOPPED -> "stopped"
                Download.STATE_REMOVING -> "removing"
                Download.STATE_RESTARTING -> "restarting"
                else -> "unknown"
            },
        )
        .put("percent", percentDownloaded.toDouble())
        .put("bytes", bytesDownloaded)
        .put("failureReason", failureReason)
        .put("error", error)

    private companion object {
        const val EXTRA_DEEP_LINK = AnixNotifications.EXTRA_DEEP_LINK
        const val REQ_NOTIFICATIONS = 7701
        const val USER_PAUSED = 1
    }
}
