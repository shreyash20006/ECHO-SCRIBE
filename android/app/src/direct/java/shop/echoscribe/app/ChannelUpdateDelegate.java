package shop.echoscribe.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class ChannelUpdateDelegate implements AppUpdateChannelDelegate {

    private static final String EXPECTED_PACKAGE_ID = "shop.echoscribe.app";
    private static final Set<String> ALLOWED_APK_HOSTS = new HashSet<>(Arrays.asList(
        "www.echoscribe.shop",
        "echoscribe.shop"
    ));
    private static final Pattern APK_FILENAME_PATTERN = Pattern.compile("^echo-scribe-(\\d+)\\.apk(?:\\.part)?$");
    private static final long MAX_APK_BYTES = 200L * 1024L * 1024L;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);

    @Override
    public void checkPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call) {
        call.reject("Google Play In-App Updates are only available in Play Store builds.");
    }

    @Override
    public void startPlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call, String mode) {
        call.reject("Google Play In-App Updates are only available in Play Store builds.");
    }

    @Override
    public void completePlayUpdate(EchoAppUpdatePlugin plugin, PluginCall call) {
        call.reject("Google Play In-App Updates are only available in Play Store builds.");
    }

    @Override
    public void onResume(EchoAppUpdatePlugin plugin) {
        // Direct APK installs trigger resume when returning from Settings or PackageInstaller.
    }

    @Override
    public void onDestroy(EchoAppUpdatePlugin plugin) {
        executor.shutdownNow();
    }

    @Override
    public void onActivityResult(EchoAppUpdatePlugin plugin, int requestCode, int resultCode, Intent data) {
        // Direct APK uses @ActivityCallback handlers directly.
    }

    private String validateDirectChannelAndTrack(EchoAppUpdatePlugin plugin, String releaseTrack) {
        if (plugin.isPlayStoreInstalled() || !"direct".equalsIgnoreCase(BuildConfig.DISTRIBUTION_CHANNEL)) {
            return "This installation is managed by Google Play Store. Direct APK installation is disabled.";
        }
        String normalizedTrack = releaseTrack == null ? "" : releaseTrack.trim().toLowerCase(Locale.US);
        if (!normalizedTrack.isEmpty()) {
            if (!"stable".equals(normalizedTrack) && !"internal".equals(normalizedTrack)) {
                return "Unsupported update release channel.";
            }
            if (BuildConfig.DEBUG && "stable".equals(normalizedTrack)) {
                return "Debug/internal builds cannot install stable production updates.";
            }
            if (!BuildConfig.DEBUG && "internal".equals(normalizedTrack)) {
                return "Production builds cannot install internal test updates.";
            }
        }
        return null;
    }

    @Override
    public void downloadAndVerifyApk(EchoAppUpdatePlugin plugin, PluginCall call) {
        String releaseTrack = call.getString("releaseTrack", "");
        String channelGuardError = validateDirectChannelAndTrack(plugin, releaseTrack);
        if (channelGuardError != null) {
            call.reject(channelGuardError);
            return;
        }

        String rawUrl = call.getString("url", "");
        String expectedSha256 = call.getString("sha256", "");
        Integer expectedVersionCodeBox = call.getInt("expectedVersionCode", 0);
        long expectedVersionCode = expectedVersionCodeBox != null ? expectedVersionCodeBox.longValue() : 0L;

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Update APK URL is missing.");
            return;
        }
        String normalizedSha = expectedSha256 == null ? "" : expectedSha256.trim().toLowerCase(Locale.US);
        if (!normalizedSha.matches("^[0-9a-f]{64}$")) {
            call.reject("Update manifest is missing a valid SHA-256 checksum.");
            return;
        }
        long currentVersionCode = plugin.getCurrentVersionCode();
        if (currentVersionCode <= 0 || expectedVersionCode <= currentVersionCode) {
            call.reject("Downgrade or same-version update rejected. Update version must be newer than the installed app.");
            return;
        }

        final URL parsedUrl;
        try {
            parsedUrl = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(parsedUrl.getProtocol())) {
                call.reject("Untrusted update URL protocol. Only HTTPS is permitted.");
                return;
            }
            if (parsedUrl.getUserInfo() != null && !parsedUrl.getUserInfo().isEmpty()) {
                call.reject("Untrusted update download URL credentials.");
                return;
            }
            String host = parsedUrl.getHost() == null ? "" : parsedUrl.getHost().toLowerCase(Locale.US);
            if (!ALLOWED_APK_HOSTS.contains(host)) {
                call.reject("Untrusted update download host.");
                return;
            }
            String path = parsedUrl.getPath() == null ? "" : parsedUrl.getPath();
            if (!path.startsWith("/android/") || path.contains("..") || !path.toLowerCase(Locale.US).endsWith(".apk")) {
                call.reject("Untrusted update download path.");
                return;
            }
        } catch (Exception err) {
            call.reject("Invalid APK download URL.", err);
            return;
        }

        if (!downloading.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.");
            return;
        }

        Context context = plugin.getContext();
        executor.execute(() -> {
            HttpURLConnection conn = null;
            File updatesDir = new File(context.getFilesDir(), "updates");
            if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                downloading.set(false);
                call.reject("Could not prepare update storage directory.");
                return;
            }

            File partFile = new File(updatesDir, "echo-scribe-" + expectedVersionCode + ".apk.part");
            File finalFile = new File(updatesDir, "echo-scribe-" + expectedVersionCode + ".apk");

            try {
                // Reuse cached verified APK only if SHA-256, package ID, versionCode, and signing certificate all match.
                if (finalFile.exists() && verifyApkFile(plugin, finalFile, normalizedSha, expectedVersionCode)) {
                    emitDownloadProgress(plugin, finalFile.length(), finalFile.length(), 100, "ready");
                    JSObject res = new JSObject();
                    res.put("verified", true);
                    res.put("versionCode", expectedVersionCode);
                    res.put("fileName", finalFile.getName());
                    res.put("bytes", finalFile.length());
                    res.put("sha256", normalizedSha);
                    call.resolve(res);
                    return;
                }

                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }

                conn = (HttpURLConnection) parsedUrl.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream");

                int status = conn.getResponseCode();
                if (status >= 300 && status < 400) {
                    throw new SecurityException("Cross-origin or unexpected redirect blocked while downloading APK.");
                }
                if (status != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("Server returned HTTP " + status + " while downloading update.");
                }

                long totalBytes = conn.getContentLengthLong();
                if (totalBytes > MAX_APK_BYTES) {
                    throw new SecurityException("Update APK exceeds maximum allowed size.");
                }

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long downloaded = 0L;
                int lastPercent = -1;
                byte[] buffer = new byte[16384];

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile, false)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        downloaded += read;
                        if (downloaded > MAX_APK_BYTES) {
                            throw new SecurityException("Update APK exceeded maximum allowed size during download.");
                        }
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);

                        int percent = totalBytes > 0
                            ? (int) Math.min(100L, Math.round((downloaded * 100.0) / totalBytes))
                            : 0;
                        if (percent != lastPercent || downloaded == totalBytes) {
                            lastPercent = percent;
                            emitDownloadProgress(plugin, downloaded, Math.max(totalBytes, 0L), percent, "downloading");
                        }
                    }
                    out.flush();
                }

                emitDownloadProgress(plugin, downloaded, Math.max(totalBytes, downloaded), 100, "verifying");

                String actualSha = bytesToHex(digest.digest());
                if (!constantTimeHexEquals(actualSha, normalizedSha)) {
                    throw new SecurityException("Downloaded APK failed SHA-256 integrity verification.");
                }

                String archiveError = verifyArchiveMetadataAndSignature(plugin, partFile, expectedVersionCode);
                if (archiveError != null) {
                    throw new SecurityException(archiveError);
                }

                if (finalFile.exists() && !finalFile.delete()) {
                    throw new IllegalStateException("Could not replace previous downloaded APK.");
                }
                if (!partFile.renameTo(finalFile)) {
                    throw new IllegalStateException("Could not finalize verified APK file.");
                }

                emitDownloadProgress(plugin, downloaded, downloaded, 100, "ready");
                JSObject res = new JSObject();
                res.put("verified", true);
                res.put("versionCode", expectedVersionCode);
                res.put("fileName", finalFile.getName());
                res.put("bytes", finalFile.length());
                res.put("sha256", actualSha);
                call.resolve(res);
            } catch (Exception err) {
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                call.reject(err.getMessage() != null ? err.getMessage() : "Could not download and verify update APK.", err);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                downloading.set(false);
            }
        });
    }

    @Override
    public void installDownloadedApk(EchoAppUpdatePlugin plugin, PluginCall call) {
        String releaseTrack = call.getString("releaseTrack", "");
        String channelGuardError = validateDirectChannelAndTrack(plugin, releaseTrack);
        if (channelGuardError != null) {
            call.reject(channelGuardError);
            return;
        }

        Integer expectedVersionCodeBox = call.getInt("expectedVersionCode", 0);
        long expectedVersionCode = expectedVersionCodeBox != null ? expectedVersionCodeBox.longValue() : 0L;
        String expectedSha = call.getString("sha256", "");
        String normalizedSha = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.US);

        long currentVersionCode = plugin.getCurrentVersionCode();
        if (currentVersionCode <= 0 || expectedVersionCode <= currentVersionCode || !normalizedSha.matches("^[0-9a-f]{64}$")) {
            call.reject("Invalid APK installation metadata or downgrade attempt.");
            return;
        }

        if (!plugin.canRequestPackageInstallsCompat()) {
            JSObject needsPermission = new JSObject();
            needsPermission.put("outcome", "needs_permission");
            needsPermission.put("canRequestPackageInstalls", false);
            call.resolve(needsPermission);
            return;
        }

        Context context = plugin.getContext();
        File apkFile = new File(new File(context.getFilesDir(), "updates"), "echo-scribe-" + expectedVersionCode + ".apk");
        if (!apkFile.exists()) {
            call.reject("Verified update APK not found. Please download the update again.");
            return;
        }

        try {
            if (!verifyApkFile(plugin, apkFile, normalizedSha, expectedVersionCode)) {
                //noinspection ResultOfMethodCallIgnored
                apkFile.delete();
                call.reject("Cached update APK failed integrity or signing certificate verification and was removed.");
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
            );

            Intent installIntent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            } else {
                @SuppressWarnings("deprecation")
                Intent legacyInstall = new Intent(Intent.ACTION_INSTALL_PACKAGE);
                legacyInstall.setData(contentUri);
                installIntent = legacyInstall;
            }
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
            installIntent.putExtra(Intent.EXTRA_RETURN_RESULT, true);

            plugin.launchActivityForResult(call, installIntent, "handleDirectInstallResult");
        } catch (Exception err) {
            call.reject("Could not open Android package installer.", err);
        }
    }

    @Override
    public void openUnknownSourcesSettings(EchoAppUpdatePlugin plugin, PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject res = new JSObject();
            res.put("canRequestPackageInstalls", true);
            call.resolve(res);
            return;
        }
        Intent intent = new Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:" + plugin.getContext().getPackageName())
        );
        plugin.launchActivityForResult(call, intent, "handleUnknownSourcesResult");
    }

    @Override
    public void cleanupStaleUpdates(EchoAppUpdatePlugin plugin, PluginCall call) {
        long currentVersionCode = plugin.getCurrentVersionCode();
        File updatesDir = new File(plugin.getContext().getFilesDir(), "updates");
        int removed = 0;
        if (updatesDir.exists() && updatesDir.isDirectory()) {
            File[] files = updatesDir.listFiles();
            if (files != null) {
                for (File f : files) {
                    Matcher matcher = APK_FILENAME_PATTERN.matcher(f.getName());
                    if (!matcher.matches()) {
                        if (f.delete()) removed++;
                        continue;
                    }
                    long fileVersion = 0L;
                    try {
                        fileVersion = Long.parseLong(matcher.group(1));
                    } catch (Exception ignored) {
                        fileVersion = 0L;
                    }
                    if (f.getName().endsWith(".part") || fileVersion <= currentVersionCode) {
                        if (f.delete()) removed++;
                    }
                }
            }
        }
        JSObject res = new JSObject();
        res.put("removedCount", removed);
        call.resolve(res);
    }

    private void emitDownloadProgress(EchoAppUpdatePlugin plugin, long downloaded, long total, int percent, String phase) {
        JSObject payload = new JSObject();
        payload.put("bytesDownloaded", downloaded);
        payload.put("totalBytes", total);
        payload.put("percent", percent);
        payload.put("phase", phase);
        plugin.emitEvent("apkDownloadProgress", payload);
    }

    private boolean verifyApkFile(
        EchoAppUpdatePlugin plugin,
        File file,
        String expectedSha256,
        long expectedVersionCode
    ) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[16384];
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        String actualSha = bytesToHex(digest.digest());
        if (!constantTimeHexEquals(actualSha, expectedSha256)) {
            return false;
        }
        return verifyArchiveMetadataAndSignature(plugin, file, expectedVersionCode) == null;
    }

    private String verifyArchiveMetadataAndSignature(
        EchoAppUpdatePlugin plugin,
        File file,
        long expectedVersionCode
    ) {
        Context context = plugin.getContext();
        PackageManager pm = context.getPackageManager();
        int signingFlags = getSigningCertPackageFlags();

        PackageInfo archiveInfo;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            archiveInfo = pm.getPackageArchiveInfo(
                file.getAbsolutePath(),
                PackageManager.PackageInfoFlags.of(signingFlags)
            );
        } else {
            @SuppressWarnings("deprecation")
            PackageInfo legacy = pm.getPackageArchiveInfo(file.getAbsolutePath(), signingFlags);
            archiveInfo = legacy;
        }
        if (archiveInfo == null) {
            return "Downloaded APK archive could not be parsed or its package signature is invalid.";
        }
        String expectedPkg = context.getPackageName();
        if (!EXPECTED_PACKAGE_ID.equals(expectedPkg) || !expectedPkg.equals(archiveInfo.packageName)) {
            return "Downloaded APK package ID does not match shop.echoscribe.app.";
        }
        long archiveVersionCode = PackageInfoCompat.getLongVersionCode(archiveInfo);
        long currentVersionCode = plugin.getCurrentVersionCode();
        if (archiveVersionCode != expectedVersionCode || archiveVersionCode <= currentVersionCode) {
            return "Downloaded APK versionCode does not match expected newer release.";
        }

        PackageInfo installedInfo;
        try {
            installedInfo = plugin.getCurrentPackageInfo(signingFlags);
        } catch (Exception err) {
            return "Could not inspect installed app signing certificates.";
        }
        if (!verifyMatchingSigningCertificates(installedInfo, archiveInfo)) {
            return "Downloaded APK signing certificate does not match the installed ECHO SCRIBE app.";
        }
        return null;
    }

    private static int getSigningCertPackageFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return PackageManager.GET_SIGNING_CERTIFICATES;
        }
        @SuppressWarnings("deprecation")
        int legacyFlags = PackageManager.GET_SIGNATURES;
        return legacyFlags;
    }

    private static boolean verifyMatchingSigningCertificates(PackageInfo installedInfo, PackageInfo archiveInfo) {
        if (installedInfo == null || archiveInfo == null) {
            return false;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo installedSigning = installedInfo.signingInfo;
            SigningInfo archiveSigning = archiveInfo.signingInfo;
            if (installedSigning == null || archiveSigning == null) {
                return false;
            }

            Set<String> installedCurrent = toCertDigestSet(installedSigning.getApkContentsSigners());
            Set<String> archiveCurrent = toCertDigestSet(archiveSigning.getApkContentsSigners());
            if (installedCurrent.isEmpty() || archiveCurrent.isEmpty()) {
                return false;
            }

            // Standard upgrade: identical signer set.
            if (installedCurrent.equals(archiveCurrent)) {
                return true;
            }

            // Key-rotation upgrade: single-signer v3 APK carries verified certificate history linking back to installed signer.
            if (!installedSigning.hasMultipleSigners()
                && !archiveSigning.hasMultipleSigners()
                && archiveSigning.hasPastSigningCertificates()) {
                Set<String> archiveHistory = toCertDigestSet(archiveSigning.getSigningCertificateHistory());
                if (archiveHistory.containsAll(installedCurrent) && archiveHistory.containsAll(archiveCurrent)) {
                    return true;
                }
            }

            // Also handle case where installed app already holds rotated lineage and archive is signed by trusted history/current.
            if (!installedSigning.hasMultipleSigners()
                && !archiveSigning.hasMultipleSigners()
                && installedSigning.hasPastSigningCertificates()) {
                Set<String> installedHistory = toCertDigestSet(installedSigning.getSigningCertificateHistory());
                if (installedHistory.containsAll(archiveCurrent)) {
                    return true;
                }
            }

            return false;
        }

        @SuppressWarnings("deprecation")
        Set<String> installedLegacy = toCertDigestSet(installedInfo.signatures);
        @SuppressWarnings("deprecation")
        Set<String> archiveLegacy = toCertDigestSet(archiveInfo.signatures);
        return !installedLegacy.isEmpty() && installedLegacy.equals(archiveLegacy);
    }

    private static Set<String> toCertDigestSet(Signature[] signatures) {
        if (signatures == null || signatures.length == 0) {
            return Collections.emptySet();
        }
        try {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            Set<String> digests = new HashSet<>(signatures.length);
            for (Signature sig : signatures) {
                if (sig == null) continue;
                sha256.reset();
                digests.add(bytesToHex(sha256.digest(sig.toByteArray())));
            }
            return digests;
        } catch (Exception ignored) {
            return Collections.emptySet();
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xFF));
        }
        return sb.toString();
    }

    private static boolean constantTimeHexEquals(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) {
            return false;
        }
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }
}
