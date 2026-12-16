import type { Session } from '@supabase/supabase-js';

export const OTP_LENGTH: number;
export const RESEND_COOLDOWN_SECONDS: number;
export const OTP_REQUEST_TIMEOUT_MS: number;
export const OTP_VERIFY_TIMEOUT_MS: number;

export interface AuthDiagnostic {
  stage: string;
  status: number | null;
  code: string | null;
  errorType: 'timeout' | 'network' | 'rate_limit' | 'auth_error';
}

export function normalizeEmailInput(rawEmail: unknown): string;
export function validateEmailInput(rawEmail: unknown): { ok: true; email: string } | { ok: false; email: string; error: string };
export function normalizeOtpInput(rawOtp: unknown): string;
export function validateOtpInput(rawOtp: unknown): { ok: true; token: string } | { ok: false; token: string; error: string };
export function mapOtpSendError(err: unknown): string;
export function mapOtpVerifyError(err: unknown): string;
export function safeAuthDiagnostic(stage: string, err: unknown): AuthDiagnostic;

export function requestEmailOtp(options: {
  authClient: {
    signInWithOtp: (params: {
      email: string;
      options?: { shouldCreateUser?: boolean; emailRedirectTo?: string };
    }) => Promise<{ data?: unknown; error: unknown }>;
  } | null | undefined;
  email: string;
  emailRedirectTo?: string;
  isOnline?: boolean;
  timeoutMs?: number;
  onDiagnostic?: (diag: AuthDiagnostic) => void;
}): Promise<
  | { ok: true; email: string; cooldownSeconds: number }
  | { ok: false; message: string; isTimeout?: boolean; isRateLimited?: boolean }
>;

export function verifyEmailOtp(options: {
  authClient: {
    verifyOtp: (params: {
      email: string;
      token: string;
      type: 'email';
    }) => Promise<{ data?: { session?: Session | null } | null; error: unknown }>;
    getSession?: () => Promise<{ data?: { session?: Session | null } | null }>;
  } | null | undefined;
  email: string;
  otp: string;
  isOnline?: boolean;
  timeoutMs?: number;
  onDiagnostic?: (diag: AuthDiagnostic) => void;
}): Promise<
  | { ok: true; session: Session }
  | { ok: false; message: string; isTimeout?: boolean }
>;
