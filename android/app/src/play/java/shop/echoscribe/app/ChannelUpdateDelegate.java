package shop.echoscribe.app;

import android.app.Activity;
import android.content.Intent;
import androidx.appcompat.app.AppCompatActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.ActivityResult;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

public class ChannelUpdateDelegate implements AppUpdateChannelDelegate {

    private AppUpdateManager appUpdateManager;
    private InstallStateUpdatedListener installListener;
    private String activeMode = "";

    private synchronized AppUpdateManager getManager(EchoAppUpdatePlugin plugin) {
        if (appUpdateManager == null) {
            appUpdateManager = AppUpdateManagerFactory.create(plugin.getContext());
        }
        return appUpdateManager;
    }

    private void ensureListenerRegistered(EchoAppUpdatePlugin plugin) {
        AppUpdateManager manager = getManager(plugin);
        if (installListener != null) {
            return;
        }
        installListener = state -> {
            JSObject payload = new JSObject();
            int status = state.installStatus();
            long bytes = state.bytesDownloaded();
            long total = state.totalBytesToDownload();
            int percent = total > 0 ? (int) Math.min(100L, Math.round((bytes * 100.0) / total)) : 0;

            payload.put("status", mapInstallStatus(status));
            payload.put("statusCode", status);
            payload.put("bytesDownloaded", bytes);
            payload.put("totalBytesToDownload", total);
            payload.put("percent", percent);
            if (status == InstallStatus.FAILED) {
                payload.put("errorCode", state.installErrorCode());
            }
            plugin.emitEvent("playUpdateProgress", payload);

            if (status == InstallStatus.INSTALLED
                    || status == InstallStatus.FAILED
                    || status == InstallStatus.CANCELED) {
                unregisterListener();
            }
        };
        manager.registerListener(installListener);
    }

    private void unregisterListener() {
        if (appUpdateManager != null && installListener != null) {
            try {
                appUpdateManager.unregisterListener(installListener);
            } catch (Exception ignored) {
                // Listener may already be detached.
            }
        }
        installListener = null;
    }

    private static String mapInstallStatus(int status) {
        switch (status) {
            case InstallStatus.PENDING:
                return "pending";
            case InstallStatus.DOWNLOADING:
                return "downloading";
            case InstallStatus.DOWNLOADED:
                return "downloaded";
            case InstallStatus.INSTALLING:
                return "installing";
            case InstallStatus.INSTALLED:
                return "installed";
            case InstallStatus.FAILED:
                return "failed";
            case InstallStatus.CANCELED:
                return "cancelled";
            default:
                return "unknown";
        }
    }

    private static JSObject serializeInfo(AppUpdateInfo info) {
        int availability = info.updateAvailability();
        int installStatus = info.installStatus();
        boolean available = availability == UpdateAvailability.UPDATE_AVAILABLE
            || availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;

        JSObject out = new JSObject();
        out.put("available", available);
        out.put("availabilityCode", availability);
        out.put("developerTriggeredInProgress", availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS);
        out.put("immediateAllowed", info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE));
        out.put("flexibleAllowed", info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE));
        out.put("availableVersionCode", info.availableVersionCode());
        out.put("updatePriority", info.updatePriority());
        out.put("installStatus", mapInstallStatus(installStatus));
        out.put("installStatusCode", installStatus);
        Integer staleness = info.clientVersionStalenessDays();
        out.put("clientVersionStalenessDays", staleness != null ? staleness : -1);
        return out;
    }

    @Override
    public void checkPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call) {
        try {
            getManager(plugin)
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> call.resolve(serializeInfo(info)))
                .addOnFailureListener(err -> call.reject("Could not query Google Play update status.", err));
        } catch (Exception err) {
            call.reject("Google Play In-App Updates unavailable on this device.", err);
        }
    }

    @Override
    public void startPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call, String mode) {
        AppCompatActivity activity = plugin.getActivity();
        if (activity == null) {
            call.reject("Android activity is unavailable.");
            return;
        }
        boolean useImmediate = "immediate".equalsIgnoreCase(mode);
        int updateType = useImmediate ? AppUpdateType.IMMEDIATE : AppUpdateType.FLEXIBLE;
        activeMode = useImmediate ? "immediate" : "flexible";

        getManager(plugin)
            .getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                if (!info.isUpdateTypeAllowed(updateType)) {
                    call.reject("Requested Google Play update mode is not allowed for this release.");
                    return;
                }
                if (!useImmediate) {
                    ensureListenerRegistered(plugin);
                }
                try {
                    boolean launched = getManager(plugin).startUpdateFlowForResult(
                        info,
                        activity,
                        AppUpdateOptions.newBuilder(updateType).build(),
                        EchoAppUpdatePlugin.PLAY_UPDATE_REQUEST_CODE
                    );
                    JSObject res = new JSObject();
                    res.put("started", launched);
                    res.put("mode", activeMode);
                    call.resolve(res);
                } catch (Exception err) {
                    unregisterListener();
                    call.reject("Could not launch Google Play update flow.", err);
                }
            })
            .addOnFailureListener(err -> call.reject("Could not check Google Play update availability.", err));
    }

    @Override
    public void completePlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call) {
        try {
            getManager(plugin)
                .completeUpdate()
                .addOnSuccessListener(unused -> {
                    JSObject res = new JSObject();
                    res.put("completing", true);
                    call.resolve(res);
                })
                .addOnFailureListener(err -> call.reject("Could not complete Google Play update.", err));
        } catch (Exception err) {
            call.reject("Could not complete Google Play update.", err);
        }
    }

    @Override
    public void onResume(EchoAppUpdatePlugin plugin) {
        try {
            getManager(plugin)
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> {
                    if (info.installStatus() == InstallStatus.DOWNLOADED) {
                        JSObject payload = new JSObject();
                        payload.put("status", "downloaded");
                        payload.put("statusCode", InstallStatus.DOWNLOADED);
                        payload.put("percent", 100);
                        plugin.emitEvent("playUpdateProgress", payload);
                    }
                    if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) {
                        plugin.emitEvent("playUpdateResumeRequired", serializeInfo(info));
                    }
                });
        } catch (Exception ignored) {
            // Play Store services may be unavailable in test environments.
        }
    }

    @Override
    public void onDestroy(EchoAppUpdatePlugin plugin) {
        unregisterListener();
    }

    @Override
    public void onActivityResult(EchoAppUpdatePlugin plugin, int requestCode, int resultCode, Intent data) {
        if (requestCode != EchoAppUpdatePlugin.PLAY_UPDATE_REQUEST_CODE) {
            return;
        }
        JSObject payload = new JSObject();
        payload.put("mode", activeMode);
        payload.put("resultCode", resultCode);
        if (resultCode == Activity.RESULT_OK) {
            payload.put("outcome", "accepted");
        } else if (resultCode == Activity.RESULT_CANCELED) {
            payload.put("outcome", "cancelled");
            unregisterListener();
        } else if (resultCode == ActivityResult.RESULT_IN_APP_UPDATE_FAILED) {
            payload.put("outcome", "failed");
            unregisterListener();
        } else {
            payload.put("outcome", "unknown");
        }
        plugin.emitEvent("playUpdateResult", payload);
    }

    @Override
    public void downloadAndVerifyApk(EchoAppUpdatePlugin plugin, PluginCall call) {
        call.reject("Direct APK downloads are disabled in Google Play Store builds.");
    }

    @Override
    public void installDownloadedApk(EchoAppUpdatePlugin plugin, PluginCall call) {
        call.reject("Direct APK installation is disabled in Google Play Store builds.");
    }

    @Override
    public void openUnknownSourcesSettings(EchoAppUpdatePlugin plugin, PluginCall call) {
        call.reject("Unknown-sources permission is not used in Google Play Store builds.");
    }

    @Override
    public void cleanupStaleUpdates(EchoAppUpdatePlugin plugin, PluginCall call) {
        JSObject res = new JSObject();
        res.put("removedCount", 0);
        call.resolve(res);
    }
}
