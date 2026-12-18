export const OTP_LENGTH = 8;
export const RESEND_COOLDOWN_SECONDS = 60;
export const OTP_REQUEST_TIMEOUT_MS = 18000;
export const OTP_VERIFY_TIMEOUT_MS = 15000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmailInput(rawEmail) {
  return String(rawEmail ?? '').trim().toLowerCase();
}

export function validateEmailInput(rawEmail) {
  const email = normalizeEmailInput(rawEmail);
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, email, error: 'Enter a valid email address.' };
  }
  return { ok: true, email };
}

export function normalizeOtpInput(rawOtp) {
  return String(rawOtp ?? '').replace(/\D+/g, '').slice(0, OTP_LENGTH);
}

export function validateOtpInput(rawOtp) {
  const token = normalizeOtpInput(rawOtp);
  if (token.length !== OTP_LENGTH) {
    return {
      ok: false,
      token,
      error: `Enter the ${OTP_LENGTH}-digit numeric verification code from your email.`,
    };
  }
  return { ok: true, token };
}

export function isTimeoutError(err) {
  if (!err) return false;
  const name = String(err.name || '');
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    name === 'AbortError'
    || code === 'AUTH_REQUEST_TIMEOUT'
    || /timed out|timeout|aborted/i.test(msg)
  );
}

export function isNetworkError(err) {
  if (!err) return false;
  const msg = String(err.message || '');
  return /failed to fetch|networkerror|network request failed|load failed|err_internet|offline|dns/i.test(msg);
}

export function isRateLimitError(err) {
  if (!err) return false;
  const status = Number(err.status || 0);
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    status === 429
    || code.includes('rate_limit')
    || msg.includes('rate limit')
    || msg.includes('too many requests')
    || msg.includes('for security purposes')
  );
}

export function mapOtpSendError(err) {
  if (isTimeoutError(err)) {
    return 'The verification code request timed out. Check your connection and tap Send email code to try again.';
  }
  if (isNetworkError(err)) {
    return 'Could not reach ECHO SCRIBE sign-in servers. Check your internet connection and try again.';
  }
  if (isRateLimitError(err)) {
    return 'Please wait a minute before requesting another verification code.';
  }
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || 0);

  if (code === 'email_address_invalid' || msg.includes('unable to validate email') || msg.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (status >= 500 || msg.includes('smtp') || msg.includes('mailer') || msg.includes('error sending') || msg.includes('unexpected_failure')) {
    return 'Our email verification service could not deliver the code right now. Please try again shortly or continue with Google.';
  }
  if (msg.includes('secure device storage')) {
    return 'Secure sign-in storage could not be initialized on this device. Restart the app or try Google sign-in.';
  }
  // Never reveal whether an email address is registered or unregistered.
  return 'Unable to send a verification code right now. Check your email address and try again, or continue with Google.';
}

export function mapOtpVerifyError(err) {
  if (isTimeoutError(err)) {
    return 'Verification timed out. Check your internet connection and tap Verify & continue again.';
  }
  if (isNetworkError(err)) {
    return 'Could not verify your code because the network connection failed. Please try again.';
  }
  if (isRateLimitError(err)) {
    return 'Too many verification attempts. Wait a minute or request a fresh verification code.';
  }
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || 0);

  if (code === 'otp_expired' || msg.includes('expired')) {
    return 'This code has expired. Request a new one.';
  }
  if (
    code === 'otp_disabled'
    || status === 401
    || status === 403
    || msg.includes('invalid')
    || msg.includes('token')
    || msg.includes('already')
    || msg.includes('otp')
  ) {
    return 'The verification code is incorrect. Please try again.';
  }
  return 'Unable to verify the code right now. Check your connection or request a new code.';
}

/**
 * Produces redacted auth diagnostic metadata without OTPs, tokens, passwords, or email PII.
 */
export function safeAuthDiagnostic(stage, err) {
  return {
    stage,
    status: Number(err?.status || 0) || null,
    code: err?.code ? String(err.code) : null,
    errorType: isTimeoutError(err)
      ? 'timeout'
      : isNetworkError(err)
        ? 'network'
        : isRateLimitError(err)
          ? 'rate_limit'
          : 'auth_error',
  };
}

export async function withAuthTimeout(promiseFactory, timeoutMs) {
  const safeTimeout = Math.max(100, Number(timeoutMs) || OTP_REQUEST_TIMEOUT_MS);
  let timerId = null;
  try {
    return await Promise.race([
      Promise.resolve().then(() => promiseFactory()),
      new Promise((_, reject) => {
        timerId = setTimeout(() => {
          const timeoutErr = new Error('Auth request timed out');
          timeoutErr.name = 'AbortError';
          timeoutErr.code = 'AUTH_REQUEST_TIMEOUT';
          reject(timeoutErr);
        }, safeTimeout);
      }),
    ]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

export async function requestEmailOtp({
  authClient,
  email,
  emailRedirectTo,
  isOnline = true,
  timeoutMs = OTP_REQUEST_TIMEOUT_MS,
  onDiagnostic,
}) {
  if (!authClient) {
    return { ok: false, message: 'Sign-in is temporarily unavailable. Please try again later.' };
  }
  const emailCheck = validateEmailInput(email);
  if (!emailCheck.ok) {
    return { ok: false, message: emailCheck.error };
  }
  if (isOnline === false) {
    return {
      ok: false,
      message: 'You are offline. Reconnect to the internet to receive a verification code.',
    };
  }

  try {
    const result = await withAuthTimeout(
      () =>
        authClient.signInWithOtp({
          email: emailCheck.email,
          options: {
            shouldCreateUser: true,
            emailRedirectTo,
          },
        }),
      timeoutMs,
    );
    if (result?.error) {
      onDiagnostic?.(safeAuthDiagnostic('otp_request', result.error));
      return {
        ok: false,
        message: mapOtpSendError(result.error),
        isTimeout: isTimeoutError(result.error),
        isRateLimited: isRateLimitError(result.error),
      };
    }
    return {
      ok: true,
      email: emailCheck.email,
      cooldownSeconds: RESEND_COOLDOWN_SECONDS,
    };
  } catch (err) {
    onDiagnostic?.(safeAuthDiagnostic('otp_request', err));
    return {
      ok: false,
      message: mapOtpSendError(err),
      isTimeout: isTimeoutError(err),
      isRateLimited: isRateLimitError(err),
    };
  }
}

export async function verifyEmailOtp({
  authClient,
  email,
  otp,
  isOnline = true,
  timeoutMs = OTP_VERIFY_TIMEOUT_MS,
  onDiagnostic,
}) {
  if (!authClient) {
    return { ok: false, message: 'Sign-in is temporarily unavailable. Please try again later.' };
  }
  const emailCheck = validateEmailInput(email);
  if (!emailCheck.ok) {
    return { ok: false, message: emailCheck.error };
  }
  const otpCheck = validateOtpInput(otp);
  if (!otpCheck.ok) {
    return { ok: false, message: otpCheck.error };
  }
  if (isOnline === false) {
    return {
      ok: false,
      message: 'You are offline. Reconnect to the internet to verify your code.',
    };
  }

  try {
    const result = await withAuthTimeout(
      () =>
        authClient.verifyOtp({
          email: emailCheck.email,
          token: otpCheck.token,
          type: 'email',
        }),
      timeoutMs,
    );
    if (result?.error) {
      onDiagnostic?.(safeAuthDiagnostic('otp_verify', result.error));
      return {
        ok: false,
        message: mapOtpVerifyError(result.error),
        isTimeout: isTimeoutError(result.error),
      };
    }

    let session = result?.data?.session ?? null;
    if (!session && typeof authClient.getSession === 'function') {
      const current = await authClient.getSession().catch(() => null);
      session = current?.data?.session ?? null;
    }
    if (!session) {
      const noSessionErr = new Error('Verification did not return an active session');
      onDiagnostic?.(safeAuthDiagnostic('otp_verify_no_session', noSessionErr));
      return {
        ok: false,
        message: 'Could not complete sign-in after verification. Please request a new code and try again.',
      };
    }

    return { ok: true, session };
  } catch (err) {
    onDiagnostic?.(safeAuthDiagnostic('otp_verify', err));
    return {
      ok: false,
      message: mapOtpVerifyError(err),
      isTimeout: isTimeoutError(err),
    };
  }
}
