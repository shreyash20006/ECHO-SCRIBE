import { Component, type ErrorInfo, type ReactNode } from 'react';

interface RouteErrorBoundaryProps {
  resetKey?: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

function isChunkLoadError(error: Error): boolean {
  const msg = `${error.name} ${error.message}`;
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|MIME type/i.test(msg);
}

const CHUNK_RELOAD_KEY = 'echo-scribe-chunk-reload-at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function triggerChunkRecoveryReload(force = false): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (!force && Number.isFinite(last) && Date.now() - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    if (!force) return false;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('_echo_r', String(Date.now()));
  window.location.replace(url.toString());
  return true;
}

export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ECHO Route Error]', error, info.componentStack);
    if (typeof window !== 'undefined' && isChunkLoadError(error)) {
      triggerChunkRecoveryReload(false);
    }
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      triggerChunkRecoveryReload(true);
    }
  };

  private handleGoHome = () => {
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="min-h-[60vh] w-full flex items-center justify-center px-5 py-12 bg-[#0A0A0A] text-[#F5F5F0]"
      >
        <div className="max-w-lg w-full rounded-[20px] bg-[#171817] border border-[#343834] p-6 sm:p-8 flex flex-col gap-4 text-center">
          <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#B6F20D]">
            ECHO SCRIBE · RECOVERY
          </div>
          <h2 className="font-headline text-[24px] font-bold text-[#F5F5F0] m-0">
            Something failed to load.
          </h2>
          <p className="text-[13.5px] text-[#92978F] m-0 leading-relaxed">
            A page script encountered an error after navigation. Try reloading to fetch the latest version.
          </p>
          <pre className="text-left text-[11.5px] font-mono-code bg-[#0A0A0A] border border-[#343834] rounded-[12px] p-3 text-[#FCA5A5] whitespace-pre-wrap break-words m-0 max-h-40 overflow-auto">
            {error.message || String(error)}
          </pre>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="button"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="subtle-button"
            >
              Go Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
