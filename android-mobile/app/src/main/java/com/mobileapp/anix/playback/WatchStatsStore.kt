package com.mobileapp.anix.playback

import android.content.Context
import android.os.SystemClock
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.file.Files
import java.time.DateTimeException
import java.time.LocalDate
import java.util.Locale
import java.util.UUID

private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991L
private const val BACKUP_MAX_BYTES = 16 * 1024 * 1024
private const val OWNER_TIMEOUT_MS = 45_000L
private val uuidPattern = Regex("[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
private val datePattern = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")

internal class StatsError(val code: String, message: String) : Exception(message)

internal fun watchStatsFailure(error: Exception): JSONObject = JSONObject().put("ok", false).apply {
    if (error is StatsError) put("code", error.code).put("error", error.message)
    else put("code", "io").put("error", "Не удалось открыть или сохранить статистику просмотра")
}

private fun checkBackupSize(bytes: Long) {
    if (bytes > BACKUP_MAX_BYTES) throw StatsError("size", "Размер файла статистики превышает 16 МиБ")
}

private fun readBackup(input: InputStream, reportedSize: Long): JSONObject {
    checkBackupSize(reportedSize)
    val output = ByteArrayOutputStream()
    val chunk = ByteArray(DEFAULT_BUFFER_SIZE)
    while (true) {
        val count = input.read(chunk)
        if (count < 0) break
        checkBackupSize(output.size().toLong() + count)
        output.write(chunk, 0, count)
    }
    val text = try {
        Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(output.toByteArray())).toString()
    } catch (_: CharacterCodingException) {
        invalid()
    }
    return DocumentJson(text).document()
}

private fun invalid(): Nothing = throw StatsError("invalid", "Повреждённый файл статистики")

private fun Any?.safeInteger(min: Long = 0): Long? {
    val number = (this as? Number)?.toDouble() ?: return null
    if (number !in min.toDouble()..MAX_SAFE_INTEGER.toDouble()) return null
    return number.toLong().takeIf { it.toDouble() == number }
}

private fun JSONObject.number(key: String, min: Long = 0) = opt(key).safeInteger(min) ?: invalid()
private fun JSONObject.array(key: String) = optJSONArray(key) ?: invalid()
private fun JSONObject.obj(key: String) = optJSONObject(key) ?: invalid()
private fun JSONObject.string(key: String) = opt(key) as? String ?: invalid()

private fun String.trimMetadata() = trim {
    it == '\uFEFF' || it in '\t'..'\r' || it == '\u2028' || it == '\u2029' || Character.getType(it) == Character.SPACE_SEPARATOR.toInt()
}

private fun <T> JSONArray.parseItems(parse: (Any) -> T) = (0 until length()).map { parse(get(it)) }

private fun <K : Comparable<K>, V> List<V>.indexUnique(key: (V) -> K): Map<K, V> {
    val result = sortedMapOf<K, V>()
    for (item in this) if (result.put(key(item), item) != null) invalid()
    return result
}

private fun parseDays(days: JSONArray): Map<String, Long> {
    val entries = days.parseItems {
        val day = it as? JSONObject ?: invalid()
        val date = day.string("date")
        if (!datePattern.matches(date) || date.startsWith("0000")) invalid()
        try {
            LocalDate.parse(date)
        } catch (_: DateTimeException) {
            invalid()
        }
        date to day.number("watchedMs")
    }
    return entries.indexUnique { it.first }.mapValues { it.value.second }
}

private data class Session(
    val id: String,
    val releaseId: Long,
    val episodePosition: Long,
    val days: Map<String, Long>
) {
    fun json() = JSONObject().put("sessionId", id).put("releaseId", releaseId)
        .put("episodePosition", episodePosition).put("days", JSONArray(days.map { (date, ms) ->
            JSONObject().put("date", date).put("watchedMs", ms)
        }))

    fun merge(other: Session): Session {
        if (releaseId != other.releaseId || episodePosition != other.episodePosition) {
            throw StatsError("conflict", "В файле есть конфликт записей просмотра")
        }
        val combined = days.toSortedMap()
        for ((date, ms) in other.days) combined[date] = maxOf(combined[date] ?: 0L, ms)
        return copy(days = combined)
    }

    companion object {
        fun parse(value: JSONObject, days: Map<String, Long>): Session {
            val id = value.string("sessionId")
            if (!uuidPattern.matches(id)) invalid()
            return Session(id.lowercase(Locale.ROOT), value.number("releaseId", 1), value.number("episodePosition"), days)
        }
    }
}

private data class Field<T>(val value: T, val updated: Long)

private fun <T> newest(a: Field<T>?, b: Field<T>?, compare: (T, T) -> Int): Field<T>? = when {
    a == null -> b
    b == null -> a
    a.updated != b.updated -> if (a.updated > b.updated) a else b
    compare(a.value, b.value) >= 0 -> a
    else -> b
}

private fun compareGenres(a: List<String>, b: List<String>): Int {
    for (i in 0 until minOf(a.size, b.size)) {
        val order = a[i].compareTo(b[i])
        if (order != 0) return order
    }
    return a.size.compareTo(b.size)
}

private data class Release(val id: Long, val title: Field<String>?, val genres: Field<List<String>>?) {
    fun json() = JSONObject().put("releaseId", id).apply {
        title?.let { put("title", it.value).put("titleUpdatedAtMs", it.updated) }
        genres?.let { put("genres", JSONArray(it.value)).put("genresUpdatedAtMs", it.updated) }
    }

    fun merge(other: Release) = Release(id, newest(title, other.title, String::compareTo), newest(genres, other.genres, ::compareGenres))

    companion object {
        fun parse(value: JSONObject): Release {
            val title = if (value.has("title")) {
                val time = value.number("titleUpdatedAtMs")
                value.string("title").trimMetadata().takeIf { it.isNotEmpty() }?.let { Field(it, time) }
            } else null
            val genres = if (value.has("genres")) {
                val time = value.number("genresUpdatedAtMs")
                val list = value.array("genres").parseItems { (it as? String ?: invalid()).trimMetadata() }
                    .filter { it.isNotEmpty() }.sorted().distinctBy { it.lowercase(Locale.ROOT) }
                list.takeIf { it.isNotEmpty() }?.let { Field(it, time) }
            } else null
            return Release(value.number("releaseId", 1), title, genres)
        }
    }
}

private data class Document(
    val profile: Long,
    val sessions: Map<String, Session> = emptyMap(),
    val releases: Map<Long, Release> = emptyMap()
) {
    fun json() = JSONObject().put("schemaVersion", 1).put("profileId", profile)
        .put("sessions", JSONArray(sessions.values.map { it.json() }))
        .put("releases", JSONArray(releases.values.map { it.json() }))

    fun merge(incoming: Document): Document {
        val combinedSessions = sessions.toSortedMap()
        for ((id, session) in incoming.sessions) combinedSessions[id] = sessions[id]?.merge(session) ?: session
        val combinedReleases = releases.toSortedMap()
        for ((id, release) in incoming.releases) combinedReleases[id] = releases[id]?.merge(release) ?: release
        return Document(profile, combinedSessions, combinedReleases)
    }

    companion object {
        fun parse(value: JSONObject, profile: Long): Document {
            if (value.opt("schemaVersion").safeInteger() != 1L) throw StatsError("version", "Версия файла статистики не поддерживается")
            if (value.number("profileId", 1) != profile) throw StatsError("profile", "Этот файл относится к другому профилю")
            val sessions = value.array("sessions").parseItems {
                val session = it as? JSONObject ?: invalid()
                Session.parse(session, parseDays(session.array("days")))
            }.indexUnique { it.id }
            val releases = value.array("releases").parseItems { Release.parse(it as? JSONObject ?: invalid()) }.indexUnique { it.id }
            return Document(profile, sessions, releases)
        }
    }
}

// Android's JSONObject and JsonReader both accept malformed escapes. Check the JSON grammar
// before decoding a string with JSONTokener so a damaged journal can never be merged and replaced.
private class DocumentJson(private val text: String) {
    private var pos = if (text.startsWith('\uFEFF')) 1 else 0

    private fun skipWhitespace() {
        while (pos < text.length && text[pos] in " \t\r\n") pos++
    }

    private fun take(char: Char): Boolean {
        skipWhitespace()
        if (text.getOrNull(pos) != char) return false
        pos++
        return true
    }

    private fun match(pattern: Regex): String {
        val result = pattern.matchAt(text, pos) ?: invalid()
        pos = result.range.last + 1
        return result.value
    }

    private fun string(): String {
        skipWhitespace()
        val quoted = match(quotedString)
        return if ('\\' in quoted) JSONTokener(quoted).nextValue() as String else quoted.substring(1, quoted.length - 1)
    }

    private fun value(depth: Int): Any {
        if (depth > 64) invalid()
        skipWhitespace()
        return when (text.getOrNull(pos)) {
            '{' -> JSONObject().also { obj ->
                pos++
                if (!take('}')) {
                    do {
                        val key = string()
                        if (!take(':')) invalid()
                        obj.put(key, value(depth + 1))
                    } while (take(','))
                    if (!take('}')) invalid()
                }
            }
            '[' -> JSONArray().also { array ->
                pos++
                if (!take(']')) {
                    do { array.put(value(depth + 1)) } while (take(','))
                    if (!take(']')) invalid()
                }
            }
            '"' -> string()
            '-', in '0'..'9' -> match(jsonNumber).let { it.toLongOrNull() ?: (it.toDoubleOrNull()?.takeIf(Double::isFinite) ?: invalid()) }
            else -> when (match(keyword)) {
                "true" -> true
                "false" -> false
                else -> JSONObject.NULL
            }
        }
    }

    fun document(): JSONObject {
        val obj = value(0) as? JSONObject ?: invalid()
        skipWhitespace()
        if (pos != text.length) invalid()
        return obj
    }

    companion object {
        private val quotedString = Regex(""""(?:[^"\\\x00-\x1f]++|\\(?:["\\/bfnrt]|u[0-9A-Fa-f]{4}))*+"""")
        private val jsonNumber = Regex("""-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?""")
        private val keyword = Regex("true|false|null")
    }
}

class WatchStatsStore private constructor(private val context: Context) {
    @Volatile
    private var profile: Long? = null
    val activeProfileId: Long? get() = profile

    private data class Owner(val session: Session, val generation: String, var expires: Long)
    private var owner: Owner? = null
    @Volatile private var profileGeneration = 0L

    @Synchronized
    fun setActiveProfile(profileId: Long?) {
        val next = profileId?.takeIf { it in 1..MAX_SAFE_INTEGER }
        if (next != profile) {
            owner = null
            profileGeneration++
            profile = next
        }
    }

    private fun checkProfile(id: Long?) {
        if (id == null || id != profile) throw StatsError("profile", "Текущий профиль изменился")
    }

    private fun file(id: Long) = AtomicFile(File(File(context.filesDir, "watch-stats"), "$id.json"))

    private fun read(id: Long): Document {
        val file = file(id)
        val stream = try {
            file.openRead()
        } catch (error: FileNotFoundException) {
            // openRead recovers an interrupted write using the framework's legacy .bak file.
            if (Files.notExists(file.baseFile.toPath()) && Files.notExists(File("${file.baseFile}.bak").toPath())) return Document(id)
            throw error
        }
        val value = try {
            stream.use { DocumentJson(InputStreamReader(it, Charsets.UTF_8.newDecoder()).readText()).document() }
        } catch (_: CharacterCodingException) {
            invalid()
        }
        return Document.parse(value, id)
    }

    private fun mergeAndWrite(incoming: Document) {
        val id = incoming.profile
        checkProfile(id)
        val bytes = read(id).merge(incoming).json().toString().toByteArray(Charsets.UTF_8)
        val atomic = file(id)
        val stream = atomic.startWrite()
        try {
            stream.write(bytes)
            atomic.finishWrite(stream)
        } catch (failure: Throwable) {
            atomic.failWrite(stream)
            throw failure
        }
    }

    private fun begin(id: Long, value: JSONObject): JSONObject {
        val session = Session.parse(value, emptyMap())
        val generation = UUID.randomUUID().toString()
        owner = Owner(session, generation, SystemClock.elapsedRealtime() + OWNER_TIMEOUT_MS)
        return JSONObject().put("profileId", id).put("sessionId", session.id).put("generation", generation)
    }

    private fun save(id: Long, request: JSONObject, finish: Boolean): Boolean {
        val current = owner ?: return false
        val handle = request.optJSONObject("handle") ?: return false
        if (current.expires < SystemClock.elapsedRealtime() || handle.opt("profileId").safeInteger(1) != id ||
            handle.opt("sessionId") != current.session.id || handle.opt("generation") != current.generation) return false
        val days = parseDays(request.array("days"))
        if (days.isNotEmpty()) {
            val session = current.session.copy(days = days)
            mergeAndWrite(Document(id, sessions = mapOf(session.id to session)))
        }
        if (finish) owner = null else current.expires = SystemClock.elapsedRealtime() + OWNER_TIMEOUT_MS
        return true
    }

    internal class BackupTicket(val profileId: Long, val generation: Long, val snapshot: ByteArray?)

    @Synchronized
    internal fun prepareBackup(id: Long?, export: Boolean): BackupTicket {
        checkProfile(id)
        val profileId = requireNotNull(id)
        val snapshot = if (export) read(profileId).json().toString().toByteArray(Charsets.UTF_8) else null
        if (snapshot != null) checkBackupSize(snapshot.size.toLong())
        return BackupTicket(profileId, profileGeneration, snapshot)
    }

    internal fun checkBackupProfile(ticket: BackupTicket) {
        checkProfile(ticket.profileId)
        if (ticket.generation != profileGeneration) throw StatsError("profile", "Текущий профиль изменился")
    }

    internal fun importBackup(ticket: BackupTicket, input: InputStream, size: Long) {
        checkBackupProfile(ticket)
        val imported = Document.parse(readBackup(input, size), ticket.profileId)
        synchronized(this) {
            checkBackupProfile(ticket)
            mergeAndWrite(imported)
        }
    }

    internal fun exportBackup(ticket: BackupTicket, openOutput: () -> OutputStream) {
        val bytes = ticket.snapshot ?: invalid()
        checkBackupSize(bytes.size.toLong())
        writeForProfile(ticket, bytes, openOutput)
    }

    @Synchronized
    internal fun writeForProfile(ticket: BackupTicket, bytes: ByteArray, openOutput: () -> OutputStream) {
        checkBackupProfile(ticket)
        openOutput().use { it.write(bytes) }
    }

    /** Call on a worker thread. WebView and Media3 serialize all transactions on this instance. */
    @Synchronized
    fun perform(request: JSONObject): JSONObject = try {
        val id = request.opt("profileId").safeInteger(1)
        checkProfile(id)
        val profileId = requireNotNull(id)
        val value: Any? = when (request.opt("op")) {
            "read" -> read(profileId).json()
            "begin" -> begin(profileId, request.obj("session"))
            "save" -> save(profileId, request, false)
            "finish" -> save(profileId, request, true)
            "metadata" -> {
                val release = Release.parse(request.obj("release"))
                mergeAndWrite(Document(profileId, releases = mapOf(release.id to release)))
                null
            }
            else -> throw StatsError("invalid", "Неизвестная операция статистики")
        }
        JSONObject().put("ok", true).put("value", value)
    } catch (error: Exception) {
        watchStatsFailure(error)
    }

    companion object {
        @Volatile private var instance: WatchStatsStore? = null
        fun get(context: Context): WatchStatsStore = instance ?: synchronized(this) {
            instance ?: WatchStatsStore(context.applicationContext).also { instance = it }
        }

        internal fun profileFrom(value: Any?) = value.safeInteger(1)
    }
}
