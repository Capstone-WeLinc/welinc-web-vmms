import { useCallback, useEffect, useMemo, useState, useRef, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Wrench,
  AlertTriangle,
  ChevronLeft,
  Check,
  CheckCircle2,
} from "lucide-react";

import PageHeader from "../../components/PageHeader/PageHeader";
import WorkOrderAttachmentPreview from "../../components/WorkOrderAttachmentPreview";
import { DetailField, DetailGrid, DetailSection } from "../../components/ui/DetailSection";
import {
  ActionButton,
  ActionMenu,
  ConfirmationModal,
  DataTable,
  ExportButton,
  FilterDropdown,
  FilterSelect,
  MaintenancePriorityText,
  MaintenanceStatusBadge,
  PlateText,
  Pagination,
  SearchInput,
  SearchableSelect,
  ToastNotification,
  FormModal,
} from "../../components/ui";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { standaloneColorTokenStyles, standaloneTypographyStyles } from "../../lib/utils/standaloneTypography";
import {
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTriggerType,
  maintenancePriorityLabels,
  type MaintenanceTask,
} from "../../types/maintenance";
import {
  type ChecklistTemplateName,
} from "../../data/ChecklistData";
import {
  cancelMaintenanceLog,
  getChecklistTemplates,
  getWorkOrders,
  getMaintenanceScheduleExtensionHistory,
  updateWorkOrder,
  updateWorkOrderProgress,
  uploadWorkOrderAttachment,
  deleteWorkOrderAttachment,
  retryWorkOrderRepairReferral,
  getWorkOrderRepairStatus,
  type WorkOrderAttachment,
  type MaintenanceScheduleExtensionHistory,
} from "../../lib/api/maintenanceService";
import { getVehicles, type VehicleOption } from "../../lib/api/vehicleService";
import { getCurrentUser, type UserRecord } from "../../lib/api/authService";
import { getGarages } from "../../lib/api/locationService";
import { getWorkOrderStatusLabel } from "../../lib/utils/maintenanceStatusPresentation";
import {
  getActiveWorkOrdersByVehicle,
  isQueuedWorkOrder,
  normalizeQueueVehicleId,
} from "../../lib/utils/workOrderQueue";
import {
  isChiefMechanicRole,
  isMechanicRole,
} from "../../lib/utils/permissions";
import { showUiNotice } from "../../lib/utils/uiNotice";
import { WorkOrderQueueCue } from "./WorkOrderQueueCue";

import {
  getCalculatedMaintenanceStatus,
  getOdometerActivationRange,
  getTimeBasedActivationDate,
  isDoneStatus,
  isDueStatus,
  isInProgressWorkOrder,
  isInProgressStatus,
  isOverdueStatus,
  isUpcomingStatus,
  isOdometerScheduleReadyForMechanic,
  isUpcomingTimeScheduleReadyForMechanic,
} from "../../lib/utils/workOrders";
import {
  buildBackendWorkOrderProgress,
  mergeUploadedWorkOrderAttachments,
  mapWorkOrderProgress,
} from "../../lib/utils/workOrderProgress";

type ItemStatus = "pass" | "fail" | "notChecked" | "pending";

type ExecutionStatus = "checked" | "changed" | "notChecked" | "pending";

interface ChecklistItemTemplate {
  id: string;
  text: string;
  instruction?: string | null;
  expectedResult?: string | null;
  requiredEvidence?: string | null;
  requiresNote?: boolean;
  requiresPhoto?: boolean;
  measurementLabel?: string | null;
  measurementUnit?: string | null;
  measurementMinimum?: number | string | null;
  measurementMaximum?: number | string | null;
}

interface ChecklistItem {
  id: string;
  text: string;
  status: ItemStatus;
  note: string;
  partsUsed?: string;
}

interface ExecutionItem {
  id: string;
  text: string;
  status: ExecutionStatus;
  note: string;
  partsUsed?: string;
  partsCost?: string;
  quantity?: string;
  measurementValue?: string;
  instruction?: string | null;
  expectedResult?: string | null;
  requiredEvidence?: string | null;
  requiresNote?: boolean;
  requiresPhoto?: boolean;
  measurementLabel?: string | null;
  measurementUnit?: string | null;
  measurementMinimum?: number | string | null;
  measurementMaximum?: number | string | null;
  measurementOutOfRange?: boolean;
  attachments?: WorkOrderAttachment[];
}

interface ExecutionRecord {
  done: boolean;
  items: ExecutionItem[];
  attachments?: string[];
  remarks?: string;
  maintenanceRemarks?: string;
  serviceOdometerReading?: string;
  laborCost?: string;
  technicianSignature?: string;
}

interface WorkOrderProgress {
  checklists: Record<string, ChecklistItem[]>;
  executions: Record<string, ExecutionRecord>;
}

type ToastState = {
  type: "success" | "error" | "warning" | "info";
  message: string;
};

type PendingWorkOrderAction = "executionComplete" | "inspectionComplete" | null;

const progressStorageKey = "workOrderProgress";

const formatWorkOrderNumberForDisplay = (workOrderNumber?: string | null) => {
  if (!workOrderNumber) return workOrderNumber;
  const dateStampedNumber = workOrderNumber.match(/^WO-\d{8}-(\d+)$/i);
  return dateStampedNumber ? `WO-${dateStampedNumber[1]}` : workOrderNumber;
};

const loadWorkOrderProgress = (): WorkOrderProgress => {
  try {
    const saved = window.localStorage.getItem(progressStorageKey);
    if (!saved) return { checklists: {}, executions: {} };
    return JSON.parse(saved) as WorkOrderProgress;
  } catch {
    return { checklists: {}, executions: {} };
  }
};

const saveWorkOrderProgress = (progress: WorkOrderProgress) => {
  try {
    window.localStorage.setItem(
      progressStorageKey,
      JSON.stringify(progress),
    );
  } catch {
    // ignore storage failure
  }
};

const normalizeTemplateName = (value?: string | null) =>
  value?.trim().toLowerCase() ?? "";

const uniqueChecklistItems = <T extends { id: string }>(items: T[]) =>
  items.filter(
    (item, index) =>
      items.findIndex((candidate) => candidate.id === item.id) === index,
  );

const findMatchingProgressItem = <
  TemplateItem extends { id: string; text: string },
  CurrentItem extends { id: string; text: string },
>(
  item: TemplateItem,
  templateItems: ChecklistItemTemplate[],
  currentItems: CurrentItem[],
): CurrentItem | undefined => {
  const byId = currentItems.find((current) => current.id === item.id);
  if (byId) return byId;
  const normalizedText = normalizeTemplateName(item.text);
  const matchingTemplateItems = templateItems.filter(
    (candidate) => normalizeTemplateName(candidate.text) === normalizedText,
  );
  const matchingCurrentItems = currentItems.filter(
    (candidate) => normalizeTemplateName(candidate.text) === normalizedText,
  );
  return matchingTemplateItems.length === 1 && matchingCurrentItems.length === 1
    ? matchingCurrentItems[0]
    : undefined;
};

const findTemplateItems = (
  templates: Record<ChecklistTemplateName, ChecklistItemTemplate[]>,
  templateName: string,
) => {
  const exactItems = templates[templateName];
  if (exactItems) return uniqueChecklistItems(exactItems);

  const normalizedName = normalizeTemplateName(templateName);
  const matchedTemplateName = Object.keys(templates).find(
    (name) => normalizeTemplateName(name) === normalizedName,
  );

  return uniqueChecklistItems(
    matchedTemplateName
      ? templates[matchedTemplateName]
      : templates["General Inspection"] || [],
  );
};

const syncChecklistWithTemplate = (
  templateItems: ChecklistItemTemplate[],
  currentItems: ChecklistItem[] = [],
) =>
  templateItems.map((item) => {
    const existing = findMatchingProgressItem(item, templateItems, currentItems);

    return {
      id: item.id,
      text: item.text,
      status: existing?.status ?? "pending",
      note: existing?.note ?? "",
      partsUsed: existing?.partsUsed ?? "",
    };
  });

const syncExecutionWithTemplate = (
  templateItems: ChecklistItemTemplate[],
  currentItems: ExecutionItem[] = [],
) =>
  templateItems.map((item) => {
    const existing = findMatchingProgressItem(item, templateItems, currentItems);

    return {
      id: item.id,
      text: item.text,
      status: existing?.status ?? "pending",
      note: existing?.note ?? "",
      partsUsed: existing?.partsUsed ?? "",
      partsCost: existing?.partsCost ?? "",
      quantity: existing?.quantity ?? "1",
      measurementValue: existing?.measurementValue ?? "",
      instruction: item.instruction ?? null,
      expectedResult: item.expectedResult ?? null,
      requiredEvidence: item.requiredEvidence ?? null,
      requiresNote: item.requiresNote ?? false,
      requiresPhoto: item.requiresPhoto ?? false,
      measurementLabel: item.measurementLabel ?? null,
      measurementUnit: item.measurementUnit ?? null,
      measurementMinimum: item.measurementMinimum ?? null,
      measurementMaximum: item.measurementMaximum ?? null,
      measurementOutOfRange: existing?.measurementOutOfRange ?? false,
      attachments: existing?.attachments ?? [],
    };
  });

// Layout & interaction classes
const containerClasses = 'space-y-6';
const backButtonClasses = 'mb-6 inline-flex items-center gap-2 rounded-lg py-2 pr-3 text-body font-semibold text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-brand-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]';
const executionTableClasses = 'mb-6 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)]';
const tableHeaderClasses = 'grid grid-cols-[minmax(12rem,1fr)_64px_64px_minmax(10rem,1.1fr)_88px] items-center gap-2 border-b border-[var(--color-divider)] bg-[var(--color-card-bg)] px-3 py-2.5 text-caption font-semibold text-[var(--color-text-secondary)]';
const checklistHeaderClasses = 'grid grid-cols-[minmax(12rem,1fr)_64px_64px_64px_minmax(10rem,1fr)_88px] items-center gap-2 border-b border-[var(--color-divider)] bg-[var(--color-card-bg)] px-3 py-2.5 text-caption font-semibold text-[var(--color-text-secondary)]';
const warningBannerClasses = 'mt-6 flex items-start gap-3 rounded-lg border border-[var(--color-status-error)]/20 bg-[var(--color-status-error)]/10 px-5 py-4';

export default function WorkOrders() {
  const location = useLocation();
  const navigate = useNavigate();
  const locationSearchKey = `${location.pathname}${location.search}`;
  const notificationScheduleId = new URLSearchParams(location.search).get("schedule");
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [workOrdersState, setWorkOrdersState] = useState<"loading" | "error" | "ready">("loading");
  const workOrdersLoading = workOrdersState === "loading";
  const [selectedTask, setSelectedTask] = useState<MaintenanceTask | null>(
    null,
  );
  const [resumingRepairHeldWorkOrder, setResumingRepairHeldWorkOrder] = useState(false);
  const [attachmentDeleteTarget, setAttachmentDeleteTarget] = useState<{
    taskId: string;
    itemId: string;
    attachment: WorkOrderAttachment;
  } | null>(null);
  const [attachmentDeleteBusy, setAttachmentDeleteBusy] = useState(false);
  const [attachmentDeleteError, setAttachmentDeleteError] = useState("");
  const [currentUser, setCurrentUser] = useState<UserRecord | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [garages, setGarages] = useState<{ id: string; name: string }[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [templates, setTemplates] = useState<
    Record<ChecklistTemplateName, ChecklistItemTemplate[]>
  >({});

  const [initialProgress] = useState<WorkOrderProgress>(loadWorkOrderProgress);
  const isMechanic = isMechanicRole(currentUser);
  const isChiefMechanic = isChiefMechanicRole(currentUser);
  const isAdmin = currentUser?.role === "ADMIN";
  // These state setters are used by the work-order loader below, so declare
  // both maps before registering that effect.
  const [checklists, setChecklists] = useState<Map<string, ChecklistItem[]>>(
    () => new Map(Object.entries(initialProgress.checklists || {})),
  );
  const [executions, setExecutions] = useState<Map<string, ExecutionRecord>>(
    () => new Map(Object.entries(initialProgress.executions || {})),
  );
  const applyLoadedWorkOrders = useCallback((loadedTasks: MaintenanceTask[]) => {
    setTasks(loadedTasks);
    setChecklists((current) => {
      const next = new Map(current);
      loadedTasks.forEach((task) => {
        const progress = mapWorkOrderProgress(task.workOrderProgress);
        if (progress?.checklist) {
          const hasReturnedItemScope = Array.isArray(progress.mechanicReturnedItemIds);
          const returnedItemIds = new Set(progress.mechanicReturnedItemIds ?? []);
          next.set(
            task.id,
            hasReturnedItemScope
              ? progress.checklist.filter((item) => returnedItemIds.has(item.id))
              : progress.checklist,
          );
        }
      });
      return next;
    });
    setExecutions((current) => {
      const next = new Map(current);
      loadedTasks.forEach((task) => {
        const progress = mapWorkOrderProgress(task.workOrderProgress);
        if (progress?.execution) {
          const hasReturnedItemScope = Array.isArray(progress.mechanicReturnedItemIds);
          const returnedItemIds = new Set(progress.mechanicReturnedItemIds ?? []);
          const executionItems = hasReturnedItemScope
            ? progress.execution.items.filter((item) => returnedItemIds.has(item.id))
            : progress.execution.items;
          const serviceOdometerFromSchedule =
            task.status === MaintenanceStatus.DONE ||
            task.status === MaintenanceStatus.COMPLETED
              ? task.odometerReading ?? ""
              : "";
          next.set(task.id, {
            ...progress.execution,
            items: executionItems,
            serviceOdometerReading:
              progress.execution.serviceOdometerReading || serviceOdometerFromSchedule,
            laborCost: progress.execution.laborCost || String(task.laborCost ?? ""),
          });
        }
      });
      return next;
    });
    setSelectedTask((current) => current ? loadedTasks.find((task) => task.id === current.id) ?? null : null);
  }, []);

  const refreshWorkOrders = useCallback(async (showLoading = true) => {
    if (showLoading) setWorkOrdersState("loading");
    const tasksRequest = getWorkOrders()
      .then((loadedTasks) => {
        applyLoadedWorkOrders(loadedTasks);
        setWorkOrdersState("ready");
      })
      .catch(() => {
        if (showLoading) {
          setWorkOrdersState("error");
        }
      });
    const supportingRequests = Promise.allSettled([
      getChecklistTemplates().then(setTemplates),
      getGarages().then(setGarages),
      getVehicles().then(setVehicles),
      getCurrentUser().then(setCurrentUser),
    ]);
    await Promise.all([tasksRequest, supportingRequests]);
  }, [applyLoadedWorkOrders]);

  useEffect(() => {
    // Load work orders and supporting lists when the page opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshWorkOrders();
  }, [refreshWorkOrders]);

  usePageRefresh(async () => {
    const [rows, templates, garages, vehicles, user] = await Promise.all([
      getWorkOrders(), getChecklistTemplates(), getGarages(), getVehicles(), getCurrentUser(),
    ]);
    return () => {
      applyLoadedWorkOrders(rows);
      setTemplates(templates); setGarages(garages); setVehicles(vehicles); setCurrentUser(user);
    };
  }, { ready: workOrdersState === "ready", paused: Boolean(selectedTask) });

  const [searchQuery, setSearchQuery] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("search") || params.get("q") || "";
  });
  const [showFilters, setShowFilters] = useState(false);
  const [selectedStatusFilters, setSelectedStatusFilters] = useState<string[]>(() =>
    new URLSearchParams(location.search).getAll("status"),
  );
  const [priorityFilter, setPriorityFilter] = useState<MaintenancePriority | "All">("All");
  const [dateFromFilter, setDateFromFilter] = useState("");
  const [dateToFilter, setDateToFilter] = useState("");
  const [sortField, setSortField] = useState<"updatedAt" | "date" | "workOrderNumber" | "priority">("updatedAt");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [workOrdersPerPage, setWorkOrdersPerPage] = useState(8);
  const [workOrderStep, setWorkOrderStep] = useState(1);
  const [isWorkOrderExportMenuOpen, setIsWorkOrderExportMenuOpen] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [cancellingTaskId, setCancellingTaskId] = useState<string | null>(null);
  const [cancellationTarget, setCancellationTarget] = useState<MaintenanceTask | null>(null);
  const [cancellationError, setCancellationError] = useState("");
  const [retryingReferralId, setRetryingReferralId] = useState<string | null>(null);
  const [refreshingRepairStatus, setRefreshingRepairStatus] = useState(false);
  const [liveRepairTicket, setLiveRepairTicket] = useState<{
    scheduleId: string;
    status: string;
    repairTicketNumber: string | null;
    outsideShopName: string | null;
  } | null>(null);
  const [repairStatusReadError, setRepairStatusReadError] = useState(false);
  const [pendingWorkOrderAction, setPendingWorkOrderAction] =
    useState<PendingWorkOrderAction>(null);
  const [pendingStartChange, setPendingStartChange] = useState<(() => void) | null>(null);
  const [scheduleHistoryState, setScheduleHistoryState] = useState<{
    scheduleId: string;
    loading: boolean;
    error: string;
    history: MaintenanceScheduleExtensionHistory | null;
  } | null>(null);

  const [handledLocationSearch, setHandledLocationSearch] =
    useState(locationSearchKey);

  if (handledLocationSearch !== locationSearchKey) {
    setHandledLocationSearch(locationSearchKey);
    const params = new URLSearchParams(location.search);
    const search = params.get("search") || params.get("q");
    setSelectedStatusFilters(params.getAll("status"));
    setCurrentPage(1);
    if (search) {
      setSearchQuery(search);
    }
  }

  useEffect(() => {
    if (!notificationScheduleId) return;
    const task = tasks.find((candidate) => candidate.id === notificationScheduleId);
    if (!task) return;
    // Open the work order selected by a notification URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedTask(task);
    setWorkOrderStep(1);
    const params = new URLSearchParams(location.search);
    params.delete("schedule");
    navigate(
      `${location.pathname}${params.size ? `?${params.toString()}` : ""}`,
      { replace: true },
    );
  }, [location.pathname, location.search, navigate, notificationScheduleId, tasks]);

  useEffect(() => {
    const closeActionMenu = () => setOpenActionMenuId(null);
    document.addEventListener("click", closeActionMenu);
    return () => document.removeEventListener("click", closeActionMenu);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    const scheduleId = selectedTask?.id;
    if (!scheduleId) {
      // Clear extension history when no work order is selected.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setScheduleHistoryState(null);
      return;
    }
    let cancelled = false;
    setScheduleHistoryState({ scheduleId, loading: true, error: "", history: null });
    void getMaintenanceScheduleExtensionHistory(scheduleId)
      .then((history) => {
        if (!cancelled) setScheduleHistoryState({ scheduleId, loading: false, error: "", history });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setScheduleHistoryState({
            scheduleId,
            loading: false,
            error: error instanceof Error ? error.message : "Could not load extension history.",
            history: null,
          });
        }
      });
    return () => { cancelled = true; };
  }, [selectedTask?.id]);

  const normalizeText = (value?: string | null) =>
    value?.trim().toLowerCase() ?? "";

  const getVehiclePlateNumber = (vehicleId?: string) => {
    if (!vehicleId) return "";
    const vehicle = vehicles.find(
      (item) =>
        item.value === vehicleId ||
        item.id === vehicleId ||
        item.plateNumber === vehicleId,
    );
    return vehicle?.plateNumber ?? vehicle?.value ?? vehicleId;
  };

  const getVehicleOdometer = (vehicleId?: string) => {
    if (!vehicleId) return undefined;
    return vehicles.find(
      (item) =>
        item.value === vehicleId ||
        item.id === vehicleId ||
        item.plateNumber === vehicleId,
    )?.odometer;
  };

  const getDisplayStatus = (task: MaintenanceTask) => {
    const odometer = getVehicleOdometer(task.vehicleId);
    if (
      task.triggerType === MaintenanceTriggerType.ODOMETER &&
      odometer != null &&
      !isInProgressWorkOrder(task)
    ) {
      return getCalculatedMaintenanceStatus({
        ...task,
        odometerReading: String(odometer),
      });
    }
    return task.status;
  };

  const isAssignedToCurrentMechanic = (task: MaintenanceTask) => {
    if (!isMechanic || !currentUser) return true;

    const currentNames = [currentUser.id, currentUser.name, currentUser.email]
      .map(normalizeText)
      .filter(Boolean);

    const assignedNames = [
      task.assignedMechanicId,
      task.assignedMechanicEmail,
      task.assignedDriver,
    ]
      .map(normalizeText)
      .filter(Boolean);

    return currentNames.some((name) =>
      assignedNames.some(
        (assigned) =>
          assigned === name ||
          assigned.includes(name) ||
          name.includes(assigned),
      ),
    );
  };
  const isReturnedTask = (task: MaintenanceTask) =>
    ["Returned", "Rejected", "For Repair"].includes(
      mapWorkOrderProgress(task.workOrderProgress)?.workflowStatus ?? "",
    );
  const isRepairReferredTask = (task: MaintenanceTask) =>
    Boolean(task.repairReferral) ||
    mapWorkOrderProgress(task.workOrderProgress)?.workflowStatus === "For Repair";
  const repairReferralStatusLabels: Record<
    NonNullable<MaintenanceTask["repairReferral"]>["status"],
    string
  > = {
    QUEUED: "Queued for VRMS",
    SENT: "Sent to VRMS",
    FAILED: "Delivery failed",
    ACCEPTED: "Accepted by VRMS",
    REJECTED: "Rejected by VRMS",
    CANCELLED: "Cancelled",
  };
  const workOrderStatusOptions = [
    MaintenanceStatus.UPCOMING,
    MaintenanceStatus.DUE,
    MaintenanceStatus.IN_PROGRESS,
    MaintenanceStatus.DONE,
    MaintenanceStatus.OVERDUE,
    "RETURNED",
    "REPAIR_REFERRED",
  ];
  const matchesWorkOrderStatus = (task: MaintenanceTask, status: string) =>
    status === getDisplayStatus(task) ||
    (status === MaintenanceStatus.UPCOMING && isUpcomingStatus(getDisplayStatus(task))) ||
    (status === MaintenanceStatus.DUE && isDueStatus(getDisplayStatus(task))) ||
    (status === MaintenanceStatus.IN_PROGRESS && isInProgressWorkOrder(task)) ||
    (status === "RETURNED" && isReturnedTask(task)) ||
    (status === "REPAIR_REFERRED" && isRepairReferredTask(task)) ||
    (status === MaintenanceStatus.DONE && isDoneStatus(getDisplayStatus(task))) ||
    (status === MaintenanceStatus.OVERDUE && isOverdueStatus(getDisplayStatus(task)));
  const scopedWorkOrderTasks = tasks.filter(
    (task) =>
      (isUpcomingStatus(getDisplayStatus(task)) ||
        isDueStatus(getDisplayStatus(task)) ||
        isInProgressStatus(getDisplayStatus(task)) ||
        isDoneStatus(getDisplayStatus(task)) ||
        isOverdueStatus(getDisplayStatus(task))) &&
      isAssignedToCurrentMechanic(task),
  );
  const statusCounts = Object.fromEntries(
    workOrderStatusOptions.map((status) => [
      status,
      scopedWorkOrderTasks.filter((task) => matchesWorkOrderStatus(task, status)).length,
    ]),
  );
  let activeTasks = scopedWorkOrderTasks;

  if (selectedStatusFilters.length > 0) {
    activeTasks = activeTasks.filter((task) =>
      selectedStatusFilters.some((status) => matchesWorkOrderStatus(task, status)),
    );
  }

  if (priorityFilter !== "All") {
    activeTasks = activeTasks.filter((task) => (task.priority ?? MaintenancePriority.MEDIUM) === priorityFilter);
  }

  if (dateFromFilter) {
    activeTasks = activeTasks.filter((task) => task.date >= dateFromFilter);
  }

  if (dateToFilter) {
    activeTasks = activeTasks.filter((task) => task.date <= dateToFilter);
  }

  if (searchQuery) {
    const query = searchQuery.toLowerCase();
    activeTasks = activeTasks.filter(
      (t) =>
        t.id.toLowerCase().includes(query) ||
        (t.workOrderNumber ?? "").toLowerCase().includes(query) ||
        (t.logNumber ?? "").toLowerCase().includes(query) ||
        t.title.toLowerCase().includes(query) ||
        t.vehicleId.toLowerCase().includes(query) ||
        getVehiclePlateNumber(t.vehicleId).toLowerCase().includes(query) ||
        t.assignedDriver.toLowerCase().includes(query),
    );
  }

  activeTasks = activeTasks.sort((a, b) => {
    const dateA = new Date(a.date).getTime();
    const dateB = new Date(b.date).getTime();
    const updatedAtA = Date.parse(a.updatedAt ?? a.date);
    const updatedAtB = Date.parse(b.updatedAt ?? b.date);
    const numberComparison = (a.workOrderNumber ?? "").localeCompare(b.workOrderNumber ?? "", undefined, { numeric: true });
    const idTieBreak = a.id.localeCompare(b.id);
    if (sortField === "updatedAt") {
      const updatedTimeA = Number.isNaN(updatedAtA) ? Number.NEGATIVE_INFINITY : updatedAtA;
      const updatedTimeB = Number.isNaN(updatedAtB) ? Number.NEGATIVE_INFINITY : updatedAtB;
      if (updatedTimeA !== updatedTimeB) return updatedTimeB - updatedTimeA;
      const rank: Record<MaintenancePriority, number> = {
        [MaintenancePriority.HIGH]: 3,
        [MaintenancePriority.MEDIUM]: 2,
        [MaintenancePriority.LOW]: 1,
      };
      const priorityComparison =
        rank[b.priority ?? MaintenancePriority.MEDIUM] -
        rank[a.priority ?? MaintenancePriority.MEDIUM];
      if (priorityComparison !== 0) return priorityComparison;
      return dateB - dateA || numberComparison || idTieBreak;
    }
    if (sortField === "priority") {
      const rank: Record<MaintenancePriority, number> = {
        [MaintenancePriority.HIGH]: 3,
        [MaintenancePriority.MEDIUM]: 2,
        [MaintenancePriority.LOW]: 1,
      };
      const difference = rank[a.priority ?? MaintenancePriority.MEDIUM] - rank[b.priority ?? MaintenancePriority.MEDIUM];
      return (sortDirection === "asc" ? difference : -difference) || dateB - dateA || numberComparison || idTieBreak;
    }
    if (sortField === "workOrderNumber") {
      return (sortDirection === "asc" ? numberComparison : -numberComparison) || dateB - dateA || idTieBreak;
    }

    return (sortDirection === "asc" ? dateA - dateB : dateB - dateA) || numberComparison || idTieBreak;
  });
  const totalPages = Math.max(
    1,
    Math.ceil(activeTasks.length / workOrdersPerPage),
  );
  const activePage = Math.min(currentPage, totalPages);
  const paginatedTasks = activeTasks.slice(
    (activePage - 1) * workOrdersPerPage,
    activePage * workOrdersPerPage,
  );
  const activeBlockersByVehicle = getActiveWorkOrdersByVehicle(tasks);

  const handleSelectTask = (task: MaintenanceTask) => {
    setSelectedTask(task);
    setLiveRepairTicket(null);
    setRepairStatusReadError(false);
    setWorkOrderStep(1);
    const templateItems = findTemplateItems(templates, task.title);

    setChecklists((prev) => {
      const next = new Map(prev);
      next.set(
        task.id,
        syncChecklistWithTemplate(templateItems, next.get(task.id)),
      );
      return next;
    });

    setExecutions((prev) => {
      const next = new Map(prev);
      const current = next.get(task.id);
      next.set(task.id, {
        done: current?.done ?? false,
        items: syncExecutionWithTemplate(templateItems, current?.items),
        attachments: current?.attachments ?? [],
        remarks: current?.remarks ?? "",
        maintenanceRemarks: current?.maintenanceRemarks ?? "",
        serviceOdometerReading: current?.serviceOdometerReading ?? "",
        laborCost: current?.laborCost || String(task.laborCost ?? ""),
        technicianSignature: current?.technicianSignature ?? "",
      });
      return next;
    });
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const search = params.get("search") || params.get("q");
    if (!search) return;
    params.delete("search");
    params.delete("q");
    const nextSearch = params.toString();
    navigate(
      { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : "" },
      { replace: true },
    );
  }, [location.pathname, location.search, navigate]);

  const handleMaintenanceLogCancellation = (task: MaintenanceTask) => {
    if (!isAdmin || task.status === MaintenanceStatus.CANCELLED || cancellingTaskId) return;
    setCancellationTarget(task);
    setCancellationError("");
  };

  const confirmMaintenanceLogCancellation = async (event: FormEvent<HTMLFormElement>) => {
    const task = cancellationTarget;
    const reason = String(new FormData(event.currentTarget).get("cancellationReason") ?? "").trim();
    if (!task || !reason) {
      setCancellationError("Enter a reason to request a void for this maintenance log.");
      return;
    }

    setCancellingTaskId(task.id);
    setCancellationError("");
    try {
      const cancelled = await cancelMaintenanceLog(task, reason);
      setTasks((current) => current.map((entry) => entry.id === task.id ? { ...entry, ...cancelled } : entry));
      setToast({ type: "success", message: "Void request sent. Another Admin must approve it before the maintenance log is voided." });
      setCancellationTarget(null);
      navigate(`/maintenance-logs/${encodeURIComponent(task.id)}`, {
        state: { returnTo: "/work-orders" },
      });
    } catch (error) {
      setCancellationError(error instanceof Error ? error.message : "Could not submit the maintenance-log void request.");
    } finally {
      setCancellingTaskId(null);
    }
  };

  const handleRetryRepairReferral = async (task: MaintenanceTask) => {
    const referral = task.repairReferral;
    if (!isAdmin || referral?.status !== "FAILED" || retryingReferralId) return;
    setRetryingReferralId(referral.id);
    try {
      const updatedReferral = await retryWorkOrderRepairReferral(referral.id);
      setTasks((current) =>
        current.map((entry) =>
          entry.id === task.id
            ? { ...entry, repairReferral: updatedReferral }
            : entry,
        ),
      );
      setSelectedTask((current) =>
        current?.id === task.id
          ? { ...current, repairReferral: updatedReferral }
          : current,
      );
      setToast({
        type: updatedReferral.status === "FAILED" ? "warning" : "success",
        message:
          updatedReferral.status === "FAILED"
            ? "VRMS still could not be reached. You can retry again."
            : "Repair referral retry submitted.",
      });
    } catch (error) {
      setToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not retry the repair referral.",
      });
    } finally {
      setRetryingReferralId(null);
    }
  };

  const handleRefreshRepairStatus = async (task: MaintenanceTask) => {
    setRefreshingRepairStatus(true);
    setRepairStatusReadError(false);
    try {
      const response = await getWorkOrderRepairStatus(task.id);
      setLiveRepairTicket(
        response.repairTicket
          ? {
              scheduleId: task.id,
              status: response.repairTicket.status,
              repairTicketNumber:
                response.repairTicket.repairTicketNumber,
              outsideShopName: response.repairTicket.outsideShopName,
            }
          : null,
      );
      if (!response.repairTicket) setRepairStatusReadError(true);
    } catch {
      setRepairStatusReadError(true);
    } finally {
      setRefreshingRepairStatus(false);
    }
  };

  const currentChecklist = selectedTask
    ? checklists.get(selectedTask.id) || []
    : [];

  useEffect(() => {
    saveWorkOrderProgress({
      checklists: Object.fromEntries([...checklists.entries()]),
      executions: Object.fromEntries([...executions.entries()]),
    });
  }, [checklists, executions]);

  const currentExecution = selectedTask
    ? executions.get(selectedTask.id) || {
        done: false,
        items: [],
        attachments: [],
        remarks: "",
        technicianSignature: "",
      }
    : { done: false, items: [] };
  const selectedWorkOrderProgress = mapWorkOrderProgress(
    selectedTask?.workOrderProgress,
  );
  const maintenanceRepairHold = selectedWorkOrderProgress?.maintenanceRepairHold ?? null;
  const repairHoldActive = maintenanceRepairHold !== null;
  const mechanicReturnedItemIds = new Set(
    selectedWorkOrderProgress?.mechanicReturnedItemIds ?? [],
  );
  const isMechanicReturnedItem = (itemId: string) =>
    mechanicReturnedItemIds.has(itemId);
  const isReturnedWorkOrder = [
    "Rejected",
    "Returned",
  ].includes(
    selectedWorkOrderProgress?.workflowStatus ?? "",
  );
  const canChiefReviewSelectedTask = Boolean(
    isChiefMechanic &&
      currentUser &&
      selectedTask &&
      selectedTask.chiefMechanicId === currentUser.id &&
      isDoneStatus(selectedTask.status) &&
      currentExecution.done,
  );
  const canEditPartsForItem = (item: ExecutionItem) =>
    canChiefReviewSelectedTask &&
      (item.status === "changed" || isMechanicReturnedItem(item.id));
  const updateMeasurementValue = (taskId: string, itemId: string, value: string) => {
    setExecutions((previous) => {
      const next = new Map(previous);
      const execution = next.get(taskId);
      if (!execution) return previous;
      next.set(taskId, {
        ...execution,
        items: execution.items.map((item) => item.id === itemId ? { ...item, measurementValue: value } : item),
      });
      return next;
    });
  };
  const partsSuggestions = useMemo(() => {
    const values = new Map<string, string>();
    for (const task of tasks) {
      const progress = mapWorkOrderProgress(task.workOrderProgress);
      for (const item of progress?.execution?.items ?? []) {
        const partName = item.partsUsed?.trim();
        if (partName) values.set(partName.toLocaleLowerCase(), partName);
      }
    }
    return [...values.values()].sort((left, right) => left.localeCompare(right));
  }, [tasks]);

  useEffect(() => {
    if (!selectedTask || !isMechanic || !isInProgressStatus(selectedTask.status) || repairHoldActive) return;

    const checklist = checklists.get(selectedTask.id);
    const execution = executions.get(selectedTask.id);
    if (!checklist && !execution) return;

    const timeout = window.setTimeout(() => {
      updateWorkOrderProgress(
        selectedTask.id,
        buildBackendWorkOrderProgress(
          checklist ?? [],
          execution ?? {
          done: false,
          items: [],
          attachments: [],
          remarks: "",
          technicianSignature: "",
          },
          selectedTask.workOrderProgress,
        ),
      ).catch((error) => {
        console.error("Failed to save work order progress", error);
      });
    }, 400);

    return () => window.clearTimeout(timeout);
  }, [selectedTask, checklists, executions, isMechanic, repairHoldActive]);

  const selectedTaskForStartCheck = selectedTask
    ? {
        ...selectedTask,
        odometerReading:
          getVehicleOdometer(selectedTask.vehicleId)?.toString() ??
          selectedTask.odometerReading,
      }
    : null;
  const selectedTaskVehicle = selectedTask
    ? vehicles.find(
        (vehicle) =>
          vehicle.value === selectedTask.vehicleId ||
          vehicle.id === selectedTask.vehicleId ||
          vehicle.plateNumber === selectedTask.vehicleId,
      )
    : undefined;
  const selectedVehicleUnderRepair = selectedTaskVehicle?.status === "UNDER_REPAIR";
  const canMechanicStartTask =
    !selectedTask ||
    !isMechanic ||
    (!selectedVehicleUnderRepair &&
      isOdometerScheduleReadyForMechanic(selectedTaskForStartCheck!) &&
      isUpcomingTimeScheduleReadyForMechanic(selectedTaskForStartCheck!));
  const canModifySelectedTask =
    isMechanic &&
    Boolean(selectedTask) &&
    selectedTask?.status !== MaintenanceStatus.CANCELLED &&
    selectedTask?.status !== MaintenanceStatus.DONE &&
    selectedTask?.status !== MaintenanceStatus.COMPLETED &&
    canMechanicStartTask &&
    !repairHoldActive;

  const formatDateForDisplay = (date: Date) =>
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);

  const formatHistoryTimestamp = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat("en-PH", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Manila",
        }).format(date);
  };

  const getStartLockMessage = (task: MaintenanceTask) => {
    if (task.triggerType === MaintenanceTriggerType.TIME) {
      const activationDate = getTimeBasedActivationDate(task);

      if (!activationDate) {
        return "This time-based work order is available to view, but it cannot be started until its interval and start reference date are configured.";
      }

      return `This time-based work order becomes due on ${formatDateForDisplay(activationDate)}. Before that date it stays Upcoming; after that date it becomes Overdue if it has not started.`;
    }

    const activationRange = getOdometerActivationRange(task);
    const currentReading = getVehicleOdometer(task.vehicleId) ?? Number(task.odometerReading);

    if (!activationRange) {
      return "This odometer-based work order is available to view, but it cannot be started until its active odometer stage is configured.";
    }

    const readingText = Number.isFinite(currentReading) && currentReading > 0
      ? `${currentReading.toLocaleString()} km`
      : "not recorded";
    if (!Number.isFinite(currentReading) || currentReading < activationRange.dueMileage) {
      return `This work order stays queued until the current odometer reaches ${activationRange.dueMileage.toLocaleString()} km. Current reading: ${readingText}.`;
    }
    return `Current odometer reading is ${readingText}; the due threshold is ${activationRange.dueMileage.toLocaleString()} km.`;
  };

  const deriveTaskStatus = (
    task: MaintenanceTask,
    checklist: ChecklistItem[],
    execution: ExecutionRecord,
  ): MaintenanceStatus => {
    if (task.status === MaintenanceStatus.CANCELLED) return MaintenanceStatus.CANCELLED;
    if (task.status === MaintenanceStatus.COMPLETED) return MaintenanceStatus.COMPLETED;
    if (checklist.some((item) => item.status === "fail")) return MaintenanceStatus.IN_PROGRESS;
    if (
      execution.items.some((item) => item.status !== "pending") ||
      checklist.some((item) => item.status !== "pending")
    ) {
      return MaintenanceStatus.IN_PROGRESS;
    }
    if (isInProgressStatus(task.status)) return MaintenanceStatus.IN_PROGRESS;
    return getDisplayStatus(task);
  };

  const persistTaskStatus = (
    taskId: string,
    status: MaintenanceStatus,
  ) => {
    const task = tasks.find((task) => task.id === taskId);
    if (!task || task.status === status || task.status === MaintenanceStatus.COMPLETED || task.status === MaintenanceStatus.CANCELLED) return;

    const updatedTask = { ...task, status };
    setTasks((prev) => prev.map((current) => (current.id === taskId ? updatedTask : current)));
    if (selectedTask?.id === taskId) {
      setSelectedTask(updatedTask);
    }
    if (!isMechanic) {
      updateWorkOrder(updatedTask).catch(() => {
        // ignore service failure, keep local state
      });
    }
  };

  const detailRef = useRef<HTMLDivElement | null>(null);

  const formatTriggerType = (triggerType?: string) => {
    if (!triggerType) return "";
    return triggerType === MaintenanceTriggerType.ODOMETER
      ? "Odometer"
      : triggerType === MaintenanceTriggerType.TIME
      ? "Time"
      : triggerType === MaintenanceTriggerType.MANUAL
      ? "Manual"
      : triggerType;
  };

  const getGarageName = (garageId?: string | null, vehicleId?: string) => {
    const garage = garageId
      ? garages.find(
          (entry) =>
            entry.id === garageId ||
            entry.name.toLocaleLowerCase() === garageId.toLocaleLowerCase(),
        )
      : undefined;
    if (garage) return garage.name;

    const vehicle = vehicles.find(
      (entry) =>
        entry.value === vehicleId ||
        entry.id === vehicleId ||
        entry.plateNumber === vehicleId,
    );
    return (vehicle?.branchGarageId && garages.find((entry) => entry.id === vehicle.branchGarageId)?.name) || "Unassigned";
  };

  const formatAccountType = (accountType?: string | null) => {
    if (!accountType) return "";
    if (accountType === "IN_HOUSE") return "In-house";
    if (accountType === "OUTSOURCED") return "Outsourced";
    return accountType
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  };



  const renderScheduleDetails = (task: MaintenanceTask) => {
    const details = [
      { label: "Vehicle", value: getVehiclePlateNumber(task.vehicleId) },
      { label: "Checklist Template", value: task.title },
      { label: "Priority", value: task.priority ?? MaintenancePriority.MEDIUM },
      { label: "Assigned Mechanic", value: task.assignedDriver },
      { label: "Date Created", value: task.date },
      ...(task.expectedReturnDate || isInProgressWorkOrder(task) || isDoneStatus(task.status)
        ? [{ label: "Vehicle return estimate", value: task.expectedReturnDate || "Not estimated" }]
        : []),
      { label: "Garage", value: getGarageName(task.garageId, task.vehicleId) },
      { label: "Account Type", value: formatAccountType(task.accountType) },
      { label: "Provider", value: task.outsourcedProvider },
      { label: "System Affected", value: task.systemAffected },
      { label: "Odometer Reading (km)", value: task.odometerReading },
      { label: "Schedule Trigger", value: formatTriggerType(task.triggerType) },
      { label: "Interval Type", value: task.intervalType },
      { label: "Interval (km)", value: task.intervalKm },
      { label: "Buffer Distance (km)", value: task.bufferDistanceKm },
      { label: "Starting Reference Reading (km)", value: task.startingReferenceReadingKm },
      { label: "Start Reference Date", value: task.startReferenceDate },
      { label: "Notes", value: task.notes },
    ].filter((item) => item.value && item.value !== "");

    if (details.length === 0) return null;

    return (
      <DetailSection
        title="Maintenance Schedule Details"
        description="Schedule, vehicle, and assignment information."
        className="mb-6"
      >
        <DetailGrid className="mt-4">
          {details.map((detail) => (
            <DetailField
              key={detail.label}
              label={detail.label}
              value={detail.label === "Priority" ? (
                <MaintenancePriorityText priority={detail.value as MaintenancePriority} />
              ) : detail.label === "Vehicle" ? (
                <PlateText plate={detail.value} />
              ) : detail.label === "Account Type" ? (
                <span className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-caption font-semibold text-[var(--color-text-primary)]">
                  {detail.value}
                </span>
              ) : detail.value}
            />
          ))}
        </DetailGrid>
      </DetailSection>
    );
  };
  const exportPdf = () => {
    if (!selectedTask) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      showUiNotice('error', 'The browser blocked the print window. Allow pop-ups for this site, then try again.');
      return;
    }

    const badge = (text: string, color: string) =>
      `<span style="display:inline-block;padding:4px 8px;border-radius:999px;background:${color};color:var(--color-card-bg);font-size:12px;font-weight:600;margin-left:8px">${text}</span>`;

    const execRows = (currentExecution.items || [])
      .map((it) => {
        const statusLabel =
          it.status === "checked"
            ? `<span style="color:var(--color-brand-success);font-weight:700">Checked</span>`
            : it.status === "changed"
              ? `<span style="color:var(--color-brand-primary);font-weight:700">Changed</span>`
              : it.status === "notChecked"
                ? `<span style="color:var(--color-brand-warning);font-weight:700">Not Checked</span>`
                : `<span style="color:var(--color-text-secondary);font-weight:700">Pending</span>`;
        return `
          <tr>
            <td style="padding:8px;border:1px solid var(--color-border)">${it.text}</td>
            <td style="padding:8px;border:1px solid var(--color-border)">${statusLabel}</td>
            <td style="padding:8px;border:1px solid var(--color-border)">${(it.note || "").replace(/</g, "&lt;")}</td>
            <td style="padding:8px;border:1px solid var(--color-border)">${it.partsUsed || ""}</td>
            <td style="padding:8px;border:1px solid var(--color-border);text-align:right">${it.quantity || "1"}</td>
            <td style="padding:8px;border:1px solid var(--color-border);text-align:right">${formatCurrency(parseCostValue(it.partsCost))}</td>
            <td style="padding:8px;border:1px solid var(--color-border);text-align:right">${formatCurrency(getItemLineTotal(it))}</td>
            <td style="padding:8px;border:1px solid var(--color-border)">${it.attachments?.map((file) => file.name).join(", ") || ""}</td>
          </tr>`;
      })
      .join("");

    const checklistRows = (currentChecklist || [])
      .map((it) => {
        const label =
          it.status === "pass"
            ? `<span style="background:var(--color-brand-success);color:var(--color-card-bg);padding:4px 8px;border-radius:999px;font-weight:700">Pass</span>`
            : it.status === "fail"
              ? `<span style="background:var(--color-brand-danger);color:var(--color-card-bg);padding:4px 8px;border-radius:999px;font-weight:700">Fail</span>`
              : `<span style="background:var(--color-text-secondary);color:var(--color-card-bg);padding:4px 8px;border-radius:999px;font-weight:700">Pending</span>`;
        return `
          <tr>
            <td style="padding:8px;border:1px solid var(--color-border)">${it.text}</td>
            <td style="padding:8px;border:1px solid var(--color-border);text-align:center">${label}</td>
            <td style="padding:8px;border:1px solid var(--color-border)">${(it.note || "").replace(/</g, "&lt;")}</td>
          </tr>`;
      })
      .join("");

    const execStatus = currentExecution.done
      ? badge("Execution Completed", "var(--color-brand-success)")
      : badge("Execution Pending", "var(--color-brand-danger)");

    const scheduleRows = [
      {
        label: "Vehicle",
        value: getVehiclePlateNumber(selectedTask.vehicleId),
      },
      { label: "Checklist Template", value: selectedTask.title },
      { label: "Assigned Mechanic", value: selectedTask.assignedDriver },
      { label: "Date Created", value: selectedTask.date },
      {
        label: "Garage",
        value: getGarageName(selectedTask.garageId, selectedTask.vehicleId),
      },
      { label: "Account Type", value: formatAccountType(selectedTask.accountType) },
      { label: "Provider", value: selectedTask.outsourcedProvider },
      { label: "System Affected", value: selectedTask.systemAffected },
      { label: "Odometer Reading (km)", value: selectedTask.odometerReading },
      { label: "Schedule Trigger", value: formatTriggerType(selectedTask.triggerType) },
      { label: "Interval Type", value: selectedTask.intervalType },
      { label: "Interval (km)", value: selectedTask.intervalKm },
      { label: "Buffer Distance (km)", value: selectedTask.bufferDistanceKm },
      { label: "Starting Reference Reading (km)", value: selectedTask.startingReferenceReadingKm },
      { label: "Start Reference Date", value: selectedTask.startReferenceDate },
      { label: "Notes", value: selectedTask.notes },
    ].filter((item) => item.value && item.value !== "");

    const assignedChief = selectedTask.chiefMechanic || currentExecution.technicianSignature;
    const signatureHtml = assignedChief?.trim()
      ? `
          <div class="section">
            <h2>Chief Mechanic</h2>
            <p>${assignedChief}</p>
          </div>
        `
      : "";

    const scheduleDetailsHtml = scheduleRows.length
      ? `
          <div class="section">
            <h2>Schedule Details</h2>
            <table>
              <tbody>
                ${scheduleRows
                  .map(
                    (row) =>
                      `<tr><td style="padding:8px;border:1px solid var(--color-border);width:180px;font-weight:700">${row.label}</td><td style="padding:8px;border:1px solid var(--color-border)">${row.value}</td></tr>`,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `
      : "";
    const costSummaryHtml = `
      <div class="section">
        <h2>Cost Summary</h2>
        <table>
          <tbody>
            <tr><td style="font-weight:700">Material Subtotal</td><td style="text-align:right">${formatCurrency(materialCostTotal)}</td></tr>
            <tr><td style="font-weight:700">Labor</td><td style="text-align:right">${formatCurrency(laborCost)}</td></tr>
            <tr><td style="font-weight:700">Total Cost</td><td style="text-align:right;font-weight:700">${formatCurrency(workOrderCostTotal)}</td></tr>
          </tbody>
        </table>
      </div>
    `;

    const html = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Work Order - ${selectedTask.title}</title>
          <style>
            ${standaloneTypographyStyles}
            ${standaloneColorTokenStyles()}
            body{color:var(--color-text-primary);background:var(--color-card-bg);padding:24px}
            h1{margin:0 0 8px 0;font-size:24px;line-height:1.2;font-weight:600}
            h2{margin:0 0 8px 0;font-size:16px;line-height:1.3;font-weight:600}
            .muted{color:var(--color-text-secondary)}
            table{border-collapse:collapse;width:100%;margin-top:12px}
            th{background:var(--color-page-bg);text-align:left;padding:8px;border:1px solid var(--color-border);font-size:13px;font-weight:500}
            td{padding:8px;border:1px solid var(--color-border);font-size:13px}
            .section{margin-top:18px}
          </style>
        </head>
        <body>
          <h1>${getVehiclePlateNumber(selectedTask.vehicleId)} — ${selectedTask.title}</h1>
          <div class="muted">Date: ${selectedTask.date} &nbsp; • &nbsp; Mechanic: ${selectedTask.assignedDriver}</div>
          ${scheduleDetailsHtml}
          ${signatureHtml}
          <div class="section">
            <h2>Execution ${execStatus}</h2>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Status</th>
                  <th>Note</th>
                  <th>Parts Used</th>
                  <th style="text-align:right">Quantity</th>
                  <th style="text-align:right">Unit Price</th>
                  <th style="text-align:right">Line Total</th>
                  <th>Photos / Attachments</th>
                </tr>
              </thead>
              <tbody>
                ${execRows || `<tr><td colspan=8 style="padding:12px;text-align:center;color:var(--color-text-secondary)">No execution items</td></tr>`}
              </tbody>
            </table>
          </div>
          ${costSummaryHtml}

          <div class="section">
            <h2>Inspection Checklist</h2>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th style="text-align:center">Status</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                ${checklistRows || `<tr><td colspan=3 style="padding:12px;text-align:center;color:var(--color-text-secondary)">No checklist items</td></tr>`}
              </tbody>
            </table>
            <p><strong>Inspector Remarks:</strong> ${currentExecution.remarks || ""}</p>
            <p><strong>Approval / Verification:</strong> ${selectedTask.status}</p>
          </div>
        </body>
      </html>`;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    const printAndClose = () => {
      printWindow.focus();
      void printWindow.document.fonts.ready.then(() => printWindow.print());
    };

    if (printWindow.document.readyState === 'complete') {
      printAndClose();
    } else {
      printWindow.onload = printAndClose;
      const interval = setInterval(() => {
        if (printWindow.document.readyState === 'complete') {
          clearInterval(interval);
          printAndClose();
        }
      }, 100);
    }
  };

  const executionPendingCount = currentExecution.items.filter(
    (item) => item.status !== "checked" && item.status !== "changed",
  ).length;
  const executionEvidencePendingCount = currentExecution.items.filter((item) =>
    (item.requiresNote && !item.note.trim()) ||
    ((item.requiresPhoto || item.status === "changed") && !item.attachments?.length) ||
    (item.measurementLabel && (!item.measurementValue?.trim() || !Number.isFinite(Number(item.measurementValue)))),
  ).length;
  const canCompleteExecution =
    currentExecution.items.length > 0 &&
    executionPendingCount === 0 &&
    executionEvidencePendingCount === 0;
  const parseCostValue = (value?: string) => {
    if (!value) return 0;
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const getItemQuantity = (item: ExecutionItem) => {
    const quantity = Number(item.quantity || 1);
    return Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  };
  const getItemLineTotal = (item: ExecutionItem) =>
    Math.round((getItemQuantity(item) * parseCostValue(item.partsCost) + Number.EPSILON) * 100) / 100;
  const hasRecordedMaterials = (item: ExecutionItem) =>
    Boolean(
      item.partsUsed?.trim() ||
      parseCostValue(item.partsCost) > 0 ||
      item.attachments?.length,
    );
  const materialItems = currentExecution.items.filter(
    (item) =>
      item.status === "changed" ||
      isMechanicReturnedItem(item.id) ||
      hasRecordedMaterials(item),
  );
  const materialCostTotal = Math.round(
    materialItems
      .reduce((total, item) => total + getItemLineTotal(item), 0) * 100,
  ) / 100;
  const laborCost = parseCostValue(String(selectedTask?.laborCost ?? "0"));
  const workOrderCostTotal = Math.round((materialCostTotal + laborCost + Number.EPSILON) * 100) / 100;
  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
      maximumFractionDigits: 2,
    }).format(value);
  const applyChangeOrConfirmStart = (change: () => void) => {
    if (
      isMechanic &&
      selectedTask &&
      (isUpcomingStatus(selectedTask.status) || isReturnedWorkOrder)
    ) {
      setPendingStartChange(() => change);
      return;
    }
    change();
  };

  const confirmStartWorkOrder = async () => {
    if (!selectedTask || !pendingStartChange) return;

    try {
      await updateWorkOrderProgress(selectedTask.id, { action: "START" });
      const startedTask = {
        ...selectedTask,
        status: MaintenanceStatus.IN_PROGRESS,
      };
      setTasks((prev) =>
        prev.map((task) => (task.id === startedTask.id ? startedTask : task)),
      );
      setSelectedTask(startedTask);
      pendingStartChange();
      setPendingStartChange(null);
      setToast({ type: "success", message: "Work order started successfully." });
    } catch (error) {
      console.error("Failed to start work order", error);
      setToast({
        type: "error",
        message: error instanceof Error ? error.message : "Failed to start work order.",
      });
    }
  };

  const resumeRepairHeldWorkOrder = async () => {
    if (
      resumingRepairHeldWorkOrder ||
      !selectedTask ||
      !isMechanic ||
      selectedTask.assignedMechanicId !== currentUser?.id ||
      maintenanceRepairHold?.state !== "READY_TO_RESUME"
    ) return;

    setResumingRepairHeldWorkOrder(true);
    try {
      const result = await updateWorkOrderProgress(selectedTask.id, {
        action: "RESUME",
        workOrderProgress: {},
      });
      const resumedTask = {
        ...selectedTask,
        status: result.status ?? selectedTask.status,
        workOrderProgress: result.workOrderProgress,
      };
      setTasks((previous) =>
        previous.map((task) => task.id === resumedTask.id ? resumedTask : task),
      );
      setSelectedTask(resumedTask);
      setToast({ type: "success", message: "Work resumed. Your saved progress is ready to continue." });
    } catch (error) {
      setToast({
        type: "error",
        message: error instanceof Error ? error.message : "Could not resume this work order.",
      });
    } finally {
      setResumingRepairHeldWorkOrder(false);
    }
  };

  const updateExecutionItemStatus = (
    taskId: string,
    itemId: string,
    status: ExecutionStatus,
  ) => {
    if (!canModifySelectedTask) return;

    applyChangeOrConfirmStart(() => setExecutions((prev) => {
      const next = new Map(prev);
      const cur = next.get(taskId) || {
        done: false,
        items: [] as ExecutionItem[],
      };
      const items = cur.items.map((item) =>
        item.id === itemId ? { ...item, status } : item,
      );
      const updatedExecution = { ...cur, items };
      next.set(taskId, updatedExecution);

      const checklistItems = selectedTask ? checklists.get(taskId) || [] : [];
      if (selectedTask) {
        persistTaskStatus(
          taskId,
          deriveTaskStatus(selectedTask, checklistItems, updatedExecution),
        );
      }

      return next;
    }));
  };

  const updateExecutionItemNote = (
    taskId: string,
    itemId: string,
    note: string,
  ) => {
    if (!canModifySelectedTask) return;

    applyChangeOrConfirmStart(() => setExecutions((prev) => {
      const next = new Map(prev);
      const cur = next.get(taskId) || {
        done: false,
        items: [] as ExecutionItem[],
      };
      const items = cur.items.map((item) =>
        item.id === itemId ? { ...item, note } : item,
      );
      next.set(taskId, { ...cur, items });
      return next;
    }));
  };

  const updateExecutionItemField = (
    taskId: string,
    itemId: string,
    field: keyof Pick<ExecutionItem, "partsUsed" | "partsCost" | "quantity">,
    value: string,
  ) => {
    const item = executions.get(taskId)?.items.find((entry) => entry.id === itemId);
    if (!item || (!canModifySelectedTask && !canEditPartsForItem(item))) return;

    applyChangeOrConfirmStart(() => setExecutions((prev) => {
      const next = new Map(prev);
      const cur = next.get(taskId) || {
        done: false,
        items: [] as ExecutionItem[],
      };
      const items = cur.items.map((item) =>
        item.id === itemId ? { ...item, [field]: value } : item,
      );
      next.set(taskId, { ...cur, items });
      return next;
    }));
  };

  const updateExecutionItemAttachments = (
    taskId: string,
    itemId: string,
    files: FileList | null,
  ) => {
    if (!canModifySelectedTask) return;
    if (!files?.length) return;
    void (async () => {
      const uploaded: WorkOrderAttachment[] = [];
      const failures: string[] = [];
      for (const file of Array.from(files)) {
        try {
          uploaded.push(await uploadWorkOrderAttachment(taskId, itemId, file));
        } catch (error) {
          failures.push(error instanceof Error ? error.message : `Could not upload ${file.name}.`);
        }
      }
      if (uploaded.length) {
        applyChangeOrConfirmStart(() => setExecutions((prev) => {
          const next = new Map(prev);
          const cur = next.get(taskId) || { done: false, items: [] as ExecutionItem[] };
          const items = cur.items.map((item) => item.id === itemId
            ? {
                ...item,
                attachments: mergeUploadedWorkOrderAttachments(item.attachments ?? [], uploaded),
              }
            : item);
          next.set(taskId, { ...cur, items });
          return next;
        }));
      }
      if (failures.length) setToast({ type: "error", message: failures.join(" ") });
      else if (uploaded.length) setToast({ type: "success", message: "Attachment uploaded." });
    })();
  };

  const removeExecutionItemAttachment = async (taskId: string, itemId: string, attachment: WorkOrderAttachment) => {
    setAttachmentDeleteBusy(true);
    setAttachmentDeleteError("");
    try {
      await deleteWorkOrderAttachment(taskId, attachment.id);
      setExecutions((prev) => {
        const next = new Map(prev);
        const current = next.get(taskId);
        if (!current) return next;
        next.set(taskId, {
          ...current,
          items: current.items.map((item) => item.id === itemId
            ? { ...item, attachments: (item.attachments ?? []).filter((file) => file.id !== attachment.id) }
            : item),
        });
        return next;
      });
      setToast({ type: "success", message: "Attachment deleted." });
      setAttachmentDeleteTarget(null);
    } catch (error) {
      setAttachmentDeleteError(error instanceof Error ? error.message : "Could not delete attachment.");
      setToast({ type: "error", message: error instanceof Error ? error.message : "Could not delete attachment." });
    } finally {
      setAttachmentDeleteBusy(false);
    }
  };

  const handleStatusChange = (id: string, newStatus: ItemStatus) => {
    if (!selectedTask || (!canModifySelectedTask && !canChiefReviewSelectedTask)) return;
    applyChangeOrConfirmStart(() => setChecklists((prev) => {
      const next = new Map(prev);
      const items = next.get(selectedTask.id);
      if (items) {
        const updatedItems = items.map((item) =>
          item.id === id ? { ...item, status: newStatus } : item,
        );
        next.set(selectedTask.id, updatedItems);
        persistTaskStatus(
          selectedTask.id,
          deriveTaskStatus(selectedTask, updatedItems, currentExecution),
        );
      }
      return next;
    }));
  };

  const handleNoteChange = (id: string, note: string) => {
    if (!selectedTask || (!canModifySelectedTask && !canChiefReviewSelectedTask)) return;
    applyChangeOrConfirmStart(() => setChecklists((prev) => {
      const next = new Map(prev);
      const items = next.get(selectedTask.id);
      if (items) {
        next.set(
          selectedTask.id,
          items.map((item) => (item.id === id ? { ...item, note } : item)),
        );
      }
      return next;
    }));
  };

  const getExecutionItemData = (itemId: string) => {
    if (!selectedTask) return null;
    const executionRecord = executions.get(selectedTask.id);
    if (!executionRecord) return null;
    return executionRecord.items.find((item) => item.id === itemId);
  };

  const failedCount = currentChecklist.filter(
    (item) => item.status === "fail",
  ).length;
  const notCheckedCount = currentChecklist.filter(
    (item) => item.status === "notChecked",
  ).length;
  const pendingCount = currentChecklist.filter(
    (item) => item.status === "pending",
  ).length;
  const inspectionAction =
    notCheckedCount > 0
      ? "RETURN"
      : failedCount > 0
        ? "REPAIR"
        : "APPROVE";
  const requiredPartsItems = currentExecution.items.filter(
    (item) => item.status === "changed",
  );
  const partsDetailsComplete = requiredPartsItems.every((item) =>
    Boolean(item.partsUsed?.trim()) &&
      Number.isFinite(Number(item.quantity)) &&
      Number(item.quantity) > 0,
  );
  const changedPartsCostsComplete = requiredPartsItems.every((item) =>
      Boolean(item.partsCost?.trim()) &&
      Number.isFinite(Number(item.partsCost)) &&
      Number(item.partsCost) >= 0,
  );
  const canSubmitInspection =
    canChiefReviewSelectedTask &&
    currentChecklist.length > 0 &&
    pendingCount === 0 &&
    (inspectionAction === "APPROVE"
      ? Number.isFinite(Number(currentExecution.laborCost || selectedTask?.laborCost)) &&
        Number(currentExecution.laborCost || selectedTask?.laborCost) >= 0 &&
        partsDetailsComplete &&
        changedPartsCostsComplete
      : Boolean(currentExecution.remarks?.trim()));
  const serviceOdometerReading = Number(currentExecution.serviceOdometerReading);
  const missingExecutionEvidence = currentExecution.items.filter((item) =>
    (item.requiresNote && !item.note.trim()) ||
    ((item.requiresPhoto || item.status === "changed") && !item.attachments?.length) ||
    (item.measurementLabel && (!item.measurementValue?.trim() || !Number.isFinite(Number(item.measurementValue)))),
  );
  const canSubmitWorkOrder =
    canModifySelectedTask &&
    currentExecution.done &&
    currentExecution.items.length > 0 &&
    currentExecution.items.every(
      (item) => item.status === "checked" || item.status === "changed",
    ) &&
    missingExecutionEvidence.length === 0 &&
    Number.isSafeInteger(serviceOdometerReading) &&
    serviceOdometerReading > 0 &&
    Boolean(currentExecution.maintenanceRemarks?.trim());
  const workOrderIsCompleted = selectedTask?.status === MaintenanceStatus.COMPLETED;
  const workOrderIsCancelled = selectedTask?.status === MaintenanceStatus.CANCELLED;
  const workOrderIsReferredToRepair =
    Boolean(selectedTask?.repairReferral) ||
    selectedWorkOrderProgress?.workflowStatus === "For Repair";
  const repairReferralStatus = selectedTask?.repairReferral?.status;
  const linkedRepairStatus = selectedTask && liveRepairTicket &&
    liveRepairTicket.scheduleId === selectedTask.id
    ? liveRepairTicket.status
    : selectedTask?.repairReferral?.repairStatus;
  const repairHandoffDetail = !selectedTask?.repairReferral
    ? "Repair referral is being prepared"
    : repairReferralStatus === "QUEUED"
      ? "Queued for VRMS"
      : repairReferralStatus === "SENT"
        ? "Sent to VRMS; awaiting acceptance"
        : repairReferralStatus === "FAILED"
          ? "Delivery failed; referral needs attention"
          : repairReferralStatus === "REJECTED"
            ? "VRMS rejected the referral"
            : repairReferralStatus === "CANCELLED"
              ? "Repair handoff cancelled; follow-up needed"
              : linkedRepairStatus
                ? `Accepted by VRMS; repair status: ${linkedRepairStatus.replace(/_/g, " ")}`
                : "Accepted by VRMS; repair is in progress";
  const workOrderIsSubmitted = Boolean(
    selectedTask &&
      (isDoneStatus(selectedTask.status) ||
        ["Submitted", "In Review", "For Review", "For Verification", "Done", "Approved"].includes(
          selectedWorkOrderProgress?.workflowStatus ?? "",
        )),
  );
  const workOrderHasStarted = Boolean(
    selectedTask &&
      (isInProgressStatus(selectedTask.status) ||
        isDoneStatus(selectedTask.status) ||
        workOrderIsCompleted ||
        workOrderIsReferredToRepair ||
        isReturnedWorkOrder ||
        currentExecution.done ||
        currentExecution.items.some((item) => item.status !== "pending")),
  );
  const executionChecklistComplete =
    currentExecution.items.length > 0 &&
    executionPendingCount === 0 &&
    executionEvidencePendingCount === 0 &&
    Number.isSafeInteger(serviceOdometerReading) &&
    serviceOdometerReading > 0 &&
    Boolean(currentExecution.maintenanceRemarks?.trim());
  const executionStepComplete =
    !isReturnedWorkOrder &&
    !workOrderIsReferredToRepair &&
    currentExecution.done &&
    executionChecklistComplete;
  const workOrderTrackCurrent = workOrderIsCompleted
    ? 4
    : isReturnedWorkOrder
      ? 1
      : workOrderIsSubmitted
        ? 2
        : workOrderHasStarted
          ? 1
          : 0;
  const workOrderTrackIsOffPath = workOrderIsCancelled || workOrderIsReferredToRepair;
  const executionItemsCompleted = currentExecution.items.length - executionPendingCount;
  const inspectionHistory = selectedWorkOrderProgress?.inspectionHistory ?? [];
  const latestInspectionReview = inspectionHistory[inspectionHistory.length - 1];
  const workOrderProgressMessage = workOrderIsCancelled || workOrderIsReferredToRepair
    ? ""
    : isReturnedWorkOrder
      ? latestInspectionReview?.remarks
        ? `Sent back by the Chief Mechanic: ${latestInspectionReview.remarks}`
        : "Sent back by the Chief Mechanic. Review requested changes and resubmit."
      : workOrderIsCompleted
        ? "Work order reviewed and completed."
        : workOrderIsSubmitted
          ? "Submitted; waiting for Chief Mechanic review."
          : executionStepComplete
            ? "Execution is complete and ready for Chief Mechanic review."
            : !workOrderHasStarted
              ? canMechanicStartTask
                ? "Ready to start when you are."
                : "Waiting for schedule eligibility."
              : currentExecution.items.length === 0
                ? "Execution checklist is not available yet."
                : `${executionItemsCompleted} of ${currentExecution.items.length} execution items complete${executionEvidencePendingCount > 0 ? `; ${executionEvidencePendingCount} evidence item${executionEvidencePendingCount === 1 ? "" : "s"} needed` : ""}`;
  const setExecutionDone = (taskId: string, done: boolean) => {
    if (!canModifySelectedTask) return;

    applyChangeOrConfirmStart(() => setExecutions((prev) => {
      const next = new Map(prev);
      const cur = next.get(taskId) || { done: false, items: [] };
      const updatedExecution = { ...cur, done };
      next.set(taskId, updatedExecution);

      if (done && selectedTask) {
        const checklistItems = checklists.get(taskId) || [];
        persistTaskStatus(
          taskId,
          deriveTaskStatus(selectedTask, checklistItems, updatedExecution),
        );
      }

      return next;
    }));

    if (done) {
      setChecklists((prev) => {
        const next = new Map(prev);
        const checklistItems = next.get(taskId);
        const executionRecord = executions.get(taskId);
        if (checklistItems && executionRecord) {
          next.set(
            taskId,
            checklistItems.map((item) => {
              const execItem = executionRecord.items.find(
                (exec) => exec.id === item.id,
              );
              return execItem
                ? {
                    ...item,
                    partsUsed:
                      execItem.status === "changed"
                        ? execItem.partsUsed || item.partsUsed
                        : item.partsUsed,
                    note: item.note || execItem.note || "",
                  }
                : item;
            }),
          );
        }
        return next;
      });
    }
  };

  const confirmWorkOrderAction = async () => {
    if (!selectedTask) return;

    if (pendingWorkOrderAction === "executionComplete") {
      setExecutionDone(selectedTask.id, true);
      setToast({
        type: "success",
        message: "Execution checklist completed successfully.",
      });
    }

    if (pendingWorkOrderAction === "inspectionComplete") {
      try {
        const progress = buildBackendWorkOrderProgress(
          currentChecklist,
          currentExecution,
          selectedTask.workOrderProgress,
        );
        if (isChiefMechanic && canChiefReviewSelectedTask) {
          await updateWorkOrderProgress(selectedTask.id, {
            ...progress,
            action: inspectionAction,
            laborCost:
              currentExecution.laborCost || selectedTask.laborCost,
          });
          setToast({
            type: "success",
            message:
              inspectionAction === "APPROVE"
                ? "Work order approved and completed."
                : inspectionAction === "RETURN"
                  ? "Work order returned to the mechanic."
                  : "Work order returned for repair.",
          });
        } else if (isMechanic && canSubmitWorkOrder) {
          await updateWorkOrderProgress(selectedTask.id, {
            ...progress,
            action: "SUBMIT",
            serviceOdometerReading,
            maintenanceRemarks: currentExecution.maintenanceRemarks,
          });
          setToast({
            type: "success",
            message: "Work order submitted for Chief Mechanic inspection.",
          });
        } else {
          return;
        }
        await refreshWorkOrders(false);
        setSelectedTask(null);
      } catch (error) {
        setToast({
          type: "error",
          message:
            error instanceof Error
              ? error.message
              : "Could not update the work-order inspection status.",
        });
      }
    }

    setPendingWorkOrderAction(null);
  };

  const updateExecutionField = (
    taskId: string,
    field: keyof Omit<ExecutionRecord, "done" | "items">,
    value: string | string[],
  ) => {
    if (!canModifySelectedTask && !canChiefReviewSelectedTask) return;

    applyChangeOrConfirmStart(() => setExecutions((prev) => {
      const next = new Map(prev);
      const cur = next.get(taskId) || {
        done: false,
        items: [],
        attachments: [],
        remarks: "",
        technicianSignature: "",
      };
      // assign explicitly to avoid unsafe any usage
      if (field === "attachments") {
        (cur as ExecutionRecord).attachments = value as string[];
      } else if (field === "remarks") {
        (cur as ExecutionRecord).remarks = value as string;
      } else if (field === "technicianSignature") {
        (cur as ExecutionRecord).technicianSignature = value as string;
      } else if (field === "serviceOdometerReading") {
        cur.serviceOdometerReading = value as string;
      } else if (field === "maintenanceRemarks") {
        cur.maintenanceRemarks = value as string;
      } else if (field === "laborCost") {
        cur.laborCost = value as string;
      }
      next.set(taskId, cur);
      return next;
    }));
  };

  return (
    <div className={containerClasses}>
      <div className="fixed right-6 top-6 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3">
        {toast && <ToastNotification type={toast.type} message={toast.message} />}
      </div>
      <PageHeader
        icon={Wrench}
        title="WORK ORDERS"
        subtitle="Complete your assigned tasks and vehicle checklists"
      />

      {!selectedTask ? (
        <section className="overflow-visible">
          <div className="flex flex-col gap-4 border-b border-[var(--color-divider)] px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
            <SearchInput
                placeholder="Search vehicle, task, or mechanic..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
              />
            <div className="flex flex-wrap items-center gap-3">
              <FilterDropdown
                open={showFilters}
                onToggle={() => setShowFilters((current) => !current)}
                statuses={workOrderStatusOptions}
                statusLabels={{ REPAIR_REFERRED: "Repair referred" }}
                selectedStatuses={selectedStatusFilters}
                onStatusChange={(statuses) => {
                  setSelectedStatusFilters(statuses);
                  setCurrentPage(1);
                }}
                dateFrom={dateFromFilter}
                dateTo={dateToFilter}
                onDateFromChange={(value) => {
                  setDateFromFilter(value);
                  setCurrentPage(1);
                }}
                onDateToChange={(value) => {
                  setDateToFilter(value);
                  setCurrentPage(1);
                }}
                activeCount={selectedStatusFilters.length + (priorityFilter !== "All" ? 1 : 0) + (dateFromFilter || dateToFilter ? 1 : 0) + (sortField !== "updatedAt" || sortDirection !== "desc" ? 1 : 0)}
                statusCounts={statusCounts}
                onClear={() => {
                  setSelectedStatusFilters([]);
                  setPriorityFilter("All");
                  setDateFromFilter("");
                  setDateToFilter("");
                  setSortField("updatedAt");
                  setSortDirection("desc");
                  setCurrentPage(1);
                }}
              >
                <div className="grid gap-3">
                  <FilterSelect
                    label="Sort by"
                    ariaLabel="Sort work orders"
                    value={`${sortField}-${sortDirection}`}
                    onChange={(value) => {
                      const [field, direction] = value.split("-") as [
                        "updatedAt" | "date" | "workOrderNumber" | "priority",
                        "asc" | "desc",
                      ];
                      setSortField(field);
                      setSortDirection(direction);
                      setCurrentPage(1);
                    }}
                    options={[
                      { value: "updatedAt-desc", label: "Updated: Newest, Priority: High to Low" },
                      { value: "date-asc", label: "Date Created: Ascending" },
                      { value: "date-desc", label: "Date Created: Descending" },
                      { value: "workOrderNumber-asc", label: "Work Order No.: Ascending" },
                      { value: "workOrderNumber-desc", label: "Work Order No.: Descending" },
                      { value: "priority-desc", label: "Priority: High to Low" },
                      { value: "priority-asc", label: "Priority: Low to High" },
                    ]}
                  />
                  <FilterSelect
                    label="Priority"
                    ariaLabel="Filter by work order priority"
                    value={priorityFilter}
                    onChange={(value) => {
                      setPriorityFilter(value as MaintenancePriority | "All");
                      setCurrentPage(1);
                    }}
                    options={[
                      { value: "All", label: "All Priorities" },
                      ...Object.values(MaintenancePriority).map((priority) => ({
                        value: priority,
                        label: maintenancePriorityLabels[priority],
                      })),
                    ]}
                  />
                </div>
              </FilterDropdown>
            </div>
          </div>

          <DataTable
            data={paginatedTasks}
            loading={workOrdersLoading}
            getRowKey={(task) => task.id}
            minWidth="900px"
            density="compact"
            emptyMessage={workOrdersState === "error" ? (
              <div className="flex flex-col items-center gap-3 text-body">
                <span role="status">Work orders couldn’t load. Check your connection and try again.</span>
                <button
                  type="button"
                  onClick={() => void refreshWorkOrders()}
                  className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]"
                >
                  Retry
                </button>
              </div>
            ) : "No active work orders found."}
            onRowClick={handleSelectTask}
            columns={[
              {
                key: "workOrder",
                header: "Work Order NO.",
                width: "11%",
                render: (task) => {
                  const number = task.workOrderNumber
                    ? formatWorkOrderNumberForDisplay(task.workOrderNumber)
                    : "N/A";
                  return (
                    <div className="min-w-0">
                      <span title={task.workOrderNumber ?? undefined} aria-label={task.workOrderNumber ? `Work order number ${task.workOrderNumber}` : "Work order number unavailable"}>
                        {number}
                      </span>
                    </div>
                  );
                },
              },
              {
                key: "plate no",
                header: "Plate No.",
                width: "9%",
                render: (task) => <PlateText plate={getVehiclePlateNumber(task.vehicleId)} />,
              },
              {
                key: "type",
                header: "Maintenance Type",
                width: "14%",
                render: (task) => task.title,
              },
              {
                key: "priority",
                header: "Priority",
                width: "8%",
                render: (task) => {
                  const priority = task.priority ?? MaintenancePriority.MEDIUM;
                  return <MaintenancePriorityText priority={priority} />;
                },
              },
              {
                key: "mechanic",
                header: "Mechanic",
                width: "11%",
                render: (task) => task.assignedDriver,
              },
              {
                key: "created",
                header: "Date Created",
                width: "8%",
                render: (task) => task.date,
              },
              {
                key: "queue",
                header: "Queue",
                width: "18%",
                render: (task) => {
                  const blockers = isQueuedWorkOrder(task)
                    ? activeBlockersByVehicle.get(normalizeQueueVehicleId(task.vehicleId)) ?? []
                    : [];
                  return blockers.length > 0 ? (
                    <WorkOrderQueueCue blockers={blockers} onOpen={handleSelectTask} />
                  ) : (
                    <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-success-bg)] px-2 text-caption font-semibold text-[var(--color-brand-success)]">
                      Clear
                    </span>
                  );
                },
              },
              {
                key: "status",
                header: "Status",
                width: "15%",
                render: (task) => {
                  const referralStatus = task.repairReferral?.status;
                  const repairReferralCue = isRepairReferredTask(task);
                  return (
                    <div className="flex flex-col items-start gap-1.5">
                      <MaintenanceStatusBadge
                        status={getDisplayStatus(task)}
                        label={getWorkOrderStatusLabel(getDisplayStatus(task), task.workOrderProgress, task.dueDate ?? task.targetDueDate)}
                      />
                      {repairReferralCue && (
                        <span
                          className={`inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-caption font-semibold ${
                            referralStatus === "FAILED" || referralStatus === "REJECTED"
                              ? "border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]"
                              : "border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                          }`}
                          aria-label={
                            referralStatus
                              ? `Repair referral: ${repairReferralStatusLabels[referralStatus]}`
                              : "Repair referral pending"
                          }
                        >
                          {referralStatus
                            ? `Referral · ${repairReferralStatusLabels[referralStatus]}`
                            : "Referral pending"}
                        </span>
                      )}
                    </div>
                  );
                },
              },
              {
                key: "actions",
                header: "Actions",
                width: "8%",
                align: "center",
                render: (task) => (
                  <ActionMenu
                    open={openActionMenuId === task.id}
                    onDismiss={() => setOpenActionMenuId(null)}
                    onToggle={(event) => {
                      event.stopPropagation();
                      setOpenActionMenuId((current) =>
                        current === task.id ? null : task.id,
                      );
                    }}
                    onView={() => {
                      setOpenActionMenuId(null);
                      handleSelectTask(task);
                    }}
                  />
                ),
              },
            ]}
          />
          {activeTasks.length > workOrdersPerPage ? (
            <div className="px-6">
              <Pagination
                page={activePage}
                totalPages={totalPages}
                totalItems={activeTasks.length}
                pageSize={workOrdersPerPage}
                pageSizeOptions={[5, 8, 10, 15, 20]}
                onPageChange={setCurrentPage}
                onPageSizeChange={(pageSize) => {
                  setWorkOrdersPerPage(pageSize);
                  setCurrentPage(1);
                }}
              />
            </div>
          ) : null}
        </section>
      ) : (
        <div
          ref={detailRef}
        >
          {/* Back Button */}
          <button
            onClick={() => {
              setSelectedTask(null);
              setWorkOrderStep(1);
            }}
            className={backButtonClasses}
          >
            <ChevronLeft size={16} />
            {isMechanic ? "Back to Assigned Orders" : "Back to Work Orders"}
          </button>

          <section className="mb-6" aria-labelledby="work-order-overview-title">
              <div className="flex flex-col gap-4 border-b border-[var(--color-divider)] pb-5 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <h1 id="work-order-overview-title" className="break-words text-title font-semibold text-[var(--color-text-primary)]">
                    <PlateText plate={getVehiclePlateNumber(selectedTask.vehicleId)} />
                    <span aria-hidden="true" className="px-2 text-[var(--color-text-secondary)]">·</span>
                    {selectedTask.title}
                  </h1>
                  <p className="mt-1 whitespace-nowrap font-mono text-small text-[var(--color-text-secondary)]" title={selectedTask.workOrderNumber ?? undefined}>
                    {selectedTask.workOrderNumber ? formatWorkOrderNumberForDisplay(selectedTask.workOrderNumber) : "Work order number not recorded"}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <MaintenanceStatusBadge
                      status={getDisplayStatus(selectedTask)}
                      label={getWorkOrderStatusLabel(getDisplayStatus(selectedTask), selectedTask.workOrderProgress, selectedTask.dueDate ?? selectedTask.targetDueDate)}
                    />
                    <MaintenancePriorityText priority={selectedTask.priority ?? MaintenancePriority.MEDIUM} fullLabel />
                  </div>
                </div>
                {!isMechanic && <div className="flex shrink-0 flex-wrap gap-2">
                  {isAdmin && selectedTask.status !== MaintenanceStatus.CANCELLED && (
                    <ActionButton
                      onClick={() => void handleMaintenanceLogCancellation(selectedTask)}
                      variant="secondary"
                      disabled={cancellingTaskId === selectedTask.id}
                    >
                      {cancellingTaskId === selectedTask.id ? "Cancelling…" : "Cancel Work Order"}
                    </ActionButton>
                  )}
                  <ExportButton
                    open={isWorkOrderExportMenuOpen}
                    onDismiss={() => setIsWorkOrderExportMenuOpen(false)}
                    onToggle={(event) => {
                      event.stopPropagation();
                      setIsWorkOrderExportMenuOpen((current) => !current);
                    }}
                    onPdf={exportPdf}
                  />
                </div>}
              </div>
          </section>

          <section
            className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5"
            aria-labelledby="work-order-progress-title"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 id="work-order-progress-title" className="text-group font-bold text-[var(--color-text-primary)]">
                Work progress
              </h2>
              {workOrderTrackIsOffPath && (
                <span className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${workOrderIsCancelled ? "bg-[var(--color-input-bg)] text-[var(--color-text-secondary)]" : "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"}`}>
                  {workOrderIsCancelled ? "Cancelled" : "Sent to repair"}
                </span>
              )}
            </div>

            {workOrderTrackIsOffPath ? (
              <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-4 py-3">
                <p className="text-body font-semibold text-[var(--color-text-primary)]">
                  {workOrderIsCancelled ? "This work order was cancelled." : repairHandoffDetail}
                </p>
              </div>
            ) : (
              <ol
                className="mt-5 grid grid-cols-4"
                aria-label="Work order progress steps"
                role="list"
              >
                {["To start", "In progress", "Chief review", "Completed"].map((label, index) => {
                  const isComplete = index < workOrderTrackCurrent;
                  const isCurrent = index === workOrderTrackCurrent;
                  const stepIsReturned = isCurrent && isReturnedWorkOrder;
                  const stepNote = index === 1 && currentExecution.items.length > 0
                    ? `${executionItemsCompleted}/${currentExecution.items.length} items`
                    : "";

                  return (
                    <li
                      key={label}
                      className="relative flex min-w-0 flex-col items-center gap-1.5 px-1 text-center"
                      aria-current={isCurrent ? "step" : undefined}
                    >
                      {index > 0 && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-0 right-1/2 top-[9px] h-0.5 ${isComplete || isCurrent ? "bg-[var(--color-brand-primary)]" : "bg-[var(--color-border)]"}`}
                        />
                      )}
                      {index < 3 && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-1/2 right-0 top-[9px] h-0.5 ${isComplete ? "bg-[var(--color-brand-primary)]" : "bg-[var(--color-border)]"}`}
                        />
                      )}
                      <span className={`relative z-10 flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                        isComplete
                          ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                          : isCurrent
                            ? stepIsReturned
                              ? "border-[var(--color-brand-warning)] bg-[var(--color-card-bg)]"
                              : "border-[var(--color-brand-primary)] bg-[var(--color-card-bg)]"
                            : "border-[var(--color-border)] bg-[var(--color-card-bg)]"
                      }`}>
                        {isComplete ? (
                          <Check size={12} strokeWidth={3.4} aria-hidden="true" />
                        ) : isCurrent ? (
                          <span className={`h-2 w-2 rounded-full ${stepIsReturned ? "bg-[var(--color-brand-warning)]" : "bg-[var(--color-brand-primary)]"}`} />
                        ) : null}
                      </span>
                      <span className={`max-w-full text-caption font-semibold leading-4 sm:text-body ${
                        isCurrent
                          ? stepIsReturned
                            ? "text-[var(--color-brand-warning)]"
                            : "text-[var(--color-brand-primary)]"
                          : isComplete
                            ? "text-[var(--color-text-primary)]"
                            : "text-[var(--color-text-secondary)]"
                      }`}>
                        {stepIsReturned ? "Sent back" : label}
                      </span>
                      {stepNote && (
                        <span className="text-caption leading-4 text-[var(--color-text-secondary)]">
                          {stepNote}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}

            {workOrderProgressMessage && (
              <p className={`mt-4 text-body leading-5 ${isReturnedWorkOrder ? "text-[var(--color-brand-warning)]" : "text-[var(--color-text-secondary)]"}`}>
                {workOrderProgressMessage}
              </p>
            )}
          </section>

          {maintenanceRepairHold && (
            <section
              className="mb-6 rounded-xl border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-5"
              aria-live="polite"
              role="status"
            >
              <h2 className="text-group font-bold text-[var(--color-brand-warning)]">
                {maintenanceRepairHold.state === "BLOCKED"
                  ? "Maintenance paused while repair is open"
                  : "Repair closed — ready to resume"}
              </h2>
              <p className="mt-2 text-body text-[var(--color-brand-warning)]">
                {maintenanceRepairHold.state === "BLOCKED"
                  ? `Your progress is saved. Resume after all open repair tickets close${maintenanceRepairHold.repairTickets.length ? ` (${maintenanceRepairHold.repairTickets.map((ticket) => ticket.number ?? ticket.id).join(", ")})` : ""}.`
                  : "Your progress is saved. Resume this work order when you are ready to continue."}
              </p>
              {maintenanceRepairHold.state === "READY_TO_RESUME" &&
                isMechanic &&
                selectedTask.assignedMechanicId === currentUser?.id && (
                  <ActionButton
                    className="mt-4"
                    variant="primary"
                    disabled={resumingRepairHeldWorkOrder}
                    onClick={() => void resumeRepairHeldWorkOrder()}
                  >
                    {resumingRepairHeldWorkOrder ? "Resuming…" : "Resume Work Order"}
                  </ActionButton>
                )}
            </section>
          )}

          {isMechanic &&
            selectedVehicleUnderRepair &&
            isQueuedWorkOrder(selectedTask) && (
              <section
                className="mb-6 rounded-xl border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-5"
                aria-live="polite"
                role="status"
              >
                <h2 className="text-group font-bold text-[var(--color-brand-warning)]">
                  Waiting for vehicle repair to close
                </h2>
                <p className="mt-2 text-body text-[var(--color-brand-warning)]">
                  This work order stays queued while the truck is Under Repair. After the repair closes, refresh the work order and start it when you are ready; it will not start automatically.
                </p>
              </section>
            )}

          {selectedTask.repairReferral && (
            <section
              className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5"
              aria-labelledby="repair-referral-title"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3
                    id="repair-referral-title"
                    className="text-body font-bold text-[var(--color-text-primary)]"
                  >
                    VRMS repair handoff
                  </h3>
                  <p className="mt-1 text-body text-[var(--color-text-secondary)]">
                    {selectedTask.repairReferral.status === "QUEUED"
                      ? "Sending this work order to VRMS."
                      : selectedTask.repairReferral.status === "SENT"
                        ? "Sent to VRMS; awaiting Admin review."
                        : selectedTask.repairReferral.status === "FAILED"
                          ? "Couldn't reach VRMS."
                          : selectedTask.repairReferral.status === "REJECTED"
                            ? "VRMS rejected this referral."
                            : selectedTask.repairReferral.status === "CANCELLED"
                              ? "The VRMS repair was cancelled; Chief Mechanic follow-up is needed."
                              : "This work order is linked to a VRMS repair."}
                  </p>
                </div>
                <span className="rounded-md bg-[var(--color-input-bg)] px-3 py-1 text-caption font-semibold text-[var(--color-text-primary)]">
                  {selectedTask.repairReferral.status}
                </span>
              </div>

              {selectedTask.repairReferral.status === "ACCEPTED" && (
                <div className="mt-3 space-y-1 text-body text-[var(--color-text-secondary)]">
                  <p>
                    Ticket:{" "}
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {liveRepairTicket?.scheduleId === selectedTask.id
                        ? liveRepairTicket.repairTicketNumber
                        : selectedTask.repairReferral.repairTicketNumber ??
                          "Linked"}
                    </span>
                    {" · "}
                    Status:{" "}
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {(liveRepairTicket?.scheduleId === selectedTask.id
                        ? liveRepairTicket.status
                        : selectedTask.repairReferral.repairStatus ??
                          "Awaiting update"
                      ).replace(/_/g, " ")}
                    </span>
                  </p>
                  {(liveRepairTicket?.scheduleId === selectedTask.id
                    ? liveRepairTicket.outsideShopName
                    : selectedTask.repairReferral.outsideShopName) && (
                    <p>
                      Outside shop:{" "}
                      {liveRepairTicket?.scheduleId === selectedTask.id
                        ? liveRepairTicket.outsideShopName
                        : selectedTask.repairReferral.outsideShopName}
                    </p>
                  )}
                  {repairStatusReadError && (
                    <p className="text-[var(--color-brand-warning)]" role="status">
                      Live status could not be refreshed. Showing the last
                      status received from VRMS.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRefreshRepairStatus(selectedTask)}
                    disabled={refreshingRepairStatus}
                    className="mt-2 rounded-lg border border-[var(--color-border)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)] disabled:opacity-60"
                  >
                    {refreshingRepairStatus
                      ? "Refreshing status…"
                      : "Refresh live status"}
                  </button>
                </div>
              )}

              {selectedTask.repairReferral.outcomeReason && (
                <p className="mt-3 rounded-lg bg-[var(--color-warning-bg)] px-3 py-2 text-body text-[var(--color-brand-warning)]">
                  VRMS reason: {selectedTask.repairReferral.outcomeReason}
                </p>
              )}
              {selectedTask.repairReferral.status === "FAILED" && isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleRetryRepairReferral(selectedTask)}
                  disabled={retryingReferralId === selectedTask.repairReferral.id}
                  className="mt-4 rounded-lg bg-[var(--color-brand-primary)] px-4 py-2 text-body font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {retryingReferralId === selectedTask.repairReferral.id
                    ? "Retrying…"
                    : "Retry referral"}
                </button>
              )}
            </section>
          )}

          {isMechanic && (
            <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1">
              {[
                { step: 1, label: "Details + Execution" },
                { step: 2, label: "Review + Submit" },
              ].map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setWorkOrderStep(item.step)}
                  className={`rounded-lg px-3 py-2 text-body font-semibold transition ${
                    workOrderStep === item.step
                      ? "bg-[var(--color-brand-primary)] text-white"
                      : "text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {(!isMechanic || workOrderStep === 1) && (
            <>
              {renderScheduleDetails(selectedTask)}
              <section className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-5 py-4">
                  <div>
                    <h3 className="text-group font-bold text-[var(--color-text-primary)]">Schedule extension history</h3>
                    <p className="mt-1 text-body text-[var(--color-text-secondary)]">Requests and due date changes for this work order.</p>
                  </div>
                  <span className="rounded-md bg-[var(--color-card-bg-hover)] px-3 py-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                    {scheduleHistoryState?.scheduleId === selectedTask.id && scheduleHistoryState.loading
                      ? "Loading"
                      : scheduleHistoryState?.scheduleId === selectedTask.id && scheduleHistoryState.history
                        ? `${scheduleHistoryState.history.requests.length + scheduleHistoryState.history.rescheduleEvents.length} records`
                        : "History"}
                  </span>
                </div>
                <div className="space-y-3 p-4">
                  {scheduleHistoryState?.scheduleId !== selectedTask.id || scheduleHistoryState.loading ? (
                    <p role="status" className="text-body text-[var(--color-text-secondary)]">Loading extension history…</p>
                  ) : scheduleHistoryState.error ? (
                    <p role="alert" className="text-body text-[var(--color-brand-danger)]">{scheduleHistoryState.error}</p>
                  ) : scheduleHistoryState.history ? (
                    <>
                      {scheduleHistoryState.history.requests.map((request) => (
                        <article key={request.id} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-body font-semibold text-[var(--color-text-primary)]">
                              {request.reviewStatus === "PENDING" ? "Extension requested" : `Extension ${request.reviewStatus.toLowerCase()}`}
                            </p>
                            <span className="text-caption text-[var(--color-text-secondary)]">{formatHistoryTimestamp(request.requestedAt)}</span>
                          </div>
                          <p className="mt-1 text-body text-[var(--color-text-secondary)]">Requested by {request.actorName} · {request.approvedDueDate ? `Operations set new due date ${request.approvedDueDate}` : request.requestedDueDate ? `Legacy requested date ${request.requestedDueDate}` : "Operations will set the new due date if approved"}</p>
                          <p className="mt-1 whitespace-pre-wrap text-body text-[var(--color-text-primary)]">{request.reason}</p>
                          {request.reviewedByName && <p className="mt-2 text-caption text-[var(--color-text-secondary)]">Reviewed by {request.reviewedByName}{request.reviewedAt ? ` · ${formatHistoryTimestamp(request.reviewedAt)}` : ""}</p>}
                          {request.reviewReason && <p className="mt-1 whitespace-pre-wrap text-body text-[var(--color-text-secondary)]">Review note: {request.reviewReason}</p>}
                        </article>
                      ))}
                      {scheduleHistoryState.history.rescheduleEvents.map((event, index) => (
                        <article key={`${event.changedAt}-${event.source}-${index}`} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3">
                          <p className="text-body font-semibold text-[var(--color-text-primary)]">{event.source === "EXTENSION_APPROVAL" ? "Extension date change" : "Manual schedule date change"}</p>
                          <p className="mt-1 text-body text-[var(--color-text-secondary)]">Changed by {event.actorName} · {formatHistoryTimestamp(event.changedAt)}</p>
                          <p className="mt-1 text-body text-[var(--color-text-primary)]">Due date: {event.previousTargetDueDate ?? "Not recorded"} → {event.newTargetDueDate ?? "Not recorded"}</p>
                        </article>
                      ))}
                      {!scheduleHistoryState.history.requests.length && !scheduleHistoryState.history.rescheduleEvents.length && (
                        <p role="status" className="text-body text-[var(--color-text-secondary)]">No extension or reschedule history recorded.</p>
                      )}
                    </>
                  ) : <p role="status" className="text-body text-[var(--color-text-secondary)]">No extension or reschedule history recorded.</p>}
                </div>
              </section>
            </>
          )}

          {!canMechanicStartTask && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] px-5 py-4">
              <AlertTriangle
                className="mt-0.5 text-[var(--color-brand-warning)]"
                size={20}
              />
              <div>
                <h3 className="font-semibold text-[var(--color-brand-warning)]">
                  {"Work order cannot be started yet"}
                </h3>
                <p className="mt-1 text-body text-[var(--color-brand-warning)]">
                  {getStartLockMessage(selectedTask)}
                </p>
              </div>
            </div>
          )}

          {/* Execution Checklist - same format as inspection checklist */}
          {selectedTask && (!isMechanic || workOrderStep === 1) && (
            <>
              <div
                className="mb-4 overflow-hidden rounded-2xl border border-transparent bg-[var(--color-card-bg)] px-5 py-4 shadow-card sm:px-6"
              >
                <h3 className="text-subheading font-bold text-[var(--color-text-primary)]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-brand-primary)]/10 text-[var(--color-brand-primary)]">
                        <Wrench size={16} aria-hidden="true" />
                      </span>
                      <span>Execution Checklist</span>
                    </span>
                    {isMechanic && <span
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-caption font-semibold ${
                        !canMechanicStartTask
                          ? "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                          : !currentExecution.done
                          ? "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]"
                          : "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]"
                      }`}
                    >
                      {!canMechanicStartTask
                          ? "Locked"
                          : !currentExecution.done
                            ? "In progress"
                            : "Completed"}
                    </span>}
                  </div>
                </h3>
                <p className="mt-2 pl-10 text-body leading-relaxed text-[var(--color-text-secondary)]">
                  {!isMechanic
                    ? "Recorded mechanic selections, notes, parts, and costs for this work order."
                    : canMechanicStartTask
                      ? "Select Checked or Changed for each execution item before completing execution."
                      : "This checklist is read-only until the schedule reaches its active stage."}
                </p>
              </div>

                  <div className={executionTableClasses}>
                  <div className={isMechanic ? tableHeaderClasses : "grid grid-cols-[minmax(12rem,1fr)_minmax(10rem,1.1fr)_88px] items-center gap-2 border-b border-[var(--color-divider)] bg-[var(--color-card-bg)] px-3 py-2.5 text-body font-semibold text-[var(--color-text-secondary)]"}>
                    <div>Execution Item</div>
                    {isMechanic && <>
                      <div className="text-center">Checked</div>
                      <div className="text-center">Changed</div>
                    </>}
                      <div>Note</div>
                      <div className="text-center">Status</div>
                    </div>
                    <div className="divide-y divide-[var(--color-divider)]">
                      {currentExecution.items.map((item) => (
                        <div
                          key={item.id}
                          className={`grid ${isMechanic ? "grid-cols-[minmax(12rem,1fr)_64px_64px_minmax(10rem,1.1fr)_88px]" : "grid-cols-[minmax(12rem,1fr)_minmax(10rem,1.1fr)_88px]"} items-center gap-2 px-3 py-3 transition-colors duration-200 ${
                            item.status === "notChecked"
                              ? "bg-[var(--color-warning-bg)]"
                              : item.status === "changed"
                                ? "bg-[var(--color-info-bg)]"
                                : item.status === "checked"
                                  ? "bg-[var(--color-success-bg)]"
                                  : "hover:bg-[var(--color-card-bg-hover)]"
                          }`}
                        >
                          <div className="text-group font-medium text-[var(--color-text-primary)]">
                            <div>{item.text}</div>
                            {item.instruction && <p className="mt-1 text-caption font-normal text-[var(--color-text-secondary)]">{item.instruction}</p>}
                            {item.requiresNote && <p className="mt-1 text-caption font-semibold text-[var(--color-text-secondary)]">A note is required</p>}
                            {item.requiresPhoto && <p className="mt-1 text-caption font-semibold text-[var(--color-text-secondary)]">Photo evidence is required</p>}
                            {item.expectedResult && <p className="mt-1 text-caption font-normal text-[var(--color-text-secondary)]">Expected: {item.expectedResult}</p>}
                            {item.measurementLabel && (
                              <label className="mt-2 block max-w-xs text-caption font-semibold text-[var(--color-text-secondary)]">
                                {item.measurementLabel}{item.measurementUnit ? ` (${item.measurementUnit})` : ""}
                                {item.measurementMinimum != null || item.measurementMaximum != null ? <span className="ml-1 font-normal">Range: {item.measurementMinimum ?? "any"}–{item.measurementMaximum ?? "any"}</span> : null}
                                <input type="number" step="any" value={item.measurementValue ?? ""} disabled={!canModifySelectedTask || currentExecution.done || !canMechanicStartTask} onChange={(event) => updateMeasurementValue(selectedTask.id, item.id, event.target.value)} className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 py-1.5 text-body font-normal text-[var(--color-text-primary)]" />
                                {item.measurementOutOfRange && <span className="mt-1 block font-semibold text-[var(--color-brand-danger)]">Outside the specified range. Record as a failed inspection for repair.</span>}
                              </label>
                            )}
                            {isMechanic && (
                              <div className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3">
                                <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                                  Photos / Attachments {(item.requiresPhoto || item.status === "changed") && <span className="text-[var(--color-brand-danger)]">*</span>}
                                  <input
                                    type="file"
                                    accept="image/*,video/mp4,application/pdf,text/plain"
                                    multiple
                                    disabled={!canModifySelectedTask || currentExecution.done || !canMechanicStartTask}
                                    onChange={(event) => updateExecutionItemAttachments(selectedTask.id, item.id, event.target.files)}
                                    className="mt-1 w-full text-caption text-[var(--color-text-secondary)] disabled:cursor-not-allowed disabled:opacity-60"
                                  />
                                </label>
                                {item.attachments?.some((attachment) => !attachment.storageName) ? (
                                  <p className="mt-2 text-caption text-[var(--color-brand-warning)]">
                                    An older attachment only has a filename. Select the original file again to restore viewing.
                                  </p>
                                ) : null}
                                {item.attachments?.length ? (
                                  <div className="mt-2 space-y-1">
                                    {item.attachments.map((attachment) => (
                                      <div key={attachment.id || attachment.name} className="flex items-center gap-2 text-caption">
                                        {attachment.storageName ? (
                                          <WorkOrderAttachmentPreview taskId={selectedTask.id} attachment={attachment} />
                                        ) : (
                                          <span className="text-[var(--color-brand-warning)]">Re-upload “{attachment.name}” to make it viewable.</span>
                                        )}
                                        {currentUser?.id === selectedTask.assignedMechanicId && attachment.storageName ? (
                                          <button
                                            type="button"
                                            className="text-[var(--color-brand-danger)] underline"
                                            onClick={() => {
                                              setAttachmentDeleteError("");
                                              setAttachmentDeleteTarget({ taskId: selectedTask.id, itemId: item.id, attachment });
                                            }}
                                          >
                                            Delete
                                          </button>
                                        ) : null}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                                    {item.requiresPhoto || item.status === "changed" ? "Required photo not uploaded." : "No photo or attachment uploaded."}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          {isMechanic && <>
                          <div className="flex justify-center">
                            <button
                              disabled={!canModifySelectedTask || currentExecution.done || !canMechanicStartTask}
                              onClick={() =>
                                updateExecutionItemStatus(
                                  selectedTask.id,
                                  item.id,
                                  "checked",
                                )
                              }
                              className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white transition-all duration-200 ${
                                item.status === "checked"
                                  ? "border-[var(--color-brand-success)] bg-[var(--color-success-bg)]"
                                  : "border-[var(--color-border)] hover:border-[var(--color-brand-success)]"
                              } ${!canModifySelectedTask || currentExecution.done || !canMechanicStartTask ? "cursor-not-allowed opacity-60" : ""}`}
                            >
                              {item.status === "checked" && (
                                <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-success-bg)]" />
                              )}
                            </button>
                          </div>

                          <div className="flex justify-center">
                            <button
                              disabled={!canModifySelectedTask || currentExecution.done || !canMechanicStartTask}
                              onClick={() =>
                                updateExecutionItemStatus(
                                  selectedTask.id,
                                  item.id,
                                  "changed",
                                )
                              }
                              className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white transition-all duration-200 ${
                                item.status === "changed"
                                  ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)]"
                                  : "border-[var(--color-border)] hover:border-[var(--color-brand-primary)]"
                              } ${!canModifySelectedTask || currentExecution.done || !canMechanicStartTask ? "cursor-not-allowed opacity-60" : ""}`}
                            >
                              {item.status === "changed" && (
                                <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-info-bg)]" />
                              )}
                            </button>
                          </div>

                          </>}

                          <div>
                            {isMechanic ? (
                              <input
                                type="text"
                                value={item.note}
                                disabled={!canModifySelectedTask || currentExecution.done || !canMechanicStartTask}
                                onChange={(e) => updateExecutionItemNote(selectedTask.id, item.id, e.target.value)}
                                placeholder="Add note"
                                className={`w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-1.5 text-body outline-none transition-colors focus:border-[var(--color-brand-primary)] focus:bg-[var(--color-input-bg-hover)] text-[var(--color-text-primary)] ${!canModifySelectedTask || currentExecution.done || !canMechanicStartTask ? "opacity-70" : ""}`}
                              />
                            ) : (
                              <p className="text-group leading-6 text-[var(--color-text-secondary)]">{item.note || "No note recorded"}</p>
                            )}
                          </div>

                          <div className="flex justify-center">
                            {item.status === "checked" && (
                              <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-success-bg)] px-2 text-caption font-semibold text-[var(--color-brand-success)]">
                                Checked
                              </span>
                            )}
                            {item.status === "changed" && (
                              <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-brand-primary)]">
                                Changed
                              </span>
                            )}
                            {item.status === "notChecked" && (
                              <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
                                Not Checked
                              </span>
                            )}
                            {item.status === "pending" && (
                              <span className="rounded-md bg-[var(--color-input-bg)] px-3 py-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                                Pending
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 px-6 pb-6">
                      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-3">
                        <span className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                          Assigned Chief Mechanic
                        </span>
                        <p className="mt-1 text-body font-bold text-[var(--color-text-primary)]">
                          {selectedTask.chiefMechanic || currentExecution.technicianSignature || "Not Assigned"}
                        </p>
                      </div>
                    </div>

                    {isMechanic && (
                      <div className="mx-6 mb-6 grid gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 md:grid-cols-2">
                        <div className="space-y-1 text-body font-semibold text-[var(--color-text-secondary)]">
                          Maintenance type
                          <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]">
                            Preventive
                          </p>
                        </div>
                        <label className="space-y-1 text-body font-semibold text-[var(--color-text-secondary)]">
                          Odometer at service <span className="text-[var(--color-brand-danger)]">*</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={currentExecution.serviceOdometerReading ?? ""}
                            disabled={!canModifySelectedTask || currentExecution.done}
                            onChange={(event) =>
                              updateExecutionField(selectedTask.id, "serviceOdometerReading", event.target.value)
                            }
                            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]"
                          />
                        </label>
                        <label className="space-y-1 text-body font-semibold text-[var(--color-text-secondary)] md:col-span-2">
                          Work performed <span className="text-[var(--color-brand-danger)]">*</span>
                          <textarea
                            value={currentExecution.maintenanceRemarks ?? ""}
                            disabled={!canModifySelectedTask || currentExecution.done}
                            onChange={(event) =>
                              updateExecutionField(selectedTask.id, "maintenanceRemarks", event.target.value)
                            }
                            placeholder="Describe the maintenance work performed"
                            className="min-h-20 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]"
                          />
                        </label>
                      </div>
                    )}

                    {isMechanic && canMechanicStartTask && !canCompleteExecution && !currentExecution.done && (
                      <div className="mt-6 flex items-start gap-3 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] px-5 py-4">
                        <AlertTriangle
                          className="mt-0.5 text-[var(--color-brand-danger)]"
                          size={20}
                        />
                        <div>
                          <h3 className="font-semibold text-[var(--color-brand-danger)]">
                            {"Cannot complete execution"}
                          </h3>
                          <p className="mt-1 text-body text-[var(--color-brand-danger)]">
                            {executionPendingCount > 0
                              ? `${executionPendingCount} item(s) still need proof of check/change.`
                              : `${executionEvidencePendingCount} required note, photo, or measurement value(s) are missing.`}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Execution actions moved below the table to match inspection checklist */}
                  </div>
                  {/* Execution actions */}
                  {isMechanic && !currentExecution.done ? (
                    <div className="mt-4 border-t border-[var(--color-divider)] px-6 py-4">
                      <ActionButton
                        className="w-full"
                        variant="primary"
                        disabled={!canCompleteExecution || !canMechanicStartTask}
                        onClick={() => setPendingWorkOrderAction("executionComplete")}
                      >
                        Mark Execution Complete
                      </ActionButton>
                    </div>
                  ) : isMechanic ? (
                    <div className="mt-4 border-t border-[var(--color-divider)] px-6 py-4">
                      <p className="text-body text-[var(--color-brand-success)]">
                        Execution checklist completed. The section remains visible for review until the work order is fully closed.
                      </p>
                    </div>
                  ) : null}
            </>
          )}

          {selectedTask && !isMechanic && (
            <div className="mb-6 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
              <div className="border-b border-[var(--color-divider)] px-6 py-4">
                <h3 className="text-subheading font-bold text-[var(--color-text-primary)]">
                  Parts Used, Cost, and Photos
                </h3>
                <p className="text-body text-[var(--color-text-secondary)]">
                  Record parts, quantities, unit prices, line totals, and supporting files.
                </p>
              </div>

              <div className="divide-y divide-[var(--color-divider)]">
                {materialItems.map((item) => (
                  <div key={item.id} className={`grid gap-4 px-6 py-4 ${isMechanic ? "lg:grid-cols-[1fr_1.2fr]" : "lg:grid-cols-[1.2fr_1fr_100px_160px_1.2fr]"}`}>
                    <div>
                      <p className="text-body font-semibold text-[var(--color-text-primary)]">
                        {item.text}
                      </p>
                      <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                        {isMechanicReturnedItem(item.id)
                          ? "Returned item — parts required if changed"
                          : item.status === "changed"
                            ? "Changed item"
                            : "No part change recorded"}
                      </p>
                    </div>
                    {!isMechanic && <>
                    <div>
                      <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                        Parts Used {item.status === "changed" && <span className="text-[var(--color-brand-danger)]">*</span>}
                      </label>
                      {canEditPartsForItem(item) ? (
                        <>
                          <SearchableSelect
                            allowCustomValue
                            options={partsSuggestions.map((partName) => ({ value: partName, label: partName }))}
                            value={item.partsUsed || ""}
                            disabled={!canModifySelectedTask}
                            onChange={(value) => updateExecutionItemField(selectedTask.id, item.id, "partsUsed", value)}
                            placeholder="Part(s) used"
                            className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-70"
                          />
                          <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Suggestions come from prior work orders; new part names are allowed.</p>
                        </>
                      ) : (
                        <p className="mt-1 text-body font-medium text-[var(--color-text-primary)]">{item.partsUsed?.trim() || "Not recorded"}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                        Quantity {item.status === "changed" && <span className="text-[var(--color-brand-danger)]">*</span>}
                      </label>
                      {canEditPartsForItem(item) ? (
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          inputMode="decimal"
                          value={item.quantity || "1"}
                          disabled={!canModifySelectedTask}
                          onChange={(event) => updateExecutionItemField(selectedTask.id, item.id, "quantity", event.target.value)}
                          className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-70"
                        />
                      ) : (
                        <p className="mt-1 text-body font-medium tabular-nums text-[var(--color-text-primary)]">{getItemQuantity(item) || "Not recorded"}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                        Unit price {item.status === "changed" && <span className="text-[var(--color-brand-danger)]">*</span>}
                      </label>
                      {canEditPartsForItem(item) ? (
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={item.partsCost || ""}
                          disabled={!canModifySelectedTask}
                          onChange={(event) => updateExecutionItemField(selectedTask.id, item.id, "partsCost", event.target.value)}
                          placeholder="0.00"
                          className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-70"
                        />
                      ) : (
                        <p className="mt-1 text-body font-medium tabular-nums text-[var(--color-text-primary)]">{formatCurrency(parseCostValue(item.partsCost))}</p>
                      )}
                      <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                        Line total: {formatCurrency(getItemLineTotal(item))}
                      </p>
                    </div>
                    </>}
                    <div>
                      <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                        Photos / Attachments
                      </label>
                      {isMechanic && (
                        <input
                          type="file"
                          accept="image/*,video/mp4,application/pdf,text/plain"
                          multiple
                          disabled={!canModifySelectedTask}
                          onChange={(event) => updateExecutionItemAttachments(selectedTask.id, item.id, event.target.files)}
                          className="mt-1 w-full text-caption text-[var(--color-text-secondary)] disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      )}
                      {item.attachments?.some((attachment) => !attachment.storageName) ? (
                        <p className="mt-2 text-caption text-[var(--color-brand-warning)]">
                          Older records saved only the filename. The assigned mechanic can select the original file again with the same filename to restore viewing.
                        </p>
                      ) : null}
                      {item.attachments && item.attachments.length > 0 ? (
                        <div className="mt-2 space-y-1">
                          {item.attachments.map((attachment) => (
                            <div key={attachment.id || attachment.name} className="flex items-center gap-2 text-caption">
                              {attachment.storageName ? (
                                <WorkOrderAttachmentPreview
                                  taskId={selectedTask.id}
                                  attachment={attachment}
                                />
                              ) : (
                                <span className="text-[var(--color-brand-warning)]">Re-upload “{attachment.name}” to make it viewable.</span>
                              )}
                              {isMechanic && currentUser?.id === selectedTask.assignedMechanicId && attachment.storageName ? (
                                <button
                                  type="button"
                                  className="text-[var(--color-brand-danger)] underline"
                                  onClick={() => {
                                    setAttachmentDeleteError("");
                                    setAttachmentDeleteTarget({ taskId: selectedTask.id, itemId: item.id, attachment });
                                  }}
                                >
                                  Delete
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                          No supporting documentation uploaded.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                {!materialItems.length && <p className="px-6 py-5 text-body text-[var(--color-text-secondary)]">{isMechanic ? "No photos or evidence uploaded." : "No parts or material attachments were recorded."}</p>}
              </div>

              {!isMechanic && <div className="grid gap-3 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)] px-6 py-4 md:grid-cols-3">
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                  <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                    Material subtotal
                  </p>
                  <p className="mt-2 text-subheading font-bold text-[var(--color-text-primary)]">
                    {formatCurrency(materialCostTotal)}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                  <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                    Labor
                  </p>
                  <p className="mt-2 text-subheading font-bold text-[var(--color-text-primary)]">
                    {formatCurrency(laborCost)}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                  <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                    Total Cost
                  </p>
                  <p className="mt-2 text-subheading font-bold text-[var(--color-text-primary)]">
                    {formatCurrency(workOrderCostTotal)}
                  </p>
                </div>
              </div>}
            </div>
          )}

          {(!isMechanic || workOrderStep === 1) && (
            <section className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-group font-bold text-[var(--color-text-primary)]">Service record</h3>
                  <p className="mt-1 text-body text-[var(--color-text-secondary)]">The mechanic records the odometer and work notes. The Chief Mechanic records labor cost during inspection.</p>
                </div>
                <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-brand-primary)]">Preventive maintenance</span>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="service-odometer" className="block text-caption font-semibold text-[var(--color-text-secondary)]">Odometer at service (km) <span className="text-[var(--color-brand-danger)]">*</span></label>
                  {isMechanic ? (
                    <input id="service-odometer" type="number" min="1" step="1" value={currentExecution.serviceOdometerReading ?? ""} disabled={!canModifySelectedTask} onChange={(event) => updateExecutionField(selectedTask.id, "serviceOdometerReading", event.target.value)} className="mt-2 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] disabled:opacity-60" />
                  ) : <p className="mt-2 rounded-lg bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]">{currentExecution.serviceOdometerReading || "Not recorded"}</p>}
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="maintenance-remarks" className="block text-caption font-semibold text-[var(--color-text-secondary)]">Maintenance work remarks <span className="text-[var(--color-brand-danger)]">*</span></label>
                  {isMechanic ? (
                    <textarea id="maintenance-remarks" rows={3} value={currentExecution.maintenanceRemarks ?? ""} disabled={!canModifySelectedTask} onChange={(event) => updateExecutionField(selectedTask.id, "maintenanceRemarks", event.target.value)} placeholder="Describe the work performed" className="mt-2 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] disabled:opacity-60" />
                  ) : <p className="mt-2 min-h-16 whitespace-pre-wrap rounded-lg bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]">{currentExecution.maintenanceRemarks || "No remarks recorded"}</p>}
                </div>
              </div>
            </section>
          )}

          {/* Checklist Table - gated by execution */}
          {(!isMechanic || workOrderStep === 2) && (
            <>
          <div
            className="mb-4 rounded-2xl border border-transparent bg-[var(--color-card-bg)] px-5 py-4 shadow-card sm:px-6"
          >
            <h3 className="text-subheading font-bold text-[var(--color-text-primary)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-status-success)]/10 text-[var(--color-status-success)]">
                    <CheckCircle2 size={17} aria-hidden="true" />
                  </span>
                  <span>Inspection Checklist</span>
                </span>
                {isMechanic && <span
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-caption font-semibold ${
                    !canMechanicStartTask
                      ? "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                      : currentExecution.done
                      ? "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]"
                      : "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                  }`}
                >
                  {!canMechanicStartTask
                      ? "Locked"
                      : currentExecution.done
                    ? "Ready"
                    : "Waiting for execution"}
                </span>}
              </div>
            </h3>
            <p className="mt-2 pl-10 text-body leading-relaxed text-[var(--color-text-secondary)]">
              {!isMechanic
                ? "Recorded inspection results, item notes, and mechanic remarks."
                : canMechanicStartTask
                ? "Review every submitted item as Pass, Failed, or Not Checked."
                : "This checklist is read-only until the schedule reaches its active stage."}
            </p>
          </div>
          <div
            className={`w-full overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] ${isMechanic && (!currentExecution.done || !canMechanicStartTask) ? "opacity-60 pointer-events-none" : ""}`}
          >
            <div className={canChiefReviewSelectedTask ? checklistHeaderClasses : "grid grid-cols-[minmax(12rem,1fr)_minmax(10rem,1fr)_88px] items-center gap-2 border-b border-[var(--color-divider)] bg-[var(--color-card-bg)] px-3 py-2.5 text-body font-semibold text-[var(--color-text-secondary)]"}>
              <div>{"Checklist Item"}</div>
              {canChiefReviewSelectedTask && <>
                <div className="text-center">{"Pass"}</div>
                <div className="text-center">{"Failed"}</div>
                <div className="text-center">{"Not Checked"}</div>
              </>}
              <div>{"Note"}</div>
              <div className="text-center">{"Status"}</div>
            </div>

            <div className="divide-y divide-[var(--color-divider)]">
              {currentChecklist.map((item) => {
                const executionData = getExecutionItemData(item.id);
                const displayNote = item.note || (currentExecution.done ? executionData?.note || "" : "");
                
                return (
                <div
                  key={item.id}
                  className={`grid ${canChiefReviewSelectedTask ? "grid-cols-[minmax(12rem,1fr)_64px_64px_64px_minmax(10rem,1fr)_88px]" : "grid-cols-[minmax(12rem,1fr)_minmax(10rem,1fr)_88px]"} items-center gap-2 px-3 py-3 transition-colors duration-200 ${
                    item.status === "fail"
                      ? "bg-[var(--color-error-bg)]"
                      : "hover:bg-[var(--color-card-bg)]/80"
                  }`}
                >
                  <div className="text-group font-medium text-[var(--color-text-primary)]">
                    {item.text}
                  </div>

                  {canChiefReviewSelectedTask && <>
                  <div className="flex justify-center">
                    <button
                      onClick={() => handleStatusChange(item.id, "pass")}
                      disabled={!canChiefReviewSelectedTask}
                      className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white transition-all duration-200 ${
                        item.status === "pass"
                          ? "border-[var(--color-brand-success)] bg-[var(--color-success-bg)]"
                          : "border-[var(--color-border)] hover:border-[var(--color-brand-success)]"
                      } ${!canChiefReviewSelectedTask ? "cursor-not-allowed opacity-50" : ""}`}
                    >
                      {item.status === "pass" && (
                        <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-success-bg)]" />
                      )}
                    </button>
                  </div>

                  <div className="flex justify-center">
                    <button
                      onClick={() => handleStatusChange(item.id, "fail")}
                      disabled={!canChiefReviewSelectedTask}
                      className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white transition-all duration-200 ${
                        item.status === "fail"
                          ? "border-[var(--color-brand-danger)] bg-[var(--color-error-bg)]"
                          : "border-[var(--color-border)] hover:border-[var(--color-brand-danger)]"
                      } ${!canChiefReviewSelectedTask ? "cursor-not-allowed opacity-50" : ""}`}
                    >
                      {item.status === "fail" && (
                        <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-error-bg)]" />
                      )}
                    </button>
                  </div>

                  <div className="flex justify-center">
                    <button
                      onClick={() => handleStatusChange(item.id, "notChecked")}
                      className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white transition-all duration-200 ${
                        item.status === "notChecked"
                          ? "border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)]"
                          : "border-[var(--color-border)] hover:border-[var(--color-brand-warning)]"
                      }`}
                      aria-label={`Mark ${item.text} as not checked`}
                    >
                      {item.status === "notChecked" && (
                        <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-warning-bg)]" />
                      )}
                    </button>
                  </div>
                  </>}

                  <div className="flex flex-col gap-1">
                    {canChiefReviewSelectedTask ? (
                      <input
                        type="text"
                        value={displayNote}
                        onChange={(e) => handleNoteChange(item.id, e.target.value)}
                        placeholder="Add inspection note"
                        className={`w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-1.5 text-body outline-none transition-colors focus:border-[var(--color-brand-primary)] focus:bg-[var(--color-input-bg-hover)] ${item.status === "fail" ? "text-[var(--color-brand-danger)] placeholder:text-[var(--color-brand-danger)]" : "text-[var(--color-text-primary)]"}`}
                      />
                    ) : (
                      <p className="text-group leading-6 text-[var(--color-text-secondary)]">{displayNote || "No note recorded"}</p>
                    )}
                    {item.status === "fail" && (
                      <span className="text-caption font-semibold text-[var(--color-brand-danger)]">
                        Requires repair or corrective action
                      </span>
                    )}
                  </div>

                  <div className="flex justify-center">
                    {item.status === "pass" && (
                      <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-success-bg)] px-2 text-caption font-semibold text-[var(--color-brand-success)]">
                        {"Pass"}
                      </span>
                    )}
                    {item.status === "fail" && (
                      <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-error-bg)] px-2 text-caption font-semibold text-[var(--color-brand-danger)]">
                        {"Failed"}
                      </span>
                    )}
                    {item.status === "notChecked" && (
                      <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
                        {"Not Checked"}
                      </span>
                    )}
                    {item.status === "pending" && (
                      <span className="inline-flex items-center rounded-md bg-[var(--color-page-bg)] px-3 py-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                        {"Pending"}
                      </span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 grid gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 md:grid-cols-2">
            <div>
              <label className="block text-caption font-semibold text-[var(--color-text-secondary)]">
                Inspector Remarks {inspectionAction !== "APPROVE" && <span className="text-[var(--color-brand-danger)]">*</span>}
              </label>
              {canChiefReviewSelectedTask ? (
                <textarea
                  value={currentExecution.remarks || ""}
                  onChange={(event) => updateExecutionField(selectedTask.id, "remarks", event.target.value)}
                  placeholder="Add inspection remarks"
                  className="mt-2 min-h-24 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]"
                />
              ) : (
                <p className="mt-2 min-h-24 whitespace-pre-wrap rounded-lg bg-[var(--color-input-bg)] px-3 py-2 text-body leading-5 text-[var(--color-text-secondary)]">
                  {currentExecution.remarks || "No inspector remarks recorded."}
                </p>
              )}
            </div>
            <div className="space-y-3">
              <div>
                <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                  Inspection Results
                </p>
                <p className="mt-2 text-body font-semibold text-[var(--color-text-primary)]">
                  {notCheckedCount > 0
                    ? `${notCheckedCount} item(s) not checked; return for more maintenance`
                    : failedCount > 0
                    ? `${failedCount} item(s) require repair or corrective action`
                    : pendingCount > 0
                      ? `${pendingCount} item(s) pending`
                      : "Inspection passed"}
                </p>
              </div>
              <div>
                <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                  Approval / Verification
                </p>
                <p className="mt-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)]">
                  {selectedTask.status === MaintenanceStatus.COMPLETED
                    ? "Verified and completed"
                    : canSubmitInspection
                      ? "Ready for review decision"
                      : "Pending verification"}
                </p>
              </div>
              {isChiefMechanic && (
                <label className="space-y-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                  Labor cost {inspectionAction === "APPROVE" && <span className="text-[var(--color-brand-danger)]">*</span>}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={currentExecution.laborCost ?? selectedTask.laborCost ?? ""}
                    onChange={(event) =>
                      updateExecutionField(selectedTask.id, "laborCost", event.target.value)
                    }
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body font-normal text-[var(--color-text-primary)]"
                  />
                </label>
              )}
            </div>
          </div>

          {(mapWorkOrderProgress(selectedTask.workOrderProgress)?.inspectionHistory?.length ?? 0) > 0 && (
            <section className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
              <h3 className="text-body font-bold text-[var(--color-text-primary)]">Inspection History</h3>
              <div className="mt-3 space-y-4">
                {mapWorkOrderProgress(selectedTask.workOrderProgress)?.inspectionHistory?.map((review, index) => (
                  <div key={`${review.reviewedAt}-${index}`} className="border-t border-[var(--color-divider)] pt-3">
                    <p className="font-semibold text-[var(--color-text-primary)]">
                      Review {index + 1} · {review.outcome === "NOT_CHECKED"
                        ? "Not Checked"
                        : review.outcome === "FAILED"
                          ? "Failed"
                          : review.outcome === "PASS"
                            ? "Pass"
                            : "Returned"}
                    </p>
                    <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                      {new Date(review.reviewedAt).toLocaleString()}
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-body text-[var(--color-text-secondary)]">{review.remarks}</p>
                    <ul className="mt-2 space-y-1 text-body text-[var(--color-text-secondary)]">
                      {review.items.map((item) => (
                        <li key={item.id}>
                          {item.label}: {item.status === "notChecked"
                            ? "Not Checked"
                            : item.status === "fail"
                              ? "Failed"
                              : "Pass"}{item.note ? ` — ${item.note}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Warning Banner */}
          {isMechanic && workOrderStep === 2 && !canSubmitWorkOrder && (
            <div className={warningBannerClasses}>
              <AlertTriangle className="mt-0.5 text-[var(--color-brand-danger)]" size={20} />
              <div>
                <h3 className="font-semibold text-[var(--color-brand-danger)]">
                  {"Cannot submit work order"}
                </h3>
                <p className="mt-1 text-body text-[var(--color-brand-danger)]">
                  {executionPendingCount > 0 ? `${executionPendingCount} execution item(s) need to be Checked or Changed. ` : ""}
                  {!currentExecution.done ? "Mark execution complete. " : ""}
                  {!currentExecution.maintenanceRemarks?.trim() ? "Add work performed remarks. " : ""}
                  {!Number.isSafeInteger(serviceOdometerReading) || serviceOdometerReading <= 0 ? "Enter a valid service odometer. " : ""}
                  Complete the required details before submitting for inspection.
                </p>
              </div>
            </div>
          )}

          {canChiefReviewSelectedTask && (
            <div className="mt-6 flex flex-col gap-3 border-t border-[var(--color-divider)] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-body text-[var(--color-text-secondary)]">
                {inspectionAction === "APPROVE"
                  ? !partsDetailsComplete || !changedPartsCostsComplete
                    ? "Record the part, quantity, and unit price for every changed item before approval."
                    : "All items pass. Approve this work order to complete it."
                  : inspectionAction === "RETURN"
                    ? "Unchecked items return the work order to the assigned mechanic."
                    : "Failed items require repair or corrective action before reinspection."}
              </p>
              <ActionButton
                variant={inspectionAction === "REPAIR" ? "danger" : "primary"}
                disabled={!canSubmitInspection}
                onClick={() => setPendingWorkOrderAction("inspectionComplete")}
              >
                {inspectionAction === "APPROVE"
                  ? "Approve Work Order"
                  : inspectionAction === "RETURN"
                    ? "Return to Mechanic"
                    : "Return for Repair"}
              </ActionButton>
            </div>
          )}
            </>
          )}

          {isMechanic && (
            <div className="mt-8 flex flex-col gap-3 border-t border-[var(--color-divider)] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <ActionButton
                type="button"
                onClick={() => setWorkOrderStep((step) => Math.max(1, step - 1))}
                disabled={workOrderStep === 1}
                variant="secondary"
              >
                Previous
              </ActionButton>

              <span className="text-body font-semibold text-[var(--color-text-secondary)]">
                Page {workOrderStep} of 2
              </span>

              {workOrderStep < 2 ? (
                <ActionButton
                  type="button"
                  onClick={() => setWorkOrderStep((step) => Math.min(2, step + 1))}
                  variant="primary"
                >
                  Next
                </ActionButton>
              ) : selectedTask?.status === MaintenanceStatus.COMPLETED ? (
                <button
                  className="no-print flex items-center gap-2 rounded-lg bg-[var(--color-brand-success)] px-6 py-2.5 text-body font-bold text-white"
                  disabled
                >
                  Completed
                </button>
              ) : selectedTask?.status === MaintenanceStatus.DONE ? (
                <button className="no-print flex items-center gap-2 rounded-lg bg-[var(--color-success-bg)] px-6 py-2.5 text-body font-bold text-[var(--color-brand-success)]" disabled>
                  Submitted for review
                </button>
              ) : (
                <ActionButton
                  variant="primary"
                  disabled={!canSubmitWorkOrder}
                  onClick={() => setPendingWorkOrderAction("inspectionComplete")}
                >
                  {"Submit for Inspection"}
                </ActionButton>
              )}
            </div>
          )}
        </div>
      )}
      <FormModal
        isOpen={Boolean(cancellationTarget)}
        title="Request maintenance-log void"
        message="The log will remain Completed until another Admin approves this request. It will stay in history after approval."
        submitLabel={cancellingTaskId ? "Submitting…" : "Submit void request"}
        confirmVariant="danger"
        busy={cancellingTaskId === cancellationTarget?.id}
        onSubmit={confirmMaintenanceLogCancellation}
        onClose={() => {
          if (!cancellingTaskId) {
            setCancellationTarget(null);
            setCancellationError("");
          }
        }}
        submitDisabled={cancellingTaskId === cancellationTarget?.id}
      >
        <div className="space-y-2">
          <label htmlFor="cancellationReason" className="block text-body font-semibold text-[var(--color-text-primary)]">
            Void reason <span className="text-[var(--color-brand-danger)]">*</span>
          </label>
          <textarea
            id="cancellationReason"
            name="cancellationReason"
            required
            autoFocus
            data-autofocus
            rows={4}
            maxLength={2000}
            className="w-full resize-y rounded-xl border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-4 py-3 text-body text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
            aria-invalid={Boolean(cancellationError)}
            aria-describedby={cancellationError ? "cancellationReason-error" : undefined}
          />
          {cancellationError && <p id="cancellationReason-error" role="alert" className="text-body text-[var(--color-brand-danger)]">{cancellationError}</p>}
        </div>
      </FormModal>
      <ConfirmationModal
        isOpen={Boolean(pendingStartChange)}
        title="Start Work Order"
        variant="primary"
        message="Making this change will start the work order and set its status to In Progress. Do you want to continue?"
        confirmLabel="Start Work Order"
        onConfirm={confirmStartWorkOrder}
        onCancel={() => setPendingStartChange(null)}
      />
      <ConfirmationModal
        isOpen={Boolean(pendingWorkOrderAction)}
        variant="primary"
        message={
          pendingWorkOrderAction === "executionComplete"
            ? "Are you sure you want to mark this execution checklist complete?"
            : isMechanic
              ? "Submit this work order to the Chief Mechanic for inspection?"
              : inspectionAction === "APPROVE"
                ? "Approve this work order and complete the maintenance log?"
                : inspectionAction === "RETURN"
                  ? "Return this work order to the assigned mechanic for additional maintenance?"
                  : "Return this work order for the required repairs?"
        }
        confirmLabel={pendingWorkOrderAction === "executionComplete" ? "Yes" : "Submit work order"}
        onConfirm={confirmWorkOrderAction}
        onCancel={() => setPendingWorkOrderAction(null)}
      />
      <ConfirmationModal
        isOpen={attachmentDeleteTarget !== null}
        busy={attachmentDeleteBusy}
        title="Delete work order attachment?"
        variant="danger"
        message={attachmentDeleteTarget ? (
          <div className="space-y-2 text-left">
            <p>Delete this uploaded file? It will be removed from the work order and cannot be recovered from this page.</p>
            <p className="font-semibold break-all">{attachmentDeleteTarget.attachment.name}</p>
            {attachmentDeleteError && <p role="alert" className="text-body text-[var(--color-brand-danger)]">{attachmentDeleteError}</p>}
          </div>
        ) : ""}
        confirmLabel={attachmentDeleteBusy ? "Deleting…" : "Delete attachment"}
        onConfirm={() => {
          if (attachmentDeleteTarget) {
            void removeExecutionItemAttachment(
              attachmentDeleteTarget.taskId,
              attachmentDeleteTarget.itemId,
              attachmentDeleteTarget.attachment,
            );
          }
        }}
        onCancel={() => {
          if (!attachmentDeleteBusy) setAttachmentDeleteTarget(null);
        }}
      />
    </div>
  );
}

