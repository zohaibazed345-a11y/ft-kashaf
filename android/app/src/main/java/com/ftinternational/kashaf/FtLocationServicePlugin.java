package com.ftinternational.kashaf;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FtLocationService")
public class FtLocationServicePlugin extends Plugin {

    @PluginMethod
    public void checkBackgroundLocationState(PluginCall call) {
        Context ctx = getContext();
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        boolean gpsEnabled = false;
        if (lm != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    gpsEnabled = lm.isLocationEnabled();
                } else {
                    gpsEnabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                        || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
                }
            } catch (Exception ignored) {
            }
        }

        boolean fineGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean coarseGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean foregroundGranted = fineGranted || coarseGranted;

        boolean backgroundGranted = foregroundGranted;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            backgroundGranted = foregroundGranted && (
                ContextCompat.checkSelfPermission(
                    ctx,
                    Manifest.permission.ACCESS_BACKGROUND_LOCATION
                ) == PackageManager.PERMISSION_GRANTED
            );
        }

        String state;
        if (!gpsEnabled) {
            state = "GPS_DISABLED";
        } else if (!foregroundGranted) {
            state = "DENIED";
        } else if (!backgroundGranted) {
            state = "FOREGROUND_ONLY";
        } else {
            state = "GRANTED_ALWAYS";
        }

        JSObject ret = new JSObject();
        ret.put("state", state);
        ret.put("gpsEnabled", gpsEnabled);
        ret.put("foregroundGranted", foregroundGranted);
        ret.put("backgroundGranted", backgroundGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void isBatteryOptimizationIgnored(PluginCall call) {
        boolean ignored = true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    ignored = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
                }
            }
        } catch (Exception ignoredEx) {
        }
        JSObject ret = new JSObject();
        ret.put("ignored", ignored);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent batteryIntent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                batteryIntent.setData(Uri.parse("package:" + getContext().getPackageName()));
                batteryIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(batteryIntent);
            }
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        String mode = call.getString("mode", "app");
        try {
            Intent intent;
            if ("gps".equalsIgnoreCase(mode)) {
                intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        String apiBaseUrl = call.getString("apiBaseUrl", "https://ft-kashaf-app.vercel.app");
        String driverId = call.getString("driverId", "");
        String driverSessionId = call.getString("driverSessionId", "");
        String deviceId = call.getString("deviceId", "");
        String vehicleId = call.getString("vehicleId", "");
        String authToken = call.getString("authToken", "");

        if (driverId == null || driverId.isEmpty()) {
            call.reject("driverId is required");
            return;
        }

        LocationForegroundService.saveConfig(
            getContext(),
            apiBaseUrl,
            driverId,
            driverSessionId,
            deviceId,
            vehicleId,
            authToken
        );

        Intent serviceIntent = new Intent(getContext(), LocationForegroundService.class);
        ContextCompat.startForegroundService(getContext(), serviceIntent);

        // Request battery optimization exemption at most once per device so Doze never kills shift tracking
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && getActivity() != null) {
                android.content.SharedPreferences prefs = getContext().getSharedPreferences(
                    LocationForegroundService.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                boolean alreadyPrompted = prefs.getBoolean("battery_prompted", false);
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                String pkg = getContext().getPackageName();
                if (!alreadyPrompted && pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                    prefs.edit().putBoolean("battery_prompted", true).apply();
                    Intent batteryIntent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    batteryIntent.setData(Uri.parse("package:" + pkg));
                    getActivity().startActivity(batteryIntent);
                }
            }
        } catch (Exception ignored) {
        }

        call.resolve();
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        LocationForegroundService.clearConfig(getContext());
        Intent serviceIntent = new Intent(getContext(), LocationForegroundService.class);
        getContext().stopService(serviceIntent);
        call.resolve();
    }

    @PluginMethod
    public void requestBackgroundPermissions(PluginCall call) {
        Context ctx = getContext();
        boolean fineGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean coarseGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;

        if (getActivity() != null) {
            if (!fineGranted && !coarseGranted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[] {
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION,
                            Manifest.permission.POST_NOTIFICATIONS
                        },
                        2101
                    );
                } else {
                    ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[] {
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        2101
                    );
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                boolean bgGranted = ContextCompat.checkSelfPermission(
                    ctx,
                    Manifest.permission.ACCESS_BACKGROUND_LOCATION
                ) == PackageManager.PERMISSION_GRANTED;
                if (!bgGranted) {
                    ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION },
                        2102
                    );
                }
            }
        }
        call.resolve();
    }
}
