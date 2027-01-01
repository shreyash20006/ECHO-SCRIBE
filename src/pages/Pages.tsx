import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronLeft, ChevronRight, Clock3, Copy, Download, Eye, EyeOff, LockKeyhole, LogOut, ShieldCheck, Smartphone, Sparkles, Truck, UserRound } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { ensureUserProfile } from '../lib/profileBootstrap';
import { triggerOrderLifecycleEmail } from '../lib/orderEmails';
import { getCachedCatalogueSnapshot, invalidateCatalogueCache } from '../lib/catalogueCache';
import { getAuthEmailRedirectUrl, isNativeApp, registerBackOverlayHandler, setActiveWorkflowGuard, startGoogleOAuth, startMicrosoftOAuth, subscribeNetworkStatus } from '../lib/nativeBridge';
import { getPostLoginLandingPath } from '../lib/postLoginLanding';
import { CampusLoggedInBar } from '../components/CampusLoggedInBar';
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
import { BrandedSplashScreen } from '../components/BrandedSplashScreen';
import { LoginBackdrop3D } from '../components/LoginBackdrop3D';
import { EchoAuthStagePanel } from '../components/EchoAuthStagePanel';
import { EchoTwofoldOtp, type EchoOtpVisualState } from '../components/EchoTwofoldOtp';
import { ECHO_AVATAR_PRESETS, getEchoAvatarDataUrl } from '../lib/echoAvatars';
import { BUSINESS_CONTACT_EMAIL, BUSINESS_WEBSITE_URL } from '../components/FounderSection';
import { StudentReferenceUploader, type UploadedReferenceItem } from '../components/StudentReferenceUploader';
import { formatApkBytes, validateUpdateManifest, type UpdateManifest } from '../lib/appUpdateCore.js';
import { MetricCard, SurfaceCard, StatusBadge, EmptyState, StepIndicator } from '../components/ui/AppStitchUIComponents';
import { StudentMentorshipHub } from '../components/StudentMentorshipHub';
import { StudentConsoleShell } from '../components/StudentConsoleShell';
import { CampusRelaySection } from '../components/CampusRelaySection';
import ScrollStory from '../components/ScrollStory';
import { PricingLockedGate, PricingRatesContent } from './PricingRatesPage';
export { PricingRatesPage } from './PricingRatesPage';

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

export function LandingPage() {
  const { user, roles, loading: authLoading } = useAuth();
  const [animateFirstVisit, setAnimateFirstVisit] = useState(false);
  const [isAuthCallback] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash || '';
    return params.has('code') || /(?:^|[#&])(access_token|refresh_token)=/.test(hash);
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (window.sessionStorage.getItem('echo-scribe-home-intro') === '1') return;
      window.sessionStorage.setItem('echo-scribe-home-intro', '1');
      setAnimateFirstVisit(true);
    } catch {
      // Keep the home page immediately available when session storage is blocked.
    }
  }, []);
  if (!isNativeApp() && isAuthCallback) {
    if (authLoading) {
      return <BrandedSplashScreen message="Signing you in…" />;
    }
    if (user) {
      return <Navigate to={getPostLoginLandingPath(roles)} replace />;
    }
  }
  if (isNativeApp()) {
    if (authLoading) {
      return <div className="state-screen native-loading-screen">Checking your ECHO account…</div>;
    }
    if (user) {
      const landingPath = getPostLoginLandingPath(roles);
      if (landingPath !== '/') {
        return <Navigate to={landingPath} replace />;
      }
      return (
        <section className="section-wrap native-welcome-wrap">
          <CampusLoggedInBar />
          <div className="native-welcome-actions" style={{ marginTop: 18 }}>
            <Link className="button full" to="/app">Open Campus Home</Link>
          </div>
        </section>
      );
    }
    return (
      <section className={`section-wrap native-welcome-wrap${animateFirstVisit ? ' homepage-intro' : ''}`}>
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
          <div className="native-highlight-pill"><ShieldCheck size={16} /> <span>Cashfree protected checkout</span></div>
        </div>
        <div className="native-welcome-links">
          <Link to="/how-it-works">How it works <ChevronRight size={15} /></Link>
          <Link to="/about">About us <ChevronRight size={15} /></Link>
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
const HOME_FAQ_ITEMS: [string, string][] = [
  ['Do I send my blank manual?', 'No. Upload reference material and instructions only. A campus runner coordinates collection of the blank physical manual separately.'],
  ['When does work begin?', 'After we review your request and you confirm the final quote. Submitting an estimate request does not start work.'],
  ['Can I apply from another college?', 'Yes. Writer and delivery partner applications are open to people from other colleges and outside campus, subject to review.'],
];

function FaqAccordion({ items = HOME_FAQ_ITEMS }: { items?: [string, string][] }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  return (
    <div className="faq-list">
      {items.map(([q, a], idx) => {
        const isOpen = openIdx === idx;
        const panelId = `echo-faq-panel-${idx}`;
        return (
          <div className={`faq-item${isOpen ? ' is-open' : ''}`} key={q}>
            <button
              type="button"
              className="faq-trigger"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpenIdx(prev => (prev === idx ? null : idx))}
            >
              <span>{q}</span>
              <span className="faq-plus" aria-hidden="true">+</span>
            </button>
            <div id={panelId} className="faq-panel" aria-hidden={!isOpen}>
              <div className="faq-panel-inner">
                <p>{a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

  const primaryTarget = user ? '/app/orders/new' : '/login';
  return (
    <>
      {user ? <CampusLoggedInBar /> : null}
      <ScrollStory
        links={{
          order: primaryTarget,
          how: '#how-it-works',
          writer: '/join/writer',
          start: primaryTarget,
        }}
      />
      <section id="faq" className="section-wrap faq-block">
        <div className="eyebrow">GOOD QUESTIONS / 04</div>
        <div className="section-heading">
          <h2>Before you<br /><span>jump in.</span></h2>
          <p>Clear answers, so you know what to expect.</p>
        </div>
        <FaqAccordion />
      </section>
    </>
  );
}

export function LegacyLandingSections({ animateFirstVisit = false }: { animateFirstVisit?: boolean }) {
  return <><section className={animateFirstVisit ? 'hero section-wrap homepage-intro' : 'hero section-wrap'}><div className="hero-copy"><div className="eyebrow"><span className="pulse"/> CAMPUS SERVICE, REIMAGINED</div><h1>Skip the writing.<br/><span>Or get paid</span><br/>for it.</h1><p className="hero-lede">A student-powered campus service for handwritten manuals, dependable handovers, and flexible work that fits your semester.</p><div className="hero-actions"><Link className="button" to="/login">Order a manual <ArrowUpRight/></Link><Link className="text-link" to="/how-it-works">How it works <ArrowRight size={15}/></Link></div><div className="social-proof"><div className="avatar-stack"><span>A</span><span>R</span><span>S</span></div><span>Built around real student schedules · <Link className="hero-inline-link" to="/join/writer">Become a writer →</Link></span></div></div><div className="hero-art"><div className="hero-note note-top"><Sparkles size={15}/> MADE FOR CAMPUS LIFE</div><div className="hero-card"><div className="card-top"><span>FIELD NOTE / 001</span><span className="card-dot"/></div><div className="scribble-line l1"/><div className="scribble-line l2"/><div className="scribble-line l3"/><div className="scribble-line l4"/><div className="card-stamp">ECHO<br/>SCRIBE<span>✳</span></div><div className="card-bottom"><span>YOUR SEMESTER, UNSTUCK.</span><ArrowDownRight size={20}/></div></div><div className="hero-note note-bottom">A BETTER WAY TO GET IT DONE <span>↗</span></div><div className="shape-star">✳</div></div><div className="hero-index"><span>01 / 04</span><span>SCROLL TO EXPLORE ↓</span></div></section><section className="ticker" aria-label="ECHO SCRIBE highlights"><div className="ticker-track"><div className="ticker-group">{['STUDENT POWERED','CAMPUS READY','IDEAS TO INK','YOUR WORK, YOUR WAY','MADE FOR STUDENTS','YOUR SEMESTER, UNSTUCK','BUILT ON CAMPUS'].map(phrase=><span className="ticker-item" key={phrase}>{phrase} <b aria-hidden="true">✳</b></span>)}</div><div className="ticker-group" aria-hidden="true">{['STUDENT POWERED','CAMPUS READY','IDEAS TO INK','YOUR WORK, YOUR WAY','MADE FOR STUDENTS','YOUR SEMESTER, UNSTUCK','BUILT ON CAMPUS'].map(phrase=><span className="ticker-item" key={`dup-${phrase}`}>{phrase} <b>✳</b></span>)}</div></div></section><section className="section-wrap section-block"><div className="section-heading"><div><div className="eyebrow">THE ECHO WAY / 01</div><h2>More time for<br/><span>what matters.</span></h2></div><p>Good support should feel straightforward. Pick the service you need, see what happens next, and keep every step in one place.</p></div><div className="category-grid">{categories.map(({n,title,text,icon:Icon})=><article className="category-card" key={n}><div className="category-head"><span>{n} — SERVICES</span><Icon size={22}/></div><div className="category-icon"><Icon size={27}/></div><h3>{title}</h3><p>{text}</p><Link to={n==='03'?'/join/writer':'/how-it-works'}>Explore <ArrowUpRight size={17}/></Link></article>)}</div></section><section className="dark-band"><div className="section-wrap dark-inner"><div><div className="eyebrow light">NO GUESSWORK / JUST NEXT STEPS</div><h2>From request<br/>to <span>done.</span></h2></div><div className="steps-list">{[['01','Tell us what you need','Choose your course, manual type, timeline and pickup details.'],['02','Review your estimate','Share reference material and see an estimate before you submit.'],['03','Confirm the final quote','We confirm scope and pricing with you before any work starts.']].map(([n,t,d])=><div className="step-row" key={n}><span>{n}</span><div><h3>{t}</h3><p>{d}</p></div><ArrowUpRight size={19}/></div>)}</div></div></section><CampusRelaySection /><section className="section-wrap section-block why-grid"><div><div className="eyebrow">WHY ECHO / 03</div><h2>Made for the<br/><span>in-between.</span></h2><p className="body-copy">The packed weeks, the practicals, the commute, the deadlines that bunch up. ECHO is designed around the real rhythm of student life.</p><Link className="text-link" to="/how-it-works">See how it works <ArrowRight/></Link></div><div className="why-poster"><span>LESS<br/>CHAOS.</span><span className="poster-star">✳</span><span>MORE<br/>MOMENTUM.</span><small>ECHO SCRIBE / CAMPUS SERVICE</small></div></section><section id="faq" className="section-wrap faq-block"><div className="eyebrow">GOOD QUESTIONS / 04</div><div className="section-heading"><h2>Before you<br/><span>jump in.</span></h2><p>Clear answers, so you know what to expect.</p></div><div className="faq-list">{[['Do I send my blank manual?','No. Upload reference material and instructions only. A campus runner coordinates collection of the blank physical manual separately.'],['When does work begin?','After we review your request and you confirm the final quote. Submitting an estimate request does not start work.'],['Can I apply from another college?','Yes. Writer and delivery partner applications are open to people from other colleges and outside campus, subject to review.']].map(([q,a])=><details key={q}><summary>{q}<span>+</span></summary><p>{a}</p></details>)}</div></section><section className="cta-strip section-wrap"><div><div className="eyebrow">YOUR SEMESTER, YOUR CALL</div><h2>Ready when<br/>you are.</h2></div><div className="cta-buttons"><Link to="/login" className="button">Get started <ArrowUpRight/></Link><Link to="/join/writer" className="text-link">Become a writer <ArrowRight/></Link></div><span className="cta-star">✳</span></section></>;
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
            ['01', 'Campus-first coordination', 'ECHO SCRIBE is built around student coursework schedules and flexible student earning opportunities on campus.'],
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
    </>
  );
}

export function InfoPage(){return <PageFrame eyebrow="HOW IT WORKS / 01" title={<>A clear path<br/><span>from here.</span></>} intro="ECHO helps students coordinate handwritten manual services and campus handovers in a few simple steps."><div className="feature-list">{[['01','Start with the details','Choose a course and manual type, add your deadline and pickup location.'],['02','Share the right material','Upload source notes or reference files. Please do not upload a blank physical manual.'],['03','Review and confirm','We review the request, then share a final quote for your confirmation before work begins.'],['04','Track the handovers','The team coordinates collection, writing and return. Secure verification is being rolled out with the backend workflows.']].map(([n,t,d])=><div className="feature-row" key={n}><span>{n}</span><div><h3>{t}</h3><p>{d}</p></div><ArrowUpRight/></div>)}</div></PageFrame>}
export function PricingPage() {
  const { user, loading } = useAuth();
  if (loading) {
    return <PageFrame eyebrow="PRICING / MEMBER RATES" title={<>Know what<br /><span>comes next.</span></>} intro="Loading live rates…"><div className="state-screen">Checking your session…</div></PageFrame>;
  }
  if (!user) {
    return (
      <PageFrame
        eyebrow="PRICING / SIGN IN REQUIRED"
        title={<>Member-only<br /><span>live pricing.</span></>}
        intro="Sign in with your ECHO SCRIBE account to view exact per-page rates, PPT deck packages, campus delivery charges, mentorship fees, and our instant calculator."
      >
        <PricingLockedGate />
      </PageFrame>
    );
  }
  return (
    <PageFrame
      eyebrow="PRICING / LIVE RATE CARD"
      title={<>Transparent<br /><span>live rates.</span></>}
      intro="Synced live from ECHO SCRIBE pricing rules. Final quote is always confirmed before any work begins."
    >
      <PricingRatesContent />
    </PageFrame>
  );
}

export function LoginPage() {
  const { user, roles, loading: authLoading, refreshSession } = useAuth();
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('next') || '';
  const oauthErrorFlag = searchParams.get('oauth_error') === '1';
  const initialMode = searchParams.get('mode');
  const initialSignup = initialMode === 'signup';
  const [localSignupMode, setLocalSignupMode] = useState(initialSignup);
  const signupMode = localSignupMode;

  const [signInMethod, setSignInMethod] = useState<'password' | 'otp'>('password');
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [otpVerifyType, setOtpVerifyType] = useState<'email' | 'signup'>('email');

  const [email, setEmail] = useState('');
  const [sentEmail, setSentEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpVisualState, setOtpVisualState] = useState<EchoOtpVisualState>('idle');
  const [otpRejectedCode, setOtpRejectedCode] = useState('');
  const [previewAvatarUrl, setPreviewAvatarUrl] = useState('');
  const [previewAvatarZoom, setPreviewAvatarZoom] = useState(1);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [stage, setStage] = useState<'start' | 'otp' | 'forgot' | 'forgot_reset' | 'forgot_done'>(
    initialMode === 'reset' ? 'forgot_reset' : 'start',
  );
  const [busyAction, setBusyAction] = useState<'idle' | 'google' | 'microsoft' | 'send' | 'verify' | 'password'>('idle');
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'info' | 'error'>('info');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const flowEpochRef = useRef(0);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const verifyButtonRef = useRef<HTMLButtonElement | null>(null);

  let nextPath = '/login';
  let hasExplicitNext = false;
  let callbackError = '';
  try {
    const target = new URL(requested || '/login', location.origin);
    callbackError =
      target.searchParams.get('error_description')
      || target.searchParams.get('error')
      || searchParams.get('error_description')
      || searchParams.get('error')
      || '';
    if (requested && target.origin === location.origin && /^\/(app|admin)(\/|$)/.test(target.pathname)) {
      target.searchParams.delete('error');
      target.searchParams.delete('error_code');
      target.searchParams.delete('error_description');
      nextPath = `${target.pathname}${target.search}${target.hash}`;
      hasExplicitNext = true;
    }
  } catch {
    // Keep safe /login fallback for malformed next parameter.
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
      setMessage('Social sign-in could not finish. Please try again or continue with your email verification code.');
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
    setOtpVisualState('idle');
    setOtpRejectedCode('');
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
    if (authLoading) {
      return <BrandedSplashScreen message="Signing you in…" />;
    }
    const landingTarget = hasExplicitNext ? nextPath : getPostLoginLandingPath(roles);
    return <Navigate to={landingTarget} replace />;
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

  const microsoft = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction('microsoft');
    setMessage('');
    setMessageKind('info');
    try {
      const { error } = await startMicrosoftOAuth(nextPath);
      if (mountedRef.current && error) {
        setMessageKind('error');
        setMessage(error.message);
      }
    } catch (err) {
      if (mountedRef.current) {
        setMessageKind('error');
        setMessage(err instanceof Error ? err.message : 'Microsoft sign-in could not finish. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusyAction('idle');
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
      if (isResend && otpVerifyType === 'signup' && supabase) {
        const { error: resendError } = await supabase.auth.resend({
          type: 'signup',
          email: emailCheck.email,
          options: { emailRedirectTo: getAuthEmailRedirectUrl(nextPath) },
        });
        if (!mountedRef.current || flowEpochRef.current !== epoch) return;
        if (resendError) {
          void triggerNativeHaptic('error');
          setMessageKind('error');
          setMessage(mapOtpSendError(resendError));
          return;
        }
        void triggerNativeHaptic('light');
        setSentEmail(emailCheck.email);
        setEmail(emailCheck.email);
        setOtp('');
        setStage('otp');
        setResendCooldown(60);
        setMessageKind('info');
        setMessage(`A fresh ${OTP_LENGTH}-digit verification code was sent to ${emailCheck.email}.`);
        return;
      }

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
      setOtpVerifyType('email');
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

  const passwordSignIn = async () => {
    if (inFlightRef.current) return;
    const emailCheck = validateEmailInput(normalizedEmail);
    if (!emailCheck.ok) {
      setMessageKind('error');
      setMessage(emailCheck.error);
      return;
    }
    if (password.length < 6) {
      setMessageKind('error');
      setMessage('Enter your password (minimum 6 characters).');
      return;
    }
    if (!isOnline) {
      setMessageKind('error');
      setMessage('You are offline. Reconnect to the internet to sign in.');
      return;
    }
    if (!supabase) {
      setMessageKind('error');
      setMessage('Authentication service is currently unavailable.');
      return;
    }
    const epoch = ++flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('password');
    setMessage('');
    setMessageKind('info');
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailCheck.email,
        password,
      });
      if (!mountedRef.current || flowEpochRef.current !== epoch) return;
      if (error) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(
          /email not confirmed/i.test(error.message)
            ? `Your email address is not verified yet. Request an ${OTP_LENGTH}-digit verification code below.`
            : 'Invalid email or password. Double-check your credentials or continue with Email OTP.',
        );
        return;
      }
      if (!data.session) {
        setMessageKind('error');
        setMessage('Could not establish session. Try signing in with an Email OTP code.');
        return;
      }
      const profileResult = await ensureUserProfile(supabase, data.session.user);
      if (!profileResult.ok) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(profileResult.message);
        return;
      }
      void triggerNativeHaptic('success');
      await refreshSession().catch(() => {});
      // Redirect is handled declaratively once authLoading settles using `replace: true`
      // so /login is not left behind in browser history and roles are always hydrated first.
    } catch (err) {
      console.warn('[ECHO Auth]', safeAuthDiagnostic('password_signin_unexpected', err));
      if (mountedRef.current && flowEpochRef.current === epoch) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage('Sign-in failed. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  const passwordSignUp = async () => {
    if (inFlightRef.current) return;
    if (!fullName.trim() || fullName.trim().length < 2) {
      setMessageKind('error');
      setMessage('Enter your full name.');
      return;
    }
    const emailCheck = validateEmailInput(normalizedEmail);
    if (!emailCheck.ok) {
      setMessageKind('error');
      setMessage(emailCheck.error);
      return;
    }
    const cleanPhone = mobileNumber.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setMessageKind('error');
      setMessage('Enter a valid 10-digit mobile number.');
      return;
    }
    if (password.length < 8) {
      setMessageKind('error');
      setMessage('Create a password with at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setMessageKind('error');
      setMessage('Passwords do not match.');
      return;
    }
    if (!termsAccepted) {
      setMessageKind('error');
      setMessage('Please accept the Terms & Conditions and Privacy Policy to create an account.');
      return;
    }
    if (!isOnline) {
      setMessageKind('error');
      setMessage('You are offline. Reconnect to create your account.');
      return;
    }
    if (!supabase) {
      setMessageKind('error');
      setMessage('Registration service is currently unavailable.');
      return;
    }
    const epoch = ++flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('password');
    setMessage('');
    setMessageKind('info');
    try {
      const { data, error } = await supabase.auth.signUp({
        email: emailCheck.email,
        password,
        options: {
          emailRedirectTo: getAuthEmailRedirectUrl(nextPath),
          data: {
            full_name: fullName.trim(),
            phone: cleanPhone,
          },
        },
      });
      if (!mountedRef.current || flowEpochRef.current !== epoch) return;
      if (error) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(mapOtpSendError(error));
        return;
      }
      if (data.session) {
        const profileResult = await ensureUserProfile(supabase, data.session.user);
        if (!profileResult.ok) {
          void triggerNativeHaptic('error');
          setMessageKind('error');
          setMessage(profileResult.message);
          return;
        }
        void triggerNativeHaptic('success');
        await refreshSession().catch(() => {});
        return;
      }
      void triggerNativeHaptic('light');
      setSentEmail(emailCheck.email);
      setEmail(emailCheck.email);
      setOtpVerifyType('signup');
      setOtp('');
      setStage('otp');
      setResendCooldown(60);
      setMessageKind('info');
      setMessage(`Enter the ${OTP_LENGTH}-digit verification code sent to ${emailCheck.email} to activate your account.`);
    } catch (err) {
      console.warn('[ECHO Auth]', safeAuthDiagnostic('password_signup_unexpected', err));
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

  const sendRecoveryCode = async (isResend = false) => {
    if (inFlightRef.current) return;
    if (isResend && resendCooldown > 0) return;
    const target = isResend ? activeOtpEmail : normalizedEmail;
    const emailCheck = validateEmailInput(target);
    if (!emailCheck.ok) {
      setMessageKind('error');
      setMessage(emailCheck.error);
      return;
    }
    if (!isOnline || !supabase) {
      setMessageKind('error');
      setMessage(!isOnline ? 'You are offline. Reconnect to reset your password.' : 'Auth service unavailable.');
      return;
    }
    const epoch = ++flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('send');
    setMessage('');
    setMessageKind('info');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(emailCheck.email, {
        redirectTo: getAuthEmailRedirectUrl('/login?mode=reset'),
      });
      if (!mountedRef.current || flowEpochRef.current !== epoch) return;
      if (error) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(mapOtpSendError(error));
        return;
      }
      void triggerNativeHaptic('light');
      setSentEmail(emailCheck.email);
      setEmail(emailCheck.email);
      setOtp('');
      setPassword('');
      setConfirmPassword('');
      setStage('forgot_reset');
      setResendCooldown(60);
      setMessageKind('info');
      setMessage(`Recovery instructions and ${OTP_LENGTH}-digit code sent to ${emailCheck.email}.`);
    } catch (err) {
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

  const completePasswordReset = async () => {
    if (inFlightRef.current) return;
    const otpCheck = validateOtpInput(otp);
    if (!otpCheck.ok) {
      setMessageKind('error');
      setMessage(otpCheck.error);
      return;
    }
    if (password.length < 8) {
      setMessageKind('error');
      setMessage('New password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setMessageKind('error');
      setMessage('Passwords do not match.');
      return;
    }
    if (!isOnline || !supabase) {
      setMessageKind('error');
      setMessage(!isOnline ? 'You are offline. Reconnect to continue.' : 'Auth service unavailable.');
      return;
    }
    const epoch = flowEpochRef.current;
    inFlightRef.current = true;
    setBusyAction('verify');
    setMessage('');
    setMessageKind('info');
    try {
      const verifyRes = await supabase.auth.verifyOtp({
        email: activeOtpEmail,
        token: otpCheck.token,
        type: 'recovery',
      });
      if (verifyRes.error) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(mapOtpVerifyError(verifyRes.error));
        return;
      }
      const updateRes = await supabase.auth.updateUser({ password });
      if (updateRes.error) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(updateRes.error.message || 'Could not update password.');
        return;
      }
      void triggerNativeHaptic('success');
      setMessageKind('info');
      setMessage('Verification successful. Signing you in...');
      setOtp('');
      setPassword('');
      setConfirmPassword('');
      setStage('forgot_done');
      setMessageKind('info');
      setMessage('Your password has been updated.');
      await refreshSession().catch(() => {});
    } catch (err) {
      if (mountedRef.current && flowEpochRef.current === epoch) {
        void triggerNativeHaptic('error');
        setMessageKind('error');
        setMessage(mapOtpVerifyError(err));
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  const verify = async (overrideCode?: string) => {
    if (inFlightRef.current) return;

    const rawOtp = overrideCode ?? otp;
    const otpCheck = validateOtpInput(rawOtp);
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
    setOtpVisualState('checking');
    setOtpRejectedCode('');
    setMessage('');
    setMessageKind('info');

    try {
      const result = otpVerifyType === 'signup' && supabase
        ? await supabase.auth
            .verifyOtp({ email: activeOtpEmail, token: otpCheck.token, type: 'signup' })
            .then(({ data, error }) =>
              error
                ? { ok: false as const, message: mapOtpVerifyError(error), session: null }
                : { ok: true as const, message: '', session: data.session },
            )
        : await verifyEmailOtp({
            authClient: supabase?.auth ?? null,
            email: activeOtpEmail,
            otp: otpCheck.token,
            isOnline,
            onDiagnostic: diag => console.warn('[ECHO Auth]', diag),
          });

      if (!mountedRef.current || flowEpochRef.current !== epoch) return;

      if (!result.ok) {
        void triggerNativeHaptic('error');
        setOtpVisualState('wrong');
        setOtpRejectedCode(otpCheck.token);
        setMessageKind('error');
        setMessage(result.message);
        window.setTimeout(() => {
          if (!mountedRef.current || flowEpochRef.current !== epoch) return;
          setOtpVisualState('idle');
          setOtp('');
          otpInputRef.current?.focus();
        }, 1150);
        return;
      }

      if (supabase && result.session?.user) {
        const profileResult = await ensureUserProfile(supabase, result.session.user);
        if (!profileResult.ok) {
          void triggerNativeHaptic('error');
          setOtpVisualState('wrong');
          setMessageKind('error');
          setMessage(profileResult.message);
          window.setTimeout(() => {
            if (mountedRef.current && flowEpochRef.current === epoch) setOtpVisualState('idle');
          }, 900);
          return;
        }
      }

      void triggerNativeHaptic('success');
      setOtpVisualState('verified');
      await new Promise(resolve => window.setTimeout(resolve, 700));
      if (!mountedRef.current || flowEpochRef.current !== epoch) return;
      setOtp('');
      await refreshSession().catch(() => {});
    } catch (err) {
      console.warn('[ECHO Auth]', safeAuthDiagnostic('otp_verify_unexpected', err));
      if (mountedRef.current && flowEpochRef.current === epoch) {
        void triggerNativeHaptic('error');
        setOtpVisualState('wrong');
        setOtpRejectedCode(otpCheck.token);
        setMessageKind('error');
        setMessage(mapOtpVerifyError(err));
        window.setTimeout(() => {
          if (!mountedRef.current || flowEpochRef.current !== epoch) return;
          setOtpVisualState('idle');
          setOtp('');
          otpInputRef.current?.focus();
        }, 1150);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  };

  const splitAuthMode: 'login' | 'signup' | 'done' =
    otpVisualState === 'verified'
      ? 'done'
      : signupMode || stage === 'otp'
        ? 'signup'
        : 'login';

  return (
    <div className="echo-auth-stage">
      <LoginBackdrop3D />
      <div className="section-wrap echo-auth-screen echo-split-auth" data-mode={splitAuthMode}>
      <EchoAuthStagePanel
        mode={splitAuthMode}
        name={fullName}
        email={sentEmail || email}
        avatarUrl={previewAvatarUrl}
        avatarZoom={previewAvatarZoom}
        verified={otpVisualState === 'verified'}
      />
      <div className="auth-card">
        {/* Stitch Auth Flow Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-[12px] bg-[#0A0A0A] border border-[#343834] mb-4" role="tablist" aria-label="Authentication flow">
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'start' && !signupMode}
            onClick={() => { resetToEmailStep(); setLocalSignupMode(false); }}
            className={`min-h-[44px] rounded-[9px] font-label text-label-sm transition-colors duration-150 cursor-pointer ${
              stage === 'start' && !signupMode
                ? 'bg-[#B6F20D] text-[#141F00] font-bold'
                : 'text-[#92978F] hover:text-[#F5F5F0]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'start' && signupMode}
            onClick={() => { resetToEmailStep(); setLocalSignupMode(true); }}
            className={`min-h-[44px] rounded-[9px] font-label text-label-sm transition-colors duration-150 cursor-pointer ${
              stage === 'start' && signupMode
                ? 'bg-[#B6F20D] text-[#141F00] font-bold'
                : 'text-[#92978F] hover:text-[#F5F5F0]'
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
            className={`min-h-[44px] rounded-[9px] font-label text-label-sm transition-colors duration-150 cursor-pointer ${
              stage === 'otp'
                ? 'bg-[#B6F20D] text-[#141F00] font-bold'
                : 'text-[#92978F] hover:text-[#F5F5F0] disabled:opacity-40 disabled:cursor-not-allowed'
            }`}
          >
            Verify OTP
          </button>
        </div>

        <div className="eyebrow">
          {stage === 'forgot' || stage === 'forgot_reset' || stage === 'forgot_done'
            ? 'PASSWORD RECOVERY'
            : signupMode
              ? 'CREATE ACCOUNT'
              : 'SIGN IN'}
        </div>
        <h2>
          {stage === 'forgot'
            ? 'Reset your password.'
            : stage === 'forgot_reset'
              ? 'Enter recovery code.'
              : stage === 'forgot_done'
                ? 'Password updated.'
                : signupMode
                  ? 'Create your account.'
                  : 'Let’s get you in.'}
        </h2>
        <p>
          {stage === 'forgot' || stage === 'forgot_reset' || stage === 'forgot_done'
            ? `Recover access with your registered email and an ${OTP_LENGTH}-digit verification code.`
            : 'Continue with Google, password, or a single-use email code.'}
        </p>

        {stage !== 'forgot' && stage !== 'forgot_reset' && stage !== 'forgot_done' && (
          <>
            <div className="oauth-options">
              <button type="button" className="oauth-button" onClick={() => void google()} disabled={busy}>
                <GoogleMark /> {busyAction === 'google' ? 'Opening Google…' : 'Continue with Google'}
              </button>
              <button type="button" className="oauth-button" onClick={() => void microsoft()} disabled={busy}>
                <MicrosoftMark /> {busyAction === 'microsoft' ? 'Opening Microsoft…' : 'Continue with Microsoft'}
              </button>
            </div>
            <div className="divider"><span>OR CONTINUE WITH EMAIL</span></div>
          </>
        )}

        {stage === 'start' && !signupMode && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[10px] bg-[#0A0A0A] border border-[#343834]">
              <button
                type="button"
                onClick={() => { setSignInMethod('password'); setMessage(''); }}
                className={`min-h-[40px] rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                  signInMethod === 'password'
                    ? 'bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/40'
                    : 'text-[#92978F] hover:text-[#F5F5F0]'
                }`}
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => { setSignInMethod('otp'); setMessage(''); }}
                className={`min-h-[40px] rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                  signInMethod === 'otp'
                    ? 'bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/40'
                    : 'text-[#92978F] hover:text-[#F5F5F0]'
                }`}
              >
                {OTP_LENGTH}-Digit Email OTP
              </button>
            </div>

            {signInMethod === 'otp' ? (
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
              <form onSubmit={e => { e.preventDefault(); void passwordSignIn(); }} noValidate>
                <label htmlFor="login-email">Email address</label>
                <input
                  id="login-email"
                  required
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => {
                    setEmail(e.target.value);
                    if (message) { setMessage(''); setMessageKind('info'); }
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="login-password">Password</label>
                  <button
                    type="button"
                    onClick={() => { setStage('forgot'); setMessage(''); setMessageKind('info'); }}
                    className="text-[12px] font-semibold text-[#B6F20D] hover:underline cursor-pointer min-h-[32px]"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    className="w-full pr-11"
                    onChange={e => {
                      setPassword(e.target.value);
                      if (message) { setMessage(''); setMessageKind('info'); }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-[#92978F] hover:text-[#F5F5F0] cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                <button type="submit" className="button full" disabled={busy}>
                  {busyAction === 'password' ? 'Signing in…' : 'Sign in'} <ArrowRight />
                </button>
              </form>
            )}

            <p className="text-[12px] text-[#92978F] text-center m-0 pt-1">
              New to ECHO SCRIBE?{' '}
              <button
                type="button"
                onClick={() => { resetToEmailStep(); setLocalSignupMode(true); }}
                className="text-[#B6F20D] font-semibold hover:underline cursor-pointer"
              >
                Create an account
              </button>
            </p>
          </div>
        )}

        {stage === 'start' && signupMode && (
          <form onSubmit={e => { e.preventDefault(); void passwordSignUp(); }} noValidate>
            <label htmlFor="signup-name">Full name</label>
            <input
              id="signup-name"
              required
              type="text"
              autoComplete="name"
              placeholder="e.g. Aarav Kulkarni"
              value={fullName}
              onChange={e => { setFullName(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
            />
            <div
              className="echo-avatar-picker"
              role="button"
              tabIndex={0}
              onClick={() => avatarFileInputRef.current?.click()}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); avatarFileInputRef.current?.click(); } }}
            >
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: 'none' }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) return;
                  if (previewAvatarUrl.startsWith('blob:')) URL.revokeObjectURL(previewAvatarUrl);
                  setPreviewAvatarUrl(URL.createObjectURL(file));
                  setPreviewAvatarZoom(1);
                }}
              />
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="echo-avatar-picker-thumb">
                  {previewAvatarUrl ? <img src={previewAvatarUrl} alt="Avatar preview" style={{ transform: `scale(${previewAvatarZoom})` }} /> : 'ES'}
                </span>
                <div className="min-w-0">
                  <b className="text-[12.5px] text-[#F5F5F0] block leading-tight">Profile photo (optional)</b>
                  <small className="text-[11px] text-[#92978F] block">Shows live on your member pass · JPG/PNG/WEBP</small>
                </div>
              </div>
              <span className="text-[11px] font-bold text-[#B6F20D] whitespace-nowrap">{previewAvatarUrl ? 'Change' : 'Upload'}</span>
            </div>
            {previewAvatarUrl && (
              <div className="flex items-center gap-2.5 mb-2 text-[11px] text-[#92978F]">
                <span>Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={2.4}
                  step={0.05}
                  value={previewAvatarZoom}
                  onChange={e => setPreviewAvatarZoom(Number(e.target.value))}
                  className="flex-1 accent-[#B6F20D]"
                />
                <button
                  type="button"
                  className="text-[#FCA5A5] font-semibold bg-transparent border-0 cursor-pointer"
                  onClick={() => {
                    if (previewAvatarUrl.startsWith('blob:')) URL.revokeObjectURL(previewAvatarUrl);
                    setPreviewAvatarUrl('');
                    setPreviewAvatarZoom(1);
                  }}
                >
                  Remove
                </button>
              </div>
            )}
            <div className="grid grid-cols-5 gap-1.5 mb-2" aria-label="Choose a preset avatar">
              {ECHO_AVATAR_PRESETS.map(av => {
                const url = getEchoAvatarDataUrl(av.id);
                const selected = previewAvatarUrl === url;
                return (
                  <button
                    key={av.id}
                    type="button"
                    title={av.name}
                    onClick={() => {
                      if (previewAvatarUrl.startsWith('blob:')) URL.revokeObjectURL(previewAvatarUrl);
                      setPreviewAvatarUrl(url);
                      setPreviewAvatarZoom(1);
                    }}
                    className={`p-1 rounded-[11px] border flex flex-col items-center gap-0.5 cursor-pointer transition ${
                      selected
                        ? 'bg-[#293219] border-[#B6F20D] text-[#F5F5F0]'
                        : 'bg-[#121412] border-[#343834] text-[#92978F] hover:border-[#B6F20D]/60'
                    }`}
                  >
                    <img src={url} alt={av.name} className="w-8 h-8 rounded-full block" />
                    <span className="text-[9px] font-bold leading-none">{av.name}</span>
                  </button>
                );
              })}
            </div>
            <label htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              required
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => { setEmail(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
            />
            <label htmlFor="signup-mobile">Mobile number</label>
            <input
              id="signup-mobile"
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="10-digit mobile number"
              value={mobileNumber}
              onChange={e => { setMobileNumber(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
            />
            <label htmlFor="signup-password">Password</label>
            <div className="relative">
              <input
                id="signup-password"
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                value={password}
                className="w-full pr-11"
                onChange={e => { setPassword(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-[#92978F] hover:text-[#F5F5F0] cursor-pointer"
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <label htmlFor="signup-confirm-password">Confirm password</label>
            <div className="relative">
              <input
                id="signup-confirm-password"
                required
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                className="w-full pr-11"
                onChange={e => { setConfirmPassword(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(v => !v)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-[#92978F] hover:text-[#F5F5F0] cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <label className="flex items-start gap-2.5 text-[12px] text-[#C8CDC4] cursor-pointer min-h-[44px] pt-1">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={e => { setTermsAccepted(e.target.checked); if (message) { setMessage(''); setMessageKind('info'); } }}
              />
              <span>
                I agree to the{' '}
                <Link to="/terms" className="text-[#B6F20D] underline">Terms &amp; Conditions</Link>{' '}
                and{' '}
                <Link to="/privacy" className="text-[#B6F20D] underline">Privacy Policy</Link>.
              </span>
            </label>
            <button type="submit" className="button full" disabled={busy}>
              {busyAction === 'password' ? 'Creating account…' : 'Create account'} <ArrowRight />
            </button>
            <p className="text-[12px] text-[#92978F] text-center m-0 pt-1">
              Already registered?{' '}
              <button
                type="button"
                onClick={() => { resetToEmailStep(); setLocalSignupMode(false); }}
                className="text-[#B6F20D] font-semibold hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </p>
          </form>
        )}

        {stage === 'otp' && (
          <form className="auth-otp-form" onSubmit={e => { e.preventDefault(); void verify(); }} noValidate>
            <div className="auth-otp-header">
              <button
                type="button"
                className="subtle-button auth-back-btn"
                onClick={resetToEmailStep}
                aria-label="Back to email address"
              >
                <ChevronLeft size={16} /> Back
              </button>
              <span className="pill">{OTP_LENGTH}-DIGIT EMAIL CODE</span>
            </div>
            <label htmlFor="login-otp">Verification code sent to <strong>{activeOtpEmail}</strong></label>
            <EchoTwofoldOtp
              id="login-otp"
              length={OTP_LENGTH === 6 ? 6 : 8}
              value={otp}
              state={otpVisualState}
              rejectedCode={otpRejectedCode}
              disabled={busy}
              inputRef={otpInputRef}
              ariaLabel={`${OTP_LENGTH}-digit email verification code`}
              ariaDescribedBy="login-otp-hint"
              verifiedText="Verified! Signing you in to ECHO SCRIBE…"
              onChange={digits => {
                setOtp(normalizeOtpInput(digits));
                if (otpVisualState !== 'idle' && otpVisualState !== 'checking') {
                  setOtpVisualState('idle');
                }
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
              onComplete={code => {
                void verify(code);
              }}
            />
            <p id="login-otp-hint" className="auth-otp-hint">Enter or paste the {OTP_LENGTH}-digit code from your email — verifies automatically on the last digit.</p>
            <button ref={verifyButtonRef} type="submit" className="button full" disabled={busy || otpVisualState === 'verified'}>
              {otpVisualState === 'verified' ? 'Verified ✓' : busyAction === 'verify' ? 'Verifying…' : 'Verify & continue'} <ArrowRight />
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

        {stage === 'forgot' && (
          <form onSubmit={e => { e.preventDefault(); void sendRecoveryCode(false); }} noValidate>
            <label htmlFor="forgot-email">Registered email address</label>
            <input
              id="forgot-email"
              required
              type="email"
              inputMode="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => { setEmail(e.target.value); if (message) { setMessage(''); setMessageKind('info'); } }}
            />
            <button type="submit" className="button full" disabled={busy}>
              {busyAction === 'send' ? 'Sending code…' : 'Send recovery code'} <ArrowRight />
            </button>
            <button
              type="button"
              className="subtle-button w-full"
              onClick={resetToEmailStep}
            >
              <ChevronLeft size={16} /> Back to Sign In
            </button>
          </form>
        )}

        {stage === 'forgot_reset' && (
          <form onSubmit={e => { e.preventDefault(); void completePasswordReset(); }} noValidate>
            <label htmlFor="recovery-otp">{OTP_LENGTH}-digit recovery code sent to <strong>{activeOtpEmail || email}</strong></label>
            <input
              id="recovery-otp"
              required
              type="text"
              inputMode="numeric"
              maxLength={OTP_LENGTH}
              autoComplete="one-time-code"
              placeholder={'0'.repeat(OTP_LENGTH)}
              value={otp}
              onChange={e => setOtp(normalizeOtpInput(e.target.value))}
            />
            <label htmlFor="reset-new-password">New password</label>
            <div className="relative">
              <input
                id="reset-new-password"
                required
                type={showPassword ? 'text' : 'password'}
                placeholder="Minimum 8 characters"
                value={password}
                className="w-full pr-11"
                onChange={e => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-[#92978F]"
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <label htmlFor="reset-confirm-password">Confirm new password</label>
            <input
              id="reset-confirm-password"
              required
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Re-enter new password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
            />
            <button type="submit" className="button full" disabled={busy}>
              {busyAction === 'verify' ? 'Updating password…' : 'Update password'} <ArrowRight />
            </button>
            <div className="auth-otp-actions">
              <button
                type="button"
                className="subtle-button"
                disabled={busy || resendCooldown > 0}
                onClick={() => void sendRecoveryCode(true)}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
              <button type="button" className="subtle-button" onClick={resetToEmailStep}>
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {stage === 'forgot_done' && (
          <div className="space-y-3">
            <div className="p-4 rounded-[12px] bg-[#143520] border border-[#22C55E]/40 text-[#86EFAC] text-[13px]">
              Your password has been updated. Continue to your ECHO SCRIBE account.
            </div>
            <button
              type="button"
              className="button full"
              onClick={() => { resetToEmailStep(); setLocalSignupMode(false); setSignInMethod('password'); }}
            >
              Sign in with new password <ArrowRight />
            </button>
          </div>
        )}

        {message && (
          <div
            className={messageKind === 'error' ? 'inline-message inline-message-error' : 'inline-message'}
            role={messageKind === 'error' ? 'alert' : 'status'}
          >
            {message}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-[#343834] text-[11px] text-[#92978F]">
          <span className="inline-flex items-center gap-1.5"><LockKeyhole size={14} /> Single-use codes · Encrypted session</span>
          <span className="inline-flex items-center gap-3">
            <Link to="/terms" className="text-[#C8CDC4] hover:text-[#B6F20D]">Terms</Link>
            <Link to="/privacy" className="text-[#C8CDC4] hover:text-[#B6F20D]">Privacy</Link>
          </span>
        </div>
      </div>
      </div>
    </div>
  );
}
function GoogleMark(){return <svg className="google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2l6.6 5.1c3.8-3.5 6.1-8.7 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.6-4.9L31 34a12.2 12.2 0 0 1-18.2-6.4l-6.8 5.2A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.8 27.6a12 12 0 0 1 0-7.2L6 15.2a20 20 0 0 0 0 17.6l6.8-5.2Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.9-5.9A19.7 19.7 0 0 0 24 4 20 20 0 0 0 6 15.2l6.8 5.2A12.2 12.2 0 0 1 24 12Z"/></svg>}
function MicrosoftMark(){return <svg className="microsoft-mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="#F25022" d="M1 1h10v10H1z"/><path fill="#7FBA00" d="M13 1h10v10H13z"/><path fill="#00A4EF" d="M1 13h10v10H1z"/><path fill="#FFB900" d="M13 13h10v10H13z"/></svg>}

export function ApplyPage(){const {kind='writer'}=useParams();const writer=kind==='writer';const {user}=useAuth();const [form,setForm]=useState<Record<string,string|boolean>>({});const [status,setStatus]=useState('');const [busy,setBusy]=useState(false);const nav=useNavigate();const set=(k:string,v:string|boolean)=>setForm(prev=>({...prev,[k]:v}));
const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!user){nav('/login');return;}if(!supabase){setStatus('Applications are not available yet. Please try again later.');return;}setBusy(true);
let payload:any={user_id:user.id,full_name:String(form.name||user.user_metadata?.full_name||''),phone:String(form.phone||''),college_name:String(form.college||''),college_id:String(form.college_id||''),course:String(form.course||''),current_year:String(form.year||''),semester:String(form.semester||''),department:String(form.department||''),can_visit_campus:Boolean(form.campus),status:'pending_verification'};
if(writer)Object.assign(payload,{subjects:String(form.subjects||''),languages:String(form.languages||''),writing_experience:String(form.experience||''),weekly_capacity:Number(form.pages||0),availability:String(form.availability||'')});
else Object.assign(payload,{has_own_delivery:String(form.own_network||''),wants_echo_network:String(form.echo_network||''),coverage_areas:String(form.areas||''),partner_type:String(form.partner_type||'independent')});
const {error}=await supabase.from(writer?'writer_applications':'delivery_partner_applications').insert(payload);setBusy(false);setStatus(error?error.message:'Your application was submitted for review. We aim to review it within 24 hours.');};
return <div className="section-wrap apply-layout"><div className="apply-intro"><div className="eyebrow">JOIN THE NETWORK / {writer?'WRITERS':'DELIVERY'}</div><h1>{writer?<>Make your<br/>skills <span>count.</span></>:<>Keep campus<br/><span>moving.</span></>}</h1><p>{writer?'Turn what you know into flexible work, with applications reviewed by the ECHO team.':'Help coordinate reliable campus pickups and returns on terms agreed with ECHO.'}</p><div className="application-promise"><Clock3/><div><b>Reviewed by a real person</b><span>We aim to review applications within 24 hours. Approval is required before you can receive work.</span></div></div></div><form className="form-card" onSubmit={submit}><div className="form-heading"><div><span>APPLICATION FORM / 01</span><h2>Your details</h2></div><span className="pill">{user?'SIGNED IN':'SIGN IN REQUIRED'}</span></div>{!user&&<div className="inline-message">Sign in first. Your email is securely taken from your account. <Link to="/login">Sign in ↗</Link></div>}<div className="form-grid"><Field label="Full name" name="name" value={form.name} set={set} required/><div className="field"><label>Account email</label><div className="read-only">{user?.email||'Sign in to continue'}</div></div><Field label="Phone number" name="phone" value={form.phone} set={set} required/><Field label="College / institution" name="college" value={form.college} set={set} required/><Field label="College ID / PRN" name="college_id" value={form.college_id} set={set}/><Field label="Course" name="course" value={form.course} set={set}/><Field label="Current year" name="year" value={form.year} set={set}/><Field label="Semester" name="semester" value={form.semester} set={set}/><Field label="Branch / department" name="department" value={form.department} set={set}/>{writer?<><Field label="Subjects you can handle" name="subjects" value={form.subjects} set={set} required/><Field label="Languages" name="languages" value={form.languages} set={set}/><Field label="Writing experience" name="experience" value={form.experience} set={set}/><Field label="Approx. pages per week" name="pages" value={form.pages} set={set}/><Field label="Availability" name="availability" value={form.availability} set={set}/><div className="field full-span"><label>Handwriting sample (optional)</label><input type="file" accept="image/*,.pdf" onChange={e=>set('sample',e.target.files?.[0]?.name||'')}/><small>Upload is shown for now; private sample storage is enabled after the application bucket is configured.</small></div></>:<><Field label="Do you have your own delivery person/team?" name="own_network" value={form.own_network} set={set} options={['Yes','No']}/><Field label="Use ECHO delivery network?" name="echo_network" value={form.echo_network} set={set} options={['Yes','No']}/><Field label="Partner arrangement" name="partner_type" value={form.partner_type} set={set} options={['Independent','ECHO-appointed']}/><Field label="Areas you can cover" name="areas" value={form.areas} set={set}/></>}<div className="field full-span"><label>Can you visit our campus when required?</label><div className="choice-row"><label><input type="radio" name="campus" onChange={()=>set('campus',true)}/> Yes, I can visit campus</label><label><input type="radio" name="campus" onChange={()=>set('campus',false)}/> No, not regularly</label></div><small>Campus visits may be needed for physical manual handovers.</small></div></div>{!writer&&<p className="fine-print">If an independent partner uses ECHO’s network, delivery charges or platform fees may apply. Independent arrangements may have platform charges or commissions according to agreed terms. Fees are set by the ECHO admin team; no fee is assumed here.</p>}<button className="button" disabled={busy||!user}>{busy?'Submitting…':'Submit for review'} <ArrowUpRight/></button>{status&&<div className="inline-message">{status}</div>}</form></div>}
function Field({label,name,value,set,required,options}:any){return <div className="field"><label htmlFor={name}>{label}{required?' *':''}</label>{options?<select id={name} required={required} value={String(value||'')} onChange={e=>set(name,e.target.value)}><option value="">Select</option>{options.map((x:string)=><option key={x}>{x}</option>)}</select>:<input id={name} type={name==='deadline'?'datetime-local':'text'} required={required} value={String(value||'')} onChange={e=>set(name,e.target.value)}/>}</div>}

export function OrderPage(){
 const {user}=useAuth(); const nav=useNavigate(); const [searchParams]=useSearchParams();
 const [step,setStep]=useState(0); const [data,setData]=useState<Record<string,any>>(()=>({
  course:searchParams.get('course')||'',
  branch:searchParams.get('branch')||'',
  term:searchParams.get('term')||'',
  subject:searchParams.get('subject')||'',
  manual:searchParams.get('manual')||'',
  pages:searchParams.get('pages')||'',
 }));
 const [uploadedItems,setUploadedItems]=useState<UploadedReferenceItem[]>([]);
 const [uploadsBusy,setUploadsBusy]=useState(false);
 const [catalog,setCatalog]=useState<{courses:any[];branches:any[];terms:any[];subjects:any[];types:any[]}>({courses:[],branches:[],terms:[],subjects:[],types:[]});const [pricePerPage,setPricePerPage]=useState<number|null>(null);
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [submittedOrderId,setSubmittedOrderId]=useState<string|null>(null);const [signingOut,setSigningOut]=useState(false);
 const update=(k:string,v:any)=>setData(p=>({...p,[k]:v}));const steps=['Course','Manual','Schedule','References','Confirm'];
 const handleSignOut=async()=>{if(signingOut)return;setSigningOut(true);try{await signOut(nav);}finally{setSigningOut(false);}};
 useEffect(()=>{setActiveWorkflowGuard(Boolean((step>0||data.course||uploadedItems.length||uploadsBusy)&&!submittedOrderId));return()=>setActiveWorkflowGuard(false);},[step,data.course,uploadedItems.length,uploadsBusy,submittedOrderId]);
 useEffect(()=>{if(!supabase)return;let live=true;getCachedCatalogueSnapshot(supabase).then((snapshot)=>{if(!live)return;setCatalog(c=>({...c,courses:snapshot.courses,types:snapshot.manualTypes}));const matched=snapshot.courses.find((x:any)=>x.id===data.course);if(matched?.code)setData(p=>({...p,code:matched.code}));const rule=snapshot.pricingRules.find(r=>r.rule_key==='text_page');setPricePerPage(rule?.amount_per_page===null||rule?.amount_per_page===undefined?null:Number(rule.amount_per_page));}).catch(()=>{});return()=>{live=false;};},[]);
 useEffect(()=>{if(!supabase||!data.course){setCatalog(c=>({...c,branches:[],terms:[],subjects:[]}));return;}let live=true;const course=catalog.courses.find(c=>c.id===data.course);getCachedCatalogueSnapshot(supabase).then((snapshot)=>{if(!live)return;const branches=snapshot.branches.filter(b=>b.course_id===data.course);const terms=snapshot.terms.filter(t=>t.course_id===data.course&&(course?.code==='BTECH'?t.branch_id===data.branch:!t.branch_id));setCatalog(c=>({...c,branches,terms,subjects:[]}));}).catch(()=>{});return()=>{live=false;};},[data.course,data.branch,catalog.courses]);
 useEffect(()=>{if(!supabase||!data.term){setCatalog(c=>({...c,subjects:[]}));return;}let live=true;getCachedCatalogueSnapshot(supabase).then((snapshot)=>{if(!live)return;setCatalog(c=>({...c,subjects:snapshot.subjects.filter(s=>s.term_id===data.term)}));}).catch(()=>{});return()=>{live=false;};},[data.term]);
 const hasFailedUploads=uploadedItems.some(item=>item.status==='failed');
 const completedRefs=uploadedItems.filter(item=>item.status==='completed').map(item=>({path:item.objectPath,name:item.name,mime:item.mime,bytes:item.size}));
 const submit=async()=>{if(!supabase||!user){setMessage('Please sign in to submit your request. If it still fails, contact the ECHO team.');return;}if(uploadsBusy){setMessage('Please wait for all reference file uploads to finish.');return;}if(hasFailedUploads){setMessage('Retry or remove failed file uploads before submitting.');return;}if(busy)return;setBusy(true);setMessage('');const {data:created,error}=await supabase.rpc('create_order_request',{p_course_id:data.course,p_branch_id:data.code==='BTECH'?data.branch:null,p_branch_other:data.branchOther||null,p_term_id:data.term,p_subject_id:data.subject==='__other__'?null:data.subject||null,p_subject_other:data.subject==='__other__'?data.subjectOther:null,p_manual_type_id:data.manual,p_page_count:Number(data.pages),p_deadline:new Date(data.deadline).toISOString(),p_pickup_point_id:null,p_pickup_location:data.location,p_instructions:data.instructions||'',p_reference_files:completedRefs});setBusy(false);if(error){void triggerNativeHaptic('error');setMessage(`We could not submit this request: ${error.message}`);return;}if(!created){void triggerNativeHaptic('error');setMessage('We could not verify that your order was saved. Please check your requests or retry.');return;}void triggerNativeHaptic('success');uploadedItems.forEach(item=>{if(item.localPreviewUrl)URL.revokeObjectURL(item.localPreviewUrl);if(item.thumbnailUrl&&item.thumbnailUrl!==item.localPreviewUrl)URL.revokeObjectURL(item.thumbnailUrl);});setUploadedItems([]);setSubmittedOrderId(String(created));setData({});setStep(0);void triggerOrderLifecycleEmail(supabase,String(created),'order_submitted');};
 const courseChange=(id:string)=>{const course=catalog.courses.find(c=>c.id===id);setData(p=>({...p,course:id,code:course?.code,branch:'',branchOther:'',term:'',subject:'',subjectOther:''}));};
 const stepsValid=()=>step===0?Boolean(data.course&&data.term&&data.subject&&(data.subject!=='__other__'||data.subjectOther?.trim())&&(data.code!=='BTECH'||(data.branch&&(catalog.branches.find(x=>x.id===data.branch)?.code!=='OTHER'||data.branchOther?.trim())))):step===1?Boolean(data.manual&&Number(data.pages)>0):step===2?Boolean(data.deadline&&data.location):true;
 if(submittedOrderId){return (
  <StudentConsoleShell title="Order Confirmation" subtitle="Your request is saved and visible to matching campus writers" onSignOut={()=>void handleSignOut()} signingOut={signingOut}>
   <section className="confirmation-card-page max-w-[720px]">
    <div className="eyebrow">STUDENT / ORDER CONFIRMATION</div>
    <h1>Order <span>created.</span></h1>
    <p className="text-[14px] text-[#C8CDC4] mb-4">Your manual request has been saved and shared with matching verified writers and ECHO Admin.</p>
    <div className="dashboard-list confirmation-summary mb-5 space-y-2 text-[13px]">
     <p className="m-0"><b>Order reference ID:</b> <code className="font-mono-code text-[#B6F20D]">{submittedOrderId}</code></p>
     <p className="m-0"><b>Current order stage:</b> Submitted · Awaiting writer quotes / Admin review</p>
     <p className="m-0"><b>Next action:</b> Review incoming writer quotes or Admin final quote in My Orders, select your writer, and complete 30% Cashfree advance or full payment before pickup begins.</p>
    </div>
    <div className="flex flex-wrap gap-2.5">
     <Link className="button" to="/app/orders">Review Quotes &amp; Pay Advance <ArrowUpRight size={16}/></Link>
     <button className="subtle-button" type="button" onClick={()=>setSubmittedOrderId(null)}>Submit another order</button>
     <Link className="subtle-button" to="/app">Return to dashboard</Link>
    </div>
   </section>
  </StudentConsoleShell>
 );}
 const courseName=catalog.courses.find(x=>x.id===data.course)?.name||'Not selected';
 const branchName=data.code==='BTECH'?(catalog.branches.find(x=>x.id===data.branch)?.name==='Other'?data.branchOther:catalog.branches.find(x=>x.id===data.branch)?.name||'Not selected'):'';
 const termName=catalog.terms.find(x=>x.id===data.term)?.name||'Not selected';
 const subjectName=data.subject==='__other__'?(data.subjectOther||'Custom subject'):(catalog.subjects.find(x=>x.id===data.subject)?.name||'Not selected');
 const manualTypeName=catalog.types.find(x=>x.id===data.manual)?.name||'Not selected';
 const numericPages=Math.max(0,Number(data.pages||0));
 const estimatedTotal=pricePerPage!==null&&numericPages>0?pricePerPage*numericPages:null;
 const estimatedAdvance=estimatedTotal!==null?Math.round(estimatedTotal*0.3):null;
 const allReady=Boolean(
  data.course&&data.term&&data.subject&&(data.subject!=='__other__'||data.subjectOther?.trim())
  &&(data.code!=='BTECH'||(data.branch&&(catalog.branches.find(x=>x.id===data.branch)?.code!=='OTHER'||data.branchOther?.trim())))
  &&data.manual&&numericPages>0&&data.deadline&&data.location
 );
 return (
  <StudentConsoleShell title="Create New Manual Order" subtitle="Academic details, page counts, campus delivery & Cashfree advance estimate" onSignOut={()=>void handleSignOut()} signingOut={signingOut} headerAction={<Link className="subtle-button" to="/app/orders">My orders</Link>}>
   <div className="wizard-wrap max-w-6xl w-full">
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
     {/* LEFT 7 COLUMNS: Interactive 5-Step Form */}
     <div className="lg:col-span-7 flex flex-col gap-5 min-w-0">
      <div className="flex items-center justify-between gap-4">
       <div>
        <div className="eyebrow">NEW REQUEST / STUDENT WORKSPACE</div>
        <h2 className="font-headline text-[22px] sm:text-[26px] font-bold text-[#F5F5F0] m-0 mt-1">Let’s get your manual moving</h2>
       </div>
       <div className="font-mono-code text-[18px] font-bold text-[#B6F20D] shrink-0">0{step+1}<span className="text-[#92978F]"> / 05</span></div>
      </div>

      <div><StepIndicator steps={steps} currentStep={step}/></div>

      <div className="wizard-card">
       <div className="flex items-center justify-between text-[12px] font-semibold text-[#92978F] border-b border-[#343834] pb-3 mb-4">
        <span>STEP 0{step+1} / 05</span>
        <span className="text-[#B6F20D] uppercase">{steps[step]}</span>
       </div>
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
       {step===4&&<div className="summary-box"><h3>Request summary</h3><SummaryRow label="Course" value={courseName}/>{data.code==='BTECH'&&<SummaryRow label="Branch" value={branchName}/>}<SummaryRow label={data.code==='DPHARM'?'Year':'Semester'} value={termName}/><SummaryRow label="Subject" value={subjectName}/><SummaryRow label="Manual type / pages" value={`${manualTypeName} · ${data.pages||'—'} pages`}/><SummaryRow label="Deadline / pickup" value={`${data.deadline||'—'} · ${data.location||'—'}`}/><SummaryRow label="Reference files" value={`${completedRefs.length} uploaded`}/><SummaryRow label="Indicative estimate" value={estimatedTotal===null?'Available after admin review':`₹${estimatedTotal.toFixed(2)} · based on the configured per-page rate`}/><p>This estimate uses the live admin pricing rule. ECHO will confirm the final quote with you; work starts only after you accept it. After final quote confirmation, choose 30% advance or full Cashfree payment. Pay on delivery requires Admin approval.</p></div>}
       {message&&<div className="inline-message">{message}</div>}
       <div className="flex items-center justify-between gap-3 pt-4 mt-4 border-t border-[#343834]">{step>0?<button type="button" className="subtle-button" onClick={()=>setStep(step-1)}><ChevronLeft size={16}/> Back</button>:<span/>}{step<4?<button type="button" className="button" disabled={!stepsValid()} onClick={()=>setStep(step+1)}>Continue <ChevronRight size={16}/></button>:<button type="button" className="button" onClick={()=>void submit()} disabled={busy||uploadsBusy||hasFailedUploads}>{busy?'Submitting…':uploadsBusy?'Uploading files…':hasFailedUploads?'Fix failed uploads':'Submit request'} <ArrowUpRight size={16}/></button>}</div>
      </div>
      <p className="text-[12px] text-[#92978F] flex items-center gap-2 m-0"><ShieldCheck size={16} className="text-[#B6F20D] shrink-0"/> References are stored privately. Your blank manual is collected separately.</p>
     </div>

     {/* RIGHT 5 COLUMNS: Sticky Live Summary & Cashfree Estimate Aside */}
     <aside className="lg:col-span-5 min-w-0">
      <div className="p-5 sm:p-6 rounded-[18px] bg-[#222522] border border-[#343834] flex flex-col gap-4 lg:sticky lg:top-24">
       <div className="flex items-center justify-between gap-2">
        <h3 className="font-headline text-[18px] font-bold text-[#F5F5F0] m-0">Order Summary &amp; Cashfree</h3>
        <span className="px-2.5 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#D7FF81] text-[11px] font-semibold">Live</span>
       </div>

       <div className="flex flex-col gap-2 text-[13px]">
        <div className="flex justify-between gap-2"><span className="text-[#92978F]">Course &amp; Term</span><span className="text-[#F5F5F0] font-medium text-right">{courseName}{termName!=='Not selected'?` · ${termName}`:''}</span></div>
        <div className="flex justify-between gap-2"><span className="text-[#92978F]">Subject</span><span className="text-[#F5F5F0] font-medium text-right">{subjectName}</span></div>
        <div className="flex justify-between gap-2"><span className="text-[#92978F]">Manual &amp; Pages</span><span className="font-mono-code text-[#F5F5F0] tabular-nums text-right">{manualTypeName} · {numericPages>0?`${numericPages}p`:'—'}</span></div>
        <div className="flex justify-between gap-2"><span className="text-[#92978F]">Pickup Spot</span><span className="text-[#F5F5F0] font-medium text-right">{data.location||'Pending'}</span></div>
        <div className="flex justify-between gap-2"><span className="text-[#92978F]">Reference Files</span><span className="font-mono-code text-[#F5F5F0] tabular-nums">{completedRefs.length} uploaded</span></div>
       </div>

       <div className="h-px bg-[#343834]" />

       <div className="flex flex-col gap-2">
        <div className="flex justify-between items-baseline"><span className="font-headline text-[16px] font-bold text-[#F5F5F0]">Total Estimate</span><span className="font-mono-code text-[18px] font-bold text-[#B6F20D] tabular-nums">{estimatedTotal!==null?`₹${estimatedTotal.toFixed(2)}`:'Per quote'}</span></div>
        <div className="flex justify-between text-[12px] text-[#92978F]"><span>Est. 30% Cashfree Advance</span><span className="font-mono-code text-[#F5F5F0] tabular-nums">{estimatedAdvance!==null?`₹${estimatedAdvance.toFixed(2)}`:'Confirmed on quote'}</span></div>
       </div>

       {allReady?(
        <button type="button" className="button w-full" onClick={()=>void submit()} disabled={busy||uploadsBusy||hasFailedUploads}>
         <LockKeyhole size={16}/> <span>{busy?'Submitting…':uploadsBusy?'Uploading files…':'Submit Order Request'}</span>
        </button>
       ):(
        <button type="button" className="button w-full" disabled={!stepsValid()||step>=4} onClick={()=>{if(step<4&&stepsValid())setStep(step+1);}}>
         <span>{step<4?`Continue to ${steps[step+1]}`:'Complete required fields'}</span> <ChevronRight size={16}/>
        </button>
       )}
       <p className="text-[11px] text-[#92978F] m-0 leading-relaxed">
        No charge until you approve a quote. Once confirmed, pay 30% advance or full amount via Cashfree Checkout.
       </p>
      </div>
     </aside>
    </div>
   </div>
  </StudentConsoleShell>
 );
}
function SummaryRow({label,value}:any){return <div className="summary-row"><span>{label}</span><b>{value}</b></div>}

export function DashboardPage({kind='customer'}:{kind?:'customer'|'writer'|'runner'}){
  const {user,roles}=useAuth();
  const nav=useNavigate();
  const [apps,setApps]=useState<any[]>([]);
  const [popularSubjects,setPopularSubjects]=useState<any[]>([]);
  const [searchQuery,setSearchQuery]=useState('');
  const [logoutMessage,setLogoutMessage]=useState('');
  const [signingOut,setSigningOut]=useState(false);
  const title=kind==='writer'?'Writer workspace':kind==='runner'?'Delivery workspace':'Student Home';
  const handleSignOut=async()=>{if(signingOut)return;setSigningOut(true);setLogoutMessage('');try{await signOut(nav);}catch{setLogoutMessage('Unable to log out. Please try again.');}finally{setSigningOut(false);}};
  useEffect(()=>{
    if(!supabase||!user)return;
    const table=kind==='writer'?'writer_applications':kind==='runner'?'delivery_partner_applications':'orders';
    let query=supabase.from(table).select('*');
    query=query.eq(kind==='customer'?'customer_id':'user_id',user.id);
    query.order('created_at',{ascending:false}).then(({data})=>setApps(data??[]));
    if(kind==='customer'){
      supabase.from('subjects').select('id,name,term_id').eq('active',true).order('name').limit(6).then(({data})=>setPopularSubjects(data??[]));
    }
  },[kind,user]);

  if(kind==='customer'){
    const q=searchQuery.trim().toLowerCase();
    const filteredApps=q
      ?apps.filter(o=>String(o.id||'').toLowerCase().includes(q)||String(o.status||'').toLowerCase().includes(q)||String(o.pickup_location||'').toLowerCase().includes(q))
      :apps;
    const activeOrders=filteredApps.filter(o=>!['completed','cancelled','expired'].includes(String(o.status||'')));
    const needsActionOrders=filteredApps.filter(o=>['submitted','quoted','quote_confirmed'].includes(String(o.status||'')));
    const recentOrders=filteredApps.slice(0,4);
    const hasWorkerRole=roles.includes('writer')||roles.includes('runner')||roles.includes('admin');
    const firstName=String(user?.user_metadata?.full_name||user?.user_metadata?.name||user?.email?.split('@')[0]||'Student').trim().split(/\s+/)[0];
    return (
      <StudentConsoleShell
        title={`Hi, ${firstName}.`}
        subtitle={user?.email||'Student to student. On campus.'}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search active orders or pickup…"
        onSignOut={()=>void handleSignOut()}
        signingOut={signingOut}
        headerAction={
          <Link className="button button-small" to="/app/orders/new" onClick={()=>void triggerNativeHaptic('light')}>
            Create new order <ArrowUpRight size={15}/>
          </Link>
        }
      >
        {logoutMessage&&<div className="inline-message inline-message-error" role="alert">{logoutMessage}</div>}

        {/* Prominent Hero CTA Banner */}
        <section className="rounded-[20px] bg-gradient-to-br from-[#222522] via-[#171817] to-[#171817] border border-[#343834] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#263500] text-[#D7FF81] text-[11px] font-semibold uppercase tracking-[0.08em]">
              STUDENT WORKSPACE
            </span>
            <h2 className="font-headline text-[22px] sm:text-[26px] font-bold text-[#F5F5F0] m-0 mt-2">
              Need a handwritten manual?
            </h2>
            <p className="text-[13px] text-[#C8CDC4] m-0 mt-1 max-w-[520px]">
              Upload your reference notes, review transparent writer quotes, and track every campus handover step by step.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link className="button" to="/app/orders/new" onClick={()=>void triggerNativeHaptic('light')}>
              Create New Order <ArrowUpRight size={16}/>
            </Link>
            <Link className="subtle-button" to="/app/explore">
              Explore Manuals
            </Link>
          </div>
        </section>

        {/* Live Student KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <MetricCard
            title="ACTIVE ORDERS"
            value={String(activeOrders.length)}
            subtitle="Live pickup & writing progress"
            icon={BookOpen}
          />
          <MetricCard
            title="NEEDS ACTION"
            value={String(needsActionOrders.length)}
            subtitle="Quotes & Cashfree payments"
            icon={Clock3}
          />
          <MetricCard
            title="COMPLETED"
            value={String(apps.filter(o=>o.status==='completed').length)}
            subtitle={`${apps.length} total requests`}
            icon={Check}
          />
        </div>

        {/* Active Orders Spotlight */}
        <section className="dashboard-list">
          <div className="list-heading">
            <div>
              <div className="eyebrow">LIVE TRACKING</div>
              <h2>Active orders</h2>
            </div>
            <Link to="/app/orders" className="text-[13px] font-semibold text-[#B6F20D] flex items-center gap-1 no-underline hover:underline">
              All orders <ArrowUpRight size={15}/>
            </Link>
          </div>
          {activeOrders.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeOrders.slice(0,4).map(o=>(
                <SurfaceCard key={o.id} variant="interactive" onClick={()=>nav('/app/orders')}>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <b className="font-mono-code text-[15px] text-[#F5F5F0]">Order #{String(o.id).slice(0,8).toUpperCase()}</b>
                    <StatusBadge label={formatOrderLifecycleLabel(o)} variant={o.status==='completed'?'success':'warning'}/>
                  </div>
                  <small className="font-body text-[13px] text-[#92978F] block">
                    {o.page_count?`${o.page_count} pages`:'Manual request'}
                    {o.deadline_at?` · Due ${new Date(o.deadline_at).toLocaleDateString('en-IN')}`:''}
                    {o.pickup_location?` · ${o.pickup_location}`:''}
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

        {/* Shortcuts & Live Subjects */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="dashboard-list flex flex-col gap-3">
            <div className="list-heading">
              <div>
                <div className="eyebrow">QUICK SHORTCUTS</div>
                <h2>Campus tools</h2>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Link to="/app/explore" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Explore Manuals</b>
                <small className="text-[12px] text-[#92978F]">Courses &amp; subjects</small>
              </Link>
              <Link to="/app/orders" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Orders &amp; Receipts</b>
                <small className="text-[12px] text-[#92978F]">Payments &amp; tracking</small>
              </Link>
              <Link to="/app/profile" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Saved Addresses</b>
                <small className="text-[12px] text-[#92978F]">Academic profile</small>
              </Link>
              <Link to="/app/mentorship" className="p-3.5 rounded-[12px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline flex flex-col gap-1 min-h-[76px]">
                <b className="text-[14px] text-[#F5F5F0]">Future Modules</b>
                <small className="text-[12px] text-[#92978F]">Mentorship preview</small>
              </Link>
            </div>
          </section>

          <section className="dashboard-list flex flex-col gap-3">
            <div className="list-heading">
              <div>
                <div className="eyebrow">CATALOGUE</div>
                <h2>Configured subjects</h2>
              </div>
              <Link to="/app/explore" className="text-[13px] font-semibold text-[#B6F20D] no-underline hover:underline">
                Browse all →
              </Link>
            </div>
            {popularSubjects.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {popularSubjects.map(subj=>(
                  <Link
                    key={subj.id}
                    to="/app/explore"
                    className="min-h-[40px] px-3.5 rounded-full bg-[#222522] border border-[#343834] hover:border-[#B6F20D] text-[13px] font-medium text-[#F5F5F0] inline-flex items-center no-underline"
                  >
                    {subj.name}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[#92978F] m-0">
                Subjects are configured per course &amp; semester. Open <Link to="/app/explore" className="text-[#B6F20D] underline">Explore Manuals</Link> or enter any custom subject directly in your order request.
              </p>
            )}
          </section>
        </div>

        {recentOrders.length>0&&(
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">RECENT ACTIVITY</div>
                <h2>Recent orders</h2>
              </div>
              <Link to="/app/orders" className="text-[13px] font-semibold text-[#B6F20D] no-underline hover:underline">View all <ArrowUpRight size={14}/></Link>
            </div>
            <div className="flex flex-col gap-2">
              {recentOrders.map(o=>(
                <Link className="activity-row" key={o.id} to="/app/orders">
                  <span className="activity-icon"><Clock3 size={17}/></span>
                  <div>
                    <b className="font-mono-code">Order #{String(o.id).slice(0,8).toUpperCase()}</b>
                    <small>{o.created_at?new Date(o.created_at).toLocaleDateString('en-IN'):'—'}{o.final_quote?` · ₹${o.final_quote}`:''}</small>
                  </div>
                  <span className="status-tag">{String(o.status||'submitted').replaceAll('_',' ')}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {hasWorkerRole?(
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">YOUR PORTALS</div>
                <h2>Authorized workspaces</h2>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {roles.includes('writer')&&<Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/writer"><span className="text-[11px] font-semibold text-[#B6F20D]">WRITER</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Writer workspace</h3><p className="text-[12px] text-[#92978F] m-0">Quotes, offers &amp; assigned manuals.</p></Link>}
              {roles.includes('runner')&&<Link className="p-4 rounded-[14px] bg-[#222522] border border-[#343834] hover:border-[#B6F20D] no-underline" to="/app/runner"><span className="text-[11px] font-semibold text-[#B6F20D]">RUNNER</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Runner dispatch</h3><p className="text-[12px] text-[#92978F] m-0">Pickups, handovers &amp; returns.</p></Link>}
              {roles.includes('admin')&&<Link className="p-4 rounded-[14px] bg-[#263500] border border-[#B6F20D]/50 no-underline" to="/admin"><span className="text-[11px] font-semibold text-[#D7FF81]">ADMIN</span><h3 className="text-[16px] font-bold text-[#F5F5F0] mt-1 mb-0.5">Admin console</h3><p className="text-[12px] text-[#D7FF81]/80 m-0">Reviews, quotes, dispatch &amp; payouts.</p></Link>}
            </div>
          </section>
        ):(
          <section className="dashboard-list">
            <div className="list-heading">
              <div>
                <div className="eyebrow">EARN ON CAMPUS</div>
                <h2>Join the campus network</h2>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link className="subtle-button" to="/join/writer">Apply as Writer <ArrowUpRight size={15}/></Link>
              <Link className="subtle-button" to="/join/delivery-partner">Apply as Runner <ArrowUpRight size={15}/></Link>
            </div>
          </section>
        )}
      </StudentConsoleShell>
    );
  }

  return <div className="section-wrap dashboard-wrap"><div className="eyebrow">ECHO WORKSPACE / {kind.toUpperCase()}</div><div className="dash-heading"><div><h1>{title.split(' ')[0]}<br/><span>{title.split(' ').slice(1).join(' ')||'workspace'}</span></h1><p>Signed in as {user?.email}</p></div><button className="subtle-button" disabled={signingOut} onClick={()=>void handleSignOut()}><LogOut size={18}/>{signingOut?'Logging out…':'Log out'}</button></div>{logoutMessage&&<div className="logout-error" role="alert">{logoutMessage}</div>}<div className="dash-grid"><Link className="dash-tile lime-tile" to="/app/orders/new"><span>01 / CUSTOMER</span><BookOpen/><h3>Request a manual</h3><p>Build a request and review your estimate.</p><ArrowUpRight/></Link><Link className="dash-tile" to="/app/writer"><span>02 / WRITER</span><UserRound/><h3>Writer workspace</h3><p>Application status, opportunities and assigned work.</p><ArrowUpRight/></Link><Link className="dash-tile" to="/app/runner"><span>03 / DELIVERY</span><Truck/><h3>Delivery workspace</h3><p>Application status and coordinated handovers.</p><ArrowUpRight/></Link></div><section className="dashboard-list"><div className="list-heading"><div><div className="eyebrow">YOUR ACTIVITY</div><h2>Application &amp; work</h2></div><Link to="/app/profile">Profile settings <ArrowUpRight size={16}/></Link></div>{apps.length?apps.map((a,i)=><div className="activity-row" key={a.id||i}><span className="activity-icon"><Clock3/></span><div><b>{a.order_number||a.full_name||'Application'}</b><small>{a.created_at?new Date(a.created_at).toLocaleDateString():'Status'}</small></div><span className="status-tag">{String(a.status||'pending_verification').replaceAll('_',' ')}</span></div>):<div className="empty-state"><div className="category-icon"><Sparkles/></div><h3>Nothing to show yet</h3><p>Once your request or application is submitted, updates will appear here.</p></div>}</section>{roles.includes('admin')&&<Link className="admin-link" to="/admin">Open admin console ↗</Link>}</div>
}

export function ProfilePage(){const {user}=useAuth();const nav=useNavigate();const [logoutMessage,setLogoutMessage]=useState('');const [signingOut,setSigningOut]=useState(false);const handleSignOut=async()=>{if(signingOut)return;setSigningOut(true);setLogoutMessage('');try{await signOut(nav);}catch{setLogoutMessage('Unable to log out. Please try again.');}finally{setSigningOut(false);}};return <PageFrame eyebrow="ACCOUNT / PROFILE" title={<>Your account,<br/><span>your settings.</span></>} intro="Account security and profile controls for your ECHO identity."><div className="pricing-note"><UserRound/><div><h3>{user?.email}</h3><p>Signed in securely with Supabase Auth.</p></div></div><button className="button" disabled={signingOut} onClick={()=>void handleSignOut()}><LogOut size={18}/>{signingOut?'Logging out…':'Log out'}</button>{logoutMessage&&<div className="logout-error" role="alert">{logoutMessage}</div>}</PageFrame>}
export function AdminPage(){const [counts,setCounts]=useState({writers:0,runners:0,orders:0});const [apps,setApps]=useState<any[]>([]);const [msg,setMsg]=useState('');useEffect(()=>{if(!supabase)return;Promise.all([supabase.from('writer_applications').select('id,status,full_name,created_at').eq('status','pending_verification'),supabase.from('delivery_partner_applications').select('id,status,full_name,created_at').eq('status','pending_verification'),supabase.from('orders').select('id,status,created_at')]).then(([w,r,o])=>{setCounts({writers:w.data?.length||0,runners:r.data?.length||0,orders:o.data?.length||0});setApps([...(w.data||[]).map(x=>({...x,type:'Writer'})),...(r.data||[]).map(x=>({...x,type:'Delivery partner'}))]);});},[]);const review=async(id:string,type:string,status:string)=>{if(!supabase)return;const table=type==='Writer'?'writer_applications':'delivery_partner_applications';const {error}=await supabase.from(table).update({status,reviewed_at:new Date().toISOString()}).eq('id',id);setMsg(error?error.message:`Updated application to ${status.replaceAll('_',' ')}.`);if(!error)setApps(x=>x.filter(a=>a.id!==id));};return <div className="section-wrap dashboard-wrap"><div className="eyebrow">RESTRICTED / ADMIN</div><div className="dash-heading"><div><h1>Admin<br/><span>console.</span></h1><p>Review queue and platform activity.</p></div><LockKeyhole/></div><div className="metric-grid">{[['Pending writers',counts.writers],['Pending delivery',counts.runners],['Total orders',counts.orders]].map(([x,n])=><div className="metric" key={x}><span>{x}</span><b>{n}</b></div>)}</div><section className="dashboard-list"><div className="list-heading"><h2>Applications to review</h2></div>{apps.length?apps.map(a=><div className="review-row" key={a.id}><div><span className="pill">{a.type}</span><b>{a.full_name}</b><small>{new Date(a.created_at).toLocaleDateString()}</small></div><div><button onClick={()=>void review(a.id,a.type,'approved')}>Approve</button><button onClick={()=>void review(a.id,a.type,'rejected')}>Reject</button></div></div>):<div className="empty-state"><h3>Queue is clear</h3><p>New applications will appear here after submission.</p></div>}{msg&&<div className="inline-message">{msg}</div>}</section></div>}
export function AdminCataloguePage(){
 const [courses,setCourses]=useState<any[]>([]);const [branches,setBranches]=useState<any[]>([]);const [terms,setTerms]=useState<any[]>([]);const [subjects,setSubjects]=useState<any[]>([]);const [course,setCourse]=useState('');const [branch,setBranch]=useState('');const [term,setTerm]=useState('');const [name,setName]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const loadBase=async()=>{if(!supabase)return;const {data}=await supabase.from('courses').select('id,code,name').eq('active',true).order('name');setCourses(data??[]);if(!course&&data?.length)setCourse(data[0].id);};
 useEffect(()=>{void loadBase();},[]);
 useEffect(()=>{if(!supabase||!course){setBranches([]);setTerms([]);return;}Promise.all([supabase.from('course_branches').select('id,name').eq('course_id',course).eq('active',true).order('sort_order'),supabase.from('terms').select('id,name,branch_id').eq('course_id',course).eq('active',true).order('sort_order')]).then(([b,t])=>{setBranches(b.data??[]);setTerms(t.data??[]);setBranch('');setTerm('');});},[course]);
 useEffect(()=>{if(!supabase||!course||!term){setSubjects([]);return;}let q=supabase.from('subjects').select('id,name,active').eq('term_id',term).order('name');q.then(({data})=>setSubjects(data??[]));},[course,branch,term]);
 const selected=courses.find(c=>c.id===course);const visibleTerms=selected?.code==='BTECH'?terms.filter(t=>t.branch_id===branch):terms.filter(t=>!t.branch_id);const add=async(e:React.FormEvent)=>{e.preventDefault();if(!supabase||!course||!term||!name.trim()||(selected?.code==='BTECH'&&!branch))return;setBusy(true);const {error}=await supabase.from('subjects').insert({term_id:term,name:name.trim(),active:true});setBusy(false);if(error)setMessage(error.message);else{invalidateCatalogueCache();setMessage('Subject added to the live catalogue.');setName('');const {data}=await supabase.from('subjects').select('id,name,active').eq('term_id',term).order('name');setSubjects(data??[]);}};
 const deactivate=async(id:string)=>{if(!supabase)return;const {error}=await supabase.from('subjects').update({active:false}).eq('id',id);setMessage(error?error.message:'Subject removed from customer choices.');if(!error){invalidateCatalogueCache();setSubjects(s=>s.map(x=>x.id===id?{...x,active:false}:x));}};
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

  if (isNativeApp()) {
    return (
      <section className="section-wrap native-download-guard">
        <div className="eyebrow">ANDROID APP</div>
        <h1>You are already in<br /><span>ECHO SCRIBE.</span></h1>
        <p>This install is the official Android app. Continue to Campus Home or sign in to place orders.</p>
        <Link className="button" to="/app">Open Campus Home</Link>
      </section>
    );
  }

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

      <div className="download-channels-grid min-w-0">
        <article className="pricing-note min-w-0">
          <div className="category-icon"><ShieldCheck /></div>
          <div className="min-w-0">
            <h3>Official Direct APK &amp; Uptodown</h3>
            <p className="break-words">
              Both echoscribe.shop/download and Uptodown distribute the identical Direct Release APK signed with ECHO SCRIBE’s dedicated Direct Release certificate. Direct builds verify future updates over HTTPS with SHA-256 before installing.
            </p>
          </div>
          <span className="pill">DIRECT / UPTODOWN</span>
        </article>
        <article className="pricing-note min-w-0">
          <div className="category-icon"><Clock3 /></div>
          <div className="min-w-0">
            <h3>Google Play Store</h3>
            <p className="break-words">
              A dedicated Google Play distribution build with Play App Signing and Play In-App Updates is prepared separately and will be linked here once published on Google Play.
            </p>
          </div>
          <span className="pill">COMING SOON</span>
        </article>
      </div>

      <div className="feature-list min-w-0">
        {[
          ['01', 'Download only from official channels', 'Only install ECHO SCRIBE from https://www.echoscribe.shop/download, Uptodown, or the official Google Play Store listing. Never install modified APKs.'],
          ['02', 'Allow "Install unknown apps" once', 'On Android 8+, tap the downloaded .apk file and allow your browser or Uptodown app permission to install apps from this source when prompted.'],
          ['03', 'Check app identity & permissions', 'Confirm the app name is ECHO SCRIBE (shop.echoscribe.app). Only Internet, Network State, Notifications (optional), and Direct Update Installer permissions are declared.'],
          ['04', 'Support & transparency', `Need help installing or verifying a build? Contact ${BUSINESS_CONTACT_EMAIL} or review our Privacy Policy and Terms of Service.`],
        ].map(([n, t, d]) => (
          <div className="feature-row min-w-0 overflow-hidden" key={n}>
            <span>{n}</span>
            <div className="min-w-0 break-words"><h3>{t}</h3><p className="break-words">{d}</p></div>
            <ArrowUpRight className="shrink-0" />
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

export function LegalPage({kind}:{kind:'terms'|'privacy'}){const terms=kind==='terms';return <PageFrame eyebrow={`ECHO SCRIBE / ${terms?'TERMS':'PRIVACY'}`} title={terms?<>Use ECHO<br/><span>thoughtfully.</span></>:<>Your details<br/><span>stay yours.</span></>} intro={terms?'These plain-language terms explain what to expect while using the ECHO SCRIBE campus service.':'We collect only the account, application and order details needed to operate the service.'}><div className="legal-copy"><h3 id={terms ? 'refunds' : undefined}>{terms?'Service & confirmation':'Information we handle'}</h3><p>{terms?'Submitting a request is not a confirmed order. ECHO will review scope and provide a final quote; work begins only after you confirm it. Cancellations and Cashfree refunds are reviewed by the ECHO admin team based on order stage, with approved refunds issued back to the original payment method.':'Account details come from your sign-in provider. You provide application, order, pickup and reference information as needed.'}</p><h3>{terms?'Physical materials':'Storage & access'}</h3><p>{terms?'Reference uploads are source material. A blank physical manual is coordinated separately through campus pickup. The four physical handovers are recorded with an expiring QR or one-time code.':'Order references and uploaded application samples are stored in private buckets. Access is restricted to the account owner and authorised administrators or assigned service participants. Do not upload unrelated sensitive information.'}</p><h3>Questions &amp; account deletion</h3><p>For help with an account or request, contact support@echoscribe.shop. You can also request account deletion directly inside Account Settings (/app/profile#account-settings) or by emailing support@echoscribe.shop from your registered email; completed transaction ledger records required for accounting compliance are retained anonymized.</p></div></PageFrame>}
function PageFrame({eyebrow,title,intro,children}:any){return <div className="section-wrap page-frame"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{intro&&<p className="page-intro">{intro}</p>}<div className="page-content">{children}</div></div>}
