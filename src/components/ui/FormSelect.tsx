import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { createPortal } from "react-dom";
import { useFilterPanelPosition } from "./filterPanelPosition";
import { moveTabOutOfPopover } from "./dropdownFocus";

export interface FormSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface FormSelectProps {
  id: string;
  value: string;
  options: FormSelectOption[];
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  size?: "default" | "compact";
  focusHighlight?: boolean;
  error?: boolean;
  errorMessage?: string;
}

export default function FormSelect({
  id,
  value,
  options,
  onChange,
  placeholder,
  required = false,
  disabled = false,
  className = "",
  ariaLabel,
  size = "default",
  focusHighlight = true,
  error = false,
  errorMessage,
}: FormSelectProps) {
  const [requiredError, setRequiredError] = useState<string | null>(null);
  const displayError = error || Boolean(requiredError);
  const displayErrorMessage = errorMessage ?? requiredError;
  const [open, setOpen] = useState(false);
  const generatedId = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeaheadRef = useRef("");
  const typeaheadTimerRef = useRef<number | null>(null);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = selectedIndex < 0 ? undefined : options[selectedIndex];
  const initialFocusIndex = options[selectedIndex >= 0 ? selectedIndex : 0]?.disabled
    ? options.findIndex((option) => !option.disabled)
    : Math.max(0, selectedIndex);
  const listboxId = `${generatedId}-options`;
  const { position } = useFilterPanelPosition(open, triggerRef, panelRef, {
    width: "trigger",
    minWidth: 180,
    gap: 4,
    placement: "bottom",
  });

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    const triggerRect = trigger.getBoundingClientRect();
    const availableBelow = window.innerHeight - triggerRect.bottom - 16;
    if (panel.scrollHeight > availableBelow) {
      trigger.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }
  }, [open, options.length]);

  useEffect(() => {
    if (!open || options.length === 0) return;
    if (initialFocusIndex >= 0) {
      const focusedOption = optionRefs.current[initialFocusIndex];
      focusedOption?.focus({ preventScroll: true });
      focusedOption?.scrollIntoView?.({ block: "nearest" });
    }
  }, [initialFocusIndex, open, options.length]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
      if (typeaheadTimerRef.current !== null) window.clearTimeout(typeaheadTimerRef.current);
    };
  }, [open]);

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = optionRefs.current.indexOf(document.activeElement as HTMLButtonElement);
    const enabledIndices = options.flatMap((option, index) => option.disabled ? [] : [index]);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = enabledIndices.find((index) => index > currentIndex) ?? enabledIndices[enabledIndices.length - 1] ?? null;
    }
    if (event.key === "ArrowUp") {
      nextIndex = [...enabledIndices].reverse().find((index) => index < currentIndex) ?? enabledIndices[0] ?? null;
    }
    if (event.key === "Home") nextIndex = enabledIndices[0] ?? null;
    if (event.key === "End") nextIndex = enabledIndices[enabledIndices.length - 1] ?? null;
    if (nextIndex !== null) {
      event.preventDefault();
      optionRefs.current[nextIndex]?.focus();
      return;
    }
    if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      typeaheadRef.current += event.key.toLocaleLowerCase();
      if (typeaheadTimerRef.current !== null) window.clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = window.setTimeout(() => { typeaheadRef.current = ""; }, 600);
      const start = Math.max(0, currentIndex + 1);
      const ordered = [...enabledIndices.filter((index) => index >= start), ...enabledIndices.filter((index) => index < start)];
      const match = ordered.find((index) => options[index].label.trim().toLocaleLowerCase().startsWith(typeaheadRef.current));
      if (match !== undefined) {
        event.preventDefault();
        optionRefs.current[match]?.focus();
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div
      ref={rootRef}
      className="relative"
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        aria-invalid={displayError || undefined}
        aria-describedby={displayErrorMessage ? `${id}-error` : undefined}
        disabled={disabled}
        onBlur={() => {
          if (!required || value.trim()) return;
          const labelText = document.querySelector<HTMLLabelElement>(`label[for="${id}"]`)?.textContent ?? ariaLabel ?? placeholder;
          setRequiredError(`${labelText.replace(/\*/g, '').trim() || 'This field'} is required.`);
        }}
        onClick={() => {
          if (disabled || options.length === 0) return;
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (disabled || options.length === 0) return;
            setOpen(true);
          }
        }}
        className={`flex w-full min-w-0 items-center justify-between gap-3 border bg-[var(--color-input-bg)] text-left text-body text-[var(--color-text-primary)] outline-none transition-colors ${focusHighlight ? "focus-visible:border-[var(--color-brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/15" : ""} disabled:cursor-not-allowed disabled:opacity-60 ${size === "compact" ? "h-10 rounded-lg px-3" : "h-11 rounded-xl px-3"} ${className} ${displayError ? "border-[var(--color-brand-danger)]" : ""} ${open ? "border-[var(--color-brand-primary)] ring-2 ring-[var(--color-brand-primary)]/10" : displayError ? "border-[var(--color-brand-danger)]" : "border-[var(--color-input-border)] hover:border-[var(--color-brand-primary)]/50"}`}
      >
        <span className={`min-w-0 truncate ${selectedOption ? "font-medium text-[var(--color-text-primary)]" : "font-medium text-[var(--color-text-secondary)]"}`}>
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-[var(--color-text-secondary)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {displayError && displayErrorMessage && (
        <p id={`${id}-error`} className="mt-1 text-caption font-medium text-[var(--color-brand-danger)]">
          {displayErrorMessage}
        </p>
      )}
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-modal-portal
          data-filter-dropdown-portal
          id={listboxId}
          role="listbox"
          aria-labelledby={id}
          onKeyDown={handleOptionKeyDown}
          onKeyDownCapture={(event) => {
            if (moveTabOutOfPopover(event, triggerRef.current, panelRef.current)) setOpen(false);
          }}
          className="fixed z-[90] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 shadow-pop"
          style={{
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            width: position?.width ?? 0,
            maxHeight: position?.maxHeight ?? 320,
            visibility: position ? "visible" : "hidden",
          }}
        >
          {options.length > 0 ? options.map((option, index) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                ref={(element) => { optionRefs.current[index] = element; }}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                disabled={option.disabled}
                onClick={() => {
                  onChange(option.value);
                  setRequiredError(null);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]/30 disabled:cursor-not-allowed disabled:opacity-45 ${selected ? "bg-[var(--color-info-bg)] font-semibold text-[var(--color-brand-primary)]" : "text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]"}`}
              >
                <span>{option.label}</span>
                {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
              </button>
            );
          }) : (
            <p className="px-3 py-2 text-body text-[var(--color-text-secondary)]">No options available</p>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
