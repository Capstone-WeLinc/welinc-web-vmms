import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useFilterPanelPosition } from "./filterPanelPosition";
import { moveTabOutOfPopover } from "./dropdownFocus";

interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  minDate?: string;
  maxDate?: string;
  displayFormat?: "ISO" | "DD/MM/YYYY";
  selectionMode?: "date" | "month";
  placeholder?: string;
  className?: string;
}

const formatLocalDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getInitialMonth = (value: string) => {
  const [year, month] = value.split("-").map(Number);
  return value && year && month ? new Date(year, month - 1, 1) : new Date();
};

export default function DatePicker({
  id,
  value,
  onChange,
  disabled = false,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  minDate,
  maxDate,
  displayFormat = "ISO",
  selectionMode = "date",
  placeholder = "MM / DD / YYYY",
  className = "",
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() =>
    getInitialMonth(value),
  );
  const calendarId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const { position: calendarPosition, preparePosition } = useFilterPanelPosition(
    open,
    triggerRef,
    calendarRef,
  );

  useEffect(() => {
    // Keep the visible month aligned when a form changes the selected date.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (value) setCalendarMonth(getInitialMonth(value));
  }, [value]);

  useEffect(() => {
    if (open) calendarRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !wrapperRef.current?.contains(target) &&
        !calendarRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const label = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(calendarMonth);
  const monthOptions = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date(year, index, 1)),
  );
  const displayValue = value && displayFormat === "DD/MM/YYYY"
    ? (() => {
        const [yearPart, monthPart, dayPart] = value.split("-");
        return yearPart && monthPart && dayPart
          ? `${dayPart}/${monthPart}/${yearPart}`
          : value;
      })()
    : value && selectionMode === "month"
      ? label
      : value;

  const navigateMonth = (offset: number) => {
    setCalendarMonth(new Date(year, month + offset, 1));
  };

  const selectDay = (day: number) => {
    onChange(formatLocalDate(new Date(year, month, day)));
    setOpen(false);
    triggerRef.current?.focus();
  };

  const selectMonth = (monthIndex: number) => {
    onChange(`${year}-${String(monthIndex + 1).padStart(2, "0")}`);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={calendarId}
        onClick={() => {
          if (!disabled) {
            if (!open) preparePosition();
            setOpen((current) => !current);
          }
        }}
        className={`relative h-11 w-full rounded-xl border border-[var(--color-input-border)] bg-[var(--color-input-bg)] pl-10 pr-10 text-left text-body text-[var(--color-text-primary)] outline-none transition ${
          disabled
            ? "cursor-not-allowed bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]"
            : "hover:border-[var(--color-brand-primary)] focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/10"
        }`}
      >
        <Calendar className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]" />
        <span className={value ? "" : "text-[var(--color-text-secondary)]"}>
          {displayValue || placeholder}
        </span>
      </button>

      {value && !disabled ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onChange("");
          }}
          className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-md p-1 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"
          aria-label="Clear date"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}

      {open && typeof document !== "undefined" ? createPortal(
        <div
          ref={calendarRef}
          data-modal-portal
          data-filter-dropdown-portal
          id={calendarId}
          role="dialog"
          aria-label={`Choose ${selectionMode}, ${label}`}
          onKeyDownCapture={(event) => {
            if (moveTabOutOfPopover(event, triggerRef.current, calendarRef.current)) setOpen(false);
          }}
          className="fixed z-[80] w-[min(92vw,430px)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 shadow-pop animate-in fade-in zoom-in-95 duration-150"
          style={{
            top: calendarPosition?.top ?? 0,
            left: calendarPosition?.left ?? 0,
            maxHeight: calendarPosition?.maxHeight ?? 320,
            visibility: calendarPosition ? "visible" : "hidden",
          }}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => navigateMonth(selectionMode === "month" ? -12 : -1)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] transition hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-brand-primary)]"
              aria-label={selectionMode === "month" ? "Previous year" : "Previous month"}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <p className="text-group font-bold text-[var(--color-text-primary)]">{label}</p>
            <button
              type="button"
              onClick={() => navigateMonth(selectionMode === "month" ? 12 : 1)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-text-secondary)] transition hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-brand-primary)]"
              aria-label={selectionMode === "month" ? "Next year" : "Next month"}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {selectionMode === "month" ? (
            <div className="grid grid-cols-3 gap-2 text-center text-body text-[var(--color-text-primary)] sm:grid-cols-4">
              {monthOptions.map((monthName, index) => {
                const monthValue = `${year}-${String(index + 1).padStart(2, "0")}`;
                return (
                  <button
                    key={monthName}
                    type="button"
                    onClick={() => selectMonth(index)}
                    aria-pressed={value === monthValue}
                    className={`min-h-10 rounded-lg px-2 transition ${
                      value === monthValue
                        ? "bg-[var(--color-brand-primary)] font-semibold text-white"
                        : "hover:bg-[var(--color-info-bg)] hover:text-[var(--color-brand-primary)]"
                    }`}
                  >
                    {monthName}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
          <div className="mb-2 grid grid-cols-7 text-center text-caption font-semibold text-[var(--color-text-secondary)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1 text-center text-body text-[var(--color-text-primary)]">
            {Array.from({ length: firstDayOfWeek }).map((_, index) => (
              <div key={`blank-${index}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const dateValue = formatLocalDate(new Date(year, month, day));
              const selected = value === dateValue;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  disabled={Boolean((minDate && dateValue < minDate) || (maxDate && dateValue > maxDate))}
                  className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full transition ${
                    selected
                      ? "bg-[var(--color-brand-primary)] font-bold text-white"
                      : "hover:bg-[var(--color-info-bg)] hover:text-[var(--color-brand-primary)]"
                  } disabled:cursor-not-allowed disabled:text-[var(--color-text-secondary)] disabled:hover:bg-transparent disabled:hover:text-[var(--color-text-secondary)]`}
                >
                  {day}
                </button>
              );
            })}
          </div>
            </>
          )}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
