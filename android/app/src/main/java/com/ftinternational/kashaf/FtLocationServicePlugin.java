package com.ftinternational.kashaf;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FtLocationService")
public class FtLocationServicePlugin extends Plugin {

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
        if (getActivity() != null) {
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
        }
        call.resolve();
    }
}
