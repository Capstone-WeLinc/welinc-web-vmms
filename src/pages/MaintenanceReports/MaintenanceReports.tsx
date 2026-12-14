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
  TableToolbar,
} from "../../components/ui";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import { getVehicles } from "../../lib/api/vmmsApi";
import { getScheduledFleetReports, type ScheduledFleetReport } from "../../lib/api/scheduledReportsService";
import { exportRowsAsXlsx } from "../../lib/utils/excelExport";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { exportRowsToCsv, printRowsAsPdf } from "../../lib/utils/frontendExport";
import { isInProgressWorkOrder } from "../../lib/utils/workOrders";
import { getEffectiveMaintenanceStatus } from "../../lib/utils/maintenanceStatusCounts";
import {
  getManilaDateKey,
  getManilaReportDateRange,
  isInManilaReportDateRange,
  isValidTimeFilter,
} from "../../lib/utils/reportDateRange";
import { timeFilterOptions, type TimeFilterValue } from "../../lib/utils/timeFilters";
import { MaintenanceStatus, maintenanceStatusLabels, type MaintenanceTask } from "../../types/maintenance";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";
import { useAuthStore } from "../../store/authStore";
import { useDatePeriodDefault } from "../../lib/utils/datePeriodDefaults";

type ReportTab = "maintenance" | "fuel";

const taskDate = (task: MaintenanceTask) => new Date(task.startReferenceDate || task.date || 0);
type UpcomingSort =
  | "date-desc"
  | "date-asc"
  | "vehicle-asc"
  | "vehicle-desc"
  | "status-asc"
  | "status-desc";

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
          <circle cx="96" cy="96" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="24" />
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
          <span className="text-2xl font-bold tabular-nums text-slate-950">{total}</span>
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Total orders</span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-2">
        {rows.map((row) => (
          <ChartTooltip
            key={row.label}
            title={row.label}
            detail={`${row.count} of ${total} work orders in the selected report period (${total ? ((row.count / total) * 100).toFixed(1) : "0.0"}%).`}
            indicatorColor={row.color}
            className="flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-2 py-1 text-sm transition-colors hover:bg-slate-50 focus-visible:bg-slate-50"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
              <span className="truncate font-semibold text-slate-700">{row.label}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
              <span className="font-bold text-slate-950">{row.count}</span>
              <span className="text-xs text-slate-500">{total ? ((row.count / total) * 100).toFixed(1) : "0.0"}%</span>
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
  const [upcomingSort, setUpcomingSort] = useState<UpcomingSort>("date-desc");
  const [upcomingFilterOpen, setUpcomingFilterOpen] = useState(false);
  const [upcomingStatusFilters, setUpcomingStatusFilters] = useState<string[]>([]);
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

  usePageRefresh(async () => {
    const [dashboard, scheduleStatusVehicles, reports] = await Promise.all([
      getVmmsDashboardData(),
      getVehicles(false),
      getScheduledFleetReports(),
    ]);
    return () => {
      setData({ ...dashboard, scheduleStatusVehicles });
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
      const [dashboard, scheduleStatusVehicles] = await Promise.all([
        getVmmsDashboardData(),
        getVehicles(false),
      ]);
      setData({ ...dashboard, scheduleStatusVehicles });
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
            task.startReferenceDate || task.date,
            selectedDateRange,
            timeFilter === "all",
          ),
        )
        .sort((left, right) => taskDate(right).getTime() - taskDate(left).getTime());
    },
    [data.schedules, invalidCustomPeriod, selectedDateRange, timeFilter],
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
        task.workOrderNumber ?? task.logNumber ?? task.id,
        vehicle?.plateNumber ?? task.vehicleId,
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
    const upcomingStatuses: MaintenanceStatus[] = [
      MaintenanceStatus.UPCOMING,
      MaintenanceStatus.DUE,
      MaintenanceStatus.OVERDUE,
    ];
    const activeStatuses: MaintenanceStatus[] = [
      MaintenanceStatus.DUE,
      MaintenanceStatus.IN_PROGRESS,
      MaintenanceStatus.OVERDUE,
    ];
    const upcoming = filteredReportSchedules
      .filter((task) => upcomingStatuses.includes(task.status))
      .sort((left, right) => taskDate(left).getTime() - taskDate(right).getTime());
    const active = filteredReportSchedules.filter((task) => activeStatuses.includes(task.status));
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
    const currentStatusSchedules = filteredReportSchedules.map((task) => ({
      ...task,
      status: getEffectiveMaintenanceStatus(
        task,
        scheduleStatusOdometerByVehicle.get(task.vehicleId.trim().toUpperCase()),
      ),
    }));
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
      const due = getManilaDateKey(task.startReferenceDate || task.date);
      return Boolean(today && nextSevenDaysKey && due && due >= today && due <= nextSevenDaysKey);
    });

    return {
      upcoming,
      upcomingThisWeek,
      active,
      inProgressCount: inProgressOrders.length,
      completedRecordCount: completedServices.length,
      maintenanceAvailability,
      statusBreakdown,
    };
  }, [completedServices.length, data.schedules, data.vehicles, filteredReportSchedules, scheduleStatusOdometerByVehicle]);

  const filteredUpcoming = useMemo(() => {
    const query = upcomingSearch.trim().toLowerCase();
    const includesInProgress = upcomingStatusFilters.includes(
      maintenanceStatusLabels[MaintenanceStatus.IN_PROGRESS],
    );
    const upcomingRows = includesInProgress
      ? [
          ...report.upcoming,
          ...report.active.filter(
            (task) => task.status === MaintenanceStatus.IN_PROGRESS,
          ),
        ]
      : report.upcoming;
    const rows = upcomingRows.filter((task) => {
      const vehicle = vehicleById.get(task.vehicleId);
      const displayVehicle = vehicle?.plateNumber ?? vehicle?.value ?? task.vehicleId;
      const date = task.startReferenceDate || task.date || "";
      const matchesSearch =
        !query ||
        displayVehicle.toLowerCase().includes(query) ||
        task.title.toLowerCase().includes(query) ||
        (task.assignedDriver || "").toLowerCase().includes(query);
      const matchesStatus =
        upcomingStatusFilters.length === 0 ||
        upcomingStatusFilters.includes(maintenanceStatusLabels[task.status]) ||
        (upcomingStatusFilters.includes(
          maintenanceStatusLabels[MaintenanceStatus.IN_PROGRESS],
        ) &&
          isInProgressWorkOrder(task));
      const matchesVehicle =
        upcomingVehicleFilter === "All" || displayVehicle === upcomingVehicleFilter;
      const matchesMechanic =
        upcomingMechanicFilter === "All" ||
        (task.assignedDriver || "Unassigned") === upcomingMechanicFilter;
      const matchesDateFrom = !upcomingDateFrom || date >= upcomingDateFrom;
      const matchesDateTo = !upcomingDateTo || date <= upcomingDateTo;

      return matchesSearch && matchesStatus && matchesVehicle && matchesMechanic && matchesDateFrom && matchesDateTo;
    });

    return rows.sort((left, right) => {
      if (upcomingSort === "date-asc") return taskDate(left).getTime() - taskDate(right).getTime();
      if (upcomingSort === "vehicle-asc" || upcomingSort === "vehicle-desc") {
        const leftVehicle = vehicleById.get(left.vehicleId)?.plateNumber ?? left.vehicleId;
        const rightVehicle = vehicleById.get(right.vehicleId)?.plateNumber ?? right.vehicleId;
        return leftVehicle.localeCompare(rightVehicle) * (upcomingSort === "vehicle-asc" ? 1 : -1);
      }
      if (upcomingSort === "status-asc" || upcomingSort === "status-desc") {
        return maintenanceStatusLabels[left.status].localeCompare(maintenanceStatusLabels[right.status]) *
          (upcomingSort === "status-asc" ? 1 : -1);
      }
      return taskDate(right).getTime() - taskDate(left).getTime();
    });
  }, [report.active, report.upcoming, upcomingDateFrom, upcomingDateTo, upcomingMechanicFilter, upcomingSearch, upcomingSort, upcomingStatusFilters, upcomingVehicleFilter, vehicleById]);

  const upcomingVehicleOptions = useMemo(
    () => [
      "All",
      ...Array.from(
        new Set(
          report.upcoming.map((task) => {
            const vehicle = vehicleById.get(task.vehicleId);
            return vehicle?.plateNumber ?? vehicle?.value ?? task.vehicleId;
          }),
        ),
      ).sort(),
    ],
    [report.upcoming, vehicleById],
  );
  const upcomingMechanicOptions = useMemo(
    () => ["All", ...Array.from(new Set(report.upcoming.map((task) => task.assignedDriver || "Unassigned"))).sort()],
    [report.upcoming],
  );
  const upcomingStatusOptions = ["Upcoming", "Due", "Overdue", "In Progress", "Completed", "Cancelled"];
  const upcomingStatusBase = [
    ...report.upcoming,
    ...report.active.filter(isInProgressWorkOrder),
  ].filter((task, index, rows) => rows.findIndex((candidate) => candidate.id === task.id) === index);
  const upcomingStatusCounts = Object.fromEntries(
    upcomingStatusOptions.map((status) => [
      status,
      upcomingStatusBase.filter((task) =>
        maintenanceStatusLabels[task.status] === status ||
        (status === maintenanceStatusLabels[MaintenanceStatus.IN_PROGRESS] && isInProgressWorkOrder(task)),
      ).length,
    ]),
  );
  const upcomingActiveFilterCount =
    upcomingStatusFilters.length +
    (upcomingVehicleFilter !== "All" ? 1 : 0) +
    (upcomingMechanicFilter !== "All" ? 1 : 0) +
    (upcomingDateFrom || upcomingDateTo ? 1 : 0) +
    (upcomingSort !== "date-desc" ? 1 : 0);

  const upcomingTotalPages = Math.max(1, Math.ceil(filteredUpcoming.length / upcomingPageSize));
  const paginatedUpcoming = filteredUpcoming.slice(
    (upcomingPage - 1) * upcomingPageSize,
    upcomingPage * upcomingPageSize,
  );

  const reportExportHeaders = ["Selected Period", "Work Order", "Vehicle", "Service", "Completed Date", "Mechanic", "Status", "Notes"];
  const reportExportRows = completedServices.map((task) => [
    maintenanceReportPeriodLabel,
    task.workOrderNumber ?? task.logNumber ?? task.id,
    vehicleById.get(task.vehicleId)?.plateNumber ?? task.vehicleId,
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
        subtitle={reportTab === "maintenance" ? "Upcoming schedules, completed services, and VMMS maintenance availability" : "Fuel costs, efficiency, and anomaly reporting"}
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
        }} className={`inline-flex min-h-12 items-center gap-2 border-b-2 px-1 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "maintenance" ? "border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]" : "border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-primary)]"}`}>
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
        }} className={`inline-flex min-h-12 items-center gap-2 border-b-2 px-1 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "fuel" ? "border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]" : "border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-primary)]"}`}>
          <Fuel size={17} aria-hidden="true" />
          Fuel Reports
        </button>
        </div>
      </nav>

      {reportTab === "maintenance" ? (
      <div id="report-panel-maintenance" role="tabpanel" aria-labelledby="report-tab-maintenance" className="space-y-6">
      {loading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading maintenance report data…</p>}
      {dashboardError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{dashboardError}</span>
          <button
            type="button"
            onClick={() => setDashboardReload((value) => value + 1)}
            disabled={loading}
            className="rounded-md border border-red-400 px-3 py-1.5 font-semibold disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}
      {invalidCustomPeriod && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Choose a valid custom date range. Both dates are required, and the start must not be after the end.
        </p>
      )}
      {maintenanceExporting && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Preparing maintenance report export…</p>}
      {maintenanceExportError && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{maintenanceExportError}</p>}
      {!loading && !dashboardError && !invalidCustomPeriod && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard size="compact" label="Due in 7 days" value={report.upcomingThisWeek.length} icon={<CalendarClock size={20} />} color="#2563eb" hint="Selected report period" />
            <KpiCard size="compact" label="Completed services" value={report.completedRecordCount} icon={<CheckCircle2 size={20} />} color="#059669" hint="Selected report period" />
            <KpiCard size="compact" label="Work orders in progress" value={report.inProgressCount} icon={<TimerReset size={20} />} color="#dc2626" hint="Current fleet status" />
            <KpiCard size="compact" label="Fleet availability" value={report.maintenanceAvailability === null ? "Unavailable" : `${report.maintenanceAvailability}%`} icon={<Truck size={20} />} color="#2563eb" hint="Current fleet status" />
          </div>
        </>
      )}
      <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="completed-service-records-title">
        <div className="border-b border-[var(--color-divider)] px-5 py-4">
          <h2 id="completed-service-records-title" className="text-base font-bold text-[var(--color-text-primary)]">Completed maintenance work</h2>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Completed work orders during {maintenanceReportPeriodLabel}.</p>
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
            <p role="status" className="py-6 text-sm text-[var(--color-text-secondary)]">Loading maintenance work…</p>
          ) : completedServices.length === 0 ? (
            <p className="py-6 text-sm text-[var(--color-text-secondary)]">No completed work orders were found for this period.</p>
          ) : (
            <>
              <DataTable
                data={paginatedCompletedServices}
                getRowKey={(task) => task.id}
                minWidth="900px"
                emptyMessage="No completed work orders match this search."
                columns={[
                  { key: "work-order", header: "Work order", width: "18%", render: (task) => <span className="font-semibold">{task.workOrderNumber ?? task.logNumber ?? task.id}</span> },
                  { key: "vehicle", header: "Vehicle", width: "17%", render: (task) => <span className="font-semibold">{vehicleById.get(task.vehicleId)?.plateNumber ?? task.vehicleId}</span> },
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
            <h2 id="scheduled-report-history-title" className="text-base font-bold text-[var(--color-text-primary)]">Scheduled report history</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {dailyOperationalSnapshots.length > 0
                ? `Daily fleet operation snapshots · Latest: ${dailyOperationalSnapshots[0].periodKey}`
                : "Daily fleet operation snapshots, generated at 7:00 AM Manila time."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {dailyOperationalSnapshots.length > 0
                ? `${dailyOperationalSnapshots.length} saved`
                : scheduledReportsLoading ? "Loading..." : scheduledReportsError ? "Unavailable" : "0 saved"}
            </span>
            <button
              type="button"
              aria-expanded={scheduledReportsOpen}
              aria-controls="scheduled-report-history-content"
              onClick={() => setScheduledReportsOpen((open) => !open)}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]"
            >
              {scheduledReportsOpen ? "Hide" : "View"}
            </button>
          </div>
        </div>
        {scheduledReportsOpen && <div id="scheduled-report-history-content" className="space-y-3 border-t border-[var(--color-divider)] p-5">
          {scheduledReportsLoading ? <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading scheduled reports...</p> : null}
          {scheduledReportsError ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{scheduledReportsError}</p> : null}
          {!scheduledReportsLoading && !scheduledReportsError && dailyOperationalSnapshots.length === 0 ? (
                  <p className="py-4 text-sm text-[var(--color-text-secondary)]">No daily operations snapshots have been generated yet.</p>
          ) : null}
          {dailyOperationalSnapshots.slice(0, scheduledReportsVisibleCount).map((scheduledReport) => {
            const data = scheduledReport.data;
            return (
              <article key={scheduledReport.id} className="border-t border-[var(--color-divider)] py-4 first:border-t-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-[var(--color-text-primary)]">Daily fleet operations</h3>
                    <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Period {scheduledReport.periodKey} | Generated {new Date(scheduledReport.generatedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">Scheduled</span>
                </div>
                <dl className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <div><dt className="text-xs text-[var(--color-text-secondary)]">Overdue work orders</dt><dd className="mt-1 text-xl font-bold text-red-700">{Number(data.overdueWorkOrders ?? 0)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-text-secondary)]">Vehicles under maintenance</dt><dd className="mt-1 text-xl font-bold text-[var(--color-text-primary)]">{Number(data.vehiclesUnderMaintenance ?? 0)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-text-secondary)]">Open fuel anomalies</dt><dd className="mt-1 text-xl font-bold text-amber-700">{Number(data.openFuelAnomalies ?? 0)}</dd></div>
                </dl>
              </article>
            );
          })}
          {dailyOperationalSnapshots.length > 10 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-divider)] pt-3">
              <p className="text-sm text-[var(--color-text-secondary)]">Showing {Math.min(scheduledReportsVisibleCount, dailyOperationalSnapshots.length)} of {dailyOperationalSnapshots.length} saved reports.</p>
              <div className="flex gap-2">
                {scheduledReportsVisibleCount > 10 ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount(10)} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show latest 10</button>
                ) : null}
                {scheduledReportsVisibleCount < dailyOperationalSnapshots.length ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount((count) => Math.min(count + 10, dailyOperationalSnapshots.length))} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show 10 more</button>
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
                <h2 className="text-base font-bold text-[var(--color-text-primary)]">Work Order Status Summary</h2>
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Current status of work orders recorded in the selected period, including cancelled.</p>
              </div>
              <PieChart className="h-5 w-5 text-[#1a1f6e]" />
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
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">Upcoming Maintenance</h2>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Prioritized maintenance schedule</p>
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
                statuses={upcomingStatusOptions}
                selectedStatuses={upcomingStatusFilters}
                onStatusChange={(statuses) => {
                  setUpcomingStatusFilters(statuses);
                  setUpcomingPage(1);
                }}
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
                  setUpcomingStatusFilters([]);
                  setUpcomingVehicleFilter("All");
                  setUpcomingMechanicFilter("All");
                  setUpcomingDateFrom("");
                  setUpcomingDateTo("");
                  setUpcomingSort("date-desc");
                  setUpcomingPage(1);
                  setUpcomingFilterOpen(false);
                }}
                legendTitle="Upcoming Maintenance Legend"
                activeCount={upcomingActiveFilterCount}
                statusCounts={upcomingStatusCounts}
              >
                <div className="grid gap-3">
                  <FilterSelect
                    label="Sort by"
                    ariaLabel="Sort upcoming maintenance"
                    value={upcomingSort}
                    onChange={(value) => { setUpcomingSort(value as UpcomingSort); setUpcomingPage(1); }}
                    options={[
                      { value: "date-desc", label: "Date: Newest" },
                      { value: "date-asc", label: "Date: Oldest" },
                      { value: "vehicle-asc", label: "Vehicle: A to Z" },
                      { value: "vehicle-desc", label: "Vehicle: Z to A" },
                      { value: "status-asc", label: "Status: A to Z" },
                      { value: "status-desc", label: "Status: Z to A" },
                    ]}
                  />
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
                </div>
              </FilterDropdown>
            }
          />
          <DataTable
            data={paginatedUpcoming}
            getRowKey={(task) => task.id}
            minWidth="760px"
            emptyMessage={upcomingSearch || upcomingStatusFilters.length || upcomingVehicleFilter !== "All" || upcomingMechanicFilter !== "All" || upcomingDateFrom || upcomingDateTo
              ? "No upcoming maintenance matches the current filters."
              : "No upcoming maintenance found for this period."}
            columns={[
              {
                key: "vehicle",
                header: "Vehicle",
                width: "18%",
                render: (task) => {
                  const vehicle = vehicleById.get(task.vehicleId);
                  return <span className="font-semibold">{vehicle?.plateNumber ?? vehicle?.value ?? task.vehicleId}</span>;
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
                header: "Date",
                width: "18%",
                render: (task) => task.startReferenceDate || task.date || "Not scheduled",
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
