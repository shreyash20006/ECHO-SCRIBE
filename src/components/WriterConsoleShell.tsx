import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  ClipboardList,
  FileText,
  Home,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { NotificationCentre } from './NotificationCentre';
import { UserAvatar } from './UserAvatar';
import { useAuth } from '../auth/AuthProvider';

export type WriterConsoleTab = 'workspace' | 'available' | 'assigned' | 'earnings';

interface WriterConsoleShellProps {
  activeTab: WriterConsoleTab;
  onSelectTab: (tab: WriterConsoleTab) => void;
  writerName: string;
  writerEmail?: string;
  isApproved: boolean;
  statusBadgeLabel: string;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onRefresh: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
  nativeApp?: boolean;
  badges?: {
    available?: number;
    assigned?: number;
  };
  children: ReactNode;
}

export function WriterConsoleShell({
  activeTab,
  onSelectTab,
  writerName,
  writerEmail = '',
  isApproved,
  statusBadgeLabel,
  searchQuery,
  onSearchChange,
  onRefresh,
  onSignOut,
  signingOut = false,
  nativeApp = false,
  badges = {},
  children,
}: WriterConsoleShellProps) {
  const { user, profileAvatarUrl, profileDisplayName } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const avatarName = profileDisplayName || writerName;
  const avatarUrl = profileAvatarUrl || String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '');

  const navItems: Array<{ id: WriterConsoleTab; label: string; icon: typeof Briefcase; badge?: number }> = [
    { id: 'workspace', label: 'Writer Workspace', icon: Briefcase },
    { id: 'available', label: 'Available Orders', icon: ClipboardList, badge: badges.available },
    { id: 'assigned', label: 'Assigned Work', icon: FileText, badge: badges.assigned },
    { id: 'earnings', label: 'Earnings & UTR', icon: Wallet },
  ];

  const selectTab = (tab: WriterConsoleTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col justify-between gap-6 h-full">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 no-underline">
            <span className="w-9 h-9 rounded-[12px] bg-[#222522] border border-[#343834] flex items-center justify-center shrink-0">
              <FileText size={19} className="text-[#B6F20D]" aria-hidden="true" />
            </span>
            <span className="font-display text-[17px] font-bold text-[#F5F5F0]">
              ECHO <span className="text-[#B6F20D]">SCRIBE</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close writer menu"
            className="lg:hidden w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center"
          >
            <X size={17} />
          </button>
        </div>

        <nav aria-label="Desktop writer navigation" className="flex flex-col gap-1.5">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={
                  active
                    ? 'min-h-[44px] px-3.5 rounded-[12px] bg-[#263500] text-[#D7FF81] border border-[#B6F20D]/30 flex items-center justify-between gap-2 text-[14px] font-semibold text-left cursor-pointer'
                    : 'min-h-[44px] px-3.5 rounded-[12px] text-[#92978F] hover:bg-[#222522] hover:text-[#F5F5F0] border border-transparent flex items-center justify-between gap-2 text-[14px] font-semibold text-left cursor-pointer transition-colors'
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon size={18} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={
                      active
                        ? 'px-2 py-0.5 rounded-full bg-[#B6F20D] text-[#141F00] text-[11px] font-bold'
                        : 'px-2 py-0.5 rounded-full bg-[#292D28] text-[#F5F5F0] text-[11px] font-semibold'
                    }
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="p-3.5 rounded-[16px] bg-[#222522] border border-[#343834] flex items-center gap-3 min-w-0">
          <UserAvatar src={avatarUrl} name={avatarName} email={writerEmail || user?.email} size="md" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#F5F5F0] m-0 break-words [overflow-wrap:anywhere]">{writerName}</p>
            <p className={`text-[12px] m-0 mt-0.5 ${isApproved ? 'text-[#86EFAC]' : 'text-[#FCD34D]'}`}>
              {isApproved ? 'Verified Campus Writer' : `Status: ${statusBadgeLabel}`}
            </p>
            {writerEmail && <p className="font-mono-code text-[11px] text-[#92978F] m-0 mt-1 break-words [overflow-wrap:anywhere]">{writerEmail}</p>}
          </div>
        </div>

        <Link
          to="/app?home=1"
          state={{ fromHomeNav: true }}
          onClick={() => setMobileOpen(false)}
          className="min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#B6F20D] no-underline"
        >
          <Home size={14} className="shrink-0" /> Student Home
        </Link>

        <div className="flex gap-2">
          <Link
            to="/app/profile"
            className="flex-1 min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#B6F20D] no-underline"
          >
            <UserRound size={14} className="shrink-0" /> Profile
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={onSignOut}
            className="flex-1 min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#FCA5A5] text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[#DC2626] cursor-pointer disabled:opacity-50"
          >
            <LogOut size={14} className="shrink-0" /> {signingOut ? 'Wait…' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="echo-writer-console min-h-screen flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Sidebar */}
      {!nativeApp && (
        <aside className="hidden lg:flex w-[268px] shrink-0 min-h-screen bg-[#171817] border-r border-[#343834] p-5 flex-col sticky top-0 max-h-screen overflow-y-auto">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Drawer */}
      {!nativeApp && mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" aria-hidden="true" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#171817] border-r border-[#343834] p-5 overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 bg-[#0A0A0A]">
        {/* Header Bar */}
        <header className="writer-console-header px-4 md:px-8 py-4 border-b border-[#343834] bg-[#171817] flex flex-wrap items-center justify-between gap-4 sticky top-0 z-20">
          <div className="console-header-main flex items-center gap-3 min-w-0 flex-1">
            {!nativeApp && (
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open writer menu"
                className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Menu size={20} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="console-header-title font-headline text-[20px] md:text-[22px] font-bold text-[#F5F5F0] m-0 leading-tight">
                Writer Workspace
              </h1>
              <p className="console-header-subtitle text-[12px] text-[#92978F] m-0">
                85% Net Share · Monday Weekly Bank/UPI Payout
              </p>
            </div>
          </div>

          <div className="writer-console-header-actions flex items-center gap-2.5 flex-wrap w-full lg:w-auto">
            <label className="writer-console-search relative flex items-center flex-1 sm:flex-initial min-w-[180px] max-w-full">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#92978F] pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search writer orders"
                placeholder="Search order, subject, course..."
                value={searchQuery}
                onChange={e => onSearchChange(e.target.value)}
                className="echo-console-search w-full sm:w-64 md:w-72 focus:border-[#B6F20D]"
              />
            </label>

            <span className={
              `writer-console-status ${
              isApproved
                ? 'px-3.5 py-1.5 rounded-full bg-[#263500] border border-[#B6F20D] text-[#D7FF81] text-[12px] font-semibold whitespace-nowrap'
                : 'px-3.5 py-1.5 rounded-full bg-[#332408] border border-[#F59E0B]/40 text-[#FCD34D] text-[12px] font-semibold capitalize whitespace-nowrap'
              }`
            }
            >
              {isApproved ? 'Accepting Orders' : statusBadgeLabel}
            </span>

            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh writer workspace"
              title="Refresh writer workspace"
              className="writer-console-refresh w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center hover:border-[#B6F20D] cursor-pointer"
            >
              <RefreshCw size={17} />
            </button>

            {!nativeApp && <NotificationCentre />}
          </div>
        </header>

        {/* Native mobile tab bar */}
        {nativeApp && (
          <div className="flex gap-2 overflow-x-auto px-4 py-3 border-b border-[#292D28] bg-[#171817]">
            {navItems.map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={
                  activeTab === item.id
                    ? 'shrink-0 px-3.5 py-1.5 rounded-full bg-[#263500] text-[#D7FF81] text-[12px] font-semibold border border-[#B6F20D]/30'
                    : 'shrink-0 px-3.5 py-1.5 rounded-full bg-[#222522] text-[#92978F] text-[12px] font-semibold border border-[#343834]'
                }
              >
                {item.label} {item.badge ? `(${item.badge})` : ''}
              </button>
            ))}
          </div>
        )}

        <main className="p-4 md:p-8 flex flex-col gap-6 flex-1 min-w-0 with-echo-mobile-bottom-nav">
          {children}
        </main>
      </div>

      {!nativeApp && (
        <nav className="echo-mobile-bottom-nav" aria-label="Writer mobile navigation">
          <button
            type="button"
            onClick={() => selectTab('workspace')}
            className={activeTab === 'workspace' ? 'echo-mobile-bottom-link active cursor-pointer' : 'echo-mobile-bottom-link cursor-pointer'}
          >
            <Briefcase size={19} aria-hidden="true" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => selectTab('assigned')}
            className={activeTab === 'assigned' || activeTab === 'available' ? 'echo-mobile-bottom-link active cursor-pointer' : 'echo-mobile-bottom-link cursor-pointer'}
          >
            <ClipboardList size={19} aria-hidden="true" />
            <span>Work</span>
          </button>
          <button
            type="button"
            onClick={() => selectTab('earnings')}
            className={activeTab === 'earnings' ? 'echo-mobile-bottom-link active cursor-pointer' : 'echo-mobile-bottom-link cursor-pointer'}
          >
            <Wallet size={19} aria-hidden="true" />
            <span>Earnings</span>
          </button>
          <Link to="/app/profile" className="echo-mobile-bottom-link">
            <UserRound size={19} aria-hidden="true" />
            <span>Profile</span>
          </Link>
        </nav>
      )}
    </div>
  );
}
