export interface BrevoEmailPreset {
  id: string;
  label: string;
  subject: string;
  previewText: string;
  eyebrow: string;
  headline: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
  secondaryLabel: string;
  secondaryUrl: string;
}

export interface BrevoRegisteredAudienceOption {
  value: string;
  label: string;
}

export const BREVO_EMAIL_PRESETS: BrevoEmailPreset[];
export const BREVO_REGISTERED_AUDIENCE_OPTIONS: BrevoRegisteredAudienceOption[];

export function sanitizeBrevoActionLink(rawUrl: unknown, fallback?: string): string;

export function validateBrevoMailerPayload(params: {
  targetMode: 'brevo_lists' | 'registered_users';
  composeMode: 'custom' | 'template';
  listIds?: number[];
  registeredAudience?: string;
  templateId?: number;
  subject?: string;
  headline?: string;
  message?: string;
  ctaUrl?: string;
  testEmail?: string;
  isTest?: boolean;
}): string;
