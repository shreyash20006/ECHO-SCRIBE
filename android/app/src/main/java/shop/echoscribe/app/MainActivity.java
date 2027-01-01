package shop.echoscribe.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Arrays;

public class MainActivity extends BridgeActivity {

    private boolean webViewClientConfigured = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ProfilePhotoPickerPlugin.class);
        registerPlugin(EchoPushConfigPlugin.class);
        registerPlugin(EchoAppUpdatePlugin.class);
        registerPlugin(EchoSystemUiPlugin.class);
        super.onCreate(savedInstanceState);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        EchoSystemUiPlugin.applyInitialTheme(this, webView);
        EchoPushConfigPlugin.captureNotificationIntent(getIntent());
        createEchoNotificationChannels();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        EchoSystemUiPlugin.applyInitialTheme(this, webView);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        EchoPushConfigPlugin.captureNotificationIntent(intent);
        super.onNewIntent(intent);
    }

    private void createEchoNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }
        NotificationChannel orders = new NotificationChannel(
            "echo_orders",
            "Orders",
            NotificationManager.IMPORTANCE_HIGH
        );
        orders.setDescription("Order placements, writer quotes, assignments, and completions");
        orders.setShowBadge(true);

        NotificationChannel payments = new NotificationChannel(
            "echo_payments",
            "Payments",
            NotificationManager.IMPORTANCE_HIGH
        );
        payments.setDescription("Payment confirmations and worker payout updates");
        payments.setShowBadge(true);

        NotificationChannel delivery = new NotificationChannel(
            "echo_delivery",
            "Delivery & Handovers",
            NotificationManager.IMPORTANCE_HIGH
        );
        delivery.setDescription("Runner tasks, campus pickups, and manual deliveries");
        delivery.setShowBadge(true);

        NotificationChannel announcements = new NotificationChannel(
            "echo_announcements",
            "Announcements",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        announcements.setDescription("Platform notices and broadcasts from ECHO Admin");
        announcements.setShowBadge(true);

        manager.createNotificationChannels(Arrays.asList(orders, payments, delivery, announcements));
    }

    @Override
    public void onStart() {
        super.onStart();
        if (!webViewClientConfigured && getBridge() != null) {
            webViewClientConfigured = true;
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri url = request.getUrl();
                    if (handleNativePaymentIntent(url)) {
                        return true;
                    }
                    if (handleExternalBrowserUrl(url)) {
                        return true;
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }
    }

    private boolean handleExternalBrowserUrl(Uri uri) {
        if (uri == null || uri.getScheme() == null) {
            return false;
        }
        String scheme = uri.getScheme().toLowerCase();
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            return false;
        }
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
        if (host.equals("localhost")
                || host.equals("echoscribe.shop")
                || host.equals("www.echoscribe.shop")
                || host.endsWith(".supabase.co")
                || host.endsWith(".cashfree.com")
                || host.equals("cashfree.com")) {
            return false;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
            return true;
        } catch (ActivityNotFoundException ignored) {
            return false;
        }
    }

    private boolean handleNativePaymentIntent(Uri uri) {
        if (uri == null || uri.getScheme() == null) {
            return false;
        }
        String scheme = uri.getScheme().toLowerCase();
        if ("intent".equals(scheme)) {
            try {
                Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                if (intent.resolveActivity(getPackageManager()) != null) {
                    startActivity(intent);
                    return true;
                }
                String fallbackUrl = intent.getStringExtra("browser_fallback_url");
                if (fallbackUrl != null && getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().loadUrl(fallbackUrl);
                    return true;
                }
            } catch (Exception ignored) {
                return true;
            }
            return true;
        }
        if ("upi".equals(scheme) || "tez".equals(scheme) || "phonepe".equals(scheme)
                || "paytmmp".equals(scheme) || "bhim".equals(scheme) || "credpay".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException ignored) {
                // No matching UPI app installed; stay in Razorpay WebView cleanly.
            }
            return true;
        }
        return false;
    }
}
