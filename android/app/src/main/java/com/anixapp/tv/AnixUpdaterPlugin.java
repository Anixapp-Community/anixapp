package com.anixapp.tv;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AnixUpdater")
public class AnixUpdaterPlugin extends Plugin {
    private final AtomicBoolean running = new AtomicBoolean();
    private volatile boolean cancelled;
    private volatile File ready;

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void info(PluginCall call) throws PackageManager.NameNotFoundException {
        PackageInfo app = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
        call.resolve(new JSObject().put("versionName", app.versionName)
            .put("versionCode", app.versionCode).put("canInstall", canInstall()));
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void download(PluginCall call) {
        if (!running.compareAndSet(false, true)) {
            call.reject("Обновление уже скачивается");
            return;
        }
        cancelled = false;
        new Thread(() -> fetch(call), "TV-APK").start();
    }

    private void fetch(PluginCall call) {
        File dir = new File(getContext().getCacheDir(), "updates");
        File apk = null;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(call.getString("url", ""));
            if (!"https".equals(url.getProtocol()) ||
                !("anixapp.com".equalsIgnoreCase(url.getHost()) || "github.com".equalsIgnoreCase(url.getHost()))) {
                throw new IOException("Недопустимый адрес обновления");
            }
            dir.mkdirs();
            File[] files = dir.listFiles();
            if (files != null) for (File old : files) if (!old.equals(ready)) old.delete();
            apk = File.createTempFile("tv-", ".apk", dir);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "AnixApp-TV-Updater");
            int status = conn.getResponseCode();
            if (status != 200) throw new IOException("HTTP " + status);
            long total = conn.getContentLengthLong(), received = 0, last = 0;
            try (InputStream input = conn.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                byte[] buffer = new byte[65536];
                int n;
                while ((n = input.read(buffer)) != -1) {
                    if (cancelled) throw new IOException("Загрузка отменена");
                    received += n;
                    if (received > 256L * 1024 * 1024) throw new IOException("Слишком большой APK");
                    out.write(buffer, 0, n);
                    long now = SystemClock.elapsedRealtime();
                    if (now - last >= 200) {
                        last = now;
                        notifyListeners("progress", new JSObject().put("received", received)
                            .put("total", total).put("percent", total > 0 ? (int)(100 * received / total) : 0));
                    }
                }
            }
            if (total > 0 && received != total) throw new IOException("APK загружен не полностью");
            verify(apk);
            ready = apk;
            call.resolve(new JSObject().put("path", apk.getAbsolutePath()));
        } catch (Exception e) {
            if (apk != null) apk.delete();
            call.reject(e.getMessage(), e);
        } finally {
            if (conn != null) conn.disconnect();
            running.set(false);
        }
    }

    @SuppressWarnings("deprecation")
    private void verify(File apk) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        PackageInfo app = pm.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
        PackageInfo update = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
        if (update == null || !app.packageName.equals(update.packageName))
            throw new IOException("Некорректный APK для Android TV");
        if (update.signatures == null || !Arrays.equals(app.signatures, update.signatures))
            throw new IOException("Подпись APK отличается от установленного приложения");
        if (update.versionCode < app.versionCode)
            throw new IOException("Android не разрешает установить более старую сборку поверх текущей");
    }

    @PluginMethod
    public void install(PluginCall call) {
        File apk = ready;
        if (apk == null || !apk.isFile() || !apk.getAbsolutePath().equals(call.getString("path"))) {
            call.reject("Скачайте обновление заново");
            return;
        }
        try {
            String id = getContext().getPackageName();
            if (!canInstall()) {
                try {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + id)));
                } catch (android.content.ActivityNotFoundException e) {
                    getActivity().startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));
                }
                call.resolve(new JSObject().put("needsPermission", true));
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), id + ".fileprovider", apk);
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            call.resolve(new JSObject().put("started", true));
        } catch (Exception e) {
            call.reject("Не удалось открыть установщик Android TV", e);
        }
    }
}
