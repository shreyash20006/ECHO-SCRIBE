import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  ClipboardList,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Power,
  RefreshCw,
  Search,
  Truck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { NotificationCentre } from './NotificationCentre';

export type RunnerConsoleTab =
  | 'dashboard'
  | 'available'
  | 'active'
  | 'history'
  | 'payouts'
  | 'notifications';

interface RunnerConsoleShellProps {
  activeTab: RunnerConsoleTab;
  onSelectTab: (tab: RunnerConsoleTab) => void;
  runnerName: string;
  runnerEmail?: string;
  serviceArea?: string;
  statusLabel: string;
  canWork: boolean;
  isAvailable: boolean;
  availabilityBusy: boolean;
  onToggleAvailability: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSignOut: () => void;
  signingOut?: boolean;
  nativeApp?: boolean;
  badges?: {
    available?: number;
    active?: number;
    unreadNotifications?: number;
  };
  children: ReactNode;
}

export function RunnerConsoleShell({
  activeTab,
  onSelectTab,
  runnerName,
  runnerEmail = '',
  serviceArea = '',
  statusLabel,
  canWork,
  isAvailable,
  availabilityBusy,
  onToggleAvailability,
  searchQuery,
  onSearchChange,
  onRefresh,
  onSignOut,
  signingOut = false,
  nativeApp = false,
  badges = {},
  children,
}: RunnerConsoleShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const initials = runnerName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(p => p[0])
    .join('')
    .toUpperCase() || 'RN';

  const navItems: Array<{ id: RunnerConsoleTab; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'available', label: 'Available Tasks', icon: ClipboardList, badge: badges.available },
    { id: 'active', label: 'Active & Handovers', icon: Truck, badge: badges.active },
    { id: 'history', label: 'Pickup & Delivery', icon: History },
    { id: 'payouts', label: 'Earnings & Payouts', icon: Wallet },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: badges.unreadNotifications },
  ];

  const selectTab = (tab: RunnerConsoleTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const sidebarBody = (
    <div className="flex flex-col justify-between gap-6 h-full">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 no-underline">
            <span className="w-9 h-9 rounded-[12px] bg-[#222522] border border-[#343834] flex items-center justify-center shrink-0">
              <Truck size={19} className="text-[#B6F20D]" aria-hidden="true" />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-[17px] font-bold text-[#F5F5F0] leading-none">
                ECHO <span className="text-[#B6F20D]">SCRIBE</span>
              </span>
              <span className="font-mono-code text-[10px] font-semibold text-[#92978F] tracking-wider mt-1">
                RUNNER PORTAL
              </span>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close runner menu"
            className="lg:hidden w-9 h-9 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center"
          >
            <X size={17} />
          </button>
        </div>

        <nav aria-label="Runner dashboard navigation" className="flex flex-col gap-1.5">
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
        <div className="p-3.5 rounded-[16px] bg-[#222522] border border-[#343834] flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#263500] text-[#D7FF81] flex items-center justify-center font-headline text-[15px] font-bold shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-[#F5F5F0] truncate m-0">{runnerName}</p>
            <p className="text-[11px] text-[#92978F] truncate m-0">
              {statusLabel} {serviceArea ? `· ${serviceArea}` : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Link
            to="/app/profile"
            className="min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:border-[#B6F20D] no-underline"
          >
            <UserRound size={14} /> Profile
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={onSignOut}
            className="min-h-[38px] px-3 rounded-[10px] bg-[#222522] border border-[#343834] text-[#FCA5A5] text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:border-[#DC2626] cursor-pointer disabled:opacity-50"
          >
            <LogOut size={14} /> {signingOut ? 'Wait…' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="echo-runner-console min-h-screen flex flex-col lg:grid lg:grid-cols-12">
      {/* Desktop Sidebar */}
      {!nativeApp && (
        <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 min-h-screen bg-[#171817] border-r border-[#343834] p-5 flex-col sticky top-0 max-h-screen overflow-y-auto">
          {sidebarBody}
        </aside>
      )}

      {/* Mobile Slide-Over Drawer */}
      {!nativeApp && mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#171817] border-r border-[#343834] p-5 overflow-y-auto">
            {sidebarBody}
          </aside>
        </div>
      )}

      <div className={`${nativeApp ? 'lg:col-span-12' : 'lg:col-span-9 xl:col-span-10'} flex flex-col min-w-0 bg-[#0A0A0A]`}>
        {/* Sticky Top Header Bar */}
        <header className="px-4 md:px-8 py-4 border-b border-[#343834] bg-[#171817] flex flex-wrap items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            {!nativeApp && (
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open runner menu"
                className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center cursor-pointer"
              >
                <Menu size={20} />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-headline text-[20px] md:text-[22px] font-bold text-[#F5F5F0] m-0 leading-tight">
                  Runner Dashboard
                </h1>
                <span
                  className={
                    canWork && isAvailable
                      ? 'px-2.5 py-0.5 rounded-full bg-[#143520] text-[#86EFAC] text-[11px] font-semibold'
                      : canWork
                        ? 'px-2.5 py-0.5 rounded-full bg-[#332408] text-[#FCD34D] text-[11px] font-semibold'
                        : 'px-2.5 py-0.5 rounded-full bg-[#292D28] text-[#92978F] text-[11px] font-semibold'
                  }
                >
                  {canWork ? (isAvailable ? 'Available' : 'Unavailable') : statusLabel}
                </span>
              </div>
              <p className="text-[12px] text-[#92978F] truncate m-0">
                {runnerEmail || 'ECHO SCRIBE Campus Logistics'} {serviceArea ? `· ${serviceArea}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <label className="relative flex items-center flex-1 sm:flex-initial">
              <Search size={16} className="absolute left-3.5 text-[#92978F] pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search runner tasks"
                placeholder="Search order ID, area, subject..."
                value={searchQuery}
                onChange={e => onSearchChange(e.target.value)}
                className="w-full sm:w-56 md:w-64 min-h-[42px] pl-10 pr-4 rounded-full bg-[#222522] border border-[#343834] text-[13px] text-[#F5F5F0] placeholder:text-[#92978F] focus:border-[#B6F20D]"
              />
            </label>

            {canWork && (
              <button
                type="button"
                disabled={availabilityBusy}
                onClick={onToggleAvailability}
                className={
                  isAvailable
                    ? 'min-h-[42px] px-4 rounded-[12px] bg-[#222522] border border-[#343834] text-[#F5F5F0] text-[13px] font-semibold inline-flex items-center gap-2 hover:border-[#F59E0B] cursor-pointer disabled:opacity-50'
                    : 'min-h-[42px] px-4 rounded-[12px] bg-[#B6F20D] text-[#141F00] border border-[#B6F20D] text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50'
                }
              >
                <Power size={15} />
                {availabilityBusy ? 'Saving…' : isAvailable ? 'Go unavailable' : 'Go available'}
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh runner tasks"
              title="Refresh runner tasks"
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#222522] border border-[#343834] text-[#F5F5F0] flex items-center justify-center hover:border-[#B6F20D] cursor-pointer"
            >
              <RefreshCw size={17} />
            </button>

            {!nativeApp && <NotificationCentre />}
          </div>
        </header>

        {/* Native mobile tab bar when running inside Android wrapper */}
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

        <main className="p-4 md:p-8 flex flex-col gap-6 flex-1 min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
