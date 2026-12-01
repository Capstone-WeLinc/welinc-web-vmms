import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Droplet,
  PhilippinePeso,
  PieChart,
  RefreshCw,
  TimerReset,
  Truck,
  TrendingUp,
} from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import {
  DataTable,
  DropdownSelect,
  ExportButton,
  FilterDropdown,
  KpiCard,
  Pagination,
  SearchInput,
  SortSelect,
  MaintenanceStatusBadge,
  TableToolbar,
} from "../../components/ui";
import FleetWideFuelReport from "../FuelManagement/components/FleetWideFuelReport";
import FuelCostSummary from "../FuelManagement/components/FuelCostSummary";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import {
  auditMaintenanceReportExport,
  getAllMaintenanceCostingDashboard,
  getMaintenanceCostingDashboard,
  type MaintenanceCostingDashboard,
} from "../../lib/api/costingService";
import {
  getFuelReport,
  recordFuelReportExport,
  type FuelReport,
  type FuelReportExportFilters,
  type FuelReportExportView,
} from "../../lib/api/fuelService";
import { getScheduledFleetReports, type ScheduledFleetReport } from "../../lib/api/scheduledReportsService";
import { exportRowsToCsv, exportRowsToExcel, printRowsAsPdf } from "../../lib/utils/frontendExport";
import { excludeVoidedFuelFillUps, summarizeFuelEfficiency } from "../FuelManagement/fuelReportData";
import { isInProgressWorkOrder } from "../../lib/utils/workOrders";
import {
  getManilaDateKey,
  getManilaReportDateRange,
  isInManilaReportDateRange,
  isValidTimeFilter,
} from "../../lib/utils/reportDateRange";
import { timeFilterOptions, type TimeFilterValue } from "../../lib/utils/timeFilters";
import { MaintenanceStatus, maintenanceStatusLabels, type MaintenanceTask } from "../../types/maintenance";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const parseMoney = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value !== "string") return 0;
  const parsed = Number(value.replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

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
  let offset = 0;
  const gradient = total
    ? rows
        .map((row) => {
          const start = offset;
          const end = offset + (row.count / total) * 100;
          offset = end;
          return `${row.color} ${start}% ${end}%`;
        })
        .join(", ")
    : "#e2e8f0 0% 100%";

  return (
    <div className="grid gap-5 p-5 md:grid-cols-[12rem_1fr] md:items-center">
      <div className="relative mx-auto h-44 w-44 rounded-full" style={{ background: `conic-gradient(${gradient})` }}>
        <div className="absolute inset-6 flex flex-col items-center justify-center rounded-full bg-white text-center">
          <span className="text-3xl font-extrabold text-slate-950">{total}</span>
          <span className="text-xs font-bold uppercase text-slate-500">Orders</span>
        </div>
      </div>
      <div className="space-y-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-semibold text-slate-700">
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: row.color }} />
              {row.label}
            </span>
            <span className="font-bold text-slate-950">{row.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type FuelReportTab = "fleet-wide" | "per-vehicle" | "anomaly-log";
type ReportTab = "maintenance" | "fuel";

export default function MaintenanceReports() {
  const [data, setData] = useState<VmmsDashboardData>({ schedules: [], vehicles: [], garages: [] });
  const [fuelReport, setFuelReport] = useState<FuelReport | null>(null);
  const [fuelLoading, setFuelLoading] = useState(true);
  const [fuelError, setFuelError] = useState<string | null>(null);
  const [fuelReportReload, setFuelReportReload] = useState(0);
  const [fuelExportError, setFuelExportError] = useState<string | null>(null);
  const [fuelExporting, setFuelExporting] = useState(false);
  const [reportTab, setReportTab] = useState<ReportTab>("maintenance");
  const [fuelReportTab, setFuelReportTab] = useState<FuelReportTab>("fleet-wide");
  const [loading, setLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [dashboardReload, setDashboardReload] = useState(0);
  const [maintenanceCosting, setMaintenanceCosting] = useState<MaintenanceCostingDashboard | null>(null);
  const [maintenanceCostingLoading, setMaintenanceCostingLoading] = useState(true);
  const [maintenanceCostingError, setMaintenanceCostingError] = useState<string | null>(null);
  const [maintenanceCostingReload, setMaintenanceCostingReload] = useState(0);
  const [maintenanceExportError, setMaintenanceExportError] = useState<string | null>(null);
  const [maintenanceExporting, setMaintenanceExporting] = useState(false);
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
  const [timeFilter, setTimeFilter] = useState<TimeFilterValue>("all");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [scheduledReports, setScheduledReports] = useState<ScheduledFleetReport[]>([]);
  const [scheduledReportsLoading, setScheduledReportsLoading] = useState(true);
  const [scheduledReportsError, setScheduledReportsError] = useState<string | null>(null);
  const [scheduledReportsReload, setScheduledReportsReload] = useState(0);
  const [scheduledReportsVisibleCount, setScheduledReportsVisibleCount] = useState(10);
  const [scheduledReportsOpen, setScheduledReportsOpen] = useState(false);

  const selectedDateRange = useMemo(
    () => getManilaReportDateRange(timeFilter, customDateFrom, customDateTo),
    [customDateFrom, customDateTo, timeFilter],
  );
  const invalidCustomPeriod = !isValidTimeFilter(timeFilter, customDateFrom, customDateTo);
  const resetMaintenanceCostingForPeriod = () => {
    setMaintenanceCosting(null);
    setMaintenanceCostingError(null);
    setMaintenanceCostingLoading(true);
    setIsExportMenuOpen(false);
  };
  const retryMaintenanceCosting = () => {
    resetMaintenanceCostingForPeriod();
    setMaintenanceCostingReload((value) => value + 1);
  };

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setDashboardError(null);
    try {
      setData(await getVmmsDashboardData());
    } catch {
      setDashboardError("Unable to load maintenance schedules, vehicles, and garages. Retry to load the report.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [dashboardReload, loadDashboard]);

  useEffect(() => {
    let active = true;
    if (invalidCustomPeriod) {
      setMaintenanceCosting(null);
      setMaintenanceCostingError(null);
      setMaintenanceCostingLoading(false);
      return () => { active = false; };
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMaintenanceCostingLoading(true);
    setMaintenanceCosting(null);
    setMaintenanceCostingError(null);
    const request = timeFilter === "all"
      ? getAllMaintenanceCostingDashboard()
      : selectedDateRange
        ? getMaintenanceCostingDashboard(selectedDateRange.from, selectedDateRange.to)
        : Promise.reject(new Error("A valid maintenance report period is required."));
    request
      .then((result) => { if (active) setMaintenanceCosting(result); })
      .catch(() => {
        if (active) setMaintenanceCostingError("Unable to load completed maintenance costs for this period. Retry to load the report.");
      })
      .finally(() => { if (active) setMaintenanceCostingLoading(false); });
    return () => { active = false; };
  }, [invalidCustomPeriod, maintenanceCostingReload, selectedDateRange, timeFilter]);

  useEffect(() => {
    let active = true;
    // Refresh the loading and error state for each explicit scheduled-report reload.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setScheduledReportsLoading(true);
    setScheduledReportsError(null);
    getScheduledFleetReports()
      .then((reports) => { if (active) setScheduledReports(reports); })
      .catch((error) => {
        if (active) setScheduledReportsError(error instanceof Error ? error.message : "Unable to load scheduled reports.");
      })
      .finally(() => { if (active) setScheduledReportsLoading(false); });
    return () => { active = false; };
  }, [scheduledReportsReload]);

  useEffect(() => {
    let active = true;
    if (invalidCustomPeriod) {
      setFuelReport(null);
      setFuelError("Choose a valid date range to load fuel reports.");
      setFuelExportError(null);
      setFuelLoading(false);
      return () => { active = false; };
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFuelLoading(true);
    setFuelReport(null);
    setFuelError(null);
    setFuelExportError(null);
    getFuelReport(selectedDateRange?.from, selectedDateRange?.to)
      .then((result) => { if (active) setFuelReport(result); })
      .catch((error) => {
        if (active) setFuelError(error instanceof Error ? error.message : "Unable to load fuel reports.");
      })
      .finally(() => { if (active) setFuelLoading(false); });
    return () => { active = false; };
  }, [fuelReportReload, invalidCustomPeriod, selectedDateRange, timeFilter]);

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

  const completedCostRecords = useMemo(
    () =>
      maintenanceCosting?.trucks.flatMap((truck) =>
        truck.records.map((record) => ({ truck, record })),
      ) ?? [],
    [maintenanceCosting],
  );

  const report = useMemo(() => {
    const today = getManilaDateKey(new Date());
    const nextSevenDays = today ? new Date(`${today}T00:00:00.000Z`) : null;
    nextSevenDays?.setUTCDate(nextSevenDays.getUTCDate() + 7);
    const nextSevenDaysKey = nextSevenDays?.toISOString().slice(0, 10);
    const upcomingStatuses: MaintenanceStatus[] = [
      MaintenanceStatus.PENDING,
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
    const maxStatusCount = Math.max(
      ...Object.values(MaintenanceStatus).map(
        (status) => filteredReportSchedules.filter((task) => task.status === status).length,
      ),
      1,
    );
    const statusBreakdown = Object.values(MaintenanceStatus).map((status) => ({
      status,
      count: filteredReportSchedules.filter((task) => task.status === status).length,
      width: (filteredReportSchedules.filter((task) => task.status === status).length / maxStatusCount) * 100,
    }));
    const upcomingThisWeek = upcoming.filter((task) => {
      const due = getManilaDateKey(task.startReferenceDate || task.date);
      return Boolean(today && nextSevenDaysKey && due && due >= today && due <= nextSevenDaysKey);
    });

    return {
      upcoming,
      upcomingThisWeek,
      active,
      inProgressCount: inProgressOrders.length,
      maintenanceCost: maintenanceCosting?.totalMaintenanceCosts ?? null,
      completedRecordCount: completedCostRecords.length,
      maintenanceAvailability,
      statusBreakdown,
    };
  }, [completedCostRecords.length, data.schedules, data.vehicles, filteredReportSchedules, maintenanceCosting]);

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

  const upcomingTotalPages = Math.max(1, Math.ceil(filteredUpcoming.length / upcomingPageSize));
  const paginatedUpcoming = filteredUpcoming.slice(
    (upcomingPage - 1) * upcomingPageSize,
    upcomingPage * upcomingPageSize,
  );

  const reportExportHeaders = [
    "Selected Period",
    "Cost Date Basis",
    "Work Order",
    "Vehicle",
    "Completed Date",
    "Maintenance Type",
    "Mechanic",
    "Parts Cost",
    "Labor Cost",
    "Total Cost",
  ];
  const maintenanceExportRows = completedCostRecords.map(({ truck, record }) => {
    return [
      `${maintenanceCosting?.period.from ?? ""} to ${maintenanceCosting?.period.to ?? ""}`,
      "Completion date",
      record.workOrderNumber,
      truck.plateNumber,
      getManilaDateKey(record.completedAt) ?? "",
      record.type,
      record.mechanicName,
      record.partsCost ?? "",
      record.laborCost ?? "",
      record.totalCost,
    ];
  });
  const reportExportRows = maintenanceExportRows;
  const canExportMaintenanceReport = Boolean(
    maintenanceCosting &&
      !maintenanceCostingLoading &&
      !maintenanceCostingError &&
      !invalidCustomPeriod &&
      maintenanceExportRows.length,
  );
  const auditMaintenanceExport = async (format: "CSV" | "XLS" | "PDF") => {
    if (!maintenanceCosting) return false;
    try {
      await auditMaintenanceReportExport(
        maintenanceCosting.period.from,
        maintenanceCosting.period.to,
        format,
      );
      return true;
    } catch {
      setMaintenanceExportError("The export could not be recorded, so no file was generated. Retry the export.");
      return false;
    }
  };
  const exportReportsCsv = async () => {
    if (!canExportMaintenanceReport || !maintenanceCosting) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    try {
      if (!(await auditMaintenanceExport("CSV"))) return;
      exportRowsToCsv(
        `maintenance-completed-costs-${maintenanceCosting.period.from}-to-${maintenanceCosting.period.to}.csv`,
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
    if (!canExportMaintenanceReport || !maintenanceCosting) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    try {
      if (!(await auditMaintenanceExport("XLS"))) return;
      exportRowsToExcel(
        `maintenance-completed-costs-${maintenanceCosting.period.from}-to-${maintenanceCosting.period.to}.xls`,
        reportExportHeaders,
        reportExportRows,
      );
    } catch {
      setMaintenanceExportError("Unable to generate the Excel export. Retry the export.");
    } finally {
      setMaintenanceExporting(false);
    }
  };
  const exportReportsPdf = () => {
    if (!canExportMaintenanceReport || !maintenanceCosting) return;
    setMaintenanceExportError(null);
    setMaintenanceExporting(true);
    const opened = printRowsAsPdf(
      `Maintenance Completed Costs (${maintenanceCosting.period.from} to ${maintenanceCosting.period.to})`,
      reportExportHeaders,
      reportExportRows,
      undefined,
      async () => {
        const recorded = await auditMaintenanceExport("PDF");
        setMaintenanceExporting(false);
        return recorded;
      },
    );
    if (!opened) setMaintenanceExporting(false);
  };

  const fuelAnomalies = fuelReport?.anomalies ?? [];
  const anomalyExportHeaders = ["Vehicle", "Fill-up Date", "Detected At", "Severity", "Status", "Note"];
  const anomalyExportRows = fuelAnomalies.map((item) => [
    item.vehicle.plateNumber,
    item.fillUp.entryDate ?? item.fillUp.date ?? "Unavailable",
    new Intl.DateTimeFormat("en-PH", {
      timeZone: "Asia/Manila",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(item.createdAt)),
    item.severity,
    item.status,
    item.note ?? "No note",
  ]);
  const filteredFuelFillUps = useMemo(
    () => excludeVoidedFuelFillUps(fuelReport?.entries ?? []),
    [fuelReport],
  );

  const fuelReportPeriodLabel =
    timeFilter === "custom"
      ? `${customDateFrom || "..."} - ${customDateTo || "..."}`
      : timeFilterOptions.find((option) => option.value === timeFilter)?.label ?? "All Time";
  const fuelReportSummary = useMemo(() => {
    const efficiency = summarizeFuelEfficiency(filteredFuelFillUps);
    return {
      fillUps: filteredFuelFillUps.length,
      liters: filteredFuelFillUps.reduce((total, entry) => total + entry.liters, 0),
      cost: filteredFuelFillUps.reduce((total, entry) => total + entry.totalCost, 0),
      ...efficiency,
    };
  }, [filteredFuelFillUps]);
  const exportFuelReport = useCallback(async (
    format: "csv" | "excel" | "pdf" | "print",
    view: FuelReportExportView,
    filters: FuelReportExportFilters = {},
  ) => {
    if (!fuelReport || fuelLoading || fuelError || invalidCustomPeriod || fuelExporting) return false;
    setFuelExportError(null);
    setFuelExporting(true);
    try {
      await recordFuelReportExport({
        format,
        from: selectedDateRange?.from ?? fuelReport.reportPeriod.from ?? undefined,
        to: selectedDateRange?.to ?? fuelReport.reportPeriod.to ?? undefined,
        view,
        filters: {
          periodPreset: timeFilter.toUpperCase(),
          ...filters,
        },
      });
      return true;
    } catch (error) {
      setFuelExportError(error instanceof Error ? error.message : "Unable to authorize the fuel report export.");
      return false;
    } finally {
      setFuelExporting(false);
    }
  }, [fuelError, fuelExporting, fuelLoading, fuelReport, invalidCustomPeriod, selectedDateRange, timeFilter]);
  const fuelReportUnavailable = fuelLoading || Boolean(fuelError) || !fuelReport || invalidCustomPeriod;

  return (
    <div className="space-y-6 pt-6">
      <PageHeader
        icon={BarChart3}
        title={reportTab === "maintenance" ? "MAINTENANCE REPORTS" : "FUEL REPORTS"}
        subtitle={reportTab === "maintenance" ? "Upcoming schedules, verified completed costs, and VMMS maintenance availability" : "Fuel costs, efficiency, and anomaly reporting"}
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <SortSelect
              label="Time-Based Filters"
              value={timeFilter}
              onChange={(value: string) => {
                setTimeFilter(value as TimeFilterValue);
                resetMaintenanceCostingForPeriod();
                setUpcomingPage(1);
              }}
              options={timeFilterOptions}
              className="w-44"
            />
            {timeFilter === "custom" ? (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Maintenance report custom date from"
                  value={customDateFrom}
                  onChange={(event) => {
                    setCustomDateFrom(event.target.value);
                    resetMaintenanceCostingForPeriod();
                    setUpcomingPage(1);
                  }}
                  className="h-10 rounded-xl border border-[#c8ced8] bg-white px-3 text-sm font-semibold text-[#141827] outline-none focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10"
                />
                <input
                  type="date"
                  aria-label="Maintenance report custom date to"
                  value={customDateTo}
                  onChange={(event) => {
                    setCustomDateTo(event.target.value);
                    resetMaintenanceCostingForPeriod();
                    setUpcomingPage(1);
                  }}
                  className="h-10 rounded-xl border border-[#c8ced8] bg-white px-3 text-sm font-semibold text-[#141827] outline-none focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10"
                />
              </div>
            ) : null}
            {reportTab === "maintenance" ? (
              <ExportButton
                open={isExportMenuOpen}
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
            ) : null}
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1" role="tablist" aria-label="Report type">
        <button
          type="button"
          id="report-tab-maintenance"
          role="tab"
          aria-selected={reportTab === "maintenance"}
          aria-controls="report-panel-maintenance"
          tabIndex={reportTab === "maintenance" ? 0 : -1}
          onClick={() => {
            setReportTab("maintenance");
            setIsExportMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              setReportTab("fuel");
              setIsExportMenuOpen(false);
              document.getElementById("report-tab-fuel")?.focus();
            }
          }}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "maintenance" ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"}`}
        >
          Maintenance Reports
        </button>
        <button
          type="button"
          id="report-tab-fuel"
          role="tab"
          aria-selected={reportTab === "fuel"}
          aria-controls="report-panel-fuel"
          tabIndex={reportTab === "fuel" ? 0 : -1}
          onClick={() => {
            setReportTab("fuel");
            setIsExportMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              setReportTab("maintenance");
              setIsExportMenuOpen(false);
              document.getElementById("report-tab-maintenance")?.focus();
            }
          }}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${reportTab === "fuel" ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"}`}
        >
          Fuel Reports
        </button>
      </div>

      <div id="report-panel-maintenance" role="tabpanel" aria-labelledby="report-tab-maintenance" hidden={reportTab !== "maintenance"} className="space-y-6">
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
      {maintenanceCostingError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{maintenanceCostingError}</span>
          <button
            type="button"
            onClick={retryMaintenanceCosting}
            disabled={maintenanceCostingLoading}
            className="rounded-md border border-red-400 px-3 py-1.5 font-semibold disabled:opacity-50"
          >
            {maintenanceCostingLoading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}
      {maintenanceExporting && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Recording export scope and preparing file…</p>}
      {maintenanceExportError && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{maintenanceExportError}</p>}
      {!loading && !dashboardError && !invalidCustomPeriod && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            <KpiCard label="Upcoming Maintenance" value={report.upcoming.length} icon={<CalendarClock size={20} />} color="#7c3aed" />
            <KpiCard label="Completed Services" value={maintenanceCostingLoading ? "Loading…" : maintenanceCostingError || !maintenanceCosting ? "Unavailable" : report.completedRecordCount} icon={<CheckCircle2 size={20} />} color="#059669" />
            <KpiCard label="Maintenance Cost" value={maintenanceCostingLoading ? "Loading…" : maintenanceCostingError || report.maintenanceCost === null ? "Unavailable" : formatCurrency(report.maintenanceCost)} icon={<PhilippinePeso size={20} />} color="#0f766e" />
            <KpiCard label="Current VMMS Maintenance Work In Progress" value={report.inProgressCount} icon={<TimerReset size={20} />} color="#dc2626" hint="Current VMMS work orders with IN_PROGRESS status, independent of the selected date period" />
            <KpiCard
              label="Current VMMS Maintenance Availability Estimate"
              value={report.maintenanceAvailability === null ? "No active vehicles" : `${report.maintenanceAvailability}%`}
              icon={<Truck size={20} />}
              color="#2563eb"
              hint="Only active vehicles with current IN_PROGRESS VMMS maintenance count as unavailable; excludes VRMS repair state and is independent of the selected date period."
            />
          </div>
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
            <p>Operational summaries use schedule dates; completed cost and exports use completed/verified work by completion date.</p>
            <p className="mt-1">
              Selected operational period: {fuelReportPeriodLabel}
              {maintenanceCosting ? ` (${maintenanceCosting.period.from} to ${maintenanceCosting.period.to})` : ""}.
              {" "}Completed cost and exports use that completion-date range. Current work-in-progress and availability use the live VMMS snapshot. Upcoming-table filters do not affect completed-cost exports.
            </p>
          </div>
          {maintenanceCostingLoading && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading completed and verified maintenance costs for this period…</p>}
          {!maintenanceCostingLoading && !maintenanceCostingError && maintenanceCosting && completedCostRecords.length === 0 && (
            <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
              No completed and verified maintenance records have a completion date in this period.
            </p>
          )}
        </>
      )}
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" aria-labelledby="scheduled-report-history-title">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div>
            <h2 id="scheduled-report-history-title" className="text-base font-bold text-[var(--color-text-primary)]">Scheduled report history</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {scheduledReports.length > 0 ? `${scheduledReports.length} saved reports · Latest: ${scheduledReports[0].periodKey}` : "Daily operations and monthly cost snapshots, generated at 7:00 AM Manila time."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={scheduledReportsOpen}
              aria-controls="scheduled-report-history-content"
              onClick={() => setScheduledReportsOpen((open) => !open)}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]"
            >
              {scheduledReportsOpen ? "Hide history" : "View history"}
            </button>
            <button
              type="button"
              onClick={() => setScheduledReportsReload((value) => value + 1)}
              disabled={scheduledReportsLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)] disabled:opacity-50"
            >
              <RefreshCw size={15} className={scheduledReportsLoading ? "animate-spin" : ""} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>
        {scheduledReportsOpen && <div id="scheduled-report-history-content" className="space-y-3 border-t border-[var(--color-divider)] p-5">
          {scheduledReportsLoading ? <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading scheduled reports...</p> : null}
          {scheduledReportsError ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{scheduledReportsError}</p> : null}
          {!scheduledReportsLoading && !scheduledReportsError && scheduledReports.length === 0 ? (
                  <p className="py-4 text-sm text-[var(--color-text-secondary)]">No scheduled reports have been generated yet. New snapshots will appear here after the next scheduled run.</p>
          ) : null}
          {scheduledReports.slice(0, scheduledReportsVisibleCount).map((scheduledReport) => {
            const isDaily = scheduledReport.reportType === "daily-operations";
            const data = scheduledReport.data;
            return (
              <article key={scheduledReport.id} className="border-t border-[var(--color-divider)] py-4 first:border-t-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-[var(--color-text-primary)]">{isDaily ? "Daily fleet operations" : "Monthly fleet costs"}</h3>
                    <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Period {scheduledReport.periodKey} | Generated {new Date(scheduledReport.generatedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">Scheduled</span>
                </div>
                {isDaily ? (
                  <dl className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Overdue work orders</dt><dd className="mt-1 text-xl font-bold text-red-700">{Number(data.overdueWorkOrders ?? 0)}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Vehicles under maintenance</dt><dd className="mt-1 text-xl font-bold text-[var(--color-text-primary)]">{Number(data.vehiclesUnderMaintenance ?? 0)}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Open fuel anomalies</dt><dd className="mt-1 text-xl font-bold text-amber-700">{Number(data.openFuelAnomalies ?? 0)}</dd></div>
                  </dl>
                ) : (
                  <dl className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Maintenance parts</dt><dd className="mt-1 font-bold">{formatCurrency(parseMoney(data.maintenancePartsCost))}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Maintenance labor</dt><dd className="mt-1 font-bold">{formatCurrency(parseMoney(data.maintenanceLaborCost))}</dd></div>
                    <div><dt className="text-xs text-[var(--color-text-secondary)]">Fuel</dt><dd className="mt-1 font-bold">{formatCurrency(parseMoney(data.fuelTotalCost))}</dd></div>
                    <div className="md:col-span-2 xl:col-span-3"><p className="text-sm font-bold text-[var(--color-text-primary)]">Total maintenance: {formatCurrency(parseMoney(data.maintenanceTotalCost))}</p></div>
                  </dl>
                )}
              </article>
            );
          })}
          {scheduledReports.length > 10 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-divider)] pt-3">
              <p className="text-sm text-[var(--color-text-secondary)]">Showing {Math.min(scheduledReportsVisibleCount, scheduledReports.length)} of {scheduledReports.length} saved reports.</p>
              <div className="flex gap-2">
                {scheduledReportsVisibleCount > 10 ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount(10)} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show latest 10</button>
                ) : null}
                {scheduledReportsVisibleCount < scheduledReports.length ? (
                  <button type="button" onClick={() => setScheduledReportsVisibleCount((count) => Math.min(count + 10, scheduledReports.length))} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)]">Show 10 more</button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>}
      </section>

      {!loading && !dashboardError && !invalidCustomPeriod && (
        <>
      <div className="grid gap-4 md:grid-cols-2">
        <KpiCard label="Due Within 7 Days" value={report.upcomingThisWeek.length} icon={<CalendarClock size={20} />} color="#2563eb" />
        <KpiCard label="Active Maintenance Load" value={`${report.active.length} work orders`} icon={<TimerReset size={20} />} color="#0f766e" />
      </div>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="border-b border-[var(--color-divider)] px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[var(--color-text-primary)]">Work Order Status Summary</h2>
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Pending, in-progress, overdue, completed, and cancelled work</p>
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
            sort={
              <SortSelect
                className="w-full sm:w-60"
                value={upcomingSort}
                onChange={(value: string) => {
                  setUpcomingSort(value as UpcomingSort);
                  setUpcomingPage(1);
                }}
                options={[
                  { value: "date-desc", label: "Date - Newest" },
                  { value: "date-asc", label: "Date - Oldest" },
                  { value: "vehicle-asc", label: "Vehicle - A to Z" },
                  { value: "vehicle-desc", label: "Vehicle - Z to A" },
                  { value: "status-asc", label: "Status - A to Z" },
                  { value: "status-desc", label: "Status - Z to A" },
                ]}
              />
            }
            actions={
              <FilterDropdown
                open={upcomingFilterOpen}
                onToggle={() => setUpcomingFilterOpen((current) => !current)}
                statuses={["Pending", "Due", "Overdue", "In Progress", "Completed", "Cancelled"]}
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
                  setUpcomingPage(1);
                  setUpcomingFilterOpen(false);
                }}
                legendTitle="Upcoming Maintenance Legend"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold text-[#141827]">Vehicle</span>
                    <DropdownSelect
                      className="mt-2"
                      value={upcomingVehicleFilter}
                      onChange={(value: string) => {
                        setUpcomingVehicleFilter(value);
                        setUpcomingPage(1);
                      }}
                      label="Vehicle"
                      options={upcomingVehicleOptions.map((option) => ({
                        value: option,
                        label: option === "All" ? "All vehicles" : option,
                      }))}
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-[#141827]">Mechanic</span>
                    <DropdownSelect
                      className="mt-2"
                      value={upcomingMechanicFilter}
                      onChange={(value: string) => {
                        setUpcomingMechanicFilter(value);
                        setUpcomingPage(1);
                      }}
                      label="Mechanic"
                      options={upcomingMechanicOptions.map((option) => ({
                        value: option,
                        label: option === "All" ? "All mechanics" : option,
                      }))}
                    />
                  </label>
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

      <div id="report-panel-fuel" role="tabpanel" aria-labelledby="report-tab-fuel" hidden={reportTab !== "fuel"} className="space-y-6">
      {fuelLoading && <p role="status" className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-secondary)]">Loading fuel reports for {fuelReportPeriodLabel}…</p>}
      {fuelError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          <span>{fuelError}</span>
          <button type="button" onClick={() => setFuelReportReload((value) => value + 1)} className="rounded-md border border-red-300 px-3 py-1.5 font-semibold">Retry</button>
        </div>
      )}
      {fuelExporting && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Authorizing fuel report export…</p>}
      {fuelExportError && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700">{fuelExportError}</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Fill-ups" value={fuelLoading ? "Loading…" : fuelError ? "Unavailable" : fuelReportSummary.fillUps} icon={<Droplet size={20} />} color="#2563eb" hint={fuelReportPeriodLabel} />
        <KpiCard label="Total Liters" value={fuelLoading ? "Loading…" : fuelError ? "Unavailable" : `${fuelReportSummary.liters.toLocaleString()} L`} icon={<Truck size={20} />} color="#059669" hint="Filtered range" />
        <KpiCard label="Fuel Cost" value={fuelLoading ? "Loading…" : fuelError ? "Unavailable" : formatCurrency(fuelReportSummary.cost)} icon={<PhilippinePeso size={20} />} color="#d97706" hint="Filtered range" />
        <KpiCard label="Average Efficiency" value={fuelLoading ? "Loading…" : fuelError ? "Unavailable" : fuelReportSummary.averageEfficiency === null ? "Insufficient Data" : `${fuelReportSummary.averageEfficiency.toFixed(1)} km/L`} icon={<TrendingUp size={20} />} color="#10b981" hint={`${fuelReportSummary.validCycleCount} valid full-tank cycles`} />
      </div>
      {fuelReport && !fuelReport.entries.length && !fuelReport.anomalies.length && <p role="status" className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-secondary)]">No fuel entries or anomalies were found for {fuelReportPeriodLabel}.</p>}

      <section className="space-y-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5" aria-labelledby="fuel-reports-title">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="fuel-reports-title" className="text-2xl font-bold text-[var(--color-text-primary)]">Fuel Reports</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Fuel cost and anomaly reporting for the selected period: {fuelReportPeriodLabel}.
            </p>
          </div>

          <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1" role="group" aria-label="Fuel reports">
            <button
              type="button"
              aria-pressed={fuelReportTab === "fleet-wide"}
              onClick={() => setFuelReportTab("fleet-wide")}
              className={`${fuelReportTab === "fleet-wide" ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)]"} whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium`}
            >
              Fleet-Wide Cost
            </button>
            <button
              type="button"
              aria-pressed={fuelReportTab === "per-vehicle"}
              onClick={() => setFuelReportTab("per-vehicle")}
              className={`${fuelReportTab === "per-vehicle" ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)]"} whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium`}
            >
              Per-Vehicle Summary
            </button>
            <button
              type="button"
              aria-pressed={fuelReportTab === "anomaly-log"}
              onClick={() => setFuelReportTab("anomaly-log")}
              className={`${fuelReportTab === "anomaly-log" ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)]"} whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium`}
            >
              Anomaly Logs
            </button>
          </div>
        </div>

        <div className="min-h-[15.625rem] pt-2">
          {fuelReportTab === "fleet-wide" && (
            <div className="space-y-3">
              <h3 className="text-base font-bold text-[var(--color-text-primary)]">Fleet-wide fuel costs</h3>
              <FleetWideFuelReport
                fillUps={filteredFuelFillUps}
                exportDisabled={fuelReportUnavailable || fuelExporting}
                onExport={(format, filters) => exportFuelReport(format, "FLEET_WIDE", filters)}
              />
            </div>
          )}

          {fuelReportTab === "per-vehicle" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[var(--color-text-primary)]">Fuel cost by vehicle</h3>
                <div className="rounded bg-[var(--color-card-bg-hover)] px-2 py-0.5 font-mono text-xs text-[var(--color-text-secondary)]">
                  {fuelReportPeriodLabel}
                </div>
              </div>
              <FuelCostSummary
                fillUps={filteredFuelFillUps}
                exportDisabled={fuelReportUnavailable || fuelExporting}
                onExport={(format, filters) => exportFuelReport(format, "PER_VEHICLE", filters)}
              />
            </div>
          )}

          {fuelReportTab === "anomaly-log" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[var(--color-text-primary)]">Fuel anomaly log</h3>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={fuelReportUnavailable || fuelExporting || fuelAnomalies.length === 0} onClick={async () => {
                    if (await exportFuelReport("csv", "ANOMALY_LOG")) exportRowsToCsv("fuel-anomalies.csv", anomalyExportHeaders, anomalyExportRows);
                  }} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">{fuelExporting ? "Authorizing…" : "Export CSV"}</button>
                  <button type="button" disabled={fuelReportUnavailable || fuelExporting || fuelAnomalies.length === 0} onClick={async () => {
                    if (await exportFuelReport("excel", "ANOMALY_LOG")) exportRowsToExcel(`fuel-anomalies-${getManilaDateKey(new Date())}.xls`, anomalyExportHeaders, anomalyExportRows);
                  }} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">Export Excel</button>
                  <button type="button" disabled={fuelReportUnavailable || fuelExporting || fuelAnomalies.length === 0} onClick={() => {
                    printRowsAsPdf("Fuel Anomaly Log", anomalyExportHeaders, anomalyExportRows, undefined, () => exportFuelReport("pdf", "ANOMALY_LOG"));
                  }} className="rounded-md border px-3 py-2 text-sm disabled:opacity-50">Export PDF</button>
                </div>
              </div>
              <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b bg-[var(--color-card-bg-hover)]"><th className="p-3">Vehicle</th><th className="p-3">Fill-up date</th><th className="p-3">Detected at</th><th className="p-3">Severity</th><th className="p-3">Status</th><th className="p-3">Note</th></tr></thead>
                  <tbody>
                    {fuelAnomalies.map((item) => (
                      <tr key={item.id} className="border-b last:border-0">
                        <td className="p-3">{item.vehicle.plateNumber}</td>
                        <td className="p-3">{item.fillUp.entryDate ?? item.fillUp.date ?? "Unavailable"}</td>
                        <td className="p-3">{getManilaDateKey(item.createdAt) ?? "Unavailable"} {new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit" }).format(new Date(item.createdAt))}</td>
                        <td className="p-3">{item.severity}</td>
                        <td className="p-3">{item.status}</td>
                        <td className="p-3">{item.note || "No note"}</td>
                      </tr>
                    ))}
                    {!fuelAnomalies.length && <tr><td colSpan={6} className="p-4 text-center text-[var(--color-text-secondary)]">{fuelReportUnavailable ? "Fuel anomaly data is unavailable for this period." : "No anomaly history for this period."}</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
