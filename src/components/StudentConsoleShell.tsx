import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bookmark,
  BookOpen,
  Briefcase,
  Building2,
  Compass,
  Gift,
  Home,
  LifeBuoy,
  LogOut,
  Menu,
  Package,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { NotificationCentre } from './NotificationCentre';
import { UserAvatar } from './UserAvatar';
import { useAuth } from '../auth/AuthProvider';
import { isNativeApp } from '../lib/nativeBridge';

export type StudentConsoleTab = 'home' | 'explore' | 'mentorship' | 'orders' | 'new_order' | 'pricing' | 'wallet' | 'services' | 'opportunities' | 'saved' | 'support' | 'mentor' | 'organisation' | 'refer' | 'profile';

interface StudentConsoleShellProps {
  title: string;
  subtitle?: string;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  headerAction?: ReactNode;
  onSignOut?: () => void;
  signingOut?: boolean;
  children: ReactNode;
}

export function StudentConsoleShell({
  title,
  subtitle = 'Student to student. On campus.',
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search subjects, orders, courses…',
  headerAction,
  onSignOut,
  signingOut = false,
  children,
}: StudentConsoleShellProps) {
  const { user, roles, profileDisplayName, profileAvatarUrl } = useAuth();
  const { pathname } = useLocation();
  const nativeApp = isNativeApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const lightSurface = pathname === '/app'
    || pathname.startsWith('/app/orders')
    || pathname === '/app/wallet'
    || pathname === '/app/handover'
    || pathname === '/__course-flow-preview';

  const displayName = String(
    profileDisplayName
    || user?.user_metadata?.full_name
    || user?.user_metadata?.name
    || user?.email?.split('@')[0]
    || 'Student',
  );
  const avatarUrl = String(profileAvatarUrl || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '');

  const primaryNav: Array<{ id: StudentConsoleTab; label: string; to: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', to: '/app', icon: Home },
    { id: 'explore', label: 'Explore Manuals', to: '/app/explore', icon: Compass },
    { id: 'mentorship', label: 'Mentorship', to: '/app/mentorship', icon: Sparkles },
    { id: 'orders', label: 'My Orders', to: '/app/orders', icon: Package },
    { id: 'new_order', label: 'New Request', to: '/app/orders/new', icon: PlusCircle },
    { id: 'pricing', label: 'Pricing', to: '/app/pricing', icon: Wallet },
    { id: 'wallet', label: 'Echo Wallet', to: '/app/wallet', icon: Wallet },
    { id: 'services', label: 'Mini-Services', to: '/app/services', icon: Briefcase },
    { id: 'opportunities', label: 'Opportunities', to: '/opportunities', icon: Sparkles },
    { id: 'saved', label: 'Saved Items', to: '/app/saved', icon: Bookmark },
    { id: 'mentor', label: 'Mentor Portal', to: '/app/mentor', icon: UserRound },
    { id: 'organisation', label: 'Organisations', to: '/app/organisation', icon: Building2 },
    { id: 'refer', label: 'Refer & Earn', to: '/app/refer', icon: Gift },
    { id: 'support', label: 'Help & Support', to: '/app/support', icon: LifeBuoy },
    { id: 'profile', label: 'Profile', to: '/app/profile', icon: UserRound },
  ];

  const mobileBottomNav: Array<{ id: StudentConsoleTab; label: string; to: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', to: '/app', icon: Home },
    { id: 'explore', label: 'Manuals', to: '/app/explore', icon: Compass },
    { id: 'orders', label: 'Orders', to: '/app/orders', icon: Package },
    { id: 'wallet', label: 'Wallet', to: '/app/wallet', icon: Wallet },
    { id: 'profile', label: 'Profile', to: '/app/profile', icon: UserRound },
  ];

  const isNavActive = (to: string) => {
    if (to === '/app') return pathname === '/app';
    if (to === '/app/orders') return pathname === '/app/orders';
    return pathname.startsWith(to);
  };

  const roleShortcuts = [
    roles.includes('writer') && { label: 'Writer Workspace', to: '/app/writer', icon: BookOpen },
    roles.includes('runner') && { label: 'Runner Dispatch', to: '/app/runner', icon: Truck },
    roles.includes('admin') && { label: 'Admin Console', to: '/admin', icon: ShieldCheck },
  ].filter(Boolean) as Array<{ label: string; to: string; icon: typeof BookOpen }>;

  const sidebarBody = (
    <div className="flex flex-col justify-between gap-6 h-full">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 no-underline" onClick={() => setMobileOpen(false)}>
            <span className="w-9 h-9 rounded-[12px] bg-[#222522] border border-[#343834] overflow-hidden flex items-center justify-center shrink-0">
              <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="w-full h-full object-cover" />
            </span>
            <span className="font-display text-[17px] font-bold text-[#F5F5F0]">
              ECHO <span className="text-[#B6F20D]">SCRIBE</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close student menu"
            className="lg:hidden w-10 h-10 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center"
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label="Desktop student navigation" className="flex flex-col gap-1.5">
          {primaryNav.map(item => {
            const Icon = item.icon;
            const active = isNavActive(item.to);
            return (
              <Link
                key={item.id}
                to={item.to}
                state={item.id === 'home' ? { fromHomeNav: true } : undefined}
                onClick={() => setMobileOpen(false)}
                className={
                  active
                    ? 'min-h-[44px] px-3.5 rounded-[12px] bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/30 flex items-center gap-3 text-[14px] font-semibold no-underline'
                    : 'min-h-[44px] px-3.5 rounded-[12px] text-[#92978F] hover:bg-[#222522] hover:text-[#F5F5F0] border border-transparent flex items-center gap-3 text-[14px] font-semibold no-underline transition-colors'
                }
              >
                <Icon size={18} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {roleShortcuts.length > 0 && (
          <div className="pt-4 border-t border-[#343834]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#92978F] px-2 mb-2 m-0">
              Your Portals
            </p>
            <div className="flex flex-col gap-1">
              {roleShortcuts.map(item => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className="min-h-[44px] px-3 rounded-[10px] text-[#C8CDC4] hover:bg-[#222522] hover:text-[#B6F20D] flex items-center gap-2.5 text-[13px] font-medium no-underline"
                  >
                    <Icon size={16} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="p-3.5 rounded-[16px] bg-[#222522] border border-[#343834] flex items-center gap-3">
          <UserAvatar src={avatarUrl} name={displayName} email={user?.email} size="md" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#F5F5F0] m-0 break-words [overflow-wrap:anywhere]">{displayName}</p>
            <p className="text-[11px] text-[#92978F] m-0 break-words [overflow-wrap:anywhere]">{user?.email || 'Student account'}</p>
          </div>
        </div>

        <div className="flex gap-2">
          <Link
            to="/app/profile"
            onClick={() => setMobileOpen(false)}
            className="flex-1 min-h-[44px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#B6F20D] no-underline"
          >
            <UserRound size={14} className="shrink-0" /> Profile
          </Link>
          {onSignOut && (
            <button
              type="button"
              disabled={signingOut}
              onClick={onSignOut}
              className="flex-1 min-h-[44px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#FCA5A5] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#DC2626] cursor-pointer disabled:opacity-50"
            >
              <LogOut size={14} className="shrink-0" /> {signingOut ? 'Wait…' : 'Sign out'}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className={`echo-student-console min-h-screen flex flex-col lg:flex-row overflow-x-clip${lightSurface ? ' echo-light-surface' : ''}`}>
      {/* Desktop Left Sidebar */}
      {!nativeApp && (
        <aside className="hidden lg:flex w-[268px] shrink-0 min-h-screen bg-[#171817] border-r border-[#343834] p-5 flex-col sticky top-0 max-h-screen overflow-y-auto">
          {sidebarBody}
        </aside>
      )}

      {/* Mobile Drawer */}
      {!nativeApp && mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" aria-hidden="true" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#171817] border-r border-[#343834] p-5 overflow-y-auto">
            {sidebarBody}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!nativeApp && (
          <header className="student-console-header sticky top-0 z-30 bg-[#0A0A0A]/90 backdrop-blur-md border-b border-[#343834] px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="console-header-main flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open student menu"
                className="lg:hidden w-11 h-11 rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center shrink-0"
              >
                <Menu size={19} />
              </button>
              <div className="min-w-0 flex-1">
                <h1 className="console-header-title font-headline text-[19px] sm:text-[22px] font-bold text-[#F5F5F0] m-0 leading-tight">
                  {title}
                </h1>
                <p className="console-header-subtitle text-[12px] text-[#92978F] m-0">{subtitle}</p>
              </div>
            </div>

            <div className="student-console-header-actions flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap">
              {onSearchChange && (
                <div className="relative hidden md:block">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery ?? ''}
                    onChange={e => onSearchChange(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="echo-console-search w-60 lg:w-72 text-[13px]"
                  />
                </div>
              )}
              {headerAction}
              <NotificationCentre />
            </div>
          </header>
        )}

        <div className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex flex-col gap-6 with-echo-mobile-bottom-nav">
          {children}
        </div>
      </div>

      {/* Mobile Sticky Bottom Navigation (360x800 & 390x844 safe-area compliant) */}
      {!nativeApp && (
        <nav className="echo-mobile-bottom-nav" aria-label="Student mobile navigation">
          {mobileBottomNav.map(item => {
            const Icon = item.icon;
            const active = isNavActive(item.to);
            return (
              <Link
                key={item.id}
                to={item.to}
                state={item.id === 'home' ? { fromHomeNav: true } : undefined}
                className={active ? 'echo-mobile-bottom-link active' : 'echo-mobile-bottom-link'}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
