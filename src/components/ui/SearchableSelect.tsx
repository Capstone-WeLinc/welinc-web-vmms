import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { createPortal } from "react-dom";
import { useFilterPanelPosition } from "./filterPanelPosition";

export interface SearchableSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SearchableSelectProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "list" | "onChange" | "value"> {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  allowCustomValue?: boolean;
}

export default function SearchableSelect({
  options,
  value,
  onChange,
  allowCustomValue = false,
  onBlur,
  onFocus,
  onKeyDown,
  onInvalid,
  className = "",
  id,
  disabled = false,
  ...inputProps
}: SearchableSelectProps) {
  const generatedId = useId().replace(/:/g, "");
  const inputId = id ?? `searchable-select-${generatedId}`;
  const listboxId = `${generatedId}-options`;
  const [query, setQuery] = useState<string | null>(null);
  const [requiredError, setRequiredError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousValueRef = useRef(value);
  const selectedOption = options.find((option) => option.value === value);
  const displayValue = query ?? selectedOption?.label ?? value;
  const normalizedQuery = (query ?? "").trim().toLocaleLowerCase();
  function findOption(text: string) {
    const normalized = text.trim().toLocaleLowerCase();
    return options.find((option) =>
      !option.disabled && (
        option.label.trim().toLocaleLowerCase() === normalized ||
        option.value.trim().toLocaleLowerCase() === normalized
      ),
    );
  }
  const invalidQuery = !allowCustomValue && query !== null && query.trim() !== "" && !findOption(query);
  const displayError = invalidQuery || Boolean(requiredError) || Boolean(inputProps["aria-invalid"]);
  const displayErrorMessage = requiredError ?? (invalidQuery ? "Select an available option." : null);
  const requiredFieldMessage = () => {
    const labelText = inputRef.current?.labels?.[0]?.textContent ??
      inputProps["aria-label"] ??
      (typeof inputProps.placeholder === "string" ? inputProps.placeholder : "This field");
    return `${labelText.replace(/\*/g, '').trim() || "This field"} is required.`;
  };
  const filteredOptions = useMemo(() => options.filter((option) =>
    !normalizedQuery ||
    option.label.toLocaleLowerCase().includes(normalizedQuery) ||
    option.value.toLocaleLowerCase().includes(normalizedQuery),
  ), [normalizedQuery, options]);
  const { position, preparePosition } = useFilterPanelPosition(open, inputRef, panelRef, {
    width: "trigger",
    minWidth: 220,
    align: "left",
  });

  const selectedFilteredIndex = filteredOptions.findIndex(
    (option) => option.value === value && !option.disabled,
  );
  const firstEnabledFilteredIndex = filteredOptions.findIndex((option) => !option.disabled);
  const activeOptionIndex =
    activeIndex >= 0 && activeIndex < filteredOptions.length && !filteredOptions[activeIndex]?.disabled
      ? activeIndex
      : selectedFilteredIndex >= 0
        ? selectedFilteredIndex
        : Math.max(0, firstEnabledFilteredIndex);

  useLayoutEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(preparePosition);
    return () => window.cancelAnimationFrame(frame);
  }, [filteredOptions.length, open, preparePosition]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!inputRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const updatePosition = () => preparePosition();
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, preparePosition]);

  const chooseOption = (option: SearchableSelectOption) => {
    if (option.disabled) return;
    setQuery(null);
    setOpen(false);
    previousValueRef.current = option.value;
    setActiveIndex(Math.max(0, filteredOptions.indexOf(option)));
    onChange(option.value);
    setRequiredError(null);
  };

  const finishTyping = (event?: FocusEvent<HTMLInputElement>) => {
    if (query !== null) {
      const option = findOption(query);
      setQuery(null);
      onChange(allowCustomValue ? query : option?.value ?? "");
    }
    setOpen(false);
    if (event) onBlur?.(event);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        preparePosition();
        setOpen(true);
        setActiveIndex(filteredOptions.findIndex((option) => option.value === value && !option.disabled));
      } else {
        setActiveIndex((index) => {
          for (let offset = 1; offset <= filteredOptions.length; offset += 1) {
            const next = (index + offset) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return index;
        });
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        preparePosition();
        setOpen(true);
        let lastEnabled = -1;
        for (let index = filteredOptions.length - 1; index >= 0; index -= 1) {
          if (!filteredOptions[index].disabled) {
            lastEnabled = index;
            break;
          }
        }
        setActiveIndex(lastEnabled);
      } else {
        setActiveIndex((index) => {
          if (index < 0) {
            for (let cursor = filteredOptions.length - 1; cursor >= 0; cursor -= 1) {
              if (!filteredOptions[cursor].disabled) return cursor;
            }
            return index;
          }
          for (let offset = 1; offset <= filteredOptions.length; offset += 1) {
            const next = (index - offset + filteredOptions.length) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return index;
        });
      }
    } else if (event.key === "Enter" && open && filteredOptions[activeOptionIndex]) {
      event.preventDefault();
      chooseOption(filteredOptions[activeOptionIndex]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setQuery(null);
      onChange(previousValueRef.current);
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="relative min-w-0">
      <input
        {...inputProps}
        ref={inputRef}
        id={inputId}
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open && filteredOptions[activeOptionIndex] ? `${listboxId}-option-${activeOptionIndex}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={displayValue}
        aria-invalid={displayError || undefined}
        aria-describedby={[
          inputProps["aria-describedby"],
          displayErrorMessage ? `${inputId}-error` : undefined,
        ].filter(Boolean).join(" ") || undefined}
        className={`min-w-0 pr-10 ${displayError ? "border-[var(--color-brand-danger)] focus:border-[var(--color-brand-danger)]" : ""} ${className}`}
        onClick={() => {
          if (!disabled && !open) {
            preparePosition();
            setActiveIndex(filteredOptions.findIndex((option) => option.value === value && !option.disabled));
            setOpen(true);
          }
        }}
        onFocus={(event) => {
          onFocus?.(event);
          previousValueRef.current = value;
        }}
        onBlur={(event) => {
          if (panelRef.current?.contains(event.relatedTarget as Node | null)) return;
          finishTyping(event);
          if (inputProps.required && !value.trim()) setRequiredError(requiredFieldMessage());
        }}
        onInvalid={(event) => {
          onInvalid?.(event);
          if (!inputProps.required || value.trim()) return;
          event.preventDefault();
          setRequiredError(requiredFieldMessage());
        }}
        onChange={(event) => {
          const text = event.target.value;
          setQuery(text);
          const normalized = text.trim().toLocaleLowerCase();
          const nextOptions = options.filter((option) =>
            !normalized ||
            option.label.toLocaleLowerCase().includes(normalized) ||
            option.value.toLocaleLowerCase().includes(normalized),
          );
          const exactOption = findOption(text);
          const exactIndex = exactOption
            ? nextOptions.findIndex((option) => option.value === exactOption.value)
            : -1;
          const firstEnabledIndex = nextOptions.findIndex((option) => !option.disabled);
          setActiveIndex(exactIndex >= 0 ? exactIndex : Math.max(0, firstEnabledIndex));
          if (!open) preparePosition();
          setOpen(true);
          const option = findOption(text);
          onChange(allowCustomValue ? text : option?.value ?? "");
          if (allowCustomValue ? text.trim() : option?.value) setRequiredError(null);
        }}
        onKeyDown={handleKeyDown}
      />
      {displayErrorMessage && (
        <p id={`${inputId}-error`} role="alert" className="mt-1 text-xs font-medium text-[var(--color-brand-danger)]">
          {displayErrorMessage}
        </p>
      )}
      <ChevronDown
        aria-hidden="true"
        className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)] transition-transform ${open ? "rotate-180" : ""}`}
      />
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-filter-dropdown-portal
          id={listboxId}
          role="listbox"
          aria-label={inputProps["aria-label"] ?? inputProps.placeholder ?? "Options"}
          className="fixed z-[90] max-h-[min(20rem,calc(100dvh-1rem))] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
          style={{
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            width: position?.width ?? 0,
            maxHeight: position?.maxHeight ?? 320,
            visibility: position ? "visible" : "hidden",
          }}
        >
          {filteredOptions.length > 0 ? filteredOptions.map((option, index) => {
            const selected = option.value === value;
            return (
              <button
                key={`${option.value}-${option.label}`}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                tabIndex={-1}
                onPointerDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => chooseOption(option)}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${index === activeOptionIndex ? "bg-[var(--color-card-bg-hover)]" : ""} ${selected ? "font-semibold text-[var(--color-brand-primary)]" : "text-[var(--color-text-primary)]"}`}
              >
                <span className="truncate">{option.label}</span>
                {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
              </button>
            );
          }) : (
            <p className="px-3 py-2 text-sm text-[var(--color-text-secondary)]">No matching options</p>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
