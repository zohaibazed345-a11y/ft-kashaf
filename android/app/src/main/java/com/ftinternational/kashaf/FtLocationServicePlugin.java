package com.ftinternational.kashaf;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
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
