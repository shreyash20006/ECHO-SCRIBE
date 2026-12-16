export const PROFILE_PHOTO_MAX_BYTES: number;
export const PROFILE_PHOTO_ALLOWED_MIMES: string[];

export function normalizeProfilePhotoMime(rawMime: string | undefined, fileName: string | undefined): string;
export function formatPhotoBytes(bytes: number): string;
export function validateProfilePhotoFile(file: File | null | undefined): {
  valid: boolean;
  mime: string;
  error: string | null;
};
export function base64ToProfilePhotoFile(params: {
  base64?: string;
  mimeType?: string;
  fileName?: string;
}): {
  file: File | null;
  error: string | null;
};
export function buildProfilePhotoPath(userId: string, fileName: string): string;
export function formatSavedAddressesText(value: unknown): string;
export function parseSavedAddressesText(text: string): string[];
export function validateProfileFormInput(params: {
  profile: Record<string, any>;
  details: Record<string, any>;
  savedAddressesText: string;
}): string | null;
export function buildProfileSavePayloads(params: {
  userId: string;
  profile: Record<string, any>;
  details: Record<string, any>;
  savedAddressesText: string;
  avatarPath: string | null;
  nowIso?: string;
}): {
  coreProfilePayload: Record<string, any>;
  detailsPayload: Record<string, any>;
};
export function redactProfileDiagnostics<T>(input: T): T;
export function logProfileDevDiagnostic(event: string, details?: Record<string, unknown>): void;
