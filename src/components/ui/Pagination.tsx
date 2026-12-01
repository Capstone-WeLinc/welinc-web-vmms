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
        <label className="flex items-center gap-3">
          <span>Show</span>
          <select
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            className="rounded-full border border-[#eadede] bg-white px-3 py-1.5 text-sm font-bold text-[#070b45] outline-none focus:border-[#070b45]"
          >
            {pageSizeOptions.map((option) => (
              <option key={option} value={option}>
                {option} rows
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
};

