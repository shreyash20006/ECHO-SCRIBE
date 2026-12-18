import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'shop.echoscribe.app',
  appName: 'ECHO SCRIBE',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'sdk.cashfree.com',
      'api.cashfree.com',
      'sandbox.cashfree.com',
      'payments.cashfree.com',
      'payments-test.cashfree.com',
      '*.cashfree.com',
      '*.supabase.co',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchFadeOutDuration: 220,
      backgroundColor: '#b6f20d',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#f7f7f2',
      style: 'DARK',
    },
    Keyboard: {
      resize: KeyboardResize.Body,
      resizeOnFullScreen: true,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
