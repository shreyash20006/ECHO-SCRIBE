export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB (matches Supabase profile-photos bucket)
export const PROFILE_PHOTO_ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

const EXTENSION_MIME_MAP = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const SENSITIVE_DIAGNOSTIC_KEYS = new Set([
  'access_token',
  'refresh_token',
  'token',
  'password',
  'signedurl',
  'signed_url',
  'authorization',
  'apikey',
  'email',
  'phone',
  'emergency_contact',
  'saved_addresses',
  'prn',
  'base64',
  'full_name',
]);

function getExtension(name) {
  const parts = String(name || '').toLowerCase().trim().split('.');
  return parts.length > 1 ? parts.pop() || '' : '';
}

function cleanNullable(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeProfilePhotoMime(rawMime, fileName) {
  const mime = String(rawMime || '').toLowerCase().trim();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (PROFILE_PHOTO_ALLOWED_MIMES.includes(mime)) return mime;
  const ext = getExtension(fileName);
  return EXTENSION_MIME_MAP[ext] || mime;
}

export function formatPhotoBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateProfilePhotoFile(file) {
  if (!file || typeof file.name !== 'string') {
    return { valid: false, mime: '', error: 'Please select a valid image file.' };
  }

  const ext = getExtension(file.name);
  const extMime = EXTENSION_MIME_MAP[ext];
  const rawMime = String(file.type || '').toLowerCase().trim();
  const normalizedRawMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const resolvedMime = normalizeProfilePhotoMime(rawMime, file.name);

  if (!PROFILE_PHOTO_ALLOWED_MIMES.includes(resolvedMime)) {
    return {
      valid: false,
      mime: resolvedMime,
      error: `Unsupported image "${file.name}". Allowed formats: JPG, JPEG, PNG, and WebP.`,
    };
  }

  if (extMime && normalizedRawMime && extMime !== normalizedRawMime) {
    return {
      valid: false,
      mime: resolvedMime,
      error: `"${file.name}" does not match its declared image format.`,
    };
  }

  if (!ext && !PROFILE_PHOTO_ALLOWED_MIMES.includes(normalizedRawMime)) {
    return {
      valid: false,
      mime: resolvedMime,
      error: 'Unsupported image format. Allowed formats: JPG, JPEG, PNG, and WebP.',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, mime: resolvedMime, error: 'Selected image file is empty.' };
  }

  if (file.size > PROFILE_PHOTO_MAX_BYTES) {
    return {
      valid: false,
      mime: resolvedMime,
      error: `Selected image (${formatPhotoBytes(file.size)}) exceeds the 5 MB limit.`,
    };
  }

  return { valid: true, mime: resolvedMime, error: null };
}

export function base64ToProfilePhotoFile({ base64, mimeType, fileName }) {
  if (!base64 || typeof base64 !== 'string') {
    return { file: null, error: 'Selected photo data could not be read.' };
  }

  const normalizedMime = normalizeProfilePhotoMime(mimeType, fileName);
  if (!PROFILE_PHOTO_ALLOWED_MIMES.includes(normalizedMime)) {
    return { file: null, error: 'Unsupported image format. Allowed formats: JPG, JPEG, PNG, and WebP.' };
  }

  let bytes;
  try {
    if (typeof atob === 'function') {
      const binary = atob(base64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
    }
  } catch {
    return { file: null, error: 'Selected photo could not be decoded.' };
  }

  const ext = normalizedMime === 'image/png' ? 'png' : normalizedMime === 'image/webp' ? 'webp' : 'jpg';
  const safeName = fileName && String(fileName).trim() ? String(fileName).trim() : `profile-photo.${ext}`;
  const file = new File([bytes], safeName, { type: normalizedMime, lastModified: Date.now() });
  const check = validateProfilePhotoFile(file);
  if (!check.valid) {
    return { file: null, error: check.error || 'Invalid image selected.' };
  }
  return { file, error: null };
}

export function buildProfilePhotoPath(userId, fileName) {
  const safeUid = String(userId || '').trim();
  const safeName = String(fileName || 'profile-photo.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${safeUid}/${uuid}-${safeName}`;
}

export function formatSavedAddressesText(value) {
  if (Array.isArray(value)) {
    return value.map(x => String(x || '').trim()).filter(Boolean).join('\n');
  }
  return String(value || '');
}

export function parseSavedAddressesText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

export function validateProfileFormInput({ profile, details, savedAddressesText }) {
  const fullName = String(profile?.full_name || '').trim();
  if (!fullName) {
    return 'Please enter your full name before saving.';
  }
  if (fullName.length > 120) {
    return 'Full name must be 120 characters or fewer.';
  }

  const phone = String(profile?.phone || '').trim();
  if (phone.length > 24) {
    return 'Mobile number must be 24 characters or fewer.';
  }

  const dob = cleanNullable(details?.date_of_birth);
  if (dob) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
      return 'Date of birth must use YYYY-MM-DD format.';
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (dob > todayIso) {
      return 'Date of birth cannot be in the future.';
    }
  }

  const addresses = parseSavedAddressesText(savedAddressesText);
  if (addresses.length > 10) {
    return 'You can save up to 10 delivery addresses.';
  }
  if (addresses.some(address => address.length > 300)) {
    return 'Each saved delivery address must be 300 characters or fewer.';
  }

  const maxChecks = [
    ['Gender', details?.gender, 40],
    ['College / institution', details?.institution_name, 180],
    ['Branch / department', details?.student_branch, 120],
    ['Current year / semester', details?.study_term, 80],
    ['PRN / roll number', details?.prn, 80],
    ['Campus name', details?.campus_name, 160],
    ['Hostel / building', details?.hostel_building, 160],
    ['Pickup location', details?.pickup_location, 240],
    ['City', details?.city, 120],
    ['Emergency contact', details?.emergency_contact, 40],
    ['Vehicle type', details?.vehicle_type, 100],
    ['Availability schedule', details?.availability_schedule, 300],
    ['Handwriting type', details?.writer_handwriting_type, 120],
    ['Preferred work categories', details?.writer_preferred_categories, 300],
  ];

  for (const [label, rawValue, limit] of maxChecks) {
    const trimmed = String(rawValue || '').trim();
    if (trimmed.length > limit) {
      return `${label} must be ${limit} characters or fewer.`;
    }
  }

  return null;
}

export function buildProfileSavePayloads({
  userId,
  profile,
  details,
  savedAddressesText,
  avatarPath,
  nowIso = new Date().toISOString(),
}) {
  const fullName = String(profile?.full_name || '').trim();
  const phone = String(profile?.phone || '').trim();
  const studentCourse = cleanNullable(details?.student_course);
  const transportMode = cleanNullable(details?.transport_mode);

  const coreProfilePayload = {
    id: userId,
    full_name: fullName,
    phone,
    avatar_path: avatarPath ? String(avatarPath) : null,
    updated_at: nowIso,
  };

  const detailsPayload = {
    user_id: userId,
    date_of_birth: cleanNullable(details?.date_of_birth),
    gender: cleanNullable(details?.gender),
    institution_name: cleanNullable(details?.institution_name),
    student_course: studentCourse,
    student_branch: studentCourse === 'B.Tech' ? cleanNullable(details?.student_branch) : null,
    study_term: cleanNullable(details?.study_term),
    prn: cleanNullable(details?.prn),
    campus_name: cleanNullable(details?.campus_name),
    hostel_building: cleanNullable(details?.hostel_building),
    pickup_location: cleanNullable(details?.pickup_location),
    saved_addresses: parseSavedAddressesText(savedAddressesText),
    city: cleanNullable(details?.city),
    emergency_contact: cleanNullable(details?.emergency_contact),
    transport_mode: transportMode,
    vehicle_type: transportMode === 'Own vehicle' ? cleanNullable(details?.vehicle_type) : null,
    availability_schedule: cleanNullable(details?.availability_schedule),
    writer_handwriting_type: cleanNullable(details?.writer_handwriting_type),
    writer_preferred_categories: cleanNullable(details?.writer_preferred_categories),
    writer_accepts_rush: Boolean(details?.writer_accepts_rush),
    writer_diagram_capability: Boolean(details?.writer_diagram_capability),
    updated_at: nowIso,
  };

  return { coreProfilePayload, detailsPayload };
}

export function redactProfileDiagnostics(input) {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return `[array:${input.length}]`;
  }
  if (typeof input !== 'object') {
    return input;
  }
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_DIAGNOSTIC_KEYS.has(lower)) {
      output[key] = value ? '[redacted]' : null;
    } else if (typeof value === 'object' && value !== null) {
      output[key] = redactProfileDiagnostics(value);
    } else {
      output[key] = value;
    }
  }
  return output;
}

export function logProfileDevDiagnostic(event, details = {}) {
  try {
    if (!import.meta?.env?.DEV) return;
    console.info(`[ECHO Profile] ${event}`, redactProfileDiagnostics(details));
  } catch {
    // Never let dev logging interfere with UI actions.
  }
}
