package com.mobileapp.anix.playback

import android.os.SystemClock
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import kotlin.math.abs

internal class WatchStatsRecorder(
    private val monotonicMs: () -> Long,
    private val wallMs: () -> Long,
    private val zone: () -> ZoneId,
) {
    private data class Sample(val elapsed: Long, val wall: Long, val position: Long, val rate: Double, val zone: ZoneId)

    private var previous: Sample? = null
    private val totals = mutableMapOf<String, Long>()

    private fun sample(positionMs: Long, rate: Double) = Sample(monotonicMs(), wallMs(), positionMs, rate, zone())

    fun start(positionMs: Long, rate: Double) {
        previous = sample(positionMs, rate)
    }

    fun stop() {
        previous = null
    }

    fun days(): Map<String, Long> = totals.toMap()

    fun observe(positionMs: Long, rate: Double): Long {
        val start = previous ?: return 0
        val next = sample(positionMs, rate)
        previous = next
        val elapsed = next.elapsed - start.elapsed
        val progress = next.position - start.position
        if (elapsed !in 1..5000 || progress <= 0 || rate <= 0 || rate != start.rate || start.zone != next.zone ||
            abs(next.wall - start.wall - elapsed) > 1000 || progress > elapsed * rate * 1.2 + 250
        ) return 0
        val finish = start.wall + elapsed
        var cursor = start.wall
        while (cursor < finish) {
            val day = Instant.ofEpochMilli(cursor).atZone(start.zone).toLocalDate()
            val boundary = day.plusDays(1).atStartOfDay(start.zone).toInstant().toEpochMilli()
            val end = minOf(finish, boundary)
            val key = day.toString()
            totals[key] = (totals[key] ?: 0) + end - cursor
            cursor = end
        }
        return elapsed
    }
}

@UnstableApi
internal class Media3WatchStats(private val store: WatchStatsStore, private val scope: CoroutineScope) {
    private data class Session(
        val profileId: Long,
        val releaseId: Long,
        val episodePosition: Int,
        val title: String,
        val sessionId: String = UUID.randomUUID().toString(),
        val saved: MutableMap<String, Long> = mutableMapOf(),
        var titleSaved: Boolean = false,
    )

    private data class Recording(
        val session: Session,
        val clock: WatchStatsRecorder,
        var handle: JSONObject? = null,
        var baseline: Map<String, Long> = emptyMap(),
        var sinceSave: Long = 0L,
        var lost: Boolean = false,
    )

    private var session: Session? = null
    private var recording: Recording? = null
    private var ticker: Job? = null
    private var pending: Job? = null

    fun episode(profileId: Long?, releaseId: Long?, episodePosition: Int?, title: String) {
        stop()
        session = if (profileId != null && releaseId != null && episodePosition != null) {
            Session(profileId, releaseId, episodePosition, title)
        } else null
    }

    fun playing(player: Player) {
        if (!player.isPlaying) {
            stop(player)
            return
        }
        val current = session ?: return
        if (store.activeProfileId != current.profileId || recording != null) return
        val clock = WatchStatsRecorder(SystemClock::elapsedRealtime, System::currentTimeMillis, ZoneId::systemDefault)
        val active = Recording(current, clock)
        recording = active
        clock.start(player.currentPosition, player.playbackParameters.speed.toDouble())
        enqueue {
            active.baseline = current.saved.toMap()
            val response = request(current, "begin") {
                put("session", JSONObject().put("sessionId", current.sessionId)
                    .put("releaseId", current.releaseId).put("episodePosition", current.episodePosition))
            }
            active.handle = response.optJSONObject("value")
        }
        ticker = scope.launch {
            while (true) {
                delay(1000)
                if (store.activeProfileId != current.profileId) {
                    stop()
                    break
                }
                if (player.isPlaying) observe(player, active)
            }
        }
    }

    fun positionChanged(player: Player) {
        val active = recording ?: return
        active.clock.start(player.currentPosition, player.playbackParameters.speed.toDouble())
    }

    fun stop(player: Player? = null) {
        val active = recording ?: return
        if (player != null) observe(player, active)
        active.clock.stop()
        val oldTicker = ticker
        ticker = null
        recording = null
        oldTicker?.cancel()
        save(active, true)
    }

    private fun observe(player: Player, active: Recording) {
        if (active.lost) return
        val elapsed = active.clock.observe(player.currentPosition, player.playbackParameters.speed.toDouble())
        active.sinceSave += elapsed
        if (active.sinceSave >= 15_000) save(active, false)
    }

    private fun enqueue(operation: suspend () -> Unit) {
        val prior = pending
        pending = scope.launch {
            prior?.join()
            operation()
        }
    }

    private suspend fun request(current: Session, operation: String, fields: JSONObject.() -> Unit): JSONObject {
        val input = JSONObject().put("profileId", current.profileId).put("op", operation).apply(fields)
        return withContext(Dispatchers.IO) { store.perform(input) }
    }

    private fun save(active: Recording, finish: Boolean) {
        val current = active.session
        val accrued = active.clock.days()
        active.sinceSave = 0
        enqueue {
            val handle = active.handle ?: return@enqueue
            if (active.lost) return@enqueue
            val values = accrued.mapValues { (day, ms) -> (active.baseline[day] ?: 0) + ms }
            val response = request(current, if (finish) "finish" else "save") {
                put("handle", handle)
                put("days", JSONArray().apply {
                    values.forEach { (date, ms) -> put(JSONObject().put("date", date).put("watchedMs", ms)) }
                })
            }
            if (!response.optBoolean("ok")) return@enqueue
            if (!response.optBoolean("value")) {
                active.lost = true
                return@enqueue
            }
            current.saved.putAll(values)
            if (values.isNotEmpty() && current.title.isNotBlank() && !current.titleSaved) {
                current.titleSaved = request(current, "metadata") {
                    put("release", JSONObject().put("releaseId", current.releaseId)
                        .put("title", current.title).put("titleUpdatedAtMs", 0))
                }.optBoolean("ok")
            }
        }
    }
}
