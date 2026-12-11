import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { ArrowUpRight, Bell, ChevronDown, Instagram, LogOut, Mail, Menu, Settings, UserRound, X } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { signOutAndRedirect } from '../auth/signOut.js';
import { supabase } from '../lib/supabase';
import { initNativeAppListeners } from '../lib/nativeBridge';
import { INSTAGRAM_URL, InstagramFollowSection } from './InstagramFollowSection';
import { BUSINESS_WEBSITE_URL, FOUNDER_LEGAL_NAME } from './FounderSection';
import { SeoHead } from './SeoHead';

const publicLinks = [['How it works', '/how-it-works'], ['About us', '/about'], ['Pricing', '/pricing'], ['Become a writer', '/join/writer']];

function getRoleLabel(roles: string[]) {
  if (roles.includes('admin')) return 'Admin';
  if (roles.includes('writer') && roles.includes('runner')) return 'Writer & Runner';
  if (roles.includes('writer')) return 'Manual Writer';
  if (roles.includes('runner')) return 'ECHO Runner';
  return 'Student / Customer';
}

function NotificationInbox() {
  const { user, roles, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    if (!user || !supabase) return;
    const { data, error: loadError } = await supabase.rpc('my_marketplace_notifications');
    if (loadError) { setError('Notifications could not be loaded.'); return; }
    setError('');
    setItems(data ?? []);
  };
  useEffect(() => {
    if (!user) { setItems([]); return; }
    void load();
    const refresh = window.setInterval(() => void load(), 30000);
    const channel = supabase?.channel(`marketplace-notifications-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'marketplace_notifications', filter: `user_id=eq.${user.id}` }, () => void load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'application_review_events', filter: `user_id=eq.${user.id}` }, () => { void refreshRoles(); void load(); })
      .subscribe();
    return () => { window.clearInterval(refresh); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [user?.id, refreshRoles]);
  const unread = items.filter(item => !item.read_at).length;
  const resolveTarget = (item: any) => {
    const title = String(item.title || '').toLowerCase();
    if (!item.order_id && title.includes('runner')) return '/app/runner';
    if (title.includes('pickup task') || title.includes('runner assigned')) {
      if (roles.includes('runner') && !roles.includes('admin')) return '/app/runner';
    }
    if (roles.includes('admin')) return '/admin';
    if (roles.includes('writer')) return '/app/writer';
    if (roles.includes('runner')) return '/app/runner';
    return '/app/orders';
  };
  const openNotification = async (item: any) => {
    if (supabase && !item.read_at) {
      const { error: readError } = await supabase.rpc('mark_marketplace_notification_read', { p_notification_id: item.notification_id });
      if (!readError) setItems(current => current.map(entry => entry.notification_id === item.notification_id ? { ...entry, read_at: new Date().toISOString() } : entry));
    }
    if (!item.order_id) void refreshRoles();
    setOpen(false);
    navigate(resolveTarget(item));
  };
  if (!user) return null;
  return <div className="notification-center">
    <button className="notification-trigger" type="button" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => { setOpen(value => !value); if (!open) void load(); }}>
      <Bell size={19}/>{unread>0&&<span>{unread>9?'9+':unread}</span>}
    </button>
    {open&&<div className="notification-popover" role="region" aria-label="Notifications">
      <div className="notification-popover-head"><b>Notifications</b><span>{unread} unread</span></div>
       {error?<p className="notification-empty" role="status">{error}</p>:items.length?items.map(item=><button className={`notification-item${item.read_at?' read':''}`} type="button" key={item.notification_id} onClick={()=>void openNotification(item)}><b>{item.title}</b><span>{item.body}</span><small>{item.order_id?`Order ${String(item.order_id).slice(0,8)}`:'Application update'} · {new Date(item.created_at).toLocaleString()}</small></button>):<p className="notification-empty">No updates yet.</p>}
    </div>}
  </div>;
}

export function SiteLayout() {
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const accountMenu = useRef<HTMLDivElement>(null);
  const { user, roles } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const showInstagramSection = !pathname.startsWith('/app') && !pathname.startsWith('/admin');

  useEffect(() => initNativeAppListeners(to => navigate(to)), [navigate]);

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

  const displayName = String(user?.user_metadata?.full_name || user?.user_metadata?.name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'ECHO account');
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const avatarUrl = String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '');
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

  return <>
    <SeoHead />
    <header className="topbar">
      <Link to="/" className="wordmark" aria-label="ECHO SCRIBE home"><img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" /></Link>
      <nav className={open ? 'nav open' : 'nav'} aria-label="Main navigation">
        {publicLinks.map(([label, href]) => <NavLink onClick={() => setOpen(false)} key={href} to={href}>{label}</NavLink>)}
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
        <NotificationInbox />
        {user ? <div className="account-menu" ref={accountMenu}>
          <button className="account-trigger" type="button" aria-label="Open profile and account menu" aria-haspopup="menu" aria-expanded={accountOpen} onClick={() => { setAccountOpen(value => !value); setLogoutError(''); }}>
            <span className="account-avatar">{avatarUrl ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials || <UserRound size={18} />}</span>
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
        </div> : <Link className="login-link" to="/login">Sign in / Sign up</Link>}
        <Link className="button button-small" to={user ? '/app/orders/new' : '/login'}>Order now <ArrowUpRight size={16} /></Link>
        <button className="menu-toggle" type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Close navigation' : 'Open navigation'}>{open ? <X /> : <Menu />}</button>
      </div>
    </header>
    {logoutError && <div className="site-logout-error" role="alert">{logoutError}</div>}
    <main><Outlet /></main>
    {showInstagramSection && <InstagramFollowSection />}
    <footer className="footer">
      <div className="footer-main">
        <div className="footer-brand">
          <Link to="/" className="wordmark footer-wordmark" aria-label="ECHO SCRIBE home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" />
          </Link>
          <p className="footer-tagline">Student to student. On campus.</p>
          <p className="footer-sub">Independent student-powered handwritten manuals and coordinated campus handovers.</p>
          <p className="footer-founder">Founder: <b>{FOUNDER_LEGAL_NAME}</b></p>
        </div>
        <div className="footer-links">
          <span className="footer-col-label">NAVIGATION</span>
          <Link to="/">Home</Link>
          <Link to="/how-it-works">How it works</Link>
          <Link to="/about">About Us</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </div>
        <div className="footer-join">
          <span className="footer-col-label">OPPORTUNITIES</span>
          <Link to="/join/writer">Become a Writer <ArrowUpRight size={15} aria-hidden="true" /></Link>
          <Link to="/join/delivery-partner">Become a Runner <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
        <div className="footer-connect">
          <span className="footer-col-label">SUPPORT &amp; SOCIAL</span>
          <a className="footer-contact-link" href="mailto:support@echoscribe.shop">
            <Mail size={16} aria-hidden="true" /> Contact / Support · support@echoscribe.shop
          </a>
          <a className="footer-contact-link" href={BUSINESS_WEBSITE_URL} target="_blank" rel="noopener noreferrer">
            <ArrowUpRight size={16} aria-hidden="true" /> {BUSINESS_WEBSITE_URL}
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
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} ECHO SCRIBE · Founder: {FOUNDER_LEGAL_NAME}. All rights reserved.</span>
        <div className="credit">
          <span>Crafted with creativity by</span>
          <img src="/brand/echo-media-team.jpeg" alt="ECHO Media Team" />
        </div>
      </div>
    </footer>
  </>;
}

export function Protected({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { user, roles, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="state-screen">Checking your account…</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (admin && !roles.includes('admin')) return <div className="state-screen"><h2>Admin access only</h2><p>This account is not authorised for the admin workspace.</p></div>;
  return <>{children}</>;
}

export async function signOut(navigate: NavigateFunction) {
  await signOutAndRedirect(supabase?.auth ?? null, navigate);
}
