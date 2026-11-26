package com.ftinternational.kashaf;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public class LocationForegroundService extends Service implements LocationListener {
    public static final String PREFS_NAME = "ft_kashaf_bg_location";
    public static final String KEY_ACTIVE = "active";
    public static final String KEY_API_BASE = "apiBaseUrl";
    public static final String KEY_DRIVER_ID = "driverId";
    public static final String KEY_SESSION_ID = "driverSessionId";
    public static final String KEY_DEVICE_ID = "deviceId";
    public static final String KEY_VEHICLE_ID = "vehicleId";
    public static final String KEY_AUTH_TOKEN = "authToken";

    private static final String CHANNEL_ID = "ft_kashaf_shift_silent_v2";
    private static final int NOTIFICATION_ID = 4201;
    private static final long HEARTBEAT_MS = 9000L;
    private static final long MIN_POST_INTERVAL_MS = 5000L;

    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean sessionTerminated = new AtomicBoolean(false);
    private LocationManager locationManager;
    private Handler heartbeatHandler;
    private Runnable heartbeatRunnable;
    private Location lastLocation;
    private long lastPostMs = 0L;

    public static void saveConfig(
        Context ctx,
        String apiBaseUrl,
        String driverId,
        String driverSessionId,
        String deviceId,
        String vehicleId,
        String authToken
    ) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_ACTIVE, true)
            .putString(KEY_API_BASE, apiBaseUrl != null && !apiBaseUrl.isEmpty() ? apiBaseUrl : "https://ft-kashaf-app.vercel.app")
            .putString(KEY_DRIVER_ID, driverId)
            .putString(KEY_SESSION_ID, driverSessionId)
            .putString(KEY_DEVICE_ID, deviceId)
            .putString(KEY_VEHICLE_ID, vehicleId)
            .putString(KEY_AUTH_TOKEN, authToken)
            .apply();
    }

    public static void clearConfig(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit().clear().apply();
    }

    public static boolean isTrackingActive(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        return prefs.getBoolean(KEY_ACTIVE, false) && prefs.getString(KEY_DRIVER_ID, null) != null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        startForeground(NOTIFICATION_ID, buildNotification());
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        heartbeatHandler = new Handler(Looper.getMainLooper());
        heartbeatRunnable = new Runnable() {
            @Override
            public void run() {
                if (!isTrackingActive(LocationForegroundService.this)) {
                    stopSelf();
                    return;
                }
                checkAndSendHeartbeat();
                heartbeatHandler.postDelayed(this, HEARTBEAT_MS);
            }
        };
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!isTrackingActive(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        sessionTerminated.set(false);
        startLocationUpdates();
        scheduleWatchdog();
        heartbeatHandler.removeCallbacks(heartbeatRunnable);
        heartbeatHandler.post(heartbeatRunnable);
        return START_STICKY;
    }

    private void cancelWatchdog() {
        try {
            Intent restartIntent = new Intent(this, LocationBootReceiver.class);
            restartIntent.setAction("com.ftinternational.kashaf.RESTART_LOCATION_SERVICE");
            PendingIntent pi = PendingIntent.getBroadcast(
                this,
                1002,
                restartIntent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            );
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null && pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        } catch (Exception ignored) {
        }
    }

    private void terminateSessionGracefully() {
        if (sessionTerminated.compareAndSet(false, true)) {
            clearConfig(LocationForegroundService.this);
            cancelWatchdog();
            if (heartbeatHandler != null && heartbeatRunnable != null) {
                heartbeatHandler.removeCallbacks(heartbeatRunnable);
            }
            stopSelf();
        }
    }

    private void scheduleWatchdog() {
        if (!isTrackingActive(this)) return;
        try {
            Intent restartIntent = new Intent(this, LocationBootReceiver.class);
            restartIntent.setAction("com.ftinternational.kashaf.RESTART_LOCATION_SERVICE");
            PendingIntent pi = PendingIntent.getBroadcast(
                this,
                1002,
                restartIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                long triggerAt = SystemClock.elapsedRealtime() + 60000L;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                } else {
                    am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void startLocationUpdates() {
        if (locationManager == null) return;
        boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            postTelemetry(null, false, "PERMISSION_REVOKED");
            return;
        }
        try {
            locationManager.removeUpdates(this);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 8000L, 5f, this, Looper.getMainLooper());
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 9000L, 10f, this, Looper.getMainLooper());
            }
        } catch (Exception ignored) {
        }
    }

    private void checkAndSendHeartbeat() {
        if (locationManager == null) return;
        boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            postTelemetry(null, false, "PERMISSION_REVOKED");
            return;
        }
        boolean gpsOn = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                gpsOn = locationManager.isLocationEnabled();
            } else {
                gpsOn = locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)
                    || locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Exception ignored) {
        }
        if (!gpsOn) {
            postTelemetry(null, false, "LOCATION_OFF");
            return;
        }
        Location loc = lastLocation;
        if (loc == null) {
            try {
                loc = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (loc == null) {
                    loc = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                }
            } catch (Exception ignored) {
            }
        }
        if (loc != null) {
            postTelemetry(loc, true, null);
        }
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null) return;
        lastLocation = location;
        long now = SystemClock.elapsedRealtime();
        if (now - lastPostMs < MIN_POST_INTERVAL_MS) return;
        lastPostMs = now;
        postTelemetry(location, true, null);
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (LocationManager.GPS_PROVIDER.equals(provider)) {
            postTelemetry(null, false, "LOCATION_OFF");
        }
    }

    @Override
    public void onProviderEnabled(String provider) {
        startLocationUpdates();
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {
        // Legacy callback
    }

    private void postTelemetry(Location loc, boolean gpsEnabled, String errorReason) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String rawBase = prefs.getString(KEY_API_BASE, "https://ft-kashaf-app.vercel.app");
        String apiBase = rawBase != null ? rawBase.replaceAll("/+$", "") : "https://ft-kashaf-app.vercel.app";
        String driverId = prefs.getString(KEY_DRIVER_ID, null);
        String sessionId = prefs.getString(KEY_SESSION_ID, null);
        String deviceId = prefs.getString(KEY_DEVICE_ID, null);
        String vehicleId = prefs.getString(KEY_VEHICLE_ID, null);
        String authToken = prefs.getString(KEY_AUTH_TOKEN, null);

        if (sessionTerminated.get() || networkExecutor.isShutdown() || driverId == null || driverId.isEmpty()) return;

        try {
            networkExecutor.execute(() -> {
                if (sessionTerminated.get() || !isTrackingActive(LocationForegroundService.this)) return;
                HttpURLConnection conn = null;
                PowerManager.WakeLock wakeLock = null;
                try {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FTKashaf::HeartbeatLock");
                        wakeLock.setReferenceCounted(false);
                        wakeLock.acquire(10000L);
                    }
                    scheduleWatchdog();
                    JSONObject body = new JSONObject();
                    body.put("driverId", driverId);
                    if (sessionId != null && !sessionId.isEmpty()) body.put("driverSessionId", sessionId);
                    if (deviceId != null && !deviceId.isEmpty()) body.put("deviceId", deviceId);
                    if (vehicleId != null && !vehicleId.isEmpty()) body.put("vehicleId", vehicleId);
                    body.put("gpsEnabled", gpsEnabled);
                    if (errorReason != null) body.put("gpsErrorReason", errorReason);
                    body.put("recordedAt", System.currentTimeMillis());

                    if (gpsEnabled && loc != null) {
                        body.put("latitude", loc.getLatitude());
                        body.put("longitude", loc.getLongitude());
                        if (loc.hasSpeed()) body.put("speedKmh", Math.max(0.0, loc.getSpeed() * 3.6));
                        if (loc.hasBearing()) body.put("heading", loc.getBearing());
                        if (loc.hasAccuracy()) body.put("accuracy", loc.getAccuracy());
                    }

                    URL url = new URL(apiBase + "/api/v1/telemetry/heartbeat");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json");
                    if (authToken != null && !authToken.isEmpty()) {
                        conn.setRequestProperty("Authorization", "Bearer " + authToken);
                    }

                    byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(payloadBytes);
                    }

                    int code = conn.getResponseCode();
                    if (code == 401 || code == 403) {
                        terminateSessionGracefully();
                        return;
                    }
                    if (code >= 200 && code < 300) {
                        try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                            StringBuilder sb = new StringBuilder();
                            String line;
                            while ((line = br.readLine()) != null) sb.append(line);
                            String resp = sb.toString();
                            if (resp.contains("\"CLOSED\"") || resp.contains("\"REVOKED\"") || resp.contains("\"MEMBERSHIP_EXPIRED\"")) {
                                terminateSessionGracefully();
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // Keep running when offline
                } finally {
                    if (conn != null) conn.disconnect();
                    if (wakeLock != null && wakeLock.isHeld()) {
                        try {
                            wakeLock.release();
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        } catch (RejectedExecutionException ignored) {
            // Service is shutting down
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (isTrackingActive(this)) {
            Intent restartIntent = new Intent(this, LocationBootReceiver.class);
            restartIntent.setAction("com.ftinternational.kashaf.RESTART_LOCATION_SERVICE");
            PendingIntent pi = PendingIntent.getBroadcast(
                this,
                1001,
                restartIntent,
                PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE
            );
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 2000L, pi);
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        sessionTerminated.set(true);
        if (!isTrackingActive(this)) {
            cancelWatchdog();
        }
        if (heartbeatHandler != null && heartbeatRunnable != null) {
            heartbeatHandler.removeCallbacks(heartbeatRunnable);
        }
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(this);
            } catch (Exception ignored) {
            }
        }
        networkExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "FT Kashaf",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shift status");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        Intent openApp = new Intent(this, MainActivity.class);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("FT Kashaf — Active Fleet Tracking")
            .setContentText("Shift active • شفٹ جاری ہے • الوردية نشطة")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(contentIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
        notif.flags |= Notification.FLAG_NO_CLEAR | Notification.FLAG_ONGOING_EVENT;
        return notif;
    }
}
