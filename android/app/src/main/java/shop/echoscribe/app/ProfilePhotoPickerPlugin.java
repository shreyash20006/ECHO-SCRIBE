package shop.echoscribe.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Locale;

@CapacitorPlugin(name = "ProfilePhotoPicker")
public class ProfilePhotoPickerPlugin extends Plugin {

    private static final int MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    private static final String[] ALLOWED_MIME_TYPES = new String[] {
        "image/jpeg",
        "image/png",
        "image/webp"
    };

    @PluginMethod
    public void pickImage(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Android activity is unavailable.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent photoPickerIntent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            photoPickerIntent.setType("image/*");
            try {
                startActivityForResult(call, photoPickerIntent, "handlePickResult");
                return;
            } catch (ActivityNotFoundException ignored) {
                // Fall back to Storage Access Framework document picker below.
            }
        }

        Intent openDocIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        openDocIntent.addCategory(Intent.CATEGORY_OPENABLE);
        openDocIntent.setType("image/*");
        openDocIntent.putExtra(Intent.EXTRA_MIME_TYPES, ALLOWED_MIME_TYPES);
        openDocIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        try {
            startActivityForResult(call, openDocIntent, "handlePickResult");
        } catch (ActivityNotFoundException ignored) {
            Intent getContentIntent = new Intent(Intent.ACTION_GET_CONTENT);
            getContentIntent.addCategory(Intent.CATEGORY_OPENABLE);
            getContentIntent.setType("image/*");
            getContentIntent.putExtra(Intent.EXTRA_MIME_TYPES, ALLOWED_MIME_TYPES);
            getContentIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                startActivityForResult(call, Intent.createChooser(getContentIntent, "Select profile photo"), "handlePickResult");
            } catch (ActivityNotFoundException ex) {
                call.reject("No compatible image picker is available on this device.", ex);
            }
        }
    }

    @ActivityCallback
    private void handlePickResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        if (result == null || result.getResultCode() == Activity.RESULT_CANCELED) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("Image selection could not be completed.");
            return;
        }

        Intent data = result.getData();
        Uri uri = data != null ? data.getData() : null;
        if (uri == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        try {
            ContentResolver resolver = getContext().getContentResolver();
            String fileName = queryDisplayName(resolver, uri);
            long reportedSize = queryFileSize(resolver, uri);
            if (reportedSize > MAX_PHOTO_BYTES) {
                call.reject("Selected image exceeds the 5 MB upload limit.");
                return;
            }

            byte[] bytes = readBytesBounded(resolver, uri, MAX_PHOTO_BYTES);
            if (bytes == null) {
                call.reject("Selected image exceeds the 5 MB upload limit.");
                return;
            }
            if (bytes.length == 0) {
                call.reject("Selected image file is empty.");
                return;
            }

            String detectedMime = detectSupportedMimeType(bytes, resolver.getType(uri), fileName);
            if (detectedMime == null) {
                call.reject("Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP image.");
                return;
            }

            String normalizedName = ensureFileName(fileName, detectedMime);
            String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);

            JSObject payload = new JSObject();
            payload.put("cancelled", false);
            payload.put("base64", base64);
            payload.put("mimeType", detectedMime);
            payload.put("fileName", normalizedName);
            payload.put("size", bytes.length);
            call.resolve(payload);
        } catch (SecurityException secEx) {
            call.reject("Permission to read the selected photo was denied.", secEx);
        } catch (Exception ex) {
            call.reject("Unable to read the selected photo. Please try another image.", ex);
        }
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // Ignore metadata query failures and synthesize a clean filename.
        }
        return "";
    }

    private long queryFileSize(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !cursor.isNull(idx)) {
                    return cursor.getLong(idx);
                }
            }
        } catch (Exception ignored) {
            // Fallback to bounded stream reading.
        }
        return -1L;
    }

    private byte[] readBytesBounded(ContentResolver resolver, Uri uri, int maxBytes) throws Exception {
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) {
                throw new IllegalStateException("Cannot open selected image.");
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    return null;
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }

    private String detectSupportedMimeType(byte[] bytes, String contentType, String fileName) {
        if (bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF
                && (bytes[1] & 0xFF) == 0xD8
                && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (bytes.length >= 8
                && (bytes[0] & 0xFF) == 0x89
                && bytes[1] == 0x50
                && bytes[2] == 0x4E
                && bytes[3] == 0x47
                && bytes[4] == 0x0D
                && bytes[5] == 0x0A
                && bytes[6] == 0x1A
                && bytes[7] == 0x0A) {
            return "image/png";
        }
        if (bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }

        // Magic bytes did not match JPG/PNG/WebP. Do not accept disguised unsupported formats (e.g., HEIC/GIF).
        String normalizedContentType = contentType == null ? "" : contentType.trim().toLowerCase(Locale.US);
        if ("image/jpg".equals(normalizedContentType) || "image/jpeg".equals(normalizedContentType)
                || "image/png".equals(normalizedContentType) || "image/webp".equals(normalizedContentType)) {
            return null;
        }
        String lowerName = fileName == null ? "" : fileName.toLowerCase(Locale.US);
        if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg") || lowerName.endsWith(".png") || lowerName.endsWith(".webp")) {
            return null;
        }
        return null;
    }

    private String ensureFileName(String rawName, String mimeType) {
        String ext;
        if ("image/png".equals(mimeType)) {
            ext = ".png";
        } else if ("image/webp".equals(mimeType)) {
            ext = ".webp";
        } else {
            ext = ".jpg";
        }

        if (rawName == null || rawName.trim().isEmpty()) {
            return "profile-photo" + ext;
        }
        String sanitized = rawName.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        String lower = sanitized.toLowerCase(Locale.US);
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp")) {
            return sanitized;
        }
        return sanitized + ext;
    }
}
