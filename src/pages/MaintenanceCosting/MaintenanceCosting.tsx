import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, CircleDollarSign, Truck } from 'lucide-react';
import PageHeader from '../../components/PageHeader/PageHeader';
import KpiCard from '../../components/ui/KpiCard';
import {
  DataTable,
  DatePeriodFilter,
  ExportButton,
  FilterDropdown,
  Pagination,
  SearchInput,
  SortSelect,
  TableToolbar,
} from '../../components/ui';
import { printRowsAsPdf } from '../../lib/utils/frontendExport';
import {
  getMaintenanceCostPeriod,
  getPreviousMaintenanceCostPeriod,
  type MaintenanceCostHalf,
  type MaintenanceCostPeriodType,
} from '../../lib/utils/maintenanceCostingPeriod';
import { getMaintenanceCostBreakdown } from '../../lib/utils/maintenanceCostingAnalysis';
import { useAuthStore } from '../../store/authStore';
import { useDatePeriodDefault } from '../../lib/utils/datePeriodDefaults';
import { usePageRefresh } from '../../lib/hooks/usePageRefresh';
import {
  auditMaintenanceCostingPdfExport,
  exportMaintenanceCostingXlsx,
  getMaintenanceCostingDashboard,
  getAllMaintenanceCostingDashboard,
  updateMaintenanceCostThreshold,
  type MaintenanceCostingDashboard,
} from '../../lib/api/costingService';
import { getScheduledFleetReports, type ScheduledFleetReport } from '../../lib/api/scheduledReportsService';

function currentMonthPeriod() {
  const now = new Date();
  return getMaintenanceCostPeriod(
    'monthly',
    now.getFullYear(),
    now.getMonth() + 1,
    now.getMonth() < 6 ? 'first' : 'second',
    '',
    '',
  )!;
}

const COST_PERIOD_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'bimonthly', label: 'Every 2 months' },
  { value: 'semiannual', label: 'Semi-annually' },
  { value: 'annual', label: 'Annually' },
  { value: 'custom', label: 'Custom range' },
  { value: 'all-time', label: 'All time' },
];

const TRUCK_SORT_OPTIONS = [
  { value: 'default', label: 'Report order' },
  { value: 'cost-desc', label: 'Completed cost: highest first' },
  { value: 'cost-asc', label: 'Completed cost: lowest first' },
  { value: 'plate-asc', label: 'Truck plate: A to Z' },
];

const TRUCK_FLAG_OPTIONS = [
  { value: 'all', label: 'All management flags' },
  { value: 'high-cost', label: 'High cost' },
  { value: 'recurring', label: 'Recurring candidate' },
  { value: 'none', label: 'No flags' },
];

const formatCurrency = (value: number) => new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 2,
}).format(value);

const formatSnapshotCurrency = (value: unknown) => {
  const amount = typeof value === 'number' ? value : Number(value ?? 0);
  return formatCurrency(Number.isFinite(amount) ? amount : 0);
};

const formatRefreshTime = (value: Date) => new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Manila',
}).format(value);

function CostBreakdownTable({
  title,
  rows,
}: {
  title: string;
  rows: ReturnType<typeof getMaintenanceCostBreakdown>;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
      <div className="border-b border-[var(--color-divider)] px-5 py-4">
        <h2 className="text-base font-bold text-[var(--color-text-primary)]">{title}</h2>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Eligible completed work in the selected scope.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto">
        <table className="h-full w-full min-w-[420px] text-left text-sm">
          <thead className="bg-[var(--color-input-bg)] text-xs uppercase text-[var(--color-text-secondary)]">
            <tr><th className="px-5 py-3">Category</th><th className="px-5 py-3">Completed Cost</th><th className="px-5 py-3">Completed Records</th></tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={row.label} className="border-t border-[var(--color-divider)]">
                <td className="px-5 py-3">{row.label}</td>
                <td className="px-5 py-3 font-semibold">{formatCurrency(row.totalCost)}</td>
                <td className="px-5 py-3">{row.completedRecords}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={3} className="px-5 py-8 text-center text-[var(--color-text-secondary)]">No completed costs in this period.</td></tr>}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && <div className="border-t border-[var(--color-divider)] px-5">
        <Pagination page={currentPage} totalPages={totalPages} totalItems={rows.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </div>}
    </section>
  );
}

export default function MaintenanceCosting() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const datePeriodDefault = useDatePeriodDefault(
    `vmms-date-period:${currentUser?.id ?? currentUser?.email ?? 'guest'}:maintenance-costing`,
    COST_PERIOD_OPTIONS.map((option) => option.value),
  );
  const isAdmin = currentUser?.role === 'ADMIN';
  const initialPeriod = useMemo(() => currentMonthPeriod(), []);
  const [from, setFrom] = useState(() => datePeriodDefault.savedDefault?.from ?? initialPeriod.from);
  const [to, setTo] = useState(() => datePeriodDefault.savedDefault?.to ?? initialPeriod.to);
  const now = new Date();
  const [periodType, setPeriodType] = useState<MaintenanceCostPeriodType | 'all-time'>(
    () => (datePeriodDefault.savedDefault?.value as MaintenanceCostPeriodType | 'all-time' | undefined) ?? 'monthly',
  );
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [twoMonthBlock, setTwoMonthBlock] = useState(Math.floor(now.getMonth() / 2) + 1);
  const [periodHalf, setPeriodHalf] = useState<MaintenanceCostHalf>(now.getMonth() < 6 ? 'first' : 'second');
  const initialAppliedPeriod = periodType === 'all-time'
    ? initialPeriod
    : getMaintenanceCostPeriod(periodType, periodYear, periodMonth, periodHalf, from, to, twoMonthBlock) ?? initialPeriod;
  const [appliedPeriod, setAppliedPeriod] = useState(initialAppliedPeriod);
  const [appliedPeriodType, setAppliedPeriodType] = useState<MaintenanceCostPeriodType | 'all-time'>(periodType);
  const [data, setData] = useState<MaintenanceCostingDashboard | null>(null);
  const [comparisonData, setComparisonData] = useState<MaintenanceCostingDashboard | null>(null);
  const [selectedTruckId, setSelectedTruckId] = useState<string | null>(null);
  const [truckPage, setTruckPage] = useState(1);
  const [truckPageSize, setTruckPageSize] = useState(10);
  const [truckSearch, setTruckSearch] = useState('');
  const [truckFilterOpen, setTruckFilterOpen] = useState(false);
  const [truckGarageFilter, setTruckGarageFilter] = useState('__all__');
  const [truckFlagFilter, setTruckFlagFilter] = useState('all');
  const [truckSort, setTruckSort] = useState('default');
  const [recordPage, setRecordPage] = useState(1);
  const [recordPageSize, setRecordPageSize] = useState(10);
  const [thresholdInput, setThresholdInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [lastSuccessfulRefresh, setLastSuccessfulRefresh] = useState<Date | null>(null);
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scheduledCostSnapshots, setScheduledCostSnapshots] = useState<ScheduledFleetReport[]>([]);
  const [scheduledSnapshotsOpen, setScheduledSnapshotsOpen] = useState(false);
  const [scheduledSnapshotsLoading, setScheduledSnapshotsLoading] = useState(false);
  const [scheduledSnapshotsLoaded, setScheduledSnapshotsLoaded] = useState(false);
  const [scheduledSnapshotsError, setScheduledSnapshotsError] = useState<string | null>(null);
  const [scheduledSnapshotsReload, setScheduledSnapshotsReload] = useState(0);
  const lastRequestedPeriodKey = useRef<string | null>(null);

  useEffect(() => {
    const closeExportMenu = () => setIsExportMenuOpen(false);
    document.addEventListener('click', closeExportMenu);
    return () => document.removeEventListener('click', closeExportMenu);
  }, []);

  const load = useCallback(async (
    period: { from: string; to: string },
    type: MaintenanceCostPeriodType | 'all-time',
    showLoading = true,
  ) => {
    if (showLoading) setLoading(true);
    else setRefreshing(true);
    if (showLoading) setDashboardError(null);
    setError(null);
    try {
      const previousPeriod = type === 'all-time' ? null : getPreviousMaintenanceCostPeriod(type, period);
      const [result, comparison] = await Promise.all([
        type === 'all-time' ? getAllMaintenanceCostingDashboard() : getMaintenanceCostingDashboard(period.from, period.to),
        previousPeriod ? getMaintenanceCostingDashboard(previousPeriod.from, previousPeriod.to) : Promise.resolve(null),
      ]);
      setData(result);
      setComparisonData(comparison);
      setThresholdInput(result.threshold == null ? '' : String(result.threshold));
      setAppliedPeriod(type === 'all-time' ? result.period : period);
      setAppliedPeriodType(type);
      setLastSuccessfulRefresh(new Date());
      setStale(false);
      setDashboardError(null);
    } catch (loadError) {
      if (showLoading) {
        setData(null);
        setComparisonData(null);
        setStale(false);
        setDashboardError(loadError instanceof Error ? loadError.message : 'Unable to load maintenance costing. Please retry.');
      } else {
        setStale(true);
        setDashboardError(loadError instanceof Error ? loadError.message : 'Unable to refresh maintenance costing. The displayed data is stale.');
      }
    } finally {
      if (showLoading) setLoading(false);
      else setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const period = periodType === 'all-time'
      ? initialPeriod
      : getMaintenanceCostPeriod(periodType, periodYear, periodMonth, periodHalf, from, to, twoMonthBlock);
    if (!period) {
      // Keep report state aligned with invalid date controls.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('Choose a valid date range.');
      return;
    }

    const requestKey = `${periodType}:${period.from}:${period.to}`;
    if (lastRequestedPeriodKey.current === requestKey) return;
    lastRequestedPeriodKey.current = requestKey;
    setSelectedTruckId(null);
    setTruckPage(1);
    void load(period, periodType);
  }, [from, initialPeriod, load, periodHalf, periodMonth, periodType, periodYear, to, twoMonthBlock]);

  usePageRefresh(async () => {
    const previous = appliedPeriodType === 'all-time' ? null : getPreviousMaintenanceCostPeriod(appliedPeriodType, appliedPeriod);
    const [result, comparison] = await Promise.all([
      appliedPeriodType === 'all-time' ? getAllMaintenanceCostingDashboard() : getMaintenanceCostingDashboard(appliedPeriod.from, appliedPeriod.to),
      previous ? getMaintenanceCostingDashboard(previous.from, previous.to) : Promise.resolve(null),
    ]);
    return () => {
      setData(result); setComparisonData(comparison);
      setThresholdInput(result.threshold == null ? '' : String(result.threshold));
      setLastSuccessfulRefresh(new Date()); setStale(false); setDashboardError(null);
    };
  }, {
    ready: !loading && Boolean(data) && !error,
    paused: savingThreshold || exportingXlsx || exportingPdf || refreshing || thresholdInput !== (data?.threshold == null ? '' : String(data.threshold)),
    pageKey: JSON.stringify([periodType, periodYear, periodMonth, periodHalf, from, to, twoMonthBlock]),
  });

  useEffect(() => {
    if (scheduledSnapshotsLoaded) return;
    let active = true;
    // Load the secondary report alongside the main costing report on page entry.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setScheduledSnapshotsLoading(true);
    setScheduledSnapshotsError(null);
    getScheduledFleetReports()
      .then((reports) => {
        if (!active) return;
        setScheduledCostSnapshots(reports.filter((report) => report.reportType === 'monthly-costs'));
        setScheduledSnapshotsLoaded(true);
      })
      .catch((loadError) => {
        if (active) setScheduledSnapshotsError(loadError instanceof Error ? loadError.message : 'Unable to load scheduled cost snapshots.');
      })
      .finally(() => {
        if (active) setScheduledSnapshotsLoading(false);
      });
    return () => { active = false; };
  }, [scheduledSnapshotsLoaded, scheduledSnapshotsReload]);

  const selectedTruck = data?.trucks.find((truck) => truck.vehicleId === selectedTruckId) ?? null;
  const scopedTrucks = selectedTruck ? [selectedTruck] : data?.trucks ?? [];
  const typeBreakdown = getMaintenanceCostBreakdown(scopedTrucks, 'type');
  const garageBreakdown = getMaintenanceCostBreakdown(scopedTrucks, 'garage');
  const currentCost = selectedTruck?.totalCost ?? data?.totalMaintenanceCosts ?? 0;
  const previousTruck = selectedTruck
    ? comparisonData?.trucks.find((truck) => truck.vehicleId === selectedTruck.vehicleId)
    : null;
  const previousCost = selectedTruck
    ? previousTruck?.totalCost ?? 0
    : comparisonData?.totalMaintenanceCosts ?? 0;
  const costDifference = currentCost - previousCost;
  const periodLabel = appliedPeriodType === 'all-time'
    ? 'All time'
    : `${appliedPeriod.from} to ${appliedPeriod.to}`;
  const garageOptions = useMemo(() => {
    const names = [...new Set((data?.trucks ?? []).map((truck) => truck.garageName?.trim() || 'Unassigned'))]
      .sort((left, right) => left.localeCompare(right));
    return [
      { value: '__all__', label: 'All garages' },
      ...names.map((name) => ({ value: name, label: name })),
    ];
  }, [data?.trucks]);
  const filteredTrucks = useMemo(() => {
    const query = truckSearch.trim().toLocaleLowerCase();
    const rows = (data?.trucks ?? []).filter((truck) => {
      const searchable = [
        truck.plateNumber,
        truck.make,
        truck.model,
        truck.garageName,
        truck.flagged ? 'high cost' : '',
        truck.recurringHighCost ? 'recurring candidate' : '',
        truck.isActive ? 'active' : 'inactive',
      ].filter(Boolean).join(' ').toLocaleLowerCase();
      const matchesSearch = !query || searchable.includes(query);
      const matchesGarage = truckGarageFilter === '__all__' ||
        (truck.garageName?.trim() || 'Unassigned') === truckGarageFilter;
      const matchesFlag = truckFlagFilter === 'all' ||
        (truckFlagFilter === 'high-cost' && truck.flagged) ||
        (truckFlagFilter === 'recurring' && truck.recurringHighCost) ||
        (truckFlagFilter === 'none' && !truck.flagged && !truck.recurringHighCost);
      return matchesSearch && matchesGarage && matchesFlag;
    });

    if (truckSort === 'cost-desc') rows.sort((left, right) => right.totalCost - left.totalCost);
    else if (truckSort === 'cost-asc') rows.sort((left, right) => left.totalCost - right.totalCost);
    else if (truckSort === 'plate-asc') rows.sort((left, right) => left.plateNumber.localeCompare(right.plateNumber));
    return rows;
  }, [data?.trucks, truckFlagFilter, truckGarageFilter, truckSearch, truckSort]);
  const truckTotalPages = Math.max(1, Math.ceil(filteredTrucks.length / truckPageSize));
  const currentTruckPage = Math.min(truckPage, truckTotalPages);
  const pageTrucks = filteredTrucks.slice((currentTruckPage - 1) * truckPageSize, currentTruckPage * truckPageSize);
  const recordTotalPages = Math.max(1, Math.ceil((selectedTruck?.records.length ?? 0) / recordPageSize));
  const currentRecordPage = Math.min(recordPage, recordTotalPages);
  const pageRecords = (selectedTruck?.records ?? []).slice((currentRecordPage - 1) * recordPageSize, currentRecordPage * recordPageSize);

  const saveThreshold = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = Number(thresholdInput);
    if (!Number.isFinite(parsed) || parsed <= 0 || Math.abs(parsed * 100 - Math.round(parsed * 100)) > 1e-8) {
      setError('Enter a positive threshold amount.');
      return;
    }
    setSavingThreshold(true);
    setError(null);
    setNotice(null);
    try {
      await updateMaintenanceCostThreshold(parsed);
      setNotice('High-cost threshold saved.');
      await load(appliedPeriod, appliedPeriodType);
    } catch {
      setError('Unable to save the threshold. Admin access and a positive amount are required.');
    } finally {
      setSavingThreshold(false);
    }
  };

  const exportPdf = () => {
    if (!data || stale || refreshing || appliedPeriodType === 'all-time') return;
    setError(null);
    setExportingPdf(true);
    const trucks = selectedTruck ? [selectedTruck] : data.trucks;
    const headers = ['Truck Plate', 'Make', 'Model', 'Current Garage', 'Completed Maintenance Cost', 'High-Cost Flag', 'Recurring High-Cost Candidate'];
    const rows = trucks.map((truck) => [
      truck.plateNumber,
      truck.make ?? '',
      truck.model,
      truck.garageName ?? 'Unclassified',
      formatCurrency(truck.totalCost),
      truck.flagged ? 'Yes' : 'No',
      truck.recurringHighCost ? 'Yes' : 'No',
    ]);
    const opened = printRowsAsPdf(
      `Maintenance Costing (${appliedPeriod.from} to ${appliedPeriod.to})`,
      headers,
      rows,
      () => setExportingPdf(false),
      async () => {
        try {
          await auditMaintenanceCostingPdfExport(
            appliedPeriod.from,
            appliedPeriod.to,
            selectedTruck?.vehicleId,
          );
          return true;
        } catch {
          setError('Unable to record the PDF export. No PDF was generated; please retry.');
          setExportingPdf(false);
          return false;
        }
      },
    );
    if (!opened) setExportingPdf(false);
  };

  const exportXlsx = async () => {
    if (!data || stale || refreshing || appliedPeriodType === 'all-time') return;
    setExportingXlsx(true);
    setError(null);
    try {
      const blob = await exportMaintenanceCostingXlsx(
        appliedPeriod.from,
        appliedPeriod.to,
        selectedTruck?.vehicleId,
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const truckSuffix = selectedTruck ? `-${selectedTruck.plateNumber}` : '';
      link.href = url;
      link.download = `maintenance-costing-${appliedPeriod.from}-to-${appliedPeriod.to}${truckSuffix}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('Unable to export maintenance costing. Please retry.');
    } finally {
      setExportingXlsx(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CircleDollarSign}
        title="Maintenance Costing"
        subtitle="Chief Mechanic-approved maintenance costs by period."
        action={
          <div className="flex flex-wrap items-end justify-end gap-2">
            <DatePeriodFilter
              label="Maintenance cost period"
              value={periodType}
              options={COST_PERIOD_OPTIONS}
              onChange={(value) => {
                const next = value as MaintenanceCostPeriodType | 'all-time';
                setPeriodType(next);
                if (next !== 'custom') datePeriodDefault.saveDefault({ value: next });
                else if (from && to && from <= to) datePeriodDefault.saveDefault({ value: next, from, to });
              }}
              customRange={{
                from,
                to,
                fromLabel: 'Cost period start',
                toLabel: 'Cost period end',
                onFromChange: (value) => {
                  setFrom(value);
                  if (periodType === 'custom' && value && to && value <= to) {
                    datePeriodDefault.saveDefault({ value: periodType, from: value, to });
                  }
                },
                onToChange: (value) => {
                  setTo(value);
                  if (periodType === 'custom' && from && value && from <= value) {
                    datePeriodDefault.saveDefault({ value: periodType, from, to: value });
                  }
                },
              }}
            >
              {periodType === 'monthly' && (
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                  Month
                  <input aria-label="Cost month" type="month" value={`${periodYear}-${String(periodMonth).padStart(2, '0')}`} onChange={(event) => {
                    const [year, month] = event.target.value.split('-').map(Number);
                    if (year && month) { setPeriodYear(year); setPeriodMonth(month); }
                  }} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                </label>
              )}
              {periodType === 'semiannual' && (
                <>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    Half-year
                    <select aria-label="Cost half-year" value={periodHalf} onChange={(event) => setPeriodHalf(event.target.value as MaintenanceCostHalf)} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]">
                      <option value="first">First half (Jan–Jun)</option>
                      <option value="second">Second half (Jul–Dec)</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    Year
                    <input aria-label="Cost year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                  </label>
                </>
              )}
              {periodType === 'bimonthly' && (
                <>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    Two-month period
                    <select aria-label="Cost two-month period" value={twoMonthBlock} onChange={(event) => setTwoMonthBlock(Number(event.target.value))} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]">
                      <option value={1}>Jan–Feb</option><option value={2}>Mar–Apr</option><option value={3}>May–Jun</option>
                      <option value={4}>Jul–Aug</option><option value={5}>Sep–Oct</option><option value={6}>Nov–Dec</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                    Year
                    <input aria-label="Cost year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                  </label>
                </>
              )}
              {periodType === 'annual' && (
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                  Year
                  <input aria-label="Cost year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                </label>
              )}
            </DatePeriodFilter>
            <ExportButton
              open={isExportMenuOpen}
              onDismiss={() => setIsExportMenuOpen(false)}
              disabled={!data || loading || refreshing || stale || exportingXlsx || exportingPdf || appliedPeriodType === 'all-time'}
              onToggle={(event) => {
                event.stopPropagation();
                setIsExportMenuOpen((current) => !current);
              }}
              onPdf={() => {
                setIsExportMenuOpen(false);
                exportPdf();
              }}
              onExcel={() => {
                setIsExportMenuOpen(false);
                void exportXlsx();
              }}
            />
          </div>
        }
      />
      {(exportingPdf || exportingXlsx) && <div className="flex flex-wrap gap-2">
        {exportingPdf && <span role="status" className="text-sm text-[var(--color-text-secondary)]">Authorizing PDF export…</span>}
        {exportingXlsx && <span role="status" className="text-sm text-[var(--color-text-secondary)]">Preparing Excel export…</span>}
      </div>}

      {isAdmin && (
        <form onSubmit={saveThreshold} className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
          <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">
            High-cost threshold (PHP)
            <input
              aria-label="High-cost threshold in Philippine pesos"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={thresholdInput}
              onChange={(event) => setThresholdInput(event.target.value)}
              placeholder="Enter threshold"
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
            />
          </label>
          <button disabled={savingThreshold} type="submit" className="rounded-lg bg-[#070b45] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {savingThreshold ? 'Saving…' : 'Save Threshold'}
          </button>
          <p className="text-xs text-[var(--color-text-secondary)]">Only Admin can change this threshold. Current: {data?.threshold == null ? 'Not configured' : formatCurrency(data.threshold)}.</p>
        </form>
      )}

      {dashboardError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{dashboardError}</span>
          <button
            type="button"
            onClick={() => void load(appliedPeriod, appliedPeriodType, false)}
            disabled={refreshing}
            className="rounded-md border border-red-400 px-3 py-1.5 font-semibold disabled:opacity-50"
          >
            {refreshing ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}
      {error && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

      {loading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading maintenance costs…</p>}
      {data && lastSuccessfulRefresh && (
        <section aria-label="Applied report context" className="space-y-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
          <p>
            Period: {periodLabel}
            {' · '}
            {comparisonData && <>Comparison: {comparisonData.period.from} to {comparisonData.period.to}</>}
            {' · '}
            Scope: {selectedTruck ? selectedTruck.plateNumber : 'All trucks'}
          </p>
          <p>Garage groups use each truck’s current assignment, not its historical assignment at completion.</p>
          <p>
            {stale ? 'Stale data. ' : ''}
            Last successful refresh: {formatRefreshTime(lastSuccessfulRefresh)} (Manila time).
            {stale && ' Exports are disabled until refresh succeeds.'}
          </p>
        </section>
      )}

      {!loading && data && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard size="compact" label="Total Maintenance Costs" value={formatCurrency(data.totalMaintenanceCosts)} icon={<CircleDollarSign size={20} />} hint={periodLabel} />
            <KpiCard size="compact" label="Most Costly Truck" value={data.mostCostlyTruck?.plateNumber ?? 'No completed costs'} icon={<AlertTriangle size={20} />} hint={data.mostCostlyTruck ? formatCurrency(data.mostCostlyTruck.totalCost) : undefined} />
            <KpiCard size="compact" label="Average Cost per Active Truck" value={formatCurrency(data.averageCostPerTruck)} icon={<CalendarDays size={20} />} />
            <KpiCard size="compact" label="Total Active Trucks" value={String(data.totalActiveTrucks)} icon={<Truck size={20} />} hint={`${data.trucksWithCosts} with completed costs in this period`} />
          </div>

          {appliedPeriodType === 'all-time' ? (
            <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">Period Comparison</h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Comparison is unavailable for the all-time view. Select a bounded period to compare it with the previous equivalent period.</p>
            </section>
          ) : <section className="grid gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 md:grid-cols-3">
            <div className="md:col-span-3">
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">Period Comparison</h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                {appliedPeriod.from} to {appliedPeriod.to} compared with {comparisonData?.period.from} to {comparisonData?.period.to}
                {selectedTruck ? ` for ${selectedTruck.plateNumber}` : ' for the fleet'}.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-[var(--color-text-secondary)]">Selected period</p>
              <p className="mt-1 text-lg font-bold text-[var(--color-text-primary)]">{formatCurrency(currentCost)}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-[var(--color-text-secondary)]">Previous equivalent period</p>
              <p className="mt-1 text-lg font-bold text-[var(--color-text-primary)]">{formatCurrency(previousCost)}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-[var(--color-text-secondary)]">
                {costDifference > 0 ? 'Increase' : costDifference < 0 ? 'Decrease' : 'No change'}
              </p>
              <p className="mt-1 text-lg font-bold text-[var(--color-text-primary)]">
                {formatCurrency(Math.abs(costDifference))}
                {previousCost > 0 && <span className="ml-2 text-sm font-medium">({(Math.abs(costDifference / previousCost) * 100).toFixed(1)}%)</span>}
              </p>
            </div>
          </section>}

          <div className="grid gap-4 xl:grid-cols-2">
            <CostBreakdownTable title="Cost by Maintenance Type" rows={typeBreakdown} />
            <CostBreakdownTable title="Cost by Current Garage Assignment" rows={garageBreakdown} />
          </div>

          {data.threshold == null && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">High-cost flags are inactive until Admin configures a positive threshold.</p>
          )}

          <section className="space-y-4" aria-labelledby="maintenance-costs-by-truck-title">
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-5 py-4">
              <h2 id="maintenance-costs-by-truck-title" className="text-base font-bold text-[var(--color-text-primary)]">Maintenance Costs by Truck</h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Only completed records approved by the Chief Mechanic are included.</p>
            </div>
            <TableToolbar
              search={
                <SearchInput
                  value={truckSearch}
                  onChange={(event) => {
                    setTruckSearch(event.target.value);
                    setTruckPage(1);
                  }}
                  placeholder="Search plate, make, model, or garage..."
                />
              }
              actions={
                <FilterDropdown
                  open={truckFilterOpen}
                  onToggle={() => setTruckFilterOpen((open) => !open)}
                  statuses={[]}
                  selectedStatuses={[]}
                  onStatusChange={() => {}}
                  dateFrom=""
                  dateTo=""
                  onDateFromChange={() => {}}
                  onDateToChange={() => {}}
                  onClear={() => {
                    setTruckGarageFilter('__all__');
                    setTruckFlagFilter('all');
                    setTruckSort('default');
                    setTruckPage(1);
                    setTruckFilterOpen(false);
                  }}
                  showStatuses={false}
                  showDateRange={false}
                  activeCount={(truckGarageFilter !== '__all__' ? 1 : 0) + (truckFlagFilter !== 'all' ? 1 : 0) + (truckSort !== 'default' ? 1 : 0)}
                >
                  <label className="block text-sm font-semibold text-[#141827]">
                    Sort by
                    <SortSelect className="mt-2 w-full" value={truckSort} onChange={(value) => { setTruckSort(value); setTruckPage(1); }} options={TRUCK_SORT_OPTIONS} />
                  </label>
                  <label className="mt-4 block text-sm font-semibold text-[#141827]">
                    Garage
                    <SortSelect className="mt-2 w-full" value={truckGarageFilter} onChange={(value) => { setTruckGarageFilter(value); setTruckPage(1); }} options={garageOptions} />
                  </label>
                  <label className="mt-4 block text-sm font-semibold text-[#141827]">
                    Management flag
                    <SortSelect className="mt-2 w-full" value={truckFlagFilter} onChange={(value) => { setTruckFlagFilter(value); setTruckPage(1); }} options={TRUCK_FLAG_OPTIONS} />
                  </label>
                </FilterDropdown>
              }
            />
            <DataTable
              data={pageTrucks}
              getRowKey={(truck) => truck.vehicleId}
              getRowClassName={(truck) => truck.flagged || truck.recurringHighCost ? 'bg-amber-50/70' : ''}
              minWidth="900px"
              emptyMessage={data.trucks.length === 0 ? 'No vehicles found.' : 'No trucks match your search and filters.'}
              columns={[
                {
                  key: 'plateNumber',
                  header: 'Truck Plate',
                  width: '14%',
                  render: (truck) => <>
                    <button type="button" onClick={() => { setSelectedTruckId(truck.vehicleId); setRecordPage(1); }} className="font-bold text-[var(--color-brand-primary)] underline-offset-2 hover:underline">{truck.plateNumber}</button>
                    {!truck.isActive && <span className="ml-2 text-xs text-[var(--color-text-secondary)]">Inactive</span>}
                  </>,
                },
                { key: 'makeModel', header: 'Make / Model', width: '28%', render: (truck) => <span className="text-[var(--color-text-primary)]">{[truck.make, truck.model].filter(Boolean).join(' ') || '—'}</span> },
                { key: 'garage', header: 'Garage', width: '16%', render: (truck) => <span className="text-[var(--color-text-primary)]">{truck.garageName ?? '—'}</span> },
                { key: 'completedCost', header: 'Completed Cost', width: '18%', render: (truck) => <span className="font-semibold text-[var(--color-text-primary)]">{formatCurrency(truck.totalCost)}</span> },
                {
                  key: 'managementFlag',
                  header: 'Management Flag',
                  width: '24%',
                  render: (truck) => <div className="flex flex-wrap gap-1.5">
                    {truck.flagged && <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">High cost</span>}
                    {truck.recurringHighCost && <span className="inline-flex rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-900">Recurring candidate</span>}
                    {!truck.flagged && !truck.recurringHighCost && <span className="text-[var(--color-text-secondary)]">—</span>}
                  </div>,
                },
              ]}
            />
            {filteredTrucks.length > 0 && <div className="rounded-b-xl border-x border-b border-[var(--color-border)] bg-[var(--color-card-bg)] px-5">
              <Pagination page={currentTruckPage} totalPages={truckTotalPages} totalItems={filteredTrucks.length} pageSize={truckPageSize} onPageChange={setTruckPage} onPageSizeChange={(size) => { setTruckPageSize(size); setTruckPage(1); }} />
            </div>}
          </section>

          {selectedTruck && (
            <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-divider)] px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-[var(--color-text-primary)]">Completed Maintenance — {selectedTruck.plateNumber}</h2>
                  <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{formatCurrency(selectedTruck.totalCost)} during the selected period</p>
                </div>
                <button type="button" onClick={() => { setSelectedTruckId(null); setRecordPage(1); }} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm font-semibold">Close</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] text-left text-sm">
                  <thead className="bg-[var(--color-input-bg)] text-xs uppercase text-[var(--color-text-secondary)]"><tr><th className="px-5 py-3">Completed</th><th className="px-5 py-3">Work Order</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Mechanic</th><th className="px-5 py-3">Cost</th></tr></thead>
                  <tbody>
                    {pageRecords.map((record) => (
                      <tr key={record.id} className="border-t border-[var(--color-divider)]">
                        <td className="px-5 py-3">{new Date(record.completedAt).toLocaleDateString('en-PH')}</td>
                        <td className="px-5 py-3">{record.workOrderNumber}</td>
                        <td className="px-5 py-3">{record.type}</td>
                        <td className="px-5 py-3">{record.mechanicName}</td>
                        <td className="px-5 py-3 font-semibold">{formatCurrency(record.totalCost)}</td>
                      </tr>
                    ))}
                    {selectedTruck.records.length === 0 && <tr><td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-secondary)]">No completed maintenance in this period.</td></tr>}
                  </tbody>
                </table>
              </div>
              {recordTotalPages > 1 && <div className="border-t border-[var(--color-divider)] px-5">
                <Pagination page={currentRecordPage} totalPages={recordTotalPages} totalItems={selectedTruck.records.length} pageSize={recordPageSize} onPageChange={setRecordPage} onPageSizeChange={(size) => { setRecordPageSize(size); setRecordPage(1); }} />
              </div>}
            </section>
          )}
        </>
      )}

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="scheduled-cost-snapshots-title">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 id="scheduled-cost-snapshots-title" className="text-base font-bold text-[var(--color-text-primary)]">Scheduled cost snapshots</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Monthly fleet cost summaries.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {scheduledSnapshotsError ? 'Unavailable' : scheduledSnapshotsLoaded ? `${scheduledCostSnapshots.length} saved` : 'Loading…'}
            </span>
            <button
              type="button"
              aria-expanded={scheduledSnapshotsOpen}
              aria-controls="scheduled-cost-snapshots-content"
              onClick={() => setScheduledSnapshotsOpen((open) => !open)}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]"
            >
              {scheduledSnapshotsOpen ? 'Hide snapshots' : 'View snapshots'}
            </button>
          </div>
        </div>
        {scheduledSnapshotsOpen && (
          <div id="scheduled-cost-snapshots-content" className="space-y-3 border-t border-[var(--color-divider)] px-5 py-3">
            {scheduledSnapshotsLoading && <p role="status" className="py-3 text-sm text-[var(--color-text-secondary)]">Loading scheduled cost snapshots…</p>}
            {scheduledSnapshotsError && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <span>{scheduledSnapshotsError}</span>
                <button type="button" onClick={() => { setScheduledSnapshotsLoaded(false); setScheduledSnapshotsReload((value) => value + 1); }} className="rounded-md border border-red-400 px-3 py-1.5 font-semibold">Retry</button>
              </div>
            )}
            {scheduledSnapshotsLoaded && scheduledCostSnapshots.length === 0 && <p className="py-3 text-sm text-[var(--color-text-secondary)]">No monthly cost snapshots have been generated yet.</p>}
            {scheduledCostSnapshots.map((snapshot) => {
              const snapshotData = snapshot.data;
              return (
                <article key={snapshot.id} className="border-t border-[var(--color-divider)] py-4 first:border-t-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-[var(--color-text-primary)]">Period {snapshot.periodKey}</h3>
                    <span className="text-sm text-[var(--color-text-secondary)]">Generated {new Date(snapshot.generatedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                  <dl className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Maintenance parts</dt><dd className="mt-1 font-bold">{formatSnapshotCurrency(snapshotData.maintenancePartsCost)}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Maintenance labor</dt><dd className="mt-1 font-bold">{formatSnapshotCurrency(snapshotData.maintenanceLaborCost)}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Fuel</dt><dd className="mt-1 font-bold">{formatSnapshotCurrency(snapshotData.fuelTotalCost)}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Total maintenance</dt><dd className="mt-1 font-bold">{formatSnapshotCurrency(snapshotData.maintenanceTotalCost)}</dd></div>
                  </dl>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
