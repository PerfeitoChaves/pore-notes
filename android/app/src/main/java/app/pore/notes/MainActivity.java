package app.pore.notes;

import android.graphics.Bitmap;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    /**
     * Whether the page has a use for back right now (an overlay to close, an
     * earlier page). The page reports it through PoreNative.setBackHandler.
     * Until it does, every back goes to the page, as it did before the page
     * could report. Main thread only.
     */
    private boolean pageHandlesBack = true;
    private OnBackPressedCallback pageBackCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PoreGoogleAuthPlugin.class);
        registerPlugin(PoreNativePlugin.class);
        registerPlugin(PoreSpeechPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    boolean handled = super.onRenderProcessGone(view, detail);
                    if (!handled) {
                        // A WebView whose renderer died cannot recover via reload(); recreate the activity cleanly.
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                recreate();
                            }
                        });
                    }
                    return true;
                }

                @Override
                public void onPageStarted(WebView view, String url, Bitmap favicon) {
                    super.onPageStarted(view, url, favicon);
                    // A page that is (re)loading has not reported yet.
                    setPageHandlesBack(true);
                }

                @Override
                public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                    super.doUpdateVisitedHistory(view, url, isReload);
                    updateBackCallback();
                }
            });
        }

        pageBackCallback = new OnBackPressedCallback(true) {
            // Android 14 and later report the gesture while the finger is still down (older
            // versions, and the back button, only call handleOnBackPressed): the page follows it.
            @Override
            public void handleOnBackStarted(@NonNull BackEventCompat event) {
                tellPage("pore:android-back-progress", event.getProgress());
            }

            @Override
            public void handleOnBackProgressed(@NonNull BackEventCompat event) {
                tellPage("pore:android-back-progress", event.getProgress());
            }

            @Override
            public void handleOnBackCancelled() {
                tellPage("pore:android-back-cancel", 0f);
            }

            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    passBackToSystem(this);
                    return;
                }
                final OnBackPressedCallback self = this;
                webView.evaluateJavascript(
                    "(function(){var e=new CustomEvent('pore:android-back',{cancelable:true});return !window.dispatchEvent(e);})();",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            passBackToSystem(self);
                        }
                    }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, pageBackCallback);
        updateBackCallback();
    }

    private void tellPage(String event, float detail) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('" + event + "',{detail:" + detail + "}))",
            null
        );
    }

    /** Called by PoreNativePlugin, on the main thread. */
    void setPageHandlesBack(boolean handles) {
        pageHandlesBack = handles;
        updateBackCallback();
    }

    /**
     * Takes back only while the page or the WebView's own history can use it.
     * Otherwise the callback stays off and the system handles back itself,
     * which is what lets predictive back animate to the home screen.
     */
    private void updateBackCallback() {
        if (pageBackCallback == null) {
            return;
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        boolean webHistory = webView != null && webView.canGoBack();
        pageBackCallback.setEnabled(pageHandlesBack || webHistory);
    }

    /** The page had no use for this back after all (a stale report): let the system act. */
    private void passBackToSystem(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        updateBackCallback();
    }
}
