package com.mobileapp.anix.download

import android.net.Uri
import androidx.media3.common.MimeTypes
import androidx.media3.common.StreamKey
import androidx.media3.common.util.UnstableApi
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.mobileapp.anix.media.DirectDownload
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/** Media3 fixtures run offline on Android (the parsers depend on android.net.Uri). */
@UnstableApi
@RunWith(AndroidJUnit4::class)
class DownloadTracksTest {
    private val base = Uri.parse("https://cdn.test/master")

    @Test fun hlsSelectsOneVariantAndMatchingAudio() {
        val playlist = """
            #EXTM3U
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="other",NAME="other",URI="other.m3u8"
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="dub",NAME="dub",DEFAULT=YES,AUTOSELECT=YES,URI="dub.m3u8"
            #EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,AUDIO="dub"
            lo.m3u8
            #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720,AUDIO="dub"
            mid.m3u8
            #EXT-X-STREAM-INF:BANDWIDTH=1700000,RESOLUTION=1920x1080,AUDIO="dub"
            hi.m3u8
        """.trimIndent()
        fun read(limit: Int?) = DownloadTracks.parse(base, MimeTypes.APPLICATION_M3U8, playlist.byteInputStream(), limit)
        assertEquals(listOf(1080, 720, 360), read(null).heights)
        assertEquals(listOf(StreamKey(0, 0, 2), StreamKey(0, 1, 1)), read(null).keys)
        assertEquals(listOf(StreamKey(0, 0, 1), StreamKey(0, 1, 1)), read(900).keys)
        assertEquals(360, read(240).selected)
    }

    @Test fun dashFiltersEachPeriodButKeepsAudio() {
        val period = """
            <AdaptationSet mimeType="video/mp4" codecs="avc1.4d401f">
              <Representation id="lo" bandwidth="900000" width="854" height="480"><BaseURL>lo.mp4</BaseURL></Representation>
              <Representation id="hi" bandwidth="3000000" width="3840" height="2160"><BaseURL>hi.mp4</BaseURL></Representation>
            </AdaptationSet>
            <AdaptationSet mimeType="audio/mp4" codecs="mp4a.40.2">
              <Representation id="audio" bandwidth="128000"><BaseURL>audio.m4a</BaseURL></Representation>
            </AdaptationSet>
        """.trimIndent()
        val mpd = """
            <MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT20S">
                <Period start="PT0S" duration="PT10S">$period</Period>
                <Period start="PT10S" duration="PT10S">$period</Period>
            </MPD>
        """.trimIndent()
        val result = DownloadTracks.parse(base, MimeTypes.APPLICATION_MPD, mpd.byteInputStream(), 1080)
        assertEquals(listOf(2160, 480), result.heights)
        assertEquals(listOf(StreamKey(0, 0, 0), StreamKey(0, 1, 0), StreamKey(1, 0, 0), StreamKey(1, 1, 0)), result.keys)
    }

    @Test fun retryDoesNotMergeObsoleteStreamKeysOrStaleQualityIds() {
        val video = StreamKey(0, 0, 1)
        val audio = StreamKey(0, 1, 0)
        val changed = DownloadTracks(MimeTypes.APPLICATION_M3U8, listOf(720), 720, listOf(video, audio))
        val id = "1:2:3:4|720"
        assertEquals(true, changed.replaces("1:2:3:4|1080", id, listOf(video, audio)))
        assertEquals(true, changed.replaces(id, id, listOf(StreamKey(0, 0, 2), audio)))
        assertEquals(true, changed.replaces(id, id, emptyList()))
        assertEquals(false, changed.replaces(id, id, listOf(audio, video)))
    }

    @Test fun restoredDownloadsStripPlayerCredentials() {
        val wrapper = "https://api.test/api/anixapp-proxy/media"
        assertNull(DirectDownload.uri("$wrapper?t=fixture"))
        assertEquals("https://cdn.test/segment.ts", DirectDownload.uri("$wrapper?u=https%3A%2F%2Fcdn.test%2Fsegment.ts").toString())
        val headers = JSONObject().put("Referer", "https://embed.test/").put("Origin", "https://embed.test")
            .put("Authorization", "fixture").put("Cookie", "fixture").put("User-Agent", "bad\r\nvalue")
        val data = JSONObject().put(DirectDownload.HEADERS_FIELD, headers).toString().toByteArray()
        assertEquals(mapOf("Origin" to "https://embed.test", "Referer" to "https://embed.test/"), DirectDownload.restoredHeaders(data))
    }
}
