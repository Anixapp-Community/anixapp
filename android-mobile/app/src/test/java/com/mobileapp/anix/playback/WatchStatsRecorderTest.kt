package com.mobileapp.anix.playback

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class WatchStatsRecorderTest {
    private var elapsed = 0L
    private var wall = Instant.parse("2024-12-31T23:59:59Z").toEpochMilli()
    private val recorder = WatchStatsRecorder({ elapsed }, { wall }, { ZoneId.of("UTC") })

    private fun advance(ms: Long) {
        elapsed += ms
        wall += ms
    }

    @Test fun tracksActualTimeAcrossMidnightAtDoubleSpeed() {
        recorder.start(1000, 2.0)
        advance(2000)
        assertEquals(2000L, recorder.observe(5000, 2.0))
        assertEquals(mapOf("2024-12-31" to 1000L, "2025-01-01" to 1000L), recorder.days())
    }

    @Test fun ignoresPausesDiscontinuitiesAndUnobservedGaps() {
        recorder.start(1000, 1.0)
        advance(1500)
        assertEquals(1500L, recorder.observe(2500, 1.0))
        recorder.stop()
        advance(1000)
        assertEquals(0L, recorder.observe(2500, 1.0))
        recorder.start(25_000, 1.0)
        advance(1000)
        assertEquals(0L, recorder.observe(25_000, 1.0))
        advance(1000)
        assertEquals(0L, recorder.observe(50_000, 1.0))
        advance(6000)
        assertEquals(0L, recorder.observe(56_000, 1.0))
        advance(1000)
        assertEquals(1000L, recorder.observe(57_000, 1.0))
        assertEquals(2500L, recorder.days().values.sum())
    }

    @Test fun startsFreshForTheNextEpisode() {
        recorder.start(1000, 1.0)
        advance(1000)
        recorder.observe(2000, 1.0)
        val next = WatchStatsRecorder({ elapsed }, { wall }, { ZoneId.of("UTC") })
        next.start(0, 1.0)
        advance(1000)
        assertEquals(1000L, next.observe(1000, 1.0))
        assertEquals(1000L, next.days().values.sum())
        assertEquals(1000L, recorder.days().values.sum())
    }

    @Test fun resetsBaselineOnSpeedChangeAndCountsRewatchedPlayback() {
        recorder.start(5000, 1.0)
        advance(1000)
        assertEquals(1000L, recorder.observe(6000, 1.0))
        // Rewind to earlier scene and resume at 2x speed
        recorder.start(2000, 2.0)
        advance(1000)
        assertEquals(1000L, recorder.observe(4000, 2.0))
        // Speed mismatch mid-interval drops that single sample and resets baseline
        advance(1000)
        assertEquals(0L, recorder.observe(5000, 1.5))
        advance(1000)
        assertEquals(1000L, recorder.observe(6500, 1.5))
        assertEquals(3000L, recorder.days().values.sum())
    }
}
