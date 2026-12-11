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
  minDate?: string;
  maxDate?: string;
  displayFormat?: "ISO" | "DD/MM/YYYY";
  placeholder?: string;
  className?: string;
}

const formatLocalDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getInitialMonth = (value: string) =>
  value ? new Date(value.replace(/-/g, "/")) : new Date();

export default function DatePicker({
  id,
  value,
  onChange,
  disabled = false,
  minDate,
  maxDate,
  displayFormat = "ISO",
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
  const displayValue = value && displayFormat === "DD/MM/YYYY"
    ? (() => {
        const [yearPart, monthPart, dayPart] = value.split("-");
        return yearPart && monthPart && dayPart
          ? `${dayPart}/${monthPart}/${yearPart}`
          : value;
      })()
    : value;

  const navigateMonth = (offset: number) => {
    setCalendarMonth(new Date(year, month + offset, 1));
  };

  const selectDay = (day: number) => {
    onChange(formatLocalDate(new Date(year, month, day)));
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
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={calendarId}
        onClick={() => {
          if (!disabled) {
            if (!open) preparePosition();
            setOpen((current) => !current);
          }
        }}
        className={`relative h-11 w-full rounded-xl border bg-white pl-10 pr-10 text-left text-sm outline-none transition ${
          disabled
            ? "cursor-not-allowed border-[#d8dee8] bg-[#f1f5f9] text-[#8b95a7]"
            : "border-[#c8ced8] text-[#141827] hover:border-[#070b45] focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10"
        }`}
      >
        <Calendar className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747b88]" />
        <span className={value ? "" : "text-[#8b95a7]"}>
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
          className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-md p-1 text-[#747b88] transition hover:bg-[#f1f5f9] hover:text-[#141827]"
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
          aria-label={`Choose date, ${label}`}
          onKeyDownCapture={(event) => {
            if (moveTabOutOfPopover(event, triggerRef.current, calendarRef.current)) setOpen(false);
          }}
          className="fixed z-[80] w-[min(92vw,430px)] overflow-y-auto rounded-xl border border-[#e0e5ee] bg-white p-5 shadow-xl animate-in fade-in zoom-in-95 duration-150"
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
              onClick={() => navigateMonth(-1)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d8dee8] text-[#5f6672] transition hover:border-[#070b45] hover:bg-[#f6f8fc] hover:text-[#070b45]"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <p className="text-base font-bold text-[#141827]">{label}</p>
            <button
              type="button"
              onClick={() => navigateMonth(1)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d8dee8] text-[#5f6672] transition hover:border-[#070b45] hover:bg-[#f6f8fc] hover:text-[#070b45]"
              aria-label="Next month"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="mb-2 grid grid-cols-7 text-center text-xs font-semibold uppercase text-[#707782]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1 text-center text-sm text-[#20242c]">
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
                      ? "bg-[#070b45] font-bold text-white"
                      : "hover:bg-[#eef2ff] hover:text-[#070b45]"
                  } disabled:cursor-not-allowed disabled:text-[#cbd5e1] disabled:hover:bg-transparent disabled:hover:text-[#cbd5e1]`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
