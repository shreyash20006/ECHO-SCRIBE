package shop.echoscribe.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.InstallSourceInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(
    name = "EchoAppUpdate",
    requestCodes = { EchoAppUpdatePlugin.PLAY_UPDATE_REQUEST_CODE }
)
public class EchoAppUpdatePlugin extends Plugin {

    public static final int PLAY_UPDATE_REQUEST_CODE = 9417;
    private static final String PLAY_INSTALLER_PACKAGE = "com.android.vending";

    private final AppUpdateChannelDelegate delegate = new ChannelUpdateDelegate();

    void emitEvent(String eventName, JSObject payload) {
        notifyListeners(eventName, payload);
    }

    void launchActivityForResult(PluginCall call, Intent intent, String callbackName) {
        startActivityForResult(call, intent, callbackName);
    }

    long getCurrentVersionCode() {
        try {
            PackageInfo info = getCurrentPackageInfo(0);
            return PackageInfoCompat.getLongVersionCode(info);
        } catch (Exception ignored) {
            return 0L;
        }
    }

    String getCurrentVersionName() {
        try {
            PackageInfo info = getCurrentPackageInfo(0);
            return info.versionName != null ? info.versionName : "1.0";
        } catch (Exception ignored) {
            return "1.0";
        }
    }

    String getInstallerPackageNameCompat() {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        String pkg = context.getPackageName();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                InstallSourceInfo source = pm.getInstallSourceInfo(pkg);
                if (source != null) {
                    String installing = source.getInstallingPackageName();
                    if (installing != null && !installing.trim().isEmpty()) {
                        return installing.trim();
                    }
                    String initiating = source.getInitiatingPackageName();
                    if (initiating != null && !initiating.trim().isEmpty()) {
                        return initiating.trim();
                    }
                }
                return "";
            }
            @SuppressWarnings("deprecation")
            String legacy = pm.getInstallerPackageName(pkg);
            return legacy != null ? legacy.trim() : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    boolean isPlayStoreInstalled() {
        return PLAY_INSTALLER_PACKAGE.equalsIgnoreCase(getInstallerPackageNameCompat());
    }

    boolean canRequestPackageInstallsCompat() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        try {
            return getContext().getPackageManager().canRequestPackageInstalls();
        } catch (Exception ignored) {
            return false;
        }
    }

    PackageInfo getCurrentPackageInfo(int flags) throws PackageManager.NameNotFoundException {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageInfo(context.getPackageName(), PackageManager.PackageInfoFlags.of(flags));
        }
        @SuppressWarnings("deprecation")
        PackageInfo legacy = pm.getPackageInfo(context.getPackageName(), flags);
        return legacy;
    }

    @PluginMethod
    public void getInstallContext(PluginCall call) {
        String installerPackage = getInstallerPackageNameCompat();
        boolean playInstalled = PLAY_INSTALLER_PACKAGE.equalsIgnoreCase(installerPackage);
        String buildChannel = BuildConfig.DISTRIBUTION_CHANNEL;
        boolean isDebugBuild = BuildConfig.DEBUG;
        String releaseTrack = isDebugBuild ? "internal" : "stable";
        boolean isPlayManaged = playInstalled || "play".equalsIgnoreCase(buildChannel);

        JSObject res = new JSObject();
        res.put("packageName", getContext().getPackageName());
        res.put("versionCode", getCurrentVersionCode());
        res.put("versionName", getCurrentVersionName());
        res.put("buildChannel", buildChannel);
        res.put("isDebugBuild", isDebugBuild);
        res.put("releaseTrack", releaseTrack);
        res.put("installerPackage", installerPackage);
        res.put("isPlayManaged", isPlayManaged);
        res.put("canRequestPackageInstalls", canRequestPackageInstallsCompat());
        res.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void checkPlayUpdate(PluginCall call) {
        delegate.checkPlayUpdate(this, call);
    }

    @PluginMethod
    public void startPlayUpdate(PluginCall call) {
        String mode = call.getString("mode", "flexible");
        delegate.startPlayUpdate(this, call, mode);
    }

    @PluginMethod
    public void completePlayUpdate(PluginCall call) {
        delegate.completePlayUpdate(this, call);
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        delegate.downloadAndVerifyApk(this, call);
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        delegate.installDownloadedApk(this, call);
    }

    @PluginMethod
    public void openUnknownSourcesSettings(PluginCall call) {
        delegate.openUnknownSourcesSettings(this, call);
    }

    @PluginMethod
    public void cleanupStaleUpdates(PluginCall call) {
        delegate.cleanupStaleUpdates(this, call);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        delegate.onResume(this);
    }

    @Override
    protected void handleOnDestroy() {
        delegate.onDestroy(this);
        super.handleOnDestroy();
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        super.handleOnActivityResult(requestCode, resultCode, data);
        delegate.onActivityResult(this, requestCode, resultCode, data);
    }

    @ActivityCallback
    private void handleDirectInstallResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        int code = result != null ? result.getResultCode() : Activity.RESULT_CANCELED;
        JSObject res = new JSObject();
        res.put("resultCode", code);
        if (code == Activity.RESULT_OK) {
            res.put("outcome", "completed");
        } else if (code == Activity.RESULT_CANCELED) {
            res.put("outcome", "cancelled");
        } else {
            res.put("outcome", "failed");
        }
        call.resolve(res);
    }

    @ActivityCallback
    private void handleUnknownSourcesResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject res = new JSObject();
        res.put("canRequestPackageInstalls", canRequestPackageInstallsCompat());
        call.resolve(res);
    }
}
