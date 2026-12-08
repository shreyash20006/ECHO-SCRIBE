export const DEFAULT_MAX_FILE_BYTES = 26214400; // 25 MB
export const DEFAULT_MAX_FILES = 10;
export const TUS_THRESHOLD_BYTES = 6 * 1024 * 1024; // 6 MB
export const TUS_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MB

export const ALLOWED_REFERENCE_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];

const EXTENSION_MIME_MAP = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function getFileExtension(name) {
  const parts = String(name || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

export function resolveReferenceMime(file) {
  const raw = String(file?.type || '').toLowerCase().trim();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_REFERENCE_MIME_TYPES.includes(raw)) return raw;
  const ext = getFileExtension(file?.name);
  return EXTENSION_MIME_MAP[ext] || raw;
}

export function validateReferenceFile(file, config = {}) {
  const maxBytes = Number(config.maxFileBytes || DEFAULT_MAX_FILE_BYTES);
  const allowedMimes = Array.isArray(config.allowedMimeTypes) && config.allowedMimeTypes.length
    ? config.allowedMimeTypes
    : ALLOWED_REFERENCE_MIME_TYPES;

  if (!file || typeof file.name !== 'string') {
    return { valid: false, mime: '', error: 'Invalid file selected.' };
  }
  const ext = getFileExtension(file.name);
  const expectedMimeForExt = EXTENSION_MIME_MAP[ext];
  if (!expectedMimeForExt) {
    return { valid: false, mime: '', error: `Unsupported file "${file.name}". Allowed: PDF, JPG, JPEG, PNG, WEBP.` };
  }
  const resolvedMime = resolveReferenceMime(file);
  if (!allowedMimes.includes(resolvedMime) || (file.type && resolvedMime !== expectedMimeForExt)) {
    return { valid: false, mime: resolvedMime, error: `File "${file.name}" does not match an allowed PDF or image format.` };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, mime: resolvedMime, error: `File "${file.name}" is empty.` };
  }
  if (file.size > maxBytes) {
    return {
      valid: false,
      mime: resolvedMime,
      error: `"${file.name}" (${formatBytes(file.size)}) exceeds the ${formatBytes(maxBytes)} limit.`,
    };
  }
  return { valid: true, mime: resolvedMime, error: null };
}

export function fileSignature(file) {
  return `${file.name}::${file.size}::${file.lastModified || 0}`;
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatFileTypeLabel(mime, name) {
  const m = String(mime || '').toLowerCase();
  if (m === 'application/pdf' || getFileExtension(name) === 'pdf') return 'PDF Document';
  if (m === 'image/jpeg' || ['jpg', 'jpeg'].includes(getFileExtension(name))) return 'JPEG Image';
  if (m === 'image/png' || getFileExtension(name) === 'png') return 'PNG Image';
  if (m === 'image/webp' || getFileExtension(name) === 'webp') return 'WebP Image';
  return m || 'Document';
}

export function isPdfFile(mime, name) {
  return String(mime || '').toLowerCase() === 'application/pdf' || getFileExtension(name) === 'pdf';
}

export function isImageFile(mime, name) {
  const m = String(mime || '').toLowerCase();
  return m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp'].includes(getFileExtension(name));
}

export function shouldUseResumableUpload(byteSize) {
  return Number(byteSize) > TUS_THRESHOLD_BYTES;
}

export function buildStorageObjectPath(userId, fileName) {
  const safeName = String(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${userId}/${uuid}-${safeName}`;
}

function encodeBase64Utf8(value) {
  const bytes = new TextEncoder().encode(String(value));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function buildTusMetadata(bucketName, objectName, contentType) {
  const pairs = [
    ['bucketName', bucketName],
    ['objectName', objectName],
    ['contentType', contentType || 'application/octet-stream'],
    ['cacheControl', '3600'],
  ];
  return pairs.map(([k, v]) => `${k} ${encodeBase64Utf8(v)}`).join(',');
}

export async function generateImageThumbnail(file, maxDimension = 420) {
  if (typeof document === 'undefined' || !isImageFile(file?.type, file?.name)) return null;
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Image load failed'));
        image.src = objectUrl;
      });
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) return null;
      if (width <= maxDimension && height <= maxDimension) {
        return URL.createObjectURL(file);
      }
      const scale = Math.min(maxDimension / width, maxDimension / height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.78));
      return blob ? URL.createObjectURL(blob) : null;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

export function uploadDirectWithProgress({
  supabaseUrl,
  anonKey,
  accessToken,
  bucket,
  objectPath,
  file,
  contentType,
  signal,
  onProgress,
}) {
  return new Promise((resolve, reject) => {
    const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
    const url = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', anonKey);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Content-Type', contentType || file.type || 'application/octet-stream');

    const abortHandler = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        reject(new Error('Upload cancelled'));
        return;
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    xhr.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
      onProgress?.({ loaded: event.loaded, total: event.total, percent: pct });
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', abortHandler);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.({ loaded: file.size, total: file.size, percent: 100 });
        resolve({ objectPath, tusUrl: null });
      } else {
        let errMessage = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.message || parsed?.error) errMessage = String(parsed.message || parsed.error);
        } catch {
          /* ignore */
        }
        reject(new Error(errMessage));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new Error('Network error while uploading file. Please retry.'));
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new Error('Upload cancelled'));
    };

    xhr.send(file);
  });
}

async function queryTusOffset(tusUrl, accessToken, anonKey) {
  const res = await fetch(tusUrl, {
    method: 'HEAD',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Tus-Resumable': '1.0.0',
    },
  });
  if (!res.ok) return null;
  const offset = Number(res.headers.get('Upload-Offset'));
  return Number.isFinite(offset) && offset >= 0 ? offset : null;
}

async function createTusUpload({ supabaseUrl, anonKey, accessToken, bucket, objectPath, file, contentType }) {
  const endpoint = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/upload/resumable`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size),
      'Upload-Metadata': buildTusMetadata(bucket, objectPath, contentType),
    },
  });
  if (!res.ok) return null;
  const location = res.headers.get('Location');
  if (!location) return null;
  return location.startsWith('http') ? location : new URL(location, supabaseUrl).toString();
}

function sendTusChunk({ tusUrl, accessToken, anonKey, chunk, offset, totalSize, signal, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PATCH', tusUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', anonKey);
    xhr.setRequestHeader('Tus-Resumable', '1.0.0');
    xhr.setRequestHeader('Upload-Offset', String(offset));
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');

    const abortHandler = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        reject(new Error('Upload cancelled'));
        return;
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    xhr.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      const loaded = Math.min(totalSize, offset + event.loaded);
      const pct = Math.min(99, Math.round((loaded / totalSize) * 100));
      onProgress?.({ loaded, total: totalSize, percent: pct });
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', abortHandler);
      if (xhr.status >= 200 && xhr.status < 300) {
        const nextOffset = Number(xhr.getResponseHeader('Upload-Offset'));
        resolve(Number.isFinite(nextOffset) ? nextOffset : offset + chunk.size);
      } else {
        reject(new Error(`Resumable upload chunk failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new Error('Network interruption during upload. Click Retry to resume.'));
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new Error('Upload cancelled'));
    };

    xhr.send(chunk);
  });
}

export async function uploadReferenceFile({
  supabaseUrl,
  anonKey,
  accessToken,
  bucket = 'order-references',
  objectPath,
  file,
  contentType,
  existingTusUrl = null,
  signal,
  onProgress,
  onTusUrl,
}) {
  if (!shouldUseResumableUpload(file.size)) {
    return uploadDirectWithProgress({
      supabaseUrl,
      anonKey,
      accessToken,
      bucket,
      objectPath,
      file,
      contentType,
      signal,
      onProgress,
    });
  }

  let tusUrl = existingTusUrl;
  let offset = 0;

  if (tusUrl) {
    const resumedOffset = await queryTusOffset(tusUrl, accessToken, anonKey).catch(() => null);
    if (resumedOffset === null) {
      tusUrl = null;
    } else {
      offset = resumedOffset;
    }
  }

  if (!tusUrl) {
    tusUrl = await createTusUpload({ supabaseUrl, anonKey, accessToken, bucket, objectPath, file, contentType }).catch(() => null);
    if (!tusUrl) {
      return uploadDirectWithProgress({
        supabaseUrl,
        anonKey,
        accessToken,
        bucket,
        objectPath,
        file,
        contentType,
        signal,
        onProgress,
      });
    }
    onTusUrl?.(tusUrl);
  }

  while (offset < file.size) {
    if (signal?.aborted) throw new Error('Upload cancelled');
    const nextEnd = Math.min(file.size, offset + TUS_CHUNK_BYTES);
    const chunk = file.slice(offset, nextEnd);
    offset = await sendTusChunk({
      tusUrl,
      accessToken,
      anonKey,
      chunk,
      offset,
      totalSize: file.size,
      signal,
      onProgress,
    });
  }

  onProgress?.({ loaded: file.size, total: file.size, percent: 100 });
  return { objectPath, tusUrl };
}
