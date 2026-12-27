import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Maximize2, RefreshCw, Replace, RotateCcw, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { EchoCloudDropzone, type EchoCloudPhase, type EchoCloudTokenSignal } from './EchoCloudDropzone';
import {
  ALLOWED_REFERENCE_MIME_TYPES,
  buildStorageObjectPath,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_FILES,
  fileSignature,
  formatBytes,
  formatFileTypeLabel,
  generateImageThumbnail,
  isImageFile,
  isPdfFile,
  uploadReferenceFile,
  validateReferenceFile,
} from '../lib/referenceUpload';
import { FilePreviewModal, type PreviewFileItem } from './FilePreviewModal';

export type UploadedReferenceItem = {
  id: string;
  signature: string;
  file: File;
  name: string;
  mime: string;
  size: number;
  status: 'uploading' | 'processing' | 'completed' | 'failed';
  progress: number;
  loadedBytes: number;
  objectPath: string;
  tusUrl: string | null;
  localPreviewUrl: string;
  thumbnailUrl: string | null;
  signedUrl: string;
  error: string;
};

type UploadConfig = {
  maxFileBytes: number;
  maxFiles: number;
  allowedMimeTypes: string[];
};

const MAX_CONCURRENT_UPLOADS = 2;

export function StudentReferenceUploader({
  userId,
  items,
  onChange,
  onUploadBusyChange,
}: {
  userId: string;
  items: UploadedReferenceItem[];
  onChange: React.Dispatch<React.SetStateAction<UploadedReferenceItem[]>>;
  onUploadBusyChange?: (busy: boolean) => void;
}) {
  const [config, setConfig] = useState<UploadConfig>({
    maxFileBytes: DEFAULT_MAX_FILE_BYTES,
    maxFiles: DEFAULT_MAX_FILES,
    allowedMimeTypes: ALLOWED_REFERENCE_MIME_TYPES,
  });
  const [dragActive, setDragActive] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [previewTarget, setPreviewTarget] = useState<PreviewFileItem | null>(null);
  const [tokenSignal, setTokenSignal] = useState<EchoCloudTokenSignal | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetId = useRef<string | null>(null);
  const controllers = useRef<Map<string, AbortController>>(new Map());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    const uploading = items.some(item => item.status === 'uploading' || item.status === 'processing');
    onUploadBusyChange?.(uploading);
  }, [items, onUploadBusyChange]);

  useEffect(() => {
    if (!supabase) return;
    supabase.rpc('get_reference_upload_config').then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) return;
      setConfig({
        maxFileBytes: Number(row.max_file_bytes) || DEFAULT_MAX_FILE_BYTES,
        maxFiles: Number(row.max_files) || DEFAULT_MAX_FILES,
        allowedMimeTypes: Array.isArray(row.allowed_mime_types) && row.allowed_mime_types.length
          ? row.allowed_mime_types
          : ALLOWED_REFERENCE_MIME_TYPES,
      });
    });
  }, []);

  const refreshSignedUrl = useCallback(async (itemId: string, objectPath: string): Promise<string | null> => {
    if (!supabase || !objectPath) return null;
    const { data, error } = await supabase.storage.from('order-references').createSignedUrl(objectPath, 3600);
    if (error || !data?.signedUrl) return null;
    onChange(prev => prev.map(x => (x.id === itemId ? { ...x, signedUrl: data.signedUrl } : x)));
    return data.signedUrl;
  }, [onChange]);

  const startSingleUpload = useCallback(async (item: UploadedReferenceItem) => {
    if (!supabase) {
      onChange(prev => prev.map(x => (x.id === item.id ? { ...x, status: 'failed', error: 'Storage is unavailable.' } : x)));
      return;
    }
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
    const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!supabaseUrl || !anonKey || !accessToken) {
      onChange(prev => prev.map(x => (x.id === item.id ? { ...x, status: 'failed', error: 'Session expired. Sign in again and retry.' } : x)));
      return;
    }

    const controller = new AbortController();
    controllers.current.set(item.id, controller);
    const extLabel = (item.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
    setTokenSignal({ id: `${item.id}-in-${Date.now()}`, ext: extLabel, dir: 'in' });

    try {
      onChange(prev =>
        prev.map(x =>
          x.id === item.id ? { ...x, status: 'uploading', error: '', progress: Math.max(x.progress, 1) } : x,
        ),
      );

      await uploadReferenceFile({
        supabaseUrl,
        anonKey,
        accessToken,
        bucket: 'order-references',
        objectPath: item.objectPath,
        file: item.file,
        contentType: item.mime,
        existingTusUrl: item.tusUrl,
        signal: controller.signal,
        onTusUrl: tusUrl => {
          onChange(prev => prev.map(x => (x.id === item.id ? { ...x, tusUrl } : x)));
        },
        onProgress: ({ loaded, percent }) => {
          onChange(prev =>
            prev.map(x =>
              x.id === item.id
                ? {
                    ...x,
                    status: percent >= 100 ? 'processing' : 'uploading',
                    loadedBytes: loaded,
                    progress: percent,
                  }
                : x,
            ),
          );
        },
      });

      onChange(prev => prev.map(x => (x.id === item.id ? { ...x, status: 'processing', progress: 100, loadedBytes: item.size } : x)));

      const signedRes = await supabase.storage.from('order-references').createSignedUrl(item.objectPath, 3600);
      const signedUrl = signedRes.data?.signedUrl || '';

      onChange(prev =>
        prev.map(x =>
          x.id === item.id
            ? { ...x, status: 'completed', progress: 100, loadedBytes: item.size, signedUrl, error: '' }
            : x,
        ),
      );
      setBannerSuccess(`Uploaded "${item.name}" (${formatBytes(item.size)}). Ready for submission.`);
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Upload failed. Please retry.';
      setTokenSignal({ id: `${item.id}-eject-${Date.now()}`, ext: extLabel, dir: 'eject' });
      onChange(prev => prev.map(x => (x.id === item.id ? { ...x, status: 'failed', error: msg } : x)));
    } finally {
      controllers.current.delete(item.id);
    }
  }, [onChange]);

  const enqueueFiles = useCallback(async (selectedFiles: File[], replaceId: string | null = null) => {
    setBannerError('');
    setBannerSuccess('');
    if (!selectedFiles.length) return;

    const existing = itemsRef.current;
    if (!replaceId && existing.length + selectedFiles.length > config.maxFiles) {
      setBannerError(`Maximum ${config.maxFiles} reference files allowed per order.`);
      return;
    }

    const errors: string[] = [];
    const newItems: UploadedReferenceItem[] = [];

    for (const file of selectedFiles) {
      const check = validateReferenceFile(file, config);
      if (!check.valid) {
        errors.push(check.error || 'Unsupported file.');
        continue;
      }
      const sig = fileSignature(file);
      if (!replaceId && existing.some(x => x.signature === sig)) {
        errors.push(`"${file.name}" is already added.`);
        continue;
      }

      const id = crypto.randomUUID();
      const objectPath = buildStorageObjectPath(userId, file.name);
      const localPreviewUrl = URL.createObjectURL(file);
      const thumbnailUrl = isImageFile(check.mime, file.name) ? await generateImageThumbnail(file) : null;

      newItems.push({
        id,
        signature: sig,
        file,
        name: file.name,
        mime: check.mime,
        size: file.size,
        status: 'uploading',
        progress: 0,
        loadedBytes: 0,
        objectPath,
        tusUrl: null,
        localPreviewUrl,
        thumbnailUrl,
        signedUrl: '',
        error: '',
      });
    }

    if (errors.length) setBannerError(errors.join(' '));
    if (!newItems.length) return;

    if (replaceId) {
      const target = existing.find(x => x.id === replaceId);
      if (target) {
        controllers.current.get(target.id)?.abort();
        if (target.localPreviewUrl) URL.revokeObjectURL(target.localPreviewUrl);
        if (target.thumbnailUrl && target.thumbnailUrl !== target.localPreviewUrl) URL.revokeObjectURL(target.thumbnailUrl);
        if (target.status === 'completed' && supabase && target.objectPath) {
          void supabase.storage.from('order-references').remove([target.objectPath]);
        }
      }
      const replacement = newItems[0];
      onChange(prev => prev.map(x => (x.id === replaceId ? replacement : x)));
      void startSingleUpload(replacement);
      return;
    }

    onChange(prev => [...prev, ...newItems]);

    // Bounded concurrency (2 parallel direct/resumable uploads)
    let cursor = 0;
    const worker = async () => {
      while (cursor < newItems.length) {
        const current = newItems[cursor];
        cursor += 1;
        await startSingleUpload(current);
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_UPLOADS, newItems.length) }, () => worker()));
  }, [config, userId, onChange, startSingleUpload]);

  const removeItem = async (item: UploadedReferenceItem) => {
    controllers.current.get(item.id)?.abort();
    if (item.localPreviewUrl) URL.revokeObjectURL(item.localPreviewUrl);
    if (item.thumbnailUrl && item.thumbnailUrl !== item.localPreviewUrl) URL.revokeObjectURL(item.thumbnailUrl);
    onChange(prev => prev.filter(x => x.id !== item.id));
    if (supabase && item.objectPath && item.status === 'completed') {
      await supabase.storage.from('order-references').remove([item.objectPath]);
    }
  };

  const openPreview = (item: UploadedReferenceItem) => {
    const url = item.signedUrl || item.localPreviewUrl;
    setPreviewTarget({
      id: item.id,
      name: item.name,
      mime: item.mime,
      size: item.size,
      url,
      onRefreshUrl: item.status === 'completed' ? () => refreshSignedUrl(item.id, item.objectPath) : undefined,
    });
  };

  const cloudMetrics = useMemo(() => {
    if (!items.length) return { phase: 'idle' as EchoCloudPhase, progress: 0, text: '' };
    const failedCount = items.filter(x => x.status === 'failed').length;
    const uploadingCount = items.filter(x => x.status === 'uploading' || x.status === 'processing').length;
    const completedCount = items.filter(x => x.status === 'completed').length;
    const avg = items.reduce((sum, x) => sum + (x.status === 'completed' ? 100 : x.progress), 0) / items.length;
    if (failedCount > 0 && uploadingCount === 0) {
      return {
        phase: 'error' as EchoCloudPhase,
        progress: Math.max(15, Math.round(avg)),
        text: `${failedCount} file${failedCount > 1 ? 's' : ''} failed — click Retry below.`,
      };
    }
    if (uploadingCount > 0) {
      return {
        phase: 'uploading' as EchoCloudPhase,
        progress: Math.round(avg),
        text: `${Math.round(avg)}% · Uploading ${completedCount + 1} of ${items.length} file${items.length > 1 ? 's' : ''}`,
      };
    }
    return {
      phase: 'done' as EchoCloudPhase,
      progress: 100,
      text: `100% · ${completedCount} file${completedCount > 1 ? 's' : ''} ready for submission`,
    };
  }, [items]);

  return (
    <div className="uploader-root">
      <EchoCloudDropzone
        phase={cloudMetrics.phase}
        progress={cloudMetrics.progress}
        statusText={cloudMetrics.text}
        dragActive={dragActive}
        maxFileBytesLabel={formatBytes(config.maxFileBytes)}
        maxFiles={config.maxFiles}
        tokenSignal={tokenSignal}
        onBrowse={() => fileInputRef.current?.click()}
        onDragOver={e => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={e => {
          e.preventDefault();
          setDragActive(false);
          void enqueueFiles(Array.from(e.dataTransfer.files || []));
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          onChange={e => {
            void enqueueFiles(Array.from(e.target.files || []));
            e.target.value = '';
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          style={{ display: 'none' }}
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          onChange={e => {
            const file = e.target.files?.[0];
            const targetId = replaceTargetId.current;
            replaceTargetId.current = null;
            e.target.value = '';
            if (file && targetId) void enqueueFiles([file], targetId);
          }}
        />
      </EchoCloudDropzone>

      {bannerError && <div className="inline-message" role="alert">{bannerError}</div>}
      {bannerSuccess && <div className="inline-message" role="status">{bannerSuccess}</div>}

      {items.length > 0 && (
        <div className="upload-preview-grid">
          {items.map(item => {
            const pdf = isPdfFile(item.mime, item.name);
            const image = isImageFile(item.mime, item.name);
            const previewUrl = item.signedUrl || item.localPreviewUrl;
            const thumbSrc = item.thumbnailUrl || previewUrl;

            return (
              <article className="upload-preview-card" key={item.id}>
                <div className="upload-preview-media">
                  {image && thumbSrc ? (
                    <img src={thumbSrc} alt={item.name} />
                  ) : pdf && previewUrl && item.status === 'completed' ? (
                    <iframe title={`Embedded preview ${item.name}`} src={`${previewUrl}#toolbar=0&navpanes=0&view=FitH`} />
                  ) : (
                    <div className="upload-media-placeholder">
                      <FileText size={28} />
                      <span>{pdf ? 'PDF' : 'FILE'}</span>
                    </div>
                  )}
                  <span className={`upload-status-badge status-${item.status}`}>{item.status.toUpperCase()}</span>
                </div>

                <div className="upload-preview-meta">
                  <strong title={item.name}>{item.name}</strong>
                  <small>{formatFileTypeLabel(item.mime, item.name)} · {formatBytes(item.size)}</small>

                  {(item.status === 'uploading' || item.status === 'processing') && (
                    <div className="upload-progress-wrap" aria-live="polite">
                      <div className="upload-progress-bar">
                        <div style={{ width: `${item.progress}%` }} />
                      </div>
                      <small>
                        {item.status === 'processing'
                          ? 'Processing secure link… 100%'
                          : `${item.progress}% · ${formatBytes(item.loadedBytes)} / ${formatBytes(item.size)}`}
                      </small>
                    </div>
                  )}

                  {item.status === 'failed' && (
                    <div className="upload-error-text" role="alert">
                      {item.error}
                    </div>
                  )}
                </div>

                <div className="upload-preview-actions">
                  {item.status === 'failed' ? (
                    <button type="button" className="button button-small" onClick={() => void startSingleUpload(item)}>
                      <RotateCcw size={14} /> Retry
                    </button>
                  ) : (
                    <button type="button" className="subtle-button" disabled={!previewUrl} onClick={() => openPreview(item)}>
                      <Maximize2 size={14} /> Maximize
                    </button>
                  )}
                  <button
                    type="button"
                    className="subtle-button"
                    onClick={() => {
                      replaceTargetId.current = item.id;
                      replaceInputRef.current?.click();
                    }}
                  >
                    <Replace size={14} /> Replace
                  </button>
                  <button type="button" className="subtle-button" onClick={() => void removeItem(item)} aria-label={`Remove ${item.name}`}>
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <FilePreviewModal file={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}

export function OrderReferenceFilesList({
  files,
}: {
  files: { id: string; object_path: string; original_name: string; mime_type: string; byte_size: number }[];
}) {
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previewTarget, setPreviewTarget] = useState<PreviewFileItem | null>(null);

  const fetchSignedUrl = useCallback(async (fileId: string, objectPath: string): Promise<string | null> => {
    if (!supabase || !objectPath) return null;
    setLoadingMap(prev => ({ ...prev, [fileId]: true }));
    setErrors(prev => ({ ...prev, [fileId]: '' }));
    const { data, error } = await supabase.storage.from('order-references').createSignedUrl(objectPath, 3600);
    setLoadingMap(prev => ({ ...prev, [fileId]: false }));
    if (error || !data?.signedUrl) {
      setErrors(prev => ({ ...prev, [fileId]: error?.message || 'Unable to access private file.' }));
      return null;
    }
    setSignedUrls(prev => ({ ...prev, [fileId]: data.signedUrl }));
    return data.signedUrl;
  }, []);

  useEffect(() => {
    if (!files.length || !supabase) return;
    let active = true;
    void (async () => {
      const results = await Promise.all(
        files.map(async f => {
          const { data, error } = await supabase!.storage.from('order-references').createSignedUrl(f.object_path, 3600);
          return [f.id, data?.signedUrl || '', error?.message || ''] as const;
        }),
      );
      if (!active) return;
      const nextUrls: Record<string, string> = {};
      const nextErrs: Record<string, string> = {};
      results.forEach(([id, url, err]) => {
        if (url) nextUrls[id] = url;
        if (err) nextErrs[id] = err;
      });
      setSignedUrls(nextUrls);
      setErrors(nextErrs);
    })();
    return () => { active = false; };
  }, [files]);

  if (!files.length) return null;

  return (
    <div className="submitted-files-section">
      <b>Uploaded reference files ({files.length})</b>
      <div className="upload-preview-grid">
        {files.map(file => {
          const url = signedUrls[file.id] || '';
          const pdf = isPdfFile(file.mime_type, file.original_name);
          const image = isImageFile(file.mime_type, file.original_name);
          const err = errors[file.id];
          const loading = loadingMap[file.id];

          return (
            <article className="upload-preview-card" key={file.id}>
              <div className="upload-preview-media">
                {image && url ? (
                  <img
                    src={url}
                    alt={file.original_name}
                    onError={() => void fetchSignedUrl(file.id, file.object_path)}
                  />
                ) : pdf && url ? (
                  <iframe title={`PDF ${file.original_name}`} src={`${url}#toolbar=0&navpanes=0&view=FitH`} />
                ) : (
                  <div className="upload-media-placeholder">
                    <FileText size={28} />
                    <span>{pdf ? 'PDF' : 'FILE'}</span>
                  </div>
                )}
              </div>

              <div className="upload-preview-meta">
                <strong title={file.original_name}>{file.original_name}</strong>
                <small>{formatFileTypeLabel(file.mime_type, file.original_name)} · {formatBytes(file.byte_size)}</small>
                {err && <div className="upload-error-text">{err}</div>}
              </div>

              <div className="upload-preview-actions">
                <button
                  type="button"
                  className="subtle-button"
                  disabled={loading}
                  onClick={async () => {
                    const freshUrl = url || (await fetchSignedUrl(file.id, file.object_path));
                    if (!freshUrl) return;
                    setPreviewTarget({
                      id: file.id,
                      name: file.original_name,
                      mime: file.mime_type,
                      size: file.byte_size,
                      url: freshUrl,
                      onRefreshUrl: () => fetchSignedUrl(file.id, file.object_path),
                    });
                  }}
                >
                  <Maximize2 size={14} /> Maximize
                </button>
                <button
                  type="button"
                  className="subtle-button"
                  disabled={loading}
                  onClick={() => void fetchSignedUrl(file.id, file.object_path)}
                >
                  <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh URL'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <FilePreviewModal file={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}
