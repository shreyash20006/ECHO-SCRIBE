package shop.echoscribe.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "EchoSystemUi")
public class EchoSystemUiPlugin extends Plugin {

    private static final String PREFS_NAME = "CapacitorStorage";
    private static final String THEME_PREF_KEY = "echo_theme_preference";

    private static final String LIGHT_STATUS_BAR = "#F7F7F2";
    private static final String LIGHT_NAV_BAR = "#F7F7F2";
    private static final String LIGHT_BG = "#F7F7F2";

    private static final String DARK_STATUS_BAR = "#0C0D0A";
    private static final String DARK_NAV_BAR = "#151712";
    private static final String DARK_BG = "#0C0D0A";

    public static boolean resolveSavedDarkMode(Context context) {
        if (context == null) {
            return false;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(THEME_PREF_KEY, "system");
        if ("dark".equalsIgnoreCase(saved)) {
            return true;
        }
        if ("light".equalsIgnoreCase(saved)) {
            return false;
        }
        int nightMode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightMode == Configuration.UI_MODE_NIGHT_YES;
    }

    public static void applyInitialTheme(Activity activity, WebView webView) {
        if (activity == null) {
            return;
        }
        boolean isDark = resolveSavedDarkMode(activity);
        applySystemBars(
            activity,
            webView,
            isDark ? DARK_STATUS_BAR : LIGHT_STATUS_BAR,
            isDark ? DARK_NAV_BAR : LIGHT_NAV_BAR,
            isDark ? DARK_BG : LIGHT_BG,
            isDark
        );
    }

    public static void applySystemBars(
        Activity activity,
        WebView webView,
        String statusBarColorHex,
        String navBarColorHex,
        String backgroundColorHex,
        boolean isDark
    ) {
        if (activity == null) {
            return;
        }
        Window window = activity.getWindow();
        if (window == null) {
            return;
        }

        int statusColor = parseHexColor(statusBarColorHex, isDark ? Color.parseColor(DARK_STATUS_BAR) : Color.parseColor(LIGHT_STATUS_BAR));
        int navColor = parseHexColor(navBarColorHex, isDark ? Color.parseColor(DARK_NAV_BAR) : Color.parseColor(LIGHT_NAV_BAR));
        int bgColor = parseHexColor(backgroundColorHex, isDark ? Color.parseColor(DARK_BG) : Color.parseColor(LIGHT_BG));

        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.setStatusBarColor(statusColor);
        window.setNavigationBarColor(navColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(bgColor);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }

        if (webView != null) {
            webView.setBackgroundColor(bgColor);
        }
    }

    private static int parseHexColor(String value, int fallback) {
        if (value == null || value.trim().isEmpty()) {
            return fallback;
        }
        try {
            return Color.parseColor(value.trim());
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }

    @PluginMethod
    public void setSystemBars(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }

        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", false));
        String statusBarColor = call.getString("statusBarColor", isDark ? DARK_STATUS_BAR : LIGHT_STATUS_BAR);
        String navigationBarColor = call.getString("navigationBarColor", isDark ? DARK_NAV_BAR : LIGHT_NAV_BAR);
        String backgroundColor = call.getString("backgroundColor", isDark ? DARK_BG : LIGHT_BG);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;

        activity.runOnUiThread(() -> {
            applySystemBars(activity, webView, statusBarColor, navigationBarColor, backgroundColor, isDark);
            call.resolve();
        });
    }
}
