import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";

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
  const pageSizeOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedPageSizeIndexRef = useRef(0);
  selectedPageSizeIndexRef.current = pageSizeOptions.indexOf(pageSize);

  useEffect(() => {
    if (!pageSizeMenuOpen) return;
    const selectedIndex = selectedPageSizeIndexRef.current;
    pageSizeOptionRefs.current[selectedIndex >= 0 ? selectedIndex : 0]?.focus();
  }, [pageSizeMenuOpen]);

  useEffect(() => {
    if (!pageSizeMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!pageSizeControlRef.current?.contains(event.target as Node)) {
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
    <div className="flex flex-col gap-3 px-0 py-4 text-sm text-[#70747c] sm:flex-row sm:items-center sm:justify-between">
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
              className={`flex h-8 min-w-8 items-center justify-center rounded-full px-1 text-sm font-bold ${
                item === page ? "bg-[#070b45] text-white" : "text-[#070b45] hover:bg-[#f1f5f9]"
              }`}
            >
              {item}
            </button>
          ) : (
            <span key={item} className="font-bold text-[#070b45]" aria-hidden="true">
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
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPageSizeMenuOpen(false);
          }}
        >
          <span id={`${pageSizeMenuId}-label`}>Show</span>
          <button
            ref={pageSizeTriggerRef}
            type="button"
            aria-labelledby={`${pageSizeMenuId}-label ${pageSizeMenuId}-value`}
            aria-haspopup="listbox"
            aria-expanded={pageSizeMenuOpen}
            aria-controls={pageSizeMenuId}
            onClick={() => setPageSizeMenuOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setPageSizeMenuOpen(true);
              }
            }}
            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#c8ced8] bg-white px-4 py-2 text-sm font-bold text-[#070b45] shadow-sm transition hover:border-[#070b45] hover:bg-[#f8f9ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#070b45]/25"
          >
            <span id={`${pageSizeMenuId}-value`}>{pageSize} rows</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${pageSizeMenuOpen ? "rotate-180" : ""}`} />
          </button>
          {pageSizeMenuOpen && (
            <div
              id={pageSizeMenuId}
              role="listbox"
              aria-labelledby={`${pageSizeMenuId}-label`}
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
              className="absolute right-0 top-full z-50 mt-2 min-w-full overflow-hidden rounded-xl border border-[#d8deea] bg-white p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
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
                    className={`block w-full whitespace-nowrap rounded-lg px-4 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#070b45]/30 ${selected ? "bg-[#070b45] font-semibold text-white" : "text-[#263247] hover:bg-[#f1f4fb]"}`}
                  >
                    {option} rows
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

