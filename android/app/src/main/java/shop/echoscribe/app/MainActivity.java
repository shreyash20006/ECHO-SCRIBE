package shop.echoscribe.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    private boolean webViewClientConfigured = false;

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
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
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
