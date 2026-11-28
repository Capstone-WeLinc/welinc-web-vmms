import type { TimeFilterValue } from "./timeFilters";

export type ReportDateRange = { from: string; to: string };

const isValidDateOnly = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export function getManilaDateKey(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string" && isValidDateOnly(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  return year && month && day ? `${year}-${month}-${day}` : null;
}

export function isValidTimeFilter(
  filter: TimeFilterValue,
  customFrom?: string,
  customTo?: string,
) {
  if (filter !== "custom") return true;
  return Boolean(
    customFrom &&
      customTo &&
      isValidDateOnly(customFrom) &&
      isValidDateOnly(customTo) &&
      customFrom <= customTo,
  );
}

export function getManilaReportDateRange(
  filter: TimeFilterValue,
  customFrom?: string,
  customTo?: string,
  now = new Date(),
): ReportDateRange | null {
  if (filter === "all") return null;
  if (filter === "custom") {
    if (!isValidTimeFilter(filter, customFrom, customTo) || !customFrom || !customTo) return null;
    return { from: customFrom, to: customTo };
  }

  const todayKey = getManilaDateKey(now);
  if (!todayKey) return null;
  const today = new Date(`${todayKey}T00:00:00.000Z`);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const dateKey = (date: Date) => date.toISOString().slice(0, 10);

  switch (filter) {
    case "today":
      return { from: todayKey, to: todayKey };
    case "this_week": {
      const start = new Date(today);
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 6);
      return { from: dateKey(start), to: dateKey(end) };
    }
    case "this_month":
      return {
        from: `${year}-${String(month + 1).padStart(2, "0")}-01`,
        to: dateKey(new Date(Date.UTC(year, month + 1, 0))),
      };
    case "last_month": {
      const start = new Date(Date.UTC(year, month - 1, 1));
      return {
        from: dateKey(start),
        to: dateKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0))),
      };
    }
    case "this_year":
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    default:
      return null;
  }
}

export function isInManilaReportDateRange(
  value: string | Date | null | undefined,
  range: ReportDateRange | null,
  includeUndated = false,
) {
  const key = getManilaDateKey(value);
  if (!key) return includeUndated && range === null;
  return !range || (key >= range.from && key <= range.to);
}
