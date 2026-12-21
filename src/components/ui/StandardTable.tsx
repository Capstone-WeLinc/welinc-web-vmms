import type {
  ButtonHTMLAttributes,
  ChangeEvent,
  ComponentType,
  InputHTMLAttributes,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import DatePicker from "./DatePicker";
import FormSelect from "./FormSelect";
import Modal from "./Modal";
import { useFilterPanelPosition } from "./filterPanelPosition";
import { focusAdjacentToTrigger, moveTabOutOfPopover } from "./dropdownFocus";
import {
  Check,
  Download,
  Edit2,
  Eye,
  Filter,
  History,
  MoreVertical,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { maintenanceStatusLabels } from "../../types/maintenance";

const filterStatusLabels: Record<string, string> = {
  ...maintenanceStatusLabels,
  RETURNED: "Returned",
};

export type StandardStatus =
  | "Completed"
  | "In Progress"
  | "In-Progress"
  | "Pending"
  | "Flagged"
  | "Active"
  | "Inactive"
  | "Failed"
  | "Cancelled"
  | "On Hold"
  | string;

export const tableShellClasses =
  "rounded-xl border border-transparent bg-[var(--color-card-bg)] shadow-card";
export const tableClasses =
  "w-full border-collapse text-left text-body text-[var(--color-text-primary)]";
export const tableHeadClasses =
  "bg-[var(--color-table-head)] text-[var(--color-table-header-text)]";
export const tableHeaderCellClasses =
  "px-4 py-3 text-small font-medium align-middle";
export const tableCellClasses =
  "border-b border-[var(--color-divider)] px-4 py-3 align-middle text-body";
export const tableRowClasses =
  "transition-colors hover:bg-[var(--color-card-bg-hover)]";
export const checkboxClasses =
  "h-4 w-4 rounded border-2 border-[var(--color-input-border)] bg-[var(--color-card-bg)] text-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/30";

type ActionButtonVariant = "primary" | "warning" | "danger" | "secondary";

interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ActionButtonVariant;
}

export const ActionButton = ({
  variant = "primary",
  className = "",
  children,
  ...props
}: ActionButtonProps) => {
  const variants = {
    primary:
      "bg-[var(--color-brand-primary)] text-white hover:bg-[var(--color-brand-dark)]",
    warning:
      "text-[var(--color-brand-warning)] hover:bg-[var(--color-warning-bg)]",
    danger:
      "text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)]",
    secondary:
      "border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]",
  }[variant];

  return (
    <button
      type="button"
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-body font-bold transition focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${variants} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};

interface ConfirmationModalProps {
  confirmDisabled?: boolean;
  busy?: boolean;
  isOpen: boolean;
  title?: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  requirePassword?: boolean;
  passwordValue?: string;
  passwordPlaceholder?: string;
  onPasswordChange?: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationModal = ({
  confirmDisabled = false,
  busy = false,
  isOpen,
  title = "Confirmation",
  message,
  confirmLabel = "Yes",
  cancelLabel = "Cancel",
  variant = "primary",
  requirePassword = false,
  passwordValue = "",
  passwordPlaceholder = "Enter your password to confirm",
  onPasswordChange,
  onConfirm,
  onCancel,
}: ConfirmationModalProps) => {
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      title={title}
      message={message}
      onClose={onCancel}
      size="md"
      dialogRole="alertdialog"
      showCloseButton={false}
      closeOnOverlay={false}
      closeDisabled={busy}
      footer={(
        <div className="space-y-4">
        {requirePassword ? (
          <input
            type="password"
            data-autofocus
            value={passwordValue}
            onChange={(event) => onPasswordChange?.(event.target.value)}
            placeholder={passwordPlaceholder}
            aria-label="Password confirmation"
            className="h-11 w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 text-body text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/10"
          />
        ) : null}
        <div className="flex flex-wrap justify-end gap-3">
          <ActionButton variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </ActionButton>
          <ActionButton
            variant={variant === "danger" ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={confirmDisabled || busy}
          >
            {confirmLabel}
          </ActionButton>
        </div>
        </div>
      )}
    />
  );
};

interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "className"> {
  className?: string;
  onClear?: () => void;
}

const SEARCH_HISTORY_LIMIT = 6;
const SEARCH_HISTORY_PREFIX = "vmms:search-history:v1:";

const readSearchHistory = (key: string): string[] => {
  try {
    const stored = window.localStorage.getItem(key);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, SEARCH_HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
};

export const SearchInput = ({ className = "", onClear, value, onChange, onFocus, onBlur, onKeyDown, placeholder, "aria-label": ariaLabel, ...props }: SearchInputProps) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasValue = value !== undefined && String(value).length > 0;
  const clearable = hasValue && Boolean(onClear || onChange);
  const label = ariaLabel || placeholder || "Search";
  const pathname = typeof window === "undefined" ? "" : window.location.pathname;
  const historyKey = `${SEARCH_HISTORY_PREFIX}${pathname}:${label.trim().toLocaleLowerCase()}`;
  const currentValue = value === undefined ? "" : String(value);
  const visibleHistory = history.filter((item) => item.toLocaleLowerCase() !== currentValue.trim().toLocaleLowerCase());

  const saveSearch = (query: string) => {
    const normalized = query.trim();
    if (!normalized) return;
    const updated = [normalized, ...readSearchHistory(historyKey).filter((item) => item.toLocaleLowerCase() !== normalized.toLocaleLowerCase())]
      .slice(0, SEARCH_HISTORY_LIMIT);
    try {
      window.localStorage.setItem(historyKey, JSON.stringify(updated));
      setHistory(updated);
    } catch {
      // Search still works when browser storage is unavailable.
    }
  };

  const selectHistory = (query: string) => {
    onChange?.({ target: { value: query }, currentTarget: { value: query } } as ChangeEvent<HTMLInputElement>);
    setHistoryOpen(false);
    inputRef.current?.focus();
  };

  const clearHistory = () => {
    try {
      window.localStorage.removeItem(historyKey);
    } catch {
      // Ignore storage errors; this only clears the optional history.
    }
    setHistory([]);
    setHistoryOpen(false);
  };

  const handleClear = () => {
    if (onClear) {
      onClear();
      return;
    }
    if (onChange) {
      (onChange as (event: { target: { value: string }; currentTarget: { value: string } }) => void)({
        target: { value: "" },
        currentTarget: { value: "" },
      });
    }
  };

  return (
    <div className={`relative w-full min-w-0 sm:w-80 ${className}`}>
      <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]" />
      <input
        ref={inputRef}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={(event) => {
          const recent = readSearchHistory(historyKey);
          setHistory(recent);
          setHistoryOpen(recent.length > 0);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          saveSearch(currentValue);
          setHistoryOpen(false);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") saveSearch(currentValue);
          if (event.key === "Escape") setHistoryOpen(false);
          onKeyDown?.(event);
        }}
        className={`h-11 w-full rounded-xl border border-[var(--color-input-border)] bg-[var(--color-input-bg)] pl-10 ${clearable ? "pr-10" : "pr-4"} text-body text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)] outline-none transition focus:border-[var(--color-brand-primary)] focus-visible:!outline-none focus-visible:!shadow-none focus:!ring-0`}
        {...props}
      />
      {clearable ? (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear search"
          onClick={handleClear}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
      {historyOpen && visibleHistory.length > 0 ? (
        <div className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] shadow-pop" onMouseDown={(event) => event.preventDefault()}>
          <div className="flex items-center justify-between border-b border-[var(--color-divider)] px-3 py-2">
            <span className="flex items-center gap-2 text-caption font-semibold text-[var(--color-text-secondary)]"><History className="h-3.5 w-3.5" /> Recent searches</span>
            <button type="button" onClick={clearHistory} className="text-caption font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-brand-primary)]">Clear history</button>
          </div>
          <ul className="max-h-56 overflow-y-auto py-1">
            {visibleHistory.map((query) => (
              <li key={query}>
                <button type="button" onClick={() => selectHistory(query)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]">
                  <History className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" />
                  <span className="truncate">{query}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
};

export interface DropdownSelectOption {
  value: string;
  label: string;
}

export interface DropdownSelectProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: DropdownSelectOption[];
  className?: string;
}

export const DropdownSelect = ({
  label,
  value,
  onChange,
  options,
  className = "",
}: DropdownSelectProps) => {
  const id = useId();
  return (
    <FormSelect
      id={id}
      ariaLabel={label || "Select option"}
      value={value}
      onChange={onChange}
      placeholder={options.find((option) => option.value === value)?.label ?? "Select option"}
      options={options}
      className={`h-10 rounded-xl bg-white px-3 text-body font-semibold ${className}`}
    />
  );
};

export interface SortSelectOption {
  value: string;
  label: string;
}

export interface SortSelectProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: SortSelectOption[];
  className?: string;
}

export const SortSelect = ({
  label,
  value,
  onChange,
  options,
  className = "",
}: SortSelectProps) => {
  const id = useId();
  return (
    <FormSelect
      id={id}
      ariaLabel={label || "Sort"}
      value={value}
      onChange={onChange}
      placeholder={options.find((option) => option.value === value)?.label ?? "Sort"}
      options={options}
      className={`h-11 rounded-xl bg-white pl-4 pr-10 text-body font-semibold ${className}`}
    />
  );
};

export interface TableToolbarProps {
  search?: ReactNode;
  sort?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export const TableToolbar = ({
  search,
  sort,
  actions,
  className = "",
}: TableToolbarProps) => (
  <div className={`mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${className}`}>
    <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
      {search}
      {sort}
    </div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);

export interface FilterSelectOption {
  value: string;
  label: string;
  count?: number;
}

export interface FilterSelectProps {
  label: string;
  ariaLabel: string;
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  focusHighlight?: boolean;
}

/** Shared labeled select used for page-specific controls inside the filter popover. */
export function FilterSelect({ label, ariaLabel, value, options, onChange, disabled = false, focusHighlight = true }: FilterSelectProps) {
  const id = useId();
  return (
    <label htmlFor={id} className="grid min-w-0 gap-1 text-caption font-semibold text-[var(--color-text-primary)]">
      {label}
      <FormSelect
        id={id}
        value={value}
        disabled={disabled}
        onChange={onChange}
        ariaLabel={ariaLabel}
        placeholder={`Select ${label.toLocaleLowerCase()}`}
        size="compact"
        focusHighlight={focusHighlight}
        options={options.map((option) => ({
          value: option.value,
          label: `${option.label}${option.count === undefined ? "" : ` (${option.count})`}`,
        }))}
      />
    </label>
  );
}

interface FilterPanelProps {
  open: boolean;
  onToggle: () => void;
  statuses: string[];
  selectedStatuses: string[];
  onStatusChange: (statuses: string[]) => void;
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onClear: () => void;
  className?: string;
  children?: ReactNode;
  legendTitle?: string;
  title?: string;
  label?: string;
  activeCount?: number;
  showStatuses?: boolean;
  showDateRange?: boolean;
  notifyOnChange?: boolean;
  statusCounts?: Record<string, number>;
  statusLabels?: Record<string, string>;
}

export const FilterDropdown = ({
  open,
  onToggle,
  statuses,
  selectedStatuses,
  onStatusChange,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  onClear,
  className = "",
  children,
  title = "Filters & sort",
  label = "Filters",
  activeCount = 0,
  showStatuses = true,
  showDateRange = true,
  notifyOnChange = true,
  statusCounts,
  statusLabels,
}: FilterPanelProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const filterToastTimeoutRef = useRef<number | null>(null);
  const [filterToastMessage, setFilterToastMessage] = useState<string | null>(null);
  const { position: panelPosition, preparePosition } = useFilterPanelPosition(
    open,
    buttonRef,
    panelRef,
  );

  useEffect(() => () => {
    if (filterToastTimeoutRef.current !== null) {
      window.clearTimeout(filterToastTimeoutRef.current);
    }
  }, []);

  useEffect(() => {
    if (open) {
      panelRef.current
        ?.querySelector<HTMLElement>("select, input:not([type='hidden']):not(.sr-only), button, textarea")
        ?.focus({ preventScroll: true });
    }
  }, [open]);

  const showFilterToast = (message: string) => {
    setFilterToastMessage(message);
    if (filterToastTimeoutRef.current !== null) {
      window.clearTimeout(filterToastTimeoutRef.current);
    }
    filterToastTimeoutRef.current = window.setTimeout(() => {
      setFilterToastMessage(null);
      filterToastTimeoutRef.current = null;
    }, 3000);
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      const nestedFilterControl =
        event.target instanceof Element &&
        event.target.closest("[data-filter-dropdown-portal]");
      if (
        containerRef.current?.contains(target) ||
        panelRef.current?.contains(target) ||
        nestedFilterControl
      ) {
        return;
      }
      onToggle();
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onToggle();
        buttonRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onToggle]);

  const toggleStatus = (status: string) => {
    onStatusChange(
      selectedStatuses.includes(status)
        ? selectedStatuses.filter((item) => item !== status)
        : [...selectedStatuses, status],
    );
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (!open) preparePosition();
          onToggle();
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        aria-label={label}
        className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3 text-body font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${open || activeCount > 0 ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]" : "border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-primary)] hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)]"}`}
      >
        <Filter className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
        <span>{label}</span>
        {activeCount > 0 && <span className="flex h-5 min-w-5 animate-in zoom-in duration-150 items-center justify-center rounded-full bg-[var(--color-info-bg)] px-1 text-caption font-semibold text-[var(--color-brand-primary)] motion-reduce:animate-none">{activeCount}</span>}
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Filter options"
          onKeyDownCapture={(event) => {
            if (moveTabOutOfPopover(event, buttonRef.current, panelRef.current)) onToggle();
          }}
          className="fixed z-50 w-[min(92vw,430px)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 shadow-pop animate-in fade-in zoom-in-95 duration-150 motion-reduce:animate-none"
          style={{
            top: panelPosition?.top ?? 0,
            left: panelPosition?.left ?? 0,
            maxHeight: panelPosition?.maxHeight ?? 320,
            visibility: panelPosition ? "visible" : "hidden",
          }}
          onClick={(event) => event.stopPropagation()}
          onChange={notifyOnChange ? () => showFilterToast("Filters applied.") : undefined}
        >
          <h3 className="text-subheading font-bold text-[var(--color-text-primary)]">{title}</h3>
          <div className="my-4 h-px bg-[var(--color-divider)]" />

          {showStatuses && <div>
            <p className="text-body font-semibold text-[var(--color-text-primary)]">Status</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {statuses.map((status) => {
                const checked = selectedStatuses.includes(status);
                return (
                  <label
                    key={status}
                    className="flex cursor-pointer items-center gap-2 text-body text-[var(--color-text-primary)] focus-within:rounded focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-focus-ring)]"
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded border-2 ${
                        checked
                          ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)]"
                          : "border-[var(--color-input-border)] bg-[var(--color-card-bg)]"
                      }`}
                    >
                      {checked && (
                        <Check className="h-4 w-4 text-[var(--color-brand-primary)]" strokeWidth={3} />
                      )}
                    </span>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() => toggleStatus(status)}
                    />
                    {statusLabels?.[status] ?? filterStatusLabels[status] ?? status.replace(/_/g, " ")}
                    {statusCounts && ` (${statusCounts[status] ?? 0})`}
                  </label>
                );
              })}
            </div>
          </div>}

          {showDateRange && <div className={`${showStatuses ? "mt-5" : ""}`}>
            <p className="text-body font-semibold text-[var(--color-text-primary)]">Date range</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {[
                {
                  id: "dateFrom",
                  label: "Date From",
                  value: dateFrom,
                  onChange: onDateFromChange,
                },
                {
                  id: "dateTo",
                  label: "Date To",
                  value: dateTo,
                  onChange: onDateToChange,
                },
              ].map((field) => (
                <label key={field.id} className="block">
                  <span className="text-body text-[var(--color-text-primary)]">{field.label}</span>
                  <DatePicker
                    className="mt-2"
                    value={field.value}
                    onChange={field.onChange}
                  />
                </label>
              ))}
            </div>
          </div>}

          {children ? (
            <div className={`${showStatuses || showDateRange ? "mt-5 border-t border-[var(--color-divider)] pt-4" : ""}`}>
              {children}
            </div>
          ) : null}

          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                onToggle();
                onClear();
                showFilterToast("Filters cleared.");
              }}
              className="h-10 w-full rounded-lg border border-[var(--color-brand-primary)] bg-[var(--color-card-bg)] text-body font-bold text-[var(--color-brand-primary)] transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
            >
              Clear
            </button>
          </div>
        </div>,
        document.body,
      )}
      {filterToastMessage && (
        <ToastNotification type="success" message={filterToastMessage} />
      )}
    </div>
  );
};

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  width?: string;
  align?: "left" | "center" | "right";
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  getRowKey: (row: T) => string;
  loading?: boolean;
  getRowClassName?: (row: T) => string;
  emptyMessage?: ReactNode;
  minWidth?: string;
  containerClassName?: string;
  onRowClick?: (row: T) => void;
  density?: "default" | "compact";
}

export function DataTable<T>({
  columns,
  data,
  getRowKey,
  loading = false,
  getRowClassName,
  emptyMessage = "No records found.",
  minWidth = "760px",
  containerClassName = tableShellClasses,
  onRowClick,
}: DataTableProps<T>) {
  // Keep row spacing consistent even when a caller requests compact density.
  const headerCellClasses = tableHeaderCellClasses;
  const bodyCellClasses = tableCellClasses;
  const primaryColumn = columns.find((column) => column.key.toLowerCase() !== "actions");
  const statusColumn = columns.find((column) => column.key.toLowerCase().includes("status"));
  const mobileDetailColumns = columns.filter((column) =>
    column !== primaryColumn && column !== statusColumn && column.key.toLowerCase() !== "actions",
  );
  const actionColumn = columns.find((column) => column.key.toLowerCase() === "actions");

  return (
    <div className="w-full min-w-0 max-w-full">
      <div
        className={`hidden w-full overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2 md:block ${containerClassName}`}
        role="region"
        aria-label="Results table"
        aria-busy={loading || undefined}
        tabIndex={0}
      >
      <table className={tableClasses} style={{ minWidth, tableLayout: "fixed" }}>
        <thead className={tableHeadClasses}>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`${headerCellClasses} ${
                  column.align === "center"
                    ? "text-center"
                    : column.align === "right"
                      ? "text-right"
                      : ""
                }`}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.key.toLowerCase() === "actions" ? (
                  <span className="sr-only">{column.header}</span>
                ) : column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 6 }, (_, rowIndex) => (
              <tr key={`loading-${rowIndex}`} aria-hidden="true">
                {columns.map((column, columnIndex) => (
                  <td key={column.key} className={`${bodyCellClasses} min-w-0`}>
                    <span
                      className={`block h-4 animate-pulse rounded bg-[var(--color-card-bg-hover)] ${columnIndex === 0 ? "w-3/4" : "w-1/2"}`}
                    />
                  </td>
                ))}
              </tr>
            ))
          ) : data.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="border-b border-[var(--color-divider)] px-3 py-6 text-center text-body text-[var(--color-text-secondary)]"
              >
                {emptyMessage}
              </td>
            </tr>
          ) : (
            data.map((row) => (
              <tr
                key={getRowKey(row)}
                className={`${tableRowClasses} ${onRowClick ? "cursor-pointer" : ""} ${getRowClassName?.(row) ?? ""}`}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (event) => {
                  if (event.target === event.currentTarget && event.key === "Enter") {
                    onRowClick(row);
                  }
                } : undefined}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`${bodyCellClasses} ${
                      column.align === "center"
                        ? "text-center"
                        : column.align === "right"
                          ? "text-right"
                          : ""
                    } min-w-0 break-words leading-snug`}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      </div>
      <div
        className={`divide-y divide-[var(--color-divider)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] md:hidden ${containerClassName.includes("shadow") ? "shadow-card" : ""}`}
        role="list"
        aria-label="Results"
        aria-busy={loading || undefined}
      >
        {loading ? Array.from({ length: 5 }, (_, index) => (
          <div key={`mobile-loading-${index}`} role="status" className="space-y-3 px-4 py-4">
            <span className="block h-4 w-2/3 animate-pulse rounded bg-[var(--color-card-bg-hover)]" />
            <span className="block h-3 w-1/2 animate-pulse rounded bg-[var(--color-card-bg-hover)]" />
          </div>
        )) : data.length === 0 ? (
          <p className="px-4 py-6 text-center text-body text-[var(--color-text-secondary)]">{emptyMessage}</p>
        ) : data.map((row) => {
          const handleRowClick = (event: MouseEvent<HTMLDivElement>) => {
            const target = event.target;
            const interactiveTarget = target instanceof Element
              ? target.closest("a, button, input, select, textarea, [role='button']")
              : null;
            if (interactiveTarget && interactiveTarget !== event.currentTarget) return;
            onRowClick?.(row);
          };
          const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
            const target = event.target;
            const interactiveTarget = target instanceof Element
              ? target.closest("a, button, input, select, textarea, [role='button']")
              : null;
            if (interactiveTarget && interactiveTarget !== event.currentTarget) return;
            if (onRowClick && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              onRowClick(row);
            }
          };
          return (
            <div
              key={getRowKey(row)}
              role={onRowClick ? "button" : "listitem"}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? handleRowClick : undefined}
              onKeyDown={onRowClick ? handleRowKeyDown : undefined}
              className={`min-w-0 px-4 py-4 ${onRowClick ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]" : ""} ${getRowClassName?.(row) ?? ""}`}
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0 flex-1 text-body font-semibold text-[var(--color-text-primary)]">
                  {primaryColumn?.render(row)}
                </div>
                {statusColumn ? <div className="shrink-0">{statusColumn.render(row)}</div> : null}
                {actionColumn ? <div className="shrink-0">{actionColumn.render(row)}</div> : null}
              </div>
              {mobileDetailColumns.length > 0 ? (
                <dl className="mt-3 grid min-w-0 grid-cols-2 gap-x-4 gap-y-2">
                  {mobileDetailColumns.map((column) => (
                    <div key={column.key} className="min-w-0">
                      <dt className="text-caption font-medium text-[var(--color-text-secondary)]">{column.header}</dt>
                      <dd className="mt-0.5 min-w-0 break-words text-body text-[var(--color-text-primary)]">{column.render(row)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const StatusBadge = ({ status }: { status: StandardStatus }) => {
  const normalized = status.toLowerCase();
  const displayStatus = status
    .replace(/_/g, " ")
    .toLocaleLowerCase()
    .replace(/^\w/, (letter) => letter.toUpperCase());
  const tone =
    normalized === "available" || normalized === "active" || normalized === "complete" || normalized === "completed"
      ? { classes: "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]" }
      : normalized === "in transit" || normalized === "in use" || normalized.includes("progress") || normalized === "under maintenance"
        ? { classes: "bg-[var(--color-maintenance-progress-bg)] text-[var(--color-maintenance-progress-fg)]" }
      : normalized === "under repair"
        ? { classes: "bg-[var(--color-maintenance-due-bg)] text-[var(--color-maintenance-due-fg)]" }
      : normalized === "due" || normalized.includes("pending") || normalized.includes("hold") || normalized === "reserved"
        ? { classes: "bg-[var(--color-maintenance-due-bg)] text-[var(--color-maintenance-due-fg)]" }
      : normalized === "overdue" || normalized === "out of service" || normalized === "unavailable" || normalized.includes("failed") || normalized.includes("flag") || normalized.includes("reject")
        ? { classes: "bg-[var(--color-maintenance-overdue-bg)] text-[var(--color-maintenance-overdue-fg)]" }
      : { classes: "bg-[var(--color-maintenance-cancelled-bg)] text-[var(--color-maintenance-cancelled-fg)]" };

  return (
    <span
      title={displayStatus}
      className={`inline-flex min-h-6 min-w-0 max-w-full items-center justify-center whitespace-normal break-words rounded-md px-2 py-1 text-center text-small font-semibold leading-tight ${tone.classes}`}
    >
      {displayStatus}
    </span>
  );
};

const isHiddenByDisplay = (element: HTMLElement | null) => {
  let ancestor = element;
  while (ancestor) {
    if (window.getComputedStyle(ancestor).display === "none") return true;
    ancestor = ancestor.parentElement;
  }
  return false;
};

interface ActionMenuProps {
  open: boolean;
  menuGroupId?: string;
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  onDismiss: () => void;
  items?: {
    label: string;
    icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
    onClick: () => void;
    danger?: boolean;
  }[];
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export const ActionMenu = ({
  open,
  menuGroupId,
  onToggle,
  onDismiss,
  items,
  onView,
  onEdit,
  onDelete,
}: ActionMenuProps) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const itemCount = (items?.length ?? 0) + [onView, onEdit, onDelete].filter(Boolean).length;
  const hasActions = itemCount > 0;

  useLayoutEffect(() => {
    if (!open || !hasActions) return;

    const updatePosition = () => {
      const button = buttonRef.current;
      if (!button) return;

      if (isHiddenByDisplay(button)) {
        setPosition(null);
        return;
      }

      const rect = button.getBoundingClientRect();
      const menuWidth = Math.min(160, window.innerWidth - 16);
      const estimatedHeight = Math.min(itemCount * 42 + 12, window.innerHeight - 16);
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8,
      );

      if (rect.bottom + estimatedHeight + 8 <= window.innerHeight) {
        setPosition({ left, top: rect.bottom + 4 });
      } else {
        setPosition({ left, bottom: window.innerHeight - rect.top + 4 });
      }
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [hasActions, itemCount, onDelete, onEdit, onView, open]);

  useEffect(() => {
    if (!open || !hasActions) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (isHiddenByDisplay(buttonRef.current)) return;
      const target = event.target as Node;
      const targetElement = target instanceof Element ? target : null;
      const targetMenuGroup = targetElement?.closest<HTMLElement>("[data-action-menu-group]")?.dataset.actionMenuGroup;
      const isSameMenuGroup = Boolean(menuGroupId && targetMenuGroup === menuGroupId);
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target) && !isSameMenuGroup) onDismiss();
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isHiddenByDisplay(buttonRef.current)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
        buttonRef.current?.focus();
        return;
      }
      if (event.key === "Tab" && menuRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        onDismiss();
        focusAdjacentToTrigger(buttonRef.current, menuRef.current, event.shiftKey ? -1 : 1);
        return;
      }
      if (!menuRef.current?.contains(document.activeElement)) return;
      const currentIndex = itemRefs.current.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex: number | null = null;
      if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + 1, itemCount - 1);
      if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - 1, 0);
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = itemCount - 1;
      if (nextIndex !== null) {
        event.preventDefault();
        itemRefs.current[nextIndex]?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [hasActions, itemCount, menuGroupId, onDismiss, open]);

  useEffect(() => {
    if (open && hasActions && !isHiddenByDisplay(buttonRef.current)) {
      itemRefs.current[0]?.focus();
    }
  }, [hasActions, open]);

  const runAction = (action: () => void) => {
    onDismiss();
    action();
  };

  if (!hasActions) return null;

  const menu = open && hasActions && position ? (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label="Row actions"
      data-action-menu-group={menuGroupId}
      className="fixed z-[100] max-h-[calc(100dvh-1rem)] w-40 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] py-1.5 text-left shadow-pop"
      style={position}
      onClick={(event) => event.stopPropagation()}
    >
        {items?.map((item, index) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              ref={(element) => { itemRefs.current[index] = element; }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                runAction(item.onClick);
              }}
              className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-body hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus-ring)] ${
                item.danger ? "text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)]" : "text-[var(--color-text-primary)]"
              }`}
            >
              {Icon && <Icon className="h-4 w-4" strokeWidth={1.8} />}
              {item.label}
            </button>
          );
        })}
        {onView && (
          <button ref={(element) => { itemRefs.current[items?.length ?? 0] = element; }} type="button" role="menuitem" tabIndex={-1} onClick={(event) => { event.stopPropagation(); runAction(onView); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus-ring)]">
            <Eye className="h-4 w-4" /> View
          </button>
        )}
        {onEdit && (
          <button ref={(element) => { itemRefs.current[(items?.length ?? 0) + (onView ? 1 : 0)] = element; }} type="button" role="menuitem" tabIndex={-1} onClick={(event) => { event.stopPropagation(); runAction(onEdit); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus-ring)]">
            <Edit2 className="h-4 w-4" /> Edit
          </button>
        )}
        {onDelete && (
          <button ref={(element) => { itemRefs.current[(items?.length ?? 0) + (onView ? 1 : 0) + (onEdit ? 1 : 0)] = element; }} type="button" role="menuitem" tabIndex={-1} onClick={(event) => { event.stopPropagation(); runAction(onDelete); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-body text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-danger)]">
            <Trash2 className="h-4 w-4" /> Delete
          </button>
        )}
    </div>
  ) : null;

  return (
    <div className="flex justify-center">
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onToggle(event);
        }}
        className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-ring"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
        aria-label="Open row actions"
      >
        <MoreVertical size={20} strokeWidth={2.6} />
      </button>
      {open && menu ? createPortal(menu, document.body) : null}
    </div>
  );
};

interface ExportButtonProps {
  open: boolean;
  disabled?: boolean;
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  onDismiss: () => void;
  onPdf?: () => void;
  onExcel?: () => void;
  onCsv?: () => void;
}

export const ExportButton = ({ open, disabled = false, onToggle, onDismiss, onPdf, onExcel, onCsv }: ExportButtonProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const exportItems = [
    ...(onPdf ? [{ label: "PDF", action: onPdf }] : []),
    ...(onCsv ? [{ label: "CSV", action: onCsv }] : []),
    ...(onExcel ? [{ label: "Excel", action: onExcel }] : []),
  ];
  const menuOpen = open && !disabled;

  useEffect(() => {
    if (!menuOpen) {
      if (open && disabled) onDismiss();
      return;
    }
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target)) onDismiss();
    };
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onDismiss();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [disabled, menuOpen, onDismiss, open]);

  useEffect(() => {
    if (menuOpen) menuItemRefs.current[0]?.focus();
  }, [menuOpen]);

  const runExport = (action: () => void) => {
    onDismiss();
    action();
  };

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onDismiss();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        onKeyDown={(event) => {
          if (!menuOpen && event.key === "ArrowDown") {
            event.preventDefault();
            buttonRef.current?.click();
          }
        }}
        disabled={disabled}
        className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--color-brand-primary)] px-4 text-body font-bold text-white transition hover:bg-[var(--color-brand-dark)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-controls={menuId}
      >
        <Download className="h-5 w-5" />
        Export
      </button>
      {menuOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Export format"
          onKeyDown={(event) => {
            const currentIndex = menuItemRefs.current.indexOf(document.activeElement as HTMLButtonElement);
            let nextIndex: number | null = null;
            if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + 1, exportItems.length - 1);
            if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - 1, 0);
            if (event.key === "Home") nextIndex = 0;
            if (event.key === "End") nextIndex = exportItems.length - 1;
            if (nextIndex !== null) {
              event.preventDefault();
              menuItemRefs.current[nextIndex]?.focus();
            }
          }}
          className="absolute right-0 top-12 z-30 w-40 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] py-1.5 shadow-pop"
          onClick={(event) => event.stopPropagation()}
        >
          {exportItems.map((item, index) => (
            <button
              key={item.label}
              ref={(element) => { menuItemRefs.current[index] = element; }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="block w-full px-4 py-2.5 text-left text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-focus-ring)]"
              onClick={() => runExport(item.action)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export { Pagination } from "./Pagination";

interface ToastProps {
  type: "success" | "error" | "warning" | "info";
  message: string;
}

export const ToastNotification = ({ type, message }: ToastProps) => {
  const styles = {
    success: "border-[var(--color-brand-success)]/25 bg-[var(--color-success-bg)] text-[var(--color-brand-success)]",
    error: "border-[var(--color-brand-danger)]/25 bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]",
    warning: "border-[var(--color-brand-warning)]/25 bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]",
    info: "border-[var(--color-brand-primary)]/25 bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]",
  }[type];

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="pointer-events-none fixed right-4 top-4 z-[100] w-[min(24rem,calc(100vw-2rem))]">
      <div
        role={type === "error" ? "alert" : "status"}
        className={`pointer-events-auto flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg border px-4 py-2.5 text-body font-medium ${styles}`}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-current/10">
          <Check className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 break-words">{message}</span>
      </div>
    </div>,
    document.body,
  );
};
