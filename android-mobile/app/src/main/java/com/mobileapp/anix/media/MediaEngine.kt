package com.mobileapp.anix.media

import android.content.Context
import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.offline.DownloadRequest
import okhttp3.OkHttpClient
import java.net.Proxy
import java.util.concurrent.TimeUnit
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheKeyFactory
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.offline.DefaultDownloadIndex
import androidx.media3.exoplayer.offline.DefaultDownloaderFactory
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloaderFactory
import androidx.media3.exoplayer.offline.Downloader
import org.json.JSONObject
import androidx.media3.exoplayer.scheduler.Requirements
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

/**
 * Ключ кэша Media3 по умолчанию строится по полному URL. У Kodik (через AnixBack) между двумя
 * резолвами меняется хост (p12.solodcdn.com ↔ p14.solodcdn.com), а подпись и отметка времени в пути
 * держатся в пределах часа. Поэтому ключ строим только из стабильных частей: id контента + имя файла.
 * Токены/подпись/хост в ключ не попадают — перерезолв и смена зеркала не обнуляют докачку.
 */
@UnstableApi
object StableCacheKey {
    // /s/m/<base64 id>/<hash>:<stamp>/<file>
    private val KODIK = Regex("^/s/m/([^/]+)/[0-9a-f]+:\\d+/(.+)$")

    fun keyFor(spec: DataSpec): String = spec.key ?: keyFor(spec.uri)

    fun keyFor(uri: Uri): String {
        val path = uri.encodedPath
        if (path != null) {
            KODIK.find(path)?.let { return "kodik/${it.groupValues[1]}/${it.groupValues[2]}" }
        }
        return uri.toString()
    }
}

/** Заголовки для текущего источника (Referer/User-Agent из ответа AnixBack: downloadHeaders). */
object HeaderStore {
    @Volatile
    var headers: Map<String, String> = emptyMap()
}

/** No player tickets in the download database. Also applies to restored jobs and HLS children. */
object DirectDownload {
    private val wrapper = Regex("/(?:api/anixapp-proxy/media|__anix/media|tv/media|_capacitor_http_interceptor_)/?$", RegexOption.IGNORE_CASE)
    private val localHost = Regex("""(^|[.])(localhost|local|internal)$|^(0|10|127|169[.]254|192[.]168|172[.](1[6-9]|2[0-9]|3[01]))[.]|^\[?(::|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)""", RegexOption.IGNORE_CASE)

    fun uri(value: String?): Uri? {
        var raw = value?.trim().orEmpty()
        repeat(6) {
            if (raw.startsWith("//")) raw = "https:$raw"
            if (raw.startsWith("anix-stream://")) raw = "https:" + raw.removePrefix("anix-stream:")
            val uri = Uri.parse(raw)
            if (!uri.isHierarchical || uri.userInfo != null) return null
            if (wrapper.containsMatchIn(uri.path.orEmpty())) {
                raw = uri.getQueryParameter("u")?.trim() ?: return null
            } else {
                if (uri.scheme !in listOf("https", "http") || uri.host.isNullOrBlank() ||
                    localHost.containsMatchIn(uri.host.orEmpty().trimEnd('.')) ||
                    uri.path.orEmpty().contains("/api/anixapp-proxy/", ignoreCase = true)) return null
                return uri
            }
        }
        return null
    }

    // A redirect is another untrusted CDN URL. Validate before ANY HTTP exchange,
    // including restored jobs, probe requests, encryption keys and nested playlists.
    val client by lazy {
        OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY)
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                var request = chain.request()
                repeat(6) {
                    val target = uri(request.url.toString()) ?: throw IOException("Invalid media URL")
                    request = request.newBuilder().url(target.toString()).build()
                    val response = chain.proceed(request)
                    if (!response.isRedirect) return@addInterceptor response
                    val next = response.use { r -> r.header("Location")?.let { request.url.resolve(it) } }
                    if (next == null || (request.url.isHttps && !next.isHttps)) {
                        throw IOException("Invalid media redirect")
                    }
                    request = request.newBuilder().url(next).build()
                }
                throw IOException("Too many media redirects")
            }.build()
    }

    const val HEADERS_FIELD = "_directHeaders"
    const val CACHE_FIELD = "_isolatedCache"
    private val allowed = listOf("Referer", "Origin", "User-Agent", "Accept", "Accept-Language")

    /** Keep provider context but never app credentials, cookies or proxy control headers. */
    fun headers(data: JSONObject?): Map<String, String> {
        if (data == null) return emptyMap()
        val result = mutableMapOf<String, String>()
        for (raw in data.keys()) {
            val key = allowed.firstOrNull { it.equals(raw, ignoreCase = true) } ?: continue
            val value = data.opt(raw) as? String ?: continue
            if (value.isBlank() || value.length > 4096 || value.any { it.isISOControl() }) continue
            if (key == "Referer" || key == "Origin") {
                val url = Uri.parse(value)
                if (url.scheme !in listOf("http", "https") || wrapper.containsMatchIn(url.path.orEmpty()) || uri(value) == null) continue
            }
            result[key] = value
        }
        return result
    }

    fun restoredHeaders(data: ByteArray): Map<String, String> {
        // Pre-upgrade downloads used either plain text or JSON without headers.
        val meta = runCatching { JSONObject(data.toString(Charsets.UTF_8)) }.getOrNull()
        return headers(meta?.optJSONObject(HEADERS_FIELD))
    }
}

@UnstableApi
object MediaEngine {
    private lateinit var appContext: Context

    fun init(context: Context) {
        if (!::appContext.isInitialized) appContext = context.applicationContext
    }

    val databaseProvider by lazy { StandaloneDatabaseProvider(appContext) }

    /** Внутреннее хранилище приложения; вытеснение отключено (загрузки не должны пропадать). */
    val cache: SimpleCache by lazy {
        SimpleCache(File(appContext.filesDir, "media-cache"), NoOpCacheEvictor(), databaseProvider)
    }

    private val httpFactory by lazy {
        DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
    }

    val upstreamFactory: DataSource.Factory by lazy {
        ResolvingDataSource.Factory(DefaultDataSource.Factory(appContext, httpFactory)) { spec ->
            spec.withAdditionalHeaders(HeaderStore.headers)
        }
    }

    // A master or audio track can be shared by two video qualities. Removing one
    // must not evict the other. Keep pre-upgrade cache keys for existing files.
    private fun cachePrefix(request: DownloadRequest?): String {
        if (request == null) return ""
        val isolated = runCatching {
            JSONObject(request.data.toString(Charsets.UTF_8)).optBoolean(DirectDownload.CACHE_FIELD)
        }.getOrDefault(false)
        return if (isolated) "download/${Uri.encode(request.id)}/" else ""
    }

    private fun cacheFor(upstream: DataSource.Factory?, request: DownloadRequest? = null): CacheDataSource.Factory {
        val prefix = cachePrefix(request)
        return CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstream)
            .setCacheKeyFactory(CacheKeyFactory { prefix + StableCacheKey.keyFor(it) })
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    }

    fun offlineFactory(request: DownloadRequest?) = cacheFor(null, request)
    val cacheFactory by lazy { cacheFor(upstreamFactory) }
    private val downloadExecutor by lazy { Executors.newFixedThreadPool(4) }
    private val downloadFactory = DownloaderFactory { request ->
        // Capture the immutable headers of THIS job, including for its HLS segments.
        // Two episodes can share a CDN host yet require different Referers.
        val headers = DirectDownload.restoredHeaders(request.data)
        val upstream = ResolvingDataSource.Factory(OkHttpDataSource.Factory(DirectDownload.client)) { spec ->
            val uri = DirectDownload.uri(spec.uri.toString()) ?: throw IOException("Invalid download URL")
            spec.withUri(uri).withAdditionalHeaders(headers)
        }
        val downloader = DefaultDownloaderFactory(cacheFor(upstream, request), downloadExecutor).createDownloader(request)
        val prefix = cachePrefix(request)
        if (prefix.isEmpty()) downloader else object : Downloader by downloader {
            override fun remove() {
                // A refreshed signed manifest may not enumerate all previously downloaded chunks.
                // Evict the entire isolated namespace on the Media3 removal worker.
                cache.keys.filter { it.startsWith(prefix) }.forEach { cache.removeResource(it) }
            }
        }
    }

    val downloadManager: DownloadManager by lazy {
        DownloadManager(
            appContext,
            DefaultDownloadIndex(databaseProvider),
            downloadFactory,
        ).apply {
            maxParallelDownloads = 2
            minRetryCount = 5
            requirements = Requirements(Requirements.NETWORK)
        }
    }
}
