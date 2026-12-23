import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import { DataTable, FilterDropdown, FilterSelect, SearchInput } from "../../components/ui/StandardTable";
import { Pagination } from "../../components/ui/Pagination";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { getAuditLogs, type AuditLogRecord } from "../../lib/api/vmmsApi";
import { getManilaDateKey } from "../../lib/utils/reportDateRange";

const dateTime = (value: string) => new Date(value).toLocaleString("en-PH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila",
});

const DETAIL_LABELS: Record<string, string> = {
  isActive: "Vehicle activity",
  isFullTank: "Full tank",
  odometer: "Odometer reading",
  status: "Status",
  plateNumber: "Plate number",
  garageId: "Garage assignment",
  assignedMechanicId: "Assigned mechanic",
  chiefMechanicId: "Chief mechanic",
  checklistTemplateId: "Checklist template",
  triggerType: "Maintenance trigger",
  intervalKm: "Service interval",
  bufferDistanceKm: "Reminder distance",
  expectedReturnDate: "Expected return date",
  dueDate: "Due date",
  accountType: "Account type",
  outsourcedProvider: "Service provider",
  assignedMechanic: "Assigned mechanic",
  chiefMechanic: "Chief mechanic",
  garage: "Garage",
  make: "Make",
  model: "Model",
  year: "Year",
  engineType: "Engine type",
  truckSizeCategory: "Truck category",
  capacity: "Capacity",
  note: "Note",
  remark: "Remark",
  reason: "Reason",
  format: "File format",
  view: "Report type",
  from: "Start date",
  to: "End date",
  anomalyId: "Anomaly reference",
  efficiency: "Fuel efficiency",
  rollingAverage: "Rolling average",
  baselineSamples: "Baseline samples",
  thresholdPercent: "Alert threshold",
};

function detailLabel(key: string) {
  const normalizedKey = key.split(".").at(-1) ?? key;
  return DETAIL_LABELS[normalizedKey] ?? normalizedKey
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (first) => first.toLocaleUpperCase());
}

function isTechnicalIdentifierKey(key: string) {
  return /^(?:id|.*(?:Id|Ids|UUID|Uuid|_id|_ids))$/.test(key) || /(?:storageName|token|secret)/i.test(key);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value.trim());
}

function humanizeValue(value: string) {
  if (!/^[A-Z][A-Z0-9_ ]+$/.test(value) || !/[A-Z_]/.test(value)) return value;
  return value.toLocaleLowerCase("en-PH")
    .split(/[_ ]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase("en-PH") + word.slice(1))
    .join(" ");
}

function actionLabel(action: string) {
  const labels: Record<string, string> = {
    CREATED: "Fuel fill-up recorded",
    EDIT_REQUESTED: "Fuel log edit requested",
    EDIT_APPROVED: "Fuel log edit approved",
    EDIT_REJECTED: "Fuel log edit rejected",
    EDITED: "Fuel log edited",
    VOID_REQUESTED: "Fuel log void requested",
    VOID_APPROVED: "Fuel log void approved",
    VOID_REJECTED: "Fuel log void rejected",
    ANOMALY_DETECTED: "Fuel anomaly detected",
    ANOMALY_ACKNOWLEDGED: "Fuel anomaly acknowledged",
    ANOMALY_RESOLVED: "Fuel anomaly resolved",
    ANOMALY_NOTE: "Fuel anomaly note added",
    ANOMALY_ATTACHMENT: "Fuel anomaly attachment added",
    REPORT_EXPORTED: "Fuel report exported",
    COST_THRESHOLD_CHANGED: "Maintenance cost threshold changed",
    COSTING_EXPORTED: "Maintenance costing report exported",
    SCHEDULE_APPROVED: "Schedule cancellation approved",
    SCHEDULE_REJECTED: "Schedule cancellation rejected",
    SCHEDULE_RESCHEDULED: "Maintenance schedule rescheduled",
    SCHEDULE_EXTENSION_REQUESTED: "Schedule date extension requested",
    SCHEDULE_EXTENSION_APPROVED: "Schedule date extension approved",
    SCHEDULE_EXTENSION_REJECTED: "Schedule date extension rejected",
  };
  if (labels[action]) return labels[action];
  if (action.startsWith("LOG_FIELD_")) return "Maintenance log updated";
  if (action.startsWith("LOG_EDIT_")) {
    return `Maintenance log edit ${humanizeValue(action.slice("LOG_EDIT_".length))}`;
  }
  return humanizeValue(action);
}

function actionTone(action: string) {
  if (/REJECT|VOIDED/.test(action)) return "bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]";
  if (/APPROVED|RESOLVED|EDITED/.test(action)) return "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]";
  if (/REQUESTED|DETECTED/.test(action)) return "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]";
  return "bg-[var(--color-page-bg)] text-[var(--color-text-primary)]";
}

function displayDetail(key: string, value: unknown) {
  if (value == null || value === "") return "Not recorded";
  if (isUuid(value)) return "Related record";
  if ((key === "isActive" || key === "isFullTank") && (value === true || value === "true")) {
    return key === "isActive" ? "Active" : "Yes";
  }
  if ((key === "isActive" || key === "isFullTank") && (value === false || value === "false")) {
    return key === "isActive" ? "Inactive" : "No";
  }
  if (key === "efficiency" || key === "rollingAverage") {
    const number = Number(value);
    return Number.isFinite(number) ? `${number.toLocaleString("en-PH", { maximumFractionDigits: 2 })} km/L` : String(value);
  }
  if (key === "baselineSamples") return `${String(value)} prior cycles`;
  if (key === "thresholdPercent") return `${String(value)}% below rolling average`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return "Details recorded";
  return humanizeValue(String(value));
}

function parseStructuredAuditValue(value: string): [string, unknown][] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) && (!parsed || typeof parsed !== "object")) return null;

    const flatten = (item: unknown, path: string[] = []): [string, unknown][] => {
      if (Array.isArray(item)) {
        return item.flatMap((child, index) => flatten(child, [...path, `Item ${index + 1}`]));
      }
      if (!item || typeof item !== "object") {
        return item == null || isUuid(item) || path.some(isTechnicalIdentifierKey)
          ? []
          : [[path.join(".") || "Detail", item]];
      }
      return Object.entries(item as Record<string, unknown>)
        .filter(([key]) => !isTechnicalIdentifierKey(key))
        .flatMap(([key, child]) => flatten(child, [...path, key]));
    };

    return flatten(parsed);
  } catch {
    return null;
  }
}

function AuditValue({ value, fieldName = "" }: { value: string | null; fieldName?: string }) {
  if (value == null || value === "") return <span className="text-[var(--color-text-secondary)]">—</span>;

  if (isTechnicalIdentifierKey(fieldName) || isUuid(value)) {
    return <span className="text-body text-[var(--color-text-secondary)]">Related record</span>;
  }

  const entries = parseStructuredAuditValue(value);
  if (entries) {
    if (entries.length === 0) return <span className="text-[var(--color-text-secondary)]">No user-facing details</span>;
    return (
      <details className="min-w-0 max-w-full">
        <summary className="w-fit cursor-pointer rounded-md px-1 py-0.5 text-body font-semibold text-[var(--color-brand-primary)] underline decoration-[var(--color-border)] underline-offset-2 hover:bg-[var(--color-page-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
          View {entries.length} {entries.length === 1 ? "value" : "values"}
        </summary>
        <dl className="mt-2 grid min-w-0 gap-x-4 gap-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-page-bg)] p-3 sm:grid-cols-2">
          {entries.map(([key, detail]) => (
            <div key={key} className="min-w-0">
              <dt className="text-caption font-semibold text-[var(--color-text-secondary)]">{detailLabel(key)}</dt>
              <dd className="mt-0.5 break-words text-body text-[var(--color-text-primary)]">
                {displayDetail(key.split(".").at(-1) ?? key, detail)}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    );
  }

  return <span className="whitespace-pre-wrap break-words">{displayDetail(fieldName, value)}</span>;
}

export default function AuditLogs() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [records, setRecords] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(false);
    try {
      setRecords(await getAuditLogs());
      setError(false);
    } catch {
      if (showLoading) {
        setError(true);
        setRecords([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  usePageRefresh(async () => {
    const data = await getAuditLogs();
    return () => setRecords(data);
  }, { ready: !loading && !error });

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return records
      .filter((record) => {
        const entryDate = getManilaDateKey(record.createdAt) ?? "";
        return (category === "all" || record.category === category) &&
          (!dateFrom || entryDate >= dateFrom) &&
          (!dateTo || entryDate <= dateTo) &&
          (!query || [record.actor, record.action, record.entity, record.details,
            record.previousValue, record.newValue, "Business"]
            .some((value) => value?.toLocaleLowerCase().includes(query)));
      })
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }, [records, search, category, dateFrom, dateTo]);
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedRecords = filteredRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const firstVisibleRecord = filteredRecords.length ? (currentPage - 1) * pageSize + 1 : 0;
  const lastVisibleRecord = Math.min(currentPage * pageSize, filteredRecords.length);

  return (
    <div className="mx-auto min-w-0 max-w-7xl">
      <PageHeader title="Audit Logs" help="audit-logs" subtitle="Track vehicle, fuel, and maintenance changes, reviews, and exports." icon={ScrollText} />

      <section className="min-w-0 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              id="audit-search"
              aria-label="Search audit logs"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              onClear={() => { setSearch(""); setPage(1); }}
              placeholder="Search actor, action, record, or details..."
            />
          </div>
          <FilterDropdown
            open={showFilters}
            onToggle={() => setShowFilters((current) => !current)}
            statuses={[]}
            selectedStatuses={[]}
            onStatusChange={() => {}}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateFromChange={(value) => { setDateFrom(value); setPage(1); }}
            onDateToChange={(value) => { setDateTo(value); setPage(1); }}
            onClear={() => { setCategory("all"); setDateFrom(""); setDateTo(""); setPage(1); }}
            showStatuses={false}
            showDateRange
            activeCount={(category === "all" ? 0 : 1) + (dateFrom || dateTo ? 1 : 0)}
          >
            <FilterSelect
              label="Category"
              ariaLabel="Filter by audit category"
              value={category}
              onChange={(value) => { setCategory(value); setPage(1); }}
              options={[
                { value: "all", label: "All categories" },
                { value: "vehicle", label: "Vehicles" },
                { value: "fuel", label: "Fuel" },
                { value: "maintenance_schedule", label: "Maintenance schedule" },
                { value: "maintenance_costing", label: "Maintenance costing" },
              ]}
            />
          </FilterDropdown>
        </div>

        {error ? (
          <div className="p-8 text-center">
            <p className="font-medium text-[var(--color-brand-danger)]">Could not load audit logs.</p>
            <button type="button" onClick={() => void load()} className="mt-2 text-body font-semibold text-[var(--color-brand-primary)]">Try again</button>
          </div>
        ) : loading ? (
          <p className="p-8 text-center text-body text-[var(--color-text-secondary)]">Loading audit logs…</p>
        ) : filteredRecords.length === 0 ? (
          <p className="p-8 text-center text-body text-[var(--color-text-secondary)]">No audit entries match this view.</p>
        ) : (
          <div className="min-w-0">
            <DataTable<AuditLogRecord>
              data={paginatedRecords}
              getRowKey={(record) => record.id}
              minWidth="1120px"
              containerClassName="min-w-0 overflow-x-auto overscroll-x-contain"
              columns={[
                { key: "date", header: "Date and time", width: "170px", render: (record) => <span className="whitespace-nowrap text-[var(--color-text-secondary)]">{dateTime(record.createdAt)}</span> },
                { key: "type", header: "Type", width: "150px", render: (record) => <span className="inline-flex rounded-md bg-[var(--color-page-bg)] px-2.5 py-1 text-caption font-semibold capitalize text-[var(--color-text-secondary)]">{record.category.replaceAll("_", " ")}</span> },
                { key: "actor", header: "Actor", width: "150px", render: (record) => <span className="break-words">{record.actor}</span> },
                { key: "action", header: "Action", width: "210px", render: (record) => <span className={`inline-flex max-w-full rounded-md px-2.5 py-1 text-caption font-semibold ${actionTone(record.action)}`}>{actionLabel(record.action)}</span> },
                { key: "record", header: "Record", width: "160px", render: (record) => <span className="break-words font-medium">{record.entity}</span> },
                {
                  key: "details",
                  header: "Change / details",
                  width: "420px",
                  render: (record) => {
                    const hasChanges = record.previousValue !== null || record.newValue !== null;
                    const fieldName = record.action.startsWith("LOG_FIELD_")
                      ? record.action.slice("LOG_FIELD_".length)
                      : record.details ?? "";
                    const hideReference = isTechnicalIdentifierKey(fieldName) || isUuid(record.previousValue) || isUuid(record.newValue);
                    if (!hasChanges) return <AuditValue value={record.details} />;

                    return (
                      <div className="min-w-0 space-y-2">
                        {fieldName && <p className="text-body font-semibold text-[var(--color-text-primary)]">{detailLabel(fieldName)}</p>}
                        {hideReference ? (
                          <p className="rounded-md bg-[var(--color-page-bg)] px-2.5 py-2 text-body text-[var(--color-text-secondary)]">
                            Related record assignment updated.
                          </p>
                        ) : (
                          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                            <div className="min-w-0 rounded-md border border-[var(--color-border)] bg-[var(--color-page-bg)] px-2.5 py-2">
                              <span className="block text-caption font-semibold text-[var(--color-text-secondary)]">Previous</span>
                              <span className="mt-1 block break-words text-body font-medium text-[var(--color-text-primary)]"><AuditValue value={record.previousValue} fieldName={fieldName} /></span>
                            </div>
                            <div className="min-w-0 rounded-md border border-[var(--color-brand-success)]/25 bg-[var(--color-success-bg)] px-2.5 py-2">
                              <span className="block text-caption font-semibold text-[var(--color-brand-success)]">New</span>
                              <span className="mt-1 block break-words text-body font-semibold text-[var(--color-text-primary)]"><AuditValue value={record.newValue} fieldName={fieldName} /></span>
                            </div>
                          </div>
                        )}
                        {record.action.startsWith("LOG_FIELD_") && record.details && (
                          <div className="text-caption text-[var(--color-text-secondary)]">
                            <span className="font-semibold">Reason:</span> <AuditValue value={record.details} />
                          </div>
                        )}
                      </div>
                    );
                  },
                },
              ]}
              emptyMessage="No audit entries match this view."
            />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3">
          <p className="text-caption text-[var(--color-text-secondary)]">
            Showing {firstVisibleRecord}–{lastVisibleRecord} of {filteredRecords.length} business events ({records.length} loaded).
          </p>
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredRecords.length}
            pageSize={pageSize}
            pageSizeOptions={[10, 25, 50]}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        </div>
      </section>
    </div>
  );
}
