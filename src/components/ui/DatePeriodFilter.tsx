import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { createPortal } from 'react-dom';
import DatePicker from './DatePicker';
import { useFilterPanelPosition } from './filterPanelPosition';
import { moveTabOutOfPopover } from './dropdownFocus';

export type DatePeriodOption = { value: string; label: string };

interface DatePeriodFilterProps {
  label: string;
  value: string;
  options: DatePeriodOption[];
  onChange: (value: string) => void;
  children?: ReactNode;
  datePicker?: boolean;
  customRange?: {
    from: string;
    to: string;
    onFromChange: (value: string) => void;
    onToChange: (value: string) => void;
    fromLabel?: string;
    toLabel?: string;
  };
}

const selectClasses = 'h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 text-body text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/10';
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
  datePicker = false,
  customRange,
}: DatePeriodFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownId = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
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
  const selectedOptionIndex = sortedOptions.findIndex((option) => option.value === value);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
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
        event.preventDefault();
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
    optionRefs.current[selectedOptionIndex >= 0 ? selectedOptionIndex : 0]?.focus();
  }, [isOpen, selectedOptionIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const positionUpdate = window.requestAnimationFrame(preparePosition);
    return () => window.cancelAnimationFrame(positionUpdate);
  }, [isOpen, value, preparePosition]);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div ref={dropdownRef} className="relative grid gap-1">
        <span className="text-caption font-semibold text-[var(--color-text-secondary)]">{label}</span>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          aria-expanded={isOpen}
          aria-controls={dropdownId}
          aria-haspopup="dialog"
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
            role="dialog"
            aria-label={`${label} filter options`}
            onKeyDownCapture={(event) => {
              if (moveTabOutOfPopover(event, triggerRef.current, panelRef.current)) setIsOpen(false);
            }}
            className="fixed z-50 w-[min(430px,92vw)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-2 shadow-pop"
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              maxHeight: position?.maxHeight ?? 320,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            <div
              role="group"
              aria-label={`${label} options`}
              className="grid gap-1"
              onKeyDown={(event) => {
                const currentIndex = optionRefs.current.indexOf(document.activeElement as HTMLButtonElement);
                let nextIndex: number | null = null;
                if (event.key === 'ArrowDown') nextIndex = Math.min(currentIndex + 1, sortedOptions.length - 1);
                if (event.key === 'ArrowUp') nextIndex = Math.max(currentIndex - 1, 0);
                if (event.key === 'Home') nextIndex = 0;
                if (event.key === 'End') nextIndex = sortedOptions.length - 1;
                if (nextIndex !== null) {
                  event.preventDefault();
                  optionRefs.current[nextIndex]?.focus();
                }
              }}
            >
              {sortedOptions.map((option, index) => {
                const selected = option.value === value;
                return (
                  <button
                    key={option.value}
                    ref={(element) => { optionRefs.current[index] = element; }}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onChange(option.value);
                      if (option.value !== 'custom' || !customRange) {
                        setIsOpen(false);
                        triggerRef.current?.focus();
                      }
                    }}
                    className={`flex min-h-10 items-center justify-between rounded-lg px-3 py-2 text-left text-body transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-brand-primary)] ${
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
                  <div className="grid min-w-0 gap-1">
                    <label htmlFor={`${dropdownId}-from`} className="text-caption font-semibold text-[var(--color-text-secondary)]">
                      {customRange.fromLabel ?? 'From'}
                    </label>
                    {datePicker ? (
                      <DatePicker
                        id={`${dropdownId}-from`}
                        value={customRange.from}
                        onChange={customRange.onFromChange}
                        displayFormat="DD/MM/YYYY"
                        placeholder="Select start date"
                        className="w-full"
                      />
                    ) : (
                      <input
                        id={`${dropdownId}-from`}
                        aria-label={customRange.fromLabel ?? `${label} start date`}
                        type="date"
                        value={customRange.from}
                        onChange={(event) => customRange.onFromChange(event.target.value)}
                        className={dateClasses}
                      />
                    )}
                  </div>
                  <div className="grid min-w-0 gap-1">
                    <label htmlFor={`${dropdownId}-to`} className="text-caption font-semibold text-[var(--color-text-secondary)]">
                      {customRange.toLabel ?? 'To'}
                    </label>
                    {datePicker ? (
                      <DatePicker
                        id={`${dropdownId}-to`}
                        value={customRange.to}
                        onChange={customRange.onToChange}
                        displayFormat="DD/MM/YYYY"
                        placeholder="Select end date"
                        className="w-full"
                      />
                    ) : (
                      <input
                        id={`${dropdownId}-to`}
                        aria-label={customRange.toLabel ?? `${label} end date`}
                        type="date"
                        value={customRange.to}
                        onChange={(event) => customRange.onToChange(event.target.value)}
                        className={dateClasses}
                      />
                    )}
                  </div>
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
