import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Ban, ClipboardCheck, Eye, FileText, KeyRound, ListChecks, Pencil, ShieldCheck, Wrench } from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import MaintenanceLogDetailsPage, {
  type MaintenanceLogAction,
  type MaintenanceLogDetail,
} from "./components/ViewModal";
import EditModal from "./components/EditModal";
import { getCurrentUser } from "../../lib/api/authService";
import type { UserRecord } from "../../lib/api/authService";
import {
  getMaintenanceSchedules,
  reviewMaintenanceScheduleCancellation,
  reviewMaintenanceLogUnlock,
  unlockMaintenanceLog,
  updateMaintenanceLog,
  voidMaintenanceLog,
  type MaintenanceLogEditValues,
} from "../../lib/api/maintenanceService";
import type { MaintenanceTask } from "../../lib/api/maintenanceService";
import { getVehicles, type VehicleOption } from "../../lib/api/vehicleService";
import { getGarages } from "../../lib/api/locationService";
import { isMechanicRole } from "../../lib/utils/permissions";
import { standaloneTypographyStyles } from "../../lib/utils/standaloneTypography";
import {
  MaintenanceStatus as MaintenanceStatusEnum,
} from "../../types/maintenance";
import {
  ActionMenu,
  ConfirmationModal,
  DataTable,
  DatePeriodFilter,
  ExportButton,
  FilterDropdown,
  MaintenanceStatusBadge,
  Pagination,
  SearchInput,
  ToastNotification,
} from "../../components/ui";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { getMaintenanceCostPeriod, type MaintenanceCostHalf, type MaintenanceCostPeriodType } from "../../lib/utils/maintenanceCostingPeriod";
import { getManilaDateKey } from "../../lib/utils/reportDateRange";

type MaintenanceClass = "Preventive" | "Repair";
type MaintenanceStatus = "Completed" | "Cancelled" | "Voided" | "Flagged";

interface MaintenanceLog extends MaintenanceLogDetail {
  id: string;
  cancellations: NonNullable<MaintenanceTask["cancellations"]>;
  maintenanceLogUnlockRequests: NonNullable<MaintenanceTask["maintenanceLogUnlockRequests"]>;
}

interface ToastState {
  type: "success" | "error" | "warning" | "info";
  message: string;
}

type LogConfirmation = {
  action: "unlock" | "void" | "bulk-void" | "approve-void" | "reject-void" | "approve-unlock" | "reject-unlock";
  log: MaintenanceLog;
  requestId?: string;
  logIds?: string[];
};

type PendingReviewFilter = "all" | "void" | "unlock" | null;

const MAINTENANCE_PERIOD_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "bimonthly", label: "Every 2 months" },
  { value: "semiannual", label: "Semi-annually" },
  { value: "annual", label: "Annually" },
  { value: "custom", label: "Custom range" },
  { value: "all", label: "All records" },
];

const logStatusOptions: MaintenanceStatus[] = ["Completed", "Cancelled", "Voided", "Flagged"];
const statusOptions = [...logStatusOptions];

const formatCurrency = (value: number) => `₱${value.toLocaleString()}`;
const formatOdometer = (value: number) => `${value.toLocaleString()} km`;
const formatTitleCase = (value?: string | null) =>
  (value ?? "").trim().replace(/[_]+/g, " ").toLocaleLowerCase().replace(/(^|[\s-])([a-z])/g, (_match, separator: string, letter: string) => `${separator}${letter.toLocaleUpperCase()}`);
const formatAccountType = (value?: string | null) => {
  if (!value) return "N/A";
  if (value === "IN_HOUSE") return "In-house";
  if (value === "OUTSOURCED") return "Outsourced";
  return formatTitleCase(value);
};

const getPendingVoidRequest = (log: MaintenanceLog) =>
  log.cancellations.find((entry) => entry.reviewStatus === "PENDING");

const isVoidRequestEligible = (log: MaintenanceLog) =>
  log.isFormalLog &&
  log.status === "Completed" &&
  !getPendingVoidRequest(log) &&
  !log.maintenanceLogUnlockRequests.some((request) => request.reviewStatus === "PENDING");

const normalizeStatus = (status?: string): MaintenanceStatus | null => {
  const normalized = status?.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (normalized === MaintenanceStatusEnum.COMPLETED) return "Completed";
  if (normalized === MaintenanceStatusEnum.CANCELLED) return "Cancelled";
  if (normalized === "FLAGGED") return "Flagged";
  return null;
};

const classifyMaintenance = (maintenanceClass?: string): MaintenanceClass => {
  return maintenanceClass === "REPAIR" ? "Repair" : "Preventive";
};

const readNumber = (task: MaintenanceTask, keys: string[]) => {
  const source = task as unknown as Record<string, unknown>;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number") return value;
    if (typeof value === "string") {
      const parsed = Number(value.replace(/[^\d.-]/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
};

const readProgress = (task: MaintenanceTask) => {
  const progress = task.workOrderProgress;
  if (!progress || typeof progress !== "object") return null;
  return progress as {
    maintenanceClass?: string;
    laborCost?: string | number;
    serviceOdometerReading?: number | string;
    inspectionItems?: Array<{ id?: string; label?: string; text?: string; status?: string; note?: string }>;
    checklist?: Array<{ id?: string; label?: string; text?: string; status?: string; note?: string }>;
    maintenanceRemarks?: string;
    executionItems?: Array<{
      id?: string;
      label?: string;
      text?: string;
      status?: string;
      note?: string;
      partsUsed?: string;
      partsCost?: string;
      quantity?: string | number;
      attachments?: unknown[];
    }>;
    partDetails?: Record<string, {
      partsUsed?: string;
      quantity?: string | number;
      materialCost?: string | number;
      attachments?: unknown[];
    }>;
    execution?: {
      done?: boolean;
      remarks?: string;
      maintenanceRemarks?: string;
      technicianSignature?: string;
      items?: Array<{
        id?: string;
        label?: string;
        text?: string;
        status?: string;
        note?: string;
        partsUsed?: string;
        partsCost?: string;
        quantity?: string | number;
        attachments?: unknown[];
      }>;
    };
    chiefMechanic?: string;
    approvalStatus?: string;
  };
};

const parseCost = (value?: string) => {
  if (!value) return 0;
  const parsed = Number(value.replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

const uniqueProgressItems = <T extends { id?: string }>(items: T[]) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.id) return true;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
};

const getVehiclePlateNumber = (
  vehicleId: string | undefined,
  vehicles: VehicleOption[],
) => {
  if (!vehicleId) return "Unassigned";
  const vehicle = vehicles.find(
    (item) =>
      item.id === vehicleId ||
      item.value === vehicleId ||
      item.plateNumber === vehicleId,
  );
  return vehicle?.plateNumber ?? vehicle?.value ?? vehicleId;
};

const mapScheduleToLog = (
  task: MaintenanceTask,
  garageNames: Record<string, string>,
  vehicles: VehicleOption[],
): MaintenanceLog | null => {
  const status = normalizeStatus(task.status);
  if (!status || (!task.logNumber?.trim() && status !== "Cancelled")) return null;
  const isFormalLog = Boolean(task.logNumber?.trim());
  const cancellations = task.cancellations ?? [];
  const isVoidedLog = isFormalLog && cancellations.some(
    (request) => request.reviewStatus === "APPROVED" && request.previousStatus === "COMPLETED",
  );
  const relatedPlateNumber = (
    task as MaintenanceTask & { vehicle?: { plateNumber?: string } }
  ).vehicle?.plateNumber;
  const relatedVehicle = vehicles.find((vehicle) =>
    vehicle.id === task.vehicleId || vehicle.value === task.vehicleId || vehicle.plateNumber === task.vehicleId,
  );
  const progress = readProgress(task);
  const checklist = uniqueProgressItems(progress?.inspectionItems ?? progress?.checklist ?? []);
  const execution = progress?.execution;
  const executionItems = uniqueProgressItems(progress?.executionItems ?? execution?.items ?? []);
  const partDetails = progress?.partDetails ?? {};
  const makeCostLine = (item: (typeof executionItems)[number]) => {
    const details = item.id ? partDetails[item.id] : undefined;
    const partsUsed = details?.partsUsed?.trim() || item.partsUsed?.trim() || "";
    const rawQuantity = details?.quantity ?? item.quantity;
    const quantity = Number(rawQuantity);
    const safeQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : null;
    const unitPrice = parseCost(String(details?.materialCost ?? item.partsCost ?? "0"));
    return {
      item: item.label?.trim() || item.text?.trim() || "Checklist item",
      partsUsed: partsUsed || "Not recorded",
      quantity: safeQuantity == null ? "Not recorded" : String(safeQuantity),
      unitPrice,
      lineTotal: safeQuantity == null ? 0 : Math.round((safeQuantity * unitPrice + Number.EPSILON) * 100) / 100,
    };
  };
  const hasMaterialDetail = (item: (typeof executionItems)[number]) => {
    const details = item.id ? partDetails[item.id] : undefined;
    return Boolean(
      details?.partsUsed?.trim() ||
      item.partsUsed?.trim() ||
      details?.materialCost != null ||
      item.partsCost != null ||
      (Array.isArray(details?.attachments) && details.attachments.length),
    );
  };
  const costBreakdown = progress?.partDetails
    ? executionItems.flatMap((item) => {
        const line = makeCostLine(item);
        return (item.status === "changed" || hasMaterialDetail(item)) && line ? [line] : [];
      })
    : executionItems
        .filter((item) => item.status === "changed" || hasMaterialDetail(item))
        .flatMap((item) => {
          const line = makeCostLine(item);
          return line ? [line] : [];
        });
  const itemizedPartsCost = costBreakdown.reduce((total, line) => total + line.lineTotal, 0);
  const partsSubtotalFromTask = readNumber(task, ["partsCost"]);
  const partsSubtotal =
    partsSubtotalFromTask > 0 || itemizedPartsCost === 0
      ? partsSubtotalFromTask
      : itemizedPartsCost;
  const source = task as unknown as Record<string, unknown>;
  const laborSubtotal =
    source.laborCost != null
      ? readNumber(task, ["laborCost"])
      : parseCost(String(progress?.laborCost ?? ""));
  const derivedTotalCost = partsSubtotal + laborSubtotal;
  const storedTotalCost = source.totalCost;
  const materialCost =
    storedTotalCost != null &&
    (derivedTotalCost === 0 || readNumber(task, ["totalCost"]) === derivedTotalCost)
      ? readNumber(task, ["totalCost"])
      : derivedTotalCost;
  const rawServiceOdometer = Number(progress?.serviceOdometerReading);
  const serviceOdometerReading =
    Number.isFinite(rawServiceOdometer) && rawServiceOdometer > 0
      ? rawServiceOdometer
      : readNumber(task, ["odometerReading", "startingReferenceReadingKm"]);
  const checklistItems = checklist.map((item) => ({
    item: item.label?.trim() || item.text?.trim() || "Checklist item",
    status: item.status || "Not recorded",
    note: item.note || "",
  }));
  const detailExecutionItems = executionItems.map((item) => {
    const line = makeCostLine(item);
    const details = item.id ? partDetails[item.id] : undefined;
    const attachments = Array.isArray(details?.attachments) ? details.attachments :
      Array.isArray(item.attachments) ? item.attachments : [];
    return {
      id: item.id || item.text || "execution-item",
      item: item.label?.trim() || item.text?.trim() || "Checklist item",
      status: item.status || "Not recorded",
      note: item.note || "",
      partsUsed: line?.partsUsed || "Not recorded",
      quantity: line?.quantity || "Not recorded",
      unitPrice: line?.unitPrice || 0,
      lineTotal: line?.lineTotal || 0,
      attachments: attachments.flatMap((attachment, index) => {
        if (typeof attachment === "string") return [{ id: `${item.id}-${index}`, name: attachment }];
        if (!attachment || typeof attachment !== "object") return [];
        const file = attachment as Record<string, unknown>;
        if (typeof file.name !== "string") return [];
        return [{
          id: typeof file.id === "string" ? file.id : `${item.id}-${index}`,
          name: file.name,
          ...(typeof file.storageName === "string" ? { storageName: file.storageName } : {}),
          ...(typeof file.contentType === "string" ? { contentType: file.contentType } : {}),
        }];
      }),
    };
  });

  return {
    id: task.id,
    isFormalLog,
    maintenanceLogUnlockRequests: task.maintenanceLogUnlockRequests ?? [],
    logNumber: task.logNumber?.trim() || task.workOrderNumber || "Cancelled Schedule",
    workOrderNumber: task.workOrderNumber || "Not recorded",
    cancellations,
    plateNo:
      relatedPlateNumber || getVehiclePlateNumber(task.vehicleId, vehicles),
    vehicleModel: relatedVehicle?.model ? formatTitleCase(relatedVehicle.model) : undefined,
    workOrder: task.title || "Untitled work order",
    class: classifyMaintenance(progress?.maintenanceClass),
    date: task.date || "",
    startedAt: task.startedAt ?? null,
    completedAt: task.completedAt ?? null,
    garage: formatTitleCase(task.garageId ? garageNames[task.garageId] ?? task.garageId : "Unassigned"),
    accountType: formatAccountType(task.accountType),
    outsourcedProvider: task.accountType === "OUTSOURCED" ? formatTitleCase(task.outsourcedProvider) : undefined,
    triggerType: task.triggerType || "MANUAL",
    intervalKm: task.intervalKm || "N/A",
    bufferDistanceKm: task.bufferDistanceKm || "N/A",
    odometerReading: serviceOdometerReading,
    laborCost: laborSubtotal,
    partsCost: partsSubtotal,
    status: isVoidedLog && status === "Cancelled" ? "Voided" : status,
    mechanic: task.assignedDriver || "Unassigned",
    chiefMechanic: progress?.chiefMechanic?.trim() || task.chiefMechanic?.trim() || "Not assigned",
    checklistCompleted: checklist.filter((item) => item.status && item.status !== "pending").length,
    checklistTotal: checklist.length,
    checklistItems,
    executionCompleted: executionItems.filter((item) => item.status && item.status !== "pending").length,
    executionTotal: executionItems.length,
    executionItems: detailExecutionItems,
    changedParts: executionItems.filter((item) => item.status === "changed").length,
    materialCost,
    costBreakdown,
    cost: materialCost,
    remarks: progress?.maintenanceRemarks || execution?.maintenanceRemarks || execution?.remarks || "N/A",
    technicianSignature: execution?.technicianSignature?.trim() || "",
    approvalStatus: (task as MaintenanceTask & { approvalStatus?: string }).approvalStatus || "Not recorded",
    unlockRequests: task.maintenanceLogUnlockRequests ?? [],
    cancellationRequests: task.cancellations ?? [],
  };
};

const ClassBadge = ({ value }: { value: MaintenanceClass }) => {
  const isRepair = value === "Repair";
  const Icon = isRepair ? Wrench : ShieldCheck;
  const classes = isRepair
    ? "border-amber-200 bg-amber-50 text-amber-800"
    : "border-emerald-200 bg-emerald-50 text-emerald-800";

  return (
    <span className={`inline-flex min-w-[112px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs font-semibold shadow-sm ${classes}`}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
      {value}
    </span>
  );
};

export default function MaintenanceLogs() {
  const location = useLocation();
  const navigate = useNavigate();
  const { logId } = useParams();
  const preservedListState = (location.state as { maintenanceLogsListState?: {
    searchQuery?: string;
    selectedStatuses?: string[];
    dateFrom?: string;
    dateTo?: string;
    periodType?: MaintenanceCostPeriodType | "all";
    currentPage?: number;
    itemsPerPage?: number;
    reviewFilter?: PendingReviewFilter;
  } } | null)?.maintenanceLogsListState;
  const [logs, setLogs] = useState<MaintenanceLog[]>([]);
  const [scheduleRecords, setScheduleRecords] = useState<MaintenanceTask[]>([]);
  const [garageNames, setGarageNames] = useState<Record<string, string>>({});
  const [logVehicles, setLogVehicles] = useState<VehicleOption[]>([]);
  const [currentUser, setCurrentUser] = useState<UserRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(() =>
    new URLSearchParams(location.search).get("search") ?? preservedListState?.searchQuery ?? "",
  );
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(() => {
    const requestedStatus = new URLSearchParams(location.search).get("status");
    return requestedStatus && statusOptions.includes(requestedStatus as MaintenanceStatus)
      ? [requestedStatus]
      : preservedListState?.selectedStatuses ?? [];
  });
  const [dateFrom, setDateFrom] = useState(preservedListState?.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(preservedListState?.dateTo ?? "");
  const manilaToday = getManilaDateKey(new Date())!;
  const [periodYear, setPeriodYear] = useState(Number(manilaToday.slice(0, 4)));
  const [periodMonth, setPeriodMonth] = useState(Number(manilaToday.slice(5, 7)));
  const [twoMonthBlock, setTwoMonthBlock] = useState(Math.floor((Number(manilaToday.slice(5, 7)) - 1) / 2) + 1);
  const [periodHalf, setPeriodHalf] = useState<MaintenanceCostHalf>(Number(manilaToday.slice(5, 7)) < 7 ? "first" : "second");
  const [periodType, setPeriodType] = useState<MaintenanceCostPeriodType | "all">(() =>
    preservedListState?.periodType ?? (preservedListState?.dateFrom || preservedListState?.dateTo ? "custom" : "all"),
  );
  const [editingLog, setEditingLog] = useState<MaintenanceLog | null>(null);
  const [pendingEditChanges, setPendingEditChanges] = useState<MaintenanceLogEditValues | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [pendingLogConfirmation, setPendingLogConfirmation] = useState<LogConfirmation | null>(null);
  const [logActionReason, setLogActionReason] = useState("");
  const [logActionError, setLogActionError] = useState("");
  const [isSavingLogAction, setIsSavingLogAction] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [currentPage, setCurrentPage] = useState(preservedListState?.currentPage ?? 1);
  const [itemsPerPage, setItemsPerPage] = useState(preservedListState?.itemsPerPage ?? 10);
  const [reviewFilter, setReviewFilter] = useState<PendingReviewFilter>(preservedListState?.reviewFilter ?? null);
  const [selectedLogIds, setSelectedLogIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const applyCalculatedPeriod = (
    type: Exclude<MaintenanceCostPeriodType, "custom">,
    year = periodYear,
    month = periodMonth,
    half = periodHalf,
    twoMonth = twoMonthBlock,
  ) => {
    const range = getMaintenanceCostPeriod(type, year, month, half, dateFrom, dateTo, twoMonth);
    if (!range) return;
    setDateFrom(range.from);
    setDateTo(range.to);
    setCurrentPage(1);
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has("search") && !params.has("status")) return;
    const requestedStatus = params.get("status");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchQuery(params.get("search") ?? "");
    setSelectedStatuses(
      requestedStatus && statusOptions.includes(requestedStatus as MaintenanceStatus)
        ? [requestedStatus]
        : [],
    );
    setCurrentPage(1);
  }, [location.search]);

  useEffect(() => {
    // Logs are a view model derived from schedules and their garage/vehicle labels.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLogs(
      scheduleRecords
        .map((task) => mapScheduleToLog(task, garageNames, logVehicles))
        .filter((log): log is MaintenanceLog => Boolean(log)),
    );
  }, [scheduleRecords, garageNames, logVehicles]);

  const isMechanic = isMechanicRole(currentUser);
  const isAdmin = currentUser?.role === "ADMIN";
  const isOperations = currentUser?.role === "OPERATIONS";
  const pendingVoidReviewCount = isAdmin
    ? logs.filter((log) => log.isFormalLog && Boolean(getPendingVoidRequest(log))).length
    : 0;
  const pendingUnlockReviewCount = isAdmin
    ? logs.filter((log) => log.isFormalLog && log.maintenanceLogUnlockRequests.some((request) => request.reviewStatus === "PENDING")).length
    : 0;
  const pendingReviewCount = pendingVoidReviewCount + pendingUnlockReviewCount;

  useEffect(() => {
    // Reset action reason and validation state whenever the confirmation target changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLogActionReason("");
    setLogActionError("");
  }, [pendingLogConfirmation]);

  const showToast = (nextToast: ToastState) => setToast(nextToast);

  const handleUnlock = async (log: MaintenanceLog, reason: string) => {
    const unlock = await unlockMaintenanceLog(log.id, reason);
    const updatedLog = {
      ...log,
      maintenanceLogUnlockRequests: [...log.maintenanceLogUnlockRequests, unlock],
      unlockRequests: [...log.unlockRequests, unlock],
    };
    setLogs((current) => current.map((entry) => entry.id === log.id ? updatedLog : entry));
    setPendingLogConfirmation(null);
    showToast({ type: "success", message: "Unlock request sent to Admin for approval." });
  };

  const handleReviewUnlock = async (log: MaintenanceLog, requestId: string, decision: "APPROVE" | "REJECT", reason?: string) => {
    const review = await reviewMaintenanceLogUnlock(log.id, requestId, decision, reason);
    setLogs((current) => current.map((entry) => entry.id === log.id ? {
      ...entry,
      maintenanceLogUnlockRequests: entry.maintenanceLogUnlockRequests?.map((request) => request.id === requestId
        ? { ...request, ...review } : request),
      unlockRequests: entry.unlockRequests.map((request) => request.id === requestId
        ? { ...request, ...review } : request),
    } : entry));
    setPendingLogConfirmation(null);
    showToast({ type: "success", message: decision === "APPROVE" ? "Unlock approved. Operations has 15 minutes to make the audited correction." : "Unlock request rejected." });
  };

  const handleSaveEdit = async (changes: MaintenanceLogEditValues): Promise<boolean> => {
    if (!editingLog) return false;
    setIsSavingEdit(true);
    try {
      const updated = await updateMaintenanceLog(editingLog.id, changes);
      const updatedLog: MaintenanceLog = {
        ...editingLog,
        class: changes.maintenanceClass === "REPAIR" ? "Repair" : changes.maintenanceClass === "PREVENTIVE" ? "Preventive" : editingLog.class,
        remarks: changes.maintenanceRemarks ?? editingLog.remarks,
        odometerReading: changes.serviceOdometerReading ?? editingLog.odometerReading,
        laborCost: updated.laborCost,
        partsCost: updated.partsCost,
        cost: updated.totalCost,
      };
      setLogs((current) => current.map((log) => log.id === updatedLog.id ? updatedLog : log));
      setEditingLog(null);
      showToast({ type: "success", message: "Maintenance log saved, audited, and relocked." });
      return true;
    } catch (error) {
      showToast({ type: "error", message: error instanceof Error ? error.message : "Could not save maintenance-log changes." });
      return false;
    } finally {
      setIsSavingEdit(false);
    }
  };

  const confirmSaveEdit = async () => {
    if (!pendingEditChanges || isSavingEdit) return;
    const saved = await handleSaveEdit(pendingEditChanges);
    if (saved) setPendingEditChanges(null);
  };

  const handleVoidLog = async (log: MaintenanceLog, reason: string) => {
    const requested = await voidMaintenanceLog(log.id, reason);
    const updatedLog = { ...log, status: normalizeStatus(requested.status) ?? log.status, cancellations: requested.cancellations ?? log.cancellations, cancellationRequests: requested.cancellations ?? log.cancellationRequests };
    setLogs((current) => current.map((entry) => entry.id === log.id ? updatedLog : entry));
    setPendingLogConfirmation(null);
    showToast({
      type: "success",
      message: isAdmin
        ? "Void request sent. Another Admin must approve it."
        : "Void request sent. The log remains Completed until an Admin approves it.",
    });
  };

  const handleBulkVoidLogs = async (logIds: string[], reason: string) => {
    let sentCount = 0;
    for (const logId of logIds) {
      const log = logs.find((entry) => entry.id === logId);
      if (!log || !isVoidRequestEligible(log)) continue;
      const requested = await voidMaintenanceLog(log.id, reason);
      const updatedLog = {
        ...log,
        status: normalizeStatus(requested.status) ?? log.status,
        cancellations: requested.cancellations ?? log.cancellations,
        cancellationRequests: requested.cancellations ?? log.cancellationRequests,
      };
      setLogs((current) => current.map((entry) => entry.id === log.id ? updatedLog : entry));
      setSelectedLogIds((current) => current.filter((id) => id !== log.id));
      setPendingLogConfirmation((current) => current?.action === "bulk-void"
        ? { ...current, logIds: current.logIds?.filter((id) => id !== log.id) }
        : current);
      sentCount += 1;
    }
    setPendingLogConfirmation(null);
    showToast({
      type: "success",
      message: `Void requests sent for ${sentCount} ${sentCount === 1 ? "maintenance log" : "maintenance logs"}. Each awaits Admin approval.`,
    });
  };

  const handleReviewVoidRequest = async (
    log: MaintenanceLog,
    requestId: string,
    decision: "APPROVE" | "REJECT",
    reason?: string,
  ) => {
    const reviewed = await reviewMaintenanceScheduleCancellation(log.id, requestId, decision, reason);
    const updatedLog = {
      ...log,
      status: normalizeStatus(reviewed.status) ?? log.status,
      cancellations: reviewed.cancellations ?? log.cancellations,
      cancellationRequests: reviewed.cancellations ?? log.cancellationRequests,
    };
    setLogs((current) => current.map((entry) => entry.id === log.id ? updatedLog : entry));
    setPendingLogConfirmation(null);
    showToast({
      type: "success",
      message: decision === "APPROVE"
        ? "Void approved. The log is now Voided and excluded from completed cost totals."
        : "Void request rejected. The log remains Completed.",
    });
  };

  const confirmLogAction = () => {
    if (!pendingLogConfirmation || isSavingLogAction) return;
    const { action, log, requestId, logIds } = pendingLogConfirmation;
    const needsReason = ["unlock", "void", "bulk-void", "reject-void", "reject-unlock"].includes(action);
    if (needsReason && !logActionReason.trim()) {
      setLogActionError("A reason is required.");
      return;
    }
    if ((action === "approve-void" || action === "reject-void" || action === "approve-unlock" || action === "reject-unlock") && !requestId) return;

    setIsSavingLogAction(true);
    setLogActionError("");
    const operation = action === "unlock"
      ? handleUnlock(log, logActionReason)
      : action === "void"
        ? handleVoidLog(log, logActionReason)
        : action === "bulk-void"
          ? handleBulkVoidLogs(logIds ?? [], logActionReason)
        : action === "approve-unlock" || action === "reject-unlock"
            ? handleReviewUnlock(log, requestId!, action === "approve-unlock" ? "APPROVE" : "REJECT", action === "reject-unlock" ? logActionReason : undefined)
            : handleReviewVoidRequest(
              log,
              requestId!,
              action === "approve-void" ? "APPROVE" : "REJECT",
              action === "reject-void" ? logActionReason : undefined,
            );
    void operation.catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "The log action could not be completed.";
      setLogActionError(message);
      showToast({ type: "error", message });
    }).finally(() => setIsSavingLogAction(false));
  };

  const loadLogs = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    const recordsRequest = getMaintenanceSchedules({ includeDeleted: true })
      .then(setScheduleRecords)
      .catch(() => {
        if (showLoading) {
          setToast({ type: "error", message: "Unable to load maintenance logs from the backend." });
        }
      })
      .finally(() => setIsLoading(false));
    const supportingRequests = Promise.allSettled([
      getCurrentUser().then(setCurrentUser),
      getGarages().then((garages) =>
        setGarageNames(Object.fromEntries(garages.map((garage) => [garage.id, garage.name]))),
      ),
      getVehicles().then(setLogVehicles),
    ]);
    await Promise.all([recordsRequest, supportingRequests]);
  }, []);

  usePageRefresh(async () => {
    const [records, user, garages, vehicles] = await Promise.all([
      getMaintenanceSchedules({ includeDeleted: true }), getCurrentUser(), getGarages(), getVehicles(),
    ]);
    return () => {
      setScheduleRecords(records);
      setCurrentUser(user);
      setGarageNames(Object.fromEntries(garages.map((garage) => [garage.id, garage.name])));
      setLogVehicles(vehicles);
    };
  }, { ready: !isLoading, paused: Boolean(isSavingLogAction || isSavingEdit || editingLog || pendingLogConfirmation) });

  useEffect(() => {
    // Load the combined schedule and supporting records when this page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    const closeMenus = () => {
      setIsExportMenuOpen(false);
      setShowFilters(false);
    };
    document.addEventListener("click", closeMenus);
    return () => document.removeEventListener("click", closeMenus);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const isAssignedToCurrentMechanic = useCallback((log: MaintenanceLog) => {
    if (!isMechanic || !currentUser) return true;

    const currentNames = [currentUser.name, currentUser.email]
      .map((value) => value?.trim().toLowerCase() ?? "")
      .filter(Boolean);
    const mechanic = log.mechanic.trim().toLowerCase();

    return currentNames.some(
      (name) =>
        mechanic === name || mechanic.includes(name) || name.includes(mechanic),
    );
  }, [currentUser, isMechanic]);

  const statusCounts = Object.fromEntries(
    statusOptions.map((status) => [
      status,
      logs.filter((log) => isAssignedToCurrentMechanic(log) && log.status === status).length,
    ]),
  );
  const activeFilterCount =
    selectedStatuses.length +
    (reviewFilter ? 1 : 0);

  const filteredLogs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return logs.filter((log) => {
      if (!isAssignedToCurrentMechanic(log)) return false;

      const matchesSearch =
        !query ||
        log.logNumber.toLowerCase().includes(query) ||
        log.plateNo.toLowerCase().includes(query) ||
        log.workOrder.toLowerCase().includes(query) ||
        log.class.toLowerCase().includes(query) ||
        log.mechanic.toLowerCase().includes(query) ||
        log.garage.toLowerCase().includes(query) ||
        log.accountType.toLowerCase().includes(query);
      const matchesStatus =
        selectedStatuses.length === 0 || selectedStatuses.includes(log.status);
      const matchesDateFrom = !dateFrom || log.date >= dateFrom;
      const matchesDateTo = !dateTo || log.date <= dateTo;
      const hasPendingVoid = log.isFormalLog && Boolean(getPendingVoidRequest(log));
      const hasPendingUnlock = log.isFormalLog && log.maintenanceLogUnlockRequests.some((request) => request.reviewStatus === "PENDING");
      const matchesReview = !reviewFilter || (
        reviewFilter === "all" ? hasPendingVoid || hasPendingUnlock :
        reviewFilter === "void" ? hasPendingVoid : hasPendingUnlock
      );

      return matchesSearch && matchesStatus && matchesDateFrom && matchesDateTo && matchesReview;
    }).sort((left, right) => {
      const leftCompletedAt = left.completedAt ? Date.parse(left.completedAt) : Number.NaN;
      const rightCompletedAt = right.completedAt ? Date.parse(right.completedAt) : Number.NaN;
      const leftHasCompletion = Number.isFinite(leftCompletedAt);
      const rightHasCompletion = Number.isFinite(rightCompletedAt);
      if (leftHasCompletion !== rightHasCompletion) return leftHasCompletion ? -1 : 1;
      if (leftHasCompletion && rightHasCompletion && leftCompletedAt !== rightCompletedAt) {
        return rightCompletedAt - leftCompletedAt;
      }
      return right.date.localeCompare(left.date) || left.id.localeCompare(right.id);
    });
  }, [logs, searchQuery, selectedStatuses, dateFrom, dateTo, reviewFilter, isAssignedToCurrentMechanic]);
  const selectableLogs = useMemo(
    () => isOperations ? filteredLogs.filter(isVoidRequestEligible) : [],
    [filteredLogs, isOperations],
  );

  useEffect(() => {
    const selectableIds = new Set(selectableLogs.map((log) => log.id));
    // Keep bulk selection limited to eligible logs in the current filtered result set.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedLogIds((current) => current.filter((id) => selectableIds.has(id)));
  }, [selectableLogs]);

  const viewingLog = useMemo(
    () => logs.find((log) => log.id === logId) ?? null,
    [logs, logId],
  );
  const currentListState = {
    searchQuery,
    selectedStatuses,
    dateFrom,
    dateTo,
    periodType,
    currentPage,
    itemsPerPage,
    reviewFilter,
  };
  const openLogDetails = (log: MaintenanceLog) => {
    navigate(`/maintenance-logs/${encodeURIComponent(log.id)}`, {
      state: {
        returnTo: `${location.pathname}${location.search}`,
        maintenanceLogsListState: currentListState,
      },
    });
  };
  const handleDetailAction = (
    action: MaintenanceLogAction,
    log: MaintenanceLogDetail,
    requestId?: string,
  ) => {
    setPendingLogConfirmation({ action, log: log as MaintenanceLog, requestId });
  };
  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / itemsPerPage));
  const activePage = Math.min(currentPage, totalPages);
  const startIndex = (activePage - 1) * itemsPerPage;
  const paginatedLogs = filteredLogs.slice(startIndex, startIndex + itemsPerPage);
  const selectablePageLogs = paginatedLogs.filter((log) => selectableLogs.some((item) => item.id === log.id));
  const selectablePageIds = selectablePageLogs.map((log) => log.id);
  const allSelectablePageRowsSelected = selectablePageIds.length > 0 && selectablePageIds.every((id) => selectedLogIds.includes(id));
  const someSelectablePageRowsSelected = selectablePageIds.some((id) => selectedLogIds.includes(id));
  const leaveSelectionMode = () => {
    setSelectionMode(false);
    setSelectedLogIds([]);
  };
  const hasActiveApprovedUnlock = (log: MaintenanceLog) => log.maintenanceLogUnlockRequests.some((request) =>
    request.reviewStatus === "APPROVED" && !request.consumedAt && Boolean(request.activatedAt) &&
    new Date(request.activatedAt!).getTime() <= Date.now() &&
    new Date(request.activatedAt!).getTime() + 15 * 60 * 1000 > Date.now(),
  );
  const reviewUnlockRequest = pendingLogConfirmation?.requestId
    ? pendingLogConfirmation.log.maintenanceLogUnlockRequests.find((request) => request.id === pendingLogConfirmation.requestId)
    : undefined;

  useEffect(() => {
    // Clamp pagination after filtering changes the number of available pages.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const handleExportExcel = () => {
    const headers = [
      "Log No.",
      "Plate No.",
      "Work Order",
      "Class",
      "Date",
      "Odometer Reading (km)",
      "Status",
      "Mechanic",
      "Garage",
      "Account Type",
      "Trigger",
      "Checklist Progress",
      "Execution Progress",
      "Changed Parts",
      "Material Cost",
      "Cost",
      "Remarks",
      "Technician Signature",
    ];
    const rows = filteredLogs.map((log) => [
      log.logNumber,
      log.plateNo,
      log.workOrder,
      log.class,
      log.date,
      formatOdometer(log.odometerReading),
      log.status,
      log.mechanic,
      log.garage,
      log.accountType,
      log.triggerType,
      `${log.checklistCompleted}/${log.checklistTotal}`,
      `${log.executionCompleted}/${log.executionTotal}`,
      String(log.changedParts),
      formatCurrency(log.materialCost),
      formatCurrency(log.cost),
      log.remarks,
      log.technicianSignature,
    ]);

    const csv = [headers, ...rows].map((row) => row.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `maintenance-logs-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
    showToast({ type: "success", message: "Record exported successfully." });
  };

  const handleExportPdf = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      showToast({ type: "warning", message: "Please allow pop-ups to export." });
      return;
    }

    const rows = filteredLogs
      .map(
        (log) => `
      <tr>
        <td>${log.logNumber}</td>
        <td>${log.plateNo}</td>
        <td>${log.workOrder}</td>
        <td>${log.class}</td>
        <td>${log.date}</td>
        <td>${formatOdometer(log.odometerReading)}</td>
        <td>${log.status}</td>
        <td>${log.mechanic}</td>
        <td>${log.garage}</td>
        <td>${log.accountType}</td>
        <td>${log.triggerType}</td>
        <td>${log.checklistCompleted}/${log.checklistTotal}</td>
        <td>${log.executionCompleted}/${log.executionTotal}</td>
        <td>${log.changedParts}</td>
        <td>${formatCurrency(log.materialCost)}</td>
        <td>${formatCurrency(log.cost)}</td>
        <td>${log.remarks}</td>
      </tr>
    `,
      )
      .join("");

    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Maintenance Logs</title>
          <style>
            ${standaloneTypographyStyles}
            body { color: #111827; padding: 24px; }
            h1 { margin: 0 0 18px; letter-spacing: .04em; }
            table { border-collapse: collapse; width: 100%; }
            th { background: #070b45; color: white; text-align: left; padding: 10px; font-size: 12px; text-transform: uppercase; }
            td { border-bottom: 1px solid #dde4ef; padding: 10px; }
          </style>
        </head>
        <body>
          <h1>Maintenance Logs</h1>
          <table>
            <thead>
              <tr>
                <th>Log No.</th><th>Plate No.</th><th>Work Order</th><th>Class</th><th>Date</th><th>Odometer Reading (km)</th><th>Status</th><th>Mechanic</th><th>Garage</th><th>Trigger</th><th>Checklist</th><th>Execution</th><th>Cost</th><th>Remarks</th>
              </tr>
            </thead>
            <tbody>${rows || '<tr><td colspan="14">No logs to export</td></tr>'}</tbody>
          </table>
        </body>
      </html>`);
    printWindow.document.close();
    printWindow.focus();
    void printWindow.document.fonts.ready.then(() => printWindow.print());
    showToast({ type: "success", message: "Record exported successfully." });
  };

  return (
    <div className="space-y-6">
      <div className="fixed right-6 top-6 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3">
        {toast && <ToastNotification type={toast.type} message={toast.message} />}
      </div>

      {logId ? (
        isLoading ? (
          <div role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-6 text-sm text-[var(--color-text-secondary)]">
            Loading maintenance log details...
          </div>
        ) : viewingLog ? (
          <MaintenanceLogDetailsPage
            log={viewingLog}
            isAdmin={isAdmin}
            isOperations={isOperations}
            currentUserId={currentUser?.id}
            onBack={() => {
              const returnTo = (location.state as { returnTo?: string } | null)?.returnTo;
              navigate(returnTo || "/maintenance-logs", {
                state: { maintenanceLogsListState: currentListState },
              });
            }}
            onAction={handleDetailAction}
            onEdit={(log) => setEditingLog(log as MaintenanceLog)}
          />
        ) : (
          <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-8 text-center">
            <h1 className="text-xl font-bold text-[var(--color-text-primary)]">Maintenance log not found</h1>
            <p className="mt-2 text-sm text-[var(--color-text-secondary)]">This record may have been removed or is not available to your account.</p>
            <button type="button" onClick={() => navigate("/maintenance-logs")} className="mt-5 rounded-lg bg-[#070b45] px-4 py-2 text-sm font-semibold text-white">Back to Maintenance Logs</button>
          </section>
        )
      ) : <>
      <PageHeader
        icon={FileText}
        title="MAINTENANCE LOGS"
        subtitle="Search, filter, and view maintenance history records"
        action={(
          <div className="flex max-w-full flex-wrap items-center justify-end gap-3">
            <DatePeriodFilter
              label="Maintenance period"
              value={periodType}
              options={MAINTENANCE_PERIOD_OPTIONS}
              datePicker
              onChange={(value) => {
                const next = value as MaintenanceCostPeriodType | "all";
                setPeriodType(next);
                if (next === "all") {
                  setDateFrom("");
                  setDateTo("");
                  setCurrentPage(1);
                } else if (next !== "custom") {
                  applyCalculatedPeriod(next);
                }
              }}
              customRange={{
                from: dateFrom,
                to: dateTo,
                onFromChange: (value) => {
                  setDateFrom(value);
                  setCurrentPage(1);
                },
                onToChange: (value) => {
                  setDateTo(value);
                  setCurrentPage(1);
                },
              }}
            >
              {periodType === "monthly" && (
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Month
                  <input
                    aria-label="Maintenance month"
                    type="month"
                    value={`${periodYear}-${String(periodMonth).padStart(2, "0")}`}
                    onChange={(event) => {
                      const [year, month] = event.target.value.split("-").map(Number);
                      if (year && month) {
                        setPeriodYear(year);
                        setPeriodMonth(month);
                        applyCalculatedPeriod("monthly", year, month);
                      }
                    }}
                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  />
                </label>
              )}
              {periodType === "bimonthly" && <>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Two-month period
                  <select
                    aria-label="Maintenance two-month period"
                    value={twoMonthBlock}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setTwoMonthBlock(next);
                      applyCalculatedPeriod("bimonthly", periodYear, periodMonth, periodHalf, next);
                    }}
                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]"
                  >
                    <option value={1}>Jan-Feb</option><option value={2}>Mar-Apr</option><option value={3}>May-Jun</option><option value={4}>Jul-Aug</option><option value={5}>Sep-Oct</option><option value={6}>Nov-Dec</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year
                  <input aria-label="Maintenance year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => { const next = Number(event.target.value); setPeriodYear(next); applyCalculatedPeriod("bimonthly", next); }} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                </label>
              </>}
              {periodType === "semiannual" && <>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Half-year
                  <select aria-label="Maintenance half-year" value={periodHalf} onChange={(event) => { const next = event.target.value as MaintenanceCostHalf; setPeriodHalf(next); applyCalculatedPeriod("semiannual", periodYear, periodMonth, next); }} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]"><option value="first">First half (Jan-Jun)</option><option value="second">Second half (Jul-Dec)</option></select>
                </label>
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year
                  <input aria-label="Maintenance year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => { const next = Number(event.target.value); setPeriodYear(next); applyCalculatedPeriod("semiannual", next); }} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                </label>
              </>}
              {periodType === "annual" && (
                <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year
                  <input aria-label="Maintenance year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => { const next = Number(event.target.value); setPeriodYear(next); applyCalculatedPeriod("annual", next); }} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
                </label>
              )}
            </DatePeriodFilter>
            <ExportButton
              open={isExportMenuOpen}
              onDismiss={() => setIsExportMenuOpen(false)}
              onToggle={(event) => {
                event.stopPropagation();
                setIsExportMenuOpen((current) => !current);
              }}
              onPdf={() => {
                setIsExportMenuOpen(false);
                handleExportPdf();
              }}
              onExcel={() => {
                setIsExportMenuOpen(false);
                handleExportExcel();
              }}
            />
          </div>
        )}
      />

      {isAdmin && (
        <section aria-labelledby="pending-review-heading" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-input-bg)] text-[var(--color-brand-primary)]">
                <ClipboardCheck aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 id="pending-review-heading" className="font-semibold text-[var(--color-text-primary)]">Pending reviews</h2>
                <p className="text-sm text-[var(--color-text-secondary)]">Maintenance log requests waiting for an Admin decision.</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--color-input-bg)] px-3 py-1 text-sm font-semibold text-[var(--color-text-primary)]" aria-live="polite">
              <span className="tabular-nums">{pendingReviewCount}</span>
              <span>{pendingReviewCount === 1 ? "request" : "requests"}</span>
            </span>
          </div>
          <div className="grid gap-2 p-3 sm:grid-cols-3 sm:p-4">
            {([
              { filter: "all" as const, label: "All pending", count: pendingReviewCount, detail: "Review queue", Icon: ClipboardCheck },
              { filter: "void" as const, label: "Void requests", count: pendingVoidReviewCount, detail: "Cancel a completed log", Icon: Ban },
              { filter: "unlock" as const, label: "Unlock requests", count: pendingUnlockReviewCount, detail: "Reopen a locked log", Icon: KeyRound },
            ]).map(({ filter, label, count, detail, Icon }) => {
              const selected = reviewFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setReviewFilter(selected ? null : filter);
                    setSearchQuery("");
                    setSelectedStatuses([]);
                    setDateFrom("");
                    setDateTo("");
                    setPeriodType("all");
                    setCurrentPage(1);
                  }}
                  className={`group flex min-w-0 items-center justify-between gap-3 rounded-lg border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2 ${selected ? "border-[var(--color-brand-primary)] bg-[var(--color-input-bg)]" : "border-[var(--color-border)] hover:bg-[var(--color-input-bg)]"}`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${selected ? "bg-[var(--color-brand-primary)] text-white" : "bg-[var(--color-input-bg)] text-[var(--color-text-secondary)]"}`}>
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-[var(--color-text-primary)]">{label}</span>
                      <span className="block truncate text-xs text-[var(--color-text-secondary)]">{detail}</span>
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--color-text-primary)]">{count}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="overflow-visible">
        {reviewFilter && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-2.5 text-sm" role="status">
            <span className="text-[var(--color-text-secondary)]">
              Showing <strong className="text-[var(--color-text-primary)]">{reviewFilter === "all" ? "all pending reviews" : `${reviewFilter} requests`}</strong>
            </span>
            <button type="button" onClick={() => setReviewFilter(null)} className="rounded-md px-2 py-1 font-semibold text-[var(--color-brand-primary)] hover:bg-[var(--color-input-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]">Clear review filter</button>
          </div>
        )}
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <SearchInput
            placeholder="Search by log #, plate, work order, or class..."
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
          />

          <div className="flex items-center gap-4">
            <FilterDropdown
              open={showFilters}
              onToggle={() => setShowFilters((current) => !current)}
              statuses={statusOptions}
              selectedStatuses={selectedStatuses}
              onStatusChange={(statuses) => {
                setSelectedStatuses(statuses);
                setCurrentPage(1);
              }}
              dateFrom={dateFrom}
              dateTo={dateTo}
              showDateRange={false}
              activeCount={activeFilterCount}
              statusCounts={statusCounts}
              onDateFromChange={(value) => {
                setDateFrom(value);
                setCurrentPage(1);
              }}
              onDateToChange={(value) => {
                setDateTo(value);
                setCurrentPage(1);
              }}
              onClear={() => {
                setSelectedStatuses([]);
                setDateFrom("");
                setDateTo("");
                setPeriodType("all");
                setReviewFilter(null);
                setCurrentPage(1);
              }}
            />

          </div>
        </div>

        {isOperations && selectionMode && (
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#cbd2ff] bg-[#f5f6ff] px-4 py-3 sm:flex-row sm:items-center sm:justify-between" role="region" aria-label="Maintenance log selection actions">
            <div>
              <p className="text-sm font-semibold text-[#070b45]">
                {selectedLogIds.length > 0
                  ? `${selectedLogIds.length} maintenance ${selectedLogIds.length === 1 ? "log" : "logs"} selected`
                  : "Select maintenance logs"}
              </p>
              <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">
                {selectedLogIds.length > 0
                  ? "Submit a void request for each. Records remain completed until Admin review."
                  : "Choose eligible completed logs using the checkboxes. You can select records across pages."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const selectedLogs = selectableLogs.filter((log) => selectedLogIds.includes(log.id));
                  const firstLog = selectedLogs[0];
                  if (!firstLog) return;
                  setPendingLogConfirmation({ action: "bulk-void", log: firstLog, logIds: selectedLogs.map((log) => log.id) });
                }}
                disabled={selectedLogIds.length === 0}
                className="rounded-lg bg-[#070b45] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#151b4f] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#070b45] focus-visible:ring-offset-2"
              >
                Request void for selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedLogIds([])}
                disabled={selectedLogIds.length === 0}
                className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-input-bg)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2"
              >
                Clear selection
              </button>
              <button
                type="button"
                onClick={leaveSelectionMode}
                className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-input-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2"
              >
                Done
              </button>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-[#dde4ef] bg-white">
          <DataTable
            data={paginatedLogs}
            getRowKey={(log) => log.id}
            getRowClassName={(log) => [
              selectedLogIds.includes(log.id) ? "bg-[#f0f2ff] shadow-[inset_4px_0_0_#070b45]" : "",
              selectionMode && isVoidRequestEligible(log) ? "hover:bg-[#f7f8ff]" : "",
            ].filter(Boolean).join(" ")}
            loading={isLoading}
            onRowClick={(log) => {
              setOpenActionMenuId(null);
              openLogDetails(log);
            }}
            minWidth="1000px"
            emptyMessage={
              <div>
                <FileText className="mx-auto mb-3 h-10 w-10 text-[#9aa3b2]" />
                <p className="font-bold text-[#171b3a]">
                  {isLoading ? "Loading maintenance logs..." : "No maintenance logs found"}
                </p>
                <p className="mt-1 text-sm text-[#8a92b3]">
                  {isLoading
                    ? "Fetching records from the backend."
                    : "Try adjusting the current search or filters."}
                </p>
              </div>
            }
            columns={[
            ...(isOperations && selectionMode ? [{
              key: "select",
              align: "center" as const,
              header: (
                <label className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10" title="Select eligible maintenance logs on this page">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible maintenance logs on this page"
                    aria-checked={someSelectablePageRowsSelected && !allSelectablePageRowsSelected ? "mixed" : allSelectablePageRowsSelected}
                    ref={(input) => {
                      if (input) input.indeterminate = someSelectablePageRowsSelected && !allSelectablePageRowsSelected;
                    }}
                    className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-[#070b45] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40 disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={selectablePageIds.length === 0}
                    checked={allSelectablePageRowsSelected}
                    onChange={(event) => {
                      if (event.target.checked) {
                        setSelectedLogIds((current) => Array.from(new Set([...current, ...selectablePageIds])));
                      } else {
                        setSelectedLogIds((current) => current.filter((id) => !selectablePageIds.includes(id)));
                      }
                    }}
                  />
                </label>
              ),
              width: "56px",
              render: (log: MaintenanceLog) => (
                <label className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[#eef0ff]" onClick={(event) => event.stopPropagation()} title={`Select ${log.logNumber}, ${log.plateNo}`}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${log.logNumber}, ${log.plateNo}`}
                    className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-[#070b45] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#070b45]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    checked={selectedLogIds.includes(log.id)}
                    disabled={!isVoidRequestEligible(log)}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      if (event.target.checked) {
                        setSelectedLogIds((current) => current.includes(log.id) ? current : [...current, log.id]);
                      } else {
                        setSelectedLogIds((current) => current.filter((id) => id !== log.id));
                      }
                    }}
                  />
                </label>
              ),
            }] : []),
            {
              key: "logNumber",
              header: "Log No.",
              width: "9%",
              render: (log) => <span className="font-medium text-[#2f3b52]">{log.logNumber}</span>,
            },
            {
              key: "plateNo",
              header: "Plate No.",
              width: "8%",
              render: (log) => (
                <div className="min-w-0">
                  <span className="font-medium">{log.plateNo}</span>
                  {log.vehicleModel && <span className="block break-words text-xs text-[var(--color-text-secondary)]">{log.vehicleModel}</span>}
                </div>
              ),
            },
            {
              key: "workOrder",
              header: "Work Order",
              width: "13%",
              render: (log) => log.workOrder,
            },
            {
              key: "class",
              header: "Class",
              width: "14%",
              render: (log) => <ClassBadge value={log.class} />,
            },
            { key: "date", header: "Date", width: "10%", render: (log) => <span className="whitespace-nowrap">{log.date}</span> },
            {
              key: "odometerReading",
              header: "Odometer Reading (km)",
              width: "12%",
              render: (log) => formatOdometer(log.odometerReading),
            },
            {
              key: "status",
              header: "Status",
              width: "9%",
              render: (log) => (
                <div className="flex min-w-0 max-w-full flex-col items-start gap-1">
                  <MaintenanceStatusBadge
                    status={
                      log.status === "Completed"
                        ? MaintenanceStatusEnum.COMPLETED
                        : log.status === "Flagged"
                          ? MaintenanceStatusEnum.OVERDUE
                          : MaintenanceStatusEnum.CANCELLED
                    }
                    label={formatTitleCase(log.status)}
                  />
                  {getPendingVoidRequest(log) && (
                    <span className="max-w-full break-words text-xs font-medium text-amber-700">Void awaiting Admin approval</span>
                  )}
                </div>
              ),
            },
            { key: "mechanic", header: "Mechanic", width: "11%", render: (log) => log.mechanic },
            {
              key: "cost",
              header: "Cost",
              width: "8%",
              render: (log) => <span className="font-bold">{formatCurrency(log.cost)}</span>,
            },
            {
              key: "actions",
              header: "Actions",
              width: "6%",
              align: "center",
              render: (log) => (
                <ActionMenu
                  open={openActionMenuId === log.id}
                  onDismiss={() => setOpenActionMenuId(null)}
                  onToggle={(event) => {
                    event.stopPropagation();
                    setOpenActionMenuId((current) => current === log.id ? null : log.id);
                  }}
                  items={[
                    ...(!selectionMode && isOperations && isVoidRequestEligible(log) ? [{
                      label: "Select multiple",
                      icon: ListChecks,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        setSelectedLogIds([log.id]);
                        setSelectionMode(true);
                      },
                    }] : []),
                    {
                      label: "View",
                      icon: Eye,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        openLogDetails(log);
                      },
                    },
                    ...(log.isFormalLog && isOperations && !getPendingVoidRequest(log) && !log.maintenanceLogUnlockRequests.some((request) => request.reviewStatus === "PENDING") && !hasActiveApprovedUnlock(log) && (log.status === "Completed" || log.status === "Cancelled" || log.status === "Voided")
                      ? [{
                          label: "Request Unlock",
                          icon: KeyRound,
                          onClick: () => {
                            setOpenActionMenuId(null);
                            setPendingLogConfirmation({ action: "unlock", log });
                          },
                        }]
                      : []),
                    ...(log.isFormalLog && (isOperations || isAdmin) && !getPendingVoidRequest(log) && (log.status === "Completed" || log.status === "Cancelled" || log.status === "Voided")
                      ? [
                          ...(log.status === "Completed" && !log.maintenanceLogUnlockRequests.some((request) => request.reviewStatus === "PENDING")
                            ? [{
                                label: "Request void",
                                icon: Ban,
                                danger: true,
                                onClick: () => {
                                  setOpenActionMenuId(null);
                                  setPendingLogConfirmation({ action: "void", log });
                                },
                              }]
                            : []),
                          ...(isOperations && hasActiveApprovedUnlock(log) ? [{
                            label: "Edit",
                            icon: Pencil,
                            onClick: () => {
                              setOpenActionMenuId(null);
                              setEditingLog(log);
                            },
                          }] : []),
                        ]
                      : []),
                    ...(log.isFormalLog && isAdmin && log.maintenanceLogUnlockRequests?.some((request) => request.reviewStatus === "PENDING")
                      ? [
                          { label: "Approve Unlock Request", icon: KeyRound, onClick: () => { setOpenActionMenuId(null); const request = log.maintenanceLogUnlockRequests?.find((item) => item.reviewStatus === "PENDING"); if (request) setPendingLogConfirmation({ action: "approve-unlock", log, requestId: request.id }); } },
                          { label: "Reject Unlock Request", icon: Ban, danger: true, onClick: () => { setOpenActionMenuId(null); const request = log.maintenanceLogUnlockRequests?.find((item) => item.reviewStatus === "PENDING"); if (request) setPendingLogConfirmation({ action: "reject-unlock", log, requestId: request.id }); } },
                        ] : []),
                    ...(log.isFormalLog && isAdmin && getPendingVoidRequest(log) && currentUser && getPendingVoidRequest(log)?.actorId !== currentUser.id
                      ? [
                          {
                            label: "Approve Void Request",
                            icon: KeyRound,
                            onClick: () => {
                              setOpenActionMenuId(null);
                              setPendingLogConfirmation({
                                action: "approve-void",
                                log,
                                requestId: getPendingVoidRequest(log)?.id,
                              });
                            },
                          },
                          {
                            label: "Reject Void Request",
                            icon: Ban,
                            danger: true,
                            onClick: () => {
                              setOpenActionMenuId(null);
                              setPendingLogConfirmation({
                                action: "reject-void",
                                log,
                                requestId: getPendingVoidRequest(log)?.id,
                              });
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              ),
            },
            ]}
          />

          {filteredLogs.length > itemsPerPage && <div className="border-t border-[#dde4ef] px-5">
            <Pagination
              page={activePage}
              totalPages={totalPages}
              totalItems={filteredLogs.length}
              pageSize={itemsPerPage}
              onPageChange={setCurrentPage}
              onPageSizeChange={(pageSize) => {
                setItemsPerPage(pageSize);
                setCurrentPage(1);
              }}
            />
          </div>}
        </div>
      </section>
      </>}

      <ConfirmationModal
        isOpen={Boolean(pendingLogConfirmation)}
        busy={isSavingLogAction}
        title={
          pendingLogConfirmation?.action === "unlock" ? "Request Maintenance Log Unlock"
            : pendingLogConfirmation?.action === "void" ? "Request Log Void"
              : pendingLogConfirmation?.action === "bulk-void" ? "Request Multiple Log Voids"
              : pendingLogConfirmation?.action === "approve-void" ? "Approve Log Void"
                : pendingLogConfirmation?.action === "approve-unlock" ? "Approve Log Unlock"
                  : pendingLogConfirmation?.action === "reject-unlock" ? "Reject Log Unlock Request"
                    : "Reject Log Void Request"
        }
        variant={pendingLogConfirmation?.action === "unlock" || pendingLogConfirmation?.action === "approve-void" || pendingLogConfirmation?.action === "approve-unlock" ? "primary" : "danger"}
        confirmDisabled={
          (pendingLogConfirmation?.action === "unlock" || pendingLogConfirmation?.action === "void" || pendingLogConfirmation?.action === "bulk-void" || pendingLogConfirmation?.action === "reject-void" || pendingLogConfirmation?.action === "reject-unlock") &&
          !logActionReason.trim()
        }
        confirmLabel={
          pendingLogConfirmation?.action === "unlock" ? "Request Unlock"
            : pendingLogConfirmation?.action === "void" ? "Submit Void Request"
              : pendingLogConfirmation?.action === "bulk-void" ? `Submit ${pendingLogConfirmation.logIds?.length ?? 0} Void Requests`
              : pendingLogConfirmation?.action === "approve-void" ? "Approve Void"
                : pendingLogConfirmation?.action === "approve-unlock" ? "Approve Unlock"
                  : "Reject Request"
        }
        message={pendingLogConfirmation ? (
          <div className="space-y-3 text-left">
            <p>
              {pendingLogConfirmation.action === "unlock"
                ? "Request Admin approval to unlock this log for an audited correction? The edit window starts only after approval."
                : pendingLogConfirmation.action === "void"
                    ? "Submit this completed log for Admin void approval? It remains Completed and included in completed cost totals until approved."
                    : pendingLogConfirmation.action === "bulk-void"
                      ? `Submit void requests for ${pendingLogConfirmation.logIds?.length ?? 0} selected completed logs? Each remains Completed and included in cost totals until an Admin reviews its request.`
                    : pendingLogConfirmation.action === "approve-void"
                      ? "Approve voiding this log? It will be retained with Voided status and excluded from completed maintenance cost totals."
                      : pendingLogConfirmation.action === "approve-unlock"
                        ? "Approve this Operations request? It will create a 15-minute edit window after approval."
                        : pendingLogConfirmation.action === "reject-unlock"
                          ? "Reject this unlock request? The maintenance log will remain locked."
                          : "Reject this void request? The log will remain Completed."}
            </p>
            <p className="font-semibold">{pendingLogConfirmation.action === "bulk-void" ? `${pendingLogConfirmation.logIds?.length ?? 0} selected maintenance logs` : `${pendingLogConfirmation.log.logNumber} — ${pendingLogConfirmation.log.plateNo}`}</p>
            {(pendingLogConfirmation.action === "approve-unlock" || pendingLogConfirmation.action === "reject-unlock") && reviewUnlockRequest && (
              <dl className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">Requested by</dt><dd className="font-medium text-slate-900">{reviewUnlockRequest.actorName}</dd></div>
                <div>
                  <dt className="text-slate-500">Requested</dt>
                  <dd className="font-medium text-slate-900">{reviewUnlockRequest.createdAt ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(reviewUnlockRequest.createdAt)) : "Time unavailable"}</dd>
                </div>
                <div className="sm:col-span-2"><dt className="text-slate-500">Operations reason</dt><dd className="mt-0.5 whitespace-pre-wrap break-words text-slate-800">{reviewUnlockRequest.reason}</dd></div>
              </dl>
            )}
            {(pendingLogConfirmation.action === "unlock" || pendingLogConfirmation.action === "void" || pendingLogConfirmation.action === "bulk-void" || pendingLogConfirmation.action === "reject-void" || pendingLogConfirmation.action === "reject-unlock") && (
              <label className="block text-sm font-medium">
                {pendingLogConfirmation.action === "unlock" ? "Operations unlock request reason"
                  : pendingLogConfirmation.action === "bulk-void" ? "Operations void reason for selected logs"
                    : pendingLogConfirmation.action === "void" ? "Operations void reason"
                    : "Admin rejection reason"} <span className="text-[var(--color-brand-danger)]">*</span>
                <textarea
                  required
                  maxLength={2000}
                  rows={3}
                  value={logActionReason}
                  disabled={isSavingLogAction}
                  onChange={(event) => setLogActionReason(event.target.value)}
                  className="mt-2 block w-full rounded-lg border border-[#c8ced8] bg-white p-3 text-sm outline-none focus:border-[#070b45]"
                />
              </label>
            )}
            {logActionError && <p role="alert" className="text-sm text-red-700">{logActionError}</p>}
          </div>
        ) : ""}
        onConfirm={confirmLogAction}
        onCancel={() => { if (!isSavingLogAction) setPendingLogConfirmation(null); }}
      />

      <EditModal
        key={editingLog?.id ?? "closed"}
        log={editingLog}
        isSaving={isSavingEdit}
        onClose={() => { if (!isSavingEdit) setEditingLog(null); }}
        onSave={async (changes) => {
          setPendingEditChanges(changes);
        }}
      />
      <ConfirmationModal
        isOpen={pendingEditChanges !== null}
        busy={isSavingEdit}
        title="Save audited maintenance log correction?"
        message={pendingEditChanges && editingLog ? (
          <div className="space-y-2 text-left">
            <p>This updates a completed service record. The correction will be audited and the log relocked.</p>
            <p className="font-semibold">{editingLog.logNumber} · {editingLog.plateNo}</p>
            <p>Maintenance type: {pendingEditChanges.maintenanceClass === "REPAIR" ? "Repair" : "Preventive"}</p>
            <p>Odometer at service: {pendingEditChanges.serviceOdometerReading?.toLocaleString()} km</p>
            <p>Labor cost: {formatCurrency(pendingEditChanges.laborCost ?? editingLog.laborCost)} · Parts cost: {formatCurrency(editingLog.partsCost)}</p>
            <p>Total maintenance cost: {formatCurrency((pendingEditChanges.laborCost ?? editingLog.laborCost) + editingLog.partsCost)}</p>
          </div>
        ) : ""}
        confirmLabel={isSavingEdit ? "Saving correction…" : "Save correction"}
        onConfirm={() => void confirmSaveEdit()}
        onCancel={() => {
          if (!isSavingEdit) setPendingEditChanges(null);
        }}
      />
    </div>
  );
}
