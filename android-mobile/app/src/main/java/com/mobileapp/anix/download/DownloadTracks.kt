package com.mobileapp.anix.download

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.StreamKey
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.dash.manifest.DashManifestParser
import androidx.media3.exoplayer.hls.playlist.HlsMultivariantPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParser
import com.mobileapp.anix.media.DirectDownload
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit

/** An empty Media3 StreamKey list means *all* renditions, not the best one. */
@UnstableApi
internal data class DownloadTracks(
    val mime: String? = null,
    val heights: List<Int> = emptyList(),
    val selected: Int? = null,
    val keys: List<StreamKey> = emptyList(),
) {
    /** Media3 merges requests with the same id, including their stream keys. Never combine qualities. */
    fun replaces(oldId: String, newId: String, previousKeys: List<StreamKey>): Boolean =
        oldId != newId || previousKeys.toSet() != keys.toSet()

    private data class Track(val key: StreamKey, val format: Format) {
        val bitrate get() = maxOf(format.averageBitrate, format.peakBitrate)
    }

    companion object {
        private const val MAX_MANIFEST_BYTES = 4L * 1024 * 1024

        private fun best(tracks: List<Track>, limit: Int?): Track {
            val known = tracks.filter { it.format.height > 0 }
            val height = known.map { it.format.height }.let { heights ->
                heights.filter { limit == null || it <= limit }.maxOrNull() ?: heights.minOrNull()
            }
            val eligible = if (height == null) tracks else known.filter { it.format.height == height }
            return eligible.maxByOrNull { it.bitrate } ?: throw IOException("No video tracks")
        }

        /** Parse the provider's actual playlist, not filenames. No variant fetch is necessary here. */
        suspend fun inspect(uri: Uri, format: String?, headers: Map<String, String>, limit: Int?): DownloadTracks {
            val mime = when {
                format == "hls" || uri.path.orEmpty().endsWith(".m3u8", true) -> MimeTypes.APPLICATION_M3U8
                format == "dash" || uri.path.orEmpty().endsWith(".mpd", true) -> MimeTypes.APPLICATION_MPD
                else -> return DownloadTracks()
            }
            return withContext(Dispatchers.IO) {
                val request = Request.Builder().url(uri.toString()).apply { headers.forEach { (k, v) -> header(k, v) } }.build()
                val call = DirectDownload.client.newCall(request)
                call.timeout().timeout(12, TimeUnit.SECONDS)
                call.execute().use { response ->
                    if (!response.isSuccessful) throw IOException("Playlist unavailable")
                    val body = response.body ?: throw IOException("Empty playlist")
                    if (body.contentLength() > MAX_MANIFEST_BYTES || body.source().request(MAX_MANIFEST_BYTES + 1)) {
                        throw IOException("Playlist too large")
                    }
                    val base = Uri.parse(response.request.url.toString())
                    parse(base, mime, body.byteStream(), limit)
                }
            }
        }

        internal fun parse(uri: Uri, mime: String, input: InputStream, limit: Int?): DownloadTracks = when (mime) {
            MimeTypes.APPLICATION_M3U8 -> hls(uri, input, limit)
            MimeTypes.APPLICATION_MPD -> dash(uri, input, limit)
            else -> throw IOException("Unsupported playlist")
        }

        private fun hls(uri: Uri, input: InputStream, limit: Int?): DownloadTracks {
            val playlist = HlsPlaylistParser().parse(uri, input)
            if (playlist !is HlsMultivariantPlaylist) return DownloadTracks(MimeTypes.APPLICATION_M3U8)
            val video = playlist.variants.mapIndexed { index, variant -> Track(StreamKey(0, 0, index), variant.format) }
            val choice = best(video, limit)
            val keys = mutableListOf(choice.key)
            val group = playlist.variants[choice.key.streamIndex].audioGroupId
            // Group 0 is variants and group 1 is alternate audio in the Media3 HLS filter.
            if (group != null) {
                val audio = playlist.audios.withIndex().filter { it.value.groupId == group }
                val selected = audio.firstOrNull { it.value.format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0 }
                    ?: audio.firstOrNull()
                if (selected != null) keys.add(StreamKey(0, 1, selected.index))
            }
            return DownloadTracks(MimeTypes.APPLICATION_M3U8,
                video.map { it.format.height }.filter { it > 0 }.distinct().sortedDescending(),
                choice.format.height.takeIf { it > 0 }, keys)
        }

        private fun dash(uri: Uri, input: InputStream, limit: Int?): DownloadTracks {
            val manifest = DashManifestParser().parse(uri, input)
            if (manifest.dynamic) throw IOException("Live manifest")
            val heights = mutableSetOf<Int>()
            val keys = mutableListOf<StreamKey>()
            var selected: Int? = null
            for (period in 0 until manifest.periodCount) {
                val video = mutableListOf<Track>()
                val audio = mutableListOf<Track>()
                manifest.getPeriod(period).adaptationSets.forEachIndexed { group, adaptation ->
                    adaptation.representations.forEachIndexed { index, rep ->
                        val track = Track(StreamKey(period, group, index), rep.format)
                        when (adaptation.type) {
                            C.TRACK_TYPE_VIDEO -> video.add(track)
                            C.TRACK_TYPE_AUDIO -> audio.add(track)
                        }
                    }
                }
                if (video.isNotEmpty()) {
                    val choice = best(video, limit)
                    keys.add(choice.key)
                    heights.addAll(video.map { it.format.height }.filter { it > 0 })
                    if (selected == null) selected = choice.format.height.takeIf { it > 0 }
                }
                audio.maxByOrNull { it.bitrate }?.let { keys.add(it.key) }
            }
            if (keys.none { key -> manifest.getPeriod(key.periodIndex).adaptationSets[key.groupIndex].type == C.TRACK_TYPE_VIDEO }) {
                throw IOException("No video tracks")
            }
            return DownloadTracks(MimeTypes.APPLICATION_MPD, heights.sortedDescending(), selected, keys)
        }
    }
}
