package com.ftinternational.kashaf;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.PermissionRequest;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARE_BYTES = 10 * 1024 * 1024; // 10 MB
    private static final int REQ_RECORD_AUDIO = 3101;
    private static final String PROD_BASE_URL = "https://ft-kashaf-app.vercel.app";

    private PermissionRequest pendingWebAudioRequest;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FtLocationServicePlugin.class);
        super.onCreate(savedInstanceState);

        configureWebViewAudioPermissions();

        if ("/driver-voice".equals(BuildConfig.START_PATH)) {
            new Handler(Looper.getMainLooper()).post(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().loadUrl(PROD_BASE_URL + "/driver-voice");
                }
            });
        }

        handleShareIntent(getIntent());
    }

    private void configureWebViewAudioPermissions() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (request == null) return;
                boolean wantsAudio = false;
                for (String res : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        wantsAudio = true;
                        break;
                    }
                }
                if (!wantsAudio) {
                    super.onPermissionRequest(request);
                    return;
                }

                runOnUiThread(() -> {
                    boolean granted = ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.RECORD_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED;

                    if (granted) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebAudioRequest = request;
                        ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[] { Manifest.permission.RECORD_AUDIO },
                            REQ_RECORD_AUDIO
                        );
                    }
                });
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO && pendingWebAudioRequest != null) {
            PermissionRequest req = pendingWebAudioRequest;
            pendingWebAudioRequest = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                req.grant(req.getResources());
            } else {
                req.deny();
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        new Thread(() -> {
            try {
                JSONObject payload = new JSONObject();
                String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (sharedText != null && !sharedText.trim().isEmpty()) {
                    payload.put("text", sharedText.trim());
                }

                JSONArray filesArray = new JSONArray();
                if (Intent.ACTION_SEND.equals(action)) {
                    Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (uri != null) {
                        JSONObject fileObj = readUriToJson(uri, intent.getType());
                        if (fileObj != null) filesArray.put(fileObj);
                    }
                } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                    ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if (uris != null) {
                        for (Uri uri : uris) {
                            if (uri == null) continue;
                            JSONObject fileObj = readUriToJson(uri, intent.getType());
                            if (fileObj != null) filesArray.put(fileObj);
                        }
                    }
                }

                payload.put("files", filesArray);
                if (!payload.has("text") && filesArray.length() == 0) {
                    return;
                }

                final String jsonStr = payload.toString();
                final String js = "window.__FT_PENDING_SHARE__ = " + jsonStr + ";"
                    + "window.dispatchEvent(new CustomEvent('ftkashaf-share-intent', { detail: window.__FT_PENDING_SHARE__ }));";

                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(js, null);
                    }
                }, 800);
            } catch (Exception ignored) {
                // Non-fatal share handling error
            }
        }).start();
    }

    private JSONObject readUriToJson(Uri uri, String fallbackMime) {
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[16384];
            int total = 0;
            int read;
            while ((read = is.read(chunk)) != -1) {
                total += read;
                if (total > MAX_SHARE_BYTES) return null;
                buffer.write(chunk, 0, read);
            }
            String mime = getContentResolver().getType(uri);
            if (mime == null || mime.isEmpty()) mime = fallbackMime != null ? fallbackMime : "application/octet-stream";

            String name = queryFileName(uri);
            JSONObject obj = new JSONObject();
            obj.put("name", name != null ? name : "shared-file");
            obj.put("mimeType", mime);
            obj.put("base64", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
            return obj;
        } catch (Exception e) {
            return null;
        }
    }

    private String queryFileName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {
        }
        return uri.getLastPathSegment();
    }
}
