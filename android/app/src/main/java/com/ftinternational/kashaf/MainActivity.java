package com.ftinternational.kashaf;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARE_BYTES = 10 * 1024 * 1024; // 10 MB
    private static final int REQ_RECORD_AUDIO = 3101;
    private static final String PROD_BASE_URL = "https://ft-kashaf-app.vercel.app";

    private PermissionRequest pendingWebAudioRequest;
    private TextToSpeech nativeTts;
    private volatile boolean ttsReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FtLocationServicePlugin.class);
        super.onCreate(savedInstanceState);

        initNativeTts();
        configureWebViewAudioAndTtsBridge();

        if ("/driver-voice".equals(BuildConfig.START_PATH)) {
            new Handler(Looper.getMainLooper()).post(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().loadUrl(PROD_BASE_URL + "/driver-voice");
                }
            });
        }

        handleShareIntent(getIntent());
    }

    private void initNativeTts() {
        try {
            nativeTts = new TextToSpeech(getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && nativeTts != null) {
                    ttsReady = true;
                    try {
                        AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build();
                        nativeTts.setAudioAttributes(attrs);
                        nativeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override
                            public void onStart(String utteranceId) {
                                emitTtsStateToWeb(true);
                            }

                            @Override
                            public void onDone(String utteranceId) {
                                emitTtsStateToWeb(false);
                            }

                            @Override
                            public void onError(String utteranceId) {
                                emitTtsStateToWeb(false);
                            }
                        });
                    } catch (Exception ignored) {
                    }
                } else {
                    ttsReady = false;
                }
            });
        } catch (Exception ignored) {
            ttsReady = false;
        }
    }

    private void emitTtsStateToWeb(boolean speaking) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String js = "window.dispatchEvent(new CustomEvent('ft-tts-state', { detail: { speaking: "
                    + (speaking ? "true" : "false") + " } }));";
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private class NativeTtsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return ttsReady && nativeTts != null;
        }

        @JavascriptInterface
        public boolean hasLanguage(String langTag) {
            if (!ttsReady || nativeTts == null) {
                return false;
            }
            try {
                // Locked strictly to English (en-US / en-GB) Male voice output
                int usRes = nativeTts.isLanguageAvailable(Locale.US);
                if (usRes >= TextToSpeech.LANG_AVAILABLE) return true;
                int ukRes = nativeTts.isLanguageAvailable(Locale.UK);
                if (ukRes >= TextToSpeech.LANG_AVAILABLE) return true;
                int enRes = nativeTts.isLanguageAvailable(Locale.ENGLISH);
                return enRes >= TextToSpeech.LANG_AVAILABLE;
            } catch (Exception ignored) {
            }
            return false;
        }

        private void selectPreferredEnglishMaleVoice() {
            if (nativeTts == null) return;
            try {
                Set<Voice> voices = nativeTts.getVoices();
                if (voices == null || voices.isEmpty()) return;

                Voice bestVoice = null;
                int bestScore = -1;

                for (Voice v : voices) {
                    if (v == null || v.getLocale() == null) continue;
                    if (v.isNetworkConnectionRequired()) continue;
                    String vLang = v.getLocale().getLanguage().toLowerCase(Locale.US);
                    if (!"en".equals(vLang)) continue;

                    int score = 10;
                    String vCountry = v.getLocale().getCountry().toLowerCase(Locale.US);
                    if ("us".equals(vCountry) || "gb".equals(vCountry)) {
                        score += 10;
                    }
                    String nameLower = v.getName() != null ? v.getName().toLowerCase(Locale.US) : "";
                    String featuresLower = v.getFeatures() != null ? v.getFeatures().toString().toLowerCase(Locale.US) : "";
                    String combined = nameLower + " " + featuresLower;

                    if (combined.contains("male") && !combined.contains("female")) {
                        score += 60;
                    } else if (
                        nameLower.contains("iol") ||
                        nameLower.contains("iob") ||
                        nameLower.contains("iom") ||
                        nameLower.contains("tpd") ||
                        nameLower.contains("tpf") ||
                        nameLower.contains("gba") ||
                        nameLower.contains("rjs") ||
                        nameLower.contains("sfg") ||
                        nameLower.contains("-b-") ||
                        nameLower.contains("-d-") ||
                        nameLower.contains("m0") ||
                        nameLower.contains("m1")
                    ) {
                        score += 45;
                    } else if (combined.contains("female") || nameLower.contains("-a-") || nameLower.contains("-c-")) {
                        score -= 15;
                    }

                    if (score > bestScore) {
                        bestScore = score;
                        bestVoice = v;
                    }
                }

                if (bestVoice != null) {
                    nativeTts.setVoice(bestVoice);
                }
            } catch (Exception ignored) {
                // Gracefully keep English locale default voice
            }
        }

        @JavascriptInterface
        public void speak(String text, String langTag) {
            if (!ttsReady || nativeTts == null || text == null || text.trim().isEmpty()) {
                return;
            }
            try {
                // Always speak in English (en-US / en-GB) Male voice regardless of input language
                int usRes = nativeTts.setLanguage(Locale.US);
                if (usRes == TextToSpeech.LANG_MISSING_DATA || usRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                    int ukRes = nativeTts.setLanguage(Locale.UK);
                    if (ukRes == TextToSpeech.LANG_MISSING_DATA || ukRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                        nativeTts.setLanguage(Locale.ENGLISH);
                    }
                }
                selectPreferredEnglishMaleVoice();
                nativeTts.setPitch(0.82f);
                nativeTts.setSpeechRate(0.98f);
                nativeTts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "ft_kashaf_tts");
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void stop() {
            if (nativeTts != null) {
                try {
                    nativeTts.stop();
                    emitTtsStateToWeb(false);
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void configureWebViewAudioAndTtsBridge() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        try {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            getBridge().getWebView().addJavascriptInterface(new NativeTtsBridge(), "FtNativeTts");
        } catch (Exception ignored) {
        }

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
    public void onDestroy() {
        if (nativeTts != null) {
            try {
                nativeTts.stop();
                nativeTts.shutdown();
            } catch (Exception ignored) {
            }
            nativeTts = null;
            ttsReady = false;
        }
        super.onDestroy();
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
