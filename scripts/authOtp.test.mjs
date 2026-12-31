import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  mapOtpSendError,
  mapOtpVerifyError,
  normalizeEmailInput,
  normalizeOtpInput,
  requestEmailOtp,
  safeAuthDiagnostic,
  validateEmailInput,
  validateOtpInput,
  verifyEmailOtp,
  withAuthTimeout,
} from '../src/lib/authOtpCore.js';
import { createSupabaseAuthStorage } from '../src/lib/supabaseStorageCore.js';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const pagesTsx = read('src/pages/Pages.tsx');
const echoTwofoldOtpTsx = read('src/components/EchoTwofoldOtp.tsx');
const supabaseTs = read('src/lib/supabase.ts');
const supabaseConfig = read('supabase/config.toml');
const nativeBridgeTs = read('src/lib/nativeBridge.ts');
const siteLayoutTsx = read('src/components/SiteLayout.tsx');
const androidShellCss = read('src/android-shell.css');
const indexCss = read('src/index.css');
const androidManifest = read('android/app/src/main/AndroidManifest.xml');

test('1. Valid email submission normalizes input and sends single-use OTP request', async () => {
  const calls = [];
  const authClient = {
    async signInWithOtp(payload) {
      calls.push(payload);
      return { data: { user: null, session: null }, error: null };
    },
  };

  const result = await requestEmailOtp({
    authClient,
    email: '  Student.Name+Echo@Example.COM  ',
    emailRedirectTo: 'https://www.echoscribe.shop/app',
    isOnline: true,
  });

  assert.equal(result.ok, true);
  assert.equal(result.email, 'student.name+echo@example.com');
  assert.equal(result.cooldownSeconds, RESEND_COOLDOWN_SECONDS);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    email: 'student.name+echo@example.com',
    options: {
      shouldCreateUser: true,
      emailRedirectTo: 'https://www.echoscribe.shop/app',
    },
  });
});

test('2. Invalid email validation rejects before any network call', async () => {
  let called = 0;
  const authClient = {
    async signInWithOtp() {
      called += 1;
      return { error: null };
    },
  };

  for (const bad of ['', '   ', 'not-an-email', 'user@', '@domain.com', 'user@domain']) {
    const check = validateEmailInput(bad);
    assert.equal(check.ok, false, `Expected "${bad}" to fail email validation`);
    const res = await requestEmailOtp({ authClient, email: bad });
    assert.equal(res.ok, false);
    assert.equal(res.message, 'Enter a valid email address.');
  }
  assert.equal(called, 0, 'Invalid email must never call signInWithOtp');
  assert.equal(normalizeEmailInput('  USER@Example.com '), 'user@example.com');
});

test('3. Successful OTP request opens 8-digit OTP entry screen in LoginPage', () => {
  assert.equal(OTP_LENGTH, 8);
  assert.match(supabaseConfig, /otp_length\s*=\s*8/);
  assert.match(pagesTsx, /authClient:\s*supabase\?\.auth\s*\?\?\s*null/);
  assert.match(pagesTsx, /setSentEmail\(result\.email\)/);
  assert.match(pagesTsx, /setStage\('otp'\)/);
  assert.match(pagesTsx, /Verification code sent to <strong>\{activeOtpEmail\}<\/strong>/);
  assert.match(pagesTsx, /\{OTP_LENGTH\}-DIGIT EMAIL CODE/);
  assert.match(echoTwofoldOtpTsx, /pattern=\{`\[0-9\]\{\$\{length\}\}`\}/);
  assert.doesNotMatch(pagesTsx, /Array\.from\(\{ length: 6 \}\)/);
});

test('4. Failed OTP request clears loading state and returns safe non-enumerating errors', async () => {
  const diagnostics = [];
  const authErrorClient = {
    async signInWithOtp() {
      return {
        error: { status: 500, code: 'unexpected_failure', message: 'Error sending confirmation mail via SMTP' },
      };
    },
  };

  const smtpFailure = await requestEmailOtp({
    authClient: authErrorClient,
    email: 'user@example.com',
    onDiagnostic: (d) => diagnostics.push(d),
  });
  assert.equal(smtpFailure.ok, false);
  assert.match(smtpFailure.message, /email verification service could not deliver the code/i);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].stage, 'otp_request');
  assert.equal(diagnostics[0].status, 500);
  assert.equal('email' in diagnostics[0], false);

  const thrownClient = {
    async signInWithOtp() {
      throw new Error('Secure device storage is temporarily unavailable.');
    },
  };
  const storageFailure = await requestEmailOtp({
    authClient: thrownClient,
    email: 'user@example.com',
  });
  assert.equal(storageFailure.ok, false);
  assert.match(storageFailure.message, /Secure sign-in storage/i);

  const generic = mapOtpSendError({ status: 400, message: 'User not found' });
  assert.doesNotMatch(generic, /not found|registered|exists/i);

  // LoginPage unconditionally clears busyAction and inFlightRef in finally blocks
  assert.match(pagesTsx, /finally\s*\{\s*inFlightRef\.current = false;\s*if \(mountedRef\.current\) \{\s*setBusyAction\('idle'\);/s);
});

test('5. Network timeout clears loading state without duplicate retries', async () => {
  let attempts = 0;
  const stalledClient = {
    signInWithOtp() {
      attempts += 1;
      return new Promise(() => {});
    },
  };

  const result = await requestEmailOtp({
    authClient: stalledClient,
    email: 'student@example.com',
    timeoutMs: 120,
  });

  assert.equal(result.ok, false);
  assert.equal(result.isTimeout, true);
  assert.match(result.message, /timed out/i);
  assert.equal(attempts, 1, 'OTP request must never auto-retry on timeout');

  await assert.rejects(
    () => withAuthTimeout(() => new Promise(() => {}), 100),
    (err) => err.name === 'AbortError' && err.code === 'AUTH_REQUEST_TIMEOUT',
  );

  // Supabase fetch wrapper also aborts stalled /auth/v1/ requests
  assert.match(supabaseTs, /createAuthTimeoutFetch/);
  assert.match(supabaseTs, /\/auth\/v1\//);
  assert.match(supabaseTs, /AbortController/);
});

test('6. Invalid OTP format or wrong code returns helpful error and stays on OTP screen', async () => {
  let verifyCalls = 0;
  const authClient = {
    async verifyOtp() {
      verifyCalls += 1;
      return { data: { session: null }, error: { status: 401, message: 'Token is invalid' } };
    },
  };

  const shortOtp = await verifyEmailOtp({
    authClient,
    email: 'student@example.com',
    otp: '1234',
  });
  assert.equal(shortOtp.ok, false);
  assert.match(shortOtp.message, /8-digit numeric verification code/);
  assert.equal(verifyCalls, 0);

  const wrongOtp = await verifyEmailOtp({
    authClient,
    email: 'student@example.com',
    otp: '12345678',
  });
  assert.equal(wrongOtp.ok, false);
  assert.equal(wrongOtp.message, 'The verification code is incorrect. Please try again.');
  assert.equal(verifyCalls, 1);

  // LoginPage does not transition back to start or navigate on failed verify
  const verifySection = pagesTsx.slice(
    pagesTsx.indexOf('const verify = async'),
    pagesTsx.indexOf('return (\n    <div className="auth-layout'),
  );
  assert.match(verifySection, /if \(!result\.ok\) \{[\s\S]*?return;\s*\}/);
});

test('7. Expired or already-used OTP maps to clear expiry guidance', () => {
  const expired = mapOtpVerifyError({ code: 'otp_expired', status: 403, message: 'Email link is invalid or has expired' });
  assert.equal(
    expired,
    'This code has expired. Request a new one.',
  );

  const used = mapOtpVerifyError({ status: 401, message: 'Token already used' });
  assert.equal(used, 'The verification code is incorrect. Please try again.');

  const diag = safeAuthDiagnostic('otp_verify', { status: 403, code: 'otp_expired', message: 'token 123456 expired for a@b.com' });
  assert.deepEqual(diag, {
    stage: 'otp_verify',
    status: 403,
    code: 'otp_expired',
    errorType: 'auth_error',
  });
  assert.equal(JSON.stringify(diag).includes('123456'), false);
  assert.equal(JSON.stringify(diag).includes('a@b.com'), false);
});

test('8. Successful OTP verification (type: email) establishes session and refreshes auth state', async () => {
  const verifyCalls = [];
  const fakeSession = { access_token: 'session-token', user: { id: 'user-1', email: 'student@example.com' } };
  const authClient = {
    async verifyOtp(params) {
      verifyCalls.push(params);
      return { data: { session: fakeSession }, error: null };
    },
  };

  const result = await verifyEmailOtp({
    authClient,
    email: '  Student@Example.com ',
    otp: '6543 2109',
  });

  assert.equal(result.ok, true);
  assert.equal(result.session.user.id, 'user-1');
  assert.deepEqual(verifyCalls, [
    {
      email: 'student@example.com',
      token: '65432109',
      type: 'email',
    },
  ]);

  assert.match(pagesTsx, /await refreshSession\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(pagesTsx, /Redirect is handled declaratively/);
});

test('9. Resend cooldown, rate-limit handling, and email change state reset work cleanly', async () => {
  assert.equal(RESEND_COOLDOWN_SECONDS, 60);

  const rateLimited = await requestEmailOtp({
    authClient: {
      async signInWithOtp() {
        return { error: { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 60 seconds.' } };
      },
    },
    email: 'student@example.com',
  });
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.isRateLimited, true);
  assert.match(rateLimited.message, /wait a minute/i);

  assert.match(pagesTsx, /if \(isResend && resendCooldown > 0\) return;/);
  assert.match(pagesTsx, /disabled=\{busy \|\| resendCooldown > 0\}/);
  assert.match(pagesTsx, /if \(sentEmail && normalizeEmailInput\(nextValue\) !== sentEmail\)/);
  assert.match(pagesTsx, /setResendCooldown\(0\)/);
});

test('10. Duplicate submission prevention and offline guards block double taps', async () => {
  assert.match(pagesTsx, /const inFlightRef = useRef\(false\)/);
  assert.match(pagesTsx, /const google = async \(\) => \{\s*if \(inFlightRef\.current\) return;\s*inFlightRef\.current = true;/);
  assert.match(pagesTsx, /const sendOtp = async \(isResend = false\) => \{\s*if \(inFlightRef\.current\) return;/);
  assert.match(pagesTsx, /const verify = async \(overrideCode\?: string\) => \{\s*if \(inFlightRef\.current\) return;/);

  let called = 0;
  const offlineRes = await requestEmailOtp({
    authClient: {
      async signInWithOtp() {
        called += 1;
        return { error: null };
      },
    },
    email: 'student@example.com',
    isOnline: false,
  });
  assert.equal(offlineRes.ok, false);
  assert.match(offlineRes.message, /offline/i);
  assert.equal(called, 0);
});

test('11. Android numeric keyboard, paste normalization, back navigation, and Keystore PKCE recovery work cleanly', async () => {
  assert.equal(normalizeOtpInput('  1234 5678  '), '12345678');
  assert.equal(normalizeOtpInput('Code: 98-76-54-32 (ECHO)'), '98765432');
  assert.deepEqual(validateOtpInput('12 34 56 78'), { ok: true, token: '12345678' });

  assert.match(pagesTsx, /inputMode="numeric"/);
  assert.match(pagesTsx, /autoComplete="one-time-code"/);
  assert.match(echoTwofoldOtpTsx, /enterKeyHint="done"/);
  assert.match(pagesTsx, /verifyButtonRef\.current\?\.scrollIntoView/);
  assert.match(pagesTsx, /registerBackOverlayHandler\(\(\) => \{\s*resetToEmailStep\(\);\s*return true;\s*\}\)/);

  assert.match(nativeBridgeTs, /export function tryConsumeBackOverlay\(\)/);
  assert.match(siteLayoutTsx, /if \(tryConsumeBackOverlay\(\)\) return;/);
  assert.match(androidManifest, /android:windowSoftInputMode="adjustResize"/);
  assert.match(androidShellCss, /html\.native-android-shell \.auth-layout/);
  assert.match(androidShellCss, /html\.native-android-shell \.auth-card input,[\s\S]*scroll-margin-bottom:\s*120px/);
  assert.match(indexCss, /\.inline-message-error/);
  assert.match(indexCss, /\.auth-otp-input/);

  // Keystore setItem recovers from transient alias corruption during PKCE code-verifier write
  let setAttempts = 0;
  let removedKey = '';
  const storage = createSupabaseAuthStorage({
    isNative: () => true,
    secureStore: {
      async getItem() { return null; },
      async setItem() {
        setAttempts += 1;
        if (setAttempts === 1) throw new Error('Keystore cipher failed');
      },
      async removeItem(k) { removedKey = k; },
      async keys() { return []; },
    },
    legacyWebStorage: null,
  });

  await storage.setItem('sb-test-auth-token-code-verifier', 'pkce-verifier');
  assert.equal(setAttempts, 2);
  assert.equal(removedKey, 'sb-test-auth-token-code-verifier');
});

test('12. First-attempt login holds loading until roles hydrate and LoginPage auto-redirects', () => {
  const authProviderTsx = read('src/auth/AuthProvider.tsx');
  assert.match(authProviderTsx, /const \[rolesLoading, setRolesLoading\] = useState\(false\)/);
  assert.match(authProviderTsx, /loading: loading \|\| rolesLoading/);
  assert.match(authProviderTsx, /if \(needsBlockingRoleHydration\) \{[\s\S]*setRoles\(\[\]\);[\s\S]*setRolesLoading\(true\);/);
  assert.match(authProviderTsx, /if \(queryResult\.error[\s\S]*setTimeout\(resolve, 250\)[\s\S]*from\('current_user_roles'\)/);

  assert.match(pagesTsx, /if \(user\) \{[\s\S]*if \(authLoading\) \{[\s\S]*<BrandedSplashScreen/);
  assert.match(pagesTsx, /const landingTarget = nextPath === '\/app' \? getRoleLandingPath\(roles\) : nextPath;[\s\S]*return <Navigate to=\{landingTarget\} replace \/>;/);
  assert.doesNotMatch(pagesTsx, /Continue to ECHO/);
  assert.match(pagesTsx, /if \(isResend && otpVerifyType === 'signup' && supabase\)[\s\S]*auth\.resend\(\{[\s\S]*type: 'signup'/);
});
