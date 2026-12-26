package com.littlesound.stage;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Keeps the phone working while the click plays, so it goes on with the screen off. */
public class ClickService extends Service {
    static final String STOP = "stop";
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifi;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && STOP.equals(intent.getAction())) {
            MainActivity.clickOff();
            stopSelf();
            return START_NOT_STICKY;
        }
        NotificationManager notes = getSystemService(NotificationManager.class);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            notes.createNotificationChannel(new NotificationChannel("click", getString(R.string.channel), NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, "click");
        } else b = new Notification.Builder(this);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ClickService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = b.setSmallIcon(R.drawable.note)
                .setContentTitle(getString(R.string.playing))
                .setContentText(getString(R.string.playing_text))
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, getString(R.string.stop), stop).build())
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(1, n);
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "littlesound:click");
            awake.acquire(6 * 3600_000L); // no show is longer, and a forgotten phone may sleep after it
            WifiManager w = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            wifi = w.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "littlesound:click");
            wifi.acquire();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent root) {
        stopSelf(); // the app was swiped away, and the click with it
    }

    @Override
    public void onDestroy() {
        if (awake != null && awake.isHeld()) awake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        awake = null;
        wifi = null;
        super.onDestroy();
    }
}
