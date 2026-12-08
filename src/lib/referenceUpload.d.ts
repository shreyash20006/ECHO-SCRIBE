export const DEFAULT_MAX_FILE_BYTES: number;
export const DEFAULT_MAX_FILES: number;
export const TUS_THRESHOLD_BYTES: number;
export const TUS_CHUNK_BYTES: number;
export const ALLOWED_REFERENCE_MIME_TYPES: string[];

export type UploadConfig = {
  maxFileBytes?: number;
  maxFiles?: number;
  allowedMimeTypes?: string[];
};

export type UploadProgress = {
  loaded: number;
  total: number;
  percent: number;
};

export function getFileExtension(name: string): string;
export function resolveReferenceMime(file: Pick<File, 'name' | 'type'>): string;
export function validateReferenceFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
  config?: UploadConfig,
): { valid: boolean; mime: string; error: string | null };
export function fileSignature(file: Pick<File, 'name' | 'size' | 'lastModified'>): string;
export function formatBytes(bytes: number): string;
export function formatFileTypeLabel(mime: string, name: string): string;
export function isPdfFile(mime: string, name: string): boolean;
export function isImageFile(mime: string, name: string): boolean;
export function shouldUseResumableUpload(byteSize: number): boolean;
export function buildStorageObjectPath(userId: string, fileName: string): string;
export function buildTusMetadata(bucketName: string, objectName: string, contentType: string): string;
export function generateImageThumbnail(file: File, maxDimension?: number): Promise<string | null>;

export function uploadReferenceFile(params: {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  bucket?: string;
  objectPath: string;
  file: File;
  contentType: string;
  existingTusUrl?: string | null;
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgress) => void;
  onTusUrl?: (url: string) => void;
}): Promise<{ objectPath: string; tusUrl: string | null }>;
