package com.anixapp.tv;

import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private AnixTvLanBridge lanBridge;

    @Override
    protected void attachBaseContext(android.content.Context base) {
        WebGpuWebViewBootstrap.applyEarly(base);
        super.attachBaseContext(base);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        WebGpuWebViewBootstrap.applyEarly(this);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;

        getBridge().setWebViewClient(new CdnBridgeWebViewClient(getBridge()));

        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        // HARDWARE layer on WebView composites <video> as a black surface on many TVs.
        webView.setLayerType(View.LAYER_TYPE_NONE, null);
        WebSettings settings = webView.getSettings();
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setNeedInitialFocus(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // Отключаем offscreen pre-raster: на ТВ с 1.5-2 ГБ ОЗУ пре-растеризация карточек вне экрана
        // быстро забивает GPU-тайлы и вызывает фризы при скролле.
        settings.setOffscreenPreRaster(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setGeolocationEnabled(false);
        lanBridge = new AnixTvLanBridge(this, webView);
        webView.addJavascriptInterface(lanBridge, "AnixTvLan");
        webView.addJavascriptInterface(new AnixDeviceBridge(this), "AnixDevice");
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        String jsKey = null;
        if (keyCode == KeyEvent.KEYCODE_DPAD_UP) jsKey = "ArrowUp";
        else if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN) jsKey = "ArrowDown";
        else if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT) jsKey = "ArrowLeft";
        else if (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) jsKey = "ArrowRight";
        else if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER) jsKey = "Select";

        if (jsKey != null && getBridge() != null) {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    final String keyArg = jsKey;
                    webView.post(() -> webView.evaluateJavascript(
                        "window.__anixTvKey&&window.__anixTvKey('" + keyArg + "')",
                        null
                    ));
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onDestroy() {
        if (lanBridge != null) lanBridge.stop();
        super.onDestroy();
    }
}
