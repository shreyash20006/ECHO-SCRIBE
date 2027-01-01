import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function LightButton({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'text' }) {
  return <button {...props} className={`echo-light-btn echo-light-btn-${variant} ${className}`.trim()} />;
}

export function LightCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`echo-light-card ${className}`.trim()}>{children}</section>;
}

export function LightInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`echo-light-input ${className}`.trim()} />;
}

export function LightTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="echo-light-tabs" role="tablist">
      {tabs.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === value}
          className={tab.id === value ? 'echo-light-tab active' : 'echo-light-tab'}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function StatCard({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
}) {
  return (
    <LightCard className="echo-light-stat">
      <span className="echo-light-stat-label">{label}</span>
      <strong className="echo-light-stat-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </strong>
      {hint ? <span className="echo-light-stat-hint">{hint}</span> : null}
    </LightCard>
  );
}

export function StatusChip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' | 'danger' | 'accent' }) {
  return <span className={`echo-light-chip echo-light-chip-${tone}`}>{children}</span>;
}

export function Timeline({ items }: { items: Array<{ label: string; detail?: string; done?: boolean }> }) {
  return (
    <ol className="echo-light-timeline">
      {items.map(item => (
        <li key={item.label} className={item.done ? 'done' : ''}>
          <i aria-hidden="true" />
          <div>
            <b>{item.label}</b>
            {item.detail ? <span>{item.detail}</span> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RulerSlider({
  value,
  min = 1,
  max = 80,
  onChange,
  unit = 'pages',
}: {
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  unit?: string;
}) {
  const safe = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
  const ticks = Array.from({ length: 17 }, (_, index) => index);
  return (
    <div className="echo-light-ruler">
      <div className="echo-light-ruler-readout">
        <strong>{safe}</strong>
        <small>{unit}</small>
      </div>
      <div className="echo-light-ruler-track" aria-hidden="true">
        {ticks.map(tick => (
          <span key={tick} className={tick % 4 === 0 ? 'major' : ''} />
        ))}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={safe}
        aria-label={`Approximate ${unit}`}
        onChange={event => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function LightBottomNav({
  items,
}: {
  items: Array<{ to: string; label: string; active?: boolean; icon: ReactNode }>;
}) {
  return (
    <nav className="echo-light-bottom-nav" aria-label="Student mobile navigation">
      {items.map(item => (
        <Link key={item.to} to={item.to} className={item.active ? 'active' : ''}>
          {item.icon}
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function LightSidebar({ children }: { children: ReactNode }) {
  return <aside className="echo-light-sidebar">{children}</aside>;
}

export function LightHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="echo-light-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function LightModal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div className="echo-light-modal" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="echo-light-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div className="echo-light-modal-panel">
        <div className="echo-light-modal-head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="echo-light-empty">
      <b>{title}</b>
      <p>{body}</p>
      {action}
    </div>
  );
}
