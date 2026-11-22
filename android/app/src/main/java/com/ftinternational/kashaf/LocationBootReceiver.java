package com.ftinternational.kashaf;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class LocationBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            "com.ftinternational.kashaf.RESTART_LOCATION_SERVICE".equals(action)
        ) {
            if (LocationForegroundService.isTrackingActive(context)) {
                Intent serviceIntent = new Intent(context, LocationForegroundService.class);
                ContextCompat.startForegroundService(context, serviceIntent);
            }
        }
    }
}
