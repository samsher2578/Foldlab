import type { ReactNode } from 'react';

export function Section({
  title,
  children,
  defaultOpen = true,
  id,
  onToggle,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  id?: string;
  /** Called when the user opens/closes the section. */
  onToggle?: (open: boolean) => void;
}) {
  return (
    <details
      className="section"
      open={defaultOpen}
      onToggle={(e) => onToggle?.(e.currentTarget.open)}
      {...(id ? { 'data-testid': id } : {})}
    >
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  full,
  testId,
}: {
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  label: string;
  full?: boolean;
  testId?: string;
}) {
  return (
    <div
      className={`seg${full ? ' full' : ''}`}
      role="radiogroup"
      aria-label={label}
      {...(testId ? { 'data-testid': testId } : {})}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          title={o.title ?? o.label}
          onClick={() => onChange(o.value)}
          data-value={o.value}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Banner({
  kind,
  children,
  onClose,
  testId,
  compact,
}: {
  compact?: boolean;
  kind: 'error' | 'warn' | 'info';
  children: ReactNode;
  onClose?: () => void;
  testId?: string;
}) {
  return (
    <div
      className={`banner ${kind}${compact ? ' compact' : ''}`}
      role={kind === 'error' ? 'alert' : 'status'}
      {...(testId ? { 'data-testid': testId } : {})}
    >
      <div className="grow">{children}</div>
      {onClose && (
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Dismiss message"
          title="Dismiss"
          onClick={onClose}
        >
          ×
        </button>
      )}
    </div>
  );
}

export function Badge({ kind, children, title }: { kind?: string; children: ReactNode; title?: string }) {
  return (
    <span className={`badge${kind ? ` ${kind}` : ''}`} title={title}>
      {children}
    </span>
  );
}

export function download(filename: string, content: string | Blob, mime = 'text/plain'): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
