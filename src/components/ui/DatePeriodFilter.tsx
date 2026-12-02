import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useFilterPanelPosition } from './filterPanelPosition';

export type DatePeriodOption = { value: string; label: string };

interface DatePeriodFilterProps {
  label: string;
  value: string;
  options: DatePeriodOption[];
  onChange: (value: string) => void;
  children?: ReactNode;
  customRange?: {
    from: string;
    to: string;
    onFromChange: (value: string) => void;
    onToChange: (value: string) => void;
    fromLabel?: string;
    toLabel?: string;
  };
}

const selectClasses = 'h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/10';
const dateClasses = `${selectClasses} w-full min-w-0`;
const periodOrder: Record<string, number> = {
  today: 10,
  this_week: 20,
  monthly: 30,
  month: 30,
  this_month: 30,
  last_month: 35,
  bimonthly: 40,
  quarterly: 50,
  semiannual: 60,
  this_year: 70,
  annual: 70,
  yearly: 70,
  custom: 90,
  all: 100,
  'all-time': 100,
};

export default function DatePeriodFilter({
  label,
  value,
  options,
  onChange,
  children,
  customRange,
}: DatePeriodFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownId = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { position, preparePosition } = useFilterPanelPosition(
    isOpen,
    triggerRef,
    panelRef,
  );
  const selectedOption = options.find((option) => option.value === value);
  const sortedOptions = options
    .map((option, index) => ({ option, index }))
    .sort((a, b) =>
      (periodOrder[a.option.value] ?? 80) - (periodOrder[b.option.value] ?? 80) ||
      a.index - b.index,
    )
    .map(({ option }) => option);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !dropdownRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const positionUpdate = window.requestAnimationFrame(preparePosition);
    return () => window.cancelAnimationFrame(positionUpdate);
  }, [isOpen, value, preparePosition]);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div ref={dropdownRef} className="relative grid gap-1">
        <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{label}</span>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          aria-expanded={isOpen}
          aria-controls={dropdownId}
          onClick={() => {
            if (!isOpen) preparePosition();
            setIsOpen((open) => !open);
          }}
          className={`${selectClasses} inline-flex min-w-[170px] items-center justify-between gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]`}
        >
          <span>{selectedOption?.label ?? label}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {isOpen && typeof document !== 'undefined' && createPortal(
          <div
            ref={panelRef}
            id={dropdownId}
            role="group"
            aria-label={`${label} menu`}
            className="fixed z-50 w-[min(430px,92vw)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-2 shadow-lg"
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              maxHeight: position?.maxHeight ?? 320,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            <div role="group" aria-label={`${label} options`} className="grid gap-1">
              {sortedOptions.map((option) => {
                const selected = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onChange(option.value);
                      if (option.value !== 'custom' || !customRange) {
                        setIsOpen(false);
                      }
                    }}
                    className={`flex min-h-10 items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-brand-primary)] ${
                      selected
                        ? 'bg-[var(--color-input-bg)] font-semibold text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-input-bg)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {option.label}
                    {selected && <Check className="h-4 w-4 text-[var(--color-brand-primary)]" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            {value === 'custom' && customRange && (
              <section className="mt-2 border-t border-[var(--color-divider)] px-1 pt-3" aria-label="Custom date range">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    {customRange.fromLabel ?? 'From'}
                    <input
                      aria-label={customRange.fromLabel ?? `${label} start date`}
                      type="date"
                      value={customRange.from}
                      onChange={(event) => customRange.onFromChange(event.target.value)}
                      className={dateClasses}
                    />
                  </label>
                  <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    {customRange.toLabel ?? 'To'}
                    <input
                      aria-label={customRange.toLabel ?? `${label} end date`}
                      type="date"
                      value={customRange.to}
                      onChange={(event) => customRange.onToChange(event.target.value)}
                      className={dateClasses}
                    />
                  </label>
                </div>
              </section>
            )}
          </div>,
          document.body,
        )}
      </div>
      {children}
    </div>
  );
}
