import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { createPortal } from "react-dom";
import { useFilterPanelPosition } from "./filterPanelPosition";
import { moveTabOutOfPopover } from "./dropdownFocus";

interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
}

export const Pagination = ({
  page,
  totalPages,
  totalItems,
  pageSize,
  pageSizeOptions = [5, 10, 15, 20],
  onPageChange,
  onPageSizeChange,
}: PaginationProps) => {
  const [pageSizeMenuOpen, setPageSizeMenuOpen] = useState(false);
  const pageSizeMenuId = useId();
  const pageSizeControlRef = useRef<HTMLDivElement>(null);
  const pageSizeTriggerRef = useRef<HTMLButtonElement>(null);
  const pageSizePanelRef = useRef<HTMLDivElement>(null);
  const pageSizeOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { position, preparePosition } = useFilterPanelPosition(
    pageSizeMenuOpen,
    pageSizeTriggerRef,
    pageSizePanelRef,
    { width: "trigger", minWidth: 136, maxWidth: 200, align: "right" },
  );
  const selectedPageSizeIndex = pageSizeOptions.indexOf(pageSize);

  useEffect(() => {
    if (!pageSizeMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!pageSizeControlRef.current?.contains(target) && !pageSizePanelRef.current?.contains(target)) {
        setPageSizeMenuOpen(false);
      }
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPageSizeMenuOpen(false);
      pageSizeTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [pageSizeMenuOpen]);

  useEffect(() => {
    if (!pageSizeMenuOpen) return;
    pageSizeOptionRefs.current[selectedPageSizeIndex >= 0 ? selectedPageSizeIndex : 0]?.focus();
  }, [pageSizeMenuOpen, selectedPageSizeIndex]);

  if (totalPages <= 1 || totalItems <= pageSize) return null;

  const pages: Array<number | "start-ellipsis" | "end-ellipsis"> = (() => {
    if (totalPages <= 6) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    if (page <= 3) {
      return [1, 2, 3, 4, 5, "end-ellipsis", totalPages];
    }

    if (page >= totalPages - 2) {
      return [
        1,
        "start-ellipsis",
        totalPages - 4,
        totalPages - 3,
        totalPages - 2,
        totalPages - 1,
        totalPages,
      ];
    }

    return [
      1,
      "start-ellipsis",
      page - 1,
      page,
      page + 1,
      "end-ellipsis",
      totalPages,
    ];
  })();

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div className="flex flex-col gap-3 px-0 py-4 text-body text-[var(--color-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
      <span role="status" aria-atomic="true">
        {totalItems === 0 ? "0 items" : start > end ? "No items on this page" : `${start}\u2013${end} of ${totalItems} items`}
      </span>
      <nav aria-label="Table pagination" className="flex flex-wrap items-center gap-2">
        {pages.map((item) =>
          typeof item === "number" ? (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-label={`Go to page ${item}`}
              aria-current={item === page ? "page" : undefined}
              className={`flex h-8 min-w-8 items-center justify-center rounded-md px-1 text-body font-bold ${
                item === page ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)]"
              }`}
            >
              {item}
            </button>
          ) : (
            <span key={item} className="font-bold text-[var(--color-brand-primary)]" aria-hidden="true">
              ...
            </span>
          ),
        )}
      </nav>
      {onPageSizeChange && (
        <div
          ref={pageSizeControlRef}
          role="group"
          aria-label="Rows per page"
          className="relative flex items-center gap-3"
        >
          <span id={`${pageSizeMenuId}-label`}>Show</span>
          <button
            ref={pageSizeTriggerRef}
            type="button"
            aria-labelledby={`${pageSizeMenuId}-label ${pageSizeMenuId}-value`}
            aria-haspopup="listbox"
            aria-expanded={pageSizeMenuOpen}
            aria-controls={pageSizeMenuId}
            onClick={() => {
              if (!pageSizeMenuOpen) preparePosition();
              setPageSizeMenuOpen((open) => !open);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!pageSizeMenuOpen) preparePosition();
                setPageSizeMenuOpen(true);
              }
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--color-input-border)] bg-[var(--color-card-bg)] px-4 py-2 text-body font-bold text-[var(--color-brand-primary)] transition hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/25"
          >
            <span id={`${pageSizeMenuId}-value`}>{pageSize} rows</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${pageSizeMenuOpen ? "rotate-180" : ""}`} />
          </button>
          {pageSizeMenuOpen && typeof document !== "undefined" && createPortal(
            <div
              ref={pageSizePanelRef}
              id={pageSizeMenuId}
              role="listbox"
              aria-label="Rows per page"
              onKeyDownCapture={(event) => {
                if (moveTabOutOfPopover(event, pageSizeTriggerRef.current, pageSizePanelRef.current)) setPageSizeMenuOpen(false);
              }}
              onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
                const currentIndex = pageSizeOptionRefs.current.indexOf(document.activeElement as HTMLButtonElement);
                let nextIndex: number | null = null;
                if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + 1, pageSizeOptions.length - 1);
                if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - 1, 0);
                if (event.key === "Home") nextIndex = 0;
                if (event.key === "End") nextIndex = pageSizeOptions.length - 1;
                if (nextIndex !== null) {
                  event.preventDefault();
                  pageSizeOptionRefs.current[nextIndex]?.focus();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setPageSizeMenuOpen(false);
                  pageSizeTriggerRef.current?.focus();
                }
              }}
              className="fixed z-[90] max-h-[min(20rem,calc(100dvh-1rem))] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 shadow-pop"
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: position?.width ?? 0,
                maxHeight: position?.maxHeight ?? 320,
                visibility: position ? "visible" : "hidden",
              }}
            >
              {pageSizeOptions.map((option, index) => {
                const selected = option === pageSize;
                return (
                  <button
                    key={option}
                    ref={(element) => { pageSizeOptionRefs.current[index] = element; }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    onClick={() => {
                      onPageSizeChange(option);
                      setPageSizeMenuOpen(false);
                      pageSizeTriggerRef.current?.focus();
                    }}
                    className={`flex min-h-10 w-full items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]/30 ${selected ? "bg-[var(--color-info-bg)] font-semibold text-[var(--color-brand-primary)]" : "text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]"}`}
                  >
                    {option} rows
                    {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>,
            document.body,
          )}
        </div>
      )}
    </div>
  );
};

