import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Fuel,
  PieChart,
  TimerReset,
  Truck,
  Wrench,
} from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import FuelReports from "../FuelReports/FuelReports";
import {
  ChartTooltip,
  DataTable,
  ExportButton,
  FilterDropdown,
  FilterSelect,
  KpiCard,
  Pagination,
  SearchInput,
  DatePeriodFilter,
  MaintenanceStatusBadge,
  PlateText,
  TableToolbar,
} from "../../components/ui";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import { getMaintenancePredictions } from "../../lib/api/maintenanceService";
import { getVehicles } from "../../lib/api/vmmsApi";
import { getScheduledFleetReports, type ScheduledFleetReport } from "../../lib/api/scheduledReportsService";
import { exportRowsAsXlsx } from "../../lib/utils/excelExport";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { exportRowsToCsv, printRowsAsPdf } from "../../lib/utils/frontendExport";
import { getEffectiveMaintenanceStatus } from "../../lib/utils/maintenanceStatusCounts";
import { formatRecordReference } from "../../lib/utils/displayReference";
import { formatWorkOrderNumberForDisplay } from "../../lib/utils/workOrderNumber";
import {
  getManilaDateKey,
  getManilaReportDateRange,
  isInManilaReportDateRange,
  isValidTimeFilter,
} from "../../lib/utils/reportDateRange";
import { timeFilterOptions, type TimeFilterValue } from "../../lib/utils/timeFilters";
import { MaintenanceStatus, MaintenanceTriggerType, maintenanceStatusLabels, type MaintenancePrediction, type MaintenanceTask } from "../../types/maintenance";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";
import { getCalculatedMaintenanceStatus } from "../../lib/utils/workOrders";
import { useAuthStore } from "../../store/authStore";
import { useDatePeriodDefault } from "../../lib/utils/datePeriodDefaults";

type ReportTab = "maintenance" | "fuel";

const taskDate = (task: MaintenanceTask) => new Date(task.startReferenceDate || task.date || 0);
const upcomingDueDate = (
  task: MaintenanceTask,
  predictionsByScheduleId: ReadonlyMap<string, string> = new Map(),
) => task.triggerType === MaintenanceTriggerType.ODOMETER
  ? predictionsByScheduleId.get(task.id) || task.expectedReturnDate || task.dueDate || task.targetDueDate || task.startReferenceDate || task.date
  : task.dueDate || task.targetDueDate || task.startReferenceDate || task.date;
const upcomingDueDateKey = (
  task: MaintenanceTask,
  predictionsByScheduleId?: ReadonlyMap<string, string>,
) => getManilaDateKey(upcomingDueDate(task, predictionsByScheduleId));
const upcomingDueTimestamp = (
  task: MaintenanceTask,
  predictionsByScheduleId?: ReadonlyMap<string, string>,
) => {
  const dueDate = upcomingDueDateKey(task, predictionsByScheduleId);
  if (!dueDate) return Number.POSITIVE_INFINITY;
  const timestamp = Date.parse(`${dueDate}T00:00:00.000Z`);
  return Number.isFinite(timestamp) ? timestamp : Number.POSITIVE_INFINITY;
};

const formatUpcomingDueDate = (
  task: MaintenanceTask,
  predictionsByScheduleId?: ReadonlyMap<string, string>,
) => {
  const dateKey = upcomingDueDateKey(task, predictionsByScheduleId);
  if (!dateKey) return "Not scheduled";
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
};

const getReportScheduleStatus = (task: MaintenanceTask, currentOdometer?: number | null) => {
  if (task.triggerType === MaintenanceTriggerType.ODOMETER) {
    return getEffectiveMaintenanceStatus(task, currentOdometer);
  }
  const datedTask = !task.triggerType && (task.dueDate || task.targetDueDate)
    ? { ...task, triggerType: MaintenanceTriggerType.MANUAL }
    : task;
  return getCalculatedMaintenanceStatus(datedTask);
};

function StatusDonut({ rows }: { rows: { label: string; count: number; color: string }[] }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  const segments = rows.reduce<{ rows: { row: (typeof rows)[number]; length: number; offset: number }[]; offset: number }>(
    (result, row) => {
      const length = total > 0 ? (row.count / total) * circumference : 0;
      return {
        rows: [...result.rows, { row, length, offset: result.offset }],
        offset: result.offset + length,
      };
    },
    { rows: [], offset: 0 },
  ).rows;

  return (
    <div className="grid gap-4 px-4 py-4 sm:px-5 md:grid-cols-[9rem_1fr] md:items-center">
      <div className="relative mx-auto h-36 w-36">
        <svg viewBox="0 0 192 192" className="h-full w-full" role="group" aria-label="Work order counts by current status">
          <circle cx="96" cy="96" r={radius} fill="none" stroke="var(--color-border)" strokeWidth="24" />
          {segments.map(({ row, length, offset: segmentOffset }) => total > 0 && row.count > 0 ? (
            <ChartTooltip
              key={row.label}
              svg
              title={row.label}
              detail={`${row.count} of ${total} work orders in the selected report period (${((row.count / total) * 100).toFixed(1)}%).`}
              indicatorColor={row.color}
            >
              <circle
                cx="96"
                cy="96"
                r={radius}
                fill="none"
                stroke={row.color}
                strokeWidth="24"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-segmentOffset}
                transform="rotate(-90 96 96)"
              >
                <title>{`${row.label}: ${row.count} of ${total} work orders (${((row.count / total) * 100).toFixed(1)}%)`}</title>
              </circle>
            </ChartTooltip>
          ) : null)}
        </svg>
        <div className="absolute inset-5 flex flex-col items-center justify-center rounded-full bg-white text-center">
          <span className="text-title font-bold tabular-nums text-[var(--color-text-primary)]">{total}</span>
          <span className="text-caption font-bold text-[var(--color-text-secondary)]">Total orders</span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-2">
        {rows.map((row) => (
          <ChartTooltip
            key={row.label}
            title={row.label}
            detail={`${row.count} of ${total} work orders in the selected report period (${total ? ((row.count / total) * 100).toFixed(1) : "0.0"}%).`}
            indicatorColor={row.color}
            className="flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-2 py-1 text-body transition-colors hover:bg-[var(--color-page-bg)] focus-visible:bg-[var(--color-page-bg)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
              <span className="truncate font-semibold text-[var(--color-text-secondary)]">{row.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
              <span className="font-bold text-[var(--color-text-primary)]">{row.count}</span>
              <span className="text-caption text-[var(--color-text-secondary)]">{total ? ((row.count / total) * 100).toFixed(1) : "0.0"}%</span>
            </span>
          </ChartTooltip>
        ))}
      </div>
    </div>
  );
}

export default function MaintenanceReports() {
  const [reportTab, setReportTab] = useState<ReportTab>("maintenance");
  const [fuelReportHeaderActions, setFuelReportHeaderActions] = useState<ReactNode | null>(null);
  const currentUser = useAuthStore((state) => state.currentUser);
  const datePeriodDefault = useDatePeriodDefault(
    `vmms-date-period:${currentUser?.id ?? currentUser?.email ?? "guest"}:reports`,
    timeFilterOptions.map((option) => option.value),
  );
  const [data, setData] = useState<VmmsDashboardData>({ schedules: [], vehicles: [], garages: [] });
  const [schedulePredictions, setSchedulePredictions] = useState<MaintenancePrediction[]>([]);
  const [loading, setLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [dashboardReload, setDashboardReload] = useState(0);
  const [maintenanceExportError, setMaintenanceExportError] = useState<string | null>(null);
  const [maintenanceExporting, setMaintenanceExporting] = useState(false);
  const [completedServiceSearch, setCompletedServiceSearch] = useState("");
  const [completedServiceSort, setCompletedServiceSort] = useState("date-desc");
  const [completedServiceFilterOpen, setCompletedServiceFilterOpen] = useState(false);
  const [completedServicePage, setCompletedServicePage] = useState(1);
  const [completedServicePageSize, setCompletedServicePageSize] = useState(10);
  const [upcomingSearch, setUpcomingSearch] = useState("");
  const [upcomingFilterOpen, setUpcomingFilterOpen] = useState(false);
  const [upcomingVehicleFilter, setUpcomingVehicleFilter] = useState("All");
  const [upcomingMechanicFilter, setUpcomingMechanicFilter] = useState("All");
  const [upcomingDateFrom, setUpcomingDateFrom] = useState("");
  const [upcomingDateTo, setUpcomingDateTo] = useState("");
  const [upcomingPage, setUpcomingPage] = useState(1);
  const [upcomingPageSize, setUpcomingPageSize] = useState(8);
  const [timeFilter, setTimeFilter] = useState<TimeFilterValue>(
    () => (datePeriodDefault.savedDefault?.value as TimeFilterValue | undefined) ?? "all",
  );
  const [customDateFrom, setCustomDateFrom] = useState(() => datePeriodDefault.savedDefault?.from ?? "");
  const [customDateTo, setCustomDateTo] = useState(() => datePeriodDefault.savedDefault?.to ?? "");
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [scheduledReports, setScheduledReports] = useState<ScheduledFleetReport[]>([]);
  const [scheduledReportsLoading, setScheduledReportsLoading] = useState(true);
  const [scheduledReportsError, setScheduledReportsError] = useState<string | null>(null);
  const [scheduledReportsVisibleCount, setScheduledReportsVisibleCount] = useState(10);
  const [scheduledReportsOpen, setScheduledReportsOpen] = useState(false);
  const dailyOperationalSnapshots = useMemo(
    () => scheduledReports.filter((report) => report.reportType === "daily-operations"),
    [scheduledReports],
  );

  const selectedDateRange = useMemo(
    () => getManilaReportDateRange(timeFilter, customDateFrom, customDateTo),
    [customDateFrom, customDateTo, timeFilter],
  );
  const invalidCustomPeriod = !isValidTimeFilter(timeFilter, customDateFrom, customDateTo);
  const maintenanceReportPeriodLabel = timeFilter === "custom"
    ? `${customDateFrom || "..."} - ${customDateTo || "..."}`
    : timeFilterOptions.find((option) => option.value === timeFilter)?.label ?? "All Time";

  const predictionsByScheduleId = useMemo(
    () => new Map(schedulePredictions.map((prediction) => [prediction.scheduleId, prediction.estimatedDueDate])),
    [schedulePredictions],
  );

  usePageRefresh(async () => {
    const [dashboard, scheduleStatusVehicles, reports, predictions] = await Promise.all([
      getVmmsDashboardData(),
      getVehicles(false),
      getScheduledFleetReports(),
      getMaintenancePredictions().catch(() => []),
    ]);
    return () => {
      setData({ ...dashboard, scheduleStatusVehicles });
      setSchedulePredictions(predictions);
      setScheduledReports(reports);
      setScheduledReportsError(null);
    };
  }, {
    ready: !loading && !dashboardError && !scheduledReportsLoading && !invalidCustomPeriod,
    pageKey: JSON.stringify([selectedDateRange, dashboardReload]),
  });

  const loadDashboard = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setDashboardError(null);
    try {
      const [dashboard, scheduleStatusVehicles, predictions] = await Promise.all([
        getVmmsDashboardData(),
        getVehicles(false),
        getMaintenancePredictions().catch(() => []),
      ]);
      setData({ ...dashboard, scheduleStatusVehicles });
      setSchedulePredictions(predictions);
    } catch {
      setDashboardError("Unable to load maintenance schedules, vehicles, and garages. Retry to load the report.");
    } finally {
      if (!background) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadDashboard(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [dashboardReload, loadDashboard]);

  useEffect(() => {
    let active = true;
    // Refresh the loading and error state for each explicit scheduled-report reload.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setScheduledReportsLoading(true);
    setScheduledReportsError(null);
    getScheduledFleetReports()
      .then((reports) => {
        if (active) {
          setScheduledReports(reports);
          setScheduledReportsError(null);
        }
      })
      .catch((error) => {
        if (active) setScheduledReportsError(error instanceof Error ? error.message : "Unable to load scheduled reports.");
      })
      .finally(() => { if (active) setScheduledReportsLoading(false); });
    return () => { active = false; };
  }, []);

  const vehicleById = useMemo(
    () =>
      new Map(
        data.vehicles.flatMap((vehicle) => [
          ...(vehicle.id ? [[vehicle.id, vehicle] as const] : []),
          [vehicle.value, vehicle] as const,
          ...(vehicle.plateNumber ? [[vehicle.plateNumber, vehicle] as const] : []),
        ]),
      ),
    [data.vehicles],
  );

  const scheduleStatusOdometerByVehicle = useMemo(() => {
    const vehicles = data.scheduleStatusVehicles ?? data.vehicles;
    const odometers = new Map<string, number | undefined>();
    for (const vehicle of vehicles) {
      for (const identifier of [vehicle.id, vehicle.value, vehicle.plateNumber]) {
        if (identifier) odometers.set(identifier.trim().toUpperCase(), vehicle.odometer);
      }
    }
    return odometers;
  }, [data.scheduleStatusVehicles, data.vehicles]);

  const filteredReportSchedules = useMemo(
    () => {
      if (invalidCustomPeriod) return [];
      return data.schedules
        .filter((task) =>
          isInManilaReportDateRange(
            upcomingDueDate(task, predictionsByScheduleId),
            selectedDateRange,
            timeFilter === "all",
          ),
        )
        .sort((left, right) => taskDate(right).getTime() - taskDate(left).getTime());
    },
    [data.schedules, invalidCustomPeriod, predictionsByScheduleId, selectedDateRange, timeFilter],
  );

  const completedServices = useMemo(
    () => filteredReportSchedules.filter((task) => task.status === MaintenanceStatus.COMPLETED),
    [filteredReportSchedules],
  );
  const completedServiceRows = useMemo(() => {
    const query = completedServiceSearch.trim().toLowerCase();
    const filtered = completedServices.filter((task) => {
      const vehicle = vehicleById.get(task.vehicleId);
      return !query || [
        formatWorkOrderNumberForDisplay(task.workOrderNumber ?? task.logNumber) ?? "Work order number not recorded",
        vehicle?.plateNumber ?? formatRecordReference("Vehicle", task.vehicleId),
        task.title,
        task.chiefMechanic ?? task.assignedDriver,
      ].some((value) => value.toLowerCase().includes(query));
    });
    return filtered.sort((left, right) => {
      if (completedServiceSort === "date-asc") return taskDate(left).getTime() - taskDate(right).getTime();
      if (completedServiceSort === "vehicle-asc") {
        return (vehicleById.get(left.vehicleId)?.plateNumber ?? left.vehicleId).localeCompare(vehicleById.get(right.vehicleId)?.plateNumber ?? right.vehicleId);
      }
      if (completedServiceSort === "vehicle-desc") {
        return (vehicleById.get(right.vehicleId)?.plateNumber ?? right.vehicleId).localeCompare(vehicleById.get(left.vehicleId)?.plateNumber ?? left.vehicleId);
      }
      return taskDate(right).getTime() - taskDate(left).getTime();
    });
  }, [completedServiceSearch, completedServiceSort, completedServices, vehicleById]);
  const completedServicePageCount = Math.max(1, Math.ceil(completedServiceRows.length / completedServicePageSize));
  const paginatedCompletedServices = completedServiceRows.slice(
    (completedServicePage - 1) * completedServicePageSize,
    completedServicePage * completedServicePageSize,
  );

  const report = useMemo(() => {
    const today = getManilaDateKey(new Date());
    const nextSevenDays = today ? new Date(`${today}T00:00:00.000Z`) : null;
    nextSevenDays?.setUTCDate(nextSevenDays.getUTCDate() + 7);
    const nextSevenDaysKey = nextSevenDays?.toISOString().slice(0, 10);
    const currentStatusSchedules = filteredReportSchedules.map((task) => ({
      ...task,
      status: getReportScheduleStatus(
        task,
        scheduleStatusOdometerByVehicle.get(task.vehicleId.trim().toUpperCase()),
      ),
    }));
    const upcoming = currentStatusSchedules
      .filter((task) => task.status === MaintenanceStatus.UPCOMING)
      .sort((left, right) => upcomingDueTimestamp(left, predictionsByScheduleId) - upcomingDueTimestamp(right, predictionsByScheduleId));
    const inProgressOrders = data.schedules.filter(
      (task) => task.status === MaintenanceStatus.IN_PROGRESS,
    );
    const activeVehicleIds = new Set(
      data.vehicles.flatMap((vehicle) =>
        [vehicle.id, vehicle.value, vehicle.plateNumber].filter(
          (vehicleId): vehicleId is string => Boolean(vehicleId),
        ),
      ),
    );
    const unavailableVehicleIds = new Set(
      inProgressOrders
        .map((task) => task.vehicleId)
        .filter((vehicleId) => activeVehicleIds.has(vehicleId)),
    );
    const maintenanceAvailability = data.vehicles.length
      ? Math.round(((data.vehicles.length - unavailableVehicleIds.size) / data.vehicles.length) * 100)
      : null;
    const countsByStatus = new Map<MaintenanceStatus, number>(
      Object.values(MaintenanceStatus).map((status) => [
        status,
        currentStatusSchedules.filter((task) => task.status === status).length,
      ]),
    );
    const maxStatusCount = Math.max(...countsByStatus.values(), 1);
    const statusBreakdown = Object.values(MaintenanceStatus).map((status) => {
      const count = countsByStatus.get(status) ?? 0;
      return { status, count, width: (count / maxStatusCount) * 100 };
    });
    const upcomingThisWeek = upcoming.filter((task) => {
      const due = upcomingDueDateKey(task, predictionsByScheduleId);
      return Boolean(today && nextSevenDaysKey && due && due >= today && due <= nextSevenDaysKey);
    });

    return {
      upcoming,
      upcomingThisWeek,
      inProgressCount: inProgressOrders.length,
      completedRecordCount: completedServices.length,
      maintenanceAvailability,
      statusBreakdown,
    };
  }, [completedServices.length, data.schedules, data.vehicles, filteredReportSchedules, predictionsByScheduleId, scheduleStatusOdometerByVehicle]);

  const upcomingMaintenance = report.upcoming;

  const filteredUpcoming = useMemo(() => {
    const query = upcomingSearch.trim().toLowerCase();
    const rows = upcomingMaintenance.filter((task) => {
      const vehicle = vehicleById.get(task.vehicleId);
      const displayVehicle = vehicle?.plateNumber ?? vehicle?.value ?? formatRecordReference("Vehicle", task.vehicleId);
      const date = upcomingDueDateKey(task, predictionsByScheduleId) ?? "";
      const matchesSearch =
        !query ||
        displayVehicle.toLowerCase().includes(query) ||
        task.title.toLowerCase().includes(query) ||
        (task.assignedDriver || "").toLowerCase().includes(query);
      const matchesVehicle =
        upcomingVehicleFilter === "All" || displayVehicle === upcomingVehicleFilter;
      const matchesMechanic =
        upcomingMechanicFilter === "All" ||
        (task.assignedDriver || "Unassigned") === upcomingMechanicFilter;
      const matchesDateFrom = !upcomingDateFrom || date >= upcomingDateFrom;
      const matchesDateTo = !upcomingDateTo || date <= upcomingDateTo;

      return matchesSearch && matchesVehicle && matchesMechanic && matchesDateFrom && matchesDateTo;
    });

    return rows.sort((left, right) => upcomingDueTimestamp(left, predictionsByScheduleId) - upcomingDueTimestamp(right, predictionsByScheduleId));
  }, [predictionsByScheduleId, upcomingDateFrom, upcomingDateTo, upcomingMaintenance, upcomingMechanicFilter, upcomingSearch, upcomingVehicleFilter, vehicleById]);

  const upcomingVehicleOptions = useMemo(
    () => [
      "All",
      ...Array.from(
        new Set(
          upcomingMaintenance.map((task) => {
            const vehicle = vehicleById.get(task.vehicleId);
            return vehicle?.plateNumber ?? vehicle?.value ?? formatRecordReference("Vehicle", task.vehicleId);
          }),
        ),
      ).sort(),
    ],
    [upcomingMaintenance, vehicleById],
  );
  const upcomingMechanicOptions = useMemo(
    () => ["All", ...Array.from(new Set(upcomingMaintenance.map((task) => task.assignedDriver || "Unassigned"))).sort()],
    [upcomingMaintenance],
  );
  const upcomingActiveFilterCount =
    (upcomingVehicleFilter !== "All" ? 1 : 0) +
    (upcomingMechanicFilter !== "All" ? 1 : 0) +
    (upcomingDateFrom || upcomingDateTo ? 1 : 0);

  const upcomingTotalPages = Math.max(1, Math.ceil(filteredUpcoming.length / upcomingPageSize));
  const paginatedUpcoming = filteredUpcoming.slice(
    (upcomingPage - 1) * upcomingPageSize,
    upcomingPage * upcomingPageSize,
  );

  const reportExportHeaders = ["Selected Period", "Work Order", "Vehicle", "Service", "Completed Date", "Mechanic", "Status", "Notes"];
  const reportExportRows = completedServices.map((task) => [
    maintenanceReportPeriodLabel,
    formatWorkOrderNumberForDisplay(task.workOrderNumber ?? task.logNumber) ?? "Work order number not recorded",
    vehicleById.get(task.vehicleId)?.plateNumber ?? formatRecordReference("Vehicle", task.vehicleId),
    task.title,
    getManilaDateKey(task.startReferenceDate || task.date) ?? "",
    task.chiefMechanic || task.assignedDriver || "Unassigned",
    maintenanceStatusLabels[task.status],
    task.notes || "",
  ]);
  const canExportMaintenanceReport = !invalidCustomPeriod && reportExportRows.length > 0;
  const exportPeriodSlug = selectedDateRange
    ? `${selectedDateRange.from}-to-${selectedDateRange.to}`
    : "all-time";
  const exportReportsCsv = async () => {
    if (!canExportMaintenanceReport) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    try {
      exportRowsToCsv(
        `maintenance-reports-${exportPeriodSlug}.csv`,
        reportExportHeaders,
        reportExportRows,
      );
    } catch {
      setMaintenanceExportError("Unable to generate the CSV export. Retry the export.");
    } finally {
      setMaintenanceExporting(false);
    }
  };
  const exportReportsExcel = async () => {
    if (!canExportMaintenanceReport) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    try {
      exportRowsAsXlsx(
        `maintenance-reports-${exportPeriodSlug}.xlsx`,
        "Completed Services",
        [reportExportHeaders, ...reportExportRows],
      );
    } catch {
      setMaintenanceExportError("Unable to generate the Excel export. Retry the export.");
    } finally {
      setMaintenanceExporting(false);
    }
  };
  const exportReportsPdf = () => {
    if (!canExportMaintenanceReport) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    const opened = printRowsAsPdf(
      `Maintenance Reports (${maintenanceReportPeriodLabel})`,
      reportExportHeaders,
      reportExportRows,
      () => setMaintenanceExporting(false),
    );
    if (!opened) setMaintenanceExporting(false);
  };

  return (
    <div className="space-y-6 pt-6">
      <PageHeader
        icon={BarChart3}
        title={reportTab === "maintenance" ? "MAINTENANCE REPORTS" : "FUEL REPORTS"}
        help="reports"
        subtitle={reportTab === "maintenance" ? "Upcoming schedules, completed services, and VMMMS maintenance availability" : "Fuel costs, efficiency, and anomaly reporting"}
        action={reportTab === "maintenance" ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <DatePeriodFilter
              label="Report period"
              value={timeFilter}
              onChange={(value: string) => {
                const next = value as TimeFilterValue;
                setTimeFilter(next);
                setUpcomingPage(1);
                setCompletedServicePage(1);
                if (next !== "custom") datePeriodDefault.saveDefault({ value: next });
                else if (customDateFrom && customDateTo && customDateFrom <= customDateTo) {
                  datePeriodDefault.saveDefault({ value: next, from: customDateFrom, to: customDateTo });
                }
              }}
              options={timeFilterOptions}
              customRange={{
                from: customDateFrom,
                to: customDateTo,
                fromLabel: "Report custom date from",
                toLabel: "Report custom date to",
                onFromChange: (value) => {
                  setCustomDateFrom(value);
                  setUpcomingPage(1);
                  setCompletedServicePage(1);
                  if (timeFilter === "custom" && value && customDateTo && value <= customDateTo) {
                    datePeriodDefault.saveDefault({ value: timeFilter, from: value, to: customDateTo });
                  }
                },
                onToChange: (value) => {
                  setCustomDateTo(value);
                  setUpcomingPage(1);
                  setCompletedServicePage(1);
                  if (timeFilter === "custom" && customDateFrom && value && customDateFrom <= value) {
                    datePeriodDefault.saveDefault({ value: timeFilter, from: customDateFrom, to: value });
                  }
                },
              }}
            />
            <ExportButton
              open={isExportMenuOpen}
              onDismiss={() => setIsExportMenuOpen(false)}
              disabled={!canExportMaintenanceReport || maintenanceExporting}
              onToggle={(event) => {
                event.stopPropagation();
                setIsExportMenuOpen((current) => !current);
              }}
              onPdf={() => {
                setIsExportMenuOpen(false);
                exportReportsPdf();
              }}
              onCsv={() => {
                setIsExportMenuOpen(false);
                exportReportsCsv();
              }}
              onExcel={() => {
                setIsExportMenuOpen(false);
                exportReportsExcel();
              }}
            />
          </div>
        ) : fuelReportHeaderActions}
      />

      <nav className="-mb-2 overflow-x-auto border-b border-[var(--color-border)]" role="tablist" aria-label="Report type">
        <div className="flex min-w-max gap-6 sm:gap-8">
        <button type="button" id="report-tab-maintenance" role="tab" aria-controls="report-panel-maintenance" aria-selected={reportTab === "maintenance"} tabIndex={reportTab === "maintenance" ? 0 : -1} onClick={() => { setFuelReportHeaderActions(null); setReportTab("maintenance"); }} onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            setFuelReportHeaderActions(null);
            setReportTab("fuel");
            document.getElementById("report-tab-fuel")?.focus();
          }
        }} className={`inline-flex min-h-12 items-center gap-2 border-b-2 px-1 text-body font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "maintenance" ? "border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]" : "border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-primary)]"}`}>
          <Wrench size={17} aria-hidden="true" />
          <span>
          Maintenance Reports
          </span>
        </button>
        <button type="button" id="report-tab-fuel" role="tab" aria-controls="report-panel-fuel" aria-selected={reportTab === "fuel"} tabIndex={reportTab === "fuel" ? 0 : -1} onClick={() => { setFuelReportHeaderActions(null); setReportTab("fuel"); }} onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            setFuelReportHeaderActions(null);
            setReportTab("maintenance");
            document.getElementById("report-tab-maintenance")?.focus();
          }
        }} className={`inline-flex min-h-12 items-center gap-2 border-b-2 px-1 text-body font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "fuel" ? "border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]" : "border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-primary)]"}`}>
          <Fuel size={17} aria-hidden="true" />
          Fuel Reports
        </button>
        </div>
      </nav>

      {reportTab === "maintenance" ? (
      <div id="report-panel-maintenance" role="tabpanel" aria-labelledby="report-tab-maintenance" className="space-y-6">
      {loading && <p role="status" className="text-body text-[var(--color-text-secondary)]">Loading maintenance report data…</p>}
      {dashboardError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] px-4 py-3 text-body text-[var(--color-brand-danger)]">
          <span>{dashboardError}</span>
          <button
            type="button"
            onClick={() => setDashboardReload((value) => value + 1)}
            disabled={loading}
            className="rounded-md border border-[var(--color-brand-danger)] px-3 py-1.5 font-semibold disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}
      {invalidCustomPeriod && (
        <p role="alert" className="rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] px-4 py-3 text-body text-[var(--color-brand-warning)]">
          Choose a valid custom date range. Both dates are required, and the start must not be after the end.
        </p>
      )}
      {maintenanceExporting && <p role="status" className="text-body text-[var(--color-text-secondary)]">Preparing maintenance report export…</p>}
      {maintenanceExportError && <p role="alert" className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] px-4 py-3 text-body text-[var(--color-brand-danger)]">{maintenanceExportError}</p>}
      {!loading && !dashboardError && !invalidCustomPeriod && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard size="compact" label="Due in 7 days" value={report.upcomingThisWeek.length} icon={<CalendarClock size={20} />} color="var(--color-brand-primary)" hint="Selected report period" />
            <KpiCard size="compact" label="Completed services" value={report.completedRecordCount} icon={<CheckCircle2 size={20} />} color="var(--color-brand-success)" hint="Selected report period" />
            <KpiCard size="compact" label="Work orders in progress" value={report.inProgressCount} icon={<TimerReset size={20} />} color="var(--color-brand-danger)" hint="Current fleet status" />
            <KpiCard size="compact" label="Fleet availability" value={report.maintenanceAvailability === null ? "Unavailable" : `${report.maintenanceAvailability}%`} icon={<Truck size={20} />} color="var(--color-brand-primary)" hint="Current fleet status" />
          </div>
        </>
      )}
      <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="completed-service-records-title">
        <div className="border-b border-[var(--color-divider)] px-5 py-4">
          <h2 id="completed-service-records-title" className="text-group font-bold text-[var(--color-text-primary)]">Completed maintenance work</h2>
          <p className="mt-1 text-body text-[var(--color-text-secondary)]">Completed work orders during {maintenanceReportPeriodLabel}.</p>
        </div>
        <div className="px-5 pb-5 pt-4">
          <TableToolbar
            search={
              <SearchInput
                value={completedServiceSearch}
                onChange={(event) => {
                  setCompletedServiceSearch(event.target.value);
                  setCompletedServicePage(1);
                }}
                placeholder="Search work order, vehicle, service, mechanic..."
              />
            }
            actions={<FilterDropdown
              open={completedServiceFilterOpen}
              onToggle={() => setCompletedServiceFilterOpen((current) => !current)}
              statuses={[]}
              selectedStatuses={[]}
              onStatusChange={() => {}}
              dateFrom=""
              dateTo=""
              onDateFromChange={() => {}}
              onDateToChange={() => {}}
              onClear={() => { setCompletedServiceSort("date-desc"); setCompletedServicePage(1); setCompletedServiceFilterOpen(false); }}
              showStatuses={false}
              showDateRange={false}
              activeCount={completedServiceSort === "date-desc" ? 0 : 1}
            >
              <FilterSelect
                label="Sort by"
                ariaLabel="Sort completed maintenance records"
                value={completedServiceSort}
                onChange={(value) => { setCompletedServiceSort(value); setCompletedServicePage(1); }}
                options={[
                  { value: "date-desc", label: "Completion date: newest" },
                  { value: "date-asc", label: "Completion date: oldest" },
                  { value: "vehicle-asc", label: "Vehicle: A to Z" },
                  { value: "vehicle-desc", label: "Vehicle: Z to A" },
                ]}
              />
            </FilterDropdown>}
          />
          {loading ? (
            <p role="status" className="py-6 text-body text-[var(--color-text-secondary)]">Loading maintenance work…</p>
          ) : completedServices.length === 0 ? (
            <p className="py-6 text-body text-[var(--color-text-secondary)]">No completed work orders were found for this period.</p>
          ) : (
            <>
              <DataTable
                data={paginatedCompletedServices}
                getRowKey={(task) => task.id}
                minWidth="900px"
                emptyMessage="No completed work orders match this search."
                columns={[
                  { key: "work-order", header: "Work order", width: "18%", render: (task) => <span className="font-semibold">{formatWorkOrderNumberForDisplay(task.workOrderNumber ?? task.logNumber) ?? "Work order number not recorded"}</span> },
                  { key: "vehicle", header: "Vehicle", width: "17%", render: (task) => <PlateText plate={vehicleById.get(task.vehicleId)?.plateNumber ?? formatRecordReference("Vehicle", task.vehicleId)} /> },
                  { key: "completed", header: "Completed", width: "15%", render: (task) => getManilaDateKey(task.startReferenceDate || task.date) ?? "Unavailable" },
                  { key: "service", header: "Service", width: "20%", render: (task) => task.title },
                  { key: "mechanic", header: "Mechanic", width: "18%", render: (task) => task.chiefMechanic || task.assignedDriver || "Unassigned" },
                  { key: "status", header: "Status", width: "12%", render: (task) => <MaintenanceStatusBadge status={task.status} /> },
                ]}
              />
              {completedServiceRows.length > completedServicePageSize ? (
                <Pagination
                  page={completedServicePage}
                  totalPages={completedServicePageCount}
                  totalItems={completedServiceRows.length}
                  pageSize={completedServicePageSize}
                  pageSizeOptions={[10, 25, 50]}
                  onPageChange={setCompletedServicePage}
                  onPageSizeChange={(pageSize) => {
                    setCompletedServicePageSize(pageSize);
                    setCompletedServicePage(1);
                  }}
                />
              ) : null}
            </>
          )}
        </div>
      </section>
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="scheduled-report-history-title">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div>
            <h2 id="scheduled-report-history-title" className="text-group font-bold text-[var(--color-text-primary)]">Scheduled report history</h2>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">
              {dailyOperationalSnapshots.length > 0
                ? `Daily fleet operation snapshots · Latest: ${dailyOperationalSnapshots[0].periodKey}`
                : "Daily fleet operation snapshots, generated at 7:00 AM Manila time."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-semibold text-[var(--color-text-secondary)]">
              {dailyOperationalSnapshots.length > 0
                ? `${dailyOperationalSnapshots.length} saved`
                : scheduledReportsLoading ? "Loading..." : scheduledReportsError ? "Unavailable" : "0 saved"}
            </span>
            <button
              type="button"
              aria-expanded={scheduledReportsOpen}
              aria-controls="scheduled-report-history-content"
              onClick={() => setScheduledReportsOpen((open) => !open)}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]"
            >
              {scheduledReportsOpen ? "Hide" : "View"}
            </button>
          </div>
        </div>
        {scheduledReportsOpen && <div id="scheduled-report-history-content" className="space-y-3 border-t border-[var(--color-divider)] p-5">
          {scheduledReportsLoading ? <p role="status" className="text-body text-[var(--color-text-secondary)]">Loading scheduled reports...</p> : null}
          {scheduledReportsError ? <p role="alert" className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">{scheduledReportsError}</p> : null}
          {!scheduledReportsLoading && !scheduledReportsError && dailyOperationalSnapshots.length === 0 ? (
                  <p className="py-4 text-body text-[var(--color-text-secondary)]">No daily operations snapshots have been generated yet.</p>
          ) : null}
          {dailyOperationalSnapshots.slice(0, scheduledReportsVisibleCount).map((scheduledReport) => {
            const data = scheduledReport.data;
            return (
              <article key={scheduledReport.id} className="border-t border-[var(--color-divider)] py-4 first:border-t-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-[var(--color-text-primary)]">Daily fleet operations</h3>
                    <p className="mt-1 text-body text-[var(--color-text-secondary)]">Period {scheduledReport.periodKey} | Generated {new Date(scheduledReport.generatedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-brand-primary)]">Scheduled</span>
                </div>
                <dl className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <div><dt className="text-caption text-[var(--color-text-secondary)]">Overdue work orders</dt><dd className="mt-1 text-heading font-bold text-[var(--color-brand-danger)]">{Number(data.overdueWorkOrders ?? 0)}</dd></div>
                  <div><dt className="text-caption text-[var(--color-text-secondary)]">Vehicles under maintenance</dt><dd className="mt-1 text-heading font-bold text-[var(--color-text-primary)]">{Number(data.vehiclesUnderMaintenance ?? 0)}</dd></div>
                  <div><dt className="text-caption text-[var(--color-text-secondary)]">Open fuel anomalies</dt><dd className="mt-1 text-heading font-bold text-[var(--color-brand-warning)]">{Number(data.openFuelAnomalies ?? 0)}</dd></div>
                </dl>
              </article>
            );
          })}
          {dailyOperationalSnapshots.length > 10 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-divider)] pt-3">
              <p className="text-body text-[var(--color-text-secondary)]">Showing {Math.min(scheduledReportsVisibleCount, dailyOperationalSnapshots.length)} of {dailyOperationalSnapshots.length} saved reports.</p>
              <div className="flex gap-2">
                {scheduledReportsVisibleCount > 10 ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount(10)} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show latest 10</button>
                ) : null}
                {scheduledReportsVisibleCount < dailyOperationalSnapshots.length ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount((count) => Math.min(count + 10, dailyOperationalSnapshots.length))} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show 10 more</button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>}
      </section>

      {!loading && !dashboardError && !invalidCustomPeriod && (
        <>
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="border-b border-[var(--color-divider)] px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-group font-bold text-[var(--color-text-primary)]">Work Order Status Summary</h2>
                <p className="mt-1 text-body text-[var(--color-text-secondary)]">Current status of work orders recorded in the selected period, including cancelled.</p>
              </div>
              <PieChart className="h-5 w-5 text-[var(--color-brand-primary)]" />
            </div>
          </div>
          <StatusDonut
            rows={report.statusBreakdown.map((item) => ({
              label: maintenanceStatusLabels[item.status],
              count: item.count,
              color: maintenanceStatusColors[item.status],
            }))}
          />
      </section>

      <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <div className="border-b border-[var(--color-divider)] px-5 py-4">
          <h2 className="text-group font-bold text-[var(--color-text-primary)]">Scheduled Maintenance</h2>
          <p className="mt-1 text-body text-[var(--color-text-secondary)]">Future maintenance schedules, ordered by due date.</p>
        </div>
        <div className="px-5 pb-5 pt-4">
          <TableToolbar
            search={
              <SearchInput
                value={upcomingSearch}
                onChange={(event) => {
                  setUpcomingSearch(event.target.value);
                  setUpcomingPage(1);
                }}
                placeholder="Search vehicle, task, or mechanic..."
              />
            }
            actions={
              <FilterDropdown
                open={upcomingFilterOpen}
                onToggle={() => setUpcomingFilterOpen((current) => !current)}
                statuses={[]}
                selectedStatuses={[]}
                onStatusChange={() => {}}
                dateFrom={upcomingDateFrom}
                dateTo={upcomingDateTo}
                onDateFromChange={(value) => {
                  setUpcomingDateFrom(value);
                  setUpcomingPage(1);
                }}
                onDateToChange={(value) => {
                  setUpcomingDateTo(value);
                  setUpcomingPage(1);
                }}
                onClear={() => {
                  setUpcomingVehicleFilter("All");
                  setUpcomingMechanicFilter("All");
                  setUpcomingDateFrom("");
                  setUpcomingDateTo("");
                  setUpcomingPage(1);
                  setUpcomingFilterOpen(false);
                }}
                showStatuses={false}
                showDateRange
                activeCount={upcomingActiveFilterCount}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <FilterSelect
                    label="Vehicle"
                    ariaLabel="Filter upcoming maintenance by vehicle"
                    value={upcomingVehicleFilter}
                    onChange={(value) => {
                      setUpcomingVehicleFilter(value);
                      setUpcomingPage(1);
                    }}
                    options={upcomingVehicleOptions.map((option) => ({
                      value: option,
                      label: option === "All" ? "All vehicles" : option,
                    }))}
                  />
                  <FilterSelect
                    label="Mechanic"
                    ariaLabel="Filter upcoming maintenance by mechanic"
                    value={upcomingMechanicFilter}
                    onChange={(value) => {
                      setUpcomingMechanicFilter(value);
                      setUpcomingPage(1);
                    }}
                    options={upcomingMechanicOptions.map((option) => ({
                      value: option,
                      label: option === "All" ? "All mechanics" : option,
                    }))}
                  />
                </div>
              </FilterDropdown>
            }
          />
          <DataTable
            data={paginatedUpcoming}
            getRowKey={(task) => task.id}
            minWidth="760px"
            emptyMessage={upcomingSearch || upcomingVehicleFilter !== "All" || upcomingMechanicFilter !== "All" || upcomingDateFrom || upcomingDateTo
              ? "No upcoming maintenance matches the current filters."
              : "No upcoming maintenance found for this period."}
            columns={[
              {
                key: "vehicle",
                header: "Vehicle",
                width: "18%",
                render: (task) => {
                  const vehicle = vehicleById.get(task.vehicleId);
                  return <PlateText plate={vehicle?.plateNumber ?? vehicle?.value ?? formatRecordReference("Vehicle", task.vehicleId)} />;
                },
              },
              { key: "service", header: "Service", width: "28%", render: (task) => task.title },
              {
                key: "status",
                header: "Status",
                width: "18%",
                render: (task) => <MaintenanceStatusBadge status={task.status} />,
              },
              {
                key: "date",
                header: "Due date",
                width: "18%",
                render: (task) => formatUpcomingDueDate(task, predictionsByScheduleId),
              },
              {
                key: "mechanic",
                header: "Mechanic",
                width: "18%",
                render: (task) => task.assignedDriver || "Unassigned",
              },
            ]}
          />
          {filteredUpcoming.length > upcomingPageSize && (
            <Pagination
              page={Math.min(upcomingPage, upcomingTotalPages)}
              totalPages={upcomingTotalPages}
              totalItems={filteredUpcoming.length}
              pageSize={upcomingPageSize}
              onPageChange={setUpcomingPage}
              onPageSizeChange={(pageSize) => {
                setUpcomingPageSize(pageSize);
                setUpcomingPage(1);
              }}
            />
          )}
        </div>
      </section>

        </>
      )}
      </div>
      ) : <div id="report-panel-fuel" role="tabpanel" aria-labelledby="report-tab-fuel" className="min-w-0 max-w-full"><FuelReports onHeaderActionsChange={setFuelReportHeaderActions} /></div>}

    </div>
  );
}
