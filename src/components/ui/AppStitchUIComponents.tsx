import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Dock,
  Info,
  Package,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';

/* ============================================================================
 * 1. APP SHELL & NAVIGATION COMPONENTS (THEME-AWARE + OFFICIAL BRAND LOGO)
 * ============================================================================ */

export function AppShell({
  children,
  header,
  navigation,
  className = '',
}: {
  children: React.ReactNode;
  header?: React.ReactNode;
  navigation?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`min-h-screen w-full max-w-full box-border overflow-x-hidden bg-[var(--paper)] text-[var(--text)] font-body antialiased flex flex-col ${className}`}>
      {header}
      <div className="flex-1 w-full max-w-[1440px] mx-auto flex flex-col min-w-0 box-border">
        {children}
      </div>
      {navigation}
    </div>
  );
}

export function MobileHeader({
  title,
  subtitle,
  showBack,
  onBack,
  actions,
  badge,
}: {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  actions?: React.ReactNode;
  badge?: string;
}) {
  return (
    <header className="w-full max-w-full box-border px-4 pt-4 pb-3 border-b border-[var(--border)] flex items-center justify-between gap-3 bg-[var(--paper)] sticky top-0 z-30">
      <div className="flex items-center gap-3 min-w-0">
        {showBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] transition-colors duration-150"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-title text-title-lg text-[var(--text)] truncate">{title}</h1>
            {badge && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] font-label text-label-sm shrink-0">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <span className="font-label text-label-sm text-[var(--muted)] block truncate">
              {subtitle}
            </span>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

export function DesktopSidebar({
  collapsed,
  onToggle,
  navGroups,
  activeId,
  onSelect,
}: {
  collapsed?: boolean;
  onToggle?: () => void;
  navGroups: Array<{
    title: string;
    items: Array<{ id: string; label: string; icon: any; badge?: number }>;
  }>;
  activeId?: string;
  onSelect?: (id: string) => void;
}) {
  return (
    <aside
      className={`shrink-0 min-h-screen bg-[var(--surface)] border-r border-[var(--border)] flex flex-col justify-between p-4 gap-6 transition-all duration-200 ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* OFFICIAL BRAND LOGO ASSET */}
            <img
              src="/brand/echo-scribe-logo.jpeg"
              alt="ECHO SCRIBE"
              className="w-9 h-9 object-contain rounded-md border border-[var(--border)] bg-[var(--lime)] shrink-0"
            />
            {!collapsed && (
              <div className="min-w-0">
                <span className="font-title text-title-md text-[var(--text)] block leading-none truncate">
                  ECHO SCRIBE
                </span>
                <span className="font-label text-label-sm text-[var(--lime)] block mt-1">
                  Admin Console
                </span>
              </div>
            )}
          </div>
          {onToggle && (
            <button
              type="button"
              onClick={onToggle}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="w-9 h-9 rounded-md bg-[var(--surface-field)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] flex items-center justify-center shrink-0"
            >
              <Dock size={18} />
            </button>
          )}
        </div>

        <nav className="flex flex-col gap-5" aria-label="Sidebar navigation">
          {navGroups.map((group, idx) => (
            <div key={idx} className="flex flex-col gap-1">
              {!collapsed && (
                <span className="px-2.5 font-label text-label-sm text-[var(--muted)] uppercase tracking-wider">
                  {group.title}
                </span>
              )}
              {group.items.map(item => {
                const Icon = item.icon;
                const isSelected = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect?.(item.id)}
                    aria-current={isSelected ? 'page' : undefined}
                    className={`min-h-[40px] px-2.5 rounded-md flex items-center gap-2.5 font-label text-label-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] ${
                      isSelected
                        ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-bold'
                        : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <Icon size={18} aria-hidden="true" className="shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {!collapsed && item.badge !== undefined && item.badge > 0 && (
                      <span className="ml-auto px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}

export function BottomNavigation({
  items,
  onSelect,
}: {
  items: Array<{
    id: string;
    label: string;
    icon: any;
    active?: boolean;
    badge?: number;
  }>;
  onSelect: (id: string) => void;
}) {
  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed bottom-0 left-0 right-0 w-full bg-[var(--surface)] border-t border-[var(--border)] px-4 pt-2 z-40 lg:hidden"
      style={{ paddingBottom: 'calc(12px + var(--safe-bottom, 0px))' }}
    >
      <div className="max-w-md mx-auto grid grid-cols-4 items-center gap-1">
        {items.map(item => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={item.active ? 'page' : undefined}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] ${
                item.active ? 'text-[var(--lime)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <div className="relative">
                <Icon size={22} aria-hidden="true" />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-1 -right-2 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="font-label text-[11px] font-semibold tracking-tight truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/* ============================================================================
 * 2. BUTTON VARIANTS (ACCESSIBLE + THEME-AWARE)
 * ============================================================================ */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: any;
  fullWidth?: boolean;
}

export const PrimaryButton = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, icon: Icon, fullWidth, className = '', disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        className={`min-h-[48px] rounded-md bg-[var(--lime)] text-[var(--lime-ink)] px-6 py-3 font-label text-label-lg hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border)] transition-all duration-150 inline-flex items-center justify-center gap-2 font-bold ${
          fullWidth ? 'w-full' : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
        disabled={disabled}
        {...props}
      >
        {Icon && <Icon size={20} aria-hidden="true" className="shrink-0" />}
        <span>{children}</span>
      </button>
    );
  },
);
PrimaryButton.displayName = 'PrimaryButton';

export const SecondaryButton = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, icon: Icon, fullWidth, className = '', disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        className={`min-h-[48px] rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] px-6 py-3 font-label text-label-lg hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] transition-colors duration-150 inline-flex items-center justify-center gap-2 font-semibold ${
          fullWidth ? 'w-full' : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
        disabled={disabled}
        {...props}
      >
        {Icon && <Icon size={18} aria-hidden="true" className="text-[var(--lime)] shrink-0" />}
        <span>{children}</span>
      </button>
    );
  },
);
SecondaryButton.displayName = 'SecondaryButton';

export function IconButton({
  icon: Icon,
  ariaLabel,
  badge,
  variant = 'surface',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: any;
  ariaLabel: string;
  badge?: number | string | boolean;
  variant?: 'surface' | 'primary' | 'ghost';
}) {
  const bgClass =
    variant === 'primary'
      ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
      : variant === 'ghost'
        ? 'bg-transparent text-[var(--text)] hover:bg-[var(--surface-hover)]'
        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-hover)]';

  return (
    <button
      type="button"
      className={`relative inline-flex items-center justify-center w-11 h-11 min-w-[44px] min-height-[44px] rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] transition-colors duration-150 ${bgClass} ${className}`}
      aria-label={ariaLabel}
      title={ariaLabel}
      {...props}
    >
      <Icon size={20} aria-hidden="true" />
      {badge && (
        <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[var(--lime)] border border-[var(--lime-ink)]" aria-hidden="true" />
      )}
    </button>
  );
}

/* ============================================================================
 * 3. CARDS, BADGES & SEARCH (KEYBOARD ACCESSIBLE + FLEXIBLE)
 * ============================================================================ */

export function SurfaceCard({
  children,
  className = '',
  variant = 'container',
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  variant?: 'container' | 'high' | 'interactive' | 'elevated';
  onClick?: () => void;
}) {
  const isClickable = Boolean(onClick);
  const baseClass = `rounded-lg border border-[var(--border)] p-4 transition-colors duration-150 text-left ${
    variant === 'high'
      ? 'bg-[var(--surface-alt)]'
      : isClickable
        ? 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]'
        : 'bg-[var(--surface)]'
  } ${className}`;

  if (isClickable && onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`w-full ${baseClass}`}
      >
        {children}
      </button>
    );
  }

  return <div className={baseClass}>{children}</div>;
}

export function MetricCard({
  title,
  value,
  change,
  isPositive,
  icon: Icon,
  subtitle,
}: {
  title: string;
  value: string;
  change?: number;
  isPositive?: boolean;
  icon?: any;
  subtitle?: string;
}) {
  return (
    <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-label-sm text-[var(--muted)] uppercase tracking-wider">{title}</span>
        {Icon && (
          <div className="w-9 h-9 rounded-md bg-[var(--surface-alt)] border border-[var(--border)] flex items-center justify-center text-[var(--lime)] shrink-0">
            <Icon size={18} />
          </div>
        )}
      </div>
      <div>
        <b className="font-headline text-headline-md text-[var(--text)] block leading-none">{value}</b>
        {change !== undefined && (
          <div className="flex items-center gap-2 mt-2">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-label-sm font-label ${isPositive ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>
              {isPositive ? '↑' : '↓'} {Math.abs(change)}%
            </span>
            {subtitle && <small className="font-body text-body-md text-[var(--muted)]">{subtitle}</small>}
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusBadge({
  status,
  variant = 'default',
  label,
}: {
  status?: string;
  variant?: 'success' | 'warning' | 'error' | 'info' | 'default';
  label?: string;
}) {
  const displayLabel = label || status || 'Status';
  const colorClass =
    variant === 'success'
      ? 'bg-green-500/15 text-green-600 dark:text-green-400 border-green-500/30'
      : variant === 'warning'
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
        : variant === 'error'
          ? 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30'
          : variant === 'info'
            ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30'
            : 'bg-[var(--surface-alt)] text-[var(--muted)] border-[var(--border)]';

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-label text-label-sm ${colorClass}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />
      {displayLabel}
    </span>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  onClear,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  onClear?: () => void;
}) {
  return (
    <div className="relative w-full">
      <Search size={20} className="text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        style={{ paddingLeft: '2.75rem', paddingRight: value && onClear ? '2.5rem' : '1rem' }}
        className="w-full min-h-[48px] rounded-md bg-[var(--surface)] border border-[var(--border)] pl-11 pr-10 text-body-md text-[var(--text)] placeholder:text-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
      />
      {value && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[var(--muted)] hover:text-[var(--text)]"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

/* ============================================================================
 * 4. FORM & SELECT FIELDS
 * ============================================================================ */

export function FormField({
  label,
  error,
  hint,
  required,
  htmlFor,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="font-label text-label-sm text-[var(--text)]">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
      {error && <span className="font-body text-body-md text-red-500">{error}</span>}
      {hint && !error && <span className="font-body text-body-md text-[var(--muted)]">{hint}</span>}
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: Array<{ value: string; label: string }>;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <FormField label={label} error={error}>
      <select
        value={value}
        disabled={disabled}
        onChange={e => onChange(e.target.value)}
        className="w-full min-h-[48px] rounded-md bg-[var(--surface)] border border-[var(--border)] px-3.5 text-body-md text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] disabled:opacity-50"
      >
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </FormField>
  );
}

/* ============================================================================
 * 5. STEP INDICATOR & DATA-DRIVEN ORDER TIMELINE
 * ============================================================================ */

export function StepIndicator({
  steps,
  currentStep,
}: {
  steps: string[];
  currentStep: number;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className={`grid gap-2`} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((_, i) => (
          <div
            key={i}
            className={`h-1.5 rounded-full transition-colors duration-200 ${
              i <= currentStep ? 'bg-[var(--lime)]' : 'bg-[var(--surface-alt)]'
            }`}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-[var(--muted)]">
        <span className="font-label text-label-sm">Step {currentStep + 1} of {steps.length}</span>
        <span className="font-label text-label-sm text-[var(--lime)]">{steps[currentStep]}</span>
      </div>
    </div>
  );
}

export function OrderTimeline({
  stages,
}: {
  stages: Array<{
    id: string;
    title: string;
    description: string;
    status: 'completed' | 'active' | 'pending';
  }>;
}) {
  return (
    <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col gap-4">
      {stages.map((stage) => (
        <div key={stage.id} className="flex items-start gap-3">
          <div
            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
              stage.status === 'completed'
                ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                : stage.status === 'active'
                  ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                  : 'bg-[var(--surface-alt)] border border-[var(--border)]'
            }`}
          >
            {stage.status === 'completed' ? (
              <Check size={14} aria-hidden="true" />
            ) : stage.status === 'active' ? (
              <span className="w-2 h-2 rounded-full bg-[var(--lime-ink)]" aria-hidden="true" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-[var(--muted)]" aria-hidden="true" />
            )}
          </div>
          <div>
            <p className={`font-title text-title-md ${stage.status === 'active' ? 'text-[var(--lime)] font-bold' : 'text-[var(--text)]'}`}>
              {stage.title}
            </p>
            <p className="font-body text-body-md text-[var(--muted)]">{stage.description}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================================
 * 6. STATES: EMPTY, LOADING, ERROR, DIALOG, SHEET & TOAST
 * ============================================================================ */

export function EmptyState({
  icon: Icon = Package,
  title = 'No items found',
  description = 'There are no records available in this section yet.',
  action,
}: {
  icon?: any;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 flex flex-col items-center text-center gap-3">
      <div className="w-12 h-12 rounded-full bg-[var(--surface-alt)] flex items-center justify-center text-[var(--lime)] shrink-0">
        <Icon size={24} />
      </div>
      <h3 className="font-title text-title-lg text-[var(--text)]">{title}</h3>
      <p className="font-body text-body-md text-[var(--muted)] max-w-sm">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function LoadingState({ message = 'Loading content...' }: { message?: string }) {
  return (
    <div className="p-8 flex flex-col items-center justify-center gap-3 text-center">
      <RefreshCw size={24} className="animate-spin text-[var(--lime)]" />
      <span className="font-body text-body-md text-[var(--muted)]">{message}</span>
    </div>
  );
}

export function ErrorState({
  title = 'Could not load data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-lg bg-red-500/10 border border-red-500 p-4 flex items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <AlertTriangle size={20} className="text-red-500 shrink-0 mt-0.5" />
        <div>
          <h4 className="font-title text-title-md text-[var(--text)]">{title}</h4>
          <p className="font-body text-body-md text-[var(--muted)]">{message}</p>
        </div>
      </div>
      {onRetry && (
        <SecondaryButton onClick={onRetry} className="min-h-[38px] px-3 text-label-sm shrink-0">
          Retry
        </SecondaryButton>
      )}
    </div>
  );
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    el => el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0,
  );
}

export function ConfirmationDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  danger,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}) {
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement;
    confirmBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        e.preventDefault();
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length) {
          focusables[0].focus();
        } else {
          confirmBtnRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
      previouslyFocusedRef.current?.focus();
    };
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-lg bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col gap-4 shadow-xl"
      >
        <h3 id="confirm-dialog-title" className="font-title text-title-lg text-[var(--text)]">
          {title}
        </h3>
        <p className="font-body text-body-md text-[var(--muted)]">{message}</p>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <SecondaryButton onClick={onCancel}>{cancelLabel}</SecondaryButton>
          <PrimaryButton
            ref={confirmBtnRef}
            onClick={onConfirm}
            className={danger ? 'bg-red-600 text-white hover:bg-red-700' : ''}
          >
            {confirmLabel}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

export function BottomSheet({
  isOpen,
  onClose,
  title,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const prevOverflowRef = useRef<string>('');
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement;
    prevOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    closeBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusables = getFocusableElements(sheetRef.current);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
        e.preventDefault();
        const focusables = getFocusableElements(sheetRef.current);
        if (focusables.length) {
          focusables[0].focus();
        } else {
          closeBtnRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      document.body.style.overflow = prevOverflowRef.current;
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusIn);
      previouslyFocusedRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bottom-sheet-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-xl bg-[var(--surface)] border-t border-[var(--border)] p-5 flex flex-col gap-4 max-h-[85vh] overflow-y-auto shadow-2xl"
      >
        <div className="w-12 h-1 rounded-full bg-[var(--border)] mx-auto shrink-0" />
        <div className="flex items-center justify-between">
          <h3 id="bottom-sheet-title" className="font-title text-title-lg text-[var(--text)]">
            {title}
          </h3>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close bottom sheet"
            className="p-1 text-[var(--muted)] hover:text-[var(--text)] rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)] shrink-0"
          >
            <X size={20} />
          </button>
        </div>
        <div>{children}</div>
      </div>
    </div>
  );
}

export function ToastNotification({
  isOpen,
  message,
  type = 'info',
  onDismiss,
}: {
  isOpen: boolean;
  message: string;
  type?: 'success' | 'error' | 'info';
  onDismiss?: () => void;
}) {
  if (!isOpen) return null;

  const iconClass =
    type === 'success'
      ? 'text-green-500'
      : type === 'error'
        ? 'text-red-500'
        : 'text-blue-500';

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-[380px] px-4 z-50">
      <div className="rounded-md bg-[var(--surface)] border border-[var(--border)] px-4 py-3 flex items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3">
          <Info size={20} className={iconClass} />
          <span className="font-body text-body-md text-[var(--text)]">{message}</span>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="text-[var(--muted)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
