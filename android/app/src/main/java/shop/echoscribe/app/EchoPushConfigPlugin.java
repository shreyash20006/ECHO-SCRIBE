package shop.echoscribe.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.List;

@CapacitorPlugin(name = "EchoPushConfig")
public class EchoPushConfigPlugin extends Plugin {

    private static JSObject pendingTapPayload = null;
    private static final List<String> ECHO_CHANNEL_IDS = Arrays.asList(
        "echo_orders",
        "echo_payments",
        "echo_delivery",
        "echo_announcements"
    );

    public static void captureNotificationIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        Bundle extras = intent.getExtras();
        if (extras == null) {
            return;
        }
        boolean hasFcmPayload = extras.containsKey("google.message_id")
            || extras.containsKey("action_url")
            || extras.containsKey("notification_id")
            || extras.containsKey("gcm.message_id");
        if (!hasFcmPayload) {
            return;
        }

        JSObject payload = new JSObject();
        payload.put("messageId", safeString(extras, "google.message_id", safeString(extras, "gcm.message_id", "")));
        payload.put("notificationId", safeString(extras, "notification_id", ""));
        payload.put("actionUrl", safeString(extras, "action_url", ""));
        payload.put("orderId", safeString(extras, "order_id", ""));
        payload.put("category", safeString(extras, "category", ""));
        payload.put("channelId", safeString(extras, "channel_id", ""));
        pendingTapPayload = payload;
    }

    private static String safeString(Bundle extras, String key, String fallback) {
        Object raw = extras.get(key);
        if (raw == null) {
            return fallback;
        }
        String value = String.valueOf(raw).trim();
        return value.isEmpty() ? fallback : value;
    }

    @PluginMethod
    public void getReadiness(PluginCall call) {
        Context context = getContext();
        int googleAppIdRes = context.getResources().getIdentifier(
            "google_app_id",
            "string",
            context.getPackageName()
        );
        int senderIdRes = context.getResources().getIdentifier(
            "gcm_defaultSenderId",
            "string",
            context.getPackageName()
        );
        boolean firebaseConfigured = googleAppIdRes != 0 && senderIdRes != 0;
        boolean notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean postNotificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;

        JSArray channels = new JSArray();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) {
                for (String channelId : ECHO_CHANNEL_IDS) {
                    NotificationChannel ch = manager.getNotificationChannel(channelId);
                    if (ch != null) {
                        JSObject item = new JSObject();
                        item.put("id", ch.getId());
                        item.put("name", String.valueOf(ch.getName()));
                        item.put("importance", ch.getImportance());
                        item.put("blocked", ch.getImportance() == NotificationManager.IMPORTANCE_NONE);
                        channels.put(item);
                    }
                }
            }
        }

        JSObject result = new JSObject();
        result.put("firebaseConfigured", firebaseConfigured);
        result.put("notificationsEnabled", notificationsEnabled);
        result.put("postNotificationsGranted", postNotificationsGranted);
        result.put("deviceLabel", Build.MANUFACTURER + " " + Build.MODEL);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        result.put("channels", channels);
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingTapAction(PluginCall call) {
        JSObject result = new JSObject();
        if (pendingTapPayload != null) {
            result.put("hasPending", true);
            result.put("payload", pendingTapPayload);
            pendingTapPayload = null;
        } else {
            result.put("hasPending", false);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        } else {
            intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(android.net.Uri.fromParts("package", context.getPackageName(), null));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
        call.resolve();
    }
}
