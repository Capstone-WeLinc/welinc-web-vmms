import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Droplet, PhilippinePeso, TrendingUp, Truck } from "lucide-react";
import { ChartTooltip, DataTable, DatePeriodFilter, ExportButton, KpiCard, PlateText } from "../../components/ui";
import FleetWideFuelReport from "../FuelManagement/components/FleetWideFuelReport";
import FuelCostSummary from "../FuelManagement/components/FuelCostSummary";
import {
  getFuelReport,
  recordFuelReportExport,
  type FuelReport,
  type FuelReportExportFilters,
  type FuelReportExportView,
} from "../../lib/api/fuelService";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { exportRowsAsXlsx } from "../../lib/utils/excelExport";
import { exportRowsToCsv, printRowsAsPdf } from "../../lib/utils/frontendExport";
import {
  excludeVoidedFuelFillUps,
  formatFuelEntryDate,
  summarizeFuelEfficiency,
} from "../FuelManagement/fuelReportData";
import {
  getManilaDateKey,
  getManilaReportDateRange,
  isValidTimeFilter,
} from "../../lib/utils/reportDateRange";
import { timeFilterOptions, type TimeFilterValue } from "../../lib/utils/timeFilters";
import { useAuthStore } from "../../store/authStore";
import { useDatePeriodDefault } from "../../lib/utils/datePeriodDefaults";
import type { FuelReportExportActions, RegisterFuelReportExportActions } from "./fuelReportExport";

type FuelReportTab = "fleet-wide" | "per-vehicle" | "anomaly-log";

const anomalyExportHeaders = ["Vehicle", "Fill-up Date", "Station", "Detected At", "Efficiency km/L", "Rolling Average km/L", "Drop from Average %", "Age escalation", "Status", "Note"];

const formatCurrency = (value: number) => new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

const fuelAnomalyDropPercent = (efficiency: number, rollingAverage: number) =>
  rollingAverage > 0
    ? Math.max(0, ((rollingAverage - efficiency) / rollingAverage) * 100)
    : 0;

const getFuelAnomalyEscalation = (severity: string, status: string) => {
  if (status === "RESOLVED") return null;

  switch (severity) {
    case "OPEN": return { label: "New", timing: "Under 1 day", styles: "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]" };
    case "DUE": return { label: "Due", timing: "1+ day", styles: "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]" };
    case "ESCALATED": return { label: "Escalated", timing: "3+ days", styles: "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]" };
    case "CRITICAL": return { label: "Critical", timing: "7+ days", styles: "bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]" };
    default: return { label: "Unknown", timing: "Age unavailable", styles: "bg-[var(--color-card-bg-hover)] text-[var(--color-text-secondary)]" };
  }
};

export default function FuelReports({ onHeaderActionsChange }: { onHeaderActionsChange: (actions: ReactNode | null) => void }) {
  const currentUser = useAuthStore((state) => state.currentUser);
  const datePeriodDefault = useDatePeriodDefault(
    `vmms-date-period:${currentUser?.id ?? currentUser?.email ?? "guest"}:fuel-reports`,
    timeFilterOptions.map((option) => option.value),
  );
  const saveDatePeriodDefault = datePeriodDefault.saveDefault;
  const [timeFilter, setTimeFilter] = useState<TimeFilterValue>(
    () => (datePeriodDefault.savedDefault?.value as TimeFilterValue | undefined) ?? "all",
  );
  const [customDateFrom, setCustomDateFrom] = useState(() => datePeriodDefault.savedDefault?.from ?? "");
  const [customDateTo, setCustomDateTo] = useState(() => datePeriodDefault.savedDefault?.to ?? "");
  const [fuelReport, setFuelReport] = useState<FuelReport | null>(null);
  const [fuelLoading, setFuelLoading] = useState(true);
  const [fuelError, setFuelError] = useState<string | null>(null);
  const [fuelRefreshError, setFuelRefreshError] = useState<string | null>(null);
  const [fuelReportReload, setFuelReportReload] = useState(0);
  const silentReportReloadRef = useRef(false);
  const [fuelExportError, setFuelExportError] = useState<string | null>(null);
  const [fuelExporting, setFuelExporting] = useState(false);
  const [fuelReportTab, setFuelReportTab] = useState<FuelReportTab>("fleet-wide");
  const [fuelExportActions, setFuelExportActions] = useState<FuelReportExportActions | null>(null);
  const [isFuelExportMenuOpen, setIsFuelExportMenuOpen] = useState(false);
  const registerFuelExportActions = useCallback<RegisterFuelReportExportActions>((actions) => {
    setFuelExportActions(actions);
  }, []);

  const selectedDateRange = useMemo(
    () => getManilaReportDateRange(timeFilter, customDateFrom, customDateTo),
    [customDateFrom, customDateTo, timeFilter],
  );
  const invalidCustomPeriod = !isValidTimeFilter(timeFilter, customDateFrom, customDateTo);

  const refreshReport = useCallback(() => {
    silentReportReloadRef.current = Boolean(fuelReport);
    setFuelReportReload((value) => value + 1);
  }, [fuelReport]);
  usePageRefresh(async () => {
    const result = await getFuelReport(selectedDateRange?.from, selectedDateRange?.to);
    return () => { setFuelReport(result); setFuelRefreshError(null); };
  }, {
    ready: !fuelLoading && Boolean(fuelReport) && !invalidCustomPeriod,
    paused: fuelExporting,
    pageKey: JSON.stringify([selectedDateRange, fuelReportReload]),
  });

  useEffect(() => {
    let active = true;
    const background = silentReportReloadRef.current;
    silentReportReloadRef.current = false;
    if (invalidCustomPeriod) {
      // Invalid URL periods must clear stale report data and surface validation.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFuelReport(null);
      setFuelError("Choose a valid date range to load fuel reports.");
      setFuelExportError(null);
      setFuelLoading(false);
      return () => { active = false; };
    }
    if (!background) {
      setFuelLoading(true);
      setFuelReport(null);
      setFuelError(null);
      setFuelRefreshError(null);
      setFuelExportError(null);
    }
    getFuelReport(selectedDateRange?.from, selectedDateRange?.to)
      .then((result) => {
        if (active) {
          setFuelReport(result);
          setFuelError(null);
          setFuelRefreshError(null);
        }
      })
      .catch((error) => {
        if (active) {
          const message = error instanceof Error ? error.message : "Unable to load fuel reports.";
          if (background) setFuelRefreshError(message);
          else setFuelError(message);
        }
      })
      .finally(() => { if (active) setFuelLoading(false); });
    return () => { active = false; };
  }, [fuelReportReload, invalidCustomPeriod, selectedDateRange]);

  const fuelAnomalies = useMemo(() => fuelReport?.anomalies ?? [], [fuelReport]);
  const filteredFuelFillUps = useMemo(
    () => excludeVoidedFuelFillUps(fuelReport?.entries ?? []),
    [fuelReport],
  );
  const monthlyFuelSpend = useMemo(() => {
    const months = new Map<string, { month: string; liters: number; cost: number; fillUps: number }>();
    for (const entry of filteredFuelFillUps) {
      const dateKey = getManilaDateKey(entry.date);
      if (!dateKey) continue;
      const monthKey = dateKey.slice(0, 7);
      const month = months.get(monthKey) ?? { month: monthKey, liters: 0, cost: 0, fillUps: 0 };
      month.liters += entry.liters;
      month.cost += entry.totalCost;
      month.fillUps += 1;
      months.set(monthKey, month);
    }
    return [...months.values()].sort((left, right) => left.month.localeCompare(right.month));
  }, [filteredFuelFillUps]);
  const monthlyFuelSpendMax = Math.max(1, ...monthlyFuelSpend.map((month) => month.cost));
  const fuelReportPeriodLabel = timeFilter === "custom"
    ? `${customDateFrom || "..."} - ${customDateTo || "..."}`
    : timeFilterOptions.find((option) => option.value === timeFilter)?.label ?? "All Time";
  const fuelReportSummary = useMemo(() => {
    const efficiency = summarizeFuelEfficiency(filteredFuelFillUps);
    return {
      fillUps: filteredFuelFillUps.length,
      liters: filteredFuelFillUps.reduce((total, entry) => total + entry.liters, 0),
      cost: filteredFuelFillUps.reduce((total, entry) => total + entry.totalCost, 0),
      anomalies: fuelAnomalies.length,
      openAnomalies: fuelAnomalies.filter((anomaly) => anomaly.status === "OPEN").length,
      resolvedAnomalies: fuelAnomalies.filter((anomaly) => anomaly.status === "RESOLVED").length,
      ...efficiency,
    };
  }, [filteredFuelFillUps, fuelAnomalies]);
  const fuelReportUnavailable = fuelLoading || !fuelReport || invalidCustomPeriod;

  const exportFuelReport = useCallback(async (
    format: "csv" | "excel" | "pdf" | "print",
    view: FuelReportExportView,
    filters: FuelReportExportFilters = {},
  ) => {
    if (!fuelReport || fuelLoading || fuelError || fuelRefreshError || invalidCustomPeriod || fuelExporting) return false;
    setFuelExportError(null);
    setFuelExporting(true);
    try {
      await recordFuelReportExport({
        format,
        from: selectedDateRange?.from ?? fuelReport.reportPeriod.from ?? undefined,
        to: selectedDateRange?.to ?? fuelReport.reportPeriod.to ?? undefined,
        view,
        filters: { periodPreset: timeFilter.toUpperCase(), ...filters },
      });
      return true;
    } catch (error) {
      setFuelExportError(error instanceof Error ? error.message : "Unable to authorize the fuel report export.");
      return false;
    } finally {
      setFuelExporting(false);
    }
  }, [fuelError, fuelExporting, fuelLoading, fuelRefreshError, fuelReport, invalidCustomPeriod, selectedDateRange, timeFilter]);
  const authorizeFleetWideExport = useCallback(
    (format: "csv" | "excel" | "pdf" | "print", filters: FuelReportExportFilters) => exportFuelReport(format, "FLEET_WIDE", filters),
    [exportFuelReport],
  );
  const authorizePerVehicleExport = useCallback(
    (format: "csv" | "excel" | "pdf" | "print", filters: FuelReportExportFilters) => exportFuelReport(format, "PER_VEHICLE", filters),
    [exportFuelReport],
  );

  const anomalyExportRows = useMemo(() => fuelAnomalies.map((item) => [
    item.vehicle.plateNumber,
    formatFuelEntryDate(item.fillUp.entryDate ?? item.fillUp.date),
    item.fillUp.station.name,
    new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt)),
    item.efficiency,
    item.rollingAverage,
    fuelAnomalyDropPercent(item.efficiency, item.rollingAverage).toFixed(1),
    getFuelAnomalyEscalation(item.severity, item.status)?.label ?? "—",
    item.status === "RESOLVED" ? "Resolved" : "Open",
    item.note ?? "No note",
  ]), [fuelAnomalies]);
  const anomalyExportActions = useMemo<FuelReportExportActions>(() => ({
    disabled: fuelReportUnavailable || fuelExporting || !anomalyExportRows.length,
    onPdf: () => printRowsAsPdf("Fuel Anomaly Log", anomalyExportHeaders, anomalyExportRows, undefined, () => exportFuelReport("pdf", "ANOMALY_LOG")),
    onExcel: async () => {
      if (await exportFuelReport("excel", "ANOMALY_LOG")) {
        exportRowsAsXlsx(`fuel-anomalies-${getManilaDateKey(new Date())}.xlsx`, "Fuel Anomalies", [anomalyExportHeaders, ...anomalyExportRows]);
      }
    },
    onCsv: async () => {
      if (await exportFuelReport("csv", "ANOMALY_LOG")) {
        exportRowsToCsv("fuel-anomalies.csv", anomalyExportHeaders, anomalyExportRows);
      }
    },
  }), [anomalyExportRows, exportFuelReport, fuelExporting, fuelReportUnavailable]);
  const activeFuelExportActions = fuelReportTab === "anomaly-log" ? anomalyExportActions : fuelExportActions;
  const headerActions = useMemo(() => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <DatePeriodFilter
        label="Report period"
        value={timeFilter}
        onChange={(value: string) => {
          const next = value as TimeFilterValue;
          setTimeFilter(next);
          if (next !== "custom") saveDatePeriodDefault({ value: next });
          else if (customDateFrom && customDateTo && customDateFrom <= customDateTo) {
            saveDatePeriodDefault({ value: next, from: customDateFrom, to: customDateTo });
          }
        }}
        options={timeFilterOptions}
        customRange={{
          from: customDateFrom,
          to: customDateTo,
          fromLabel: "Fuel report custom date from",
          toLabel: "Fuel report custom date to",
          onFromChange: (value) => {
            setCustomDateFrom(value);
            if (timeFilter === "custom" && value && customDateTo && value <= customDateTo) {
              saveDatePeriodDefault({ value: timeFilter, from: value, to: customDateTo });
            }
          },
          onToChange: (value) => {
            setCustomDateTo(value);
            if (timeFilter === "custom" && customDateFrom && value && customDateFrom <= value) {
              saveDatePeriodDefault({ value: timeFilter, from: customDateFrom, to: value });
            }
          },
        }}
      />
      <ExportButton
        disabled={!activeFuelExportActions || activeFuelExportActions.disabled || fuelExporting}
        open={isFuelExportMenuOpen}
        onDismiss={() => setIsFuelExportMenuOpen(false)}
        onToggle={(event) => {
          event.stopPropagation();
          setIsFuelExportMenuOpen((current) => !current);
        }}
        onPdf={() => activeFuelExportActions?.onPdf()}
        onExcel={() => activeFuelExportActions?.onExcel()}
        onCsv={() => activeFuelExportActions?.onCsv()}
      />
    </div>
  ), [activeFuelExportActions, customDateFrom, customDateTo, fuelExporting, isFuelExportMenuOpen, saveDatePeriodDefault, timeFilter]);
  useEffect(() => {
    onHeaderActionsChange(headerActions);
  }, [headerActions, onHeaderActionsChange]);

  return (
    <div className="min-w-0 max-w-full space-y-6 overflow-x-clip pt-6">
      {invalidCustomPeriod && (
        <p role="alert" className="rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] px-4 py-3 text-body text-[var(--color-brand-warning)]">
          Choose a valid custom date range. Both dates are required, and the start must not be after the end.
        </p>
      )}
      {fuelLoading && <p role="status" className="rounded-lg border border-[var(--color-border)] p-4 text-body text-[var(--color-text-secondary)]">Loading fuel reports for {fuelReportPeriodLabel}…</p>}
      {fuelError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-4 text-body text-[var(--color-brand-danger)]">
          <span>{fuelError}</span>
          <button type="button" onClick={refreshReport} disabled={fuelLoading} className="rounded-md border border-[var(--color-brand-danger)] px-3 py-1.5 font-semibold disabled:opacity-50">Retry</button>
        </div>
      )}
      {fuelRefreshError && fuelReport && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-4 text-body text-[var(--color-brand-warning)]">
          <span>Could not refresh the fuel report. The last loaded report is still shown. {fuelRefreshError}</span>
          <button type="button" onClick={refreshReport} className="rounded-md border border-[var(--color-brand-warning)] px-3 py-1.5 font-semibold">Retry</button>
        </div>
      )}
      {fuelExporting && <p role="status" className="text-body text-[var(--color-text-secondary)]">Authorizing fuel report export…</p>}
      {fuelExportError && <p role="alert" className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-4 text-body text-[var(--color-brand-danger)]">{fuelExportError}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        <KpiCard size="compact" label="Fill-ups" value={fuelLoading && !fuelReport ? "Loading…" : fuelError && !fuelReport ? "Unavailable" : fuelReportSummary.fillUps} icon={<Droplet size={20} />} color="var(--color-brand-primary)" hint={fuelReportPeriodLabel} />
        <KpiCard size="compact" label="Fuel volume" value={fuelLoading && !fuelReport ? "Loading…" : fuelError && !fuelReport ? "Unavailable" : `${fuelReportSummary.liters.toLocaleString()} L`} icon={<Truck size={20} />} color="var(--color-brand-success)" hint="Selected report period" />
        <KpiCard size="compact" label="Fuel cost" value={fuelLoading && !fuelReport ? "Loading…" : fuelError && !fuelReport ? "Unavailable" : formatCurrency(fuelReportSummary.cost)} icon={<PhilippinePeso size={20} />} color="var(--color-brand-warning)" hint="Selected report period" />
        <KpiCard size="compact" label="Average efficiency" value={fuelLoading && !fuelReport ? "Loading…" : fuelError && !fuelReport ? "Unavailable" : fuelReportSummary.averageEfficiency === null ? "Insufficient data" : `${fuelReportSummary.averageEfficiency.toFixed(1)} km/L`} icon={<TrendingUp size={20} />} color="var(--color-brand-success)" hint={`${fuelReportSummary.validCycleCount} full-tank cycles`} />
        <KpiCard size="compact" label="Anomalies" value={fuelLoading && !fuelReport ? "Loading…" : fuelError && !fuelReport ? "Unavailable" : fuelReportSummary.anomalies} icon={<Droplet size={20} />} color="var(--color-brand-warning)" hint={`${fuelReportSummary.openAnomalies} open · ${fuelReportSummary.resolvedAnomalies} resolved`} />
      </div>

      {!fuelLoading && !fuelError && monthlyFuelSpend.length > 0 && (
        <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5" aria-labelledby="fuel-monthly-spend-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="fuel-monthly-spend-title" className="text-group font-bold text-[var(--color-text-primary)]">Monthly fuel spend</h2>
              <p className="mt-1 text-body text-[var(--color-text-secondary)]">Compare spend and volume for the selected report period.</p>
            </div>
            <span className="text-caption text-[var(--color-text-secondary)]">Highest month: {formatCurrency(monthlyFuelSpendMax)}</span>
          </div>
          <div className="space-y-3" role="list" aria-label="Monthly fuel spending">
            {monthlyFuelSpend.map((month) => (
              <div key={month.month} role="listitem" className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 text-body">
                <span className="font-medium text-[var(--color-text-secondary)]">
                  {new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", year: "numeric" }).format(new Date(`${month.month}-01T00:00:00.000Z`))}
                </span>
                <ChartTooltip
                  title={new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "long", year: "numeric" }).format(new Date(`${month.month}-01T00:00:00.000Z`))}
                  value={formatCurrency(month.cost)}
                  badge={month.cost === monthlyFuelSpendMax && month.cost > 0 ? "Period peak" : undefined}
                  metrics={[
                    { label: "Fill-ups", value: month.fillUps.toLocaleString() },
                    { label: "Fuel volume", value: `${Math.round(month.liters).toLocaleString()} L` },
                  ]}
                  detail="Fuel spend for this month in the selected report period."
                  indicatorColor="var(--color-brand-primary)"
                  comparison={{
                    label: "Share of highest month",
                    percent: monthlyFuelSpendMax > 0 ? (month.cost / monthlyFuelSpendMax) * 100 : 0,
                  }}
                  className="block h-3 min-w-0"
                >
                  <div aria-hidden="true" className="h-full w-full overflow-hidden rounded-full bg-[var(--color-card-bg-hover)]">
                    <div className="h-full rounded-full bg-[var(--color-brand-primary)]" style={{ width: `${Math.max(2, (month.cost / monthlyFuelSpendMax) * 100)}%` }} />
                  </div>
                </ChartTooltip>
                <span className="min-w-28 text-right font-semibold tabular-nums text-[var(--color-text-primary)]">{formatCurrency(month.cost)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {fuelReport && !fuelReport.entries.length && !fuelReport.anomalies.length && <p role="status" className="rounded-lg border border-[var(--color-border)] p-4 text-body text-[var(--color-text-secondary)]">No fuel entries or anomalies were found for {fuelReportPeriodLabel}.</p>}

      <section className="min-w-0 space-y-6" aria-label="Fuel report details">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-body text-[var(--color-text-secondary)]">Fuel cost and anomaly reporting for the selected period: {fuelReportPeriodLabel}.</p>
          <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1" role="group" aria-label="Fuel reports">
            {([
              ["fleet-wide", "Fleet-wide cost"],
              ["per-vehicle", "Per-vehicle summary"],
              ["anomaly-log", "Anomaly logs"],
            ] as const).map(([tab, label]) => (
              <button key={tab} type="button" aria-pressed={fuelReportTab === tab} onClick={() => { if (fuelReportTab !== tab) { setFuelExportActions(null); setFuelReportTab(tab); setIsFuelExportMenuOpen(false); } }} className={`inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-lg border px-3 text-body font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2 ${fuelReportTab === tab ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white" : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg)] hover:text-[var(--color-text-primary)]"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-[15.625rem] min-w-0 pt-2">
          {fuelReportTab === "fleet-wide" && (
            <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="fleet-wide-fuel-costs-title">
              <div className="border-b border-[var(--color-divider)] px-5 py-4">
                <h3 id="fleet-wide-fuel-costs-title" className="text-group font-bold text-[var(--color-text-primary)]">Fleet-wide fuel costs</h3>
              </div>
              <div className="px-5 pb-5 pt-4">
                <FleetWideFuelReport fillUps={filteredFuelFillUps} loading={fuelLoading} exportDisabled={fuelReportUnavailable || fuelExporting} onExport={authorizeFleetWideExport} onExportActionsChange={registerFuelExportActions} />
              </div>
            </section>
          )}
          {fuelReportTab === "per-vehicle" && (
            <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="fuel-cost-by-vehicle-title">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-5 py-4">
                <h3 id="fuel-cost-by-vehicle-title" className="text-group font-bold text-[var(--color-text-primary)]">Fuel cost by vehicle</h3>
                <div className="rounded bg-[var(--color-card-bg-hover)] px-2 py-0.5 font-sans tabular-nums text-caption text-[var(--color-text-secondary)]">{fuelReportPeriodLabel}</div>
              </div>
              <div className="px-5 pb-5 pt-4">
                <FuelCostSummary fillUps={filteredFuelFillUps} loading={fuelLoading} exportDisabled={fuelReportUnavailable || fuelExporting} onExport={authorizePerVehicleExport} onExportActionsChange={registerFuelExportActions} />
              </div>
            </section>
          )}
          {fuelReportTab === "anomaly-log" && (
            <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="fuel-anomaly-log-title">
              <div className="border-b border-[var(--color-divider)] px-5 py-4">
                <h3 id="fuel-anomaly-log-title" className="text-group font-bold text-[var(--color-text-primary)]">Fuel anomaly log</h3>
              </div>
              <div className="w-full min-w-0 max-w-full overflow-hidden px-5 pb-5 pt-4">
              <DataTable
                data={fuelAnomalies}
                loading={fuelLoading}
                getRowKey={(item) => item.id}
                minWidth="1280px"
                containerClassName="rounded-xl border border-transparent bg-[var(--color-card-bg)] shadow-card"
                emptyMessage={fuelReportUnavailable ? "Fuel anomaly data is unavailable for this period." : "No anomaly history for this period."}
                columns={[
                  { key: "vehicle", header: "Vehicle", width: "8%", render: (item) => <PlateText plate={item.vehicle.plateNumber} /> },
                  { key: "fill-up", header: "Fill-up date", width: "10%", render: (item) => <span className="whitespace-nowrap tabular-nums">{formatFuelEntryDate(item.fillUp.entryDate ?? item.fillUp.date)}</span> },
                  { key: "station", header: "Station", width: "12%", render: (item) => <span className="line-clamp-2">{item.fillUp.station.name}</span> },
                  { key: "detected", header: "Detected at", width: "12%", render: (item) => <><span className="block">{getManilaDateKey(item.createdAt) ?? "Unavailable"}</span><span className="text-caption text-[var(--color-text-secondary)]">{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit" }).format(new Date(item.createdAt))}</span></> },
                  { key: "efficiency", header: "Fuel km/L", align: "right", width: "7%", render: (item) => <span className="tabular-nums">{item.efficiency.toFixed(1)}</span> },
                  { key: "baseline", header: "Rolling average", align: "right", width: "9%", render: (item) => <span className="tabular-nums">{item.rollingAverage.toFixed(1)}</span> },
                  { key: "drop", header: "Drop", align: "right", width: "7%", render: (item) => <span className="font-semibold tabular-nums text-[var(--color-brand-warning)]">{fuelAnomalyDropPercent(item.efficiency, item.rollingAverage).toFixed(1)}%</span> },
                  { key: "severity", header: "Age escalation", width: "9%", render: (item) => {
                    const escalation = getFuelAnomalyEscalation(item.severity, item.status);
                    return escalation ? (
                      <span title={`${escalation.label}: anomaly open for ${escalation.timing.toLowerCase()}`} className={`inline-flex whitespace-nowrap rounded-md px-2.5 py-1 text-caption font-semibold ${escalation.styles}`}>
                        {escalation.label}
                      </span>
                    ) : <span className="text-body text-[var(--color-text-secondary)]" title="Resolved anomalies no longer have an active escalation level">—</span>;
                  } },
                  { key: "status", header: "Status", width: "8%", render: (item) => <span className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${item.status === "OPEN" ? "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]" : "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]"}`}>{item.status === "OPEN" ? "Open" : "Resolved"}</span> },
                  { key: "note", header: "Note", width: "10%", render: (item) => <span className="line-clamp-2 break-words" title={item.note || "No note"}>{item.note || "No note"}</span> },
                  { key: "actions", header: "Action", width: "8%", render: () => <Link to="/fuel-management?view=anomaly-detection" className="font-semibold text-[var(--color-brand-primary)] underline-offset-2 hover:underline">Review</Link> },
                ]}
              />
              </div>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
