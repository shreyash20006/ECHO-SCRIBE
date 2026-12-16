package shop.echoscribe.app;

import android.content.Intent;
import com.getcapacitor.PluginCall;

public interface AppUpdateChannelDelegate {
    void checkPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call);

    void startPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call, String mode);

    void completePlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call);

    void onResume(EchoAppUpdatePlugin plugin);

    void onDestroy(EchoAppUpdatePlugin plugin);

    void onActivityResult(EchoAppUpdatePlugin plugin, int requestCode, int resultCode, Intent data);

    void downloadAndVerifyApk(EchoAppUpdatePlugin plugin, PluginCall call);

    void installDownloadedApk(EchoAppUpdatePlugin plugin, PluginCall call);

    void openUnknownSourcesSettings(EchoAppUpdatePlugin plugin, PluginCall call);

    void cleanupStaleUpdates(EchoAppUpdatePlugin plugin, PluginCall call);
}
