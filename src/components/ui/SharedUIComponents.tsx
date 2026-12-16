import React, { useEffect } from 'react';
import { AlertTriangle, Check, Search, X } from 'lucide-react';

/* ============================================================================
 * 1. BUTTON VARIANTS
 * ============================================================================ */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  fullWidth?: boolean;
}

export function PrimaryButton({
  children,
  icon: Icon,
  fullWidth,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`button ${fullWidth ? 'w-full justify-center' : ''} ${className}`}
      disabled={disabled}
      {...props}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

export function SecondaryButton({
  children,
  icon: Icon,
  fullWidth,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`subtle-button ${fullWidth ? 'w-full justify-center' : ''} ${className}`}
      disabled={disabled}
      {...props}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

export function IconButton({
  icon: Icon,
  ariaLabel,
  badge,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  ariaLabel: string;
  badge?: number | string;
}) {
  return (
    <button
      type="button"
      className={`notification-trigger ${className}`}
      aria-label={ariaLabel}
      title={ariaLabel}
      {...props}
    >
      <Icon size={18} aria-hidden="true" />
      {badge !== undefined && badge !== 0 && (
        <span className="badge-count" aria-hidden="true">
          {badge}
        </span>
      )}
    </button>
  );
}

/* ============================================================================
 * 2. FORM & SEARCH FIELDS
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
    <div className="field">
      <label htmlFor={htmlFor}>
        <span>
          {label} {required && <strong className="text-danger">*</strong>}
        </span>
      </label>
      {children}
      {error && <small className="text-danger">{error}</small>}
      {hint && !error && <small>{hint}</small>}
    </div>
  );
}

export function SearchField({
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
    <div className="toolbar-search-box">
      <Search size={16} aria-hidden="true" />
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      {value && onClear && (
        <button
          type="button"
          className="search-clear-btn"
          onClick={onClear}
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. CARDS, BADGES & HEADERS
 * ============================================================================ */

export function SurfaceCard({
  children,
  className = '',
  accent,
}: {
  children: React.ReactNode;
  className?: string;
  accent?: boolean;
}) {
  return (
    <div className={`activity-row ${accent ? 'accent-card' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function StatusBadge({
  status,
  variant = 'default',
  label,
}: {
  status?: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'default';
  label?: string;
}) {
  const displayLabel = label || status || 'Status';
  const variantClass =
    variant === 'success'
      ? 'pill-success'
      : variant === 'danger'
        ? 'pill-danger'
        : variant === 'warning'
          ? 'pill-warning'
          : '';

  return <span className={`pill ${variantClass}`}>{displayLabel.toUpperCase()}</span>;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="list-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow.toUpperCase()}</span>}
        <h2>{title}</h2>
        {description && <p className="section-desc">{description}</p>}
      </div>
      {action && <div className="header-action-slot">{action}</div>}
    </div>
  );
}

/* ============================================================================
 * 4. EMPTY STATES & LOADING SKELETONS
 * ============================================================================ */

export function EmptyState({
  icon: Icon,
  title = 'No items found',
  description = 'There are no records available in this section yet.',
  action,
}: {
  icon?: React.ComponentType<{ size?: number }>;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state-card">
      {Icon && <Icon size={32} aria-hidden="true" />}
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({
  count = 3,
  type = 'card',
}: {
  count?: number;
  type?: 'card' | 'text' | 'avatar';
}) {
  return (
    <div className="loading-skeletons-wrap" aria-label="Loading content">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`skeleton-${type}`} />
      ))}
    </div>
  );
}

/* ============================================================================
 * 5. CONFIRM DIALOG & MOBILE BOTTOM SHEET
 * ============================================================================ */

export function ConfirmDialog({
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
  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card confirm-dialog-card">
        <div className="confirm-head">
          {danger ? <AlertTriangle size={24} className="text-danger" /> : <Check size={24} />}
          <h3>{title}</h3>
        </div>
        <p>{message}</p>
        <div className="modal-actions">
          <SecondaryButton onClick={onCancel}>{cancelLabel}</SecondaryButton>
          <PrimaryButton
            onClick={onConfirm}
            className={danger ? 'button-danger' : ''}
          >
            {confirmLabel}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

export function MobileBottomSheet({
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
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop bottom-sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="bottom-sheet-card" onClick={e => e.stopPropagation()}>
        <div className="bottom-sheet-handle" />
        <div className="bottom-sheet-head">
          <h3>{title}</h3>
          <button type="button" className="notification-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="bottom-sheet-body">{children}</div>
      </div>
    </div>
  );
}
