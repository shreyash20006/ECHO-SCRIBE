export const BREVO_EMAIL_PRESETS = [
  {
    id: 'join_register',
    label: 'ECHO SCRIBE — Join & Register',
    subject: 'Meet ECHO SCRIBE — Campus Manuals & Student Community',
    previewText: 'Order handwritten manuals, track campus handovers, or register as a student writer on echoscribe.shop.',
    eyebrow: 'Campus service, reimagined',
    headline: 'Campus manuals & handovers.\nBuilt for students.',
    message: 'ECHO SCRIBE connects students who need neatly handwritten academic manuals with verified campus writers and tracked handovers around your semester schedule. Create your free account on ECHO SCRIBE to get started.',
    ctaLabel: 'Join & Register Now ↗',
    ctaUrl: 'https://echoscribe.shop/login',
    secondaryLabel: 'Become a Writer →',
    secondaryUrl: 'https://echoscribe.shop/join/writer',
  },
  {
    id: 'writer_call',
    label: 'Writer Onboarding — Call for Writers',
    subject: 'Write with ECHO SCRIBE — Flexible Campus Opportunities',
    previewText: 'Apply as a verified student writer on ECHO SCRIBE and pick assignments around your semester.',
    eyebrow: 'Student writer network',
    headline: 'Flexible coursework writing\non campus.',
    message: 'Put your handwriting and subject knowledge to work around classes and exams. Apply online, complete verification, and start accepting approved manual requests.',
    ctaLabel: 'Apply as a Writer ↗',
    ctaUrl: 'https://echoscribe.shop/join/writer',
    secondaryLabel: 'Learn How It Works →',
    secondaryUrl: 'https://echoscribe.shop/how-it-works',
  },
];

export const BREVO_REGISTERED_AUDIENCE_OPTIONS = [
  { value: 'all_users', label: 'All registered ECHO SCRIBE users' },
  { value: 'students', label: 'Registered Students' },
  { value: 'writers', label: 'Registered Writers' },
  { value: 'runners', label: 'Registered Runners' },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeBrevoActionLink(rawUrl, fallback = 'https://echoscribe.shop/login') {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  if (input.startsWith('/') && !input.startsWith('//')) {
    return `https://echoscribe.shop${input}`;
  }
  try {
    const parsed = new URL(input);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function validateBrevoMailerPayload({
  targetMode,
  composeMode,
  listIds = [],
  registeredAudience = 'all_users',
  templateId = 0,
  subject = '',
  headline = '',
  message = '',
  ctaUrl = '',
  testEmail = '',
  isTest = false,
}) {
  if (isTest) {
    if (!EMAIL_RE.test(String(testEmail || '').trim())) {
      return 'Enter a valid test email address (e.g. sb108750@gmail.com).';
    }
  } else if (targetMode === 'brevo_lists') {
    if (!Array.isArray(listIds) || listIds.length === 0) {
      return 'Select at least one Brevo contact list.';
    }
  } else if (!BREVO_REGISTERED_AUDIENCE_OPTIONS.some(o => o.value === registeredAudience)) {
    return 'Choose a valid registered account audience.';
  }

  if (composeMode === 'template') {
    if (!Number.isInteger(Number(templateId)) || Number(templateId) <= 0) {
      return 'Select an active Brevo email template.';
    }
    return '';
  }

  const cleanSubject = String(subject || '').trim();
  const cleanHeadline = String(headline || '').trim();
  const cleanMessage = String(message || '').trim();
  if (cleanSubject.length < 2 || cleanSubject.length > 160) {
    return 'Email subject must be between 2 and 160 characters.';
  }
  if (cleanHeadline.length < 2 || cleanHeadline.length > 160) {
    return 'Headline must be between 2 and 160 characters.';
  }
  if (cleanMessage.length < 4 || cleanMessage.length > 4000) {
    return 'Email message must be between 4 and 4000 characters.';
  }
  if (String(ctaUrl || '').trim()) {
    const cleanUrl = sanitizeBrevoActionLink(ctaUrl, '');
    if (!cleanUrl) {
      return 'Primary button URL must start with https:// or /.';
    }
  }
  return '';
}
