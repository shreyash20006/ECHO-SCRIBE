import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Maximize2, Minimize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { formatBytes, formatFileTypeLabel, isImageFile, isPdfFile } from '../lib/referenceUpload';
import { registerBackOverlayHandler } from '../lib/nativeBridge';

export type PreviewFileItem = {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
  onRefreshUrl?: () => Promise<string | null>;
};

export function FilePreviewModal({
  file,
  onClose,
}: {
  file: PreviewFileItem | null;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [fitToScreen, setFitToScreen] = useState(true);
  const [pdfPage, setPdfPage] = useState(1);
  const [activeUrl, setActiveUrl] = useState(file?.url || '');
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setActiveUrl(file?.url || '');
    setZoom(1);
    setFitToScreen(true);
    setPdfPage(1);
    setLoadFailed(false);
  }, [file]);

  useEffect(() => {
    if (!file) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const unregisterBack = registerBackOverlayHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      unregisterBack();
    };
  }, [file, onClose]);

  if (!file) return null;

  const pdf = isPdfFile(file.mime, file.name);
  const image = isImageFile(file.mime, file.name);

  const refreshSignedUrl = async () => {
    if (!file.onRefreshUrl || refreshing) return;
    setRefreshing(true);
    setLoadFailed(false);
    try {
      const next = await file.onRefreshUrl();
      if (next) setActiveUrl(next);
      else setLoadFailed(true);
    } catch {
      setLoadFailed(true);
    } finally {
      setRefreshing(false);
    }
  };

  const pdfViewerUrl = activeUrl
    ? `${activeUrl.split('#')[0]}#page=${pdfPage}&view=FitH`
    : '';

  return (
    <div className="preview-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Preview ${file.name}`}>
      <div className="preview-modal-shell">
        <header className="preview-modal-header">
          <div className="preview-modal-title">
            <span className="pill">{formatFileTypeLabel(file.mime, file.name)}</span>
            <div>
              <strong>{file.name}</strong>
              <small>{formatBytes(file.size)}</small>
            </div>
          </div>

          <div className="preview-modal-controls">
            {image && (
              <>
                <button
                  type="button"
                  className="subtle-button"
                  aria-label="Zoom out"
                  onClick={() => {
                    setFitToScreen(false);
                    setZoom(z => Math.max(0.25, Number((z - 0.25).toFixed(2))));
                  }}
                >
                  <ZoomOut size={16} />
                </button>
                <span className="preview-zoom-readout">{fitToScreen ? 'Fit' : `${Math.round(zoom * 100)}%`}</span>
                <button
                  type="button"
                  className="subtle-button"
                  aria-label="Zoom in"
                  onClick={() => {
                    setFitToScreen(false);
                    setZoom(z => Math.min(4, Number((z + 0.25).toFixed(2))));
                  }}
                >
                  <ZoomIn size={16} />
                </button>
                <button
                  type="button"
                  className={`subtle-button${fitToScreen ? ' active-control' : ''}`}
                  onClick={() => {
                    setFitToScreen(v => !v);
                    setZoom(1);
                  }}
                >
                  <Maximize2 size={15} /> Fit screen
                </button>
              </>
            )}

            {pdf && (
              <>
                <button
                  type="button"
                  className="subtle-button"
                  aria-label="Previous PDF page"
                  disabled={pdfPage <= 1}
                  onClick={() => setPdfPage(p => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={16} /> Prev
                </button>
                <label className="preview-page-jump">
                  <span>Page</span>
                  <input
                    type="number"
                    min={1}
                    aria-label="PDF page number"
                    value={pdfPage}
                    onChange={e => setPdfPage(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <button
                  type="button"
                  className="subtle-button"
                  aria-label="Next PDF page"
                  onClick={() => setPdfPage(p => p + 1)}
                >
                  Next <ChevronRight size={16} />
                </button>
              </>
            )}

            {activeUrl && (
              <a className="subtle-button" href={activeUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={15} /> Open
              </a>
            )}

            {file.onRefreshUrl && (
              <button type="button" className="subtle-button" disabled={refreshing} onClick={() => void refreshSignedUrl()}>
                <RotateCcw size={15} /> {refreshing ? 'Refreshing…' : 'Refresh URL'}
              </button>
            )}

            <button type="button" className="subtle-button" onClick={onClose} aria-label="Minimize preview">
              <Minimize2 size={16} /> Minimize
            </button>
            <button type="button" className="button button-small" onClick={onClose} aria-label="Close preview">
              <X size={16} /> Close
            </button>
          </div>
        </header>

        <div className="preview-modal-body">
          {loadFailed || !activeUrl ? (
            <div className="preview-fallback">
              <p>Preview URL is unavailable or expired.</p>
              {file.onRefreshUrl && (
                <button type="button" className="button button-small" disabled={refreshing} onClick={() => void refreshSignedUrl()}>
                  <RotateCcw size={15} /> {refreshing ? 'Refreshing…' : 'Reload secure preview'}
                </button>
              )}
            </div>
          ) : image ? (
            <div className={`preview-image-stage${fitToScreen ? ' fit' : ' zoomed'}`}>
              <img
                src={activeUrl}
                alt={file.name}
                style={fitToScreen ? undefined : { width: `${Math.round(zoom * 100)}%`, maxWidth: 'none', maxHeight: 'none' }}
                onError={() => {
                  if (file.onRefreshUrl) void refreshSignedUrl();
                  else setLoadFailed(true);
                }}
              />
            </div>
          ) : pdf ? (
            <iframe
              key={pdfViewerUrl}
              className="preview-pdf-frame"
              title={`PDF preview ${file.name}`}
              src={pdfViewerUrl}
            />
          ) : (
            <div className="preview-fallback">
              <p>Inline preview is not available for this file format.</p>
              <a className="button button-small" href={activeUrl} target="_blank" rel="noreferrer">
                Open file <ExternalLink size={15} />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
