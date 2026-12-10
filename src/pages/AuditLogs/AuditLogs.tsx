import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import { DataTable, FilterDropdown, SearchInput } from "../../components/ui/StandardTable";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { getAuditLogs, type AuditLogRecord } from "../../lib/api/vmmsApi";

const dateTime = (value: string) => new Date(value).toLocaleString("en-PH", {
  dateStyle: "medium", timeStyle: "short",
});

const DETAIL_LABELS: Record<string, string> = {
  anomalyId: "Fuel anomaly ID",
  efficiency: "Fuel efficiency",
  rollingAverage: "Rolling average",
  baselineSamples: "Baseline samples",
  thresholdPercent: "Alert threshold",
};

function detailLabel(key: string) {
  return DETAIL_LABELS[key] ?? key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (first) => first.toLocaleUpperCase());
}

function displayDetail(key: string, value: unknown) {
  if (value == null || value === "") return "Not recorded";
  if (key === "efficiency" || key === "rollingAverage") {
    const number = Number(value);
    return Number.isFinite(number) ? `${number.toLocaleString("en-PH", { maximumFractionDigits: 2 })} km/L` : String(value);
  }
  if (key === "baselineSamples") return `${String(value)} prior cycles`;
  if (key === "thresholdPercent") return `${String(value)}% below rolling average`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function parseStructuredAuditValue(value: string): [string, unknown][] | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.map((item, index) => [`Item ${index + 1}`, item] as [string, unknown])
      : parsed && typeof parsed === "object"
        ? Object.entries(parsed as Record<string, unknown>)
        : null;
  } catch {
    return null;
  }
}

function AuditValue({ value }: { value: string | null }) {
  if (value == null || value === "") return <span className="text-[var(--color-text-secondary)]">—</span>;

  const entries = parseStructuredAuditValue(value);
  if (entries) {
    if (entries.length === 0) return <span className="text-[var(--color-text-secondary)]">No structured details</span>;
    return (
      <details className="min-w-0 max-w-full">
        <summary className="w-fit cursor-pointer rounded-md px-1 py-0.5 text-sm font-semibold text-[var(--color-brand-primary)] underline decoration-[var(--color-border)] underline-offset-2 hover:bg-[var(--color-page-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
          View {entries.length} {entries.length === 1 ? "value" : "values"}
        </summary>
        <dl className="mt-2 grid min-w-0 gap-x-4 gap-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-page-bg)] p-3 sm:grid-cols-2">
          {entries.map(([key, detail]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--color-text-secondary)]">{detailLabel(key)}</dt>
              <dd className={`mt-0.5 text-sm text-[var(--color-text-primary)] ${key.toLocaleLowerCase().endsWith("id") ? "break-all font-mono text-xs" : "break-words"}`}>
                {displayDetail(key, detail)}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    );
  }

  return <span className="whitespace-pre-wrap break-words">{value}</span>;
}

export default function AuditLogs() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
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
    return records.filter((record) =>
      (category === "all" || record.category === category) &&
      (!query || [record.actor, record.action, record.entity, record.details,
      record.previousValue, record.newValue, "Business"]
        .some((value) => value?.toLocaleLowerCase().includes(query))),
    );
  }, [records, search, category]);

  return (
    <div className="mx-auto min-w-0 max-w-7xl">
      <PageHeader title="Audit Logs" subtitle="Review VMMS business activity." icon={ScrollText} />

      <section className="min-w-0 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput
              id="audit-search"
              aria-label="Search audit logs"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch("")}
              placeholder="Search actor, action, or record..."
            />
          </div>
          <FilterDropdown
            open={showFilters}
            onToggle={() => setShowFilters((current) => !current)}
            statuses={[]}
            selectedStatuses={[]}
            onStatusChange={() => {}}
            dateFrom=""
            dateTo=""
            onDateFromChange={() => {}}
            onDateToChange={() => {}}
            onClear={() => setCategory("all")}
            showStatuses={false}
            showDateRange={false}
            activeCount={category === "all" ? 0 : 1}
          >
            <label className="block text-sm font-semibold text-[#141827]" htmlFor="audit-category">Category</label>
            <select id="audit-category" value={category} onChange={(event) => setCategory(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 text-sm text-[var(--color-text-primary)]">
              <option value="all">All categories</option>
              <option value="vehicle">Vehicles</option>
              <option value="fuel">Fuel</option>
              <option value="maintenance_schedule">Maintenance schedule</option>
              <option value="maintenance_costing">Maintenance costing</option>
            </select>
          </FilterDropdown>
        </div>

        {error ? (
          <div className="p-8 text-center">
            <p className="font-medium text-red-700">Could not load audit logs.</p>
            <button type="button" onClick={() => void load()} className="mt-2 text-sm font-semibold text-[var(--color-brand-primary)]">Try again</button>
          </div>
        ) : loading ? (
          <p className="p-8 text-center text-sm text-[var(--color-text-secondary)]">Loading audit logs…</p>
        ) : filteredRecords.length === 0 ? (
          <p className="p-8 text-center text-sm text-[var(--color-text-secondary)]">No audit entries match this view.</p>
        ) : (
          <div className="min-w-0">
            <DataTable<AuditLogRecord>
              data={filteredRecords}
              getRowKey={(record) => record.id}
              minWidth="1120px"
              containerClassName="min-w-0 overflow-x-auto overscroll-x-contain"
              columns={[
                { key: "date", header: "Date and time", width: "170px", render: (record) => <span className="whitespace-nowrap text-[var(--color-text-secondary)]">{dateTime(record.createdAt)}</span> },
                { key: "type", header: "Type", width: "130px", render: (record) => <span className="capitalize">{record.category.replaceAll("_", " ")}</span> },
                { key: "actor", header: "Actor", width: "150px", render: (record) => <span className="break-words">{record.actor}</span> },
                { key: "action", header: "Action", width: "150px", render: (record) => <span className="break-words font-medium">{record.action.replaceAll("_", " ")}</span> },
                { key: "record", header: "Record", width: "160px", render: (record) => <span className="break-words font-medium">{record.entity}</span> },
                {
                  key: "details",
                  header: "Change / details",
                  width: "360px",
                  render: (record) => record.previousValue !== null || record.newValue !== null ? (
                    <div className="min-w-0 space-y-2">
                      {record.details && <AuditValue value={record.details} />}
                      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-[var(--color-text-secondary)]">Previous</span>
                          <AuditValue value={record.previousValue} />
                        </div>
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-[var(--color-text-secondary)]">New</span>
                          <AuditValue value={record.newValue} />
                        </div>
                      </div>
                    </div>
                  ) : <AuditValue value={record.details} />,
                },
              ]}
              emptyMessage="No audit entries match this view."
            />
          </div>
        )}
        <div className="border-t border-[var(--color-border)] px-4 py-3 text-xs text-[var(--color-text-secondary)]">
          {filteredRecords.length} business events loaded.
        </div>
      </section>
    </div>
  );
}
