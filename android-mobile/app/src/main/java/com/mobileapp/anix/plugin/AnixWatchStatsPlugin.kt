package com.mobileapp.anix.plugin

import android.app.Activity
import android.app.PendingIntent
import android.content.ClipData
import android.content.ContentResolver
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.mobileapp.anix.playback.StatsError
import com.mobileapp.anix.playback.WatchStatsStore
import com.mobileapp.anix.playback.watchStatsFailure
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.Base64
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.CRC32

private const val PNG_MAX_BYTES = 8 * 1024 * 1024
private const val SHARE_LIFETIME_MS = 24 * 60 * 60 * 1000L
private const val SELECTION_FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT

private fun invalidPng(): Nothing = throw StatsError("invalid", "Некорректная PNG-карточка итогов года")
private fun oversizedPng(): Nothing = throw StatsError("size", "Размер PNG-карточки превышает 8 МиБ")

private fun decodeCardPng(value: Any?): ByteArray {
    val encoded = value as? String ?: invalidPng()
    if (encoded.length > (PNG_MAX_BYTES + 2) / 3 * 4) oversizedPng()
    val bytes = try {
        Base64.getDecoder().decode(encoded)
    } catch (_: IllegalArgumentException) {
        invalidPng()
    }
    if (bytes.size > PNG_MAX_BYTES) oversizedPng()
    val png = ByteBuffer.wrap(bytes)
    if (bytes.size < 45 || png.long != 0x89504E470D0A1A0AuL.toLong()) invalidPng()
    var hasData = false
    var hasEnd = false
    while (png.remaining() >= 12 && !hasEnd) {
        val length = png.int
        if (length < 0 || length > png.remaining() - 8) invalidPng()
        val typeOffset = png.position()
        val type = png.int
        if (typeOffset == 12) {
            if (type != 0x49484452 || length != 13 || png.getInt(16) != 1080 || png.getInt(20) != 1350) invalidPng()
        }
        when (type) {
            0x49444154 -> hasData = true // IDAT
            0x49454E44 -> { if (length != 0) invalidPng(); hasEnd = true } // IEND
        }
        png.position(png.position() + length)
        val crc = CRC32().apply { update(bytes, typeOffset, length + 4) }
        if (png.int != crc.value.toInt()) invalidPng()
    }
    if (!hasData || !hasEnd || png.hasRemaining()) invalidPng()
    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: invalidPng()
    try {
        if (bitmap.width != 1080 || bitmap.height != 1350) invalidPng()
    } finally {
        bitmap.recycle()
    }
    return bytes
}

@CapacitorPlugin(name = "AnixWatchStats")
class AnixWatchStatsPlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()
    private val documents = Executors.newSingleThreadExecutor()
    private val store by lazy { WatchStatsStore.get(context) }

    private data class SharedCard(val file: File, val signal: Intent, val selection: PendingIntent)
    private data class Transfer(val ticket: WatchStatsStore.BackupTicket, val png: ByteArray? = null, val share: SharedCard? = null)
    private val picker = AtomicReference<Transfer?>()

    override fun load() {
        super.load()
        io.execute { cleanSharedCards() }
    }

    @PluginMethod
    fun setActiveProfile(call: PluginCall) {
        io.execute {
            val value = call.data.opt("profileId")
            val profile = WatchStatsStore.profileFrom(value)
            store.setActiveProfile(profile)
            if (profile == null && !call.data.isNull("profileId")) call.reject("Недопустимый профиль")
            else call.resolve()
        }
    }

    @PluginMethod
    fun request(call: PluginCall) {
        io.execute {
            val op = call.getString("op")
            when (op) {
                "backupImport", "backupExport", "pngSave", "pngShare" -> openPicker(call, op)
                else -> call.resolve(JSObject.fromJSONObject(store.perform(call.data)))
            }
        }
    }

    private fun openPicker(call: PluginCall, op: String) {
        if (picker.get() != null) {
            call.resolve(JSObject().put("ok", false).put("code", "unavailable").put("error", "Выбор документа уже открыт"))
            return
        }
        try {
            val ticket = store.prepareBackup(WatchStatsStore.profileFrom(call.data.opt("profileId")), op == "backupExport")
            when (op) {
                "backupImport" -> launch(call, Transfer(ticket), documentIntent("application/json", null))
                "backupExport" -> launch(call, Transfer(ticket), documentIntent("application/json", "anix-watch-stats.json"))
                else -> {
                    val year = WatchStatsStore.profileFrom(call.data.opt("year"))?.takeIf { it in 1..9999 }
                        ?: throw StatsError("invalid", "Некорректный год карточки")
                    // Capacitor may save pending call options in the Activity's instance state.
                    val bytes = decodeCardPng(call.data.remove("pngBase64"))
                    val name = "anix-$year.png"
                    if (op == "pngSave") launch(call, Transfer(ticket, png = bytes), documentIntent("image/png", name))
                    else shareCard(call, ticket, bytes, name)
                }
            }
        } catch (error: Exception) {
            call.resolve(JSObject.fromJSONObject(watchStatsFailure(error)))
        }
    }

    private fun documentIntent(mime: String, filename: String?) =
        Intent(if (filename == null) Intent.ACTION_OPEN_DOCUMENT else Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime
            if (filename != null) putExtra(Intent.EXTRA_TITLE, filename)
        }

    private fun cleanSharedCards() {
        val cutoff = System.currentTimeMillis() - SHARE_LIFETIME_MS
        File(context.cacheDir, "watch-stats-cards").listFiles()?.forEach {
            if (it.isFile && it.name.endsWith(".png") && it.lastModified() < cutoff) it.delete()
        }
    }

    private fun shareCard(call: PluginCall, ticket: WatchStatsStore.BackupTicket, bytes: ByteArray, name: String) {
        cleanSharedCards()
        val directory = File(context.cacheDir, "watch-stats-cards")
        if (!directory.isDirectory && !directory.mkdirs()) throw IOException()
        val file = File.createTempFile("card-", ".png", directory)
        try {
            store.writeForProfile(ticket, bytes) { file.outputStream() }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file, name)
            val clip = ClipData.newRawUri(name, uri)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = clip
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            // A selected target consumes this one-shot sender even if its Activity returns RESULT_CANCELED.
            val signal = Intent("${context.packageName}.WATCH_STATS_CHOSEN.${UUID.randomUUID()}").setPackage(context.packageName)
            val selection = PendingIntent.getBroadcast(context, 0, signal, SELECTION_FLAGS)
            val chooser = Intent.createChooser(send, "Поделиться итогами года", selection.intentSender).apply {
                clipData = clip
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            launch(call, Transfer(ticket, share = SharedCard(file, signal, selection)), chooser)
        } catch (error: Exception) {
            file.delete()
            throw error
        }
    }

    private fun launch(call: PluginCall, transfer: Transfer, intent: Intent) {
        picker.set(transfer)
        bridge.executeOnMainThread {
            try {
                store.checkBackupProfile(transfer.ticket)
                startActivityForResult(call, intent, "documentResult")
            } catch (error: Exception) {
                picker.compareAndSet(transfer, null)
                transfer.share?.let { share -> share.selection.cancel(); io.execute { share.file.delete() } }
                call.resolve(JSObject.fromJSONObject(watchStatsFailure(error)))
            }
        }
    }

    @ActivityCallback
    private fun documentResult(call: PluginCall?, result: ActivityResult) {
        val transfer = picker.getAndSet(null)
        if (call == null) return
        if (transfer == null) {
            call.resolve(JSObject().put("ok", false).put("code", "profile").put("error", "Сеанс выбора файла завершён"))
            return
        }
        val uri = result.data?.data
        // Preserve WebView profile changes already queued before the system returned.
        io.execute { documents.execute { finish(call, transfer, uri, result.resultCode) } }
    }

    private fun finish(call: PluginCall, transfer: Transfer, uri: Uri?, resultCode: Int) {
        try {
            val share = transfer.share
            val cancelled = if (share != null) {
                val waiting = PendingIntent.getBroadcast(context, 0, share.signal, SELECTION_FLAGS or PendingIntent.FLAG_NO_CREATE)
                val dismissed = resultCode != Activity.RESULT_OK && waiting != null
                share.selection.cancel()
                if (dismissed) share.file.delete()
                dismissed
            } else resultCode == Activity.RESULT_CANCELED
            if (cancelled) {
                call.resolve(JSObject().put("ok", true).put("value", "cancelled"))
                return
            }
            store.checkBackupProfile(transfer.ticket)
            if (share == null) {
                if (resultCode != Activity.RESULT_OK || uri == null || uri.scheme != ContentResolver.SCHEME_CONTENT) throw IOException()
                transferDocument(transfer, uri)
            }
            call.resolve(JSObject().put("ok", true).put("value", "done"))
        } catch (error: Exception) {
            call.resolve(JSObject.fromJSONObject(watchStatsFailure(error)))
        }
    }

    private fun transferDocument(transfer: Transfer, uri: Uri) {
        val resolver = context.contentResolver
        val ticket = transfer.ticket
        val output = { resolver.openOutputStream(uri, "wt") ?: throw IOException() }
        when {
            transfer.png != null -> store.writeForProfile(ticket, transfer.png, output)
            ticket.snapshot != null -> store.exportBackup(ticket, output)
            else -> {
                val descriptor = resolver.openAssetFileDescriptor(uri, "r") ?: throw IOException()
                descriptor.use { file -> file.createInputStream().use { store.importBackup(ticket, it, file.length) } }
            }
        }
    }

    override fun handleOnDestroy() {
        io.execute { documents.shutdown() }
        io.shutdown()
        super.handleOnDestroy()
    }
}
