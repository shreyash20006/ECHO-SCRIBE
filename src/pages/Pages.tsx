import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronLeft, ChevronRight, Clock3, Copy, Download, LockKeyhole, LogOut, ShieldCheck, Smartphone, Sparkles, Truck, UserRound, Wallet } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { getAuthEmailRedirectUrl, isNativeApp, registerBackOverlayHandler, setActiveWorkflowGuard, startGoogleOAuth, subscribeNetworkStatus } from '../lib/nativeBridge';
import { getRoleLandingPath } from '../lib/nativeRouting.js';
import { formatOrderLifecycleLabel } from '../lib/workflowState.js';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  OTP_LENGTH,
  mapOtpSendError,
  mapOtpVerifyError,
  normalizeEmailInput,
  normalizeOtpInput,
  requestEmailOtp,
  safeAuthDiagnostic,
  validateEmailInput,
  validateOtpInput,
  verifyEmailOtp,
} from '../lib/authOtpCore.js';
import { signOut } from '../components/SiteLayout';
import { FounderSection, FOUNDER_LEGAL_NAME, BUSINESS_CONTACT_EMAIL, BUSINESS_WEBSITE_URL } from '../components/FounderSection';
import { StudentReferenceUploader, type UploadedReferenceItem } from '../components/StudentReferenceUploader';
import { formatApkBytes, validateUpdateManifest, type UpdateManifest } from '../lib/appUpdateCore.js';
import { MetricCard, SurfaceCard, StatusBadge, EmptyState, StepIndicator } from '../components/ui/AppStitchUIComponents';
import { StudentMentorshipHub } from '../components/StudentMentorshipHub';

export function MentorshipPage() {
  return <StudentMentorshipHub />;
}

const categories = [{ n:'01', title:'Handwritten manuals', text:'Clear, careful writing that keeps your coursework moving.', icon:BookOpen },{ n:'02', title:'Campus handovers', text:'A coordinated pickup and return, with each handover tracked.', icon:Truck },{ n:'03', title:'Student writers', text:'A flexible way to put your subject knowledge to work.', icon:UserRound }];

function getSameOriginApkInfo(rawUrl: string): { href: string; filename: string } {
  try {
    const parsed = new URL(rawUrl);
    const parts = parsed.pathname.split('/').filter(Boolean);
    const filename = parts[parts.length - 1] || 'echo-scribe.apk';
    if (parsed.hostname === 'echoscribe.shop' || parsed.hostname === 'www.echoscribe.shop') {
      return { href: parsed.pathname, filename };
    }
    return { href: rawUrl, filename };
  } catch {
    return { href: rawUrl, filename: 'echo-scribe.apk' };
  }
}

function useAndroidReleaseManifest() {
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/android/version.json', { cache: 'no-store' })
      .then(resp => (resp.ok ? resp.json() : null))
      .then(raw => {
        if (!active || !raw) return;
        const parsed = validateUpdateManifest(raw);
        if (parsed.ok) {
          setManifest(parsed.manifest);
        }
      })
      .catch(() => {
        // Keep clean fallback UI if manifest cannot be fetched.
      })
      .finally(() => {
        if (active) setLoadingManifest(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isPlaceholderManifest =
    !manifest
    || /^0{64}$/.test(manifest.sha256)
    || Number(manifest.fileSizeBytes || 0) <= 0;
  const hasPublishedApk = Boolean(manifest && !isPlaceholderManifest);
  const apkSizeLabel = hasPublishedApk && manifest ? formatApkBytes(manifest.fileSizeBytes) : '';
  const apkInfo = hasPublishedApk && manifest
    ? getSameOriginApkInfo(manifest.downloadUrl)
    : { href: '/download', filename: 'echo-scribe.apk' };

  return {
    manifest,
    loadingManifest,
    hasPublishedApk,
    apkSizeLabel,
    apkDownloadHref: apkInfo.href,
    apkFilename: apkInfo.filename,
  };
}

function AndroidWebsiteBanner() {
  const { manifest, hasPublishedApk, apkSizeLabel, apkDownloadHref, apkFilename } = useAndroidReleaseManifest();

  return (
    <section className="section-wrap android-web-band" aria-labelledby="android-web-heading">
      <div className="android-web-card">
        <div className="android-web-copy">
          <div className="eyebrow">
            <Smartphone size={14} aria-hidden="true" /> ANDROID APP · DOWNLOAD FROM WEBSITE
          </div>
          <h2 id="android-web-heading">
            Take ECHO SCRIBE<br /><span>on your phone.</span>
          </h2>
          <p>
            Install the official ECHO SCRIBE Android app directly from our website to place manual requests, track 4-stage QR &amp; OTP campus handovers, and get instant notifications.
          </p>
          <div className="android-web-pills">
            <span>{hasPublishedApk && manifest ? `v${manifest.versionName} (Build ${manifest.versionCode})` : 'Official Direct Release'}</span>
            <span>{hasPublishedApk && apkSizeLabel ? apkSizeLabel : 'Android 6.0+'}</span>
            <span>SHA-256 Verified APK</span>
          </div>
        </div>
        <div className="android-web-actions">
          {hasPublishedApk ? (
            <a className="button" href={apkDownloadHref} download={apkFilename}>
              <Download size={18} /> Download APK ({apkSizeLabel})
            </a>
          ) : (
            <Link className="button" to="/download">
              <Download size={18} /> Get Android App
            </Link>
          )}
          <Link className="subtle-button" to="/download">
            Release details &amp; SHA-256 <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const { user, roles, loading: authLoading } = useAuth();
  if (isNativeApp()) {
    if (authLoading) {
      return <div className="state-screen native-loading-screen">Checking your ECHO account…</div>;
    }
    if (user) {
      return <Navigate to={getRoleLandingPath(roles)} replace />;
    }
    return (
      <section className="section-wrap native-welcome-wrap">
        <div className="native-welcome-hero">
          <div className="native-welcome-brand">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" />
            <div>
              <div className="eyebrow"><span className="pulse" /> CAMPUS SERVICE · ANDROID</div>
              <small>Student to student. On campus.</small>
            </div>
          </div>
          <h1>Skip the writing.<br /><span>Track every</span><br />handover.</h1>
          <p className="native-welcome-lede">
            Request handwritten lab manuals, compare writer quotes, and follow verified campus pickups &amp; returns in one place.
          </p>
          <div className="native-welcome-actions">
            <Link className="button full" to="/login" onClick={() => void triggerNativeHaptic('light')}>
              Sign in <ArrowRight />
            </Link>
            <Link className="native-secondary-btn" to="/login?mode=signup" onClick={() => void triggerNativeHaptic('light')}>
              Create account <ArrowUpRight size={17} />
            </Link>
          </div>
        </div>
        <div className="native-welcome-highlights">
          <div className="native-highlight-pill"><BookOpen size={16} /> <span>Manual requests &amp; quotes</span></div>
          <div className="native-highlight-pill"><Truck size={16} /> <span>QR &amp; OTP verified pickups</span></div>
          <div className="native-highlight-pill"><ShieldCheck size={16} /> <span>Razorpay protected checkout</span></div>
        </div>
        <div className="native-welcome-links">
          <Link to="/how-it-works">How it works <ChevronRight size={15} /></Link>
          <Link to="/about">About us &amp; Founder <ChevronRight size={15} /></Link>
          <Link to="/pricing">Pricing &amp; quotes <ChevronRight size={15} /></Link>
          <Link to="/join/writer">Apply as a writer <ChevronRight size={15} /></Link>
          <Link to="/join/delivery-partner">Apply as a runner <ChevronRight size={15} /></Link>
          <div className="native-legal-links">
            <Link to="/terms">Terms</Link>
            <span>·</span>
            <Link to="/privacy">Privacy</Link>
          </div>
        </div>
      </section>
    );
  }
  return <><section className="hero section-wrap"><div className="hero-copy"><div className="eyebrow"><span className="pulse"/> CAMPUS SERVICE, REIMAGINED</div><h1>Skip the writing.<br/><span>Or get paid</span><br/>for it.</h1><p className="hero-lede">A student-powered campus service for handwritten manuals, dependable handovers, and flexible work that fits your semester.</p><div className="hero-actions"><Link className="button" to="/login">Order a manual <ArrowUpRight/></Link><Link className="text-link" to="/download"><Smartphone size={15}/> Download Android app</Link></div><div className="social-proof"><div className="avatar-stack"><span>A</span><span>R</span><span>S</span></div><span>Built around real student schedules · <Link className="hero-inline-link" to="/join/writer">Become a writer →</Link></span></div></div><div className="hero-art"><div className="hero-note note-top"><Sparkles size={15}/> MADE FOR CAMPUS LIFE</div><div className="hero-card"><div className="card-top"><span>FIELD NOTE / 001</span><span className="card-dot"/></div><div className="scribble-line l1"/><div className="scribble-line l2"/><div className="scribble-line l3"/><div className="scribble-line l4"/><div className="card-stamp">ECHO<br/>SCRIBE<span>✳</span></div><div className="card-bottom"><span>YOUR SEMESTER, UNSTUCK.</span><ArrowDownRight size={20}/></div></div><div className="hero-note note-bottom">A BETTER WAY TO GET IT DONE <span>↗</span></div><div className="shape-star">✳</div></div><div className="hero-index"><span>01 / 04</span><span>SCROLL TO EXPLORE ↓</span></div></section><section className="ticker"><div>STUDENT POWERED <b>✳</b> CAMPUS READY <b>✳</b> MADE TO MOVE <b>✳</b> STUDENT POWERED <b>✳</b> CAMPUS READY <b>✳</b> MADE TO MOVE <b>✳</b></div></section><section className="section-wrap section-block"><div className="section-heading"><div><div className="eyebrow">THE ECHO WAY / 01</div><h2>More time for<br/><span>what matters.</span></h2></div><p>Good support should feel straightforward. Pick the service you need, see what happens next, and keep every step in one place.</p></div><div className="category-grid">{categories.map(({n,title,text,icon:Icon})=><article className="category-card" key={n}><div className="category-head"><span>{n} — SERVICES</span><Icon size={22}/></div><div className="category-icon"><Icon size={27}/></div><h3>{title}</h3><p>{text}</p><Link to={n==='03'?'/join/writer':'/how-it-works'}>Explore <ArrowUpRight size={17}/></Link></article>)}</div></section><section className="dark-band"><div className="section-wrap dark-inner"><div><div className="eyebrow light">NO GUESSWORK / JUST NEXT STEPS</div><h2>From request<br/>to <span>done.</span></h2></div><div className="steps-list">{[['01','Tell us what you need','Choose your course, manual type, timeline and pickup details.'],['02','Review your estimate','Share reference material and see an estimate before you submit.'],['03','Confirm the final quote','We confirm scope and pricing with you before any work starts.']].map(([n,t,d])=><div className="step-row" key={n}><span>{n}</span><div><h3>{t}</h3><p>{d}</p></div><ArrowUpRight size={19}/></div>)}</div></div></section><section className="section-wrap section-block why-grid"><div><div className="eyebrow">WHY ECHO / 03</div><h2>Made for the<br/><span>in-between.</span></h2><p className="body-copy">The packed weeks, the practicals, the commute, the deadlines that bunch up. ECHO is designed around the real rhythm of student life.</p><Link className="text-link" to="/how-it-works">See how it works <ArrowRight/></Link></div><div className="why-poster"><span>LESS<br/>CHAOS.</span><span className="poster-star">✳</span><span>MORE<br/>MOMENTUM.</span><small>ECHO SCRIBE / CAMPUS SERVICE</small></div></section><AndroidWebsiteBanner /><FounderSection variant="home" /><section className="section-wrap faq-block"><div className="eyebrow">GOOD QUESTIONS / 04</div><div className="section-heading"><h2>Before you<br/><span>jump in.</span></h2><p>Clear answers, so you know what to expect.</p></div><div className="faq-list">{[['Do I send my blank manual?','No. Upload reference material and instructions only. A campus runner coordinates collection of the blank physical manual separately.'],['When does work begin?','After we review your request and you confirm the final quote. Submitting an estimate request does not start work.'],['Can I apply from another college?','Yes. Writer and delivery partner applications are open to people from other colleges and outside campus, subject to review.']].map(([q,a])=><details key={q}><summary>{q}<span>+</span></summary><p>{a}</p></details>)}</div></section><section className="cta-strip section-wrap"><div><div className="eyebrow">YOUR SEMESTER, YOUR CALL</div><h2>Ready when<br/>you are.</h2></div><div className="cta-buttons"><Link to="/login" className="button">Get started <ArrowUpRight/></Link><Link to="/download" className="text-link">Download Android app <ArrowRight/></Link></div><span className="cta-star">✳</span></section></>;
}

export function AboutPage() {
  return (
    <>
      <PageFrame
        eyebrow="ABOUT US / ECHO SCRIBE"
        title={<>Student to student.<br/><span>On campus.</span></>}
        intro="ECHO SCRIBE coordinates handwritten academic manual requests, independent student writers, and verified campus pickups with transparent quotes before work starts."
      >
        <div className="feature-list">
          {[
            ['01', `Founded by ${FOUNDER_LEGAL_NAME}`, `ECHO SCRIBE is founded and operated by ${FOUNDER_LEGAL_NAME} to support student coursework schedules and flexible student earning opportunities.`],
            ['02', 'How the service works', 'Students submit manual details and reference files, confirm quotes before writing begins, and track physical handovers across Student, Runner, and Writer stages.'],
            ['03', 'Direct contact & support', `For merchant inquiries, support, or account help, email ${BUSINESS_CONTACT_EMAIL} or visit ${BUSINESS_WEBSITE_URL}.`],
          ].map(([n, t, d]) => (
            <div className="feature-row" key={n}>
              <span>{n}</span>
              <div><h3>{t}</h3><p>{d}</p></div>
              <ArrowUpRight />
            </div>
          ))}
        </div>
      </PageFrame>
      <FounderSection variant="page" />
    </>
  );
}

export function InfoPage(){return <PageFrame eyebrow="HOW IT WORKS / 01" title={<>A clear path<br/><span>from here.</span></>} intro="ECHO helps students coordinate handwritten manual services and campus handovers in a few simple steps."><div className="feature-list">{[['01','Start with the details','Choose a course and manual type, add your deadline and pickup location.'],['02','Share the right material','Upload source notes or reference files. Please do not upload a blank physical manual.'],['03','Review and confirm','We review the request, then share a final quote for your confirmation before work begins.'],['04','Track the handovers','The team coordinates collection, writing and return. Secure verification is being rolled out with the backend workflows.']].map(([n,t,d])=><div className="feature-row" key={n}><span>{n}</span><div><h3>{t}</h3><p>{d}</p></div><ArrowUpRight/></div>)}</div></PageFrame>}
export function PricingPage(){return <PageFrame eyebrow="PRICING / CLEAR BY DESIGN" title={<>Know what<br/><span>comes next.</span></>} intro="Your estimate is based on the service details you provide. Final pricing is reviewed and confirmed with you before work starts."><div className="pricing-note"><div className="category-icon"><Wallet/></div><div><h3>No surprise checkout</h3><p>Pricing depends on the course, manual type, page count, timing and delivery requirements. The live quote flow is enabled when the connected catalog and pricing rules are configured.</p></div><span className="pill">QUOTE BEFORE WORK</span></div><Link className="button" to="/login">Start an estimate <ArrowUpRight/></Link></PageFrame>}

export function LoginPage() {
  const { user, refreshSession } = useAuth();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('next') || '';
  const oauthErrorFlag = searchParams.get('oauth_error') === '1';
  const initialSignup = searchParams.get('mode') === 'signup';
  const [localSignupMode, setLocalSignupMode] = useState(initialSignup);
  const signupMode = localSignupMode;

  const [email, setEmail] = useState('');
  const [sentEmail, setSentEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [stage, setStage] = useState<'start' | 'otp'>('start');
  const [busyAction, setBusyAction] = useState<'idle' | 'google' | 'send' | 'verify'>('idle');
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'info' | 'error'>('info');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const flowEpochRef = useRef(0);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const verifyButtonRef = useRef<HTMLButtonElement | null>(null);

  let nextPath = '/app';
  let callbackError = '';
  try {
    const target = new URL(requested || '/app', location.origin);
    callbackError =
      target.searchParams.get('error_description')
      || target.searchParams.get('error')
      || searchParams.get('error_description')
      || searchParams.get('error')
      || '';
    if (target.origin === location.origin && /^\/(app|admin)(\/|$)/.test(target.pathname)) {
      target.searchParams.delete('error');
      target.searchParams.delete('error_code');
      target.searchParams.delete('error_description');
      nextPath = `${target.pathname}${target.search}${target.hash}`;
    }
  } catch {
    // Keep safe /app fallback for malformed next parameter.
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => subscribeNetworkStatus(status => {
    if (mountedRef.current) {
      setIsOnline(status.connected);
    }
  }), []);

  useEffect(() => {
    if (callbackError || oauthErrorFlag) {
      setMessageKind('error');
      setMessage('Google sign-in could not finish. Please try again or continue with your email verification code.');
    }
  }, [callbackError, oauthErrorFlag]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown(sec => (sec > 1 ? sec - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const resetToEmailStep = () => {
    flowEpochRef.current += 1;
    inFlightRef.current = false;
    setBusyAction('idle');
    setStage('start');
    setOtp('');
    setSentEmail('');
    setMessage('');
    setMessageKind('info');
    setResendCooldown(0);
  };

  useEffect(() => {
    if (stage !== 'otp') return;

    const focusTimer = window.setTimeout(() => {
      otpInputRef.current?.focus();
    }, 60);

    const unregisterBack = registerBackOverlayHandler(() => {
      resetToEmailStep();
      return true;
    });

    return () => {
      window.clearTimeout(focusTimer);
      unregisterBack();
    };
  }, [stage]);

  if (user) {
    return (
      <PageFrame eyebrow="YOU’RE SIGNED IN" title={<>Welcome<br /><span>back.</span></>}>
        <Link className="button" to={nextPath}>Continue to ECHO <ArrowUpRight /></Link>
      </PageFrame>
    );
  }

  const busy = busyAction !== 'idle';
  const normalizedEmail = normalizeEmailInput(email);
  const activeOtpEmail = sentEmail || normalizedEmail;

  const google = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction('google');
    setMessage('');
    setMessageKind('info');
    try {
      const { error } = await startGoogleOAuth(nextPath);
      if (mountedRef.current && error) {
        setMessageKind('error');
        setMessage(error.message);
      }
    } catch (err) {
      if (mountedRef.current) {
        setMessageKind('error');
        setMessage(err instanceof Error ? err.message : 'Google sign-in could not finish. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  const sendOtp = async (isResend = false) => {
    if (inFlightRef.current) return;
    if (isResend && resendCooldown > 0) return;

    const targetEmail = isResend ? activeOtpEmail : normalizedEmail;
    const emailCheck = validateEmailInput(targetEmail);
    if (!emailCheck.ok) {
      setMessageKind('error');
      setMessage(emailCheck.error);
      return;
    }

    if (!isOnline) {
      setMessageKind('error');
      setMessage('You are offline. Reconnect to the internet to receive a verification code.');
      return;
    }

    const epoch = ++flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('send');
    setMessage('');
    setMessageKind('info');

    try {
      const result = await requestEmailOtp({
        authClient: supabase?.auth ?? null,
        email: emailCheck.email,
        emailRedirectTo: getAuthEmailRedirectUrl(nextPath),
        isOnline,
        onDiagnostic: diag => console.warn('[ECHO Auth]', diag),
      });

      if (!mountedRef.current || flowEpochRef.current !== epoch) return;

      if (!result.ok) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(result.message);
        return;
      }

      void triggerNativeHaptic('light');
      setSentEmail(result.email);
      setEmail(result.email);
      setOtp('');
      setStage('otp');
      setResendCooldown(result.cooldownSeconds);
      setMessageKind('info');
      setMessage(
        isResend
          ? `A fresh ${OTP_LENGTH}-digit verification code was sent to ${result.email}.`
          : `Enter the ${OTP_LENGTH}-digit verification code sent to ${result.email}. Check spam if it does not arrive within a minute.`,
      );
    } catch (err) {
      console.warn('[ECHO Auth]', safeAuthDiagnostic('otp_request_unexpected', err));
      if (mountedRef.current && flowEpochRef.current === epoch) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(mapOtpSendError(err));
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  const verify = async () => {
    if (inFlightRef.current) return;

    const otpCheck = validateOtpInput(otp);
    if (!otpCheck.ok) {
      setMessageKind('error');
      setMessage(otpCheck.error);
      otpInputRef.current?.focus();
      return;
    }

    if (!isOnline) {
      setMessageKind('error');
      setMessage('You are offline. Reconnect to the internet to verify your code.');
      return;
    }

    const epoch = flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('verify');
    setMessage('');
    setMessageKind('info');

    try {
      const result = await verifyEmailOtp({
        authClient: supabase?.auth ?? null,
        email: activeOtpEmail,
        otp: otpCheck.token,
        isOnline,
        onDiagnostic: diag => console.warn('[ECHO Auth]', diag),
      });

      if (!mountedRef.current || flowEpochRef.current !== epoch) return;

      if (!result.ok) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(result.message);
        return;
      }

      void triggerNativeHaptic('success');
      setOtp('');
      await refreshSession().catch(() => {});
      if (mountedRef.current && flowEpochRef.current === epoch) {
        nav(nextPath);
      }
    } catch (err) {
      console.warn('[ECHO Auth]', safeAuthDiagnostic('otp_verify_unexpected', err));
      if (mountedRef.current && flowEpochRef.current === epoch) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(
          err instanceof Error && /expired|invalid/i.test(err.message)
            ? 'That verification code is invalid or has expired. Double-check the 6 digits or select Resend code.'
            : mapOtpVerifyError(err),
        );
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  return (
    <div className="auth-layout section-wrap">
      <div className="auth-story">
        <div className="eyebrow"><span className="pulse" /> ECHO SCRIBE / YOUR SPACE</div>
        <h1>Get back<br />to <span>your thing.</span></h1>
        <p>Sign in to manage requests, follow updates, or pick up work that fits your week.</p>
        <div className="auth-quote">“A little more breathing room changes the whole week.”<span>— THE ECHO IDEA</span></div>
      </div>
      <div className="auth-card">
        {/* Stitch Auth Flow Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] mb-4" role="tablist" aria-label="Authentication flow">
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'start' && !signupMode}
            onClick={() => { resetToEmailStep(); setLocalSignupMode(false); }}
            className={`min-h-[44px] rounded-md font-label text-label-sm transition-colors duration-150 ${
              stage === 'start' && !signupMode
                ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-bold'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'start' && signupMode}
            onClick={() => { resetToEmailStep(); setLocalSignupMode(true); }}
            className={`min-h-[44px] rounded-md font-label text-label-sm transition-colors duration-150 ${
              stage === 'start' && signupMode
                ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-bold'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Sign Up
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'otp'}
            onClick={() => { if (sentEmail) setStage('otp'); }}
            disabled={!sentEmail}
            className={`min-h-[44px] rounded-md font-label text-label-sm transition-colors duration-150 ${
              stage === 'otp'
                ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-bold'
                : 'text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed'
            }`}
          >
            Verify OTP
          </button>
        </div>

        <div className="eyebrow">{signupMode ? 'CREATE ACCOUNT' : 'SIGN IN'}</div>
        <h2>{signupMode ? 'Create your account.' : 'Let’s get you in.'}</h2>
        <p>Continue with Google or receive a single-use verification code by email.</p>
        <button type="button" className="oauth-button" onClick={() => void google()} disabled={busy}>
          <GoogleMark /> {busyAction === 'google' ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <div className="divider"><span>OR EMAIL CODE</span></div>
        {stage === 'start' ? (
          <form onSubmit={e => { e.preventDefault(); void sendOtp(false); }} noValidate>
            <label htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              required
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="email"
              enterKeyHint="send"
              placeholder="you@example.com"
              value={email}
              onChange={e => {
                const nextValue = e.target.value;
                setEmail(nextValue);
                if (sentEmail && normalizeEmailInput(nextValue) !== sentEmail) {
                  setSentEmail('');
                  setOtp('');
                  setResendCooldown(0);
                }
                if (message) {
                  setMessage('');
                  setMessageKind('info');
                }
              }}
            />
            <button type="submit" className="button full" disabled={busy}>
              {busyAction === 'send' ? 'Sending…' : 'Send email code'} <ArrowRight />
            </button>
          </form>
        ) : (
          <form onSubmit={e => { e.preventDefault(); void verify(); }} noValidate>
            <div className="auth-otp-header">
              <button
                type="button"
                className="subtle-button auth-back-btn"
                onClick={resetToEmailStep}
                aria-label="Back to email address"
              >
                <ChevronLeft size={16} /> Back
              </button>
              <span className="pill">6-DIGIT EMAIL CODE</span>
            </div>
            <label htmlFor="login-otp">Verification code sent to <strong>{activeOtpEmail}</strong></label>
            <input
              ref={otpInputRef}
              id="login-otp"
              className="auth-otp-input"
              required
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={16}
              autoComplete="one-time-code"
              enterKeyHint="done"
              placeholder="000000"
              aria-describedby="login-otp-hint"
              value={otp}
              onChange={e => {
                setOtp(normalizeOtpInput(e.target.value));
                if (messageKind === 'error' && message) {
                  setMessage('');
                  setMessageKind('info');
                }
              }}
              onFocus={() => {
                window.setTimeout(() => {
                  verifyButtonRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }, 180);
              }}
            />
            <p id="login-otp-hint" className="auth-otp-hint">Enter or paste the 6-digit numeric code from your email.</p>
            <button ref={verifyButtonRef} type="submit" className="button full" disabled={busy}>
              {busyAction === 'verify' ? 'Verifying…' : 'Verify & continue'} <ArrowRight />
            </button>
            <div className="auth-otp-actions">
              <button
                type="button"
                className="subtle-button"
                disabled={busy || resendCooldown > 0}
                onClick={() => void sendOtp(true)}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
              <button
                type="button"
                className="subtle-button"
                disabled={busy}
                onClick={resetToEmailStep}
              >
                Change email
              </button>
            </div>
          </form>
        )}
        {message && (
          <div
            className={messageKind === 'error' ? 'inline-message inline-message-error' : 'inline-message'}
            role={messageKind === 'error' ? 'alert' : 'status'}
          >
            {message}
          </div>
        )}
        <div className="safe-note"><LockKeyhole size={15} /> Secure sign-in. Codes are single-use and expire after 1 hour.</div>
      </div>
    </div>
  );
}
function GoogleMark(){return <svg className="google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2l6.6 5.1c3.8-3.5 6.1-8.7 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.6-4.9L31 34a12.2 12.2 0 0 1-18.2-6.4l-6.8 5.2A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.8 27.6a12 12 0 0 1 0-7.2L6 15.2a20 20 0 0 0 0 17.6l6.8-5.2Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.9-5.9A19.7 19.7 0 0 0 24 4 20 20 0 0 0 6 15.2l6.8 5.2A12.2 12.2 0 0 1 24 12Z"/></svg>}

export function ApplyPage(){const {kind='writer'}=useParams();const writer=kind==='writer';const {user}=useAuth();const [form,setForm]=useState<Record<string,string|boolean>>({});const [status,setStatus]=useState('');const [busy,setBusy]=useState(false);const nav=useNavigate();const set=(k:string,v:string|boolean)=>setForm(prev=>({...prev,[k]:v}));
const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!user){nav('/login');return;}if(!supabase){setStatus('Applications are not available yet. Please try again later.');return;}setBusy(true);
let payload:any={user_id:user.id,full_name:String(form.name||user.user_metadata?.full_name||''),phone:String(form.phone||''),college_name:String(form.college||''),college_id:String(form.college_id||''),course:String(form.course||''),current_year:String(form.year||''),semester:String(form.semester||''),department:String(form.department||''),can_visit_campus:Boolean(form.campus),status:'pending_verification'};
if(writer)Object.assign(payload,{subjects:String(form.subjects||''),languages:String(form.languages||''),writing_experience:String(form.experience||''),weekly_capacity:Number(form.pages||0),availability:String(form.availability||'')});
else Object.assign(payload,{has_own_delivery:String(form.own_network||''),wants_echo_network:String(form.echo_network||''),coverage_areas:String(form.areas||''),partner_type:String(form.partner_type||'independent')});
const {error}=await supabase.from(writer?'writer_applications':'delivery_partner_applications').insert(payload);setBusy(false);setStatus(error?error.message:'Your application was submitted for review. We aim to review it within 24 hours.');};
return <div className="section-wrap apply-layout"><div className="apply-intro"><div className="eyebrow">JOIN THE NETWORK / {writer?'WRITERS':'DELIVERY'}</div><h1>{writer?<>Make your<br/>skills <span>count.</span></>:<>Keep campus<br/><span>moving.</span></>}</h1><p>{writer?'Turn what you know into flexible work, with applications reviewed by the ECHO team.':'Help coordinate reliable campus pickups and returns on terms agreed with ECHO.'}</p><div className="application-promise"><Clock3/><div><b>Reviewed by a real person</b><span>We aim to review applications within 24 hours. Approval is required before you can receive work.</span></div></div></div><form className="form-card" onSubmit={submit}><div className="form-heading"><div><span>APPLICATION FORM / 01</span><h2>Your details</h2></div><span className="pill">{user?'SIGNED IN':'SIGN IN REQUIRED'}</span></div>{!user&&<div className="inline-message">Sign in first. Your email is securely taken from your account. <Link to="/login">Sign in ↗</Link></div>}<div className="form-grid"><Field label="Full name" name="name" value={form.name} set={set} required/><div className="field"><label>Account email</label><div className="read-only">{user?.email||'Sign in to continue'}</div></div><Field label="Phone number" name="phone" value={form.phone} set={set} required/><Field label="College / institution" name="college" value={form.college} set={set} required/><Field label="College ID / PRN" name="college_id" value={form.college_id} set={set}/><Field label="Course" name="course" value={form.course} set={set}/><Field label="Current year" name="year" value={form.year} set={set}/><Field label="Semester" name="semester" value={form.semester} set={set}/><Field label="Branch / department" name="department" value={form.department} set={set}/>{writer?<><Field label="Subjects you can handle" name="subjects" value={form.subjects} set={set} required/><Field label="Languages" name="languages" value={form.languages} set={set}/><Field label="Writing experience" name="experience" value={form.experience} set={set}/><Field label="Approx. pages per week" name="pages" value={form.pages} set={set}/><Field label="Availability" name="availability" value={form.availability} set={set}/><div className="field full-span"><label>Handwriting sample (optional)</label><input type="file" accept="image/*,.pdf" onChange={e=>set('sample',e.target.files?.[0]?.name||'')}/><small>Upload is shown for now; private sample storage is enabled after the application bucket is configured.</small></div></>:<><Field label="Do you have your own delivery person/team?" name="own_network" value={form.own_network} set={set} options={['Yes','No']}/><Field label="Use ECHO delivery network?" name="echo_network" value={form.echo_network} set={set} options={['Yes','No']}/><Field label="Partner arrangement" name="partner_type" value={form.partner_type} set={set} options={['Independent','ECHO-appointed']}/><Field label="Areas you can cover" name="areas" value={form.areas} set={set}/></>}<div className="field full-span"><label>Can you visit our campus when required?</label><div className="choice-row"><label><input type="radio" name="campus" onChange={()=>set('campus',true)}/> Yes, I can visit campus</label><label><input type="radio" name="campus" onChange={()=>set('campus',false)}/> No, not regularly</label></div><small>Campus visits may be needed for physical manual handovers.</small></div></div>{!writer&&<p className="fine-print">If an independent partner uses ECHO’s network, delivery charges or platform fees may apply. Independent arrangements may have platform charges or commissions according to agreed terms. Fees are set by the ECHO admin team; no fee is assumed here.</p>}<button className="button" disabled={busy||!user}>{busy?'Submitting…':'Submit for review'} <ArrowUpRight/></button>{status&&<div className="inline-message">{status}</div>}</form></div>}
function Field({label,name,value,set,required,options}:any){return <div className="field"><label htmlFor={name}>{label}{required?' *':''}</label>{options?<select id={name} required={required} value={String(value||'')} onChange={e=>set(name,e.target.value)}><option value="">Select</option>{options.map((x:string)=><option key={x}>{x}</option>)}</select>:<input id={name} type={name==='deadline'?'datetime-local':'text'} required={required} value={String(value||'')} onChange={e=>set(name,e.target.value)}/>}</div>}

export function OrderPage(){
 const {user}=useAuth(); const [step,setStep]=useState(0); const [data,setData]=useState<Record<string,any>>({});
 const [uploadedItems,setUploadedItems]=useState<UploadedReferenceItem[]>([]);
 const [uploadsBusy,setUploadsBusy]=useState(false);
 const [catalog,setCatalog]=useState<{courses:any[];branches:any[];terms:any[];subjects:any[];types:any[]}>({courses:[],branches:[],terms:[],subjects:[],types:[]});const [pricePerPage,setPricePerPage]=useState<number|null>(null);
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [submittedOrderId,setSubmittedOrderId]=useState<string|null>(null);const update=(k:string,v:any)=>setData(p=>({...p,[k]:v}));const steps=['Course','Manual','Schedule','References','Confirm'];
 useEffect(()=>{setActiveWorkflowGuard(Boolean((step>0||data.course||uploadedItems.length||uploadsBusy)&&!submittedOrderId));return()=>setActiveWorkflowGuard(false);},[step,data.course,uploadedItems.length,uploadsBusy,submittedOrderId]);
 useEffect(()=>{if(!supabase)return;supabase.from('courses').select('id,code,name').eq('active',true).order('name').then(({data})=>setCatalog(c=>({...c,courses:data??[]})));supabase.from('manual_types').select('id,name').eq('active',true).then(({data})=>setCatalog(c=>({...c,types:data??[]})));supabase.from('pricing_rules').select('amount_per_page,is_estimate').eq('rule_key','text_page').eq('active',true).maybeSingle().then(({data})=>setPricePerPage(data?.amount_per_page===null||data?.amount_per_page===undefined?null:Number(data.amount_per_page)));},[]);
 useEffect(()=>{if(!supabase||!data.course){setCatalog(c=>({...c,branches:[],terms:[],subjects:[]}));return;}let live=true;const course=catalog.courses.find(c=>c.id===data.course);const branchQuery=supabase.from('course_branches').select('id,code,name').eq('course_id',data.course).eq('active',true).order('sort_order');const termQuery=supabase.from('terms').select('id,name,branch_id').eq('course_id',data.course).eq('active',true).order('sort_order');Promise.all([branchQuery,termQuery]).then(([b,t])=>{if(live)setCatalog(c=>({...c,branches:b.data??[],terms:(t.data??[]).filter(row=>course?.code==='BTECH'?row.branch_id===data.branch:!row.branch_id),subjects:[]}));});return()=>{live=false;};},[data.course,data.branch,catalog.courses]);
 useEffect(()=>{if(!supabase||!data.term){setCatalog(c=>({...c,subjects:[]}));return;}let live=true;supabase.from('subjects').select('id,name').eq('term_id',data.term).eq('active',true).order('name').then(({data:rows})=>{if(live)setCatalog(c=>({...c,subjects:rows??[]}));});return()=>{live=false;};},[data.term]);
 const hasFailedUploads=uploadedItems.some(item=>item.status==='failed');
 const completedRefs=uploadedItems.filter(item=>item.status==='completed').map(item=>({path:item.objectPath,name:item.name,mime:item.mime,bytes:item.size}));
 const submit=async()=>{if(!supabase||!user){setMessage('Please sign in to submit your request. If it still fails, contact the ECHO team.');return;}if(uploadsBusy){setMessage('Please wait for all reference file uploads to finish.');return;}if(hasFailedUploads){setMessage('Retry or remove failed file uploads before submitting.');return;}if(busy)return;setBusy(true);setMessage('');const {data:created,error}=await supabase.rpc('create_order_request',{p_course_id:data.course,p_branch_id:data.code==='BTECH'?data.branch:null,p_branch_other:data.branchOther||null,p_term_id:data.term,p_subject_id:data.subject==='__other__'?null:data.subject||null,p_subject_other:data.subject==='__other__'?data.subjectOther:null,p_manual_type_id:data.manual,p_page_count:Number(data.pages),p_deadline:new Date(data.deadline).toISOString(),p_pickup_point_id:null,p_pickup_location:data.location,p_instructions:data.instructions||'',p_reference_files:completedRefs});setBusy(false);if(error){void triggerNativeHaptic('error');setMessage(`We could not submit this request: ${error.message}`);return;}if(!created){void triggerNativeHaptic('error');setMessage('We could not verify that your order was saved. Please check your requests or retry.');return;}void triggerNativeHaptic('success');uploadedItems.forEach(item=>{if(item.localPreviewUrl)URL.revokeObjectURL(item.localPreviewUrl);if(item.thumbnailUrl&&item.thumbnailUrl!==item.localPreviewUrl)URL.revokeObjectURL(item.thumbnailUrl);});setUploadedItems([]);setSubmittedOrderId(String(created));setData({});setStep(0);};
 const courseChange=(id:string)=>{const course=catalog.courses.find(c=>c.id===id);setData(p=>({...p,course:id,code:course?.code,branch:'',branchOther:'',term:'',subject:'',subjectOther:''}));};
 const stepsValid=()=>step===0?Boolean(data.course&&data.term&&data.subject&&(data.subject!=='__other__'||data.subjectOther?.trim())&&(data.code!=='BTECH'||(data.branch&&(catalog.branches.find(x=>x.id===data.branch)?.code!=='OTHER'||data.branchOther?.trim())))):step===1?Boolean(data.manual&&Number(data.pages)>0):step===2?Boolean(data.deadline&&data.location):true;
 if(submittedOrderId){return <section className="section-wrap page-frame confirmation-card-page"><div className="eyebrow">STUDENT / ORDER CONFIRMATION</div><h1>Order<br/><span>created.</span></h1><p className="page-intro">Your manual request has been saved and shared with matching verified writers and ECHO Admin.</p><div className="dashboard-list confirmation-summary"><p><b>Order reference ID:</b> <code>{submittedOrderId}</code></p><p><b>Current order stage:</b> Submitted · Awaiting writer quotes / Admin review</p><p><b>Next action:</b> Review incoming writer quotes or Admin final quote in My Orders, select your writer, and complete payment before pickup begins.</p></div><div className="choice-row"><Link className="button" to="/app/orders">Track order &amp; quotes <ArrowUpRight/></Link><button className="subtle-button" type="button" onClick={()=>setSubmittedOrderId(null)}>Submit another order</button><Link className="subtle-button" to="/app">Return to dashboard</Link></div></section>;}
 return <div className="section-wrap wizard-wrap"><div className="eyebrow">NEW REQUEST / CUSTOMER WORKSPACE</div><div className="wizard-top"><div><h1>Let’s get it<br/><span>moving.</span></h1><p>Share the essentials first. Your blank physical manual is collected separately by an ECHO Runner.</p></div><div className="wizard-number">0{step+1}<span> / 05</span></div></div><div className="mb-6"><StepIndicator steps={steps} currentStep={step}/></div><div className="wizard-card"><div className="wizard-card-head"><span>STEP 0{step+1} / 05</span><span>{steps[step]}</span></div>
 {step===0&&<div className="form-grid"><div className="field"><label>Course *</label><select value={data.course||''} onChange={e=>courseChange(e.target.value)}><option value="">Choose course</option>{catalog.courses.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></div>
 {data.code==='BTECH'&&<div className="field"><label>Branch *</label><select value={data.branch||''} onChange={e=>setData(p=>({...p,branch:e.target.value,branchOther:'',term:'',subject:'',subjectOther:''}))}><option value="">Choose branch</option>{catalog.branches.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></div>}
 {data.code==='BTECH'&&catalog.branches.find(b=>b.id===data.branch)?.code==='OTHER'&&<Field label="Enter your branch *" name="branchOther" value={data.branchOther} set={update} required/>}
 {data.course&&<div className="field"><label>{data.code==='DPHARM'?'Year':'Semester'} *</label><select value={data.term||''} disabled={data.code==='BTECH'&&!data.branch} onChange={e=>setData(p=>({...p,term:e.target.value,subject:'',subjectOther:''}))}><option value="">Choose {data.code==='DPHARM'?'year':'semester'}</option>{catalog.terms.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select></div>}
 {data.term&&<div className="field"><label>Subject *</label><select value={data.subject||''} onChange={e=>setData(p=>({...p,subject:e.target.value,subjectOther:''}))}><option value="">Choose subject</option>{catalog.subjects.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}{catalog.subjects.length===0&&<option value="__other__">Subject not listed?</option>}</select>{catalog.subjects.length===0&&<small>No subjects are configured for this selection yet. You can enter it manually.</small>}</div>}
 {data.subject==='__other__'&&<Field label="Enter subject name *" name="subjectOther" value={data.subjectOther} set={update} required/>}
 </div>}
 {step===1&&<div className="form-grid"><div className="field"><label>Manual type *</label><select value={data.manual||''} onChange={e=>update('manual',e.target.value)}><option value="">Choose type</option>{catalog.types.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select></div><Field label="Approximate page count *" name="pages" value={data.pages} set={update} required/></div>}
 {step===2&&<div className="form-grid"><Field label="Needed by *" name="deadline" value={data.deadline} set={update} required/><Field label="Campus pickup location *" name="location" value={data.location} set={update} required/></div>}
 {step===3&&<div className="form-grid"><div className="field full-span"><label>Reference / source material</label>{user?<StudentReferenceUploader userId={user.id} items={uploadedItems} onChange={setUploadedItems} onUploadBusyChange={setUploadsBusy}/>:<p className="fine-print">Sign in to upload reference files.</p>}</div><Field label="Anything else we should know?" name="instructions" value={data.instructions} set={update}/></div>}
 {step===4&&<div className="summary-box"><h3>Request summary</h3><SummaryRow label="Course" value={catalog.courses.find(x=>x.id===data.course)?.name||'—'}/>{data.code==='BTECH'&&<SummaryRow label="Branch" value={catalog.branches.find(x=>x.id===data.branch)?.name==='Other'?data.branchOther:catalog.branches.find(x=>x.id===data.branch)?.name||'—'}/>}<SummaryRow label={data.code==='DPHARM'?'Year':'Semester'} value={catalog.terms.find(x=>x.id===data.term)?.name||'—'}/><SummaryRow label="Subject" value={data.subject==='__other__'?data.subjectOther:catalog.subjects.find(x=>x.id===data.subject)?.name||'—'}/><SummaryRow label="Manual type / pages" value={`${catalog.types.find(x=>x.id===data.manual)?.name||'—'} · ${data.pages||'—'} pages`}/><SummaryRow label="Deadline / pickup" value={`${data.deadline||'—'} · ${data.location||'—'}`}/><SummaryRow label="Reference files" value={`${completedRefs.length} uploaded`}/><SummaryRow label="Indicative estimate" value={pricePerPage===null?'Available after admin review':`₹${(pricePerPage*Number(data.pages||0)).toFixed(2)} · based on the configured per-page rate`}/><p>This estimate uses the live admin pricing rule. ECHO will confirm the final quote with you; work starts only after you accept it. Pay when you receive it. After final quote confirmation, choose 30% advance or full Razorpay payment. Pay on delivery requires Admin approval. after merchant approval.</p></div>}
 {message&&<div className="inline-message">{message}</div>}<div className="wizard-actions">{step>0&&<button className="subtle-button" onClick={()=>setStep(step-1)}><ChevronLeft/> Back</button>}<span className="wizard-spacer"/>{step<4?<button className="button" disabled={!stepsValid()} onClick={()=>setStep(step+1)}>Continue <ChevronRight/></button>:<button className="button" onClick={()=>void submit()} disabled={busy||uploadsBusy||hasFailedUploads}>{busy?'Submitting…':uploadsBusy?'Uploading files…':hasFailedUploads?'Fix failed uploads':'Submit request'} <ArrowUpRight/></button>}</div></div><p className="wizard-safe"><ShieldCheck size={16}/> References are stored privately. Your blank manual is handled separately.</p></div>}
function SummaryRow({label,value}:any){return <div className="summary-row"><span>{label}</span><b>{value}</b></div>}

export function DashboardPage({kind='customer'}:{kind?:'customer'|'writer'|'runner'}){
  const {user,roles}=useAuth();
  const nav=useNavigate();
  const nativeApp=isNativeApp();
  const [apps,setApps]=useState<any[]>([]);
  const [logoutMessage,setLogoutMessage]=useState('');
  const [signingOut,setSigningOut]=useState(false);
  const title=kind==='writer'?'Writer workspace':kind==='runner'?'Delivery workspace':'Your dashboard';
  const handleSignOut=async()=>{if(signingOut)return;setSigningOut(true);setLogoutMessage('');try{await signOut(nav);}catch{setLogoutMessage('Unable to log out. Please try again.');}finally{setSigningOut(false);}};
  useEffect(()=>{if(!supabase||!user)return;const table=kind==='writer'?'writer_applications':kind==='runner'?'delivery_partner_applications':'orders';let query=supabase.from(table).select('*');query=query.eq(kind==='customer'?'customer_id':'user_id',user.id);query.order('created_at',{ascending:false}).then(({data})=>setApps(data??[]));},[kind,user]);

  if(nativeApp&&kind==='customer'){
    const activeOrders=apps.filter(o=>!['completed','cancelled','expired'].includes(String(o.status||'')));
    const recentOrders=apps.slice(0,4);
    const hasWorkerRole=roles.includes('writer')||roles.includes('runner')||roles.includes('admin');
    const firstName=String(user?.user_metadata?.full_name||user?.user_metadata?.name||user?.email?.split('@')[0]||'Student').trim().split(/\s+/)[0];
    return (
      <div className="section-wrap dashboard-wrap native-dashboard-home">
        <div className="native-hero-banner">
          <div>
            <div className="eyebrow">STUDENT HOME</div>
            <h1>Hi, <span>{firstName}.</span></h1>
            <p>{user?.email}</p>
          </div>
          <Link className="button button-small" to="/app/orders/new" onClick={()=>void triggerNativeHaptic('light')}>
            New order <ArrowUpRight size={16}/>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 my-4">
          <MetricCard
            title="ACTIVE ORDERS"
            value={String(activeOrders.length)}
            subtitle="Track quotes & handovers"
            icon={BookOpen}
          />
          <MetricCard
            title="COMPLETED"
            value={String(apps.filter(o => o.status === 'completed').length)}
            subtitle={`${apps.length} total requests`}
            icon={Check}
          />
        </div>

        <section className="dashboard-list">
          <div className="list-heading">
            <div>
              <div className="eyebrow">LIVE TRACKING</div>
              <h2>Active orders</h2>
            </div>
            <Link to="/app/orders" className="text-label-sm font-label text-[var(--lime)] flex items-center gap-1">All orders <ArrowUpRight size={15}/></Link>
          </div>
          {activeOrders.length ? (
            <div className="grid gap-3">
              {activeOrders.slice(0, 3).map(o => (
                <SurfaceCard key={o.id} variant="interactive" onClick={() => nav('/app/orders')}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <b className="font-title text-title-md text-[var(--text)]">Order {String(o.id).slice(0, 8)}</b>
                    <StatusBadge label={formatOrderLifecycleLabel(o)} variant={o.status === 'completed' ? 'success' : 'warning'} />
                  </div>
                  <small className="font-body text-body-md text-[var(--muted)] block">
                    {o.page_count ? `${o.page_count} pages` : 'Manual request'}
                    {o.deadline_at ? ` · Due ${new Date(o.deadline_at).toLocaleDateString('en-IN')}` : ''}
                    {o.pickup_location ? ` · ${o.pickup_location}` : ''}
                  </small>
                </SurfaceCard>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={BookOpen}
              title="No active orders"
              description="Start a manual request to compare writer quotes and track pickup & return."
              action={
                <Link className="button button-small" to="/app/orders/new">
                  Create order <ArrowUpRight size={16}/>
                </Link>
              }
            />
          )}
        </section>

        {recentOrders.length>0&&(
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">HISTORY</div>
                <h2>Recent orders</h2>
              </div>
              <Link to="/app/orders">View all <ArrowUpRight size={15}/></Link>
            </div>
            <div className="native-card-stack">
              {recentOrders.map(o=>(
                <Link className="activity-row" key={o.id} to="/app/orders">
                  <span className="activity-icon"><Clock3 size={17}/></span>
                  <div>
                    <b>Order {String(o.id).slice(0,8)}</b>
                    <small>{o.created_at?new Date(o.created_at).toLocaleDateString('en-IN'):'—'}{o.final_quote?` · ₹${o.final_quote}`:''}</small>
                  </div>
                  <span className="status-tag">{String(o.status||'submitted').replaceAll('_',' ')}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {hasWorkerRole&&(
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">YOUR PORTALS</div>
                <h2>Role workspaces</h2>
              </div>
            </div>
            <div className="native-role-shortcuts">
              {roles.includes('writer')&&<Link className="dash-tile" to="/app/writer"><span>WRITER</span><h3>Writer workspace</h3><p>Quotes, offers &amp; assigned manuals.</p><ArrowUpRight/></Link>}
              {roles.includes('runner')&&<Link className="dash-tile" to="/app/runner"><span>RUNNER</span><h3>Runner workspace</h3><p>Campus pickups, handovers &amp; returns.</p><ArrowUpRight/></Link>}
              {roles.includes('admin')&&<Link className="dash-tile lime-tile" to="/admin"><span>ADMIN</span><h3>Admin console</h3><p>Reviews, quotes, dispatch &amp; payouts.</p><ArrowUpRight/></Link>}
            </div>
          </section>
        )}

        {!hasWorkerRole&&(
          <section className="dashboard-list native-join-bar">
            <div className="list-heading">
              <div>
                <div className="eyebrow">EARN ON CAMPUS</div>
                <h2>Join the team</h2>
              </div>
            </div>
            <div className="native-join-links">
              <Link className="subtle-button" to="/join/writer">Apply as Writer <ArrowUpRight size={15}/></Link>
              <Link className="subtle-button" to="/join/delivery-partner">Apply as Runner <ArrowUpRight size={15}/></Link>
            </div>
          </section>
        )}
      </div>
    );
  }

  return <div className="section-wrap dashboard-wrap"><div className="eyebrow">ECHO WORKSPACE / {kind.toUpperCase()}</div><div className="dash-heading"><div><h1>{title.split(' ')[0]}<br/><span>{title.split(' ').slice(1).join(' ')||'workspace'}</span></h1><p>Signed in as {user?.email}</p></div><button className="subtle-button" disabled={signingOut} onClick={()=>void handleSignOut()}><LogOut size={18}/>{signingOut?'Logging out…':'Log out'}</button></div>{logoutMessage&&<div className="logout-error" role="alert">{logoutMessage}</div>}<div className="dash-grid"><Link className="dash-tile lime-tile" to="/app/orders/new"><span>01 / CUSTOMER</span><BookOpen/><h3>Request a manual</h3><p>Build a request and review your estimate.</p><ArrowUpRight/></Link><Link className="dash-tile" to="/app/writer"><span>02 / WRITER</span><UserRound/><h3>Writer workspace</h3><p>Application status, opportunities and assigned work.</p><ArrowUpRight/></Link><Link className="dash-tile" to="/app/runner"><span>03 / DELIVERY</span><Truck/><h3>Delivery workspace</h3><p>Application status and coordinated handovers.</p><ArrowUpRight/></Link></div><section className="dashboard-list"><div className="list-heading"><div><div className="eyebrow">YOUR ACTIVITY</div><h2>{kind==='customer'?'Recent requests':'Application & work'}</h2></div><Link to="/app/profile">Profile settings <ArrowUpRight size={16}/></Link></div>{apps.length?apps.map((a,i)=><div className="activity-row" key={a.id||i}><span className="activity-icon"><Clock3/></span><div><b>{a.order_number||a.full_name||'Application'}</b><small>{a.created_at?new Date(a.created_at).toLocaleDateString():'Status'}</small></div><span className="status-tag">{String(a.status||'pending_verification').replaceAll('_',' ')}</span></div>):<div className="empty-state"><div className="category-icon"><Sparkles/></div><h3>Nothing to show yet</h3><p>Once your request or application is submitted, updates will appear here.</p></div>}</section>{roles.includes('admin')&&<Link className="admin-link" to="/admin">Open admin console ↗</Link>}</div>
}

export function ProfilePage(){const {user}=useAuth();const nav=useNavigate();const [logoutMessage,setLogoutMessage]=useState('');const [signingOut,setSigningOut]=useState(false);const handleSignOut=async()=>{if(signingOut)return;setSigningOut(true);setLogoutMessage('');try{await signOut(nav);}catch{setLogoutMessage('Unable to log out. Please try again.');}finally{setSigningOut(false);}};return <PageFrame eyebrow="ACCOUNT / PROFILE" title={<>Your account,<br/><span>your settings.</span></>} intro="Account security and profile controls for your ECHO identity."><div className="pricing-note"><UserRound/><div><h3>{user?.email}</h3><p>Signed in securely with Supabase Auth.</p></div></div><button className="button" disabled={signingOut} onClick={()=>void handleSignOut()}><LogOut size={18}/>{signingOut?'Logging out…':'Log out'}</button>{logoutMessage&&<div className="logout-error" role="alert">{logoutMessage}</div>}</PageFrame>}
export function AdminPage(){const [counts,setCounts]=useState({writers:0,runners:0,orders:0});const [apps,setApps]=useState<any[]>([]);const [msg,setMsg]=useState('');useEffect(()=>{if(!supabase)return;Promise.all([supabase.from('writer_applications').select('id,status,full_name,created_at').eq('status','pending_verification'),supabase.from('delivery_partner_applications').select('id,status,full_name,created_at').eq('status','pending_verification'),supabase.from('orders').select('id,status,created_at')]).then(([w,r,o])=>{setCounts({writers:w.data?.length||0,runners:r.data?.length||0,orders:o.data?.length||0});setApps([...(w.data||[]).map(x=>({...x,type:'Writer'})),...(r.data||[]).map(x=>({...x,type:'Delivery partner'}))]);});},[]);const review=async(id:string,type:string,status:string)=>{if(!supabase)return;const table=type==='Writer'?'writer_applications':'delivery_partner_applications';const {error}=await supabase.from(table).update({status,reviewed_at:new Date().toISOString()}).eq('id',id);setMsg(error?error.message:`Updated application to ${status.replaceAll('_',' ')}.`);if(!error)setApps(x=>x.filter(a=>a.id!==id));};return <div className="section-wrap dashboard-wrap"><div className="eyebrow">RESTRICTED / ADMIN</div><div className="dash-heading"><div><h1>Admin<br/><span>console.</span></h1><p>Review queue and platform activity.</p></div><LockKeyhole/></div><div className="metric-grid">{[['Pending writers',counts.writers],['Pending delivery',counts.runners],['Total orders',counts.orders]].map(([x,n])=><div className="metric" key={x}><span>{x}</span><b>{n}</b></div>)}</div><section className="dashboard-list"><div className="list-heading"><h2>Applications to review</h2></div>{apps.length?apps.map(a=><div className="review-row" key={a.id}><div><span className="pill">{a.type}</span><b>{a.full_name}</b><small>{new Date(a.created_at).toLocaleDateString()}</small></div><div><button onClick={()=>void review(a.id,a.type,'approved')}>Approve</button><button onClick={()=>void review(a.id,a.type,'rejected')}>Reject</button></div></div>):<div className="empty-state"><h3>Queue is clear</h3><p>New applications will appear here after submission.</p></div>}{msg&&<div className="inline-message">{msg}</div>}</section></div>}
export function AdminCataloguePage(){
 const [courses,setCourses]=useState<any[]>([]);const [branches,setBranches]=useState<any[]>([]);const [terms,setTerms]=useState<any[]>([]);const [subjects,setSubjects]=useState<any[]>([]);const [course,setCourse]=useState('');const [branch,setBranch]=useState('');const [term,setTerm]=useState('');const [name,setName]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const loadBase=async()=>{if(!supabase)return;const {data}=await supabase.from('courses').select('id,code,name').eq('active',true).order('name');setCourses(data??[]);if(!course&&data?.length)setCourse(data[0].id);};
 useEffect(()=>{void loadBase();},[]);
 useEffect(()=>{if(!supabase||!course){setBranches([]);setTerms([]);return;}Promise.all([supabase.from('course_branches').select('id,name').eq('course_id',course).eq('active',true).order('sort_order'),supabase.from('terms').select('id,name,branch_id').eq('course_id',course).eq('active',true).order('sort_order')]).then(([b,t])=>{setBranches(b.data??[]);setTerms(t.data??[]);setBranch('');setTerm('');});},[course]);
 useEffect(()=>{if(!supabase||!course||!term){setSubjects([]);return;}let q=supabase.from('subjects').select('id,name,active').eq('term_id',term).order('name');q.then(({data})=>setSubjects(data??[]));},[course,branch,term]);
 const selected=courses.find(c=>c.id===course);const visibleTerms=selected?.code==='BTECH'?terms.filter(t=>t.branch_id===branch):terms.filter(t=>!t.branch_id);const add=async(e:React.FormEvent)=>{e.preventDefault();if(!supabase||!course||!term||!name.trim()||(selected?.code==='BTECH'&&!branch))return;setBusy(true);const {error}=await supabase.from('subjects').insert({term_id:term,name:name.trim(),active:true});setBusy(false);if(error)setMessage(error.message);else{setMessage('Subject added to the live catalogue.');setName('');const {data}=await supabase.from('subjects').select('id,name,active').eq('term_id',term).order('name');setSubjects(data??[]);}};
 const deactivate=async(id:string)=>{if(!supabase)return;const {error}=await supabase.from('subjects').update({active:false}).eq('id',id);setMessage(error?error.message:'Subject removed from customer choices.');if(!error)setSubjects(s=>s.map(x=>x.id===id?{...x,active:false}:x));};
 return <section className="section-wrap catalogue-admin"><div className="list-heading"><div><div className="eyebrow">ADMIN / COURSE CATALOGUE</div><h2>Manage subjects</h2></div><span className="pill">DATABASE CATALOGUE</span></div><p className="catalogue-intro">Only B.Pharm, D.Pharm and B.Tech are seeded. Subject rows start empty; add the approved catalogue for each term and B.Tech branch here.</p><div className="catalogue-controls"><div className="field"><label>Course</label><select value={course} onChange={e=>setCourse(e.target.value)}>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>{selected?.code==='BTECH'&&<div className="field"><label>Branch</label><select value={branch} onChange={e=>{setBranch(e.target.value);setTerm('');}}><option value="">Choose branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}<div className="field"><label>{selected?.code==='DPHARM'?'Year':'Semester'}</label><select value={term} onChange={e=>setTerm(e.target.value)}><option value="">Choose term</option>{visibleTerms.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div></div><form className="catalogue-add" onSubmit={add}><div className="field"><label>Subject name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Enter verified subject name" required/></div><button className="button" disabled={busy||!term||(selected?.code==='BTECH'&&!branch)}>{busy?'Saving…':'Add subject'} <ArrowUpRight/></button></form>{message&&<div className="inline-message">{message}</div>}<div className="catalogue-list">{subjects.length?subjects.map(s=><div className="activity-row" key={s.id}><span className="activity-icon"><BookOpen size={16}/></span><div><b>{s.name}</b><small>{s.active?'Available to customers':'Inactive'}</small></div>{s.active&&<button className="subtle-button" onClick={()=>void deactivate(s.id)}>Remove</button>}</div>):<div className="empty-state"><h3>No subjects configured</h3><p>Add real approved subjects for this selection. Nothing is prefilled or fabricated.</p></div>}</div></section>
}

export function DownloadPage() {
  const {
    manifest,
    loadingManifest,
    hasPublishedApk,
    apkSizeLabel,
    apkDownloadHref,
    apkFilename,
  } = useAndroidReleaseManifest();
  const [copiedSha, setCopiedSha] = useState(false);

  const copyChecksum = async () => {
    if (!hasPublishedApk || !manifest?.sha256 || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(manifest.sha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 2400);
    } catch {
      // Clipboard may be unavailable in restricted browsers.
    }
  };

  return (
    <PageFrame
      eyebrow="ANDROID APP / OFFICIAL DIRECT RELEASE"
      title={<>ECHO SCRIBE<br /><span>for Android.</span></>}
      intro="Download the official ECHO SCRIBE Android app directly from echoscribe.shop or via Uptodown, with transparent release verification and package details."
    >
      <div className="download-hero-card">
        <div className="download-hero-head">
          <div>
            <span className="pill">PACKAGE: shop.echoscribe.app</span>
            <h2>
              {hasPublishedApk && manifest
                ? `v${manifest.versionName} (Build ${manifest.versionCode})`
                : loadingManifest
                  ? 'Checking latest release…'
                  : 'Direct Release Publishing Soon'}
            </h2>
            <p>
              {hasPublishedApk
                ? 'Signed Direct Release APK verified against the official ECHO SCRIBE release manifest.'
                : 'The signed Direct Release APK and SHA-256 verification checksum will appear here as soon as the production Direct Release build is published.'}
            </p>
          </div>
          <div className="category-icon">
            <Smartphone size={28} />
          </div>
        </div>

        <div className="download-meta-grid">
          <div className="download-meta-cell">
            <small>PACKAGE ID</small>
            <b>shop.echoscribe.app</b>
          </div>
          <div className="download-meta-cell">
            <small>MIN ANDROID</small>
            <b>Android 6.0+ (API 23)</b>
          </div>
          <div className="download-meta-cell">
            <small>TARGET SDK</small>
            <b>Android 15 (API 35)</b>
          </div>
          <div className="download-meta-cell">
            <small>DIRECT APK SIZE</small>
            <b>{hasPublishedApk && apkSizeLabel ? apkSizeLabel : 'Pending release artifact'}</b>
          </div>
        </div>

        {hasPublishedApk && manifest ? (
          <>
            <div className="download-checksum-box">
              <div>
                <small>APK SHA-256 CHECKSUM ({apkFilename})</small>
                <code className="break-all block text-xs">{manifest.sha256}</code>
              </div>
              <button type="button" className="subtle-button" onClick={() => void copyChecksum()}>
                <Copy size={15} /> {copiedSha ? 'Copied' : 'Copy SHA-256'}
              </button>
            </div>
            <div className="download-actions-row">
              <a className="button" href={apkDownloadHref} download={apkFilename}>
                <Download size={18} /> Download Direct APK ({apkSizeLabel || 'APK'})
              </a>
              <Link className="subtle-button" to="/login">
                Continue on Web App <ArrowUpRight size={16} />
              </Link>
            </div>
            {manifest.releaseNotes.length > 0 && (
              <div className="download-notes-box">
                <small>WHAT’S NEW IN v{manifest.versionName}</small>
                <ul>
                  {manifest.releaseNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <div className="inline-message" role="status">
            Official Direct APK downloads are served strictly after cryptographic signing and SHA-256 verification. You can use the full ECHO SCRIBE web app immediately while the signed APK is published.
          </div>
        )}

        {!hasPublishedApk && (
          <div className="download-actions-row">
            <Link className="button" to="/login">
              Use ECHO SCRIBE Web App <ArrowUpRight size={18} />
            </Link>
            <Link className="subtle-button" to="/how-it-works">
              How ECHO SCRIBE works <ArrowRight size={16} />
            </Link>
          </div>
        )}
      </div>

      <div className="download-channels-grid">
        <article className="pricing-note">
          <div className="category-icon"><ShieldCheck /></div>
          <div>
            <h3>Official Direct APK &amp; Uptodown</h3>
            <p>
              Both echoscribe.shop/download and Uptodown distribute the identical Direct Release APK signed with ECHO SCRIBE’s dedicated Direct Release certificate. Direct builds verify future updates over HTTPS with SHA-256 before installing.
            </p>
          </div>
          <span className="pill">DIRECT / UPTODOWN</span>
        </article>
        <article className="pricing-note">
          <div className="category-icon"><Clock3 /></div>
          <div>
            <h3>Google Play Store</h3>
            <p>
              A dedicated Google Play distribution build with Play App Signing and Play In-App Updates is prepared separately and will be linked here once published on Google Play.
            </p>
          </div>
          <span className="pill">COMING SOON</span>
        </article>
      </div>

      <div className="feature-list">
        {[
          ['01', 'Download only from official channels', 'Only install ECHO SCRIBE from https://www.echoscribe.shop/download, Uptodown, or the official Google Play Store listing. Never install modified APKs.'],
          ['02', 'Allow "Install unknown apps" once', 'On Android 8+, tap the downloaded .apk file and allow your browser or Uptodown app permission to install apps from this source when prompted.'],
          ['03', 'Check app identity & permissions', 'Confirm the app name is ECHO SCRIBE (shop.echoscribe.app). Only Internet, Network State, Notifications (optional), and Direct Update Installer permissions are declared.'],
          ['04', 'Support & transparency', `Need help installing or verifying a build? Contact ${BUSINESS_CONTACT_EMAIL} or review our Privacy Policy and Terms of Service.`],
        ].map(([n, t, d]) => (
          <div className="feature-row" key={n}>
            <span>{n}</span>
            <div><h3>{t}</h3><p>{d}</p></div>
            <ArrowUpRight />
          </div>
        ))}
      </div>

      <div className="download-legal-strip">
        <Link className="subtle-button" to="/privacy">Privacy Policy <ArrowUpRight size={15} /></Link>
        <Link className="subtle-button" to="/terms">Terms &amp; Refunds <ArrowUpRight size={15} /></Link>
        <Link className="subtle-button" to="/about">About ECHO SCRIBE <ArrowUpRight size={15} /></Link>
        <a className="subtle-button" href={`mailto:${BUSINESS_CONTACT_EMAIL}`}>Support · {BUSINESS_CONTACT_EMAIL}</a>
      </div>
    </PageFrame>
  );
}

export function LegalPage({kind}:{kind:'terms'|'privacy'}){const terms=kind==='terms';return <PageFrame eyebrow={`ECHO SCRIBE / ${terms?'TERMS':'PRIVACY'}`} title={terms?<>Use ECHO<br/><span>thoughtfully.</span></>:<>Your details<br/><span>stay yours.</span></>} intro={terms?'These plain-language terms explain what to expect while using the ECHO SCRIBE campus service.':'We collect only the account, application and order details needed to operate the service.'}><div className="legal-copy"><h3>{terms?'Service & confirmation':'Information we handle'}</h3><p>{terms?'Submitting a request is not a confirmed order. ECHO will review scope and provide a final quote; work begins only after you confirm it. Cancellations and Razorpay refunds are reviewed by the ECHO admin team based on order stage, with approved refunds issued back to the original payment method.':'Account details come from your sign-in provider. You provide application, order, pickup and reference information as needed.'}</p><h3>{terms?'Physical materials':'Storage & access'}</h3><p>{terms?'Reference uploads are source material. A blank physical manual is coordinated separately through campus pickup. The four physical handovers are recorded with an expiring QR or one-time code.':'Order references and uploaded application samples are stored in private buckets. Access is restricted to the account owner and authorised administrators or assigned service participants. Do not upload unrelated sensitive information.'}</p><h3>Questions &amp; account deletion</h3><p>For help with an account or request, contact support@echoscribe.shop. You can also request account deletion directly inside Account Settings (/app/profile#account-settings) or by emailing support@echoscribe.shop from your registered email; completed transaction ledger records required for accounting compliance are retained anonymized.</p></div></PageFrame>}
function PageFrame({eyebrow,title,intro,children}:any){return <div className="section-wrap page-frame"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{intro&&<p className="page-intro">{intro}</p>}<div className="page-content">{children}</div></div>}
