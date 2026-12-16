export const CANONICAL_APP_ORIGIN = 'https://www.echoscribe.shop';

export const HANDOVER_STAGES = [
  'customer_to_runner',
  'runner_to_writer',
  'writer_to_runner',
  'runner_to_customer',
];

export const STUDENT_ALLOWED_HANDOVER_STAGES = ['customer_to_runner', 'runner_to_customer'];

export function isStudentHandoverStage(stage) {
  return STUDENT_ALLOWED_HANDOVER_STAGES.includes(stage);
}

export function isOpaqueHandoverRef(value) {
  return /^echohv_[0-9a-f]{32}$/i.test(String(value || '').trim());
}

/**
 * Builds a platform-independent QR payload using ONLY an opaque single-use reference.
 * Never embeds raw OTPs, tokens, or location.origin into URL query parameters.
 */
export function buildSecureHandoverQrValue(handoverRef) {
  const clean = String(handoverRef || '').trim();
  if (!isOpaqueHandoverRef(clean)) {
    throw new Error('Secure handover QR requires an opaque backend handover reference.');
  }
  return `${CANONICAL_APP_ORIGIN}/app/handover?ref=${encodeURIComponent(clean)}`;
}

/**
 * Extracts only the opaque `ref` parameter (or raw echohv_* token) from scanned QR text.
 * Deliberately ignores any legacy `?code=` OTP query parameters.
 */
export function extractOpaqueHandoverRef(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';
  if (isOpaqueHandoverRef(trimmed)) return trimmed.toLowerCase();

  try {
    const parsed = new URL(trimmed);
    const ref = (parsed.searchParams.get('ref') || '').trim();
    return isOpaqueHandoverRef(ref) ? ref.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function normalizeHandoverOtpInput(raw) {
  return String(raw || '').replace(/\D+/g, '').slice(0, 6);
}

export function mapHandoverErrorMessage(rawMessage) {
  const text = String(rawMessage || '').trim();
  const lower = text.toLowerCase();
  if (!text) return 'Handover verification failed. Please retry.';
  if (lower.includes('already been used')) return 'This handover code or QR has already been used. Ask for a fresh one.';
  if (lower.includes('expired')) return 'This handover code has expired (10-minute window). Ask the other participant for a new code.';
  if (lower.includes('too many')) return 'Too many invalid attempts. Request a fresh handover code.';
  if (lower.includes('other participant')) return 'You cannot verify a code you generated yourself. Ask the receiving participant to confirm.';
  if (lower.includes('not authorized') || lower.includes('not part of this handover')) {
    return 'This account is not authorized to verify this handover stage.';
  }
  return text;
}
