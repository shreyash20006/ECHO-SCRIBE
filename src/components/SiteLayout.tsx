import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useNavigationType, type NavigateFunction } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ChevronDown, ClipboardList, Compass, Home, Instagram, Linkedin, LogOut, Mail, Menu, PenTool, PlusCircle, Settings, ShieldCheck, Truck, UserRound, Wallet, WifiOff, X } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { signOutAndRedirect } from '../auth/signOut.js';
import { clearAllNativeAuthStorage } from '../lib/supabaseStorage';
import { supabase } from '../lib/supabase';
import {
  hideNativeSplash,
  initNativeAppListeners,
  initNativeShell,
  isNativeApp,
  openExternalUrl,
  registerBackOverlayHandler,
  subscribeNetworkStatus,
  tryConsumeBackOverlay,
} from '../lib/nativeBridge';
import { getAuthorizedMobileNavItems, type MobileNavItem } from '../lib/nativeRouting.js';
import { triggerNativeHaptic } from '../lib/nativeCapabilities';
import {
  deactivatePushTokenOnLogout,
  drainPendingPushTapAction,
  initPushNotificationsForUser,
  removePushListeners,
} from '../lib/pushNotifications';
import { INSTAGRAM_URL, InstagramFollowSection } from './InstagramFollowSection';
import { NotificationCentre } from './NotificationCentre';
import { SeoHead } from './SeoHead';
import { AppUpdateSheet } from './AppUpdateSheet';
import { BrandedSplashScreen } from './BrandedSplashScreen';
import { PaymentLogoStrip } from './PaymentLogoStrip';
import { UserAvatar } from './UserAvatar';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { useHideOnScroll } from '../lib/useHideOnScroll';
import { useTheme } from '../theme/ThemeProvider';

const publicLinks = [['Digital Library', '/library'], ['Roadmap', '/roadmap'], ['How it works', '/how-it-works'], ['Mentorship', '/mentorship'], ['About us', '/about'], ['Pricing', '/pricing'], ['Become a writer', '/join/writer']];

const prefetchedRouteGroups = new Set<string>();
function prefetchRoute(to: string) {
  if (typeof window === 'undefined') return;
  const path = to.split('#')[0].split('?')[0];
  let group = '';
  let loader: (() => Promise<unknown>) | null = null;
  if (path === '/mentorship') {
    group = 'mentorship';
    loader = () => import('../pages/MentorshipComingSoonPage');
  } else if (path === '/library' || path.startsWith('/library/')) {
    group = 'library';
    loader = () => import('../pages/DigitalLibraryPages');
  } else if (path === '/roadmap' || path.startsWith('/roadmap/')) {
    group = 'roadmap';
    loader = () => import('../pages/RoadmapPage');
  } else if (path === '/about-founder') {
    group = 'about-founder';
    loader = () => import('../pages/AboutFounderPage');
  } else if (path.startsWith('/app/explore')) {
    group = 'explore';
    loader = () => import('../pages/ExploreManualsPage');
  } else if (path.startsWith('/join/') || path.startsWith('/app/writer') || path.startsWith('/app/runner') || path.startsWith('/app/orders') || path === '/app/profile' || path.startsWith('/admin')) {
    group = 'workflows';
    loader = () => import('../pages/Workflows');
  } else if (path === '/how-it-works' || path === '/about' || path === '/pricing' || path === '/login' || path === '/') {
    group = 'pages';
    loader = () => import('../pages/Pages');
  }
  if (group && loader && !prefetchedRouteGroups.has(group)) {
    prefetchedRouteGroups.add(group);
    loader().catch(() => {
      prefetchedRouteGroups.delete(group);
    });
  }
}

function getTimeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Good Morning';
  if (hour >= 12 && hour < 17) return 'Good Afternoon';
  if (hour >= 17 && hour < 21) return 'Good Evening';
  return 'Good Night';
}

function getRoleLabel(roles: string[]) {
  if (roles.includes('admin')) return 'Admin';
  if (roles.includes('writer') && roles.includes('runner')) return 'Writer & Runner';
  if (roles.includes('writer')) return 'Manual Writer';
  if (roles.includes('runner')) return 'ECHO Runner';
  return 'Student / Customer';
}

function getNativeHeaderMeta(pathname: string, roles: string[]): { title: string; badge: string; showBack: boolean } {
  const badge = roles.includes('admin')
    ? 'ADMIN'
    : roles.includes('writer') && roles.includes('runner')
      ? 'WRITER · RUNNER'
      : roles.includes('writer')
        ? 'WRITER'
        : roles.includes('runner')
          ? 'RUNNER'
          : 'STUDENT';

  if (pathname === '/app/mentorship') return { title: 'Mentorship', badge, showBack: false };

  if (pathname === '/app/orders/new') return { title: 'New Request', badge, showBack: true };
  if (pathname === '/app/orders') return { title: 'My Orders', badge, showBack: false };
  if (pathname === '/app/writer') return { title: 'Writer Work', badge, showBack: false };
  if (pathname === '/app/runner') return { title: 'Runner', badge, showBack: false };
  if (pathname === '/app/profile') return { title: 'Profile', badge, showBack: false };
  if (pathname === '/app/handover') return { title: 'Handover', badge, showBack: true };
  if (pathname.startsWith('/app/application/')) return { title: 'Application', badge, showBack: true };
  if (pathname.startsWith('/admin/runner-applications/')) return { title: 'Runner Review', badge, showBack: true };
  if (pathname === '/admin') return { title: 'Admin Console', badge, showBack: false };
  if (pathname === '/app') return { title: 'Home', badge, showBack: false };
  if (pathname === '/login') return { title: 'Sign In', badge: '', showBack: true };
  if (pathname === '/how-it-works') return { title: 'How It Works', badge: '', showBack: true };
  if (pathname === '/pricing') return { title: 'Pricing', badge: '', showBack: true };
  if (pathname.startsWith('/join/')) return { title: 'Apply', badge: '', showBack: true };
  if (pathname === '/terms') return { title: 'Terms', badge: '', showBack: true };
  if (pathname === '/privacy') return { title: 'Privacy', badge: '', showBack: true };
  return { title: 'ECHO SCRIBE', badge: '', showBack: false };
}

const bottomNavIcons: Record<MobileNavItem['id'], typeof Home> = {
  home: Home,
  manuals: Compass,
  orders: ClipboardList,
  new_order: PlusCircle,
  wallet: Wallet,
  writer: PenTool,
  runner: Truck,
  admin: ShieldCheck,
  profile: UserRound,
};

export function SiteLayout() {
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [backNotice, setBackNotice] = useState('');
  const [authWelcomeName, setAuthWelcomeName] = useState('');
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartY = useRef<number | null>(null);
  const accountMenu = useRef<HTMLDivElement>(null);
  const { user, roles, loading: authLoading, sessionNotice, profileDisplayName, profileAvatarUrl, clearSessionNotice, refreshSession } = useAuth();
  const { effectiveConfig: themeConfig } = useTheme();
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  const pathnameRef = useRef(pathname);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const previousRouteKeyRef = useRef(`${pathname}${search}`);
  pathnameRef.current = pathname;
  const wasOfflineRef = useRef(false);
  const navigate = useNavigate();
  const nativeApp = isNativeApp();
  const isWorkspaceRoute = pathname.startsWith('/app') || pathname.startsWith('/admin');
  const isStandaloneMentorship = pathname === '/mentorship';
  const isStandaloneLibrary = pathname === '/library' || pathname.startsWith('/library/');
  const isStandaloneRoadmap = pathname === '/roadmap' || pathname.startsWith('/roadmap/');
  const isWebAdminConsole = !nativeApp && pathname.startsWith('/admin');
  const isWebRunnerConsole = !nativeApp && pathname === '/app/runner';
  const isWebWriterConsole = !nativeApp && pathname === '/app/writer';
  const isWebStudentConsole = !nativeApp && (
    pathname === '/app'
    || pathname.startsWith('/app/explore')
    || pathname.startsWith('/app/orders')
    || pathname === '/app/profile'
    || pathname === '/app/mentorship'
    || pathname === '/app/pricing'
    || pathname === '/app/wallet'
    || pathname === '/app/services'
    || pathname === '/app/refer'
  );
  const isLoggedInPublicHome = Boolean(user) && pathname === '/';
  const hideWebChrome = isWebAdminConsole || isWebRunnerConsole || isWebWriterConsole || isWebStudentConsole || isStandaloneMentorship || isStandaloneLibrary || isStandaloneRoadmap || isLoggedInPublicHome;
  const isLoginRoute = pathname === '/login';
  const showInstagramSection = !nativeApp && !isWorkspaceRoute && !isStandaloneMentorship && !isStandaloneLibrary && !isStandaloneRoadmap && !isLoginRoute;
  const showFooter = !nativeApp && !hideWebChrome && !isLoginRoute;
  const mobileNavItems = nativeApp && user && (isWorkspaceRoute || pathname === '/') ? getAuthorizedMobileNavItems(roles) : [];
  const nativeHeader = getNativeHeaderMeta(pathname, roles);
  const hideNativeTopbar = nativeApp && pathname === '/app';
  const headerHidden = useHideOnScroll(pathname, open || accountOpen);

  useEffect(() => {
    if (!user || authLoading || typeof window === 'undefined') return;
    try {
      const welcomeFlag = window.sessionStorage.getItem('echo-scribe-auth-welcome');
      if (!welcomeFlag || (welcomeFlag !== '1' && welcomeFlag !== user.id)) return;
      window.sessionStorage.removeItem('echo-scribe-auth-welcome');
      const rawName = String(
        profileDisplayName
        || user.user_metadata?.full_name
        || user.user_metadata?.name
        || user.user_metadata?.display_name
        || user.email?.split('@')[0]
        || '',
      ).trim();
      const firstName = rawName ? rawName.split(/\s+/)[0] : '';
      setAuthWelcomeName(firstName ? `${getTimeGreeting()}, ${firstName}` : getTimeGreeting());
    } catch {
      // Session storage can be unavailable in restricted browser contexts.
    }
  }, [user?.id, authLoading, profileDisplayName]);

  useEffect(() => {
    if (!authWelcomeName) return;
    const timer = window.setTimeout(() => setAuthWelcomeName(''), 3400);
    return () => window.clearTimeout(timer);
  }, [authWelcomeName]);

  useEffect(() => {
    let cleanupShell: (() => void) | undefined;
    void initNativeShell().then(cleanup => { cleanupShell = cleanup; });
    return () => { cleanupShell?.(); };
  }, []);

  useEffect(() => {
    if (!authLoading) {
      void hideNativeSplash();
    }
  }, [authLoading]);

  useEffect(() => {
    if (!nativeApp) return;
    const timer = window.setTimeout(() => {
      void hideNativeSplash();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp || !user?.id) {
      void removePushListeners();
      return;
    }
    void initPushNotificationsForUser({
      userId: user.id,
      roles,
      onNavigate: to => navigate(to),
    });
  }, [nativeApp, user?.id, roles, navigate]);

  useEffect(() => {
    return subscribeNetworkStatus(status => {
      const connected = Boolean(status.connected);
      setIsOnline(connected);
      if (!connected) {
        wasOfflineRef.current = true;
      } else if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        void refreshSession();
      }
    });
  }, [refreshSession]);

  useEffect(() => {
    let noticeTimer: number | undefined;
    const cleanup = initNativeAppListeners({
      navigate: (to, navOptions) => navigate(to, navOptions),
      getPathname: () => pathnameRef.current,
      onResume: () => {
        void drainPendingPushTapAction();
        return refreshSession();
      },
      onBackNotice: msg => {
        setBackNotice(msg);
        if (noticeTimer) window.clearTimeout(noticeTimer);
        noticeTimer = window.setTimeout(() => setBackNotice(''), 2200);
      },
    });
    return () => {
      if (noticeTimer) window.clearTimeout(noticeTimer);
      cleanup();
    };
  }, [navigate, refreshSession]);

  useEffect(() => {
    if (!nativeApp) return;
    const currentKey = `${pathname}${search}`;
    const prevKey = previousRouteKeyRef.current;
    if (prevKey !== currentKey) {
      scrollPositionsRef.current[prevKey] = window.scrollY;
      previousRouteKeyRef.current = currentKey;
      const savedY = navigationType === 'POP' ? scrollPositionsRef.current[currentKey] ?? 0 : 0;
      window.requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: 'auto' }));
    }
  }, [nativeApp, pathname, search, navigationType]);

  useEffect(() => {
    setOpen(false);
    setAccountOpen(false);
  }, [pathname, search]);

  useEffect(() => {
    if (!open && !accountOpen) return;
    return registerBackOverlayHandler(() => {
      if (accountOpen) {
        setAccountOpen(false);
        return true;
      }
      if (open) {
        setOpen(false);
        return true;
      }
      return false;
    });
  }, [open, accountOpen]);

  useEffect(() => {
    if (nativeApp || typeof window === 'undefined') return;
    const warmPublicRoutes = () => {
      prefetchRoute('/library');
      prefetchRoute('/roadmap');
      prefetchRoute('/how-it-works');
      prefetchRoute('/mentorship');
      prefetchRoute('/join/writer');
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(warmPublicRoutes, { timeout: 1800 });
      return () => w.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(warmPublicRoutes, 1200);
    return () => window.clearTimeout(timer);
  }, [nativeApp]);

  useEffect(() => {
    if (!accountOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenu.current?.contains(event.target)) setAccountOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!nativeApp) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(href)) return;
      try {
        const parsed = new URL(href);
        if (parsed.hostname === 'echoscribe.shop' || parsed.hostname === 'www.echoscribe.shop') return;
        event.preventDefault();
        void openExternalUrl(href);
      } catch {
        // Ignore malformed external URLs and let the WebView handle them.
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [nativeApp]);

  useEffect(() => {
    if (!nativeApp) return;
    const onTouchStart = (event: TouchEvent) => {
      if (window.scrollY > 4) {
        pullStartY.current = null;
        return;
      }
      pullStartY.current = event.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (pullStartY.current == null) return;
      const delta = (event.touches[0]?.clientY ?? pullStartY.current) - pullStartY.current;
      setPullDistance(delta > 0 ? Math.min(delta, 88) : 0);
    };
    const onTouchEnd = () => {
      if (pullDistance >= 72) {
        window.location.reload();
        return;
      }
      pullStartY.current = null;
      setPullDistance(0);
    };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [nativeApp, pullDistance]);

  const displayName = String(profileDisplayName || user?.user_metadata?.full_name || user?.user_metadata?.name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'ECHO account');
  const avatarUrl = String(profileAvatarUrl || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '');
  const roleLabel = getRoleLabel(roles);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      await signOut(navigate);
      setAccountOpen(false);
      setOpen(false);
    } catch {
      setLogoutError('Unable to log out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  if (nativeApp && authLoading) {
    return <>
      <SeoHead />
      <BrandedSplashScreen message="Restoring your session…" />
    </>;
  }

  return <>
    <SeoHead />
    {authWelcomeName && (
      <div className="auth-welcome-toast" role="status" aria-live="polite" aria-atomic="true">
        <span className="auth-welcome-toast-dot" aria-hidden="true" />
        <span>{authWelcomeName}</span>
      </div>
    )}
    {nativeApp && pullDistance > 12 && (
      <div className="native-pull-refresh" style={{ height: pullDistance }} role="status">
        {pullDistance >= 72 ? 'Release to refresh' : 'Pull to refresh'}
      </div>
    )}
    {nativeApp && !hideNativeTopbar ? (
      <header className="native-app-topbar">
        <div className="native-app-topbar-left">
          {nativeHeader.showBack && (
            <button
              type="button"
              className="native-app-back"
              aria-label="Go back"
              onClick={() => {
                void triggerNativeHaptic('light');
                if (tryConsumeBackOverlay()) return;
                if (window.history.length > 1) navigate(-1);
                else navigate(user ? '/app' : '/');
              }}
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          )}
          <Link to={user ? '/app' : '/'} className="wordmark native-wordmark" aria-label="ECHO SCRIBE home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" />
          </Link>
          <div className="native-app-title-group">
            <b>{nativeHeader.title}</b>
            {user && nativeHeader.badge && <span className="native-role-chip">{nativeHeader.badge}</span>}
          </div>
        </div>
        <div className="native-app-topbar-actions">
          {user ? (
            <>
              <NotificationCentre />
              <Link
                to="/app/profile"
                className="native-avatar-link"
                aria-label="Open profile"
                onClick={() => void triggerNativeHaptic('light')}
              >
                <UserAvatar src={avatarUrl} name={displayName} email={user.email} size="sm" />
              </Link>
            </>
          ) : (
            pathname !== '/login' && <Link className="native-signin-chip" to="/login">Sign in</Link>
          )}
        </div>
      </header>
    ) : !hideWebChrome ? (
      <header className="topbar" data-header-hidden={headerHidden ? 'true' : 'false'}>
        <Link to="/" className="wordmark" aria-label="ECHO SCRIBE home"><img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" /></Link>
        <nav className={open ? 'nav open' : 'nav'} aria-label="Main navigation">
          {publicLinks.map(([label, href]) => (
            <NavLink
              onClick={() => setOpen(false)}
              onMouseEnter={() => prefetchRoute(href)}
              onFocus={() => prefetchRoute(href)}
              onTouchStart={() => prefetchRoute(href)}
              key={href}
              to={href}
            >
              {label}
            </NavLink>
          ))}
          <Link className="mobile-only" onClick={() => setOpen(false)} to="/join/delivery-partner">Delivery partner</Link>
          {user && <>
            <Link className="mobile-only account-mobile-link" onClick={() => setOpen(false)} to="/app/profile"><UserRound size={19} /> Profile</Link>
            <Link className="mobile-only account-mobile-link" onClick={() => setOpen(false)} to="/app/profile#account-settings"><Settings size={19} /> Account settings</Link>
            <button className="mobile-only account-mobile-logout" type="button" disabled={signingOut} onClick={() => void handleSignOut()}>
              <LogOut size={19} /> {signingOut ? 'Logging out…' : 'Log out'}
            </button>
            {logoutError && <div className="mobile-only logout-error" role="alert">{logoutError}</div>}
          </>}
        </nav>
        <div className="top-actions">
          <NotificationCentre />
          {user ? <div className="account-menu" ref={accountMenu}>
            <button className="account-trigger" type="button" aria-label="Open profile and account menu" aria-haspopup="menu" aria-expanded={accountOpen} onClick={() => { setAccountOpen(value => !value); setLogoutError(''); }}>
              <UserAvatar src={avatarUrl} name={displayName} email={user.email} size="sm" />
              <span className="account-trigger-copy"><b>{displayName}</b><small>{roleLabel}</small></span>
              <ChevronDown className="account-chevron" size={16} aria-hidden="true" />
            </button>
            {accountOpen && <div className="account-popover" role="menu" aria-label="Account menu">
              <div className="account-popover-heading"><b>{displayName}</b><span>{roleLabel}</span>{user.email && <small>{user.email}</small>}</div>
              <Link role="menuitem" to="/app/profile" onClick={() => setAccountOpen(false)}><UserRound size={18} /> Profile</Link>
              <Link role="menuitem" to="/app/profile#account-settings" onClick={() => setAccountOpen(false)}><Settings size={18} /> Account settings</Link>
              <button className="account-logout" role="menuitem" type="button" disabled={signingOut} onClick={() => void handleSignOut()}><LogOut size={18} /> {signingOut ? 'Logging out…' : 'Log out'}</button>
              {logoutError && <p className="logout-error" role="alert">{logoutError}</p>}
            </div>}
          </div> : <Link className="login-link" to="/login" onMouseEnter={() => prefetchRoute('/login')} onFocus={() => prefetchRoute('/login')}>Sign in / Sign up</Link>}
          <Link className="button button-small" to={user ? '/app/orders/new' : '/login'} onMouseEnter={() => prefetchRoute(user ? '/app/orders/new' : '/login')} onFocus={() => prefetchRoute(user ? '/app/orders/new' : '/login')}>Order now <ArrowUpRight size={16} /></Link>
          <button className="menu-toggle" type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Close navigation' : 'Open navigation'}>{open ? <X /> : <Menu />}</button>
        </div>
      </header>
    ) : null}
    {!isOnline && nativeApp && (
      <div className="native-offline-screen" role="alert">
        <WifiOff size={28} aria-hidden="true" />
        <h2>You are offline</h2>
        <p>Reconnect to sync orders, payments, mentorship bookings, and handovers.</p>
        <button type="button" className="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    )}
    {!isOnline && !nativeApp && (
      <div className="native-network-banner" role="status">
        <WifiOff size={16} aria-hidden="true" />
        <span>You are offline. Reconnect to sync orders, payments, or handovers.</span>
      </div>
    )}
    {sessionNotice && (
      <div className="native-session-banner" role="status">
        <span>{sessionNotice}</span>
        <button type="button" className="subtle-button" onClick={clearSessionNotice}>Dismiss</button>
      </div>
    )}
    {logoutError && <div className="site-logout-error" role="alert">{logoutError}</div>}
    <main className={mobileNavItems.length ? 'with-native-bottom-nav' : undefined}>
      <RouteErrorBoundary resetKey={pathname}>
        <Suspense fallback={(
          <div className="route-loading-state" role="status" aria-label="Loading page content">
            <img src="/brand/echo-scribe-logo.jpeg" alt="" />
            <span className="route-loading-copy"><i /><i /><i /></span>
          </div>
        )}>
          <div key={pathname} className="site-route-stage">
            <Outlet />
          </div>
        </Suspense>
      </RouteErrorBoundary>
    </main>
    {showInstagramSection && <InstagramFollowSection />}
    {mobileNavItems.length > 0 && (
      <nav className="native-bottom-nav" aria-label="App navigation">
        {mobileNavItems.map(item => {
          const Icon = bottomNavIcons[item.id];
          const active = item.to.startsWith('/app?') || item.to === '/app'
            ? pathname === '/app'
            : pathname.startsWith(item.to);
          return (
            <Link
              key={item.id}
              to={item.to}
              className={active ? 'native-bottom-link active' : 'native-bottom-link'}
              onClick={() => void triggerNativeHaptic('light')}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    )}
    {backNotice && <div className="native-toast" role="status">{backNotice}</div>}
    {nativeApp && <AppUpdateSheet />}
    {showFooter && <PaymentLogoStrip />}
    {showFooter && <footer className="footer">
      <div className="footer-main">
        <div className="footer-brand">
          <Link to="/" className="wordmark footer-wordmark" aria-label="ECHO SCRIBE home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" />
          </Link>
          <p className="footer-tagline">{themeConfig.portalTagline || 'Student to student. On campus.'}</p>
          <p className="footer-sub">Handwritten manuals. Student-powered. Campus-connected.</p>
        </div>
        <div className="footer-links">
          <span className="footer-col-label">EXPLORE</span>
          <Link to="/">Home</Link>
          <Link to="/how-it-works">How it works</Link>
          <Link to="/app/explore">Explore Manuals</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/about">About Us</Link>
          <Link to="/#faq">FAQs</Link>
        </div>
        <div className="footer-join">
          <span className="footer-col-label">JOIN THE ECHO NETWORK</span>
          <Link to="/join/writer">Become a Writer <ArrowUpRight size={15} aria-hidden="true" /></Link>
          <Link to="/join/delivery-partner">Become a Runner <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
        <div className="footer-connect">
          <span className="footer-col-label">GET IN TOUCH</span>
          <a className="footer-contact-link" href="mailto:support@echoscribe.shop">
            <Mail size={16} aria-hidden="true" /> support@echoscribe.shop
          </a>
          <a
            className="footer-social-link"
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ECHO SCRIBE Instagram (opens in a new tab)"
          >
            <Instagram size={16} aria-hidden="true" /> Instagram · @echoscribe.shop
          </a>
          <a
            className="footer-social-link"
            href="https://www.linkedin.com/company/echoscribeshop"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ECHO SCRIBE LinkedIn (opens in a new tab)"
          >
            <Linkedin size={16} aria-hidden="true" /> LinkedIn · echoscribeshop
          </a>
        </div>
      </div>
      <div className="footer-bottom">
        <nav className="footer-legal" aria-label="Legal">
          <Link to="/terms">Terms &amp; Conditions</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/terms#refunds">Refund &amp; Cancellation Policy</Link>
        </nav>
        <span className="footer-copyright">© 2026 ECHO SCRIBE. All rights reserved.</span>
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-[#F5F5F0] border border-[#343834]/30 text-[#141F00] shrink-0">
          <span className="text-[11px] font-semibold tracking-wide text-[#343834] uppercase">Payments by</span>
          <img src="/brand/cashfree-logo.png" alt="Cashfree Payments" className="h-[18px] w-auto object-contain block" />
        </div>
        <div className="credit">
          <span>Crafted by ECHO Media</span>
          <img src="/brand/echo-media-team.jpeg" alt="ECHO Media Team" />
        </div>
      </div>
    </footer>}
  </>;
}

export function Protected({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { user, roles, loading } = useAuth();
  const location = useLocation();
  if (loading) return <BrandedSplashScreen message="Checking your account…" />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (admin && !roles.includes('admin')) return <div className="state-screen"><h2>Admin access only</h2><p>This account is not authorised for the admin workspace.</p></div>;
  return <>{children}</>;
}

export async function signOut(navigate: NavigateFunction) {
  await deactivatePushTokenOnLogout();
  await signOutAndRedirect(supabase?.auth ?? null, navigate);
  await clearAllNativeAuthStorage();
}
