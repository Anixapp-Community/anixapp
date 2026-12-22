package com.mobileapp.anix;

import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import com.mobileapp.anix.plugin.AnixAccelerationPlugin;
import com.mobileapp.anix.plugin.AnixBrowserPlugin;
import com.mobileapp.anix.plugin.AnixOAuthPlugin;
import com.mobileapp.anix.plugin.AnixPlayerPlugin;
import com.mobileapp.anix.plugin.AnixPushPlugin;
import com.mobileapp.anix.plugin.AnixQrPlugin;
import com.mobileapp.anix.plugin.AnixUpdaterPlugin;
import java.util.Locale;

@UnstableApi
public class MainActivity extends BridgeActivity {
    private volatile boolean pipEligible = false;
    private volatile boolean immersiveVideo = false;
    private volatile int pipAspectW = 16;
    private volatile int pipAspectH = 9;

    @Override
    protected void attachBaseContext(android.content.Context base) {
        WebGpuWebViewBootstrap.applyEarly(base);
        super.attachBaseContext(base);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        WebGpuWebViewBootstrap.applyEarly(this);
        registerPlugin(AnixPlayerPlugin.class);
        registerPlugin(AnixOAuthPlugin.class);
        registerPlugin(AnixBrowserPlugin.class);
        registerPlugin(AnixPushPlugin.class);
        registerPlugin(AnixQrPlugin.class);
        registerPlugin(AnixAccelerationPlugin.class);
        registerPlugin(AnixUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        drawUnderSystemBars();
    }

    /**
     * Глобальные отступы под строку состояния, вырез камеры и панель навигации задаём нативно на root-view:
     * так ни один fixed-элемент (шторки, Расписание, Профиль, шапка, модалки) не залезает под камеру или системные кнопки,
     * а в CSS нет двойных отступов снизу. В полноэкранном плеере (immersiveVideo) и PiP отступы обнуляются.
     */
    private void drawUnderSystemBars() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        int bgColor = Color.parseColor("#0e0e11");
        window.getDecorView().setBackgroundColor(bgColor);
        window.setStatusBarColor(bgColor);
        window.setNavigationBarColor(bgColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        }
        WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(window, window.getDecorView());
        insetsController.setAppearanceLightStatusBars(false);
        insetsController.setAppearanceLightNavigationBars(false);

        ViewCompat.setOnApplyWindowInsetsListener(window.getDecorView(), (view, insets) -> {
            boolean inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode();
            if (immersiveVideo || inPip) {
                view.setPadding(0, 0, 0, 0);
                publishInsets(Insets.NONE, false);
                return insets;
            }
            boolean keyboardVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int bottom = keyboardVisible ? Math.max(safe.bottom, keyboard) : safe.bottom;
            view.setPadding(safe.left, safe.top, safe.right, bottom);
            // Отступы уже применены нативно — обнуляем CSS --safe-*, чтобы не было двойных отступов
            publishInsets(Insets.NONE, keyboardVisible);
            return insets;
        });

        // После загрузки страницы значения нужно выставить заново: прежний документ исчез вместе с ними
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                ViewCompat.requestApplyInsets(getWindow().getDecorView());
            }

            @Override
            public void onPageLoaded(WebView webView) {
                ViewCompat.requestApplyInsets(getWindow().getDecorView());
            }
        });
    }

    public void setImmersiveVideo(boolean enabled) {
        this.immersiveVideo = enabled;
        runOnUiThread(() -> ViewCompat.requestApplyInsets(getWindow().getDecorView()));
    }

    private void publishInsets(Insets bars, boolean keyboardVisible) {
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web == null) return;
        float density = getResources().getDisplayMetrics().density;
        web.evaluateJavascript(
            String.format(
                Locale.US,
                "(function(s){s.setProperty('--safe-top','%.1fpx');s.setProperty('--safe-right','%.1fpx');s.setProperty('--safe-bottom','%.1fpx');s.setProperty('--safe-left','%.1fpx');})(document.documentElement.style)",
                bars.top / density,
                bars.right / density,
                keyboardVisible ? 0f : bars.bottom / density,
                bars.left / density
            ),
            null
        );
    }

    private Rational clampedPipAspect(int w, int h) {
        if (w <= 0 || h <= 0) return new Rational(16, 9);
        float ratio = (float) w / (float) h;
        // Android требует соотношение сторон в пределах [1/2.39, 2.39]
        if (ratio < 0.45f || ratio > 2.35f) return new Rational(16, 9);
        return new Rational(w, h);
    }

    public void setPipEligible(boolean eligible, int w, int h) {
        this.pipEligible = eligible;
        if (w > 0 && h > 0) {
            this.pipAspectW = w;
            this.pipAspectH = h;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runOnUiThread(() -> {
                try {
                    if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
                    PictureInPictureParams params = new PictureInPictureParams.Builder()
                        .setAspectRatio(clampedPipAspect(this.pipAspectW, this.pipAspectH))
                        .setAutoEnterEnabled(eligible)
                        .setSeamlessResizeEnabled(true)
                        .build();
                    setPictureInPictureParams(params);
                } catch (Throwable ignored) {}
            });
        }
    }

    public boolean enterNativePip(int w, int h) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return false;
        try {
            if (w > 0 && h > 0) {
                this.pipAspectW = w;
                this.pipAspectH = h;
            }
            PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                .setAspectRatio(clampedPipAspect(this.pipAspectW, this.pipAspectH));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                builder.setAutoEnterEnabled(this.pipEligible);
                builder.setSeamlessResizeEnabled(true);
            }
            return enterPictureInPictureMode(builder.build());
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (pipEligible && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isInPictureInPictureMode()) {
            enterNativePip(pipAspectW, pipAspectH);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // В режиме PiP Activity получает onPause(), но видео в WebView должно продолжать играть
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode()) {
            WebView web = getBridge() != null ? getBridge().getWebView() : null;
            if (web != null) {
                web.onResume();
                web.resumeTimers();
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web != null) {
            if (isInPictureInPictureMode) {
                web.onResume();
                web.resumeTimers();
            }
            web.evaluateJavascript(
                "(function(a){document.documentElement.classList.toggle('android-pip',a);window.dispatchEvent(new CustomEvent('anix:androidPip',{detail:{active:a}}));})("
                    + (isInPictureInPictureMode ? "true" : "false")
                    + ");",
                null
            );
        }
        if (!isInPictureInPictureMode) {
            ViewCompat.requestApplyInsets(getWindow().getDecorView());
            if (pipEligible) {
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.systemBars());
            }
        }
    }
}
