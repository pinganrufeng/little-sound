package com.littlesound.stage;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.lang.ref.WeakReference;
import java.net.InetAddress;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The stage of Little Sound, from the laptop, on this device. The page itself is the one every
 * browser gets (app/src/stage). This adds what a browser can't do: the screen stays on, the
 * click goes on with the screen off, and the laptop is found again without scanning.
 */
public class MainActivity extends Activity {
    private static final String HOME = "file:///android_asset/home.html";
    private static final Pattern HOST = Pattern.compile("(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})");
    private static final Pattern CODE = Pattern.compile("[a-z0-9]{8}");
    private static WeakReference<MainActivity> shown = new WeakReference<>(null);

    private StageView web;
    private SharedPreferences saved;
    private final ExecutorService work = Executors.newSingleThreadExecutor();

    /** A page thinks it is hidden when the screen goes off, and then its timers nearly stop. */
    private static final class StageView extends WebView {
        StageView(Context c) {
            super(c);
        }

        @Override
        protected void onWindowVisibilityChanged(int visibility) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        shown = new WeakReference<>(this);
        saved = getSharedPreferences("stage", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (Build.VERSION.SDK_INT >= 28) // the colour goes on beside the camera, the page does not
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;

        FrameLayout room = new FrameLayout(this);
        room.setBackgroundColor(Color.rgb(0x12, 0x0A, 0x24));
        web = new StageView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        room.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(room);
        if (Build.VERSION.SDK_INT >= 30)
            room.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100); // the page has its own text size
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "LittleSoundApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !allowed(r.getUrl());
            }

            /** Android stopped the page, for example because memory ran out: start again instead of closing. */
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                Log.w("Stage", "the page was stopped, crashed: " + (Build.VERSION.SDK_INT >= 26 && d.didCrash()));
                recreate();
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) home("away");
            }
        });
        if (!openLink(getIntent())) home("");
    }

    /** The whole screen for the stage. A swipe from the edge shows the clock and the buttons for a moment. */
    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (!focus) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsets.Type.systemBars());
        } else
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent);
    }

    @Override
    public void onBackPressed() {
        if (HOME.equals(bare(web.getUrl()))) super.onBackPressed();
        else web.evaluateJavascript("window.stageBack && window.stageBack()", did -> {
            if (!"true".equals(did)) home("left");
        });
    }

    @Override
    protected void onDestroy() {
        stopService(new Intent(this, ClickService.class));
        work.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    /** "Turn off" in the notification. */
    static void clickOff() {
        MainActivity a = shown.get();
        if (a != null) a.runOnUiThread(() -> a.web.evaluateJavascript("window.stageClickOff && window.stageClickOff()", null));
    }

    private static String bare(String url) {
        return url == null ? "" : url.split("#")[0];
    }

    private void home(String why) {
        stopService(new Intent(this, ClickService.class));
        web.loadUrl(HOME + "#" + why);
    }

    /** Only our own start page, and computers inside the local network. */
    private static boolean allowed(Uri u) {
        if (bare(u.toString()).equals(HOME)) return true;
        return "http".equals(u.getScheme()) && u.getAuthority() != null && local(u.getAuthority());
    }

    private static boolean local(String host) {
        Matcher m = HOST.matcher(host);
        if (!m.matches()) return false;
        try {
            InetAddress a = InetAddress.getByName(m.group(1)); // digits only: asks no server
            return a.isSiteLocalAddress() || a.isLinkLocalAddress();
        } catch (Exception e) {
            return false;
        }
    }

    private boolean openLink(Intent intent) {
        Uri u = intent == null ? null : intent.getData();
        if (u == null || !"littlesound".equals(u.getScheme())) return false;
        String host = u.getQueryParameter("h"), code = u.getQueryParameter("k");
        return open(host == null ? "" : host, code == null ? "" : code);
    }

    private boolean open(String host, String code) {
        if (work.isShutdown() || !local(host) || !CODE.matcher(code).matches()) return false;
        saved.edit().putString("host", host).putString("code", code).remove("id").apply();
        String test = BuildConfig.DEBUG ? "#test" : "";
        web.loadUrl("http://" + host + "/?k=" + code + test);
        // remember which laptop it is: its address may be another one tomorrow
        work.execute(() -> {
            JSONArray list = Finder.look(host.split(":")[0]);
            for (int i = 0; i < list.length(); i++) {
                JSONObject x = list.optJSONObject(i);
                if (host.equals(x.optString("host"))) saved.edit().putString("id", x.optString("id")).apply();
            }
        });
        return true;
    }

    /** What the pages may ask of the app. */
    private final class Bridge {
        @JavascriptInterface
        public String get(String key) {
            return saved.getString("page." + key, null);
        }

        @JavascriptInterface
        public void set(String key, String value) {
            saved.edit().putString("page." + key, value).apply();
        }

        /** the click was turned on or off */
        @JavascriptInterface
        public void ears(boolean on) {
            runOnUiThread(() -> {
                Intent i = new Intent(MainActivity.this, ClickService.class);
                if (!on) {
                    stopService(i);
                    return;
                }
                if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                else startService(i);
            });
        }

        @JavascriptInterface
        public void home() {
            runOnUiThread(() -> MainActivity.this.home("left"));
        }

        /** the stage used last: {"host", "code", "id"} */
        @JavascriptInterface
        public String last() {
            try {
                return new JSONObject().put("host", saved.getString("host", "")).put("code", saved.getString("code", "")).put("id", saved.getString("id", "")).toString();
            } catch (org.json.JSONException e) {
                return "{}";
            }
        }

        /** Look for laptops; the answer goes to window.found(list). */
        @JavascriptInterface
        public void look() {
            if (work.isShutdown()) return;
            work.execute(() -> {
                String host = saved.getString("host", "");
                JSONArray list = Finder.look(host.isEmpty() ? null : host.split(":")[0]);
                runOnUiThread(() -> web.evaluateJavascript("window.found && window.found(" + list + ")", null));
            });
        }

        @JavascriptInterface
        public void open(String host, String code) {
            runOnUiThread(() -> {
                if (!MainActivity.this.open(host, code)) web.evaluateJavascript("window.refused && window.refused()", null);
            });
        }
    }
}
