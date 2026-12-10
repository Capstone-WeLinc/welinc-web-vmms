import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import { FilterDropdown, SearchInput } from "../../components/ui/StandardTable";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { getAuditLogs, type AuditLogRecord } from "../../lib/api/vmmsApi";

const dateTime = (value: string) => new Date(value).toLocaleString("en-PH", {
  dateStyle: "medium", timeStyle: "short",
});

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
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Audit Logs" subtitle="Review VMMS business activity." icon={ScrollText} />

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-[var(--color-page-bg)] text-xs uppercase tracking-wide text-[var(--color-text-secondary)]">
                <tr>{["Date and time", "Type", "Actor", "Action", "Record", "Change / details"].map((label) => <th key={label} className="px-3 py-2 font-semibold">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredRecords.map((record) => (
                  <tr key={record.id} className="align-top text-[var(--color-text-primary)]">
                    <td className="whitespace-nowrap px-3 py-2">{dateTime(record.createdAt)}</td>
                    <td className="px-3 py-2">{record.category.replaceAll("_", " ")}</td>
                    <td className="px-3 py-2">{record.actor}</td>
                    <td className="px-3 py-2 font-medium">{record.action.replaceAll("_", " ")}</td>
                    <td className="px-3 py-2">{record.entity}</td>
                    <td className="max-w-sm px-3 py-2">
                      {record.previousValue !== null || record.newValue !== null ? (
                        <span>{record.details}: {record.previousValue ?? "—"} → {record.newValue ?? "—"}</span>
                      ) : record.details ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-[var(--color-border)] px-4 py-3 text-xs text-[var(--color-text-secondary)]">
          {filteredRecords.length} business events loaded.
        </div>
      </section>
    </div>
  );
}
