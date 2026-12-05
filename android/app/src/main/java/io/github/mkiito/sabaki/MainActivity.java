package io.github.mkiito.sabaki;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Shows the Sabaki web app (copied into assets/www when the app is built) full screen,
 * and connects it to the phone: opening .sgf files that other apps hand over,
 * the file picker, saving files, the clipboard and links.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";
    private static final int REQUEST_OPEN = 1;
    private static final int REQUEST_SAVE = 2;
    private static final int MAX_FILE_BYTES = 16 * 1024 * 1024;

    private WebView webView;
    private ClipboardManager clipboard;
    private boolean pageReady = false;
    private final List<String> queuedScripts = new ArrayList<>();
    private ValueCallback<Uri[]> openCallback;
    private byte[] saveBytes;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);

        // Serves the files in assets/www under a made-up https address, so the page runs
        // in a normal "secure" web context (storage, clipboard, and so on).
        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF1B1D1F);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(webView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);

        webView.addJavascriptInterface(new Bridge(), "SabakiAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();

                if (HOST.equals(url.getHost())) return false;

                // Links in comments open in the browser, never inside the app.
                openExternal(url.toString());
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (pageReady) return;

                pageReady = true;
                for (String script : queuedScripts) webView.evaluateJavascript(script, null);
                queuedScripts.clear();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            // The page's "open file" button.
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (openCallback != null) openCallback.onReceiveValue(null);
                openCallback = callback;

                try {
                    startActivityForResult(params.createIntent(), REQUEST_OPEN);
                } catch (ActivityNotFoundException e) {
                    openCallback = null;
                    callback.onReceiveValue(null);
                }

                return true;
            }
        });

        webView.loadUrl(START_URL);
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        ViewGroup parent = (ViewGroup) webView.getParent();
        if (parent != null) parent.removeView(webView);

        webView.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The page keeps one history entry for each open menu or window,
        // so "back" closes the top one before it leaves the app.
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_OPEN) {
            if (openCallback != null) {
                openCallback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                openCallback = null;
            }

            return;
        }

        if (requestCode == REQUEST_SAVE) {
            byte[] bytes = saveBytes;
            saveBytes = null;

            if (resultCode == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (out == null) throw new IOException("no stream");

                    out.write(bytes);
                    toast(getString(R.string.saved));
                } catch (Exception e) {
                    toast(getString(R.string.cannot_save));
                }
            }

            return;
        }

        super.onActivityResult(requestCode, resultCode, data);
    }

    // Files from other apps

    private void handleIntent(Intent intent) {
        if (intent == null) return;

        String action = intent.getAction();
        Uri uri = null;
        String text = null;

        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = streamOf(intent);
            if (uri == null) text = intent.getStringExtra(Intent.EXTRA_TEXT);
        }

        String name;
        byte[] bytes;

        try {
            if (uri != null) {
                name = displayName(uri);
                bytes = readAll(uri);
            } else if (text != null && !text.trim().isEmpty()) {
                name = "shared.sgf";
                bytes = text.getBytes(StandardCharsets.UTF_8);
            } else {
                return;
            }
        } catch (Exception e) {
            toast(getString(R.string.cannot_open));
            return;
        }

        runScript("window.sabakiOpen(" + JSONObject.quote(name) + ","
                + JSONObject.quote(Base64.encodeToString(bytes, Base64.NO_WRAP)) + ");");
    }

    @SuppressWarnings("deprecation")
    private Uri streamOf(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }

        return intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private String displayName(Uri uri) {
        String name = null;

        if ("content".equals(uri.getScheme())) {
            try (Cursor cursor = getContentResolver().query(
                    uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
            } catch (Exception ignored) {
                // Fall back to the last part of the address.
            }
        }

        if (name == null || name.isEmpty()) name = uri.getLastPathSegment();
        if (name == null || name.isEmpty()) return "game.sgf";

        int cut = Math.max(name.lastIndexOf('/'), name.lastIndexOf(':'));
        if (cut >= 0 && cut < name.length() - 1) name = name.substring(cut + 1);

        return name;
    }

    private byte[] readAll(Uri uri) throws IOException {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("no stream");

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int count;

            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
                if (out.size() > MAX_FILE_BYTES) throw new IOException("file too big");
            }

            return out.toByteArray();
        }
    }

    // Helpers

    private void runScript(String script) {
        if (pageReady) webView.evaluateJavascript(script, null);
        else queuedScripts.add(script);
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    private void openExternal(String url) {
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();

        if (!"http".equals(scheme) && !"https".equals(scheme) && !"mailto".equals(scheme)) return;

        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // No app to open it.
        }
    }

    private void startSave(String name, byte[] bytes) {
        saveBytes = bytes;

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, name);

        try {
            startActivityForResult(intent, REQUEST_SAVE);
        } catch (ActivityNotFoundException e) {
            saveBytes = null;
            toast(getString(R.string.cannot_save));
        }
    }

    /** What the page can ask the phone to do: window.SabakiAndroid.* */
    private final class Bridge {
        @JavascriptInterface
        public void saveFile(final String name, String base64) {
            final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);

            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startSave(name, bytes);
                }
            });
        }

        @JavascriptInterface
        public String readClipboard() {
            try {
                ClipData clip = clipboard.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";

                CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                return text == null ? "" : text.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void writeClipboard(String text) {
            try {
                clipboard.setPrimaryClip(ClipData.newPlainText("Sabaki", text));
            } catch (Exception ignored) {
                // Nothing to do.
            }
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.openExternal(url);
                }
            });
        }

        @JavascriptInterface
        public void toast(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.toast(text);
                }
            });
        }
    }
}
