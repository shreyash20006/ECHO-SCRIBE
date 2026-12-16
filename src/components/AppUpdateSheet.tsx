import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { AlertTriangle, CheckCircle2, Download, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  checkForAndroidAppUpdate,
  cleanupStaleApkUpdates,
  completePlayStoreUpdate,
  downloadAndVerifyDirectApk,
  getAndroidInstallContext,
  installVerifiedDirectApk,
  isNativeAndroidUpdaterSupported,
  openDirectUnknownSourcesSettings,
  setManualAndroidUpdateCheckState,
  snoozeOptionalUpdate,
  startPlayStoreUpdate,
  subscribeAndroidUpdateEvents,
  subscribeManualAndroidUpdateCheck,
} from '../lib/appUpdate';
import { formatApkBytes, type AppInstallContext, type UpdateDecision } from '../lib/appUpdateCore.js';
import { registerBackOverlayHandler } from '../lib/nativeBridge';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';

type SheetPhase =
  | 'hidden'
  | 'prompt'
  | 'downloading'
  | 'verifying'
  | 'ready_to_install'
  | 'needs_permission'
  | 'installing'
  | 'cancelled'
  | 'error';

export function AppUpdateSheet() {
  const supported = isNativeAndroidUpdaterSupported();
  const [decision, setDecision] = useState<UpdateDecision | null>(null);
  const [installContext, setInstallContext] = useState<AppInstallContext | null>(null);
  const [phase, setPhase] = useState<SheetPhase>('hidden');
  const [percent, setPercent] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [errorText, setErrorText] = useState('');
  const [statusToast, setStatusToast] = useState('');
  const [playBanner, setPlayBanner] = useState<'none' | 'downloading' | 'downloaded'>('none');
  const [playPercent, setPlayPercent] = useState(0);

  const toastTimerRef = useRef<number | null>(null);
  const checkingRef = useRef(false);
  const decisionRef = useRef<UpdateDecision | null>(null);
  const phaseRef = useRef<SheetPhase>('hidden');
  decisionRef.current = decision;
  phaseRef.current = phase;

  const resetProgressState = useCallback((nextTotalBytes = 0) => {
    setPercent(0);
    setDownloadedBytes(0);
    setTotalBytes(nextTotalBytes);
  }, []);

  const showToast = useCallback((text: string) => {
    setStatusToast(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast('');
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  const triggerInstallVerifiedApk = useCallback(async (
    expectedVersionCode: number,
    sha256: string,
    releaseTrack?: 'stable' | 'internal',
  ) => {
    setPhase('installing');
    setErrorText('');
    try {
      const installRes = await installVerifiedDirectApk({ expectedVersionCode, sha256, releaseTrack });
      if (installRes.outcome === 'needs_permission') {
        setPhase('needs_permission');
        return;
      }
      if (installRes.outcome === 'cancelled') {
        void triggerNativeHaptic('warning');
        setErrorText('Android installation was cancelled before completion. Tap Retry update whenever you are ready.');
        setPhase('cancelled');
        return;
      }
      if (installRes.outcome === 'failed') {
        void triggerNativeHaptic('error');
        setErrorText('Android Package Installer could not install this update. Free up storage if needed and tap Retry update.');
        setPhase('error');
        return;
      }
      resetProgressState(0);
      setPhase('hidden');
    } catch (err) {
      void triggerNativeHaptic('error');
      setErrorText(err instanceof Error ? err.message : 'Could not open Android Package Installer. Tap Retry update to try again.');
      setPhase('error');
    }
  }, [resetProgressState]);

  const runCheck = useCallback(async (manual: boolean) => {
    if (!supported || checkingRef.current) return;
    checkingRef.current = true;
    if (manual) {
      setManualAndroidUpdateCheckState(true);
    }
    try {
      const result = await checkForAndroidAppUpdate({ ignoreSnooze: manual });
      if (result.installContext) {
        setInstallContext(result.installContext);
      }
      if (result.offline) {
        if (manual && result.errorMessage) {
          showToast(result.errorMessage);
        }
        return;
      }
      if (result.decision.kind === 'none' || result.decision.kind === 'snoozed') {
        if (manual) {
          if (result.errorMessage) {
            showToast(result.errorMessage);
          } else {
            const label = result.installContext
              ? `ECHO SCRIBE v${result.installContext.versionName} (build ${result.installContext.versionCode}) is up to date.`
              : 'ECHO SCRIBE is up to date.';
            showToast(label);
          }
        }
        return;
      }

      if (result.decision.kind === 'play_ready_to_complete') {
        setDecision(result.decision);
        setPlayBanner('downloaded');
        setPlayPercent(100);
        return;
      }

      setDecision(result.decision);
      setErrorText('');
      resetProgressState(
        result.decision.kind === 'direct_optional' || result.decision.kind === 'direct_mandatory'
          ? result.decision.fileSizeBytes || 0
          : 0,
      );
      setPhase('prompt');
    } finally {
      checkingRef.current = false;
      if (manual) {
        setManualAndroidUpdateCheckState(false);
      }
    }
  }, [supported, showToast, resetProgressState]);

  useEffect(() => {
    if (!supported) return;
    void cleanupStaleApkUpdates();
    void getAndroidInstallContext().then(ctx => {
      if (ctx) setInstallContext(ctx);
    });

    const startupTimer = window.setTimeout(() => {
      void runCheck(false);
    }, 1500);

    const unsubscribeEvents = subscribeAndroidUpdateEvents({
      onApkProgress: evt => {
        setDownloadedBytes(evt.bytesDownloaded || 0);
        setTotalBytes(evt.totalBytes || 0);
        setPercent(evt.percent || 0);
        if (evt.phase === 'verifying') {
          setPhase('verifying');
        } else if (evt.phase === 'downloading') {
          setPhase('downloading');
        }
      },
      onPlayProgress: evt => {
        if (evt.status === 'downloading' || evt.status === 'pending') {
          setPlayBanner('downloading');
          setPlayPercent(evt.percent || 0);
        } else if (evt.status === 'downloaded') {
          setPlayBanner('downloaded');
          setPlayPercent(100);
          setPhase('hidden');
          void triggerNativeHaptic('success');
        } else if (evt.status === 'installed') {
          setPlayBanner('none');
          setPlayPercent(0);
          setPhase('hidden');
        } else if (evt.status === 'failed') {
          setPlayBanner('none');
          setPlayPercent(0);
          setErrorText('Google Play could not finish downloading this update. Check your network connection and retry.');
          setPhase('error');
        } else if (evt.status === 'cancelled') {
          setPlayBanner('none');
          setPlayPercent(0);
        }
      },
      onPlayResult: evt => {
        if (evt.outcome === 'accepted') {
          if (evt.mode === 'flexible') {
            setPhase('hidden');
            setPlayBanner('downloading');
          }
          return;
        }
        if (evt.outcome === 'cancelled') {
          if (decisionRef.current?.kind === 'play_immediate') {
            setErrorText('This critical update is required to continue using ECHO SCRIBE.');
            setPhase('cancelled');
          } else {
            setPhase('hidden');
          }
          return;
        }
        if (evt.outcome === 'failed') {
          setPlayPercent(0);
          setErrorText('Google Play could not complete the update right now. Check your connection and tap Retry update.');
          setPhase('error');
        }
      },
      onPlayResumeRequired: () => {
        void startPlayStoreUpdate('immediate').catch(() => {
          setErrorText('Could not resume required Google Play update. Tap Retry update to try again.');
          setPhase('error');
        });
      },
    });

    const appStateHandle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      const activeDecision = decisionRef.current;
      if (
        phaseRef.current === 'needs_permission'
        && activeDecision
        && (activeDecision.kind === 'direct_optional' || activeDecision.kind === 'direct_mandatory')
      ) {
        void getAndroidInstallContext().then(ctx => {
          if (ctx) setInstallContext(ctx);
          if (ctx?.canRequestPackageInstalls) {
            void triggerInstallVerifiedApk(
              activeDecision.versionCode,
              activeDecision.sha256,
              activeDecision.releaseTrack,
            );
          } else {
            setErrorText('Install unknown apps permission is still disabled. Enable it in Android Settings to install this update.');
          }
        });
      }
    });

    const unsubscribeManual = subscribeManualAndroidUpdateCheck(() => {
      void runCheck(true);
    });

    return () => {
      window.clearTimeout(startupTimer);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setManualAndroidUpdateCheckState(false);
      unsubscribeEvents();
      unsubscribeManual();
      void appStateHandle.then(handle => handle.remove()).catch(() => {});
    };
  }, [supported, runCheck, triggerInstallVerifiedApk]);

  const isMandatory = Boolean(decision && 'mandatory' in decision && decision.mandatory);

  const dismissOptional = useCallback(async () => {
    if (!decision || isMandatory) return;
    if ('versionCode' in decision) {
      await snoozeOptionalUpdate(decision.versionCode);
    }
    resetProgressState(0);
    setPhase('hidden');
    setErrorText('');
  }, [decision, isMandatory, resetProgressState]);

  useEffect(() => {
    if (phase === 'hidden') return;
    return registerBackOverlayHandler(() => {
      if (isMandatory || phase === 'downloading' || phase === 'verifying' || phase === 'installing') {
        return true;
      }
      void dismissOptional();
      return true;
    });
  }, [phase, isMandatory, dismissOptional]);

  if (!supported) return null;

  const handleStartUpdate = async () => {
    if (!decision) return;
    void triggerNativeHaptic('medium');
    setErrorText('');

    if (decision.kind === 'play_immediate' || decision.kind === 'play_flexible') {
      const mode = decision.kind === 'play_immediate' ? 'immediate' : 'flexible';
      setPlayPercent(0);
      try {
        await startPlayStoreUpdate(mode);
      } catch (err) {
        void triggerNativeHaptic('error');
        setErrorText(
          err instanceof Error
            ? err.message
            : 'Google Play update could not start. Verify your Play Store connection and tap Retry update.',
        );
        setPhase('error');
      }
      return;
    }

    if (decision.kind === 'direct_optional' || decision.kind === 'direct_mandatory') {
      resetProgressState(decision.fileSizeBytes || 0);
      setPhase('downloading');
      try {
        await downloadAndVerifyDirectApk({
          url: decision.downloadUrl,
          sha256: decision.sha256,
          expectedVersionCode: decision.versionCode,
          releaseTrack: decision.releaseTrack,
        });
        setPhase('ready_to_install');
        await triggerInstallVerifiedApk(decision.versionCode, decision.sha256, decision.releaseTrack);
      } catch (err) {
        void triggerNativeHaptic('error');
        resetProgressState(decision.fileSizeBytes || 0);
        setErrorText(
          err instanceof Error
            ? err.message
            : 'Could not download or verify the update package. Check your network and tap Retry update.',
        );
        setPhase('error');
      }
    }
  };

  const handleOpenUnknownSources = async () => {
    if (!decision || (decision.kind !== 'direct_optional' && decision.kind !== 'direct_mandatory')) return;
    setErrorText('');
    try {
      const res = await openDirectUnknownSourcesSettings();
      if (res.canRequestPackageInstalls) {
        await triggerInstallVerifiedApk(decision.versionCode, decision.sha256, decision.releaseTrack);
      } else {
        setErrorText('Install unknown apps permission is still disabled. Enable it in Android Settings to continue.');
      }
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Could not open Android "Install unknown apps" settings.',
      );
      setPhase('error');
    }
  };

  const currentVersionLabel =
    decision && 'currentVersionName' in decision && 'currentVersionCode' in decision
      ? `v${decision.currentVersionName} (${decision.currentVersionCode})`
      : installContext
        ? `v${installContext.versionName} (${installContext.versionCode})`
        : '';

  const availableVersionLabel =
    decision && (decision.kind === 'direct_optional' || decision.kind === 'direct_mandatory')
      ? `v${decision.versionName} (${decision.versionCode})`
      : decision && 'versionCode' in decision && decision.versionCode > 0
        ? `build ${decision.versionCode}`
        : 'New version';

  const versionTitle =
    decision && (decision.kind === 'direct_optional' || decision.kind === 'direct_mandatory')
      ? `v${decision.versionName}`
      : decision && 'versionCode' in decision && decision.versionCode > 0
        ? `build ${decision.versionCode}`
        : 'New version';

  const sizeLabel =
    decision && (decision.kind === 'direct_optional' || decision.kind === 'direct_mandatory')
      ? formatApkBytes(totalBytes || decision.fileSizeBytes)
      : '';

  const notes =
    decision && 'releaseNotes' in decision && Array.isArray(decision.releaseNotes)
      ? decision.releaseNotes
      : [];

  return (
    <>
      {playBanner !== 'none' && phase === 'hidden' && (
        <div className="echo-update-banner" role="status">
          <div className="echo-update-banner-copy">
            <b>{playBanner === 'downloaded' ? 'Update ready to install' : `Downloading update (${playPercent}%)`}</b>
            <small>
              {playBanner === 'downloaded'
                ? 'Restart ECHO SCRIBE to apply the downloaded Play Store update.'
                : 'You can keep using ECHO SCRIBE while it downloads.'}
            </small>
          </div>
          {playBanner === 'downloaded' && (
            <button
              type="button"
              className="button button-small"
              onClick={() => void completePlayStoreUpdate().catch(() => showToast('Could not restart to apply update.'))}
            >
              Restart <RefreshCw size={15} />
            </button>
          )}
        </div>
      )}

      {statusToast && <div className="native-toast" role="status">{statusToast}</div>}

      {phase !== 'hidden' && decision && (
        <div className="echo-update-backdrop" role="dialog" aria-modal="true" aria-labelledby="echo-update-title">
          <div className="echo-update-card">
            <div className="echo-update-head">
              <div className="eyebrow">
                <span className="pulse" /> {isMandatory ? 'REQUIRED UPDATE' : 'APP UPDATE AVAILABLE'}
              </div>
              {!isMandatory && phase !== 'downloading' && phase !== 'verifying' && phase !== 'installing' && (
                <button
                  type="button"
                  className="echo-update-close"
                  aria-label="Dismiss update"
                  onClick={() => void dismissOptional()}
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <h2 id="echo-update-title">
              {isMandatory ? 'Update ECHO SCRIBE to continue.' : `ECHO SCRIBE ${versionTitle} is ready.`}
            </h2>

            {currentVersionLabel && (
              <div className="echo-update-version-row" aria-label="Version upgrade">
                <span>{currentVersionLabel}</span>
                <span aria-hidden="true">-&gt;</span>
                <b>{availableVersionLabel}</b>
              </div>
            )}

            <p className="echo-update-sub">
              {decision.channel === 'play'
                ? 'Verified update delivered via Google Play Store. Your session and data remain untouched.'
                : `Verified HTTPS update${sizeLabel ? ` (${sizeLabel})` : ''} with SHA-256 and signing-certificate check. Your session and orders stay safe.`}
            </p>

            {notes.length > 0 && phase === 'prompt' && (
              <ul className="echo-update-notes">
                {notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            )}

            {(phase === 'downloading' || phase === 'verifying') && (
              <div className="echo-update-progress-box">
                <div className="echo-update-progress-meta">
                  <span>{phase === 'verifying' ? 'Verifying SHA-256 & signing certificate…' : 'Downloading verified APK…'}</span>
                  <b>{percent}%</b>
                </div>
                <div className="echo-update-progress-track" aria-hidden="true">
                  <div className="echo-update-progress-fill" style={{ width: `${Math.max(4, percent)}%` }} />
                </div>
                {totalBytes > 0 && (
                  <small>
                    {formatApkBytes(downloadedBytes)} of {formatApkBytes(totalBytes)}
                  </small>
                )}
              </div>
            )}

            {(phase === 'ready_to_install' || phase === 'installing') && (
              <div className="inline-message">
                <CheckCircle2 size={16} /> Integrity &amp; certificate verified. Opening Android Package Installer…
              </div>
            )}

            {phase === 'needs_permission' && (
              <div className="inline-message">
                <ShieldCheck size={16} />{' '}
                {errorText || (
                  <>
                    Allow <b>Install unknown apps</b> for ECHO SCRIBE in Android Settings so you can confirm the installation.
                  </>
                )}
              </div>
            )}

            {phase === 'cancelled' && (
              <div className="inline-message">
                <AlertTriangle size={16} /> {errorText || 'Installation was cancelled. Tap Retry update whenever you are ready.'}
              </div>
            )}

            {phase === 'error' && errorText && (
              <div className="inline-message inline-message-error" role="alert">
                {errorText}
              </div>
            )}

            <div className="echo-update-actions">
              {phase === 'prompt' && (
                <>
                  <button type="button" className="button full" onClick={() => void handleStartUpdate()}>
                    <Download size={18} /> Update now
                  </button>
                  {!isMandatory && (
                    <button type="button" className="subtle-button" onClick={() => void dismissOptional()}>
                      Later
                    </button>
                  )}
                </>
              )}

              {phase === 'needs_permission' && (
                <>
                  <button type="button" className="button full" onClick={() => void handleOpenUnknownSources()}>
                    <ShieldCheck size={18} /> Allow in Settings
                  </button>
                  {!isMandatory && (
                    <button type="button" className="subtle-button" onClick={() => void dismissOptional()}>
                      Later
                    </button>
                  )}
                </>
              )}

              {(phase === 'cancelled' || phase === 'error') && (
                <>
                  <button
                    type="button"
                    className="button full"
                    onClick={() => {
                      if (
                        phase === 'cancelled'
                        && decision
                        && (decision.kind === 'direct_optional' || decision.kind === 'direct_mandatory')
                      ) {
                        void triggerInstallVerifiedApk(decision.versionCode, decision.sha256, decision.releaseTrack);
                      } else {
                        void handleStartUpdate();
                      }
                    }}
                  >
                    <RefreshCw size={18} /> Retry update
                  </button>
                  {!isMandatory && (
                    <button type="button" className="subtle-button" onClick={() => void dismissOptional()}>
                      Dismiss
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
