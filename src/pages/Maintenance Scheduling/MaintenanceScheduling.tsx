import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Calendar as CalendarIcon,
  Plus,
  List,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Clock,
  Play,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Ban,
  Power,
  CheckCircle2 as ApproveIcon,
  X as RejectIcon,
  ClipboardCheck,
} from "lucide-react";
import PageHeader from "../../components/PageHeader/PageHeader";
import { DetailField, DetailGrid, DetailSection } from "../../components/ui/DetailSection";
import {
  Card,
  ActionMenu,
  ActionButton,
  ConfirmationModal,
  DataTable,
  FilterDropdown,
  FilterSelect,
  Modal,
  Pagination,
  SearchInput,
  MaintenanceStatusBadge,
  MaintenanceStatusLegend,
  ToastNotification,
  DatePicker,
} from "../../components/ui";
import KpiCard from "../../components/ui/KpiCard";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import CreateSchedule from "./CreateSchedule";
import BmsOperationalHandoffsPanel from "./BmsOperationalHandoffsPanel";
import { useAuthStore } from "../../store/authStore";
import { canEditWorkOrderPriority, canManageSchedules } from "../../lib/utils/permissions";
import { timeIntervalFields } from '../../lib/utils/timeInterval';
import {
  MaintenanceStatus,
  MaintenancePriority,
  MaintenanceTriggerType,
  maintenancePriorityLabels,
  maintenanceStatusLabels,
  maintenanceTriggerTypeLabels,
  type MaintenancePrediction,
  type MaintenanceTask,
} from "../../types/maintenance";
import {
  getMaintenancePredictions,
  getMaintenanceSchedules,
  cancelMaintenanceSchedule,
  reviewMaintenanceScheduleCancellation,
  updateMaintenanceSchedule,
  updateWorkOrderPriority,
  getMaintenanceScheduleExtensionHistory,
  getPendingMaintenanceScheduleExtensions,
  getPendingMaintenanceScheduleExtensionCount,
  reviewMaintenanceScheduleExtension,
  type MaintenanceScheduleExtensionHistory,
  type PendingMaintenanceScheduleExtension,
} from "../../lib/api/maintenanceService";
import { getVehicles, type VehicleOption } from "../../lib/api/vehicleService";
import { getGarages } from "../../lib/api/locationService";
import { useBodyScrollLock } from "../../lib/hooks/useBodyScrollLock";
import { philippineToday } from "../../lib/utils/scheduleStartDate";
import {
  isInProgressWorkOrder,
  isInProgressStatus,
  isDueStatus,
  isOverdueStatus,
  isUpcomingStatus,
} from "../../lib/utils/workOrders";
import {
  getEffectiveMaintenanceStatus,
  getMaintenanceStatusCounts,
} from "../../lib/utils/maintenanceStatusCounts";
import {
  getMaintenanceStatusClasses,
  maintenanceStatusColors,
} from "../../lib/utils/maintenanceStatusPresentation";

type GarageOption = { id: string; name: string };
type ToastState = {
  type: "success" | "error" | "warning" | "info";
  message: string;
};

const formatExtensionTimestamp = (value: string) =>
  new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" });

const formatExtensionDate = (value: string | null) => {
  if (!value) return "Not recorded";
  const date = new Date(`${value.slice(0, 10)}T00:00:00+08:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-PH", {
        timeZone: "Asia/Manila",
        dateStyle: "medium",
      });
};

const nextDateOnly = (value: string | null) => {
  if (!value) return undefined;
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

const isDueWithinDashboardWindow = (task: MaintenanceTask) => {
  if (
    isDueStatus(task.status) ||
    isOverdueStatus(task.status) ||
    task.status === MaintenanceStatus.DONE ||
    task.status === MaintenanceStatus.COMPLETED ||
    task.status === MaintenanceStatus.CANCELLED
  ) {
    return false;
  }
  const rawDate = task.targetDueDate || task.dueDate || task.startDate || task.startReferenceDate || task.date;
  if (!rawDate) return false;
  const [year, month, day] = rawDate.slice(0, 10).split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = philippineToday().split("-").map(Number);
  const dueDay = Date.UTC(year, month - 1, day);
  const today = Date.UTC(todayYear, todayMonth - 1, todayDay);
  const daysUntilDue = Math.floor((dueDay - today) / 86_400_000);
  return daysUntilDue >= 0 && daysUntilDue <= 7;
};

const normalizeCalendarDate = (value?: string | null) => {
  if (!value) return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    ? null
    : date;
};

const getCalendarScheduleDate = (
  task: MaintenanceTask,
  liveEstimate?: string | null,
) => {
  if (task.triggerType !== MaintenanceTriggerType.ODOMETER) {
    return {
      date: normalizeCalendarDate(task.dueDate ?? task.targetDueDate),
      isEstimate: false,
      isLastEstimate: false,
    };
  }

  const currentEstimate = normalizeCalendarDate(liveEstimate);
  const lastEstimate = normalizeCalendarDate(task.expectedReturnDate);
  return {
    date: currentEstimate ?? lastEstimate,
    isEstimate: Boolean(currentEstimate ?? lastEstimate),
    isLastEstimate: !currentEstimate && Boolean(lastEstimate),
  };
};

type ScheduleStatusAction = "request-cancel" | "approve-cancel" | "reject-cancel" | "activate";
type ScheduleSortOrder =
  | "UPDATED_DATE_DESC"
  | "CREATED_DATE_DESC"
  | "CREATED_DATE_ASC"
  | "WORK_ORDER_DESC"
  | "WORK_ORDER_ASC"
  | "DUE_DATE_DESC"
  | "DUE_DATE_ASC"
  | "PRIORITY_DESC"
  | "PRIORITY_ASC"
  | "TYPE_ASC"
  | "TYPE_DESC"
  | "BRANCH_ASC"
  | "BRANCH_DESC";
type PendingScheduleAction = {
  action: ScheduleStatusAction;
  task: MaintenanceTask;
  requestId?: string;
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "warning";
  size?: "sm" | "md" | "lg";
}

const Button = ({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ButtonProps) => {
  let variantClass = "";
  switch (variant) {
    case "primary":
      variantClass =
        "bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-dark)] text-white border border-[var(--color-brand-primary)]";
      break;
    case "secondary":
      variantClass =
        "bg-[var(--color-card-bg)] hover:bg-[var(--color-card-bg-hover)] text-[var(--color-text-secondary)] border border-[var(--color-border)]";
      break;
    case "danger":
      variantClass =
        "bg-[var(--color-status-error)]/15 text-[#c41c3b] hover:bg-[var(--color-status-error)]/25 border border-[var(--color-status-error)]/30";
      break;
    case "warning":
      variantClass =
        "bg-[var(--color-status-warning)]/15 text-[#92400e] hover:bg-[var(--color-status-warning)]/25 border border-[var(--color-status-warning)]/30";
      break;
  }

  let sizeClass = "";
  switch (size) {
    case "sm":
      sizeClass = "px-3 py-1.5 text-xs";
      break;
    case "md":
      sizeClass = "px-4 py-2 text-sm";
      break;
    case "lg":
      sizeClass = "px-6 py-3 text-base";
      break;
  }

  return (
    <button
      className={`font-semibold rounded-xl transition-all duration-200 active:scale-95 focus:outline-hidden ${variantClass} ${sizeClass} ${className}`}
      onClick={props.onClick}
      disabled={props.disabled}
      type={props.type || "button"}
      title={props.title}
    >
      {props.children}
    </button>
  );
};

const getDaysInMonth = (date: Date) => {
  const y = date.getFullYear();
  const m = date.getMonth();
  const daysCount = new Date(y, m + 1, 0).getDate();
  const startDayOfWeek = new Date(y, m, 1).getDay();
  return { daysCount, startDayOfWeek };
};

const formatDateStr = (year: number, month: number, day: number) => {
  const mm = String(month + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
};

const getTaskStyle = (status: MaintenanceStatus) => {
  return `border ${getMaintenanceStatusClasses(status)}`;
};

const calendarLegendStatuses = (Object.values(MaintenanceStatus) as MaintenanceStatus[])
  .filter(
    (status) =>
      status !== MaintenanceStatus.CANCELLED &&
      status !== MaintenanceStatus.COMPLETED,
  );

const getPendingCancellationRequest = (task: MaintenanceTask) =>
  task.logNumber
    ? undefined
    : task.cancellations?.find((entry) => entry.reviewStatus === "PENDING");

const getRepairReferralLabel = (task: MaintenanceTask) => {
  const referral = task.repairReferral;
  if (!referral) return null;
  return referral.status.charAt(0) + referral.status.slice(1).toLowerCase();
};

const MaintenanceSchedulingCombined = () => {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canSchedule = canManageSchedules(currentUser);
  const isAdmin = currentUser?.role === "ADMIN";
  const canReviewCancellations = isAdmin;
  const canReviewExtensions = canSchedule;
  const canEditPriority = canEditWorkOrderPriority(currentUser);
  const location = useLocation();
  const navigate = useNavigate();
  const locationSearchKey = `${location.pathname}${location.search}`;
  const isDashboardDueSoonQueue = new URLSearchParams(location.search).get("queue") === "due-soon";
  const isExtensionQueueRoute = new URLSearchParams(location.search).get("queue") === "extensions";
  const [currentDate, setCurrentDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const today = useMemo(() => new Date(), []);
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() =>
    formatDateStr(today.getFullYear(), today.getMonth(), today.getDate()),
  );
  const [calendarCreatePromptDate, setCalendarCreatePromptDate] = useState<string | null>(null);
  const calendarCreatePromptRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<"calendar" | "list">("list");
  const [searchQuery, setSearchQuery] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("search") || params.get("q") || "";
  });
  const [selectedStatusFilters, setSelectedStatusFilters] = useState<string[]>(() =>
    new URLSearchParams(location.search).getAll("status"),
  );
  const [priorityFilter, setPriorityFilter] = useState<MaintenancePriority | "All">("All");
  const [vehicleFilter, setVehicleFilter] = useState<string>("All");
  const [garageBranchFilter, setGarageBranchFilter] = useState("All");
  const [checklistTemplateFilter, setChecklistTemplateNameFilter] =
    useState<string>("All");
  const [dateRangeFilter, setDateRangeFilter] = useState<string>("All");
  const [dateFromFilter, setDateFromFilter] = useState("");
  const [dateToFilter, setDateToFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [sortOrder, setSortOrder] =
    useState<ScheduleSortOrder>("UPDATED_DATE_DESC");
  const [currentPage, setCurrentPage] = useState(1);
  const [handledLocationSearch, setHandledLocationSearch] =
    useState(locationSearchKey);
  const [schedulesPerPage, setSchedulesPerPage] = useState(8);
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [predictions, setPredictions] = useState<MaintenancePrediction[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [garages, setGarages] = useState<GarageOption[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<MaintenanceTask | null>(null);
  const [initialScheduleDueDate, setInitialScheduleDueDate] = useState<string | undefined>();
  const [selectedSchedules, setSelectedSchedules] = useState<MaintenanceTask[]>(
    [],
  );
  const [selectedSchedulePage, setSelectedSchedulePage] = useState(0);
  const [pendingAction, setPendingAction] =
    useState<PendingScheduleAction | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [actionSaving, setActionSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  useEffect(() => {
    // Reset confirmation input when the selected action changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCancellationReason('');
    setActionError('');
  }, [pendingAction]);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [savingPriorityId, setSavingPriorityId] = useState<string | null>(null);
  const [extensionQueueOpen, setExtensionQueueOpen] = useState(false);
  const [pendingExtensionCount, setPendingExtensionCount] = useState<number | null>(null);
  const [extensionRequests, setExtensionRequests] = useState<
    PendingMaintenanceScheduleExtension[]
  >([]);
  const [extensionCursor, setExtensionCursor] = useState<string | null>(null);
  const [extensionQueueLoading, setExtensionQueueLoading] = useState(false);
  const [extensionQueueError, setExtensionQueueError] = useState("");
  const [extensionReviewingId, setExtensionReviewingId] = useState<string | null>(null);
  const [pendingExtensionReview, setPendingExtensionReview] = useState<{
    request: PendingMaintenanceScheduleExtension;
    decision: "APPROVE" | "REJECT";
  } | null>(null);
  const [extensionReviewReasons, setExtensionReviewReasons] = useState<
    Record<string, string>
  >({});
  const [extensionNewDueDates, setExtensionNewDueDates] = useState<Record<string, string>>({});
  const [cancellationQueueOpen, setCancellationQueueOpen] = useState(false);
  const [extensionHistoryState, setExtensionHistoryState] = useState<{
    scheduleId: string;
    history: MaintenanceScheduleExtensionHistory | null;
    error: string;
  } | null>(null);
  const extensionHistoryRequest = useRef(0);

  useEffect(() => {
    if (!calendarCreatePromptDate) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!calendarCreatePromptRef.current?.contains(event.target as Node)) {
        setCalendarCreatePromptDate(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCalendarCreatePromptDate(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [calendarCreatePromptDate]);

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

  useBodyScrollLock(Boolean(pendingAction));

  const refreshMaintenancePredictions = async () => {
    try {
      setPredictions(await getMaintenancePredictions());
    } catch {
      setPredictions([]);
    }
  };

  const loadMaintenanceSchedules = async () => {
    try {
      const loadedTasks = await getMaintenanceSchedules();
      setTasks(loadedTasks);
      return loadedTasks;
    } finally {
      setSchedulesLoading(false);
    }
  };

  const loadExtensionHistory = useCallback(async (scheduleId: string) => {
    const requestId = ++extensionHistoryRequest.current;
    try {
      const history = await getMaintenanceScheduleExtensionHistory(scheduleId);
      if (requestId === extensionHistoryRequest.current) {
        setExtensionHistoryState({ scheduleId, history, error: "" });
      }
    } catch (error) {
      if (requestId === extensionHistoryRequest.current) {
        setExtensionHistoryState({
          scheduleId,
          history: null,
          error:
            error instanceof Error
              ? error.message
              : "Could not load schedule extension history.",
        });
      }
    }
  }, []);

  const loadPendingExtensions = useCallback(async (
    cursor: string | null = null,
    append = false,
  ) => {
    setExtensionQueueLoading(true);
    setExtensionQueueError("");
    try {
      const page = await getPendingMaintenanceScheduleExtensions(cursor);
      setExtensionRequests((current) =>
        append ? [...current, ...page.items] : page.items,
      );
      setExtensionCursor(page.nextCursor);
    } catch (error) {
      setExtensionQueueError(
        error instanceof Error
          ? error.message
          : "Could not load pending extension requests.",
      );
    } finally {
      setExtensionQueueLoading(false);
    }
  }, []);

  const refreshPendingExtensionCount = useCallback(async () => {
    if (!canReviewExtensions) {
      setPendingExtensionCount(0);
      return;
    }
    try {
      const count = await getPendingMaintenanceScheduleExtensionCount();
      setPendingExtensionCount(count);
    } catch {
      setPendingExtensionCount(null);
    }
  }, [canReviewExtensions]);

  usePageRefresh(async () => {
    const [rows, vehicleRows, garageRows, predictions] = await Promise.all([
      getMaintenanceSchedules(), getVehicles(false), getGarages(),
      canSchedule ? getMaintenancePredictions() : Promise.resolve(null),
    ]);
    return () => {
      setTasks(rows); setVehicles(vehicleRows); setGarages(garageRows);
      if (predictions) setPredictions(predictions);
    };
  }, {
    ready: !schedulesLoading,
    paused: Boolean(isModalOpen || pendingAction || actionSaving || savingPriorityId || pendingExtensionReview || extensionReviewingId),
  });

  useEffect(() => {
    // Refresh the count on mount and keep the admin badge current.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshPendingExtensionCount();
    if (!canReviewExtensions) return;
    const interval = window.setInterval(() => void refreshPendingExtensionCount(), 30_000);
    return () => window.clearInterval(interval);
  }, [canReviewExtensions, refreshPendingExtensionCount]);

  useEffect(() => {
    if (canReviewExtensions && isExtensionQueueRoute) {
      // Opening the Operations review queue triggers its initial data request.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadPendingExtensions();
    }
  }, [canReviewExtensions, isExtensionQueueRoute, loadPendingExtensions]);

  const reviewExtension = async (
    request: PendingMaintenanceScheduleExtension,
    decision: "APPROVE" | "REJECT",
  ) => {
    const reason = extensionReviewReasons[request.id]?.trim() ?? "";
    const targetDueDate = extensionNewDueDates[request.id] ?? "";
    if (decision === "REJECT" && !reason) {
      setExtensionQueueError("Enter a reason before rejecting this request.");
      return;
    }
    if (decision === "APPROVE" && (!targetDueDate || targetDueDate <= (request.schedule.targetDueDate ?? ""))) {
      setExtensionQueueError("Choose a new due date later than the current due date.");
      return;
    }

    setExtensionReviewingId(request.id);
    setExtensionQueueError("");
    try {
      const result = await reviewMaintenanceScheduleExtension(
        request.scheduleId,
        request.id,
        decision,
        reason,
        targetDueDate || undefined,
      );
      const updateSchedule = (schedule: MaintenanceTask) =>
        schedule.id === result.scheduleId
          ? {
              ...schedule,
              status: result.status,
              targetDueDate: result.targetDueDate,
              dueDate: result.targetDueDate ?? schedule.dueDate,
            }
          : schedule;
      setTasks((current) => current.map(updateSchedule));
      setSelectedSchedules((current) => current.map(updateSchedule));
      setExtensionRequests((current) =>
        current.filter((entry) => entry.id !== request.id),
      );
      setPendingExtensionCount((current) => current === null ? null : Math.max(0, current - 1));
      setExtensionReviewReasons((current) => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      setExtensionNewDueDates((current) => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      setToast({
        type: "success",
        message:
          decision === "APPROVE"
            ? "Schedule extension approved."
            : "Schedule extension rejected.",
      });
      setPendingExtensionReview(null);
      if (selectedSchedule?.id === result.scheduleId) {
        void loadExtensionHistory(result.scheduleId);
      }
    } catch (error) {
      setExtensionQueueError(
        error instanceof Error
          ? error.message
          : "Could not review the extension request.",
      );
    } finally {
      setExtensionReviewingId(null);
    }
  };

  useEffect(() => {
    const initialLoad = window.setTimeout(() => loadMaintenanceSchedules().catch(console.error), 0);
    getVehicles(false)
      .then((loadedVehicles) => setVehicles(loadedVehicles))
      .catch(() => console.error("Failed to load vehicles"));
    getGarages()
      .then((loadedGarages) => setGarages(loadedGarages))
      .catch(() => console.error("Failed to load garages"));
    return () => window.clearTimeout(initialLoad);
  }, []);

  useEffect(() => {
    if (!canSchedule) return;
    let cancelled = false;
    void getMaintenancePredictions()
      .then((loadedPredictions) => {
        if (cancelled) return;
        setPredictions(loadedPredictions);
      })
      .catch(() => {
        if (cancelled) return;
        setPredictions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canSchedule]);

  useEffect(() => {
    if (!canSchedule || new URLSearchParams(location.search).get("create") !== "true") return;
    // A create query parameter opens a fresh schedule form.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditingTask(null);
    setInitialScheduleDueDate(undefined);
    setIsModalOpen(true);
  }, [location.search, canSchedule]);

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

  const formatLocalDate = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const getDateRangeFilter = () => {
    return (taskDate: Date) => {
      if (dateRangeFilter === "All") return true;

      const taskDateStr = formatLocalDate(taskDate);
      const todayStr = formatLocalDate(today);

      if (dateRangeFilter === "Today") {
        return taskDateStr === todayStr;
      }

      if (dateRangeFilter === "This Week") {
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - today.getDay());
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);

        return taskDate >= weekStart && taskDate <= weekEnd;
      }

      if (dateRangeFilter === "This Month") {
        return (
          taskDate.getMonth() === today.getMonth() &&
          taskDate.getFullYear() === today.getFullYear()
        );
      }

      return true;
    };
  };

  const dateFilter = getDateRangeFilter();

  const checklistTemplates = Array.from(
    new Set(tasks.map((task) => task.title)),
  ).sort();
  const checklistTemplateOptions = [
    { value: "All", label: "All Maintenance Types" },
    ...checklistTemplates.map((template) => ({
      value: template,
      label: template,
    })),
  ];

  const vehicleOptions = [{ value: "All", label: "All Vehicles" }, ...vehicles];
  const vehiclesByIdentifier = useMemo(() => {
    const lookup = new Map<string, VehicleOption>();
    for (const vehicle of vehicles) {
      lookup.set(vehicle.value, vehicle);
      if (vehicle.id) lookup.set(vehicle.id, vehicle);
      if (vehicle.plateNumber) lookup.set(vehicle.plateNumber, vehicle);
    }
    return lookup;
  }, [vehicles]);
  const getVehicleOption = (vehicleId?: string) =>
    vehicleId ? vehiclesByIdentifier.get(vehicleId) : undefined;
  const getScheduleStatus = (task: MaintenanceTask) => {
    const currentOdometer = getVehicleOption(task.vehicleId)?.odometer;
    return getEffectiveMaintenanceStatus(task, currentOdometer);
  };
  const garageNameById = useMemo(
    () => new Map(garages.map((garage) => [garage.id, garage.name])),
    [garages],
  );
  const branchGarageIds = Array.from(
    new Set(
      vehicles.flatMap((vehicle) =>
        vehicle.branchGarageId ? [vehicle.branchGarageId] : [],
      ),
    ),
  );
  const branchFilterOptions = [
    { value: "All", label: "All Garage Branches" },
    ...branchGarageIds
      .map((id) => ({
        value: id,
        label: garageNameById.get(id) ?? "Unknown Garage",
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    ...(vehicles.some((vehicle) => !vehicle.branchGarageId)
      ? [{ value: "unassigned", label: "Unassigned" }]
      : []),
  ];
  const getVehicleBranchName = (vehicleId?: string) => {
    const branchGarageId = getVehicleOption(vehicleId)?.branchGarageId;
    return branchGarageId
      ? garageNameById.get(branchGarageId) ?? "Unknown Garage"
      : "Unassigned";
  };
  const getVehiclePlateNumber = (vehicleId?: string) => {
    if (!vehicleId) return "";
    const vehicle = getVehicleOption(vehicleId);
    return vehicle?.plateNumber ?? vehicle?.value ?? vehicleId;
  };
  const trimmedSearchQuery = searchQuery.trim();
  const uuidSearchMatch =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      trimmedSearchQuery,
    )
      ? tasks.find((task) => task.id === trimmedSearchQuery)
      : undefined;
  const displaySearchQuery = uuidSearchMatch
    ? uuidSearchMatch.workOrderNumber?.trim() ||
      getVehiclePlateNumber(uuidSearchMatch.vehicleId) ||
      uuidSearchMatch.title ||
      trimmedSearchQuery
    : searchQuery;
  const scheduleStatusOptions = [
    MaintenanceStatus.UPCOMING,
    MaintenanceStatus.DUE,
    MaintenanceStatus.IN_PROGRESS,
    MaintenanceStatus.OVERDUE,
  ];
  const matchesScheduleStatus = (task: MaintenanceTask, status: string) => {
    const scheduleStatus = getScheduleStatus(task);
    return (
      (status === MaintenanceStatus.UPCOMING && isUpcomingStatus(scheduleStatus)) ||
      (status === MaintenanceStatus.DUE && isDueStatus(scheduleStatus)) ||
      (status === MaintenanceStatus.IN_PROGRESS && isInProgressWorkOrder(task)) ||
      (status === MaintenanceStatus.OVERDUE && isOverdueStatus(scheduleStatus)) ||
      status === scheduleStatus
    );
  };
  const statusCounts = Object.fromEntries(
    scheduleStatusOptions.map((status) => [
      status,
      tasks.filter((task) => {
        const currentStatus = getScheduleStatus(task);
        const isVisibleSchedule =
          isUpcomingStatus(currentStatus) ||
          isDueStatus(currentStatus) ||
          isInProgressStatus(currentStatus) ||
          isOverdueStatus(currentStatus);
        return isVisibleSchedule &&
          (!isDashboardDueSoonQueue || isDueWithinDashboardWindow(task)) &&
          matchesScheduleStatus(task, status);
      }).length,
    ]),
  );
  const activeFilterCount =
    selectedStatusFilters.length +
    (priorityFilter !== "All" ? 1 : 0) +
    (vehicleFilter !== "All" ? 1 : 0) +
    (garageBranchFilter !== "All" ? 1 : 0) +
    (checklistTemplateFilter !== "All" ? 1 : 0) +
    (dateRangeFilter !== "All" || dateFromFilter || dateToFilter ? 1 : 0) +
    (sortOrder !== "UPDATED_DATE_DESC" ? 1 : 0);
  const filteredTasks = tasks
    .filter((task) => {
      const scheduleStatus = getScheduleStatus(task);
      const isVisibleSchedule =
        isUpcomingStatus(scheduleStatus) ||
        isDueStatus(scheduleStatus) ||
        isInProgressStatus(scheduleStatus) ||
        isOverdueStatus(scheduleStatus);
      const dueSoonMatches = !isDashboardDueSoonQueue || isDueWithinDashboardWindow(task);
      const statusMatches =
        selectedStatusFilters.length === 0 ||
        selectedStatusFilters.some((status) => matchesScheduleStatus(task, status));
      const priorityMatches = priorityFilter === "All" ||
        (task.priority ?? MaintenancePriority.MEDIUM) === priorityFilter;
      const taskVehicle = getVehicleOption(task.vehicleId);
      const vehicleMatches =
        vehicleFilter === "All" ||
        task.vehicleId === vehicleFilter ||
        taskVehicle?.value === vehicleFilter ||
        taskVehicle?.id === vehicleFilter ||
        taskVehicle?.plateNumber === vehicleFilter;
      const templateMatches =
        checklistTemplateFilter === "All" ||
        task.title === checklistTemplateFilter;
      const taskBranchGarageId = taskVehicle?.branchGarageId;
      const garageBranchMatches =
        garageBranchFilter === "All" ||
        (garageBranchFilter === "unassigned"
          ? Boolean(taskVehicle) && !taskBranchGarageId
          : taskBranchGarageId === garageBranchFilter);
      const candidateDates = [task.dueDate];
      const dateMatches = (dateRangeFilter === 'All' && !dateFromFilter && !dateToFilter) ||
        candidateDates.some((date) => date && dateFilter(new Date(`${date}T00:00:00`)) &&
          (!dateFromFilter || date >= dateFromFilter) && (!dateToFilter || date <= dateToFilter));
      const query = displaySearchQuery.toLowerCase();
      const searchMatches =
        task.id.toLowerCase().includes(query) ||
        (task.workOrderNumber ?? "").toLowerCase().includes(query) ||
        task.title.toLowerCase().includes(query) ||
        task.vehicleId.toLowerCase().includes(query) ||
        getVehiclePlateNumber(task.vehicleId).toLowerCase().includes(query) ||
        task.assignedDriver.toLowerCase().includes(query);
      return (
        isVisibleSchedule &&
        dueSoonMatches &&
        statusMatches &&
        priorityMatches &&
        vehicleMatches &&
        garageBranchMatches &&
        templateMatches &&
        dateMatches &&
        searchMatches
      );
    })
    .sort((left, right) => {
      const createdDateComparison = (left.date ?? "").localeCompare(right.date ?? "");
      const workOrderComparison = (left.workOrderNumber ?? "").localeCompare(right.workOrderNumber ?? "", undefined, { numeric: true });
      const dateComparison = (left.dueDate ?? "").localeCompare(
        right.dueDate ?? "",
      );
      if (sortOrder === "CREATED_DATE_ASC" || sortOrder === "CREATED_DATE_DESC") {
        const createdDateOrder = sortOrder === "CREATED_DATE_ASC"
          ? createdDateComparison
          : -createdDateComparison;
        if (createdDateOrder !== 0) return createdDateOrder;
        return workOrderComparison || right.id.localeCompare(left.id);
      }
      if (sortOrder === "UPDATED_DATE_DESC") {
        const leftUpdatedAt = Date.parse(left.updatedAt ?? left.date ?? "");
        const rightUpdatedAt = Date.parse(right.updatedAt ?? right.date ?? "");
        const leftTime = Number.isNaN(leftUpdatedAt) ? Number.NEGATIVE_INFINITY : leftUpdatedAt;
        const rightTime = Number.isNaN(rightUpdatedAt) ? Number.NEGATIVE_INFINITY : rightUpdatedAt;
        if (leftTime !== rightTime) return rightTime - leftTime;
        const priorityRank: Record<MaintenancePriority, number> = {
          [MaintenancePriority.HIGH]: 3,
          [MaintenancePriority.MEDIUM]: 2,
          [MaintenancePriority.LOW]: 1,
        };
        const priorityComparison =
          priorityRank[right.priority ?? MaintenancePriority.MEDIUM] -
          priorityRank[left.priority ?? MaintenancePriority.MEDIUM];
        if (priorityComparison !== 0) return priorityComparison;
        return createdDateComparison || workOrderComparison || right.id.localeCompare(left.id);
      }
      if (sortOrder === "WORK_ORDER_ASC" || sortOrder === "WORK_ORDER_DESC") {
        const workOrderOrder = sortOrder === "WORK_ORDER_ASC"
          ? workOrderComparison
          : -workOrderComparison;
        if (workOrderOrder !== 0) return workOrderOrder;
        return createdDateComparison || right.id.localeCompare(left.id);
      }
      if (sortOrder === "DUE_DATE_ASC" || sortOrder === "DUE_DATE_DESC") {
        const dueDateOrder =
          sortOrder === "DUE_DATE_ASC" ? dateComparison : -dateComparison;
        if (dueDateOrder !== 0) return dueDateOrder;
        return right.id.localeCompare(left.id);
      }

      let comparison = 0;
      if (sortOrder === "PRIORITY_ASC" || sortOrder === "PRIORITY_DESC") {
        const rank: Record<MaintenancePriority, number> = {
          [MaintenancePriority.HIGH]: 3,
          [MaintenancePriority.MEDIUM]: 2,
          [MaintenancePriority.LOW]: 1,
        };
        comparison =
          rank[left.priority ?? MaintenancePriority.MEDIUM] -
          rank[right.priority ?? MaintenancePriority.MEDIUM];
        if (sortOrder === "PRIORITY_DESC") comparison *= -1;
      } else if (sortOrder === "TYPE_ASC" || sortOrder === "TYPE_DESC") {
        comparison = left.title.localeCompare(right.title, undefined, {
          sensitivity: "base",
        });
        if (sortOrder === "TYPE_DESC") comparison *= -1;
      } else if (sortOrder === "BRANCH_ASC" || sortOrder === "BRANCH_DESC") {
        comparison = getVehicleBranchName(left.vehicleId).localeCompare(
          getVehicleBranchName(right.vehicleId),
          undefined,
          { sensitivity: "base" },
        );
        if (sortOrder === "BRANCH_DESC") comparison *= -1;
      }
      if (comparison !== 0) return comparison;
      if (createdDateComparison !== 0) return -createdDateComparison;
      if (dateComparison !== 0) return -dateComparison;
      return workOrderComparison || right.id.localeCompare(left.id);
    });
  const totalPages = Math.max(
    1,
    Math.ceil(filteredTasks.length / schedulesPerPage),
  );
  const activePage = Math.min(currentPage, totalPages);
  const paginatedTasks = filteredTasks.slice(
    (activePage - 1) * schedulesPerPage,
    activePage * schedulesPerPage,
  );

  const noTasks = tasks.length === 0;
  const onlyCancelledSchedules =
    tasks.length > 0 &&
    tasks.every((task) => task.status === MaintenanceStatus.CANCELLED);

  const scheduleStatusCounts = getMaintenanceStatusCounts(
    tasks,
    (task) => getVehicleOption(task.vehicleId)?.odometer,
  );
  const upcomingCount = scheduleStatusCounts[MaintenanceStatus.UPCOMING];
  const dueCount = scheduleStatusCounts[MaintenanceStatus.DUE];
  const inProgressCount = scheduleStatusCounts[MaintenanceStatus.IN_PROGRESS];
  const overdueCount = scheduleStatusCounts[MaintenanceStatus.OVERDUE];
  const completedCount = scheduleStatusCounts[MaintenanceStatus.COMPLETED];
  const pendingCancellationReviewCount = isAdmin
    ? tasks.reduce(
        (count, task) =>
          count + (task.cancellations ?? []).filter((request) => request.reviewStatus === "PENDING").length,
        0,
      )
    : 0;
  const pendingCancellationTasks = isAdmin
    ? tasks.flatMap((task) => {
        const request = getPendingCancellationRequest(task);
        return request ? [{ task, request }] : [];
      })
    : [];
  const scheduleRequestsLoaded =
    (!canReviewCancellations || !schedulesLoading) &&
    (!canReviewExtensions || pendingExtensionCount !== null);
  const showCancellationRequests =
    canReviewCancellations && pendingCancellationReviewCount > 0;
  const showExtensionRequests =
    canReviewExtensions && (pendingExtensionCount ?? 0) > 0;
  const hasPendingScheduleRequests = showCancellationRequests || showExtensionRequests;
  const complianceCount = upcomingCount + completedCount;
  const compliance = complianceCount
    ? Math.round((completedCount / complianceCount) * 100)
    : 0;

  const { daysCount, startDayOfWeek } = getDaysInMonth(currentDate);
  const monthName = currentDate.toLocaleString("default", { month: "long" });
  const yearName = currentDate.getFullYear();

  const calendarCells = Array.from(
    { length: startDayOfWeek + daysCount },
    (_, idx) => {
      const day = idx >= startDayOfWeek ? idx - startDayOfWeek + 1 : null;
      return {
        day,
        dateStr: day
          ? formatDateStr(yearName, currentDate.getMonth(), day)
          : undefined,
      };
    },
  );

  const handleCalendarDateSelection = (dateStr: string) => {
    setSelectedCalendarDate(dateStr);
    setCalendarCreatePromptDate(canSchedule ? dateStr : null);
  };
  const currentMonthKey = formatDateStr(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    1,
  ).slice(0, 7);
  const estimatedDatesByScheduleId = new Map(
    predictions.map((prediction) => [prediction.scheduleId, prediction.estimatedDueDate]),
  );
  const getEstimatedScheduleDate = (scheduleId: string) =>
    estimatedDatesByScheduleId.get(scheduleId) ?? null;
  const getCalendarDate = (task: MaintenanceTask) =>
    getCalendarScheduleDate(task, getEstimatedScheduleDate(task.id));
  const monthScheduleCount = filteredTasks.filter((task) =>
    getCalendarDate(task).date?.startsWith(currentMonthKey),
  ).length;

  const setCalendarMonth = (date: Date) => {
    setCurrentDate(date);
    setSelectedCalendarDate(
      formatDateStr(date.getFullYear(), date.getMonth(), 1),
    );
  };
  const prevMonth = () =>
    setCalendarMonth(
      new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1),
    );
  const nextMonth = () =>
    setCalendarMonth(
      new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1),
    );
  const goToToday = () => {
    setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedCalendarDate(
      formatDateStr(today.getFullYear(), today.getMonth(), today.getDate()),
    );
  };

  const openScheduleDetails = (schedules: MaintenanceTask[]) => {
    setSelectedSchedules(schedules);
    setSelectedSchedulePage(0);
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

  const closeScheduleDetails = () => {
    extensionHistoryRequest.current += 1;
    setExtensionHistoryState(null);
    setSelectedSchedules([]);
    setSelectedSchedulePage(0);
  };

  const selectedSchedule =
    selectedSchedules[selectedSchedulePage] ?? selectedSchedules[0] ?? null;
  const getScheduleDueDateLabel = (task: MaintenanceTask) => {
    if (task.triggerType !== MaintenanceTriggerType.ODOMETER) {
      return formatExtensionDate(task.dueDate ?? null);
    }
    const estimate = getCalendarDate(task);
    if (!estimate.date) return "";
    return `${formatExtensionDate(estimate.date)} (${estimate.isLastEstimate ? "last estimate" : "estimate"})`;
  };
  const selectedScheduleId = selectedSchedule?.id;
  const currentExtensionHistory =
    extensionHistoryState?.scheduleId === selectedScheduleId
      ? extensionHistoryState
      : null;
  const extensionHistory = currentExtensionHistory?.history ?? null;
  const extensionHistoryLoading =
    Boolean(selectedScheduleId) && !currentExtensionHistory;
  const extensionHistoryError = currentExtensionHistory?.error ?? "";
  useEffect(() => {
    if (!selectedScheduleId) return;
    const requestId = ++extensionHistoryRequest.current;
    void getMaintenanceScheduleExtensionHistory(selectedScheduleId)
      .then((history) => {
        if (requestId === extensionHistoryRequest.current) {
          setExtensionHistoryState({
            scheduleId: selectedScheduleId,
            history,
            error: "",
          });
        }
      })
      .catch((error: unknown) => {
        if (requestId === extensionHistoryRequest.current) {
          setExtensionHistoryState({
            scheduleId: selectedScheduleId,
            history: null,
            error:
              error instanceof Error
                ? error.message
                : "Could not load schedule extension history.",
          });
        }
      });
    return () => {
      if (requestId === extensionHistoryRequest.current) {
        extensionHistoryRequest.current += 1;
      }
    };
  }, [selectedScheduleId]);

  const handlePriorityChange = async (task: MaintenanceTask, priority: MaintenancePriority) => {
    if (!canEditPriority || priority === (task.priority ?? MaintenancePriority.MEDIUM)) return;
    setSavingPriorityId(task.id);
    try {
      const updated = await updateWorkOrderPriority(task.id, priority);
      setTasks((current) => current.map((entry) => entry.id === task.id ? { ...entry, ...updated } : entry));
      setSelectedSchedules((current) => current.map((entry) => entry.id === task.id ? { ...entry, ...updated } : entry));
      setToast({ type: "success", message: "Work-order priority updated." });
    } catch (error) {
      setToast({ type: "error", message: error instanceof Error ? error.message : "Could not update work-order priority." });
    } finally {
      setSavingPriorityId(null);
    }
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

    const branchGarageId = getVehicleOption(vehicleId)?.branchGarageId;
    return (branchGarageId && garageNameById.get(branchGarageId)) || "Unassigned";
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

  const formatWorkOrderTimestamp = (value?: string | null) => {
    if (!value) return "Not started";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en-PH", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Manila",
    }).format(date);
  };

  const selectedScheduleCurrentOdometer = selectedSchedule
    ? getVehicleOption(selectedSchedule.vehicleId)?.odometer
    : undefined;
  const odometerOverdueBy = selectedSchedule?.triggerType === MaintenanceTriggerType.ODOMETER &&
    selectedSchedule.status === MaintenanceStatus.OVERDUE &&
    selectedSchedule.dueOdometer != null &&
    selectedScheduleCurrentOdometer != null &&
    selectedScheduleCurrentOdometer > selectedSchedule.dueOdometer
      ? selectedScheduleCurrentOdometer - selectedSchedule.dueOdometer
      : null;

  const scheduleDetailGroups = selectedSchedule
    ? [
        {
          title: "Schedule overview",
          description: "Vehicle and service target. Calendar dates for odometer schedules are estimates.",
          details: [
            { label: "Vehicle", value: getVehiclePlateNumber(selectedSchedule.vehicleId) },
            {
              label: "Trigger",
              value: selectedSchedule.triggerType
                ? maintenanceTriggerTypeLabels[selectedSchedule.triggerType]
                : "Not specified",
            },
            {
              label: "Current Odometer",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER && selectedScheduleCurrentOdometer != null
                  ? `${selectedScheduleCurrentOdometer.toLocaleString("en-PH")} km`
                  : undefined,
            },
            {
              label:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER
                  ? "Estimated Due Date"
                  : "Due Date",
              value: getScheduleDueDateLabel(selectedSchedule) ||
                (selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER
                  ? "Not estimated"
                  : "Not recorded"),
            },
            {
              label: "Due Odometer",
              value: selectedSchedule.dueOdometer != null
                ? `${selectedSchedule.dueOdometer.toLocaleString("en-PH")} km`
                : undefined,
            },
          ],
        },
        {
          title: "Assignment and service",
          description: "People and service details assigned to this schedule.",
          details: [
            { label: "Mechanic", value: selectedSchedule.assignedDriver },
            { label: "Chief Mechanic", value: selectedSchedule.chiefMechanic || "Not assigned" },
            { label: "Garage", value: getGarageName(selectedSchedule.garageId, selectedSchedule.vehicleId) },
            { label: "Account Type", value: formatAccountType(selectedSchedule.accountType) },
            { label: "Provider", value: selectedSchedule.outsourcedProvider },
            { label: "System Affected", value: selectedSchedule.systemAffected },
          ],
        },
        {
          title: "Timing and odometer settings",
          description: "Reference readings and intervals used to calculate when service is due.",
          details: [
            { label: "Date Created", value: selectedSchedule.date },
            { label: "Started at", value: formatWorkOrderTimestamp(selectedSchedule.startedAt) },
            { label: "Start Date", value: selectedSchedule.startDate || "Not recorded" },
            {
              label: "Odometer Reading",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER && selectedSchedule.odometerReading
                  ? `${Number(selectedSchedule.odometerReading).toLocaleString("en-PH")} km`
                  : undefined,
            },
            {
              label: "Interval Type",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.TIME
                  ? `${timeIntervalFields(selectedSchedule).value} ${timeIntervalFields(selectedSchedule).unit.toLowerCase()}`
                  : undefined,
            },
            {
              label: "Interval",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER && selectedSchedule.intervalKm
                  ? `${Number(selectedSchedule.intervalKm).toLocaleString("en-PH")} km`
                  : undefined,
            },
            {
              label: "Buffer Distance",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER && selectedSchedule.bufferDistanceKm
                  ? `${Number(selectedSchedule.bufferDistanceKm).toLocaleString("en-PH")} km`
                  : undefined,
            },
            {
              label: "Starting Reference",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.ODOMETER && selectedSchedule.startingReferenceReadingKm
                  ? `${Number(selectedSchedule.startingReferenceReadingKm).toLocaleString("en-PH")} km`
                  : undefined,
            },
            {
              label: "Start Reference Date",
              value:
                selectedSchedule.triggerType === MaintenanceTriggerType.TIME
                  ? selectedSchedule.startReferenceDate
                  : undefined,
            },
          ],
        },
      ].map((group) => ({
        ...group,
        details: group.details.filter(
          (detail) =>
            detail.value !== undefined &&
            detail.value !== null &&
            String(detail.value).trim() !== "",
        ),
      }))
    : [];

  const isInProgressScheduleLocked = (task: MaintenanceTask) =>
    isInProgressStatus(task.status);

  const openFullScheduleEdit = (task: MaintenanceTask) => {
    if (!canSchedule) return;
    if (isInProgressScheduleLocked(task)) {
      setToast({
        type: "warning",
        message: "In-progress schedules cannot be edited.",
      });
      return;
    }
    setSelectedSchedules([]);
    setSelectedSchedulePage(0);
    setEditingTask(task);
    setInitialScheduleDueDate(undefined);
    setIsModalOpen(true);
  };

  const confirmScheduleAction = async () => {
    if (!pendingAction || actionSaving) return;
    const { action, task, requestId } = pendingAction;
    const isCancellationRequest = action === "request-cancel";
    const isCancellationReview = action === "approve-cancel" || action === "reject-cancel";
    if ((isCancellationRequest || action === "activate") && !canSchedule) return;
    if (isCancellationReview && !isAdmin) return;
    if ((isCancellationRequest || action === "reject-cancel") && !cancellationReason.trim()) return;

    if (isCancellationRequest && isInProgressScheduleLocked(task)) {
      setToast({
        type: "warning",
        message: "Schedule cannot be cancelled once work has started. Use ‘Extension’ instead.",
      });
      setPendingAction(null);
      return;
    }

    setActionSaving(true);
    setActionError('');
    try {
      if (isCancellationRequest) {
        const updatedTask = await cancelMaintenanceSchedule(task, cancellationReason);
        setTasks((current) =>
          current.map((currentTask) =>
            currentTask.id === task.id ? updatedTask : currentTask,
          ),
        );
        setToast({
          type: "success",
          message: "Cancellation request sent. The schedule stays active until an Admin approves it.",
        });
      } else if (isCancellationReview && requestId) {
        const reviewedTask = await reviewMaintenanceScheduleCancellation(
          task.id,
          requestId,
          action === "approve-cancel" ? "APPROVE" : "REJECT",
          action === "reject-cancel" ? cancellationReason : undefined,
        );
        const updatedTask = { ...task, ...reviewedTask };
        setTasks((current) => current.map((currentTask) =>
          currentTask.id === task.id ? updatedTask : currentTask,
        ));
        setToast({
          type: "success",
          message: action === "approve-cancel"
            ? "Cancellation approved. The schedule is now retained as CANCELLED."
            : "Cancellation request rejected. The schedule remains active.",
        });
        if (action === "approve-cancel") {
          navigate(`/maintenance-logs/${encodeURIComponent(task.id)}`, {
            state: { returnTo: "/maintenance-scheduling" },
          });
        }
      } else {
        const updatedTask = await updateMaintenanceSchedule({ ...task, status: MaintenanceStatus.UPCOMING });
        setTasks((current) =>
          current.map((currentTask) => currentTask.id === task.id ? updatedTask : currentTask),
        );
        setToast({
          type: "success",
          message: "Schedule activated and returned to active scheduling.",
        });
      }
      setPendingAction(null);
    } catch (err) {
      console.error(`Failed to ${action} schedule`, err);
      setActionError(err instanceof Error ? err.message : 'The schedule could not be updated. Please try again.');
      setToast({
        type: "warning",
        message: err instanceof Error ? err.message : 'The schedule could not be updated. Please try again.',
      });
    } finally {
      setActionSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="fixed right-6 top-6 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3">
        {toast && <ToastNotification type={toast.type} message={toast.message} />}
      </div>

      <div className="order-0 -mb-6">
        <PageHeader
          icon={CalendarIcon}
          title="MAINTENANCE SCHEDULING"
          subtitle="Manage and track fleet maintenance schedules and tasks"
          action={(
            <div className="flex flex-wrap justify-end gap-2">
              {(canSchedule || isAdmin) && <>
              {canSchedule && (
                <ActionButton
                  variant="primary"
                  className="flex items-center gap-2"
                  onClick={() => {
                    setEditingTask(null);
                    setInitialScheduleDueDate(undefined);
                    setIsModalOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Schedule</span>
                </ActionButton>
              )}
              </>}
            </div>
          )}
        />
      </div>

      {(canSchedule || isAdmin) && <BmsOperationalHandoffsPanel />}

      {(canReviewCancellations || canReviewExtensions) && scheduleRequestsLoaded && hasPendingScheduleRequests && (
        <section aria-labelledby="schedule-review-heading" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-5 py-3">
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg bg-[var(--color-card-bg-hover)] text-[var(--color-brand-primary)]">
                <ClipboardCheck className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 id="schedule-review-heading" className="font-semibold text-[var(--color-text-primary)]">Schedule requests</h2>
                <p className="text-sm text-[var(--color-text-secondary)]">
                  {showCancellationRequests && showExtensionRequests
                    ? "Review cancellation and due-date extension requests."
                    : showCancellationRequests
                      ? "Review cancellation requests submitted by Operations."
                      : "Review due-date extension requests from Mechanics and set the new date."}
                </p>
              </div>
            </div>
          </div>
          <div className={`grid divide-[var(--color-divider)] ${canReviewCancellations && canReviewExtensions ? "divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0" : "grid-cols-1"}`}>
            {showCancellationRequests && <button
              type="button"
              aria-expanded={cancellationQueueOpen}
              onClick={() => setCancellationQueueOpen((open) => !open)}
              className="flex min-w-0 items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-[var(--color-text-primary)]">Cancellation requests</span>
                <span className="mt-0.5 block text-sm text-[var(--color-text-secondary)]">Review the reason before approving or rejecting.</span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{schedulesLoading ? "—" : pendingCancellationReviewCount}</span>
                <span className="text-sm font-semibold text-[var(--color-brand-primary)]">{cancellationQueueOpen ? "Hide" : "Review"}</span>
              </span>
            </button>}
            {showExtensionRequests && <button
              type="button"
              aria-expanded={extensionQueueOpen || isExtensionQueueRoute}
              onClick={() => {
                const nextOpen = !(extensionQueueOpen || isExtensionQueueRoute);
                setExtensionQueueOpen(nextOpen);
                if (nextOpen) {
                  void loadPendingExtensions();
                  void refreshPendingExtensionCount();
                } else if (isExtensionQueueRoute) {
                  const params = new URLSearchParams(location.search);
                  params.delete("queue");
                  navigate(`${location.pathname}${params.size ? `?${params.toString()}` : ""}`, { replace: true });
                }
              }}
              className="flex min-w-0 items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-[var(--color-text-primary)]">Schedule extensions</span>
                <span className="mt-0.5 block text-sm text-[var(--color-text-secondary)]">Review requested due-date changes from Mechanics.</span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{pendingExtensionCount ?? "Checking"}</span>
                <span className="text-sm font-semibold text-[var(--color-brand-primary)]">{extensionQueueOpen || isExtensionQueueRoute ? "Hide" : "Review"}</span>
              </span>
            </button>}
          </div>
        </section>
      )}

      {isAdmin && cancellationQueueOpen && pendingCancellationReviewCount > 0 && (
        <section aria-labelledby="cancellation-review-title" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-5 py-3">
            <div>
              <h2 id="cancellation-review-title" className="font-semibold text-[var(--color-text-primary)]">Cancellation requests awaiting review</h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">The schedule stays active until you approve the request.</p>
            </div>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold tabular-nums text-amber-800">{schedulesLoading ? "Checking requests" : `${pendingCancellationReviewCount} pending`}</span>
          </div>
          {schedulesLoading ? (
            <p role="status" className="px-5 py-6 text-sm text-[var(--color-text-secondary)]">Loading maintenance schedules…</p>
          ) : pendingCancellationTasks.length === 0 ? (
            <p role="status" className="px-5 py-6 text-sm text-[var(--color-text-secondary)]">No cancellation requests are waiting for review.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-divider)]">
              {pendingCancellationTasks.map(({ task, request }) => (
                <li key={request.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-[var(--color-text-primary)]">{getVehiclePlateNumber(task.vehicleId)} <span className="font-normal text-[var(--color-text-secondary)]">· {task.workOrderNumber ?? task.title}</span></p>
                    <p className="text-sm text-[var(--color-text-secondary)]">{task.title} · {maintenanceStatusLabels[task.status]}</p>
                    <p className="text-sm text-[var(--color-text-primary)]">{request.reason}</p>
                    <p className="text-xs text-[var(--color-text-secondary)]">Requested by {request.actorName} · {formatExtensionTimestamp(request.createdAt)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <ActionButton disabled={actionSaving} onClick={() => setPendingAction({ action: "approve-cancel", task, requestId: request.id })}>Approve</ActionButton>
                    <ActionButton variant="danger" disabled={actionSaving} onClick={() => setPendingAction({ action: "reject-cancel", task, requestId: request.id })}>Reject</ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {canReviewExtensions && (extensionQueueOpen || isExtensionQueueRoute) && pendingExtensionCount !== 0 && (
        <section
          aria-labelledby="schedule-extension-queue-title"
          className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <h2
                id="schedule-extension-queue-title"
                className="text-base font-bold text-[var(--color-text-primary)]"
              >
                Pending schedule extensions
              </h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                Review requests from assigned Mechanics. Rejections require a reason.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
                {pendingExtensionCount === null
                  ? `${extensionRequests.length} loaded`
                  : `${pendingExtensionCount} pending ${pendingExtensionCount === 1 ? "request" : "requests"}`}
              </span>
            </div>
          </div>

          {extensionQueueError && (
            <div role="alert" className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {extensionQueueError}
            </div>
          )}
          {extensionQueueLoading && (
            <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">
              Loading extension requests…
            </p>
          )}
          {!extensionQueueLoading && !extensionQueueError && extensionRequests.length === 0 && (
            <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">
              No pending extension requests.
            </p>
          )}

          {extensionRequests.length > 0 && (
            <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="min-w-[72rem] w-full text-left text-sm">
                <caption className="sr-only">Pending maintenance schedule extension requests</caption>
                <thead className="bg-[var(--color-card-bg-hover)] text-xs uppercase tracking-wide text-[var(--color-text-secondary)]">
                  <tr>
                    <th scope="col" className="px-3 py-2">Vehicle and schedule</th>
                    <th scope="col" className="px-3 py-2">Current due</th>
                    <th scope="col" className="px-3 py-2">New due date (Operations)</th>
                    <th scope="col" className="px-3 py-2">Request details</th>
                    <th scope="col" className="px-3 py-2">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-divider)]">
                  {extensionRequests.map((request) => (
                    <tr key={request.id} className="align-top transition-colors hover:bg-[var(--color-card-bg-hover)]">
                      <td className="min-w-56 px-3 py-2">
                        <p className="font-semibold text-[var(--color-text-primary)]">{request.schedule.workOrderNumber ?? request.schedule.title}</p>
                        <p className="mt-1 text-[var(--color-text-secondary)]">{getVehiclePlateNumber(request.schedule.vehicleId)} Â· {request.schedule.title}</p>
                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{maintenanceStatusLabels[request.schedule.status]}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[var(--color-text-secondary)]">{formatExtensionDate(request.schedule.targetDueDate)}</td>
                      <td className="min-w-52 px-3 py-2">
                        <DatePicker id={`extension-new-date-${request.id}`} value={extensionNewDueDates[request.id] ?? ""} onChange={(value) => setExtensionNewDueDates((current) => ({ ...current, [request.id]: value }))} minDate={nextDateOnly(request.schedule.targetDueDate)} disabled={extensionReviewingId === request.id || !request.schedule.targetDueDate} placeholder="Choose new due date" />
                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Must be later than the current due date.</p>
                      </td>
                      <td className="min-w-64 px-3 py-2">
                        <p className="text-[var(--color-text-primary)]">Requested by {request.actorName}</p>
                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{formatExtensionTimestamp(request.requestedAt)}</p>
                        <p className="mt-2 max-w-sm whitespace-pre-wrap break-words text-[var(--color-text-secondary)]">{request.reason}</p>
                      </td>
                      <td className="w-80 min-w-80 px-3 py-2">
                        <label htmlFor={`extension-review-reason-table-${request.id}`} className="block text-xs font-semibold text-[var(--color-text-secondary)]">
                          Rejection reason <span className="text-[var(--color-brand-danger)]">*</span> (required to reject)
                        </label>
                        <textarea
                          id={`extension-review-reason-table-${request.id}`}
                          maxLength={2000}
                          rows={2}
                          value={extensionReviewReasons[request.id] ?? ""}
                          disabled={extensionReviewingId === request.id}
                          onChange={(event) => setExtensionReviewReasons((current) => ({ ...current, [request.id]: event.target.value }))}
                          className="mt-2 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20 disabled:opacity-60"
                        />
                        <div className="mt-2 flex flex-wrap justify-end gap-2">
                          <ActionButton disabled={extensionReviewingId === request.id || !extensionNewDueDates[request.id] || extensionNewDueDates[request.id] <= (request.schedule.targetDueDate ?? "")} onClick={() => setPendingExtensionReview({ request, decision: "APPROVE" })}>Approve</ActionButton>
                          <ActionButton variant="danger" disabled={extensionReviewingId === request.id || !(extensionReviewReasons[request.id] ?? "").trim()} onClick={() => setPendingExtensionReview({ request, decision: "REJECT" })}>Reject</ActionButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-[var(--color-divider)] lg:hidden">
              {extensionRequests.map((request) => (
                <article
                  key={request.id}
                  className="space-y-4 px-5 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-[var(--color-text-primary)]">
                      {request.schedule.workOrderNumber ?? request.schedule.title}
                      {" · "}
                      {getVehiclePlateNumber(request.schedule.vehicleId)}
                    </p>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      {request.schedule.title} · {maintenanceStatusLabels[request.schedule.status]}
                    </p>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      Requested by {request.actorName} on {formatExtensionTimestamp(request.requestedAt)}
                    </p>
                    <p className="text-sm text-[var(--color-text-primary)]">
                      Current due date: {formatExtensionDate(request.schedule.targetDueDate)}
                    </p>
                    <p className="whitespace-pre-wrap text-sm text-[var(--color-text-secondary)]">
                      {request.reason}
                    </p>
                  </div>
                  <div className="space-y-2 border-t border-[var(--color-divider)] pt-4">
                    <label className="block text-xs font-semibold text-[var(--color-text-secondary)]" htmlFor={`extension-new-date-mobile-${request.id}`}>New due date (set by Operations)</label>
                    <DatePicker id={`extension-new-date-mobile-${request.id}`} value={extensionNewDueDates[request.id] ?? ""} onChange={(value) => setExtensionNewDueDates((current) => ({ ...current, [request.id]: value }))} minDate={nextDateOnly(request.schedule.targetDueDate)} disabled={extensionReviewingId === request.id || !request.schedule.targetDueDate} placeholder="Choose new due date" />
                    <label
                      htmlFor={`extension-review-reason-${request.id}`}
                      className="block text-xs font-semibold text-[var(--color-text-secondary)]"
                    >
                      Rejection reason <span className="text-[var(--color-brand-danger)]">*</span> (required to reject)
                    </label>
                    <textarea
                      id={`extension-review-reason-${request.id}`}
                      maxLength={2000}
                      rows={2}
                      value={extensionReviewReasons[request.id] ?? ""}
                      disabled={extensionReviewingId === request.id}
                      onChange={(event) =>
                        setExtensionReviewReasons((current) => ({
                          ...current,
                          [request.id]: event.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20 disabled:opacity-60"
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <ActionButton
                        disabled={extensionReviewingId === request.id || !extensionNewDueDates[request.id] || extensionNewDueDates[request.id] <= (request.schedule.targetDueDate ?? "")}
                        onClick={() => setPendingExtensionReview({ request, decision: "APPROVE" })}
                      >
                        Approve
                      </ActionButton>
                      <ActionButton
                        variant="danger"
                        disabled={
                          extensionReviewingId === request.id ||
                          !(extensionReviewReasons[request.id] ?? "").trim()
                        }
                        onClick={() => setPendingExtensionReview({ request, decision: "REJECT" })}
                      >
                        Reject
                      </ActionButton>
                    </div>
                  </div>
                </article>
              ))}
            </div>
            </>
          )}

          {extensionCursor && (
            <div className="border-t border-[var(--color-divider)] px-5 py-3 text-right">
              <ActionButton
                variant="secondary"
                disabled={extensionQueueLoading}
                onClick={() => void loadPendingExtensions(extensionCursor, true)}
              >
                Load more requests
              </ActionButton>
            </div>
          )}
        </section>
      )}

      <div className="order-1 space-y-6">
        <div className="grid gap-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard
            icon={<TrendingUp size={20} strokeWidth={1.8} />}
            value={`${compliance}%`}
            label="Compliance"
            hint="Fleet score"
            color="#22c55e"
            iconBackgroundColor="rgba(34, 197, 94, 0.12)"
          />
          <KpiCard
            icon={<Clock size={20} strokeWidth={1.8} />}
            value={upcomingCount}
            label="Upcoming"
            hint="Awaiting start"
            color={maintenanceStatusColors[MaintenanceStatus.UPCOMING]}
            iconBackgroundColor={`${maintenanceStatusColors[MaintenanceStatus.UPCOMING]}1F`}
          />
          <KpiCard
            icon={<AlertCircle size={20} strokeWidth={1.8} />}
            value={dueCount}
            label="Due"
            hint="Ready to start"
            color={maintenanceStatusColors[MaintenanceStatus.DUE]}
            iconBackgroundColor={`${maintenanceStatusColors[MaintenanceStatus.DUE]}1F`}
          />
          <KpiCard
            icon={<Play size={20} strokeWidth={1.8} />}
            value={inProgressCount}
            label="In-Progress"
            hint="Ongoing tasks"
            color={maintenanceStatusColors[MaintenanceStatus.IN_PROGRESS]}
            iconBackgroundColor={`${maintenanceStatusColors[MaintenanceStatus.IN_PROGRESS]}1F`}
          />
          <KpiCard
            icon={<AlertCircle size={20} strokeWidth={1.8} />}
            value={overdueCount}
            label="Overdue"
            hint="Tasks overdue"
            color={maintenanceStatusColors[MaintenanceStatus.OVERDUE]}
            iconBackgroundColor={`${maintenanceStatusColors[MaintenanceStatus.OVERDUE]}1F`}
          />
          <KpiCard
            icon={<CheckCircle2 size={20} strokeWidth={1.8} />}
            value={completedCount}
            label="Completed"
            hint="Finished tasks"
            color={maintenanceStatusColors[MaintenanceStatus.COMPLETED]}
            iconBackgroundColor={`${maintenanceStatusColors[MaintenanceStatus.COMPLETED]}1F`}
          />
        </div>
        <section className="overflow-visible">
          <div className="mb-5 flex flex-col gap-5 border-b border-[var(--color-border)] pb-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-h-10 flex-1 items-center">
              {viewMode === "list" && <MaintenanceStatusLegend />}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  className={`inline-flex items-center rounded-lg border px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-warning)] ${
                    viewMode === "list"
                      ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                      : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  <List className="mr-2 h-4 w-4" />
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("calendar")}
                  aria-pressed={viewMode === "calendar"}
                  className={`inline-flex items-center rounded-lg border px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-warning)] ${
                    viewMode === "calendar"
                      ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                      : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  Calendar
                </button>
              </div>
            </div>
          </div>

          <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <SearchInput
                placeholder="Search tasks..."
                value={displaySearchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
              />
            </div>
            <div className="flex gap-3">
              <FilterDropdown
                open={showFilters}
                onToggle={() => setShowFilters((current) => !current)}
                statuses={scheduleStatusOptions}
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
                activeCount={activeFilterCount}
                statusCounts={statusCounts}
                onClear={() => {
                  setSelectedStatusFilters([]);
                  setPriorityFilter("All");
                  setGarageBranchFilter("All");
                  setSortOrder("UPDATED_DATE_DESC");
                  setDateFromFilter("");
                  setDateToFilter("");
                  setVehicleFilter("All");
                  setChecklistTemplateNameFilter("All");
                  setDateRangeFilter("All");
                  setCurrentPage(1);
                }}
              >
                <div className="grid grid-cols-1 gap-3">
                  <FilterSelect
                    label="Vehicle"
                    ariaLabel="Filter by vehicle"
                    focusHighlight={false}
                    options={vehicleOptions}
                    value={vehicleFilter}
                    onChange={(value) => {
                      setVehicleFilter(value);
                      setCurrentPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Garage Branch"
                    ariaLabel="Filter by garage branch"
                    focusHighlight={false}
                    options={branchFilterOptions}
                    value={garageBranchFilter}
                    onChange={(value) => {
                      setGarageBranchFilter(value);
                      setCurrentPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Maintenance Type"
                    ariaLabel="Filter by maintenance type"
                    focusHighlight={false}
                    options={checklistTemplateOptions}
                    value={checklistTemplateFilter}
                    onChange={(value) => {
                      setChecklistTemplateNameFilter(value);
                      setCurrentPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Priority"
                    ariaLabel="Filter by priority"
                    focusHighlight={false}
                    options={[
                      { value: "All", label: "All Priorities" },
                      ...Object.values(MaintenancePriority).map((priority) => ({
                        value: priority,
                        label: maintenancePriorityLabels[priority],
                      })),
                    ]}
                    value={priorityFilter}
                    onChange={(value) => {
                      setPriorityFilter(value as MaintenancePriority | "All");
                      setCurrentPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Sort by"
                    ariaLabel="Sort maintenance schedules"
                    focusHighlight={false}
                    options={[
                      { value: "UPDATED_DATE_DESC", label: "Updated: Newest, Priority: High to Low" },
                      { value: "CREATED_DATE_DESC", label: "Date Created: Descending" },
                      { value: "CREATED_DATE_ASC", label: "Date Created: Ascending" },
                      { value: "WORK_ORDER_DESC", label: "Work Order No.: Descending" },
                      { value: "WORK_ORDER_ASC", label: "Work Order No.: Ascending" },
                      { value: "DUE_DATE_DESC", label: "Due Date: Descending" },
                      { value: "DUE_DATE_ASC", label: "Due Date: Ascending" },
                      { value: "PRIORITY_DESC", label: "Priority: High to Low" },
                      { value: "PRIORITY_ASC", label: "Priority: Low to High" },
                      { value: "TYPE_ASC", label: "Maintenance Type: A to Z" },
                      { value: "TYPE_DESC", label: "Maintenance Type: Z to A" },
                      { value: "BRANCH_ASC", label: "Garage Branch: A to Z" },
                      { value: "BRANCH_DESC", label: "Garage Branch: Z to A" },
                    ]}
                    value={sortOrder}
                    onChange={(value) => {
                      setSortOrder(value as ScheduleSortOrder);
                      setCurrentPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Quick Date"
                    ariaLabel="Filter by quick date range"
                    focusHighlight={false}
                    options={[
                      { value: "All", label: "All Time" },
                      { value: "Today", label: "Today" },
                      { value: "This Week", label: "This Week" },
                      { value: "This Month", label: "This Month" },
                    ]}
                    value={dateRangeFilter}
                    onChange={(value) => {
                      setDateRangeFilter(value);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              </FilterDropdown>
            </div>
          </div>

          {viewMode === "list" ? (
            <div className="overflow-visible">
              <DataTable
                data={paginatedTasks}
                loading={schedulesLoading}
                getRowKey={(task) => task.id}
                minWidth="900px"
                density="compact"
                onRowClick={(task) => openScheduleDetails([task])}
                emptyMessage={
                  onlyCancelledSchedules
                    ? "Cancelled schedules are available in Maintenance Logs."
                    : noTasks
                    ? "No maintenance schedules exist."
                    : "No maintenance schedules match the current filters."
                }
                columns={[
                  {
                    key: "workOrderNo",
                    header: "Work Order No.",
                    width: "11%",
                    render: (task) => task.workOrderNumber ?? "N/A",
                  },
                  {
                    key: "plateNo",
                    header: "Plate No.",
                    width: "10%",
                    render: (task) => (
                      <span className="font-medium">
                        {getVehiclePlateNumber(task.vehicleId)}
                      </span>
                    ),
                  },
                  {
                    key: "workOrder",
                    header: "Maintenance Type",
                    width: "17%",
                    render: (task) => task.title,
                  },
                  {
                    key: "priority",
                    header: "Priority",
                    width: "9%",
                    render: (task) => {
                      const priority = task.priority ?? MaintenancePriority.MEDIUM;
                      const color = priority === MaintenancePriority.HIGH
                        ? "bg-rose-100 text-rose-800"
                        : priority === MaintenancePriority.LOW
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800";
                      return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${color}`}>{maintenancePriorityLabels[priority]}</span>;
                    },
                  },
                  {
                    key: "trigger",
                    header: "Trigger",
                    width: "10%",
                    render: (task) => (
                      <span className="inline-block rounded-full bg-[#f1f5f9] px-3 py-1 text-xs font-bold text-[#475569]">
                        {task.triggerType
                          ? maintenanceTriggerTypeLabels[task.triggerType]
                          : maintenanceTriggerTypeLabels[MaintenanceTriggerType.ODOMETER]}
                      </span>
                    ),
                  },
                  {
                    key: "dueDate",
                    header: "Due Date / Odometer",
                    width: "12%",
                    render: (task) => getScheduleDueDateLabel(task),
                  },
                  {
                    key: "mechanic",
                    header: "Mechanic",
                    width: "15%",
                    render: (task) => task.assignedDriver,
                  },
                  {
                    key: "status",
                    header: "Status",
                    width: "15%",
                    render: (task) => (
                      <div className="flex flex-col items-start gap-1">
                        <MaintenanceStatusBadge status={getScheduleStatus(task)} />
                        {isInProgressWorkOrder(task) && isOverdueStatus(task.status) && (
                          <span className="text-xs font-medium text-[#475569]">
                            Work order in progress
                          </span>
                        )}
                        {getPendingCancellationRequest(task) && (
                          <span className="text-xs font-medium text-amber-700">Cancellation awaiting Admin review</span>
                        )}
                      </div>
                    ),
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
                        items={[
                          ...(canSchedule && !isInProgressScheduleLocked(task)
                            ? [{
                                label: "Edit",
                                icon: Edit2,
                                onClick: () => {
                                  setOpenActionMenuId(null);
                                  openFullScheduleEdit(task);
                                },
                              }]
                            : []),
                          ...(canSchedule && !isInProgressScheduleLocked(task) &&
                          ([MaintenanceStatus.UPCOMING, MaintenanceStatus.DUE, MaintenanceStatus.OVERDUE] as MaintenanceStatus[]).includes(task.status) &&
                          !getPendingCancellationRequest(task)
                            ? [{
                                label: "Request Cancellation",
                                icon: Ban,
                                danger: true,
                                onClick: () => {
                                  setOpenActionMenuId(null);
                                  setPendingAction({ action: "request-cancel", task });
                                },
                              }]
                            : canSchedule && task.status === MaintenanceStatus.CANCELLED
                            ? [{
                                label: "Activate",
                                icon: Power,
                                onClick: () => {
                                  setOpenActionMenuId(null);
                                  setPendingAction({ action: "activate", task });
                                },
                              }]
                            : []),
                          ...(isAdmin && getPendingCancellationRequest(task)
                            ? [
                                {
                                  label: "Approve Cancellation Request",
                                  icon: ApproveIcon,
                                  onClick: () => {
                                    setOpenActionMenuId(null);
                                    setPendingAction({
                                      action: "approve-cancel",
                                      task,
                                      requestId: getPendingCancellationRequest(task)?.id,
                                    });
                                  },
                                },
                                {
                                  label: "Reject Cancellation Request",
                                  icon: RejectIcon,
                                  danger: true,
                                  onClick: () => {
                                    setOpenActionMenuId(null);
                                    setPendingAction({
                                      action: "reject-cancel",
                                      task,
                                      requestId: getPendingCancellationRequest(task)?.id,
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
              {filteredTasks.length > schedulesPerPage ? (
                <div>
                  <Pagination
                    page={activePage}
                    totalPages={totalPages}
                    totalItems={filteredTasks.length}
                    pageSize={schedulesPerPage}
                    pageSizeOptions={[5, 8, 10, 15, 20]}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={(pageSize) => {
                      setSchedulesPerPage(pageSize);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              ) : null}
            </div>
          ) : (
            <Card padding="none" className="p-4 sm:p-5">
              <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-[var(--color-border)] bg-white px-3 py-2">
                <button
                  type="button"
                  onClick={prevMonth}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] sm:p-2"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0 text-center">
                  <h2 className="truncate text-sm font-bold text-[var(--color-text-primary)] sm:text-lg">
                    {monthName} {yearName}
                  </h2>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {monthScheduleCount} schedule{" "}
                    {monthScheduleCount === 1 ? "date" : "dates"} this month
                  </p>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={goToToday}
                    className="min-h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-2 text-xs font-medium text-[var(--color-text-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] sm:min-h-10 sm:px-3 sm:text-sm"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={nextMonth}
                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] sm:p-2"
                    aria-label="Next month"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div
                role="group"
                aria-label="Calendar schedule status colors"
                className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2.5"
              >
                <span className="mr-1 text-sm font-semibold text-[var(--color-text-secondary)]">
                  Legends
                </span>
                {calendarLegendStatuses.map((status) => (
                  <span
                    key={status}
                    className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold ${getMaintenanceStatusClasses(status)}`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: maintenanceStatusColors[status] }}
                    />
                    {maintenanceStatusLabels[status]}
                  </span>
                ))}
              </div>
              <div className="mb-1 grid grid-cols-7 gap-1 rounded-lg bg-[#070b45] px-1 py-2 text-center text-[11px] font-bold uppercase tracking-wide text-white sm:gap-2">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                  (day) => (
                    <div key={day}>
                      {day}
                    </div>
                  ),
                )}
              </div>
              {schedulesLoading ? (
                <div role="status" aria-label="Loading maintenance calendar" className="grid grid-cols-7 gap-1 sm:gap-2">
                  {Array.from({ length: 35 }, (_, index) => (
                    <div key={index} aria-hidden="true" className="min-h-16 animate-pulse rounded-lg border border-[#dde4ef] bg-white sm:min-h-20 lg:min-h-32" />
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {calendarCells.map((cell, idx) => {
                  const schedulesForDay = filteredTasks.filter(
                    (task) =>
                      Boolean(cell.dateStr) && getCalendarDate(task).date === cell.dateStr,
                  );
                  const isToday = Boolean(cell.dateStr) && cell.dateStr === formatLocalDate(today);
                  const isSelected = cell.dateStr === selectedCalendarDate;
                  const visibleSchedules = schedulesForDay.slice(0, 2);
                  const hiddenScheduleCount = schedulesForDay.length - visibleSchedules.length;
                  const dateLabel = cell.dateStr
                    ? new Date(`${cell.dateStr}T00:00:00`).toLocaleDateString(
                        "en-PH",
                        {
                          weekday: "long",
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                        },
                      )
                    : "";

                  return (
                    <div
                      key={cell.dateStr ?? `blank-${idx}`}
                      onClick={(event) => {
                        if (!cell.dateStr || (event.target as HTMLElement).closest("button")) return;
                        handleCalendarDateSelection(cell.dateStr);
                      }}
                      className={`relative min-h-16 rounded-lg border p-1 sm:min-h-20 sm:p-1.5 lg:min-h-32 lg:p-2 ${
                        cell.day
                          ? `${calendarCreatePromptDate === cell.dateStr ? "z-20" : "z-0"} cursor-pointer bg-white transition-colors hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] ${isSelected ? "border-[var(--color-brand-primary)] ring-1 ring-[var(--color-brand-primary)]/30" : isToday ? "border-[#070b45]" : "border-[#dde4ef]"}`
                          : "bg-transparent border-transparent"
                      }`}
                    >
                      {cell.day && (
                        <>
                          <div className="mb-1 flex items-center justify-between">
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`${dateLabel}, ${schedulesForDay.length} due ${
                                schedulesForDay.length === 1 ? "schedule" : "schedules"
                              }`}
                              onClick={() =>
                                cell.dateStr &&
                                handleCalendarDateSelection(cell.dateStr)
                              }
                              className={`flex h-8 min-w-8 items-center justify-center rounded-full px-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] sm:h-9 sm:min-w-9 ${
                                isSelected
                                  ? "bg-[var(--color-brand-primary)] text-white"
                                  : isToday
                                    ? "bg-[#070b45] text-white"
                                    : "text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"
                              }`}
                            >
                              {cell.day}
                            </button>
                            {schedulesForDay.length > 0 ? (
                              <span className="rounded-full bg-[#eef2ff] px-1.5 py-0.5 text-[10px] font-bold text-[#070b45] sm:px-2">
                                {schedulesForDay.length}
                              </span>
                            ) : null}
                          </div>
                          <div className="hidden space-y-1 text-xs lg:block">
                            {visibleSchedules.map((task) => {
                              const calendarDate = getCalendarDate(task);
                              const dateKind = calendarDate.isLastEstimate
                                ? "last estimate"
                                : calendarDate.isEstimate
                                  ? "estimate"
                                  : "due";
                              return (
                                <button
                                  type="button"
                                  key={task.id}
                                  aria-label={`${task.title}, ${getVehiclePlateNumber(task.vehicleId)}, ${dateKind} ${dateLabel}, ${maintenanceStatusLabels[task.status]}`}
                                  onClick={() => openScheduleDetails([task])}
                                  className={`block w-full rounded-md px-2 py-1.5 text-left transition hover:brightness-105 ${getTaskStyle(task.status)}`}
                                >
                                  <span className="block truncate text-[11px] font-bold">
                                    {task.title}
                                  </span>
                                  <span className="block truncate text-[11px] opacity-80">
                                    {getVehiclePlateNumber(task.vehicleId)} ·{" "}
                                    {task.workOrderNumber ?? "No work order"}
                                  </span>
                                  {calendarDate.isEstimate ? (
                                    <span className="mt-1 inline-flex rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-text-primary)]">
                                      {calendarDate.isLastEstimate ? "Last estimate" : "Estimate"}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })}
                            {hiddenScheduleCount > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openScheduleDetails(
                                    schedulesForDay.slice(visibleSchedules.length),
                                  )
                                }
                                aria-label={`Show ${hiddenScheduleCount} more due ${
                                  hiddenScheduleCount === 1
                                    ? "schedule"
                                    : "schedules"
                                } for ${dateLabel}`}
                                className="min-h-9 w-full rounded-md bg-[#f1f5f9] px-2 py-1 text-left text-[11px] font-bold text-[#475569] hover:bg-[#e2e8f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]"
                              >
                                +{hiddenScheduleCount} more
                              </button>
                            ) : null}
                          </div>
                          {calendarCreatePromptDate === cell.dateStr && (
                            <div
                              ref={calendarCreatePromptRef}
                              role="dialog"
                              aria-label={`Schedules for ${dateLabel}`}
                              className={`absolute top-full z-30 mt-2 w-64 max-w-[calc(100vw-3rem)] rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 text-left shadow-xl ${idx % 7 >= 3 ? "right-0" : "left-0"}`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                                    {schedulesForDay.length ? "Schedules on this date" : "No schedules on this date"}
                                  </p>
                                  <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{dateLabel}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setCalendarCreatePromptDate(null)}
                                  className="rounded-md px-2 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"
                                  aria-label="Close schedule suggestion"
                                >
                                  Close
                                </button>
                              </div>
                              {schedulesForDay.length > 0 && (
                                <ul className="mt-3 max-h-40 divide-y divide-[var(--color-divider)] overflow-y-auto rounded-lg border border-[var(--color-border)]">
                                  {schedulesForDay.map((task) => {
                                    const calendarDate = getCalendarDate(task);
                                    return (
                                      <li key={task.id}>
                                        <button
                                          type="button"
                                          onClick={() => openScheduleDetails([task])}
                                          className="w-full px-3 py-2 text-left hover:bg-[var(--color-card-bg-hover)]"
                                        >
                                          <span className="block truncate text-sm font-semibold text-[var(--color-text-primary)]">{task.title}</span>
                                          <span className="mt-0.5 block truncate text-xs text-[var(--color-text-secondary)]">
                                            {getVehiclePlateNumber(task.vehicleId)} · {task.workOrderNumber ?? "No work order"}
                                          </span>
                                          {calendarDate.isEstimate ? (
                                            <span className="mt-1 inline-flex rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                              {calendarDate.isLastEstimate ? "Last estimate" : "Estimate"}
                                            </span>
                                          ) : null}
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                              {calendarCreatePromptDate < philippineToday() ? (
                                <p className="mt-3 text-sm text-[var(--color-text-secondary)]">Past dates are available for review. New schedules must start today or later.</p>
                              ) : (
                                <>
                                  <p className="mt-3 text-sm text-[var(--color-text-secondary)]">
                                    {schedulesForDay.length
                                      ? "Add another maintenance schedule for this date."
                                      : "Would you like to plan maintenance for this date?"}
                                  </p>
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    className="mt-3 inline-flex w-full items-center justify-center gap-2"
                                    onClick={() => {
                                      setInitialScheduleDueDate(calendarCreatePromptDate);
                                      setEditingTask(null);
                                      setCalendarCreatePromptDate(null);
                                      setIsModalOpen(true);
                                    }}
                                  >
                                    <Plus className="h-4 w-4" aria-hidden="true" />
                                    Create Schedule
                                  </Button>
                                </>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </Card>
          )}
        </section>
      </div>
      <Modal
        isOpen={selectedSchedules.length > 0}
        title={
          selectedSchedules.length > 1
            ? `Maintenance Schedules (${selectedSchedules.length})`
            : "Maintenance Schedule Details"
        }
        size="lg"
        className="flex !max-h-[calc(100dvh-5rem)] !max-w-5xl flex-col overflow-hidden"
        overlayClassName="!top-16 !h-[calc(100dvh-4rem)]"
        onClose={closeScheduleDetails}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            {selectedSchedules.length > 1 ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={selectedSchedulePage === 0}
                  onClick={() =>
                    setSelectedSchedulePage((page) => Math.max(0, page - 1))
                  }
                >
                  Previous
                </Button>
                <span className="text-sm text-[var(--color-text-secondary)]">
                  {selectedSchedulePage + 1} of {selectedSchedules.length}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    selectedSchedulePage >= selectedSchedules.length - 1
                  }
                  onClick={() =>
                    setSelectedSchedulePage((page) =>
                      Math.min(selectedSchedules.length - 1, page + 1),
                    )
                  }
                >
                  Next
                </Button>
              </div>
            ) : (
              <span />
            )}
            <Button
              variant="secondary"
              onClick={closeScheduleDetails}
            >
              Close
            </Button>
          </div>
        }
      >
        {selectedSchedule && (
            <section
              className="overflow-hidden"
            >
              <header className="flex flex-col gap-4 border-b border-[var(--color-divider)] pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="break-words text-2xl font-bold text-[var(--color-text-primary)]">
                    {selectedSchedule.workOrderNumber || "Work Order"}
                  </h3>
                  <p className="mt-1 break-words text-sm text-[var(--color-text-secondary)]">{selectedSchedule.title}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <MaintenanceStatusBadge status={selectedSchedule.status} />
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${selectedSchedule.priority === MaintenancePriority.HIGH ? "bg-rose-100 text-rose-800" : selectedSchedule.priority === MaintenancePriority.LOW ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                      {maintenancePriorityLabels[selectedSchedule.priority ?? MaintenancePriority.MEDIUM]} priority
                    </span>
                  </div>
                  {odometerOverdueBy != null && (
                    <p className="mt-3 max-w-2xl text-sm text-[var(--color-text-secondary)]">
                      Overdue by odometer: the current reading is {odometerOverdueBy.toLocaleString("en-PH")} km past the {selectedSchedule.dueOdometer?.toLocaleString("en-PH")} km service target.
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canSchedule && !isInProgressScheduleLocked(selectedSchedule) ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        openFullScheduleEdit(selectedSchedule);
                      }}
                    >
                      <Edit2 size={14} aria-hidden="true" />
                      Edit
                    </Button>
                  ) : null}
                </div>
              </header>

              <div className="space-y-3">
                {scheduleDetailGroups.map((group) => group.details.length > 0 && (
                  <DetailSection key={group.title} title={group.title} description={group.description} headingLevel={3} className="!p-4">
                    <DetailGrid className="mt-3">
                      {group.details.map((detail) => (
                        <DetailField
                          key={detail.label}
                          label={detail.label}
                          value={detail.label === "Account Type" ? (
                            <span className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg-hover)] px-3 py-1.5 text-sm font-semibold text-[var(--color-text-primary)]">{detail.value}</span>
                          ) : detail.value}
                          valueClassName={detail.label === "Due Date" || detail.label === "Estimated Due Date" || detail.label === "Due Odometer" ? "text-[var(--color-brand-primary)]" : ""}
                        />
                      ))}
                    </DetailGrid>
                  </DetailSection>
                ))}

                {selectedSchedule.repairReferral && (
                  <DetailSection
                    title="Repair Referral"
                    description="VRMS repair progress is tracked separately from this schedule status and the vehicle status."
                    headingLevel={3}
                    className="!p-4"
                  >
                    <DetailGrid className="mt-3">
                      <DetailField
                        label="Referral Status"
                        value={getRepairReferralLabel(selectedSchedule)}
                      />
                      <DetailField
                        label="Repair Ticket"
                        value={selectedSchedule.repairReferral.repairTicketNumber ?? "Not assigned"}
                      />
                      <DetailField
                        label="Repair Status"
                        value={selectedSchedule.repairReferral.repairStatus ?? "Not reported"}
                      />
                      <DetailField
                        label="Outside Shop"
                        value={selectedSchedule.repairReferral.outsideShopName ?? "Not reported"}
                      />
                    </DetailGrid>
                  </DetailSection>
                )}

                {canEditPriority && selectedSchedule.status !== MaintenanceStatus.COMPLETED && selectedSchedule.status !== MaintenanceStatus.CANCELLED && (
                  <section aria-labelledby="schedule-detail-priority-title" className="flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg-hover)] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 id="schedule-detail-priority-title" className="text-sm font-semibold text-[var(--color-text-primary)]">Schedule priority</h4>
                      <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Used to help prioritize the maintenance queue.</p>
                    </div>
                    <select
                      id="schedule-detail-priority"
                      aria-labelledby="schedule-detail-priority-title"
                      value={selectedSchedule.priority ?? MaintenancePriority.MEDIUM}
                      disabled={savingPriorityId === selectedSchedule.id}
                      onChange={(event) => void handlePriorityChange(selectedSchedule, event.target.value as MaintenancePriority)}
                      className="w-full max-w-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] disabled:opacity-60"
                    >
                      {Object.values(MaintenancePriority).map((priority) => (
                        <option key={priority} value={priority}>{maintenancePriorityLabels[priority]}</option>
                      ))}
                    </select>
                  </section>
                )}

            {Boolean(selectedSchedule.cancellations?.length) && (
              <details className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]">
                  <span>
                    <span className="block text-sm font-semibold text-[var(--color-text-primary)]">Cancellation history</span>
                    <span className="mt-0.5 block text-xs text-[var(--color-text-secondary)]">Requests and Admin decisions recorded for this schedule.</span>
                  </span>
                  <span className="rounded-full bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">{selectedSchedule.cancellations?.length} records</span>
                </summary>
                <div className="space-y-3 border-t border-[var(--color-divider)] p-3">
                  {selectedSchedule.cancellations?.map((entry) => (
                    <article key={entry.id} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h5 className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {entry.reviewStatus === "PENDING"
                            ? "Cancellation request"
                            : entry.reviewStatus === "LEGACY" || !entry.reviewedByName
                              ? "Legacy cancellation"
                              : "Reviewed cancellation request"}
                        </h5>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${entry.reviewStatus === "PENDING" ? "bg-amber-500/10 text-amber-800" : entry.reviewStatus === "APPROVED" ? "bg-emerald-500/10 text-emerald-800" : entry.reviewStatus === "REJECTED" ? "bg-rose-500/10 text-rose-800" : "bg-[var(--color-card-bg-hover)] text-[var(--color-text-secondary)]"}`}>
                          {entry.reviewStatus === "LEGACY" ? "No review recorded" : entry.reviewStatus}
                        </span>
                      </div>
                      <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--color-text-primary)]">{entry.reason}</p>
                      <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                        Requested by {entry.actorName} · {new Date(entry.createdAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}
                      </p>
                      {entry.reviewedByName && (
                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                          {entry.reviewStatus === "APPROVED" ? "Approved" : "Rejected"} by {entry.reviewedByName}
                          {entry.reviewedAt ? ` · ${new Date(entry.reviewedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}` : ""}
                        </p>
                      )}
                      {entry.reviewReason && <p className="mt-2 border-t border-[var(--color-divider)] pt-2 text-sm text-[var(--color-text-secondary)]">Admin note: {entry.reviewReason}</p>}
                    </article>
                  ))}
                </div>
              </details>
            )}
            <details className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]">
                <span>
                  <span className="block text-sm font-semibold text-[var(--color-text-primary)]">Extension and reschedule history</span>
                  <span className="mt-0.5 block text-xs text-[var(--color-text-secondary)]">Request decisions and date changes are retained for audit.</span>
                </span>
                <span className="rounded-full bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                  {extensionHistoryLoading ? "Loading" : extensionHistory ? `${extensionHistory.requests.length + extensionHistory.rescheduleEvents.length} records` : "History"}
                </span>
              </summary>
              <div className="space-y-3 border-t border-[var(--color-divider)] p-3">
              {extensionHistoryLoading && (
                <p role="status" className="text-sm text-[var(--color-text-secondary)]">
                  Loading schedule history…
                </p>
              )}
              {extensionHistoryError && (
                <p role="alert" className="text-sm text-red-700">
                  {extensionHistoryError}
                </p>
              )}
              {extensionHistory && (
                <>
                  {extensionHistory.requests.map((request) => (
                    <article
                      key={request.id}
                      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {request.reviewStatus === "PENDING"
                            ? "Extension requested"
                            : `Extension ${request.reviewStatus.toLowerCase()}`}
                        </p>
                        <span className="text-xs text-[var(--color-text-secondary)]">
                          {formatExtensionTimestamp(request.requestedAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                        Requested by {request.actorName} · Operations sets the date when approving
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-primary)]">
                        {request.reason}
                      </p>
                      {request.reviewedByName && (
                        <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                          Reviewed by {request.reviewedByName}
                          {request.reviewedAt
                            ? ` · ${formatExtensionTimestamp(request.reviewedAt)}`
                            : ""}
                        </p>
                      )}
                      {request.reviewReason && (
                        <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-primary)]">
                          Rejection reason: {request.reviewReason}
                        </p>
                      )}
                    </article>
                  ))}
                  {extensionHistory.rescheduleEvents.map((event, index) => (
                    <article
                      key={`${event.changedAt}-${event.source}-${index}`}
                      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3"
                    >
                      <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                        {event.source === "EXTENSION_APPROVAL"
                          ? "Extension date change"
                          : "Manual schedule date change"}
                      </p>
                      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                        Changed by {event.actorName} · {formatExtensionTimestamp(event.changedAt)}
                      </p>
                      <p className="mt-1 text-sm text-[var(--color-text-primary)]">
                        Due date: {event.previousTargetDueDate ?? "Not recorded"} → {event.newTargetDueDate ?? "Not recorded"}
                      </p>
                      {(event.previousStartDate || event.newStartDate) && (
                        <p className="mt-1 text-sm text-[var(--color-text-primary)]">
                          Start date: {event.previousStartDate ?? "Not recorded"} → {event.newStartDate ?? "Not recorded"}
                        </p>
                      )}
                    </article>
                  ))}
                  {extensionHistory.requests.length === 0 &&
                    extensionHistory.rescheduleEvents.length === 0 && (
                      <p role="status" className="text-sm text-[var(--color-text-secondary)]">
                        No extension or reschedule history recorded.
                      </p>
                    )}
                </>
              )}
              </div>
            </details>
            {selectedSchedule.notes && (
              <details className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
                <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-brand-primary)]">Schedule notes</summary>
                <p className="whitespace-pre-wrap border-t border-[var(--color-divider)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">{selectedSchedule.notes}</p>
              </details>
            )}
              </div>
            </section>
        )}
      </Modal>

      <CreateSchedule
        isOpen={canSchedule && isModalOpen}
        editingTask={editingTask ?? undefined}
        initialDueDate={initialScheduleDueDate}
        existingSchedules={tasks}
        onClose={() => {
          setIsModalOpen(false);
          setEditingTask(null);
          setInitialScheduleDueDate(undefined);
        }}
        onSaved={async (task) => {
          // Update immediately, then refresh the entire collection so schedules
          // on every pagination page receive server-calculated status changes.
          setTasks((current) =>
            current.some((existingTask) => existingTask.id === task.id)
              ? current.map((existingTask) =>
                  existingTask.id === task.id
                    ? { ...existingTask, ...task }
                    : existingTask,
                )
              : [task, ...current],
          );

          try {
            await loadMaintenanceSchedules();
          } catch (error) {
            console.error("Failed to refresh maintenance schedules", error);
          }
          refreshMaintenancePredictions();
          setIsModalOpen(false);
          setEditingTask(null);
          setInitialScheduleDueDate(undefined);
        }}
      />

      <ConfirmationModal
        isOpen={Boolean(pendingAction)}
        busy={actionSaving}
        confirmDisabled={
          (pendingAction?.action === "request-cancel" || pendingAction?.action === "reject-cancel") &&
          !cancellationReason.trim()
        }
        variant="danger"
        message={
          pendingAction ? (
            <>
              {pendingAction.action === "request-cancel"
                ? "Request cancellation for this maintenance schedule?"
                : pendingAction.action === "activate"
                  ? "Activate this maintenance schedule?"
                  : pendingAction.action === "approve-cancel"
                    ? "Approve this cancellation request?"
                    : pendingAction.action === "reject-cancel"
                      ? "Reject this cancellation request?"
                      : "Review this cancellation request?"}
              <span className="mt-2 block font-normal">
                {pendingAction.action === "request-cancel"
                  ? "The schedule remains active and unchanged until an Admin approves the request. The reason and decision will be retained in its history."
                  : pendingAction.action === "activate"
                    ? "It will return to active scheduling and its status will be recalculated from the schedule trigger."
                    : pendingAction.action === "approve-cancel"
                      ? "The schedule will then be marked CANCELLED and retained in Maintenance History."
                      : "The schedule will remain active. A reason for rejection will be recorded."}
              </span>
              <span className="mt-2 block font-bold">
                {pendingAction.task.title} - {pendingAction.task.vehicleId}
              </span>
              {(pendingAction.action === "request-cancel" || pendingAction.action === "reject-cancel") && (
                <label className="mt-4 block text-left text-sm">
                  {pendingAction.action === "request-cancel" ? "Cancellation request reason" : "Rejection reason"} <span className="text-[var(--color-brand-danger)]">*</span>
                  <textarea required maxLength={2000} value={cancellationReason}
                    disabled={actionSaving} onChange={(event) => setCancellationReason(event.target.value)}
                    className="mt-2 block w-full rounded border border-gray-300 p-2" rows={3} />
                </label>
              )}
              {actionError && <p role="alert" className="mt-3 text-sm text-red-700">{actionError}</p>}
            </>
          ) : (
            ""
          )
        }
        confirmLabel={
          pendingAction?.action === "request-cancel"
            ? "Send Cancellation Request"
            : pendingAction?.action === "activate"
              ? "Activate Schedule"
              : pendingAction?.action === "approve-cancel"
                ? "Approve and Cancel"
                : pendingAction?.action === "reject-cancel"
                  ? "Reject Request"
                  : "Confirm"
        }
        onConfirm={confirmScheduleAction}
        onCancel={() => setPendingAction(null)}
      />
      <ConfirmationModal
        isOpen={pendingExtensionReview !== null}
        busy={Boolean(pendingExtensionReview && extensionReviewingId === pendingExtensionReview.request.id)}
        title={pendingExtensionReview?.decision === "APPROVE" ? "Approve schedule extension?" : "Reject schedule extension?"}
        variant={pendingExtensionReview?.decision === "REJECT" ? "danger" : "primary"}
        confirmDisabled={Boolean(
          pendingExtensionReview && (
            (pendingExtensionReview.decision === "REJECT" && !(extensionReviewReasons[pendingExtensionReview.request.id] ?? "").trim()) ||
            (pendingExtensionReview.decision === "APPROVE" && (!extensionNewDueDates[pendingExtensionReview.request.id] || extensionNewDueDates[pendingExtensionReview.request.id] <= (pendingExtensionReview.request.schedule.targetDueDate ?? "")))
          ),
        )}
        message={pendingExtensionReview ? (
          <div className="space-y-2 text-left">
            <p>
              {pendingExtensionReview.decision === "APPROVE"
                ? "Operations will set the schedule's new due date. This may postpone the next required maintenance."
                : "Rejecting keeps the current due date. The rejection reason will be recorded in the request history."}
            </p>
            <p className="font-semibold">
              {pendingExtensionReview.request.schedule.workOrderNumber ?? pendingExtensionReview.request.schedule.title}
              {" · "}{getVehiclePlateNumber(pendingExtensionReview.request.schedule.vehicleId)}
            </p>
            <p>Current due date: {formatExtensionDate(pendingExtensionReview.request.schedule.targetDueDate)}</p>
            {pendingExtensionReview.decision === "APPROVE" && <p>New due date: {formatExtensionDate(extensionNewDueDates[pendingExtensionReview.request.id] ?? null)}</p>}
            {pendingExtensionReview.decision === "REJECT" && (
              <p>Reason: {extensionReviewReasons[pendingExtensionReview.request.id]?.trim() || "Required"}</p>
            )}
            {extensionQueueError && <p role="alert" className="text-sm text-red-700">{extensionQueueError}</p>}
          </div>
        ) : ""}
        confirmLabel={pendingExtensionReview?.decision === "APPROVE" ? "Approve extension" : "Reject request"}
        onConfirm={() => {
          if (pendingExtensionReview) {
            void reviewExtension(pendingExtensionReview.request, pendingExtensionReview.decision);
          }
        }}
        onCancel={() => {
          if (!extensionReviewingId) setPendingExtensionReview(null);
        }}
      />
    </div>
  );
};

export default MaintenanceSchedulingCombined;
