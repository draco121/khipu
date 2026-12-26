import React from 'react';
import { cn } from '../../lib/cn.js';

export const DEFAULT_TIME_WINDOWS = [
  { days: 1, label: '24h' },
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
];

/**
 * Canonical workspace page container ensuring uniform outer margins,
 * max-width (85rem), responsive gutters (px-5 sm:px-8 py-7), and vertical rhythm
 * across every authenticated view.
 */
export function WorkspacePage({ className, children, ...props }) {
  return (
    <div
      className={cn('mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-7', className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Canonical workspace page header with M3 Expressive typography and bottom rule.
 */
export function WorkspaceHeader({ title, badge, description, actions, className }) {
  return (
    <header
      className={cn(
        'flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border/60 pb-5',
        className
      )}
    >
      <div className="min-w-0 flex-1 basis-[18rem]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="mt-1 text-[0.875rem] text-muted-foreground max-w-[58ch]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </header>
  );
}

/**
 * Accessible time-window pill switcher with balanced 4px inner padding and aria-pressed state.
 */
export function WindowPills({
  windows = DEFAULT_TIME_WINDOWS,
  value,
  onChange,
  ariaLabel = 'Time window',
  className,
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-surface-low p-1',
        className
      )}
    >
      {windows.map((w) => {
        const active = value === w.days;
        return (
          <button
            key={w.days}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(w.days)}
            className={cn(
              'inline-flex h-7 items-center rounded-full px-3 text-[0.7812rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
              active
                ? 'bg-primary-container text-on-primary-container'
                : 'text-muted-foreground hover:text-foreground hover:bg-surface'
            )}
          >
            {w.label}
          </button>
        );
      })}
    </div>
  );
}

const GRID_COLS = {
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
};

/**
 * Calibrated single-surface operational telemetry ledger using 1px CSS grid hairlines
 * (`gap-px bg-border/70`) so multi-row mobile/tablet breakpoints never render stray
 * hanging dividers, with built-in skeleton placeholders while loading.
 */
export function TelemetryStrip({
  label = 'Operational summary',
  columns = 4,
  items = [],
  loading = false,
  className,
}) {
  const colClass = GRID_COLS[columns] || GRID_COLS[4];
  return (
    <section
      aria-label={label}
      className={cn(
        'rounded-card border border-border/70 bg-border/70 overflow-hidden grid gap-px',
        colClass,
        className
      )}
    >
      {items.map((item) => (
        <div key={item.id || item.label} className="bg-surface-low p-4 sm:p-5 space-y-1.5 min-w-0">
          <div className="text-[0.75rem] font-medium text-muted-foreground truncate">
            {item.label}
          </div>
          {loading ? (
            <div className="space-y-2 pt-0.5" aria-hidden="true">
              <div className="h-7 w-20 rounded-control bg-surface animate-pulse" />
              <div className="h-3.5 w-32 rounded-xs bg-surface/80 animate-pulse" />
            </div>
          ) : (
            <>
              <div className="font-mono text-[1.5rem] font-medium leading-tight tracking-[-0.03em] text-foreground tabular-nums">
                {item.value}
              </div>
              {item.sub && (
                <div className="text-[0.75rem] text-muted-foreground tabular-nums truncate">
                  {item.sub}
                </div>
              )}
            </>
          )}
        </div>
      ))}
    </section>
  );
}
