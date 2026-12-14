import { useState, useEffect, useCallback, useRef, type ChangeEvent, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronDown, Eye, FileSpreadsheet, Gauge, Plus, Settings2, Truck } from "lucide-react";
import {
  getVehicleRecords,
  createVehicleRecord,
  updateVehicleRecord,
  updateVehicleOdometerRecord,
  bulkUpdateVehicleOdometerRecords,
  getPendingVrmsOdometerReviews,
  confirmVrmsOdometerReview,
  dismissVrmsOdometerReview,
  getPendingVrmsRetirementRequests,
  getPendingVrmsVehicleRegisterRequests,
  decideVrmsRetirementRequest,
  deleteVehicleRecord,
  previewVehicleImport,
  saveVehicleImport,
  previewOdometerImport,
  saveOdometerImport,
  getGarageRecords,
  getVehicleAuditHistory,
  getVehicleRepairHistory,
  getMaintenanceSchedules,
  getVehicleMaintenanceDefaults,
  updateVehicleMaintenanceDefaults,
  type VehicleRecord,
  type VehicleAuditEntry,
  type GarageFullRecord,
  type VehicleImportRow,
  type OdometerImportRow,
  type VehicleMaintenanceDefaults,
  type PendingVrmsOdometerReview,
  type PendingVrmsRetirementRequest,
  type PendingVrmsVehicleRegisterRequest,
} from "../../lib/api/vmmsApi";
import type { MaintenanceTask } from "../../types/maintenance";
import {
  activeWorkOrderStatusLabel,
  isActiveWorkOrder,
} from "../../lib/utils/workOrderQueue";
import {
  appendRepairHistoryPage,
  getCurrentRepairHistory,
  type VehicleRepairHistoryState,
} from "./repairHistoryState";
import BmsTripOdometerReview from "./BmsTripOdometerReview";
import { buildRecordLifecycleActions } from "../../lib/utils/recordLifecycleActions";
import {
  DataTable,
  ConfirmationModal,
  SearchInput,
  StatusBadge,
  ActionMenu,
  ToastNotification,
  Pagination,
  FormSelect,
  FilterDropdown,
  FilterSelect,
  TableToolbar,
  countActiveFilterGroups,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import { Modal, FormInput } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { useAuthStore } from "../../store/authStore";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { canManageVehicles, canSeeVmmsWebNavigation } from "../../lib/utils/permissions";
import { filterAndSortVehiclesByBranch, type VehicleSortMode } from "../../lib/utils/vehicleBranches";

type VehicleForm = {
  plateNumber: string;
  make: string;
  model: string;
  year: string;
  engineType: string;
  truckSizeCategory: string;
  dimensionLength: string;
  dimensionWidth: string;
  dimensionHeight: string;
  dimensionUnit: string;
  odometer: string;
  garageId: string;
};
type VehicleFormErrors = Partial<Record<keyof VehicleForm, string>>;

type VehicleStatusFilter =
  | "ALL"
  | VehicleRecord["status"]
  | "INACTIVE";
type VehicleStatusOption = Exclude<VehicleStatusFilter, "ALL">;

type VehicleDetailsSection = "overview" | "maintenance" | "workOrders" | "repairs" | "audit";

function loadReadVehicleAuditEntryIds(storageKey: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(value)
      ? new Set(value.filter((entryId): entryId is string => typeof entryId === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

const vehicleStatusFilters: Array<{
  value: VehicleStatusFilter;
  label: string;
  matches: (vehicle: VehicleRecord) => boolean;
}> = [
  { value: "ALL", label: "All vehicles", matches: () => true },
  { value: "AVAILABLE", label: "Available", matches: (vehicle) => vehicle.isActive && vehicle.status === "AVAILABLE" },
  { value: "IN_TRANSIT", label: "In transit", matches: (vehicle) => vehicle.isActive && vehicle.status === "IN_TRANSIT" },
  { value: "UNDER_MAINTENANCE", label: "Under maintenance", matches: (vehicle) => vehicle.isActive && vehicle.status === "UNDER_MAINTENANCE" },
  { value: "UNDER_REPAIR", label: "Under repair", matches: (vehicle) => vehicle.isActive && vehicle.status === "UNDER_REPAIR" },
  { value: "INACTIVE", label: "Inactive vehicles", matches: (vehicle) => !vehicle.isActive },
];

const emptyForm = (): VehicleForm => ({
  plateNumber: "",
  make: "",
  model: "",
  year: "",
  engineType: "",
  truckSizeCategory: "",
  dimensionLength: "",
  dimensionWidth: "",
  dimensionHeight: "",
  dimensionUnit: "FT",
  odometer: "",
  garageId: "",
});

const feetAndInchesPattern = /^(\d+(?:\.\d+)?)\s*['′]\s*(\d+(?:\.\d+)?)\s*(?:"|″)?$/;
const numericDimensionPattern = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

function parseVehicleDimensions(value: string): Pick<VehicleForm, "dimensionLength" | "dimensionWidth" | "dimensionHeight" | "dimensionUnit"> {
  const unitAliases: Record<string, string> = {
    ft: "FT", feet: "FT", m: "M", cm: "CM", in: "IN", inch: "IN", inches: "IN",
  };
  const parts = value.trim().replace(/\.$/, "").split(/[x×]/i).map((part) => part.trim());
  if (parts.length !== 3) return { dimensionLength: "", dimensionWidth: "", dimensionHeight: "", dimensionUnit: "FT" };

  const trailingUnit = parts[2].match(/\s+(ft|feet|m|cm|in|inch|inches)$/i)?.[1];
  const commonUnit = trailingUnit ? unitAliases[trailingUnit.toLowerCase()] : undefined;
  const parsed = parts.map((part) => {
    if (feetAndInchesPattern.test(part)) return { value: part, unit: "FT" };
    const explicitUnit = part.match(/\s+(ft|feet|m|cm|in|inch|inches)$/i)?.[1];
    const unit = explicitUnit ? unitAliases[explicitUnit.toLowerCase()] : commonUnit;
    return {
      value: explicitUnit ? part.replace(/\s+(ft|feet|m|cm|in|inch|inches)$/i, "").trim() : part,
      unit,
    };
  });
  const dimensionUnit = parsed[0].unit;
  if (!dimensionUnit || parsed.some((part) => part.unit !== dimensionUnit)) {
    return { dimensionLength: "", dimensionWidth: "", dimensionHeight: "", dimensionUnit: "FT" };
  }

  return {
    dimensionLength: parsed[0].value,
    dimensionWidth: parsed[1].value,
    dimensionHeight: parsed[2].value,
    dimensionUnit,
  };
}

function isPositiveDimension(value: string, unit: string): boolean {
  const feetAndInches = value.trim().match(feetAndInchesPattern);
  if (feetAndInches) {
    const feet = Number(feetAndInches[1]);
    const inches = Number(feetAndInches[2]);
    return unit === "FT" && inches < 12 && (feet > 0 || inches > 0);
  }
  return numericDimensionPattern.test(value.trim()) && Number(value) > 0;
}

function serializeVehicleDimensions(form: VehicleForm): string | null {
  if (![form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim())) return null;
  const withUnit = (value: string) =>
    feetAndInchesPattern.test(value.trim())
      ? value.trim()
      : `${value.trim()} ${form.dimensionUnit}`;
  return `${withUnit(form.dimensionLength)} x ${withUnit(form.dimensionWidth)} x ${withUnit(form.dimensionHeight)}`;
}

const vehicleYearOptions = Array.from(
  { length: new Date().getFullYear() + 1 - 1950 + 1 },
  (_, index) => new Date().getFullYear() + 1 - index,
);

const formatRepairDate = (value: string | null): string => {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const keepsVehicleUnderMaintenance = (task: MaintenanceTask) => {
  return isActiveWorkOrder(task);
};

export default function Vehicles() {
  const location = useLocation();
  const navigate = useNavigate();
  const currentUser = useAuthStore((state) => state.currentUser);
  const canManage = canManageVehicles(currentUser);
  const isOperations = currentUser?.role === "OPERATIONS";
  const canViewAudit = canSeeVmmsWebNavigation(currentUser);
  const auditReadStorageKey = `vmms:vehicle-audit-read:${currentUser?.id ?? currentUser?.email ?? "guest"}`;
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [garages, setGarages] = useState<GarageFullRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [vehicleRecordsStale, setVehicleRecordsStale] = useState(false);
  const [garageFiltersStale, setGarageFiltersStale] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const loadSequenceRef = useRef(0);
  const retryInFlightRef = useRef(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [garageFilter, setGarageFilter] = useState("all");
  const [selectedVehicleStatuses, setSelectedVehicleStatuses] = useState<VehicleStatusOption[]>([]);
  const [vehicleSort, setVehicleSort] = useState<VehicleSortMode>("RECENT");
  const [showFilters, setShowFilters] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [vehicleSaveConfirmMode, setVehicleSaveConfirmMode] = useState<"create" | "edit" | null>(null);
  const [initialEditForm, setInitialEditForm] = useState<ReturnType<typeof emptyForm> | null>(null);
  const [vehicleDetails, setVehicleDetails] = useState<VehicleRecord | null>(null);
  const [vehicleDetailsSection, setVehicleDetailsSection] = useState<VehicleDetailsSection>("overview");
  const vehicleDetailsNavRef = useRef<HTMLDivElement>(null);
  const [canSlideDetailsLeft, setCanSlideDetailsLeft] = useState(false);
  const [canSlideDetailsRight, setCanSlideDetailsRight] = useState(false);
  const [showAllVehicleAuditEntries, setShowAllVehicleAuditEntries] = useState(false);
  const [vehicleDetailsDefaults, setVehicleDetailsDefaults] = useState<VehicleMaintenanceDefaults | null>(null);
  const [vehicleDetailsDefaultsLoading, setVehicleDetailsDefaultsLoading] = useState(false);
  const [vehicleDetailsDefaultsError, setVehicleDetailsDefaultsError] = useState(false);
  const [auditEntries, setAuditEntries] = useState<VehicleAuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState(false);
  const [readVehicleAuditEntryIds, setReadVehicleAuditEntryIds] = useState<Set<string>>(
    () => loadReadVehicleAuditEntryIds(auditReadStorageKey),
  );
  const readVehicleAuditEntryIdsRef = useRef(readVehicleAuditEntryIds);
  const vehicleAuditScrollRef = useRef<HTMLDivElement>(null);
  const vehicleAuditListRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const storedIds = loadReadVehicleAuditEntryIds(auditReadStorageKey);
    readVehicleAuditEntryIdsRef.current = storedIds;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadVehicleAuditEntryIds(storedIds);
  }, [auditReadStorageKey]);
  const markAuditEntriesViewed = useCallback((vehicleId: string, entryIds: string[]) => {
    const nextIds = new Set(readVehicleAuditEntryIdsRef.current);
    let changed = false;
    for (const entryId of entryIds) {
      const readId = `${vehicleId}:${entryId}`;
      if (nextIds.has(readId)) continue;
      nextIds.add(readId);
      changed = true;
    }
    if (!changed) return;

    readVehicleAuditEntryIdsRef.current = nextIds;
    setReadVehicleAuditEntryIds(nextIds);
    try {
      window.localStorage.setItem(auditReadStorageKey, JSON.stringify([...nextIds]));
    } catch {
      // Keep the read indicator responsive when browser storage is unavailable.
    }
  }, [auditReadStorageKey]);
  const [repairHistoryState, setRepairHistoryState] =
    useState<VehicleRepairHistoryState | null>(null);
  const repairHistoryRequestId = useRef(0);
  const [maintenanceWorkOrders, setMaintenanceWorkOrders] = useState<MaintenanceTask[]>([]);
  const [maintenanceWorkOrdersLoading, setMaintenanceWorkOrdersLoading] = useState(false);
  const [maintenanceWorkOrdersError, setMaintenanceWorkOrdersError] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [odometerVehicle, setOdometerVehicle] = useState<VehicleRecord | null>(null);
  const [odometerInput, setOdometerInput] = useState("");
  const [odometerError, setOdometerError] = useState("");
  const [odometerSaving, setOdometerSaving] = useState(false);
  const [odometerConfirmOpen, setOdometerConfirmOpen] = useState(false);
  const [pendingOdometerReviews, setPendingOdometerReviews] = useState<
    PendingVrmsOdometerReview[]
  >([]);
  const [pendingOdometerReviewCursor, setPendingOdometerReviewCursor] =
    useState<string | null>(null);
  const [pendingOdometerReviewsLoading, setPendingOdometerReviewsLoading] =
    useState(false);
  const [
    pendingOdometerReviewsLoadingMore,
    setPendingOdometerReviewsLoadingMore,
  ] = useState(false);
  const [pendingOdometerReviewsError, setPendingOdometerReviewsError] =
    useState(false);
  const [pendingOdometerReviewsFailedCursor, setPendingOdometerReviewsFailedCursor] =
    useState<string | null>(null);
  const [pendingRetirementRequests, setPendingRetirementRequests] = useState<
    PendingVrmsRetirementRequest[]
  >([]);
  const [pendingRetirementRequestCursor, setPendingRetirementRequestCursor] =
    useState<string | null>(null);
  const [pendingRetirementRequestsLoading, setPendingRetirementRequestsLoading] =
    useState(false);
  const [
    pendingRetirementRequestsLoadingMore,
    setPendingRetirementRequestsLoadingMore,
  ] = useState(false);
  const [pendingRetirementRequestsError, setPendingRetirementRequestsError] =
    useState("");
  const [pendingRetirementRequestsFailedCursor, setPendingRetirementRequestsFailedCursor] =
    useState<string | null>(null);
  const [retirementDecision, setRetirementDecision] = useState<{
    request: PendingVrmsRetirementRequest;
    decision: "APPROVED" | "DECLINED";
  } | null>(null);
  const [retirementDecisionReason, setRetirementDecisionReason] = useState("");
  const [retirementDecisionError, setRetirementDecisionError] = useState("");
  const [retirementSavingRequestId, setRetirementSavingRequestId] = useState<
    string | null
  >(null);
  const [pendingVehicleRegisterRequests, setPendingVehicleRegisterRequests] =
    useState<PendingVrmsVehicleRegisterRequest[]>([]);
  const [vehicleRegisterRequestsLoading, setVehicleRegisterRequestsLoading] =
    useState(false);
  const [vehicleRegisterRequestsError, setVehicleRegisterRequestsError] =
    useState('');
  const [registrationRequestsOpen, setRegistrationRequestsOpen] = useState(false);
  const [retirementRequestsOpen, setRetirementRequestsOpen] = useState(false);
  const [odometerReviewsOpen, setOdometerReviewsOpen] = useState(false);
  const [requestsAndReviewsExpanded, setRequestsAndReviewsExpanded] = useState(false);
  useEffect(() => {
    const queue = new URLSearchParams(location.search).get("queue");
    if (!["registration-requests", "retirement-requests", "odometer-review"].includes(queue ?? "")) return;
    const target = queue === "odometer-review" ? "odometer-evidence" : "vehicle-requests";
    const timer = window.setTimeout(() => navigate(`/requests-reviews?queue=${target}`, { replace: true }), 0);
    return () => window.clearTimeout(timer);
  }, [location.search, navigate]);
  const [odometerReviewDecision, setOdometerReviewDecision] = useState<{
    review: PendingVrmsOdometerReview;
    decision: "CONFIRM" | "DISMISS";
  } | null>(null);
  const [odometerReviewSavingId, setOdometerReviewSavingId] = useState<
    string | null
  >(null);
  const [maintenanceDefaultsVehicle, setMaintenanceDefaultsVehicle] =
    useState<VehicleRecord | null>(null);
  const [maintenanceDefaults, setMaintenanceDefaults] =
    useState<VehicleMaintenanceDefaults | null>(null);
  const [baseIntervalKm, setBaseIntervalKm] = useState("");
  const [baseBufferDistanceKm, setBaseBufferDistanceKm] = useState("");
  const [categoryOverrideInputs, setCategoryOverrideInputs] = useState<
    Record<string, { intervalKm: string; bufferDistanceKm: string }>
  >({});
  const [maintenanceDefaultsLoading, setMaintenanceDefaultsLoading] =
    useState(false);
  const [maintenanceDefaultsSaving, setMaintenanceDefaultsSaving] =
    useState(false);
  const [maintenanceDefaultsError, setMaintenanceDefaultsError] = useState("");
  const [maintenanceDefaultsSaveConfirmOpen, setMaintenanceDefaultsSaveConfirmOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [vehicleFieldErrors, setVehicleFieldErrors] = useState<VehicleFormErrors>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importRows, setImportRows] = useState<VehicleImportRow[] | null>(null);
  const [vehicleImportConfirmOpen, setVehicleImportConfirmOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [odometerImportRows, setOdometerImportRows] = useState<OdometerImportRow[] | null>(null);
  const [odometerImportConfirmOpen, setOdometerImportConfirmOpen] = useState(false);
  const odometerImportInputRef = useRef<HTMLInputElement>(null);
  const [isManualBulkOdometerOpen, setIsManualBulkOdometerOpen] = useState(false);
  const [manualBulkOdometerRows, setManualBulkOdometerRows] = useState<Array<{
    vehicleId: string;
    plateNumber: string;
    makeModel: string;
    isActive: boolean;
    currentOdometer: number;
    newReading: string;
    status: "idle" | "ready" | "unchanged" | "invalid" | "updated" | "error";
    message?: string;
  }>>([]);
  const [manualBulkOdometerSaving, setManualBulkOdometerSaving] = useState(false);
  const [manualBulkSaveConfirmOpen, setManualBulkSaveConfirmOpen] = useState(false);
  const [manualBulkPreparedRows, setManualBulkPreparedRows] = useState<Array<{
    vehicleId: string;
    plateNumber: string;
    makeModel: string;
    isActive: boolean;
    currentOdometer: number;
    newReading: string;
    status: "idle" | "ready" | "unchanged" | "invalid" | "updated" | "error";
    message?: string;
  }>>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deletePlate, setDeletePlate] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [activeChangeTarget, setActiveChangeTarget] = useState<VehicleRecord | null>(null);
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [fleetToolsOpen, setFleetToolsOpen] = useState(false);
  const fleetToolsRef = useRef<HTMLDivElement>(null);
  const fleetToolsButtonRef = useRef<HTMLButtonElement>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(async (showLoading = true) => {
    const requestId = ++loadSequenceRef.current;
    if (showLoading) setLoading(true);
    try {
      const [vehicleResult, garageResult] = await Promise.allSettled([
        getVehicleRecords(),
        getGarageRecords(),
      ]);
      if (requestId !== loadSequenceRef.current) return;
      const errors: string[] = [];
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleRecordsStale(false);
      } else {
        setVehicleRecordsStale(true);
        errors.push("Vehicles could not be loaded.");
      }
      if (garageResult.status === "fulfilled") {
        setGarages(garageResult.value.filter((garage) => garage.isActive));
        setGarageFiltersStale(false);
      } else {
        setGarageFiltersStale(true);
        setGarageFilter("all");
        setPage(1);
        errors.push("Garage filters could not be loaded.");
      }
      setLoadError(errors.join(" "));
    } finally {
      if (showLoading && requestId === loadSequenceRef.current) setLoading(false);
    }
  }, []);

  const retryLoad = useCallback(() => {
    if (retryInFlightRef.current) return;
    retryInFlightRef.current = true;
    setRetrying(true);
    void load(false).finally(() => {
      retryInFlightRef.current = false;
      setRetrying(false);
    });
  }, [load]);

  const loadPendingOdometerReviews = useCallback(
    async (cursor?: string) => {
      if (!isOperations) return;
      const isLoadingMore = Boolean(cursor);
      if (isLoadingMore) {
        setPendingOdometerReviewsLoadingMore(true);
      } else {
        setPendingOdometerReviewsLoading(true);
      }
      setPendingOdometerReviewsError(false);
      setPendingOdometerReviewsFailedCursor(null);

      try {
        const page = await getPendingVrmsOdometerReviews(cursor);
        setPendingOdometerReviews((current) => {
          if (!isLoadingMore) return page.items;
          const currentIds = new Set(current.map((review) => review.id));
          return [
            ...current,
            ...page.items.filter((review) => !currentIds.has(review.id)),
          ];
        });
        setPendingOdometerReviewCursor(page.nextCursor);
        setPendingOdometerReviewsError(false);
        setPendingOdometerReviewsFailedCursor(null);
      } catch {
        setPendingOdometerReviewsError(true);
        setPendingOdometerReviewsFailedCursor(cursor ?? null);
      } finally {
        setPendingOdometerReviewsLoading(false);
        setPendingOdometerReviewsLoadingMore(false);
      }
    },
    [isOperations],
  );

  const loadPendingRetirementRequests = useCallback(
    async (cursor?: string) => {
      if (!isOperations) return;
      const isLoadingMore = Boolean(cursor);
      if (isLoadingMore) {
        setPendingRetirementRequestsLoadingMore(true);
      } else {
        setPendingRetirementRequestsLoading(true);
      }
      setPendingRetirementRequestsError("");
      setPendingRetirementRequestsFailedCursor(null);

      try {
        const page = await getPendingVrmsRetirementRequests(cursor);
        setPendingRetirementRequests((current) => {
          if (!isLoadingMore) return page.items;
          const currentIds = new Set(current.map((request) => request.requestId));
          return [
            ...current,
            ...page.items.filter((request) => !currentIds.has(request.requestId)),
          ];
        });
        setPendingRetirementRequestCursor(page.nextCursor);
        setPendingRetirementRequestsError("");
        setPendingRetirementRequestsFailedCursor(null);
      } catch (error) {
        setPendingRetirementRequestsError(
          error instanceof Error
            ? error.message
            : "Pending VRMS retirement requests could not be loaded.",
        );
        setPendingRetirementRequestsFailedCursor(cursor ?? null);
      } finally {
        setPendingRetirementRequestsLoading(false);
        setPendingRetirementRequestsLoadingMore(false);
      }
    },
    [isOperations],
  );

  const loadPendingVehicleRegisterRequests = useCallback(async () => {
    if (!isOperations) return;
    setVehicleRegisterRequestsLoading(true);
    setVehicleRegisterRequestsError('');
    try {
      setPendingVehicleRegisterRequests(await getPendingVrmsVehicleRegisterRequests());
    } catch (error) {
      setVehicleRegisterRequestsError(
        error instanceof Error ? error.message : 'Vehicle registration requests could not be loaded.',
      );
    } finally {
      setVehicleRegisterRequestsLoading(false);
    }
  }, [isOperations]);

  usePageRefresh(async () => {
    const requestId = ++loadSequenceRef.current;
    const [vehicleResult, garageResult] = await Promise.allSettled([
      getVehicleRecords(),
      getGarageRecords(),
    ]);
    return () => {
      if (requestId !== loadSequenceRef.current) return;
      const errors: string[] = [];
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleRecordsStale(false);
      } else {
        setVehicleRecordsStale(true);
        setOpenMenuId(null);
        errors.push("Vehicles could not be refreshed. Showing the last loaded list.");
      }
      if (garageResult.status === "fulfilled") {
        setGarages(garageResult.value.filter((garage) => garage.isActive));
        setGarageFiltersStale(false);
      } else {
        setGarageFiltersStale(true);
        setGarageFilter("all");
        setPage(1);
        errors.push("Garage filters could not be refreshed.");
      }
      setLoadError(errors.join(" "));

    };
  }, {
    ready: !loading,
    paused: Boolean(retrying || showModal || deleteId || saving || vehicleDetails || busyVehicleId || activeChangeTarget || odometerVehicle || maintenanceDefaultsVehicle || retirementDecision || odometerReviewDecision || manualBulkOdometerSaving || isManualBulkOdometerOpen || importing || importRows || odometerImportRows || registrationRequestsOpen || retirementRequestsOpen || odometerReviewsOpen || pendingOdometerReviewsLoading || pendingRetirementRequestsLoading || vehicleRegisterRequestsLoading),
  });

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadPendingVehicleRegisterRequests(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [loadPendingVehicleRegisterRequests]);

  const vehicleDetailsId = vehicleDetails?.id;
  const vehicleDetailsPlateNumber = vehicleDetails?.plateNumber;
  const currentRepairHistoryState = getCurrentRepairHistory(
    repairHistoryState,
    vehicleDetailsId,
  );
  const repairHistory = currentRepairHistoryState?.page ?? null;
  const repairHistoryLoading = Boolean(vehicleDetailsId) && !currentRepairHistoryState;
  const repairHistoryLoadingMore =
    currentRepairHistoryState?.loadingMore ?? false;
  const repairHistoryError = currentRepairHistoryState?.error ?? false;

  const openVehicleDetails = (vehicle: VehicleRecord) => {
    repairHistoryRequestId.current += 1;
    setRepairHistoryState(null);
    setAuditEntries([]);
    setAuditError(false);
    setShowAllVehicleAuditEntries(false);
    setVehicleDetailsSection("overview");
    setVehicleDetailsDefaults(null);
    setMaintenanceWorkOrders([]);
    setMaintenanceWorkOrdersLoading(true);
    setMaintenanceWorkOrdersError(false);
    setVehicleDetails(vehicle);
  };

  const closeVehicleDetails = () => {
    repairHistoryRequestId.current += 1;
    setRepairHistoryState(null);
    setVehicleDetails(null);
    setVehicleDetailsDefaults(null);
    setMaintenanceWorkOrders([]);
    setMaintenanceWorkOrdersLoading(false);
    setMaintenanceWorkOrdersError(false);
  };

  const activeMaintenanceWorkOrders = maintenanceWorkOrders.filter(keepsVehicleUnderMaintenance);
  const hasUnknownMaintenanceReturn = activeMaintenanceWorkOrders.some(
    (schedule) => !schedule.expectedReturnDate,
  );
  const knownMaintenanceReturns = activeMaintenanceWorkOrders
    .map((schedule) => schedule.expectedReturnDate)
    .filter((date): date is string => Boolean(date));
  const latestMaintenanceReturn = hasUnknownMaintenanceReturn || knownMaintenanceReturns.length !== activeMaintenanceWorkOrders.length
    ? null
    : knownMaintenanceReturns.sort((a, b) => b.localeCompare(a))[0] ?? null;
  const returnWorkOrders = latestMaintenanceReturn
    ? activeMaintenanceWorkOrders.filter((schedule) => schedule.expectedReturnDate === latestMaintenanceReturn)
    : activeMaintenanceWorkOrders;
  const vehicleDetailsStatus =
    vehicleDetails?.status === "AVAILABLE" && activeMaintenanceWorkOrders.length > 0
      ? "UNDER_MAINTENANCE"
      : vehicleDetails?.status;
  const queuedMaintenanceWorkOrders = maintenanceWorkOrders
    .filter((schedule) =>
      ["PENDING", "DUE", "OVERDUE"].includes(schedule.status) &&
      !keepsVehicleUnderMaintenance(schedule),
    )
    .sort((a, b) => {
      const urgency = { OVERDUE: 0, DUE: 1, PENDING: 2 } as const;
      const statusOrder = (urgency[a.status as keyof typeof urgency] ?? 3) -
        (urgency[b.status as keyof typeof urgency] ?? 3);
      if (statusOrder !== 0) return statusOrder;
      const aDate = a.dueDate ?? a.targetDueDate;
      const bDate = b.dueDate ?? b.targetDueDate;
      if (aDate && bDate) return aDate.localeCompare(bDate);
      if (aDate) return -1;
      if (bDate) return 1;
      return (a.dueOdometer ?? Number.MAX_SAFE_INTEGER) -
        (b.dueOdometer ?? Number.MAX_SAFE_INTEGER);
    });
  const nextMaintenanceSchedule = queuedMaintenanceWorkOrders[0] ?? null;

  useEffect(() => {
    const viewport = vehicleDetailsNavRef.current;
    if (!vehicleDetails || !viewport) return;

    viewport.scrollLeft = 0;
    const updateSliderControls = () => {
      setCanSlideDetailsLeft(viewport.scrollLeft > 1);
      setCanSlideDetailsRight(
        viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1,
      );
    };
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(updateSliderControls);
    observer?.observe(viewport);
    if (viewport.firstElementChild) observer?.observe(viewport.firstElementChild);
    viewport.addEventListener("scroll", updateSliderControls, { passive: true });
    window.addEventListener("resize", updateSliderControls);
    const initialUpdate = window.requestAnimationFrame(updateSliderControls);

    return () => {
      window.cancelAnimationFrame(initialUpdate);
      observer?.disconnect();
      viewport.removeEventListener("scroll", updateSliderControls);
      window.removeEventListener("resize", updateSliderControls);
    };
  }, [vehicleDetails]);

  useEffect(() => {
    if (!vehicleDetailsId || !canViewAudit) {
      // Clear details from the previous vehicle when its modal closes or access changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAuditEntries([]);
      setAuditError(false);
      return;
    }

    let active = true;
    setAuditLoading(true);
    setAuditError(false);
    getVehicleAuditHistory(vehicleDetailsId)
      .then((entries) => { if (active) setAuditEntries(entries); })
      .catch(() => { if (active) setAuditError(true); })
      .finally(() => { if (active) setAuditLoading(false); });

    return () => { active = false; };
  }, [vehicleDetailsId, canViewAudit]);

  useEffect(() => {
    if (!vehicleDetailsId) {
      // Clear details when the vehicle modal closes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMaintenanceWorkOrders([]);
      setMaintenanceWorkOrdersError(false);
      return;
    }

    let active = true;
    setMaintenanceWorkOrdersLoading(true);
    setMaintenanceWorkOrdersError(false);
    getMaintenanceSchedules({
          statuses: ["PENDING", "DUE", "OVERDUE", "IN_PROGRESS", "DONE"],
    })
      .then((schedules) => {
        if (!active) return;
        const vehicleIdentifiers = [vehicleDetailsId, vehicleDetailsPlateNumber];
        setMaintenanceWorkOrders(
          schedules.filter((schedule) => vehicleIdentifiers.includes(schedule.vehicleId)),
        );
      })
      .catch(() => {
        if (active) setMaintenanceWorkOrdersError(true);
      })
      .finally(() => {
        if (active) setMaintenanceWorkOrdersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [vehicleDetailsId, vehicleDetailsPlateNumber]);

  useEffect(() => {
    if (!vehicleDetailsId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVehicleDetailsDefaults(null);
      setVehicleDetailsDefaultsError(false);
      return;
    }

    let active = true;
    setVehicleDetailsDefaultsLoading(true);
    setVehicleDetailsDefaultsError(false);
    getVehicleMaintenanceDefaults(vehicleDetailsId)
      .then((defaults) => { if (active) setVehicleDetailsDefaults(defaults); })
      .catch(() => { if (active) setVehicleDetailsDefaultsError(true); })
      .finally(() => { if (active) setVehicleDetailsDefaultsLoading(false); });

    return () => { active = false; };
  }, [vehicleDetailsId]);

  useEffect(() => {
    if (!vehicleDetailsId) return;

    let active = true;
    const requestId = repairHistoryRequestId.current;
    getVehicleRepairHistory(vehicleDetailsId)
      .then((page) => {
        if (active && repairHistoryRequestId.current === requestId) {
          setRepairHistoryState({
            vehicleId: vehicleDetailsId,
            requestId,
            page,
            loadingMore: false,
            error: false,
          });
        }
      })
      .catch(() => {
        if (active && repairHistoryRequestId.current === requestId) {
          setRepairHistoryState({
            vehicleId: vehicleDetailsId,
            requestId,
            page: null,
            loadingMore: false,
            error: true,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [vehicleDetailsId]);

  const loadMoreRepairHistory = async () => {
    const current = currentRepairHistoryState;
    const requestId = current?.requestId;
    if (
      !vehicleDetailsId ||
      !current?.page?.nextCursor ||
      current.loadingMore ||
      requestId === undefined
    ) {
      return;
    }
    setRepairHistoryState((state) =>
      state?.vehicleId === vehicleDetailsId && state.requestId === requestId
        ? { ...state, loadingMore: true, error: false }
        : state,
    );
    try {
      const nextPage = await getVehicleRepairHistory(
        vehicleDetailsId,
        current.page.nextCursor,
      );
      setRepairHistoryState((state) =>
        appendRepairHistoryPage(
          state,
          vehicleDetailsId,
          requestId,
          nextPage,
        ),
      );
    } catch {
      setRepairHistoryState((state) =>
        state?.vehicleId === vehicleDetailsId &&
        state.requestId === requestId
          ? { ...state, loadingMore: false, error: true }
          : state,
      );
    }
  };

  // Close menu on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenMenuId(null);
      document.querySelector<HTMLButtonElement>('[aria-label="Open row actions"][aria-expanded="true"]')?.focus();
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!fleetToolsOpen) return;
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !fleetToolsRef.current?.contains(event.target)) {
        setFleetToolsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setFleetToolsOpen(false);
      fleetToolsButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [fleetToolsOpen]);

  const openCreate = useCallback(() => {
    if (!canManage || loading || vehicleRecordsStale || garageFiltersStale) return;
    setForm(emptyForm());
    setVehicleFieldErrors({});
    setFormError("");
    setModalMode("create");
    setSelectedId(null);
    setInitialEditForm(null);
    setShowModal(true);
  }, [canManage, garageFiltersStale, loading, vehicleRecordsStale]);

  const handledRegistrationRequestRef = useRef<string | null>(null);
  useEffect(() => {
    const requestId = new URLSearchParams(location.search).get("registerRequestId");
    if (!requestId || !canManage || loading || vehicleRecordsStale || garageFiltersStale || vehicleRegisterRequestsLoading || handledRegistrationRequestRef.current === requestId) return;
    const request = pendingVehicleRegisterRequests.find((entry) => entry.requestId === requestId);
    if (!request) return;
    const timer = window.setTimeout(() => {
      handledRegistrationRequestRef.current = requestId;
      openCreate();
      setForm({ ...emptyForm(), plateNumber: request.plateNumber, model: request.model });
      navigate("/vehicles", { replace: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [canManage, garageFiltersStale, loading, location.search, navigate, openCreate, pendingVehicleRegisterRequests, vehicleRecordsStale, vehicleRegisterRequestsLoading]);

  const openEdit = (v: VehicleRecord) => {
    if (!canManage || loading || vehicleRecordsStale || garageFiltersStale) return;
    const nextForm = {
      plateNumber: v.plateNumber,
      make: v.make ?? "",
      model: v.model,
      year: v.year == null ? "" : String(v.year),
      engineType: v.engineType ?? "",
      truckSizeCategory: v.truckSizeCategory ?? "",
      ...parseVehicleDimensions(v.dimensions ?? ""),
      odometer: String(v.odometer),
      garageId: v.garageId ?? "",
    };
    setForm(nextForm);
    setVehicleFieldErrors({});
    setInitialEditForm(nextForm);
    setFormError("");
    setModalMode("edit");
    setSelectedId(v.id);
    setShowModal(true);
  };

  const hasVehicleEditChanges = () => {
    if (modalMode !== "edit" || !initialEditForm) return true;
    const keys: Array<keyof ReturnType<typeof emptyForm>> = [
      "plateNumber",
      "make",
      "model",
      "year",
      "engineType",
      "truckSizeCategory",
      "dimensionLength",
      "dimensionWidth",
      "dimensionHeight",
      "dimensionUnit",
      "garageId",
    ];
    return keys.some((key) => form[key] !== initialEditForm[key]);
  };

  const updateVehicleFormField = (field: keyof VehicleForm, value: string) => {
    const updatedForm = { ...form, [field]: value };
    setForm(updatedForm);
    const dimensionFields = ["dimensionLength", "dimensionWidth", "dimensionHeight", "dimensionUnit"] as const;
    const isDimensionField = dimensionFields.includes(field as (typeof dimensionFields)[number]);
    const fieldIsValid = field === "year"
      ? Number.isInteger(Number(value)) && Number(value) >= 1
      : field === "odometer"
        ? Number.isInteger(Number(value)) && Number(value) >= 0
        : field === "garageId" || field === "dimensionUnit"
          ? Boolean(value.trim())
          : field === "dimensionLength" || field === "dimensionWidth" || field === "dimensionHeight"
            ? isPositiveDimension(value, updatedForm.dimensionUnit)
            : Boolean(value.trim());

    setVehicleFieldErrors((current) => {
      const next = { ...current };
      if (fieldIsValid) delete next[field];
      if (isDimensionField && ![updatedForm.dimensionLength, updatedForm.dimensionWidth, updatedForm.dimensionHeight].some((entry) => entry.trim())) {
        dimensionFields.forEach((dimensionField) => delete next[dimensionField]);
      }
      return next;
    });
    if (fieldIsValid) setFormError("");
  };

  const handleRequestVehicleSave = () => {
    if (!canManage || loading || vehicleRecordsStale || garageFiltersStale) return;
    if (modalMode === "create") {
      setVehicleSaveConfirmMode("create");
      return;
    }

    if (!hasVehicleEditChanges()) {
      setShowModal(false);
      return;
    }

    setVehicleSaveConfirmMode("edit");
  };

  const handleConfirmVehicleSave = async () => {
    setVehicleSaveConfirmMode(null);
    await handleSave();
  };

  const handleSave = async () => {
    if (!canManage || loading || vehicleRecordsStale || garageFiltersStale) return;
    setFormError("");
    const fieldErrors: VehicleFormErrors = {};
    if (!form.plateNumber.trim()) fieldErrors.plateNumber = "Plate number is required.";
    if (!form.make.trim()) fieldErrors.make = "Make is required.";
    if (!form.model.trim()) fieldErrors.model = "Model is required.";
    const year = Number(form.year);
    if (!form.year.trim() || !Number.isInteger(year) || year < 1) fieldErrors.year = "Enter a valid vehicle year.";
    if (!form.engineType.trim()) fieldErrors.engineType = "Engine type is required.";
    if (!form.truckSizeCategory.trim()) fieldErrors.truckSizeCategory = "Truck size/category is required.";

    const dimensionValues = [form.dimensionLength, form.dimensionWidth, form.dimensionHeight];
    if (dimensionValues.some((value) => value.trim())) {
      const dimensionFields = ["dimensionLength", "dimensionWidth", "dimensionHeight"] as const;
      const dimensionLabels = ["Length", "Width", "Height"] as const;
      dimensionFields.forEach((field, index) => {
        if (!form[field].trim()) fieldErrors[field] = `${dimensionLabels[index]} is required when entering dimensions.`;
        else if (!isPositiveDimension(form[field], form.dimensionUnit)) fieldErrors[field] = `Enter a valid positive ${dimensionLabels[index].toLowerCase()}.`;
      });
      if (!["FT", "IN", "M", "CM"].includes(form.dimensionUnit)) {
        fieldErrors.dimensionUnit = "Select a dimension unit.";
      }
    }
    const odometer = Number(form.odometer);
    if (modalMode === "create" && (!form.odometer.trim() || !Number.isInteger(odometer) || odometer < 0)) fieldErrors.odometer = "Enter a valid odometer baseline.";
    if (!form.garageId) fieldErrors.garageId = "Garage branch is required.";
    setVehicleFieldErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;
    setSaving(true);
    try {
      const vehicleInput = {
        plateNumber: form.plateNumber.trim(),
        make: form.make.trim(),
        model: form.model.trim(),
        year,
        engineType: form.engineType.trim(),
        truckSizeCategory: form.truckSizeCategory.trim(),
        dimensions: serializeVehicleDimensions(form),
        garageId: form.garageId,
      };
      if (modalMode === "create") {
        await createVehicleRecord({ ...vehicleInput, odometer });
        await loadPendingVehicleRegisterRequests();
        showToast("Vehicle created successfully.");
      } else if (selectedId) {
        await updateVehicleRecord(selectedId, vehicleInput);
        showToast("Vehicle updated successfully.");
      }
      setShowModal(false);
      load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Failed to save vehicle.");
    } finally {
      setSaving(false);
    }
  };

  const openOdometerUpdate = (vehicle: VehicleRecord) => {
    if (!canManage || loading || vehicleRecordsStale || !vehicle.isActive) return;
    setOpenMenuId(null);
    setOdometerVehicle(vehicle);
    setOdometerInput(String(vehicle.odometer));
    setOdometerError("");
    setOdometerConfirmOpen(false);
  };

  const openManualBulkOdometer = () => {
    if (!canManage || loading || vehicleRecordsStale) return;
    setManualBulkSaveConfirmOpen(false);
    setManualBulkPreparedRows([]);
    setManualBulkOdometerRows(
      vehicles.map((vehicle) => ({
        vehicleId: String(vehicle.id),
        plateNumber: vehicle.plateNumber,
        makeModel: [vehicle.make, vehicle.model].filter(Boolean).join(" ").trim() || vehicle.model || "Vehicle",
        isActive: vehicle.isActive,
        currentOdometer: Number(vehicle.odometer) || 0,
        newReading: String(Number(vehicle.odometer) || 0),
        status: "idle" as const,
        message: vehicle.isActive ? undefined : "Inactive vehicles cannot be updated.",
      })),
    );
    setIsManualBulkOdometerOpen(true);
  };

  const updateManualBulkOdometerRow = (vehicleId: string, value: string) => {
    setManualBulkOdometerRows((current) =>
      current.map((row) =>
        row.vehicleId === vehicleId
          ? {
              ...row,
              newReading: value,
              status: "idle",
              message: row.isActive ? undefined : "Inactive vehicles cannot be updated.",
            }
          : row,
      ),
    );
  };

  const handleRequestSaveManualBulkOdometer = () => {
    if (!canManage || loading || vehicleRecordsStale || manualBulkOdometerSaving || manualBulkOdometerRows.length === 0) return;

    const preparedRows = manualBulkOdometerRows.map((row) => {
      const trimmed = row.newReading.trim();
      const parsed = Number(trimmed);

      if (!row.isActive) {
        return {
          ...row,
          status: "invalid" as const,
          message: "Odometer updates are only allowed for active vehicles.",
        };
      }

      if (!trimmed || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > 2147483647) {
        return {
          ...row,
          status: "invalid" as const,
          message: "Enter a positive whole-number odometer reading (max 2,147,483,647).",
        };
      }

      if (parsed === row.currentOdometer) {
        return {
          ...row,
          status: "unchanged" as const,
        };
      }

      if (parsed < row.currentOdometer) {
        return {
          ...row,
          status: "invalid" as const,
          message: `Cannot be lower than current reading (${row.currentOdometer.toLocaleString()} km).`,
        };
      }

      return { ...row, status: "ready" as const, message: undefined };
    });

    const rowsToUpdate = preparedRows.filter((row) => row.status === "ready");
    setManualBulkOdometerRows(preparedRows);
    if (rowsToUpdate.length === 0) {
      showToast("No odometer changes to save.", "error");
      return;
    }

    setManualBulkPreparedRows(preparedRows);
    setManualBulkSaveConfirmOpen(true);
  };

  const handleSaveManualBulkOdometer = async (preparedRows: typeof manualBulkOdometerRows) => {
    if (!canManage || loading || vehicleRecordsStale || manualBulkOdometerSaving) return;

    const rowsToUpdate = preparedRows.filter((row) => row.status === "ready");
    if (rowsToUpdate.length === 0) {
      setManualBulkOdometerRows(preparedRows);
      showToast("No odometer changes to save.", "error");
      return;
    }

    setManualBulkOdometerSaving(true);
    setManualBulkOdometerRows(preparedRows);

    try {
      const result = await bulkUpdateVehicleOdometerRecords(
        rowsToUpdate.map((row) => ({
          vehicleId: row.vehicleId,
          odometer: Number(row.newReading.trim()),
        })),
      );

      const resultById = new Map(result.results.map((item) => [item.vehicleId, item]));
      const finalRows = preparedRows.map((row) => {
        if (row.status !== "ready") return row;
        const item = resultById.get(row.vehicleId);
        if (!item) {
          return { ...row, status: "error" as const, message: "No result returned for this vehicle." };
        }
        if (item.status === "ERROR") {
          return {
            ...row,
            status: "error" as const,
            message: item.message ?? "Failed to update odometer.",
            currentOdometer: item.currentOdometer ?? row.currentOdometer,
          };
        }
        if (item.status === "UNCHANGED") {
          return {
            ...row,
            status: "unchanged" as const,
            currentOdometer: item.currentOdometer ?? row.currentOdometer,
          };
        }
        return {
          ...row,
          status: "updated" as const,
          currentOdometer: item.currentOdometer ?? Number(row.newReading.trim()),
        };
      });

      setManualBulkOdometerRows(finalRows);

      if (result.updated > 0) {
        await load();
        showToast(
          `Updated ${result.updated} vehicle odometer${result.updated === 1 ? "" : "s"}.`,
          result.failed > 0 ? "error" : "success",
        );
      } else if (result.failed > 0) {
        showToast("Could not update odometer readings.", "error");
      } else {
        showToast("No odometer changes to save.", "error");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update odometer readings.";
      setManualBulkOdometerRows(
        preparedRows.map((row) =>
          row.status === "ready" ? { ...row, status: "error" as const, message } : row,
        ),
      );
      showToast(message, "error");
    } finally {
      setManualBulkOdometerSaving(false);
    }
  };

  const handleConfirmSaveManualBulkOdometer = async () => {
    setManualBulkSaveConfirmOpen(false);
    await handleSaveManualBulkOdometer(manualBulkPreparedRows);
  };

  const openMaintenanceDefaults = async (vehicle: VehicleRecord) => {
    if (vehicleRecordsStale) return;
    setOpenMenuId(null);
    setMaintenanceDefaultsVehicle(vehicle);
    setMaintenanceDefaults(null);
    setMaintenanceDefaultsError("");
    setMaintenanceDefaultsLoading(true);
    try {
      const defaults = await getVehicleMaintenanceDefaults(vehicle.id);
      setMaintenanceDefaults(defaults);
      setBaseIntervalKm(
        defaults.baseIntervalKm == null ? "" : String(defaults.baseIntervalKm),
      );
      setBaseBufferDistanceKm(
        defaults.baseBufferDistanceKm == null
          ? ""
          : String(defaults.baseBufferDistanceKm),
      );
      setCategoryOverrideInputs(
        Object.fromEntries(
          defaults.categories.map((category) => [
            category.checklistTemplateId,
            {
              intervalKm:
                category.intervalKm == null ? "" : String(category.intervalKm),
              bufferDistanceKm:
                category.bufferDistanceKm == null
                  ? ""
                  : String(category.bufferDistanceKm),
            },
          ]),
        ),
      );
    } catch (error) {
      setMaintenanceDefaultsError(
        error instanceof Error
          ? error.message
          : "Failed to load vehicle maintenance defaults.",
      );
    } finally {
      setMaintenanceDefaultsLoading(false);
    }
  };

  const handleRequestSaveMaintenanceDefaults = () => {
    setMaintenanceDefaultsSaveConfirmOpen(true);
  };

  const handleConfirmSaveMaintenanceDefaults = async () => {
    setMaintenanceDefaultsSaveConfirmOpen(false);
    await handleSaveMaintenanceDefaults();
  };

  const handleSaveMaintenanceDefaults = async () => {
    if (
      vehicleRecordsStale ||
      !maintenanceDefaultsVehicle ||
      !maintenanceDefaults ||
      maintenanceDefaultsLoading ||
      maintenanceDefaultsSaving
    )
      return;
    setMaintenanceDefaultsError("");
    const baseValues = [baseIntervalKm.trim(), baseBufferDistanceKm.trim()];
    if (baseValues.some(Boolean) && baseValues.some((value) => !value)) {
      setMaintenanceDefaultsError(
        "Set both vehicle default values, or leave both blank.",
      );
      return;
    }
    const isValidKm = (value: string, allowZero: boolean) => {
      if (!/^\d+$/.test(value)) return false;
      const parsed = Number(value);
      return (
        Number.isSafeInteger(parsed) &&
        parsed <= 2147483647 &&
        (allowZero ? parsed >= 0 : parsed > 0)
      );
    };
    if (
      (baseValues[0] &&
        (!isValidKm(baseValues[0], false) ||
          !isValidKm(baseValues[1], true))) ||
      Object.values(categoryOverrideInputs).some(
        ({ intervalKm, bufferDistanceKm }) =>
          Boolean(intervalKm.trim()) !== Boolean(bufferDistanceKm.trim()) ||
          (intervalKm.trim() &&
            (!isValidKm(intervalKm.trim(), false) ||
              !isValidKm(bufferDistanceKm.trim(), true))),
      )
    ) {
      setMaintenanceDefaultsError(
        "Intervals must be positive whole kilometres and buffers must be non-negative whole kilometres. Enter both values for each default.",
      );
      return;
    }

    setMaintenanceDefaultsSaving(true);
    try {
      const saved = await updateVehicleMaintenanceDefaults(
        maintenanceDefaultsVehicle.id,
        {
          baseIntervalKm: baseIntervalKm.trim(),
          baseBufferDistanceKm: baseBufferDistanceKm.trim(),
          categoryOverrides: Object.entries(categoryOverrideInputs)
            .filter(
              ([, values]) =>
                values.intervalKm.trim() && values.bufferDistanceKm.trim(),
            )
            .map(([checklistTemplateId, values]) => ({
              checklistTemplateId,
              intervalKm: values.intervalKm.trim(),
              bufferDistanceKm: values.bufferDistanceKm.trim(),
            })),
        },
      );
      setMaintenanceDefaults(saved);
      if (vehicleDetailsId === maintenanceDefaultsVehicle.id) {
        setVehicleDetailsDefaults(saved);
      }
      setMaintenanceDefaultsVehicle(null);
      showToast("Vehicle maintenance defaults saved.");
    } catch (error) {
      setMaintenanceDefaultsError(
        error instanceof Error
          ? error.message
          : "Failed to save vehicle maintenance defaults.",
      );
    } finally {
      setMaintenanceDefaultsSaving(false);
    }
  };

  const validateOdometerInput = () => {
    if (!odometerVehicle) return null;
    setOdometerError("");
    const odometer = Number(odometerInput);
    if (
      !odometerInput.trim() ||
      !Number.isSafeInteger(odometer) ||
      odometer < 1 ||
      odometer > 2147483647
    ) {
      setOdometerError("Enter a positive whole-number odometer reading.");
      return null;
    }
    if (odometer < odometerVehicle.odometer) {
      setOdometerError(
        `Reading cannot be lower than the current value (${odometerVehicle.odometer.toLocaleString()} km).`,
      );
      return null;
    }

    return odometer;
  };

  const saveOdometerUpdate = async (odometer: number) => {
    if (!canManage || !odometerVehicle || odometerSaving) return;
    setOdometerSaving(true);
    try {
      await updateVehicleOdometerRecord(odometerVehicle.id, odometer);
      setOdometerConfirmOpen(false);
      setOdometerVehicle(null);
      showToast("Odometer updated successfully.");
      await load();
    } catch (error) {
      setOdometerError(
        error instanceof Error ? error.message : "Failed to update odometer.",
      );
    } finally {
      setOdometerSaving(false);
    }
  };

  const handleOdometerUpdate = async () => {
    if (!canManage || loading || vehicleRecordsStale || !odometerVehicle || odometerSaving) return;
    const odometer = validateOdometerInput();
    if (odometer === null) return;
    if (odometer !== odometerVehicle.odometer) {
      setOdometerConfirmOpen(true);
      return;
    }
    await saveOdometerUpdate(odometer);
  };

  const confirmOdometerUpdate = async () => {
    if (!canManage || loading || vehicleRecordsStale || !odometerVehicle || odometerSaving) return;
    const odometer = validateOdometerInput();
    if (odometer === null) {
      setOdometerConfirmOpen(false);
      return;
    }
    setOdometerConfirmOpen(false);
    await saveOdometerUpdate(odometer);
  };

  const handleOdometerReviewDecision = async () => {
    if (!isOperations || pendingOdometerReviewsError || !odometerReviewDecision || odometerReviewSavingId) {
      return;
    }

    const { review, decision } = odometerReviewDecision;
    setOdometerReviewSavingId(review.id);
    try {
      if (decision === "CONFIRM") {
        await confirmVrmsOdometerReview(review.id);
      } else {
        await dismissVrmsOdometerReview(review.id);
      }
      setOdometerReviewDecision(null);
      await Promise.all([load(), loadPendingOdometerReviews()]);
      showToast(
        decision === "CONFIRM"
          ? "Service reading confirmed and vehicle odometer updated."
          : "Service reading dismissed. Vehicle odometer was not changed.",
      );
    } catch (error) {
      setOdometerReviewDecision(null);
      await Promise.all([load(), loadPendingOdometerReviews()]);
      showToast(
        error instanceof Error
          ? error.message
          : "Failed to save the service-reading decision.",
        "error",
      );
    } finally {
      setOdometerReviewSavingId(null);
    }
  };

  const handleRetirementDecision = async () => {
    if (!isOperations || Boolean(pendingRetirementRequestsError) || !retirementDecision || retirementSavingRequestId) {
      return;
    }
    const reason = retirementDecisionReason.trim();
    if (retirementDecision.decision === "DECLINED" && !reason) {
      setRetirementDecisionError("Enter a reason before declining the request.");
      return;
    }

    setRetirementSavingRequestId(retirementDecision.request.requestId);
    setRetirementDecisionError("");
    try {
      await decideVrmsRetirementRequest(
        retirementDecision.request.requestId,
        retirementDecision.decision,
        reason || undefined,
      );
      setRetirementDecision(null);
      setRetirementDecisionReason("");
      showToast("Decision saved. VRMS delivery is queued.");
      await Promise.all([load(), loadPendingRetirementRequests()]);
    } catch (error) {
      setRetirementDecisionError(
        error instanceof Error
          ? error.message
          : "Could not save the retirement decision.",
      );
    } finally {
      setRetirementSavingRequestId(null);
    }
  };

  const openRetirementDecision = (
    request: PendingVrmsRetirementRequest,
    decision: "APPROVED" | "DECLINED",
  ) => {
    if (pendingRetirementRequestsError) return;
    setRetirementDecision({ request, decision });
    setRetirementDecisionReason("");
    setRetirementDecisionError("");
  };

  const confirmDelete = (v: VehicleRecord) => {
    if (!canManage || loading || vehicleRecordsStale) return;
    setDeleteId(v.id);
    setDeletePlate(v.plateNumber);
    setDeleteError("");
    setOpenMenuId(null);
  };

  const toggleVehicleActive = async (vehicle: VehicleRecord) => {
    if (!canManage || loading || vehicleRecordsStale || busyVehicleId) return;
    setBusyVehicleId(vehicle.id);
    setOpenMenuId(null);
    try {
      await updateVehicleRecord(vehicle.id, { isActive: !vehicle.isActive });
      showToast(`Vehicle ${vehicle.isActive ? "deactivated" : "activated"}.`);
      await load(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Failed to update vehicle status.", "error");
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleDelete = async () => {
    if (!canManage || loading || vehicleRecordsStale || !deleteId) return;
    setBusyVehicleId(deleteId);
    setDeleteError("");
    try {
      await deleteVehicleRecord(deleteId);
      await load(false);
      setDeleteId(null);
      showToast("Vehicle archived.");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Failed to delete vehicle.");
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canManage) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      showToast("Choose an .xlsx workbook.", "error");
      return;
    }
    setImporting(true);
    setImportRows(null);
    setOdometerImportRows(null);
    try {
      const preview = await previewVehicleImport(file);
      setImportRows(preview.rows);
      showToast(`Preview ready: review ${preview.rows.length} row${preview.rows.length === 1 ? "" : "s"}, then save.`, "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Vehicle import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleOdometerImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canManage) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      showToast("Choose an .xlsx workbook.", "error");
      return;
    }
    setImporting(true);
    setImportRows(null);
    setOdometerImportRows(null);
    try {
      const preview = await previewOdometerImport(file);
      setOdometerImportRows(preview.rows);
      showToast(
        `Preview ready: review ${preview.rows.length} odometer row${preview.rows.length === 1 ? "" : "s"}, then save.`,
        "success",
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Odometer import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  const updateOdometerImportRow = (
    index: number,
    field: "plateNumber" | "odometerReading",
    value: string,
  ) => {
    setOdometerImportRows((current) => current?.map((row, rowIndex) =>
      rowIndex === index
        ? { ...row, [field]: value, status: "READY", errors: [] }
        : row,
    ) ?? null);
  };

  const handleSaveOdometerImport = async () => {
    if (!canManage || loading || vehicleRecordsStale || !odometerImportRows?.length || importing) return;
    setImporting(true);
    try {
      const result = await saveOdometerImport(odometerImportRows);
      setOdometerImportRows(result.rows);
      if (result.updated > 0) await load();
      const failed = result.rows.filter((row) => row.status === "ERROR").length;
      showToast(
        `Updated ${result.updated}; unchanged ${result.unchanged}; failed ${failed}.`,
        failed ? "error" : "success",
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save odometer import.", "error");
    } finally {
      setImporting(false);
    }
  };

  const updateImportRow = (index: number, field: keyof Omit<VehicleImportRow, "row" | "errors">, value: string) => {
    setImportRows((current) => current?.map((row, rowIndex) => rowIndex === index
      ? { ...row, [field]: value, errors: [] }
      : row) ?? null);
  };

  const handleSaveImport = async () => {
    if (!canManage || loading || vehicleRecordsStale || garageFiltersStale || !importRows?.length || importing) return;
    setImporting(true);
    try {
      const result = await saveVehicleImport(importRows);
      setImportRows(result.rows.length ? result.rows : null);
      if (result.imported > 0) await load();
      showToast(
        result.rows.length
          ? `Saved ${result.imported} vehicle${result.imported === 1 ? "" : "s"}; edit the ${result.rows.length} remaining row${result.rows.length === 1 ? "" : "s"} and save again.`
          : `Saved ${result.imported} vehicle${result.imported === 1 ? "" : "s"}.`,
        result.rows.length ? "error" : "success",
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save vehicle import.", "error");
    } finally {
      setImporting(false);
    }
  };

  const confirmVehicleImport = async () => {
    await handleSaveImport();
    setVehicleImportConfirmOpen(false);
  };

  const confirmOdometerImport = async () => {
    await handleSaveOdometerImport();
    setOdometerImportConfirmOpen(false);
  };

  const query = search.trim().toLowerCase();
  const vehicleStatusOptions = vehicleStatusFilters.filter((filter) => filter.value !== "ALL");
  const filtered = filterAndSortVehiclesByBranch(
    vehicles.filter(
      (v) =>
        (selectedVehicleStatuses.length === 0 || selectedVehicleStatuses.length === vehicleStatusOptions.length || selectedVehicleStatuses.some((status) =>
          vehicleStatusOptions.find((filter) => filter.value === status)?.matches(v),
        )) &&
        (v.plateNumber.toLowerCase().includes(query) ||
          (v.make ?? "").toLowerCase().includes(query) ||
          v.model.toLowerCase().includes(query) ||
          (v.garageName ?? "").toLowerCase().includes(query)),
    ),
    garageFilter,
    vehicleSort,
  );
  const pendingReviewCount = pendingVehicleRegisterRequests.length +
    pendingRetirementRequests.length +
    pendingOdometerReviews.length;
  const pendingReviewCountPartial = Boolean(pendingRetirementRequestCursor || pendingOdometerReviewCursor);
  const pendingReviewCountUnavailable =
    Boolean(pendingRetirementRequestsError) ||
    pendingOdometerReviewsError ||
    Boolean(vehicleRegisterRequestsError);
  const pendingReviewQueuesLoading = vehicleRegisterRequestsLoading ||
    pendingRetirementRequestsLoading ||
    pendingOdometerReviewsLoading;
  const activeVehicleFilterCount = countActiveFilterGroups([
    { value: selectedVehicleStatuses, allValues: vehicleStatusOptions.map((filter) => filter.value) },
    { value: garageFilter, defaultValue: "all" },
    { value: vehicleSort, defaultValue: "RECENT" },
  ]);
  const vehicleStatusCounts = Object.fromEntries(vehicleStatusOptions.map((filter) => [
    filter.value,
    vehicles.filter(filter.matches).length,
  ]));
  const vehicleStatusLabels = Object.fromEntries(vehicleStatusOptions.map((filter) => [filter.value, filter.label]));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageVehicles = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const sortedVehicleAuditEntries = [...auditEntries].sort((left, right) => {
    const leftTime = Date.parse(left.createdAt);
    const rightTime = Date.parse(right.createdAt);
    return (Number.isNaN(rightTime) ? Number.NEGATIVE_INFINITY : rightTime) -
      (Number.isNaN(leftTime) ? Number.NEGATIVE_INFINITY : leftTime);
  });
  const visibleVehicleAuditEntries = showAllVehicleAuditEntries
    ? sortedVehicleAuditEntries
    : sortedVehicleAuditEntries.slice(0, 10);
  const visibleAuditEntryIds = visibleVehicleAuditEntries.map((entry) => entry.id).join("|");
  const unreadAuditEntryCount = vehicleDetailsId
    ? sortedVehicleAuditEntries.filter(
        (entry) => !readVehicleAuditEntryIds.has(`${vehicleDetailsId}:${entry.id}`),
      ).length
    : 0;

  useEffect(() => {
    if (
      vehicleDetailsSection !== "audit" ||
      !vehicleDetailsId ||
      auditLoading ||
      auditError
    ) {
      return;
    }
    const list = vehicleAuditListRef.current;
    const rows = list?.querySelectorAll<HTMLElement>("[data-vehicle-audit-entry-id]");
    if (!rows?.length) return;

    const markRowsViewed = (visibleRows: Element[]) => {
      const entryIds = visibleRows
        .map((row) => row.getAttribute("data-vehicle-audit-entry-id"))
        .filter((entryId): entryId is string => Boolean(entryId));
      if (entryIds.length) markAuditEntriesViewed(vehicleDetailsId, entryIds);
    };

    if (typeof IntersectionObserver === "undefined") {
      markRowsViewed(Array.from(rows));
      return;
    }

    const observer = new IntersectionObserver(
      (observations) => {
        markRowsViewed(
          observations
            .filter((observation) => observation.isIntersecting && observation.intersectionRatio >= 0.2)
            .map((observation) => observation.target),
        );
      },
      { root: vehicleAuditScrollRef.current, threshold: 0.2 },
    );
    rows.forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [
    auditError,
    auditLoading,
    markAuditEntriesViewed,
    vehicleDetailsId,
    vehicleDetailsSection,
    visibleAuditEntryIds,
  ]);

  const columns: DataTableColumn<VehicleRecord>[] = [
    {
      key: "plateNumber",
      header: "Plate Number",
      width: "12%",
      render: (v) => (
        <span className="font-bold text-[var(--color-text-primary)]">{v.plateNumber}</span>
      ),
    },
    {
      key: "make",
      header: "Make",
      width: "10%",
      render: (v) => <span className="text-[var(--color-text-secondary)]">{v.make ?? "—"}</span>,
    },
    {
      key: "model",
      header: "Model",
      width: "12%",
      render: (v) => <span className="text-[var(--color-text-secondary)]">{v.model}</span>,
    },
    {
      key: "garageName",
      header: "Garage Branch",
      width: "14%",
      render: (v) => <span className="text-[var(--color-text-secondary)]">{v.garageName ?? "Unassigned"}</span>,
    },
    {
      key: "odometer",
      header: "Odometer",
      width: "10%",
      render: (v) => <span className="text-[var(--color-text-secondary)]">{Number(v.odometer).toLocaleString()} km</span>,
    },
    {
      key: "status",
      header: "Status",
      width: "11%",
      align: "center",
      render: (v) => <StatusBadge status={v.status.replace(/_/g, " ")} />,
    },
    {
      key: "isActive",
      header: "Fleet Active",
      width: "8%",
      align: "center",
      render: (v) => <StatusBadge status={v.isActive ? "Active" : "Inactive"} />,
    },
    {
      key: "actions",
      header: "Actions",
      width: "10%",
      align: "center",
      render: (v) => busyVehicleId === v.id ? (
        <span className="text-xs text-[#64748b]">Updating…</span>
      ) : (
        <ActionMenu
          open={openMenuId === v.id}
          onDismiss={() => setOpenMenuId(null)}
          onToggle={(e: MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            setOpenMenuId((prev) => (prev === v.id ? null : v.id));
          }}
          items={[
            { label: "View details", icon: Eye, onClick: () => { setOpenMenuId(null); openVehicleDetails(v); } },
            ...(canManage && !vehicleRecordsStale ? buildRecordLifecycleActions({
              leadingItems: [
                ...(v.isActive ? [{
                  label: "Update odometer",
                  icon: Gauge,
                  onClick: () => openOdometerUpdate(v),
                }] : []),
                ...(v.isActive ? [{
                  label: "Maintenance defaults",
                  icon: Settings2,
                  onClick: () => void openMaintenanceDefaults(v),
                }] : []),
              ],
              onEdit: () => { setOpenMenuId(null); openEdit(v); },
              remove: { label: "Archive", onClick: () => confirmDelete(v) },
              isActive: v.isActive,
              onActiveChange: () => {
                setOpenMenuId(null);
                if (v.isActive) setActiveChangeTarget(v);
                else void toggleVehicleActive(v);
              },
            }) : []),
          ]}
        />
      ),
    },
  ];

  return (
    <div>
      {toast && (
        <ToastNotification message={toast.message} type={toast.type} />
      )}

      <PageHeader
        icon={Truck}
        title="FLEET VEHICLES"
        subtitle="Manage company trucks and logistics vehicles."
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canManage && (
              <button
                id="create-vehicle-btn"
                onClick={openCreate}
                disabled={loading || vehicleRecordsStale || garageFiltersStale}
                className="flex items-center gap-2 rounded-xl bg-[#070b45] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#11175f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
              >
                <Plus className="h-4 w-4" />
                Create Vehicle
              </button>
            )}
          </div>
        }
      />

      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={retryLoad}
            disabled={loading || retrying}
            className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold text-red-800 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {isOperations && requestsAndReviewsExpanded && (
        <div className="mb-3 mt-5">
          <button
            type="button"
            aria-expanded={requestsAndReviewsExpanded}
            aria-controls="vehicle-review-queues"
            onClick={() => setRequestsAndReviewsExpanded((expanded) => !expanded)}
            className="flex w-full items-center justify-between gap-4 rounded-xl border border-[#dde4ef] bg-white px-4 py-3 text-left transition hover:border-[#b8c4d6] hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
          >
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[#141827]">Requests &amp; reviews</span>
              <span className="mt-0.5 block text-sm text-[#64748b]">Registration, retirement, and odometer review queues</span>
            </span>
            <span className="flex shrink-0 items-center gap-3">
              {(pendingReviewQueuesLoading || pendingReviewCountUnavailable || pendingReviewCount > 0) && (
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${pendingReviewCountUnavailable ? "bg-red-50 text-red-800" : pendingReviewCount > 0 ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-600"}`}>
                  {pendingReviewQueuesLoading
                    ? "Checking queues..."
                    : pendingReviewCountUnavailable
                      ? "Pending count unavailable"
                      : `${pendingReviewCount}${pendingReviewCountPartial ? "+" : ""} pending`}
                </span>
              )}
              <span className="text-sm font-semibold text-[#344158]">
                {requestsAndReviewsExpanded ? "Hide queues" : "View queues"}
              </span>
              <ChevronDown className={`h-4 w-4 text-[#64748b] transition-transform ${requestsAndReviewsExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
            </span>
          </button>
        </div>
      )}

      {isOperations && requestsAndReviewsExpanded && (
        <div id="vehicle-review-queues">
        <section aria-labelledby="vrms-register-requests-title" className="mb-5 overflow-hidden rounded-2xl border border-[#dde4ef] bg-white">
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-3 px-5 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-blue-50 p-2 text-blue-800">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 id="vrms-register-requests-title" className="text-base font-bold text-[#141827]">Truck registration requests</h2>
                <p className="mt-1 text-sm text-[#64748b]">Register requested trucks through VMMS to clear matching plates.</p>
              </div>
            </div>
            <span className="justify-self-center whitespace-nowrap rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
                {vehicleRegisterRequestsLoading
                  ? "Loading..."
                  : vehicleRegisterRequestsError
                    ? "Unavailable"
                    : `${pendingVehicleRegisterRequests.length} pending`}
            </span>
            <button type="button" aria-expanded={registrationRequestsOpen} onClick={() => setRegistrationRequestsOpen((open) => !open)} className="justify-self-end rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] hover:bg-slate-50">{registrationRequestsOpen ? "Hide" : "View"}</button>
          </div>
          {registrationRequestsOpen && <div className="border-t border-[#edf1f6]">
          {vehicleRegisterRequestsLoading ? (
            <p role="status" className="px-5 py-5 text-sm text-[#64748b]">Loading vehicle registration requests...</p>
          ) : vehicleRegisterRequestsError ? (
            <p role="alert" className="px-5 py-5 text-sm text-red-700">{vehicleRegisterRequestsError}</p>
          ) : pendingVehicleRegisterRequests.length === 0 ? (
            <p className="px-5 py-5 text-sm text-[#64748b]">No waiting VRMS vehicle registration requests.</p>
          ) : (
            <ol className="divide-y divide-[#edf1f6]">
              {pendingVehicleRegisterRequests.map((request) => (
                <li key={request.requestId} className="grid gap-2 px-5 py-4 md:grid-cols-[1fr_auto]">
                  <div>
                    <h3 className="font-bold text-[#141827]">{request.plateNumber} · {request.model}</h3>
                    <p className="mt-1 text-sm text-[#64748b]">Requested by {request.requestedByName} · {formatRepairDate(request.occurredAt)}</p>
                    {request.garageId && <p className="mt-1 text-sm text-[#64748b]">Requested garage ID: {request.garageId}</p>}
                    {request.note && <p className="mt-2 text-sm text-[#344158]">{request.note}</p>}
                  </div>
                  <span className="h-fit rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">Waiting on Operations</span>
                </li>
              ))}
            </ol>
          )}
          </div>}
          </section>

        <section
          aria-labelledby="vrms-retirement-requests-title"
          className="mb-5 overflow-hidden rounded-2xl border border-[#dde4ef] bg-white"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-3 px-5 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-rose-50 p-2 text-rose-800">
                <Truck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="vrms-retirement-requests-title"
                  className="text-base font-bold text-[#141827]"
                >
                  VRMS retirement requests
                </h2>
                <p className="mt-1 text-sm text-[#64748b]">
                  Approval deactivates the vehicle; declines require a reason.
                </p>
              </div>
            </div>
            <span className={`justify-self-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${pendingRetirementRequestsLoading ? "bg-slate-100 text-slate-600" : pendingRetirementRequestsError ? "bg-red-50 text-red-800" : "bg-rose-50 text-rose-900"}`}>
              {pendingRetirementRequestsLoading
                ? "Loading..."
                : pendingRetirementRequestsError
                  ? "Count unavailable"
                  : `${pendingRetirementRequests.length}${pendingRetirementRequestCursor ? "+" : ""} pending`}
            </span>
            <button type="button" aria-expanded={retirementRequestsOpen} onClick={() => setRetirementRequestsOpen((open) => !open)} className="justify-self-end rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] hover:bg-slate-50">{retirementRequestsOpen ? "Hide" : "View"}</button>
          </div>

          {retirementRequestsOpen && <div className="border-t border-[#edf1f6]">
          {pendingRetirementRequestsLoading ? (
            <p role="status" className="px-5 py-5 text-sm text-[#64748b]">
              Loading pending retirement requests...
            </p>
          ) : pendingRetirementRequestsError &&
            pendingRetirementRequests.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p role="alert" className="text-sm text-red-700">
                {pendingRetirementRequestsError}
              </p>
              <button
                type="button"
                onClick={() => void loadPendingRetirementRequests(pendingRetirementRequestsFailedCursor ?? undefined)}
                className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50"
              >
                Retry
              </button>
            </div>
          ) : pendingRetirementRequests.length === 0 ? (
            <p className="px-5 py-5 text-sm text-[#64748b]">
              No pending VRMS retirement requests.
            </p>
          ) : (
            <>
              {pendingRetirementRequestsError && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
                  <p role="alert" className="text-sm text-red-700">
                    {pendingRetirementRequestsFailedCursor
                      ? "Older retirement requests could not be loaded."
                      : "Retirement requests could not be refreshed. Showing the last loaded results."}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadPendingRetirementRequests(pendingRetirementRequestsFailedCursor ?? undefined)}
                    className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50"
                  >
                    Retry
                  </button>
                </div>
              )}
              <ol className="divide-y divide-[#edf1f6]">
                {pendingRetirementRequests.map((request) => (
                  <li key={request.requestId}>
                    <article className="grid gap-4 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_auto] md:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-[#141827]">
                            {request.vehiclePlate}
                          </h3>
                          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-[#344158]">
                            VRMS ticket {request.repairTicketNumber}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-[#64748b]">
                          Requested {formatRepairDate(request.occurredAt)}
                        </p>
                        <p className="mt-2 text-sm text-[#344158]">
                          {request.reason}
                        </p>
                        <p className="mt-2 text-sm font-semibold text-[#344158]">
                          Estimated repair cost: {request.estimatedRepairCost == null
                            ? "Not provided"
                            : new Intl.NumberFormat("en-PH", {
                                style: "currency",
                                currency: "PHP",
                              }).format(request.estimatedRepairCost)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        <button
                          type="button"
                          disabled={Boolean(pendingRetirementRequestsError) || retirementSavingRequestId !== null}
                          onClick={() =>
                            openRetirementDecision(request, "APPROVED")
                          }
                          className="rounded-lg bg-[#070b45] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#11175f] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Approve retirement
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(pendingRetirementRequestsError) || retirementSavingRequestId !== null}
                          onClick={() =>
                            openRetirementDecision(request, "DECLINED")
                          }
                          className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#344158] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    </article>
                  </li>
                ))}
              </ol>
              {pendingRetirementRequestCursor && !pendingRetirementRequestsError && (
                <div className="border-t border-[#edf1f6] px-5 py-3 text-right">
                  <button
                    type="button"
                    disabled={pendingRetirementRequestsLoadingMore}
                    onClick={() =>
                      void loadPendingRetirementRequests(
                        pendingRetirementRequestCursor,
                      )
                    }
                    className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                  >
                    {pendingRetirementRequestsLoadingMore
                      ? "Loading…"
                      : "Load older requests"}
                  </button>
                </div>
              )}
            </>
          )}
          </div>}
          </section>

        <section
          aria-labelledby="vrms-odometer-review-title"
          className="mb-5 overflow-hidden rounded-2xl border border-[#dde4ef] bg-white"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-3 px-5 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-amber-50 p-2 text-amber-800">
                <Gauge className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="vrms-odometer-review-title"
                  className="text-base font-bold text-[#141827]"
                >
                  VRMS service odometer review
                </h2>
                <p className="mt-1 text-sm text-[#64748b]">
                  Review completed service readings against each vehicle’s master odometer.
                </p>
              </div>
            </div>
            <span className={`justify-self-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${pendingOdometerReviewsLoading ? "bg-slate-100 text-slate-600" : pendingOdometerReviewsError ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
              {pendingOdometerReviewsLoading
                ? "Loading..."
                : pendingOdometerReviewsError
                  ? "Count unavailable"
                  : `${pendingOdometerReviews.length}${pendingOdometerReviewCursor ? "+" : ""} pending`}
            </span>
            <button type="button" aria-expanded={odometerReviewsOpen} aria-controls="vrms-odometer-review-content" onClick={() => setOdometerReviewsOpen((open) => !open)} className="justify-self-end rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] hover:bg-slate-50">{odometerReviewsOpen ? "Hide" : "View"}</button>
          </div>

          {odometerReviewsOpen && <div id="vrms-odometer-review-content" className="border-t border-[#edf1f6]">
          {pendingOdometerReviewsLoading ? (
            <div
              aria-label="Loading pending VRMS odometer reviews"
              className="space-y-3 px-5 py-5"
            >
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-12 animate-pulse rounded-lg bg-slate-100"
                />
              ))}
            </div>
          ) : pendingOdometerReviewsError &&
            pendingOdometerReviews.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p role="alert" className="text-sm text-red-700">
                Pending service readings could not be loaded.
              </p>
              <button
                type="button"
                onClick={() => void loadPendingOdometerReviews(pendingOdometerReviewsFailedCursor ?? undefined)}
                className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
              >
                Retry
              </button>
            </div>
          ) : pendingOdometerReviews.length === 0 ? (
            <p className="px-5 py-5 text-sm text-[#64748b]">
              No completed VRMS readings are waiting for review.
            </p>
          ) : (
            <>
              {pendingOdometerReviewsError && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
                  <p role="alert" className="text-sm text-red-700">
                    {pendingOdometerReviewsFailedCursor
                      ? "Older readings could not be loaded."
                      : "Service readings could not be refreshed. Showing the last loaded results."}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadPendingOdometerReviews(pendingOdometerReviewsFailedCursor ?? undefined)}
                    className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
                  >
                    Retry
                  </button>
                </div>
              )}
              <ol className="divide-y divide-[#edf1f6]">
                {pendingOdometerReviews.map((review) => {
                  const canConfirm =
                    review.isActive &&
                    review.serviceOdometerReading >= review.currentOdometer;
                  const ticketLabel =
                    review.repairTicketNumber ??
                    `Ticket ${review.repairTicketId.slice(0, 8)}`;

                  return (
                    <li key={review.id}>
                      <article className="grid gap-4 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(220px,1fr)_auto] md:items-center">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-[#141827]">
                              {review.plateNumber}
                            </h3>
                            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-[#344158]">
                              VRMS ticket {ticketLabel}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-[#64748b]">
                            Completed {formatRepairDate(review.occurredAt)}
                            {review.outsideShopName
                              ? ` · ${review.outsideShopName}`
                              : ""}
                          </p>
                          {!review.isActive && (
                            <p className="mt-1 text-sm text-amber-800">
                              This vehicle is inactive; dismiss the reading
                              rather than confirming it.
                            </p>
                          )}
                          {review.serviceOdometerReading <
                            review.currentOdometer && (
                            <p className="mt-1 text-sm text-red-700">
                              The service reading is below the current master
                              reading and cannot be confirmed.
                            </p>
                          )}
                        </div>

                        <dl className="grid grid-cols-2 gap-3 text-sm">
                          <div>
                            <dt className="text-xs font-medium text-[#64748b]">
                              Current master
                            </dt>
                            <dd className="mt-1 font-semibold tabular-nums text-[#141827]">
                              {review.currentOdometer.toLocaleString()} km
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs font-medium text-[#64748b]">
                              VRMS service reading
                            </dt>
                            <dd className="mt-1 font-semibold tabular-nums text-[#141827]">
                              {review.serviceOdometerReading.toLocaleString()}{" "}
                              km
                            </dd>
                          </div>
                        </dl>

                        <div className="flex flex-wrap gap-2 md:justify-end">
                          <button
                            type="button"
                            disabled={
                              !canConfirm || pendingOdometerReviewsError || odometerReviewSavingId !== null
                            }
                            onClick={() =>
                              setOdometerReviewDecision({
                                review,
                                decision: "CONFIRM",
                              })
                            }
                            className="rounded-lg bg-[#070b45] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#11175f] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
                          >
                            Confirm reading
                          </button>
                          <button
                            type="button"
                            disabled={pendingOdometerReviewsError || odometerReviewSavingId !== null}
                            onClick={() =>
                              setOdometerReviewDecision({
                                review,
                                decision: "DISMISS",
                              })
                            }
                            className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#344158] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
                          >
                            Dismiss
                          </button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          {pendingOdometerReviewCursor && !pendingOdometerReviewsLoading && !pendingOdometerReviewsError && (
            <div className="border-t border-[#edf1f6] px-5 py-3 text-right">
              <button
                type="button"
                disabled={pendingOdometerReviewsLoadingMore}
                onClick={() =>
                  void loadPendingOdometerReviews(
                    pendingOdometerReviewCursor,
                  )
                }
                className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
              >
                {pendingOdometerReviewsLoadingMore
                  ? "Loading…"
                  : "Load older readings"}
              </button>
            </div>
          )}
          </div>}
          </section>
          <BmsTripOdometerReview
            vehicles={vehicles}
            onConfirmed={async () => {
              await load(false);
            }}
          />
        </div>
      )}

      <div className="min-w-0">
        {odometerImportRows && (
          <section className="border-b border-[#dde4ef] bg-slate-50 p-5" aria-label="Odometer import preview">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141827]">Review bulk odometer update</h2>
                <p className="text-sm text-[#64748b]">
                  Review each vehicle reading. Valid rows save independently; errors leave that vehicle unchanged.
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setOdometerImportRows(null)} disabled={importing} className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#344158] disabled:opacity-60">Cancel</button>
                <button
                  type="button"
                  onClick={() => setOdometerImportConfirmOpen(true)}
                  disabled={importing || !odometerImportRows.some((row) => row.status === "READY" || row.status === "ERROR")}
                  className="rounded-lg bg-[#070b45] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {importing ? "Saving…" : "Save valid rows"}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#dde4ef] bg-white">
              <table className="min-w-[760px] w-full text-left text-xs">
                <thead className="bg-slate-100 text-[#344158]"><tr>
                  <th className="p-2">Row</th><th className="p-2">Plate Number</th><th className="p-2">Current Odometer</th><th className="p-2">New Odometer (km)</th><th className="p-2">Result</th>
                </tr></thead>
                <tbody className="divide-y divide-[#dde4ef]">{odometerImportRows.map((row, index) => {
                  const cellClass = "w-full min-w-28 rounded border border-[#c8ced8] px-2 py-1.5 text-xs";
                  return <tr key={`${row.row}-${index}`}>
                    <td className="p-2 font-semibold">{row.row}</td>
                    <td className="p-2">
                      <input
                        aria-label={`Row ${row.row} plate number`}
                        className={cellClass}
                        value={row.plateNumber}
                        onChange={(event) => updateOdometerImportRow(index, "plateNumber", event.target.value)}
                      />
                    </td>
                    <td className="p-2">{row.currentOdometer === null ? "—" : `${row.currentOdometer.toLocaleString()} km`}</td>
                    <td className="p-2">
                      <input
                        aria-label={`Row ${row.row} odometer reading`}
                        className={cellClass}
                        type="number"
                        min="1"
                        step="1"
                        value={row.odometerReading}
                        onChange={(event) => updateOdometerImportRow(index, "odometerReading", event.target.value)}
                      />
                    </td>
                    <td className={`max-w-72 p-2 ${row.status === "ERROR" ? "text-red-700" : row.status === "UPDATED" ? "text-green-700" : "text-[#344158]"}`}>
                      {row.errors.length ? row.errors.join(" ") : row.status === "READY" ? "Ready to save" : row.status === "UPDATED" ? "Updated" : "Unchanged"}
                    </td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          </section>
        )}
        {importRows && (
          <section className="border-b border-[#dde4ef] bg-slate-50 p-5" aria-label="Vehicle import preview">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141827]">Review vehicle import</h2>
                <p className="text-sm text-[#64748b]">No vehicles have been saved. Edit the rows, then save when ready.</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setImportRows(null)} disabled={importing} className="rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#344158] disabled:opacity-60">Cancel</button>
                <button type="button" onClick={() => setVehicleImportConfirmOpen(true)} disabled={loading || vehicleRecordsStale || garageFiltersStale || importing || importRows.length === 0} className="rounded-lg bg-[#070b45] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{importing ? "Saving…" : "Save vehicles"}</button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#dde4ef] bg-white">
              <table className="min-w-[1150px] w-full text-left text-xs">
                <thead className="bg-slate-100 text-[#344158]"><tr>
                  <th className="p-2">Row</th><th className="p-2">Plate Number</th><th className="p-2">Make</th><th className="p-2">Model</th><th className="p-2">Year</th><th className="p-2">Engine Type</th><th className="p-2">Truck Size/Category</th><th className="p-2">Garage Branch</th><th className="p-2">Odometer Baseline</th><th className="p-2">Validation</th>
                </tr></thead>
                <tbody className="divide-y divide-[#dde4ef]">{importRows.map((row, index) => {
                  const cellClass = "w-full min-w-24 rounded border border-[#c8ced8] px-2 py-1.5 text-xs";
                  const textCell = (field: keyof Omit<VehicleImportRow, "row" | "errors">, type = "text") => {
                    const lettersOnly = field === "make";
                    const pattern = type === "number" ? undefined : field === "plateNumber"
                      ? "[\\p{L}\\p{M}\\p{N} #,/._-]+"
                      : lettersOnly
                      ? "[\\p{L}\\p{M} .\\u2019'\\-]+"
                      : "[\\p{L}\\p{M}\\p{N} #,/.:_()&+\\u2019'\\-]+";
                    return <input aria-label={`Row ${row.row} ${field}`} className={cellClass} type={type} inputMode={type === "number" ? "numeric" : "text"} pattern={pattern} title={pattern ? "Use letters and numbers with common separators." : undefined} value={row[field]} onChange={(event) => updateImportRow(index, field, event.target.value)} />;
                  };
                  const garageIsRegistered = garages.some((garage) => garage.name.toLowerCase() === row.garageBranch.toLowerCase());
                  return <tr key={`${row.row}-${index}`}>
                    <td className="p-2 font-semibold">{row.row}</td>
                    <td className="p-2">{textCell("plateNumber")}</td>
                    <td className="p-2">{textCell("make")}</td>
                    <td className="p-2">{textCell("model")}</td>
                    <td className="p-2">{textCell("year", "number")}</td>
                    <td className="p-2">{textCell("engineType")}</td>
                    <td className="p-2">{textCell("truckSizeCategory")}</td>
                    <td className="p-2"><select aria-label={`Row ${row.row} garage branch`} className={cellClass} value={row.garageBranch} onChange={(event) => updateImportRow(index, "garageBranch", event.target.value)}>
                      {!garageIsRegistered && row.garageBranch && <option value={row.garageBranch}>{row.garageBranch} (unregistered)</option>}
                      <option value="">Select branch</option>{garages.map((garage) => <option key={garage.id} value={garage.name}>{garage.name}</option>)}
                    </select></td>
                    <td className="p-2">{textCell("odometerBaseline", "number")}</td>
                    <td className="max-w-64 p-2 text-red-700">{row.errors.length ? row.errors.join(" ") : "Ready"}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          </section>
        )}
        <div className="border-b border-[#dde4ef] p-5">
          <TableToolbar
            className="!mb-0"
            search={<SearchInput
              placeholder="Search by plate, make, model, or branch..."
              aria-label="Search vehicles by plate, make, model, or branch"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full max-w-[30rem]"
            />}
            actions={<div className="flex flex-wrap items-center gap-2">
              {canManage && <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={handleImportFile}
                />
                <input
                  ref={odometerImportInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={handleOdometerImportFile}
                />
                <div ref={fleetToolsRef} className="relative">
                  <button
                    ref={fleetToolsButtonRef}
                    type="button"
                    aria-expanded={fleetToolsOpen}
                    aria-controls="fleet-tools-menu"
                    onClick={() => setFleetToolsOpen((open) => !open)}
                    className="flex items-center gap-2 rounded-xl border border-[#c8ced8] bg-white px-4 py-2.5 text-sm font-semibold text-[#141827] transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
                  >
                    Fleet tools
                    <ChevronDown className={`h-4 w-4 transition-transform ${fleetToolsOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {fleetToolsOpen && <div id="fleet-tools-menu" className="absolute right-0 z-30 mt-2 grid w-64 gap-1 rounded-xl border border-[#dde4ef] bg-white p-2 shadow-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setFleetToolsOpen(false);
                        importInputRef.current?.click();
                      }}
                      disabled={importing || loading || vehicleRecordsStale || garageFiltersStale}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#141827] transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                      {importing ? "Working…" : "Import vehicles"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFleetToolsOpen(false);
                        odometerImportInputRef.current?.click();
                      }}
                      disabled={importing || loading || vehicleRecordsStale}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#141827] transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Gauge className="h-4 w-4" aria-hidden="true" />
                      {importing ? "Working…" : "Bulk odometer update"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFleetToolsOpen(false);
                        openManualBulkOdometer();
                      }}
                      disabled={importing || loading || vehicleRecordsStale || manualBulkOdometerSaving || vehicles.length === 0}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#141827] transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Gauge className="h-4 w-4" aria-hidden="true" />
                      Manual odometer update
                    </button>
                  </div>}
                </div>
              </>}
              <FilterDropdown
                open={showFilters}
                onToggle={() => { setOpenMenuId(null); setShowFilters((current) => !current); }}
                statuses={vehicleStatusOptions.map((filter) => filter.value)}
                statusCounts={vehicleStatusCounts}
                statusLabels={vehicleStatusLabels}
                selectedStatuses={selectedVehicleStatuses}
                onStatusChange={(statuses) => {
                  setSelectedVehicleStatuses(statuses as VehicleStatusOption[]);
                  setPage(1);
                }}
                dateFrom=""
                dateTo=""
                onDateFromChange={() => {}}
                onDateToChange={() => {}}
                onClear={() => {
                  setGarageFilter("all");
                  setSelectedVehicleStatuses([]);
                  setVehicleSort("RECENT");
                  setPage(1);
                  setShowFilters(false);
                }}
                title="Filters & sort"
                activeCount={activeVehicleFilterCount}
                showDateRange={false}
                notifyOnChange={false}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <FilterSelect
                    label="Branch"
                    ariaLabel="Filter vehicles by garage branch"
                    disabled={garageFiltersStale}
                    value={garageFilter}
                    onChange={(value) => { setGarageFilter(value); setPage(1); showToast("Vehicle filter updated."); }}
                    options={[
                      { value: "all", label: garageFiltersStale ? "All branches (unavailable)" : "All branches", count: vehicles.length },
                      ...garages.map((garage) => ({
                        value: garage.id,
                        label: garage.name,
                        count: vehicles.filter((vehicle) => vehicle.garageId === garage.id).length,
                      })),
                    ]}
                  />
                  <FilterSelect
                    label="Sort by"
                    ariaLabel="Sort vehicles"
                    value={vehicleSort}
                    onChange={(nextSort) => {
                      if (nextSort !== "RECENT" && nextSort !== "BRANCH_ASC" && nextSort !== "BRANCH_DESC") return;
                      setVehicleSort(nextSort);
                      setPage(1);
                      showToast("Vehicle sort updated.");
                    }}
                    options={[
                      { value: "RECENT", label: "Recent to old" },
                      { value: "BRANCH_ASC", label: "Branch A to Z" },
                      { value: "BRANCH_DESC", label: "Branch Z to A" },
                    ]}
                  />
                </div>
              </FilterDropdown>
            </div>}
          />
        </div>

        <DataTable<VehicleRecord>
          columns={columns}
          data={pageVehicles}
          getRowKey={(v) => v.id}
          loading={loading}
          emptyMessage={loadError.includes("Vehicles could not be")
            ? "Vehicle list could not be loaded."
            : query || activeVehicleFilterCount > 0
              ? "No vehicles match the current search and filters."
              : "No vehicles found."}
        />
        {!loading && filtered.length > pageSize && <div className="border-t border-[#dde4ef] px-5">
          <Pagination page={currentPage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
        </div>}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={canManage && showModal}
        title={modalMode === "create" ? "Create New Vehicle" : "Edit Vehicle"}
        onClose={() => setShowModal(false)}
        busy={saving}
        closeDisabled={saving}
        closeOnOverlay={!saving}
        onConfirm={handleRequestVehicleSave}
        confirmLabel={saving ? "Saving…" : "Save Vehicle"}
        size="lg"
        presentation={modalMode === "edit" ? "slide-over" : "dialog"}
        className="!max-w-xl !p-0 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden"
      >
        <div className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-600">
              {formError}
            </div>
          )}

          <FormInput
            id="vehicle-plate"
            label="Plate Number"
            validationType="plate"
            required
            error={Boolean(vehicleFieldErrors.plateNumber)}
            errorMessage={vehicleFieldErrors.plateNumber}
            value={form.plateNumber}
            onChange={(e) => updateVehicleFormField("plateNumber", e.target.value)}
            placeholder="e.g. ABC-1234"
          />

          <FormInput
            id="vehicle-make"
            label="Make"
            validationType="letters"
            required
            error={Boolean(vehicleFieldErrors.make)}
            errorMessage={vehicleFieldErrors.make}
            value={form.make}
            onChange={(e) => updateVehicleFormField("make", e.target.value)}
            placeholder="e.g. Isuzu"
          />

          <FormInput
            id="vehicle-model"
            label="Model"
            validationType="alphanumeric"
            required
            error={Boolean(vehicleFieldErrors.model)}
            errorMessage={vehicleFieldErrors.model}
            value={form.model}
            onChange={(e) => updateVehicleFormField("model", e.target.value)}
            placeholder="e.g. Elf NKR"
          />

          <div>
            <label htmlFor="vehicle-year" className="mb-1.5 block text-xs font-semibold text-[#344158]">
              Year <span className="text-red-600">*</span>
            </label>
            <div className="relative">
              <FormSelect
                id="vehicle-year"
                required
                error={Boolean(vehicleFieldErrors.year)}
                errorMessage={vehicleFieldErrors.year}
                value={form.year}
                onChange={(year) => updateVehicleFormField("year", year)}
                placeholder="Select year"
                options={[
                  ...(form.year && !vehicleYearOptions.includes(Number(form.year))
                    ? [{ value: form.year, label: form.year }]
                    : []),
                  ...vehicleYearOptions.map((year) => ({ value: String(year), label: String(year) })),
                ]}
              />
            </div>
          </div>

          <FormInput
            id="vehicle-engine-type"
            label="Engine Type"
            validationType="alphanumeric"
            required
            error={Boolean(vehicleFieldErrors.engineType)}
            errorMessage={vehicleFieldErrors.engineType}
            value={form.engineType}
            onChange={(e) => updateVehicleFormField("engineType", e.target.value)}
            placeholder="e.g. Diesel"
          />

          <FormInput
            id="vehicle-size-category"
            label="Truck Size/Category"
            validationType="alphanumeric"
            required
            error={Boolean(vehicleFieldErrors.truckSizeCategory)}
            errorMessage={vehicleFieldErrors.truckSizeCategory}
            value={form.truckSizeCategory}
            onChange={(e) => updateVehicleFormField("truckSizeCategory", e.target.value)}
            placeholder="e.g. Medium Duty"
          />

          <div>
            <p className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">Vehicle dimensions (L × W × H)</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <FormInput
                id="vehicle-dimension-length"
                label={<>Length (L){[form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim()) && <span className="ml-1 text-[var(--color-brand-danger)]">*</span>}</>}
                value={form.dimensionLength}
                error={Boolean(vehicleFieldErrors.dimensionLength)}
                errorMessage={vehicleFieldErrors.dimensionLength}
                onChange={(e) => updateVehicleFormField("dimensionLength", e.target.value)}
                placeholder="e.g. 14 or 7'5\u2033"
                inputMode="text"
              />
              <FormInput
                id="vehicle-dimension-width"
                label={<>Width (W){[form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim()) && <span className="ml-1 text-[var(--color-brand-danger)]">*</span>}</>}
                value={form.dimensionWidth}
                error={Boolean(vehicleFieldErrors.dimensionWidth)}
                errorMessage={vehicleFieldErrors.dimensionWidth}
                onChange={(e) => updateVehicleFormField("dimensionWidth", e.target.value)}
                placeholder="e.g. 6"
                inputMode="decimal"
              />
              <FormInput
                id="vehicle-dimension-height"
                label={<>Height (H){[form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim()) && <span className="ml-1 text-[var(--color-brand-danger)]">*</span>}</>}
                value={form.dimensionHeight}
                error={Boolean(vehicleFieldErrors.dimensionHeight)}
                errorMessage={vehicleFieldErrors.dimensionHeight}
                onChange={(e) => updateVehicleFormField("dimensionHeight", e.target.value)}
                placeholder="e.g. 7"
                inputMode="decimal"
              />
              <div>
                <label htmlFor="vehicle-dimension-unit" className="mb-1.5 block text-xs font-semibold text-[#344158]">Unit{[form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim()) && <span className="ml-1 text-[var(--color-brand-danger)]">*</span>}</label>
                <FormSelect
                  id="vehicle-dimension-unit"
                  required={[form.dimensionLength, form.dimensionWidth, form.dimensionHeight].some((value) => value.trim())}
                  value={form.dimensionUnit}
                  error={Boolean(vehicleFieldErrors.dimensionUnit)}
                  errorMessage={vehicleFieldErrors.dimensionUnit}
                  onChange={(dimensionUnit) => updateVehicleFormField("dimensionUnit", dimensionUnit)}
                  placeholder="Select unit"
                  options={[
                    { value: "FT", label: "Feet (ft)" },
                    { value: "IN", label: "Inches (in)" },
                    { value: "M", label: "Meters (m)" },
                    { value: "CM", label: "Centimeters (cm)" },
                  ]}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Enter all three values or leave all blank. For feet and inches, enter the length like 7'5″ and select Feet.</p>
          </div>

          <div>
            <label htmlFor="vehicle-garage" className="mb-1.5 block text-xs font-semibold text-[#344158]">
              Garage Branch <span className="text-red-600">*</span>
            </label>
            <FormSelect
              id="vehicle-garage"
              required
              error={Boolean(vehicleFieldErrors.garageId)}
              errorMessage={vehicleFieldErrors.garageId}
              value={form.garageId}
              onChange={(garageId) => updateVehicleFormField("garageId", garageId)}
              placeholder="Select a garage branch"
              options={garages.map((garage) => ({ value: garage.id, label: garage.name }))}
            />
          </div>

          {modalMode === "create" && (
            <FormInput
              id="vehicle-odometer"
              label="Initial Odometer Baseline (km)"
              type="number"
              min={0}
              max={2147483647}
              step={1}
              required
              error={Boolean(vehicleFieldErrors.odometer)}
              errorMessage={vehicleFieldErrors.odometer}
              value={form.odometer}
              onChange={(e) => updateVehicleFormField("odometer", e.target.value)}
            />
          )}

        </div>
      </Modal>

      <Modal
        isOpen={canManage && maintenanceDefaultsVehicle !== null}
        title={
          maintenanceDefaultsVehicle
            ? `Maintenance Defaults — ${maintenanceDefaultsVehicle.plateNumber}`
            : "Maintenance Defaults"
        }
        onClose={() => setMaintenanceDefaultsVehicle(null)}
        busy={maintenanceDefaultsSaving}
        closeDisabled={maintenanceDefaultsSaving}
        closeOnOverlay={!maintenanceDefaultsSaving}
        onConfirm={handleRequestSaveMaintenanceDefaults}
        confirmLabel={maintenanceDefaultsSaving ? "Saving…" : "Save Defaults"}
        size="lg"
        presentation="slide-over"
        className="!max-w-4xl !p-0 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden"
      >
        {maintenanceDefaultsLoading ? (
          <p className="py-8 text-center text-sm text-[#64748b]">
            Loading vehicle maintenance defaults…
          </p>
        ) : maintenanceDefaultsError && !maintenanceDefaults ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700"
          >
            {maintenanceDefaultsError}
          </div>
        ) : maintenanceDefaults ? (
          <div className="space-y-5">
            {maintenanceDefaultsError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700"
              >
                {maintenanceDefaultsError}
              </div>
            )}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#141827]">
                  Vehicle base default
                </h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  Used when no value is configured for the selected checklist
                  type. Leave both blank to require Custom values.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormInput
                  id="vehicle-default-interval"
                  label="Default interval (km)"
                  type="number"
                  min={1}
                  max={2147483647}
                  step={1}
                  value={baseIntervalKm}
                  onChange={(event) => setBaseIntervalKm(event.target.value)}
                  placeholder="e.g. 5000"
                />
                <FormInput
                  id="vehicle-default-buffer"
                  label="Default buffer (km)"
                  type="number"
                  min={0}
                  max={2147483647}
                  step={1}
                  value={baseBufferDistanceKm}
                  onChange={(event) =>
                    setBaseBufferDistanceKm(event.target.value)
                  }
                  placeholder="e.g. 500"
                />
              </div>
            </section>

            <section className="space-y-3 border-t border-[#dde4ef] pt-4">
              <div>
                <h3 className="text-sm font-bold text-[#141827]">
                  Checklist-type overrides
                </h3>
                <p className="mt-1 text-xs text-[#64748b]">
                  Configure only types that differ from the vehicle base.
                  Leave both fields blank to inherit it.
                </p>
              </div>
              {maintenanceDefaults.categories.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-[#64748b]">
                  No active checklist types are available. Add a checklist
                  template before configuring type-specific defaults.
                </p>
              ) : (
                <div className="max-h-[30rem] overflow-auto rounded-lg border border-[#dde4ef]">
                  <table className="w-full min-w-[34rem] text-left text-sm">
                    <thead className="sticky top-0 bg-slate-100 text-xs font-semibold uppercase tracking-wide text-[#64748b]">
                      <tr>
                        <th className="p-3">Checklist type</th>
                        <th className="p-3">Interval override (km)</th>
                        <th className="p-3">Buffer override (km)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dde4ef]">
                      {maintenanceDefaults.categories.map((category) => {
                        const values = categoryOverrideInputs[
                          category.checklistTemplateId
                        ] ?? { intervalKm: "", bufferDistanceKm: "" };
                        return (
                          <tr key={category.checklistTemplateId}>
                            <th className="p-3 font-semibold text-[#141827]">
                              {category.type}
                            </th>
                            <td className="p-3">
                              <input
                                aria-label={`${category.type} interval override in km`}
                                type="number"
                                min={1}
                                max={2147483647}
                                step={1}
                                value={values.intervalKm}
                                onChange={(event) =>
                                  setCategoryOverrideInputs((current) => ({
                                    ...current,
                                    [category.checklistTemplateId]: {
                                      ...values,
                                      intervalKm: event.target.value,
                                    },
                                  }))
                                }
                                placeholder="Inherit base"
                                className="h-10 w-full rounded-lg border border-[#c8ced8] bg-white px-3 text-sm text-[#141827] outline-none focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10"
                              />
                            </td>
                            <td className="p-3">
                              <input
                                aria-label={`${category.type} buffer override in km`}
                                type="number"
                                min={0}
                                max={2147483647}
                                step={1}
                                value={values.bufferDistanceKm}
                                onChange={(event) =>
                                  setCategoryOverrideInputs((current) => ({
                                    ...current,
                                    [category.checklistTemplateId]: {
                                      ...values,
                                      bufferDistanceKm: event.target.value,
                                    },
                                  }))
                                }
                                placeholder="Inherit base"
                                className="h-10 w-full rounded-lg border border-[#c8ced8] bg-white px-3 text-sm text-[#141827] outline-none focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <p className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-900">
              Defaults affect newly created schedules only. Existing schedules
              keep their saved interval, buffer, and due threshold.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={canManage && odometerVehicle !== null}
        title={odometerVehicle ? `Update Odometer — ${odometerVehicle.plateNumber}` : "Update Odometer"}
        onClose={() => {
          setOdometerConfirmOpen(false);
          setOdometerVehicle(null);
        }}
        busy={odometerSaving}
        closeDisabled={odometerSaving}
        closeOnOverlay={!odometerSaving}
        onConfirm={handleOdometerUpdate}
        confirmLabel={odometerSaving ? "Updating…" : "Update Odometer"}
        size="sm"
        presentation="slide-over"
      >
        {odometerVehicle && (
          <div className="space-y-4">
            <p className="text-sm text-[#64748b]">
              Current reading: <strong className="text-[#141827]">{odometerVehicle.odometer.toLocaleString()} km</strong>
            </p>
            {odometerError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-600">
                {odometerError}
              </div>
            )}
            <FormInput
              id="vehicle-odometer-update"
              label="New odometer reading (km)"
              type="number"
              min={1}
              max={2147483647}
              step={1}
              required
              autoFocus
              value={odometerInput}
              onChange={(event) => setOdometerInput(event.target.value)}
              helperText="The reading must be equal to or greater than the current value."
            />
          </div>
        )}
      </Modal>

      <ConfirmationModal
        isOpen={odometerConfirmOpen}
        title="Confirm odometer change"
        message={
          odometerVehicle ? (
            <p>
              Update <strong>{odometerVehicle.plateNumber}</strong> from{" "}
              <strong>{odometerVehicle.odometer.toLocaleString()} km</strong>{" "}
              to{" "}
              <strong>{Number(odometerInput).toLocaleString()} km</strong>?
            </p>
          ) : null
        }
        confirmLabel={odometerSaving ? "Updating…" : "Confirm update"}
        busy={odometerSaving}
        onConfirm={() => void confirmOdometerUpdate()}
        onCancel={() => setOdometerConfirmOpen(false)}
      />

      <ConfirmationModal
        isOpen={isOperations && retirementDecision !== null}
        title={
          retirementDecision?.decision === "DECLINED"
            ? "Decline VRMS retirement request"
            : "Approve vehicle retirement"
        }
        message={
          retirementDecision?.decision === "DECLINED" ? (
            <div className="space-y-3 text-left">
              <p>
                Decline the retirement request for{" "}
                <strong>{retirementDecision.request.vehiclePlate}</strong> and
                send the reason to VRMS.
              </p>
              <label className="block text-sm font-semibold" htmlFor="retirement-decision-reason">
                Reason for declining <span className="text-red-600">*</span>
              </label>
              <textarea
                id="retirement-decision-reason"
                aria-label="Reason for declining retirement request"
                maxLength={500}
                rows={3}
                required
                value={retirementDecisionReason}
                onChange={(event) => {
                  setRetirementDecisionReason(event.target.value);
                  setRetirementDecisionError("");
                }}
                className="w-full rounded-lg border border-[#c8ced8] p-3 text-sm"
              />
              {retirementDecisionError && (
                <p role="alert" className="text-sm text-red-700">
                  {retirementDecisionError}
                </p>
              )}
            </div>
          ) : retirementDecision ? (
            <div className="space-y-3">
              <p>
                Retire <strong>{retirementDecision.request.vehiclePlate}</strong>{" "}
                based on VRMS ticket{" "}
                <strong>{retirementDecision.request.repairTicketNumber}</strong>?
              </p>
              <p className="text-sm text-[#64748b]">
                This deactivates the VMMS vehicle. Approval is blocked if another VRMS repair remains open.
              </p>
              {retirementDecisionError && (
                <p role="alert" className="text-sm text-red-700">
                  {retirementDecisionError}
                </p>
              )}
            </div>
          ) : null
        }
        confirmLabel={
          retirementSavingRequestId
            ? "Saving…"
            : retirementDecision?.decision === "DECLINED"
              ? "Send decline"
              : "Approve retirement"
        }
        confirmDisabled={
          retirementDecision?.decision === "DECLINED" &&
          !retirementDecisionReason.trim()
        }
        variant={
          retirementDecision?.decision === "DECLINED" ? "danger" : "primary"
        }
        busy={retirementSavingRequestId !== null}
        onConfirm={() => void handleRetirementDecision()}
        onCancel={() => {
          setRetirementDecision(null);
          setRetirementDecisionReason("");
          setRetirementDecisionError("");
        }}
      />

      <ConfirmationModal
        isOpen={isOperations && odometerReviewDecision !== null}
        title={
          odometerReviewDecision?.decision === "DISMISS"
            ? "Dismiss service reading"
            : "Confirm service reading"
        }
        message={
          odometerReviewDecision?.decision === "DISMISS" ? (
            <p>
              Dismiss the reading from VRMS ticket{" "}
              <strong>
                {odometerReviewDecision.review.repairTicketNumber ??
                  odometerReviewDecision.review.repairTicketId}
              </strong>
              ? The vehicle master odometer will remain unchanged.
            </p>
          ) : odometerReviewDecision ? (
            <p>
              Confirm{" "}
              <strong>
                {odometerReviewDecision.review.serviceOdometerReading.toLocaleString()}{" "}
                km
              </strong>{" "}
              from VRMS ticket{" "}
              <strong>
                {odometerReviewDecision.review.repairTicketNumber ??
                  odometerReviewDecision.review.repairTicketId}
              </strong>{" "}
              for <strong>{odometerReviewDecision.review.plateNumber}</strong>?
              The Operations odometer workflow will update the vehicle master
              and audit the change.
            </p>
          ) : null
        }
        confirmLabel={
          odometerReviewSavingId
            ? "Saving…"
            : odometerReviewDecision?.decision === "DISMISS"
              ? "Dismiss reading"
              : "Confirm and update"
        }
        variant={
          odometerReviewDecision?.decision === "DISMISS" ? "danger" : "primary"
        }
        busy={odometerReviewSavingId !== null}
        onConfirm={() => void handleOdometerReviewDecision()}
        onCancel={() => setOdometerReviewDecision(null)}
      />

      {/* Vehicle Details */}
      <Modal
        isOpen={vehicleDetails !== null}
        title={vehicleDetails ? `Vehicle Details — ${vehicleDetails.plateNumber}` : "Vehicle Details"}
        onClose={closeVehicleDetails}
        footer={(
          <div className="flex justify-end">
            <button
              type="button"
              onClick={closeVehicleDetails}
              className="rounded-lg bg-[#070b45] px-4 py-2 text-sm font-semibold text-white hover:bg-[#11175f]"
            >
              Close
            </button>
          </div>
        )}
        size="lg"
        presentation="slide-over"
        className="!max-w-4xl !p-0 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden"
      >
        {vehicleDetails && (
          <>
            <div className="sticky top-0 z-10 -mx-6 -mt-4 mb-4 flex items-center gap-2 border-b border-[#dde4ef] bg-white px-3 py-3">
              <button
                type="button"
                aria-label="Slide to previous detail sections"
                title="Previous sections"
                disabled={!canSlideDetailsLeft}
                onClick={() => vehicleDetailsNavRef.current?.scrollBy({ left: -220, behavior: "smooth" })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#c8ced8] text-[#344158] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div
                ref={vehicleDetailsNavRef}
                className="min-w-0 flex-1 overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                role="group"
                aria-label="Vehicle detail sections"
              >
                <div className="flex w-max gap-2">
              {[
                { id: "overview" as const, label: "Overview" },
                { id: "maintenance" as const, label: "Maintenance" },
                { id: "workOrders" as const, label: `Work orders${activeMaintenanceWorkOrders.length + queuedMaintenanceWorkOrders.length ? ` (${activeMaintenanceWorkOrders.length + queuedMaintenanceWorkOrders.length})` : ""}` },
                { id: "repairs" as const, label: `Repair history${repairHistory?.items.length ? ` (${repairHistory.items.length})` : ""}` },
                ...(canViewAudit ? [{ id: "audit" as const, label: `Audit history${auditEntries.length ? ` (${auditEntries.length})` : ""}` }] : []),
              ].map((section) => (
                <button
                  key={section.id}
                  type="button"
                  aria-pressed={vehicleDetailsSection === section.id}
                  onClick={() => setVehicleDetailsSection(section.id)}
                  className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45] ${
                    vehicleDetailsSection === section.id
                      ? "bg-[#070b45] text-white"
                      : "text-[#344158] hover:bg-slate-100"
                  }`}
                >
                  {section.label}
                  {section.id === "audit" && unreadAuditEntryCount > 0 && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                      {unreadAuditEntryCount} new
                    </span>
                  )}
                </button>
              ))}
                </div>
              </div>
              <button
                type="button"
                aria-label="Slide to next detail sections"
                title="Next sections"
                disabled={!canSlideDetailsRight}
                onClick={() => vehicleDetailsNavRef.current?.scrollBy({ left: 220, behavior: "smooth" })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#c8ced8] text-[#344158] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div ref={vehicleAuditScrollRef} className="max-h-[calc(100dvh-12rem)] overflow-y-auto overscroll-contain pr-1">
            {vehicleDetailsSection === "overview" && <>
            <h3 className="mb-2 text-sm font-bold text-[#141827]">Vehicle information</h3>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              {[
                { label: "Plate Number", value: vehicleDetails.plateNumber },
                { label: "Make", value: vehicleDetails.make || "Not recorded" },
                { label: "Model", value: vehicleDetails.model },
                { label: "Year", value: vehicleDetails.year ?? "Not recorded" },
                { label: "Engine Type", value: vehicleDetails.engineType || "Not recorded" },
                { label: "Truck Size/Category", value: vehicleDetails.truckSizeCategory || "Not recorded" },
                { label: "Garage Branch", value: vehicleDetails.garageName || "Unassigned" },
                { label: "Odometer Reading", value: `${Number(vehicleDetails.odometer).toLocaleString()} km` },
                {
                  label: "Vehicle Status",
                  value: maintenanceWorkOrdersLoading && vehicleDetails.status === "AVAILABLE"
                    ? <span role="status" className="text-sm font-medium text-[#64748b]">Checking active work orders…</span>
                    : maintenanceWorkOrdersError && vehicleDetails.status === "AVAILABLE"
                      ? <span className="text-sm font-medium text-amber-800">Could not verify active work orders</span>
                      : <StatusBadge status={(vehicleDetailsStatus ?? vehicleDetails.status).replace(/_/g, " ")} />,
                },
                ...(activeMaintenanceWorkOrders.length > 0
                  ? [{
                      label: vehicleDetailsStatus === "UNDER_REPAIR" ? "Maintenance estimate" : "Expected return",
                      value: <span>
                        <span className="block">{latestMaintenanceReturn ? formatRepairDate(latestMaintenanceReturn) : "Not estimated"}</span>
                        <span className="mt-0.5 block text-xs font-normal text-[#64748b]">
                          {vehicleDetailsStatus === "UNDER_REPAIR"
                            ? "Vehicle availability remains governed by the active VRMS repair."
                            : latestMaintenanceReturn
                              ? "Vehicle expected to remain unavailable through this date."
                              : "Active work order estimate is missing."}
                        </span>
                        {returnWorkOrders.map((schedule) => schedule.workOrderNumber && (
                          <span key={schedule.id} className="mt-0.5 block text-xs font-normal text-[#64748b]">{schedule.workOrderNumber}</span>
                        ))}
                      </span>,
                    }]
                  : []),
                { label: "Fleet Status", value: <StatusBadge status={vehicleDetails.isActive ? "Active" : "Inactive"} /> },
              ].map(({ label, value }) => (
                <div key={label} className="border-b border-[#edf1f6] py-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">{label}</dt>
                  <dd className="mt-1 break-words text-sm font-semibold text-[#141827]">{value}</dd>
                </div>
              ))}
            </dl>
            </>}

            {vehicleDetailsSection === "maintenance" && <div className="space-y-6">
              <section aria-labelledby="vehicle-next-maintenance-title">
                <h3 id="vehicle-next-maintenance-title" className="text-sm font-bold text-[#141827]">Next scheduled maintenance</h3>
                {maintenanceWorkOrdersLoading ? (
                  <p className="py-4 text-sm text-[#64748b]" role="status">Loading maintenance schedules…</p>
                ) : maintenanceWorkOrdersError ? (
                  <p className="py-4 text-sm text-red-700" role="alert">Could not load maintenance schedules. Close and reopen this vehicle to retry.</p>
                ) : !nextMaintenanceSchedule ? (
                  <p className="mt-2 rounded-lg bg-slate-50 p-4 text-sm text-[#64748b]">No pending, due, or overdue maintenance schedule was found.</p>
                ) : (
                  <div className="mt-2 rounded-lg border border-[#dde4ef] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#141827]">{nextMaintenanceSchedule.title}</p>
                        {nextMaintenanceSchedule.workOrderNumber && <p className="mt-1 text-xs text-[#64748b]">{nextMaintenanceSchedule.workOrderNumber}</p>}
                      </div>
                      <StatusBadge status={nextMaintenanceSchedule.status.replace(/_/g, " ")} />
                    </div>
                    <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                      {(nextMaintenanceSchedule.dueDate ?? nextMaintenanceSchedule.targetDueDate) && (
                        <div>
                          <dt className="text-xs text-[#64748b]">Due date</dt>
                          <dd className="mt-1 font-semibold text-[#141827]">{formatRepairDate(nextMaintenanceSchedule.dueDate ?? nextMaintenanceSchedule.targetDueDate ?? null)}</dd>
                        </div>
                      )}
                      {nextMaintenanceSchedule.dueOdometer != null && (
                        <div>
                          <dt className="text-xs text-[#64748b]">Due odometer</dt>
                          <dd className="mt-1 font-semibold text-[#141827]">
                            {nextMaintenanceSchedule.dueOdometer.toLocaleString()} km
                            <span className="ml-1 font-normal text-[#64748b]">
                              ({nextMaintenanceSchedule.dueOdometer >= Number(vehicleDetails.odometer)
                                ? `${(nextMaintenanceSchedule.dueOdometer - Number(vehicleDetails.odometer)).toLocaleString()} km remaining`
                                : `${(Number(vehicleDetails.odometer) - nextMaintenanceSchedule.dueOdometer).toLocaleString()} km past due`})
                            </span>
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}
              </section>

              <section className="border-t border-[#dde4ef] pt-5" aria-labelledby="vehicle-maintenance-defaults-title">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 id="vehicle-maintenance-defaults-title" className="text-sm font-bold text-[#141827]">Vehicle maintenance defaults</h3>
                    <p className="mt-1 text-xs text-[#64748b]">Applied to future odometer-based schedules; existing schedule thresholds stay unchanged.</p>
                  </div>
                  {canManage && vehicleDetails.isActive && (
                    <button
                      type="button"
                      onClick={() => {
                        void openMaintenanceDefaults(vehicleDetails);
                        closeVehicleDetails();
                      }}
                      className="rounded-lg border border-[#c8ced8] px-3 py-2 text-xs font-semibold text-[#344158] hover:bg-slate-50"
                    >
                      Edit defaults
                    </button>
                  )}
                </div>
                {vehicleDetailsDefaultsLoading ? (
                  <p className="py-4 text-sm text-[#64748b]" role="status">Loading vehicle defaults…</p>
                ) : vehicleDetailsDefaultsError ? (
                  <p className="py-4 text-sm text-red-700" role="alert">Could not load vehicle maintenance defaults.</p>
                ) : vehicleDetailsDefaults ? (
                  <>
                    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-lg bg-slate-50 p-3">
                        <dt className="text-xs text-[#64748b]">Base interval</dt>
                        <dd className="mt-1 text-sm font-semibold text-[#141827]">{vehicleDetailsDefaults.baseIntervalKm == null ? "Not configured" : `${vehicleDetailsDefaults.baseIntervalKm.toLocaleString()} km`}</dd>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3">
                        <dt className="text-xs text-[#64748b]">Base buffer</dt>
                        <dd className="mt-1 text-sm font-semibold text-[#141827]">{vehicleDetailsDefaults.baseBufferDistanceKm == null ? "Not configured" : `${vehicleDetailsDefaults.baseBufferDistanceKm.toLocaleString()} km`}</dd>
                      </div>
                    </dl>
                    <div className="mt-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">Checklist-type overrides</h4>
                      {vehicleDetailsDefaults.categories.filter((category) => category.intervalKm != null && category.bufferDistanceKm != null).length === 0 ? (
                        <p className="mt-1 text-sm text-[#64748b]">No overrides; applicable schedules use the base default or custom values.</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-[#edf1f6]">
                          {vehicleDetailsDefaults.categories.filter((category) => category.intervalKm != null && category.bufferDistanceKm != null).map((category) => (
                            <li key={category.checklistTemplateId} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                              <span className="font-medium text-[#344158]">{category.type}</span>
                              <span className="text-[#141827]">{category.intervalKm?.toLocaleString()} km interval · {category.bufferDistanceKm?.toLocaleString()} km buffer</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                ) : null}
              </section>

            </div>}

            {vehicleDetailsSection === "workOrders" && <section
              className="mt-6 border-t border-[#dde4ef] pt-5"
              aria-labelledby="vehicle-maintenance-work-orders-title"
            >
              <h3
                id="vehicle-maintenance-work-orders-title"
                className="text-sm font-bold uppercase tracking-wide text-[#141827]"
              >
                Maintenance Work Orders
              </h3>
              <p className="mt-1 text-xs text-[#64748b]">
                Active work stays separate from scheduled work waiting to start.
              </p>
              {maintenanceWorkOrdersLoading ? (
                <p className="py-4 text-sm text-[#64748b]" role="status">
                  Loading maintenance work orders…
                </p>
              ) : maintenanceWorkOrdersError ? (
                <p className="py-4 text-sm text-red-700" role="alert">
                  Could not load maintenance work orders. Try closing and reopening this vehicle.
                </p>
              ) : activeMaintenanceWorkOrders.length === 0 && queuedMaintenanceWorkOrders.length === 0 ? (
                <p className="py-4 text-sm text-[#64748b]">
                  No open maintenance work orders were found for this vehicle.
                </p>
              ) : (
                <>
                  {activeMaintenanceWorkOrders.length > 0 && <>
                    <h4 className="mt-4 text-sm font-semibold text-[#141827]">Active work</h4>
                    <ul className="mt-1 divide-y divide-[#dde4ef]">
                  {activeMaintenanceWorkOrders.map((workOrder) => (
                    <li
                      key={workOrder.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-[#141827]">
                          {workOrder.workOrderNumber ?? workOrder.id}
                        </p>
                        <p className="mt-1 break-words text-sm text-[#344158]">
                          {workOrder.title}
                        </p>
                        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#64748b]">
                          <div><dt className="inline font-semibold">Assigned mechanic: </dt><dd className="inline">{workOrder.assignedMechanicEmail || workOrder.assignedDriver || "Unassigned"}</dd></div>
                          <div><dt className="inline font-semibold">Scheduled: </dt><dd className="inline">{formatRepairDate(workOrder.date)}</dd></div>
                          {workOrder.priority && <div><dt className="inline font-semibold">Priority: </dt><dd className="inline">{workOrder.priority}</dd></div>}
                          {workOrder.odometerReading && <div><dt className="inline font-semibold">Service reading: </dt><dd className="inline">{workOrder.odometerReading} km</dd></div>}
                        </dl>
                      </div>
                      <StatusBadge
                        status={
                          workOrder.status === "DONE"
                            ? "Awaiting Review"
                            : workOrder.status.replace(/_/g, " ")
                        }
                      />
                    </li>
                  ))}
                    </ul>
                  </>}
                  {queuedMaintenanceWorkOrders.length > 0 && <>
                    <h4 className="mt-5 text-sm font-semibold text-[#141827]">Scheduled work</h4>
                    <ul className="mt-1 divide-y divide-[#dde4ef]">
                      {queuedMaintenanceWorkOrders.map((workOrder) => {
                        const blockers = activeMaintenanceWorkOrders;
                        const blocker = blockers[0];
                        const dueDetail = workOrder.triggerType === "ODOMETER"
                          ? null
                          : workOrder.dueDate || workOrder.targetDueDate
                            ? `Due by ${formatRepairDate(workOrder.dueDate ?? workOrder.targetDueDate ?? "")}`
                            : null;
                        return (
                          <li key={workOrder.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold text-[#141827]">
                                {workOrder.workOrderNumber ?? workOrder.id}
                              </p>
                              <p className="mt-1 break-words text-sm text-[#344158]">{workOrder.title}</p>
                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#64748b]">
                                {dueDetail && <span>{dueDetail}</span>}
                                {workOrder.triggerType && <span>{workOrder.triggerType === "ODOMETER" ? "Odometer-based" : workOrder.triggerType === "TIME" ? "Time-based" : "Manual"}</span>}
                                {blocker && <span>
                                  {blockers.length > 1
                                    ? `Waiting for ${blockers.length} active work orders to close, including ${blocker.workOrderNumber ?? "the first order"} (${activeWorkOrderStatusLabel(blocker)})`
                                    : `Waiting for ${blocker.workOrderNumber ?? "an active work order"} to close (${activeWorkOrderStatusLabel(blocker)})`}
                                </span>}
                              </div>
                            </div>
                            <StatusBadge status={workOrder.status.replace(/_/g, " ")} />
                          </li>
                        );
                      })}
                    </ul>
                  </>}
                  {activeMaintenanceWorkOrders[0] && <p className="mt-3 text-xs text-[#64748b]">
                    Work orders remain queued in their current status. Starting one does not change its due date or trigger.
                  </p>}
                  <Link
                    to={`/work-orders?search=${encodeURIComponent(vehicleDetails?.plateNumber ?? "")}`}
                    className="mt-4 inline-flex rounded-lg font-semibold text-[#1a1f6e] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]"
                  >View all work orders</Link>
                </>
              )}
            </section>}

            {vehicleDetailsSection === "repairs" && <section
              className="mt-6 border-t border-[#dde4ef] pt-5"
              aria-labelledby="vehicle-repair-history-title"
            >
              <h3
                id="vehicle-repair-history-title"
                className="text-sm font-bold uppercase tracking-wide text-[#141827]"
              >
                VRMS Repair History
              </h3>
              <p className="mt-1 text-xs text-[#64748b]">
                Records are read from VRMS; VMMS does not store a repair-history copy.
              </p>
              {repairHistoryLoading ? (
                <p className="py-4 text-sm text-[#64748b]" role="status">
                  Loading VRMS repair history…
                </p>
              ) : repairHistoryError && !repairHistory?.items.length ? (
                <p className="py-4 text-sm text-red-700" role="alert">
                  Could not load repair history from VRMS. Try closing and reopening this vehicle.
                </p>
              ) : !repairHistory?.items.length ? (
                <p className="py-4 text-sm text-[#64748b]">
                  No VRMS repairs are recorded for this vehicle.
                </p>
              ) : (
                <ol className="mt-2 divide-y divide-[#dde4ef]">
                  {repairHistory.items.map((repair, index) => (
                    <li
                      key={repair.repairTicketId ?? repair.repairTicketNumber ?? index}
                      className="py-4"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <span className="text-sm font-semibold text-[#141827]">
                          {repair.repairTicketNumber ?? "VRMS repair"}
                        </span>
                        <span className="text-xs text-[#64748b]">
                          {formatRepairDate(repair.openedAt)}
                          {repair.closedAt
                            ? ` – ${formatRepairDate(repair.closedAt)}`
                            : ""}
                        </span>
                      </div>
                      {repair.issues.length > 0 && (
                        <p className="mt-2 text-sm text-[#344158]">
                          <span className="font-semibold">Issues:</span>{" "}
                          {repair.issues.join(", ")}
                        </p>
                      )}
                      {repair.partsUsed.length > 0 && (
                        <p className="mt-1 text-sm text-[#344158]">
                          <span className="font-semibold">Parts used:</span>{" "}
                          {repair.partsUsed.join(", ")}
                        </p>
                      )}
                      {repair.repairPersonnel.length > 0 && (
                        <p className="mt-1 text-sm text-[#344158]">
                          <span className="font-semibold">Work performed by:</span>{" "}
                          {repair.repairPersonnel.join(", ")}
                        </p>
                      )}
                      {repair.provider && (
                        <p className="mt-1 text-sm text-[#344158]">
                          <span className="font-semibold">Provider:</span>{" "}
                          {repair.provider}
                        </p>
                      )}
                      {repair.totalRepairCost !== undefined && (
                        <p className="mt-1 text-sm font-semibold text-[#141827]">
                          Total repair cost:{" "}
                          {repair.totalRepairCost == null
                            ? "Not recorded"
                            : Number(repair.totalRepairCost).toLocaleString(
                                undefined,
                                { style: "currency", currency: "PHP" },
                              )}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {repairHistoryError && repairHistory?.items.length ? (
                <p className="py-2 text-sm text-red-700" role="alert">
                  Could not load more repair history.
                </p>
              ) : null}
              {repairHistory?.nextCursor && (
                <button
                  type="button"
                  onClick={() => void loadMoreRepairHistory()}
                  disabled={repairHistoryLoadingMore}
                  className="mt-2 rounded-lg border border-[#c8ced8] px-3 py-2 text-sm font-semibold text-[#141827] hover:bg-slate-50 disabled:opacity-60"
                >
                  {repairHistoryLoadingMore
                    ? "Loading older repairs…"
                    : "Load older repairs"}
                </button>
              )}
            </section>}

            {canViewAudit && vehicleDetailsSection === "audit" && (
              <section className="mt-6 border-t border-[#dde4ef] pt-5" aria-labelledby="vehicle-audit-title">
                <h3 id="vehicle-audit-title" className="text-sm font-bold uppercase tracking-wide text-[#141827]">Audit History</h3>
                {auditLoading ? (
                  <p className="py-4 text-sm text-[#64748b]">Loading audit history…</p>
                ) : auditError ? (
                  <p className="py-4 text-sm text-red-700" role="alert">Could not load audit history.</p>
                ) : auditEntries.length === 0 ? (
                  <p className="py-4 text-sm text-[#64748b]">No vehicle edits have been recorded.</p>
                ) : (
                  <ol ref={vehicleAuditListRef} className="mt-2 divide-y divide-[#dde4ef]">
                    {visibleVehicleAuditEntries.map((entry) => (
                      <li
                        key={entry.id}
                        data-vehicle-audit-entry-id={entry.id}
                        className="relative py-3 pl-5"
                      >
                        {!readVehicleAuditEntryIds.has(`${vehicleDetails.id}:${entry.id}`) && (
                          <span className="absolute left-1 top-4 h-2 w-2 rounded-full bg-amber-600" aria-label="Unviewed activity" role="img" />
                        )}
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="text-sm font-semibold text-[#141827]">{entry.fieldName.replace(/([A-Z])/g, " $1")}</span>
                          <time className="text-xs text-[#64748b]" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
                        </div>
                        <p className="mt-1 break-words text-sm text-[#344158]">
                          {entry.previousValue ?? "Empty"} <span aria-label="changed to">→</span> {entry.newValue ?? "Empty"}
                        </p>
                        <p className="mt-1 text-xs text-[#64748b]">Edited by {entry.email}</p>
                      </li>
                    ))}
                  </ol>
                )}
                {auditEntries.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllVehicleAuditEntries((current) => !current)}
                    className="mt-3 rounded-lg border border-[#c8ced8] px-3 py-2 text-sm font-semibold text-[#344158] hover:bg-slate-50"
                  >
                    {showAllVehicleAuditEntries ? "Show latest 10" : `Show all ${auditEntries.length} entries`}
                  </button>
                )}
              </section>
            )}
            </div>
          </>
        )}
      </Modal>

      {/* Manual Bulk Odometer Update */}
      <Modal
        isOpen={canManage && isManualBulkOdometerOpen}
        title="Manual odometer update"
        onClose={() => !manualBulkOdometerSaving && setIsManualBulkOdometerOpen(false)}
        closeDisabled={manualBulkOdometerSaving}
        closeOnOverlay={!manualBulkOdometerSaving}
        footer={(
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsManualBulkOdometerOpen(false)}
              disabled={manualBulkOdometerSaving}
              className="rounded-xl border border-[#c8ced8] px-4 py-2.5 text-sm font-semibold text-[#344158] transition hover:bg-slate-50 disabled:opacity-60"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleRequestSaveManualBulkOdometer}
              disabled={loading || vehicleRecordsStale || manualBulkOdometerSaving || manualBulkOdometerRows.length === 0}
              className="rounded-xl bg-[#070b45] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#11175f] disabled:opacity-60"
            >
              {manualBulkOdometerSaving ? "Saving..." : "Save odometer updates"}
            </button>
          </div>
        )}
        size="lg"
        className="!max-w-6xl !p-0 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden"
      >
        <div className="flex min-h-0 flex-col gap-4 px-6 py-5">
          <p className="text-sm text-[#64748b]">
            Update odometer readings for all vehicles in one place. Enter new readings only for vehicles that changed. Select Save odometer updates to check rows; unchanged and invalid rows are skipped or flagged.
          </p>
          <div className="min-h-0 overflow-auto rounded-xl border border-[#dde4ef]">
            <table className="w-full min-w-[48rem] border-collapse text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-left">
                <tr className="border-b border-[#dde4ef] text-xs font-semibold uppercase tracking-wide text-[#64748b]">
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Current (km)</th>
                  <th className="px-4 py-3">New reading (km) (Optional)</th>
                  <th className="px-4 py-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {manualBulkOdometerRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-[#64748b]">
                      No vehicles available to update.
                    </td>
                  </tr>
                ) : manualBulkOdometerRows.map((row) => {
                  const statusTone =
                    row.status === "updated" ? "text-emerald-700 bg-emerald-50 border-emerald-200" :
                    row.status === "invalid" || row.status === "error" ? "text-red-700 bg-red-50 border-red-200" :
                    row.status === "unchanged" ? "text-slate-700 bg-slate-100 border-slate-200" :
                    row.status === "ready" ? "text-[#070b45] bg-[#e8ecff] border-[#c7d2fe]" :
                    "text-[#344158] bg-white border-[#dde4ef]";
                  const statusLabel =
                    row.status === "updated" ? "Updated" :
                    row.status === "invalid" ? "Invalid" :
                    row.status === "error" ? "Error" :
                    row.status === "unchanged" ? "Unchanged" :
                    row.status === "ready" ? "Ready" : "Not checked";
                  return (
                    <tr key={row.vehicleId} className="border-b border-[#edf2f7] align-top last:border-b-0">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#141827]">{row.plateNumber}</p>
                        <p className="text-xs text-[#64748b]">{row.makeModel}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                          {row.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#141827]">{row.currentOdometer.toLocaleString()} km</td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={1}
                          max={2147483647}
                          step={1}
                          value={row.newReading}
                          onChange={(event) => updateManualBulkOdometerRow(row.vehicleId, event.target.value)}
                          disabled={manualBulkOdometerSaving || !row.isActive}
                          className="w-full max-w-[12rem] rounded-lg border border-[#c8ced8] px-3 py-2 text-sm text-[#141827] outline-none transition focus:border-[#070b45] focus:ring-2 focus:ring-[#070b45]/10 disabled:cursor-not-allowed disabled:bg-slate-100"
                          aria-label={`New odometer reading for ${row.plateNumber}`}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${statusTone}`}>{statusLabel}</span>
                        {row.message && <p className="mt-1 max-w-xs text-xs text-[#64748b]">{row.message}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      {/* Manual Bulk Odometer Save Confirmation */}
      <ConfirmationModal
        isOpen={canManage && manualBulkSaveConfirmOpen}
        title="Save bulk odometer updates"
        message={`Save ${manualBulkPreparedRows.filter((row) => row.status === "ready").length} odometer update${manualBulkPreparedRows.filter((row) => row.status === "ready").length === 1 ? "" : "s"}?`}
        confirmLabel="Save updates"
        onConfirm={() => void handleConfirmSaveManualBulkOdometer()}
        onCancel={() => setManualBulkSaveConfirmOpen(false)}
      />

      {/* Maintenance Defaults Save Confirmation */}
      <ConfirmationModal
        isOpen={canManage && maintenanceDefaultsSaveConfirmOpen}
        title="Save maintenance defaults"
        message={`Save maintenance defaults for ${maintenanceDefaultsVehicle?.plateNumber ?? "this vehicle"}?`}
        confirmLabel="Save defaults"
        onConfirm={() => void handleConfirmSaveMaintenanceDefaults()}
        onCancel={() => setMaintenanceDefaultsSaveConfirmOpen(false)}
      />

      {/* Vehicle Save Confirmation */}
      <ConfirmationModal
        isOpen={canManage && vehicleSaveConfirmMode !== null}
        title={vehicleSaveConfirmMode === "edit" ? "Save vehicle changes" : "Create vehicle"}
        message={
          vehicleSaveConfirmMode === "edit"
            ? `Save changes to vehicle ${form.plateNumber.trim() || "(no plate number entered)"}?`
            : `Create vehicle ${form.plateNumber.trim() || "(no plate number entered)"}?`
        }
        confirmLabel={vehicleSaveConfirmMode === "edit" ? "Save changes" : "Create vehicle"}
        onConfirm={() => void handleConfirmVehicleSave()}
        onCancel={() => setVehicleSaveConfirmMode(null)}
      />

      {/* Delete Confirmation */}
      <ConfirmationModal
        isOpen={canManage && !!deleteId}
        title="Remove vehicle from active fleet?"
        message={(
          <>
            <p>Vehicle {deletePlate} will be archived and removed from active fleet views. Its maintenance, fuel, audit, and review history will be retained.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
          </>
        )}
        confirmLabel={busyVehicleId === deleteId ? "Archiving…" : "Archive vehicle"}
        variant="danger"
        busy={busyVehicleId === deleteId}
        onConfirm={handleDelete}
        onCancel={() => {
          if (busyVehicleId === null) {
            setDeleteId(null);
            setDeleteError("");
          }
        }}
      />
      <ConfirmationModal
        isOpen={canManage && activeChangeTarget !== null}
        title="Deactivate vehicle?"
        variant="danger"
        message={activeChangeTarget ? (
          <p>Deactivate {activeChangeTarget.plateNumber}? It will leave active fleet and scheduling views. Its maintenance, fuel, and audit history will remain.</p>
        ) : ""}
        confirmLabel={busyVehicleId === activeChangeTarget?.id ? "Deactivating…" : "Deactivate vehicle"}
        busy={busyVehicleId === activeChangeTarget?.id}
        onConfirm={() => {
          if (!activeChangeTarget) return;
          void toggleVehicleActive(activeChangeTarget).then(() => setActiveChangeTarget(null));
        }}
        onCancel={() => {
          if (busyVehicleId === null) setActiveChangeTarget(null);
        }}
      />
      <ConfirmationModal
        isOpen={canManage && vehicleImportConfirmOpen}
        title="Save vehicle import?"
        message={importRows ? (
          <p>Save {importRows.filter((row) => row.errors.length === 0).length} valid vehicle row(s)? Rows with validation errors will remain for correction, and successful rows will be added to the fleet.</p>
        ) : ""}
        confirmLabel={importing ? "Saving…" : "Save valid vehicles"}
        confirmDisabled={loading || vehicleRecordsStale || garageFiltersStale || importing || !importRows?.some((row) => row.errors.length === 0)}
        busy={importing}
        onConfirm={() => void confirmVehicleImport()}
        onCancel={() => {
          if (!importing) setVehicleImportConfirmOpen(false);
        }}
      />
      <ConfirmationModal
        isOpen={canManage && odometerImportConfirmOpen}
        title="Save odometer import?"
        message={odometerImportRows ? (
          <p>Update {odometerImportRows.filter((row) => row.status === "READY").length} vehicle odometer reading(s)? Failed or unchanged rows will be reported; saved readings update the fleet’s master odometer history.</p>
        ) : ""}
        confirmLabel={importing ? "Saving…" : "Update odometers"}
        confirmDisabled={loading || vehicleRecordsStale || importing || !odometerImportRows?.some((row) => row.status === "READY")}
        busy={importing}
        onConfirm={() => void confirmOdometerImport()}
        onCancel={() => {
          if (!importing) setOdometerImportConfirmOpen(false);
        }}
      />
    </div>
  );
}
