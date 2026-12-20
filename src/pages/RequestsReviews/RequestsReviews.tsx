import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Check, ClipboardCheck, Search, X } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import Button from "../../components/ui/Button";
import DatePicker from "../../components/ui/DatePicker";
import { ToastNotification } from "../../components/ui";
import { ConfirmationModal } from "../../components/ui/StandardTable";
import { formatDatabaseRecordId, formatRecordReference } from "../../lib/utils/displayReference";
import { formatInspectionItemLabel } from "../../lib/utils/inspectionItemLabel";
import { formatWorkOrderNumberForDisplay } from "../../lib/utils/workOrderNumber";
import CreateScheduleModal from "../Maintenance Scheduling/CreateSchedule";
import {
  confirmVrmsOdometerReview,
  decideBmsOperationalHandoff,
  decideVrmsRetirementRequest,
  dismissVrmsOdometerReview,
  getBmsOperationalHandoffs,
  getPendingVrmsOdometerReviews,
  getPendingVrmsRetirementRequests,
  getPendingVrmsVehicleRegisterRequests,
  getPendingMaintenanceScheduleExtensions,
  reviewMaintenanceScheduleExtension,
  getVehicleRecords,
  getMaintenanceSchedules,
  type BmsOperationalHandoff,
  type PendingVrmsOdometerReview,
  type PendingVrmsRetirementRequest,
  type PendingVrmsVehicleRegisterRequest,
  type PendingMaintenanceScheduleExtension,
  type MaintenanceTask,
} from "../../lib/api/vmmsApi";
import { MaintenanceStatus, MaintenanceTriggerType } from "../../types/maintenance";
import { useAuthStore } from "../../store/authStore";
import { canManageSchedules, canManageVehicles } from "../../lib/utils/permissions";
import { getMaintenanceCostingDashboard } from "../../lib/api/costingService";
import type { MaintenanceCostTruck } from "../../lib/api/costingService";
import AdminReviewInbox from "./AdminReviewInbox";
import WorkflowHistoryPanel from "./WorkflowHistoryPanel";

type Queue = "all" | "vehicle-requests" | "odometer-evidence" | "bms-handoffs" | "schedule-extensions";
type CostThreshold = Pick<MaintenanceCostTruck, "vehicleId" | "effectiveThreshold" | "effectiveThresholdPeriod" | "thresholdSource">;
type ReviewItem =
  | { kind: "registration"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; request: PendingVrmsVehicleRegisterRequest }
  | { kind: "retirement"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; request: PendingVrmsRetirementRequest; costThreshold?: CostThreshold; costThresholdUnavailable: boolean }
  | { kind: "service-odometer"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; review: PendingVrmsOdometerReview }
  | { kind: "extension"; id: string; group: "schedule-extensions"; plate: string; title: string; detail: string; date: string; request: PendingMaintenanceScheduleExtension }
  | { kind: "bms"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; handoff: BmsOperationalHandoff; canConfirm: boolean; blockedReason: string; recommendation: string; recommendationUrgent: boolean; recommendedSchedule?: MaintenanceTask; currentOdometer?: number };
type Decision = { item: ReviewItem; value: "APPROVED" | "DECLINED" | "CONFIRMED" | "DISMISSED" | "EXTENSION_APPROVED" | "EXTENSION_REJECTED" };
type ScheduleAction = { vehicleId?: string; task?: MaintenanceTask };
type GuidanceTone = "info" | "warning" | "success" | "neutral";
function GuidancePanel({ title, children, tone = "info" }: { title: string; children: ReactNode; tone?: GuidanceTone }) {
  const toneClass = {
    info: "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]",
    warning: "border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]",
    success: "border-[var(--color-brand-success)] bg-[var(--color-success-bg)] text-[var(--color-brand-success)]",
    neutral: "border-[var(--color-border)] bg-[var(--color-page-bg)] text-[var(--color-text-primary)]",
  }[tone];
  return <aside className={`rounded-lg border px-3 py-2.5 text-body ${toneClass}`}>
    <p className="text-caption font-bold">{title}</p>
    <div className="mt-1">{children}</div>
  </aside>;
}
const groups: Array<{ id: Queue; label: string }> = [
  { id: "all", label: "All open" },
  { id: "vehicle-requests", label: "Vehicle requests" },
  { id: "odometer-evidence", label: "Odometer evidence" },
  { id: "bms-handoffs", label: "Trip handoffs" },
  { id: "schedule-extensions", label: "Schedule extensions" },
];
const reviewGroups = groups.slice(1) as Array<{ id: Exclude<Queue, "all">; label: string }>;
const groupDescriptions: Record<Exclude<Queue, "all">, string> = {
  "vehicle-requests": "Requests to add vehicles to VMMMS and retire existing fleet vehicles.",
  "odometer-evidence": "Service readings from VRMS and completed-trip readings from BMS.",
  "bms-handoffs": "BMS utilization summaries and pre-trip defect reports.",
  "schedule-extensions": "Due-date changes requested for maintenance schedules.",
};
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
};
const nextDateOnly = (value: string | null) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return undefined;
  const next = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
};
const titleForHandoff = (type: BmsOperationalHandoff["handoffType"]) => ({
  TRIP_ODOMETER: "Completed trip odometer",
  UTILIZATION_SUMMARY: "Utilization summary",
  PRE_TRIP_DEFECT: "Pre-trip inspection defect",
  POST_TRIP_DEFECT: "Post-trip inspection defect",
}[type]);
const isInspectionDefect = (type: BmsOperationalHandoff["handoffType"]) =>
  type === "PRE_TRIP_DEFECT" || type === "POST_TRIP_DEFECT";
function reviewDetails(item: ReviewItem): Array<{ label: string; value: ReactNode }> {
  const rows: Array<{ label: string; value: ReactNode }> = [];
  const add = (label: string, value: unknown) => rows.push({
    label,
    value: value === null || value === undefined || value === "" ? "Not provided" : String(value),
  });

  if (item.kind === "registration") {
    add("Submitted make/model", item.request.model);
    add("Requested by", item.request.requestedByName);
    add("Requested garage", formatRecordReference("Garage", item.request.garageId));
    add("Request note", item.request.note);
  } else if (item.kind === "retirement") {
    add("Repair ticket", item.request.repairTicketNumber);
    add("Reason for retirement", item.request.reason);
    add("Estimated repair cost", item.request.estimatedRepairCost === null ? "Not provided" : `${String.fromCharCode(0x20b1)}${item.request.estimatedRepairCost.toLocaleString("en-PH")}`);
  } else if (item.kind === "service-odometer") {
    add("Service odometer reading", `${item.review.serviceOdometerReading.toLocaleString("en-PH")} km`);
    add("Current vehicle odometer", `${item.review.currentOdometer.toLocaleString("en-PH")} km`);
    add("Repair ticket", item.review.repairTicketNumber ?? formatDatabaseRecordId("Ticket", item.review.repairTicketId));
    add("Repair shop", item.review.outsideShopName);
  } else if (item.kind === "extension") {
    add("Schedule / work order", formatWorkOrderNumberForDisplay(item.request.schedule.workOrderNumber) ?? item.request.schedule.title);
    add("Current due date", item.request.schedule.targetDueDate ? formatDate(item.request.schedule.targetDueDate) : null);
    add("Requested due date", item.request.requestedDueDate ? formatDate(item.request.requestedDueDate) : null);
    add("Request reason", item.request.reason);
  } else if (item.handoff.handoffType === "TRIP_ODOMETER") {
    const reading = Number(item.handoff.payload.odometerKm);
    add("Reported trip odometer", Number.isFinite(reading) ? `${reading.toLocaleString("en-PH")} km` : null);
    add("Completed trip reference", formatRecordReference("Trip", item.handoff.payload.tripId));
    add("Current vehicle odometer", item.currentOdometer === undefined ? null : `${item.currentOdometer.toLocaleString("en-PH")} km`);
  } else if (item.handoff.handoffType === "UTILIZATION_SUMMARY") {
    add("Distance reported", item.handoff.payload.totalDistanceKm === undefined ? null : `${String(item.handoff.payload.totalDistanceKm)} km`);
    add("Period start", item.handoff.payload.periodStart);
    add("Period end", item.handoff.payload.periodEnd);
    add("Completed trips", item.handoff.payload.completedTripCount ?? item.handoff.payload.tripCount);
  } else {
    add("Inspection reference", formatRecordReference("Inspection", item.handoff.payload.inspectionId));
    add("Completed trip reference", formatRecordReference("Trip", item.handoff.payload.tripId));
    add("Checklist version", item.handoff.payload.checklistVersion);
    const inspectionCompletedAt = item.handoff.payload.completedAt;
    add(
      "Inspection completed",
      typeof inspectionCompletedAt === "string"
        ? formatDate(inspectionCompletedAt)
        : null,
    );
    const failedItems = Array.isArray(item.handoff.payload.failedItems) ? item.handoff.payload.failedItems : [];
    rows.push({
      label: "Failed inspection items",
      value: failedItems.length ? <ul className="space-y-1">{failedItems.map((entry, index) => {
        const failed = typeof entry === "object" && entry !== null ? entry as Record<string, unknown> : {};
        return <li key={`${String(failed.itemCode ?? "item")}-${index}`} className="flex flex-wrap items-center justify-between gap-2">
          <span>{failed.itemCode ? formatInspectionItemLabel(failed.itemCode) : `Item ${index + 1}`}</span>
          <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-semibold text-[var(--color-text-secondary)]">{String(failed.severity ?? "Severity not provided")}</span>
        </li>;
      })}</ul> : "No item details provided" });
  }
  return rows;
}

function retirementCostAssessment(item: Extract<ReviewItem, { kind: "retirement" }>) {
  const estimate = item.request.estimatedRepairCost;
  if (estimate === null) return { label: "No repair estimate was provided.", high: false, unavailable: true };
  if (item.costThresholdUnavailable) return { label: "High-cost comparison is unavailable right now.", high: false, unavailable: true };
  const threshold = item.costThreshold?.effectiveThreshold;
  const period = item.costThreshold?.effectiveThresholdPeriod;
  if (threshold == null || !period) return { label: "No high-cost threshold is configured for this vehicle.", high: false, unavailable: true };

  const cadence = period === "ANNUAL" ? "annual" : "monthly";
  if (estimate > threshold) {
    return {
      label: `Estimate exceeds the ${cadence} threshold by \u20B1${(estimate - threshold).toLocaleString("en-PH")} (threshold \u20B1${threshold.toLocaleString("en-PH")}).`,
      high: true,
      unavailable: false,
    };
  }
  if (estimate === threshold) {
    return { label: `Estimate is at the ${cadence} threshold of \u20B1${threshold.toLocaleString("en-PH")}.`, high: false, unavailable: false };
  }
  return {
    label: `Estimate is \u20B1${(threshold - estimate).toLocaleString("en-PH")} below the ${cadence} threshold of \u20B1${threshold.toLocaleString("en-PH")}.`,
    high: false,
    unavailable: false,
  };
}

function bmsMaintenanceRecommendation(
  handoff: BmsOperationalHandoff,
  vehicles: Awaited<ReturnType<typeof getVehicleRecords>>,
  schedules: MaintenanceTask[],
  schedulesUnavailable: boolean,
): { text: string; urgent: boolean; schedule?: MaintenanceTask } {
  if (isInspectionDefect(handoff.handoffType)) {
    const failedItems = Array.isArray(handoff.payload.failedItems) ? handoff.payload.failedItems : [];
    const criticalItems = failedItems.flatMap((entry) => {
      if (typeof entry !== "object" || entry === null) return [];
      const item = entry as Record<string, unknown>;
      return String(item.severity ?? "").toUpperCase() === "CRITICAL"
        ? [formatInspectionItemLabel(item.itemCode ?? "safety item")]
        : [];
    });
    return {
      text: criticalItems.length
        ? `Safety priority: ${criticalItems.join(", ")} marked critical. Create VMMMS maintenance work for these findings and keep the vehicle off dispatch until a passing reinspection. If outside repair is needed, the Chief Mechanic can refer the resulting work order to VRMS.`
        : "Create or update VMMMS maintenance work for the failed items and arrange a passing reinspection before dispatch. If outside repair is needed, the Chief Mechanic can refer the work order to VRMS.",
      urgent: criticalItems.length > 0,
    };
  }

  if (handoff.handoffType !== "UTILIZATION_SUMMARY") {
    return {
      text: "Apply the reading to update the vehicle's master odometer. Then review maintenance due dates against the new mileage.",
      urgent: false,
    };
  }

  if (schedulesUnavailable) {
    return { text: "Review this utilization period against the vehicle's maintenance schedule; schedule projection data is unavailable.", urgent: false };
  }
  const distanceKm = Number(handoff.payload.totalDistanceKm);
  const start = typeof handoff.payload.periodStart === "string" ? handoff.payload.periodStart : "";
  const end = typeof handoff.payload.periodEnd === "string" ? handoff.payload.periodEnd : "";
  const periodDays = start && end
    ? Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
    : 0;
  const averageDailyKm = periodDays > 0 && Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm / periodDays : null;
  const vehicle = vehicles.find((row) => row.id === handoff.vehicleId || row.plateNumber.toUpperCase() === handoff.vehiclePlate.toUpperCase());
  if (!averageDailyKm || !vehicle) {
    return { text: "Review the reported distance and vehicle schedule before changing any maintenance plan.", urgent: false };
  }

  const candidateSchedules = schedules.filter((schedule) => {
    const status = schedule.status;
    return schedule.vehicleId.trim().toUpperCase() === handoff.vehiclePlate.toUpperCase()
      && schedule.triggerType === MaintenanceTriggerType.ODOMETER
      && (status === MaintenanceStatus.UPCOMING || status === MaintenanceStatus.DUE || status === MaintenanceStatus.OVERDUE);
  });
  const dueNow = candidateSchedules.find((schedule) => schedule.status === MaintenanceStatus.OVERDUE || schedule.status === MaintenanceStatus.DUE);
  if (dueNow) {
    return {
      text: `${dueNow.status === MaintenanceStatus.OVERDUE ? "Overdue" : "Due"} maintenance: review ${dueNow.title} now against the reported ${Math.round(averageDailyKm).toLocaleString("en-PH")} km/day usage and bring service forward if needed.`,
      urgent: dueNow.status === MaintenanceStatus.OVERDUE,
      schedule: dueNow,
    };
  }
  const upcoming = candidateSchedules.flatMap((schedule) => {
    const dueOdometer = Number(schedule.dueOdometer ?? (Number(schedule.startingReferenceReadingKm) + Number(schedule.intervalKm)));
    const remainingKm = dueOdometer - vehicle.odometer;
    return Number.isFinite(dueOdometer) && remainingKm > 0
      ? [{ title: schedule.title, remainingKm, days: Math.ceil(remainingKm / averageDailyKm), schedule }]
      : [];
  }).sort((a, b) => a.days - b.days)[0];
  if (upcoming) {
    return {
      text: `${upcoming.title} is about ${upcoming.days.toLocaleString("en-PH")} days away at the reported usage rate; review whether to bring the service forward.`,
      urgent: false,
      schedule: upcoming.schedule,
    };
  }
  return {
    text: `Average use was about ${Math.round(averageDailyKm).toLocaleString("en-PH")} km/day. Review the vehicle's upcoming maintenance plan; this projection is advisory and does not change schedules.`,
    urgent: false,
  };
}

async function loadAllQueues() {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" }));
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const monthEnd = new Date(year, now.getMonth() + 1, 0).getDate();
  const [registrationResult, handoffResult, vehicleResult, extensionsResult, costingResult, schedulesResult] = await Promise.allSettled([
    getPendingVrmsVehicleRegisterRequests(), getBmsOperationalHandoffs(), getVehicleRecords(), loadPendingExtensions(),
    getMaintenanceCostingDashboard(`${year}-${month}-01`, `${year}-${month}-${String(monthEnd).padStart(2, "0")}`),
    getMaintenanceSchedules(),
  ]);
  const sourceErrors: string[] = [];
  if (registrationResult.status === "rejected") sourceErrors.push("Truck registration requests are unavailable.");
  if (handoffResult.status === "rejected") sourceErrors.push("Trip handoffs are unavailable.");
  if (vehicleResult.status === "rejected") sourceErrors.push("Vehicle records are unavailable; BMS trip readings cannot be confirmed.");
  if (extensionsResult.status === "rejected") sourceErrors.push("Schedule extension requests are unavailable.");
  const registrations = registrationResult.status === "fulfilled" ? registrationResult.value : [];
  const handoffs = handoffResult.status === "fulfilled" ? handoffResult.value : [];
  const vehicles = vehicleResult.status === "fulfilled" ? vehicleResult.value : [];
  const retirements: PendingVrmsRetirementRequest[] = [];
  let retirementCursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    try {
      const result = await getPendingVrmsRetirementRequests(retirementCursor);
      retirements.push(...result.items);
      if (!result.nextCursor) break;
      retirementCursor = result.nextCursor;
    } catch {
      sourceErrors.push(retirements.length ? "Older VRMS retirement requests could not be loaded." : "VRMS retirement requests are unavailable.");
      break;
    }
  }
  const odometerReviews: PendingVrmsOdometerReview[] = [];
  let odometerCursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    try {
      const result = await getPendingVrmsOdometerReviews(odometerCursor);
      odometerReviews.push(...result.items);
      if (!result.nextCursor) break;
      odometerCursor = result.nextCursor;
    } catch {
      sourceErrors.push(odometerReviews.length ? "Older VRMS service readings could not be loaded." : "VRMS service readings are unavailable.");
      break;
    }
  }
  const costThresholds = costingResult.status === "fulfilled"
    ? costingResult.value.trucks.map(({ vehicleId, effectiveThreshold, effectiveThresholdPeriod, thresholdSource }) => ({ vehicleId, effectiveThreshold, effectiveThresholdPeriod, thresholdSource }))
    : [];
  return { registrations, retirements, odometerReviews, handoffs, vehicles, schedules: schedulesResult.status === "fulfilled" ? schedulesResult.value : [], schedulesUnavailable: schedulesResult.status === "rejected", extensions: extensionsResult.status === "fulfilled" ? extensionsResult.value : [], costThresholds, costThresholdsUnavailable: costingResult.status === "rejected", sourceErrors };
}

async function loadPendingExtensions() {
  const requests: PendingMaintenanceScheduleExtension[] = [];
  let cursor: string | null = null;
  do {
    const page = await getPendingMaintenanceScheduleExtensions(cursor);
    requests.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return requests;
}

function OperationsRequestsReviews() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canReview = canManageVehicles(currentUser);
  const canSchedule = canManageSchedules(currentUser);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedGroup = (groups.some((group) => group.id === searchParams.get("queue")) ? searchParams.get("queue") : "all") as Queue;
  const selectedHandoffId = searchParams.get("handoff");
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [maintenanceSchedules, setMaintenanceSchedules] = useState<MaintenanceTask[]>([]);
  const [scheduleAction, setScheduleAction] = useState<ScheduleAction | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [extensionDueDate, setExtensionDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!actionNotice) return;
    const timeout = window.setTimeout(() => setActionNotice(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [actionNotice]);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await loadAllQueues();
      setError(result.sourceErrors.join(" "));
      setMaintenanceSchedules(result.schedules);
      const next: ReviewItem[] = [
        ...result.registrations.map((request): ReviewItem => ({ kind: "registration", id: request.requestId, group: "vehicle-requests", plate: request.plateNumber, title: "New truck registration", detail: `${request.model} · Requested by ${request.requestedByName}${request.note ? ` · ${request.note}` : ""}`, date: request.occurredAt || request.createdAt, request })),
        ...result.retirements.map((request): ReviewItem => ({ kind: "retirement", id: request.requestId, group: "vehicle-requests", plate: request.vehiclePlate, title: "VRMS retirement request", detail: `${request.repairTicketNumber} · ${request.reason}${request.estimatedRepairCost === null ? "" : ` · Estimate ₱${request.estimatedRepairCost.toLocaleString("en-PH")}`}`, date: request.occurredAt, request, costThreshold: result.costThresholds.find((threshold) => threshold.vehicleId === request.vmmsVehicleId), costThresholdUnavailable: result.costThresholdsUnavailable })),
        ...result.odometerReviews.map((review): ReviewItem => ({ kind: "service-odometer", id: review.id, group: "odometer-evidence", plate: review.plateNumber, title: "VRMS service odometer", detail: `${review.serviceOdometerReading.toLocaleString()} km · current ${review.currentOdometer.toLocaleString()} km · ${review.repairTicketNumber ?? formatDatabaseRecordId("Ticket", review.repairTicketId)}${review.outsideShopName ? ` · ${review.outsideShopName}` : ""}`, date: review.occurredAt, review })),
        ...result.extensions.map((request): ReviewItem => ({ kind: "extension", id: request.id, group: "schedule-extensions", plate: result.vehicles.find((vehicle) => vehicle.id === request.schedule.vehicleId)?.plateNumber ?? formatWorkOrderNumberForDisplay(request.schedule.workOrderNumber) ?? request.schedule.title, title: "Schedule due-date extension", detail: `${formatWorkOrderNumberForDisplay(request.schedule.workOrderNumber) ?? request.schedule.title} · Current due ${formatDate(request.schedule.targetDueDate ?? "")} · Requested due ${formatDate(request.requestedDueDate ?? "")} · ${request.reason}`, date: request.requestedAt, request })),
        ...result.handoffs.map((handoff): ReviewItem => {
          const vehicle = result.vehicles.find((row) => row.id === handoff.vehicleId || row.plateNumber.toUpperCase() === handoff.vehiclePlate.toUpperCase());
          const reading = Number(handoff.payload.odometerKm);
          const tripCanConfirm = handoff.handoffType !== "TRIP_ODOMETER" || Boolean(vehicle?.isActive && Number.isFinite(reading) && reading >= vehicle.odometer);
          const blockedReason = handoff.handoffType !== "TRIP_ODOMETER" ? "" : !vehicle ? "Vehicle master reading could not be found; confirmation is disabled." : !vehicle.isActive ? "This vehicle is inactive; dismiss the reading instead of confirming it." : !Number.isFinite(reading) ? "The reported trip reading is invalid and cannot be confirmed." : reading < vehicle.odometer ? "The reported reading is below the current master reading and cannot be confirmed." : "";
          const detail = handoff.handoffType === "TRIP_ODOMETER" ? `${Number.isFinite(reading) ? `${reading.toLocaleString()} km` : "Reading unavailable"} · ${formatRecordReference("Trip", handoff.payload.tripId)}${vehicle ? ` · current ${vehicle.odometer.toLocaleString()} km` : ""}` : handoff.handoffType === "UTILIZATION_SUMMARY" ? `${String(handoff.payload.totalDistanceKm ?? "Distance unavailable")} km reported` : `Failed ${handoff.handoffType === "POST_TRIP_DEFECT" ? "post-trip" : "pre-trip"} inspection items require review`;
          const recommendation = bmsMaintenanceRecommendation(handoff, result.vehicles, result.schedules, result.schedulesUnavailable);
          return { kind: "bms", id: handoff.id, group: handoff.handoffType === "TRIP_ODOMETER" ? "odometer-evidence" : "bms-handoffs", plate: handoff.vehiclePlate, title: titleForHandoff(handoff.handoffType), detail, date: handoff.receivedAt, handoff, canConfirm: tripCanConfirm, blockedReason, recommendation: recommendation.text, recommendationUrgent: recommendation.urgent, recommendedSchedule: recommendation.schedule, currentOdometer: vehicle?.odometer };
        }),
      ];
      next.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
      setItems(next);
    } catch {
      setError("Requests and reviews could not be loaded. Refresh to try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesGroup = selectedGroup === "all" || item.group === selectedGroup;
    const query = search.trim().toLowerCase();
    return matchesGroup && (!query || `${item.plate} ${item.title} ${item.detail}`.toLowerCase().includes(query));
  }), [items, search, selectedGroup]);
  const counts = useMemo(() => Object.fromEntries(groups.map(({ id }) => [id, id === "all" ? items.length : items.filter((item) => item.group === id).length])) as Record<Queue, number>, [items]);

  const submitDecision = async () => {
    if (!canReview || !decision) return;
    const needsReason = decision.item.kind === "bms" || decision.value === "DECLINED" || decision.value === "EXTENSION_REJECTED";
    if (needsReason && !reason.trim()) return;
    if (decision.item.kind === "extension" && decision.value === "EXTENSION_APPROVED" && (!extensionDueDate || extensionDueDate <= (decision.item.request.schedule.targetDueDate ?? ""))) return;
    setSaving(true);
    setError("");
    try {
      if (decision.item.kind === "retirement") {
        await decideVrmsRetirementRequest(decision.item.request.requestId, decision.value as "APPROVED" | "DECLINED", reason.trim() || undefined);
      } else if (decision.item.kind === "service-odometer") {
        if (decision.value === "CONFIRMED") await confirmVrmsOdometerReview(decision.item.review.id);
        else await dismissVrmsOdometerReview(decision.item.review.id);
      } else if (decision.item.kind === "bms") {
        await decideBmsOperationalHandoff(decision.item.handoff.id, decision.value as "CONFIRMED" | "DISMISSED", reason.trim());
      } else if (decision.item.kind === "extension") {
        await reviewMaintenanceScheduleExtension(
          decision.item.request.scheduleId,
          decision.item.request.id,
          decision.value === "EXTENSION_APPROVED" ? "APPROVE" : "REJECT",
          reason.trim() || undefined,
          decision.value === "EXTENSION_APPROVED" ? extensionDueDate : undefined,
        );
      }
      setDecision(null);
      setReason("");
      setExtensionDueDate("");
      await load(true);
      if (decision.item.kind === "retirement") {
        setActionNotice(`VRMS retirement request ${decision.value === "APPROVED" ? "approved" : "declined"}.`);
      } else if (decision.item.kind === "service-odometer") {
        setActionNotice(decision.value === "CONFIRMED"
          ? "VRMS service odometer reading applied to the vehicle."
          : "VRMS service odometer reading dismissed.");
      } else if (decision.item.kind === "bms") {
        const subject = decision.item.handoff.handoffType === "TRIP_ODOMETER"
          ? "Trip odometer evidence"
          : titleForHandoff(decision.item.handoff.handoffType);
        setActionNotice(`${subject} ${decision.value === "CONFIRMED" ? "confirmed" : "dismissed"}.`);
      } else {
        setActionNotice(`Schedule due-date extension ${decision.value === "EXTENSION_APPROVED" ? "approved" : "rejected"}.`);
      }
    } catch {
      setError("The decision could not be saved. Refresh and try again.");
    } finally {
      setSaving(false);
    }
  };

  const decisionTitle = (() => {
    if (!decision) return "Review request";
    if (decision.value === "APPROVED") return "Approve retirement request";
    if (decision.value === "DECLINED") return "Decline retirement request";
    if (decision.value === "EXTENSION_APPROVED") return "Approve due-date extension";
    if (decision.value === "EXTENSION_REJECTED") return "Reject due-date extension";
    if (decision.value === "CONFIRMED") {
      if (decision.item.kind === "service-odometer" || decision.item.kind === "bms" && decision.item.handoff.handoffType === "TRIP_ODOMETER") return "Apply odometer reading";
      if (decision.item.kind !== "bms") return "Confirm evidence";
      if (isInspectionDefect(decision.item.handoff.handoffType)) return "Mark defect report reviewed";
      return "Mark utilization summary reviewed";
    }
    if (decision.item.kind === "service-odometer") return "Dismiss service reading";
    if (decision.item.kind !== "bms") return "Dismiss evidence";
    if (decision.item.handoff.handoffType === "TRIP_ODOMETER") return "Dismiss trip reading";
    if (isInspectionDefect(decision.item.handoff.handoffType)) return "Dismiss defect report";
    return "Dismiss utilization summary";
  })();
  const decisionMessage = decision ? (
    <div className="space-y-3 text-left">
      <p>{decision.item.title}: <strong>{decision.item.plate}</strong></p>
      <p>{decision.item.kind === "retirement" && decision.value === "APPROVED"
        ? "VMMMS will deactivate this vehicle and close its VMMMS repair state. The approval is sent to VRMS so it can close the originating repair ticket."
        : decision.item.kind === "retirement" && decision.value === "DECLINED"
          ? "The vehicle stays active in VMMMS. The decline and reason are sent to VRMS so it can reopen the repair ticket."
        : decision.value === "CONFIRMED" && (decision.item.kind === "service-odometer" || decision.item.kind === "bms" && decision.item.handoff.handoffType === "TRIP_ODOMETER")
          ? "Applying this reading updates the vehicle master odometer."
            : decision.item.kind === "bms" && isInspectionDefect(decision.item.handoff.handoffType) && decision.value === "CONFIRMED"
              ? "This marks the report as reviewed; it does not resolve the defect or clear BMS's dispatch hold. Create VMMMS maintenance work and arrange a passing reinspection. A Chief Mechanic can refer the resulting work order to VRMS if outside repair is needed."
            : decision.item.kind === "bms" && decision.item.handoff.handoffType === "UTILIZATION_SUMMARY" && decision.value === "CONFIRMED"
              ? "This records the utilization summary as reviewed. Any schedule change must be made separately in Maintenance Scheduling."
            : "This decision is recorded in the review audit history."}</p>
      {decision.item.kind === "extension" && <div className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-page-bg)] p-3 text-body">
        <p>Current due date: <strong>{formatDate(decision.item.request.schedule.targetDueDate ?? "")}</strong></p>
        {decision.value === "EXTENSION_APPROVED" && <label className="block font-medium" htmlFor="requests-review-extension-date">New due date <span className="text-[var(--color-brand-danger)]">*</span><DatePicker id="requests-review-extension-date" value={extensionDueDate} onChange={setExtensionDueDate} minDate={nextDateOnly(decision.item.request.schedule.targetDueDate)} placeholder="Select new due date" className="mt-1" /></label>}
        <p className="whitespace-pre-wrap">Request reason: {decision.item.request.reason}</p>
      </div>}
      {(decision.item.kind === "bms" || decision.value === "DECLINED" || decision.value === "EXTENSION_REJECTED") && <label className="block text-body font-medium" htmlFor="requests-review-reason">
        Decision reason <span className="text-[var(--color-brand-danger)]">*</span>
        <textarea id="requests-review-reason" required value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} rows={3} className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2 text-body" />
      </label>}
    </div>
  ) : null;

  const modalConfirmLabel = saving
    ? "Saving..."
    : decision?.value === "APPROVED" ? "Approve and send"
      : decision?.value === "DECLINED" ? "Decline request"
        : decision?.value === "CONFIRMED" && decision.item.kind === "bms" && decision.item.handoff.handoffType === "TRIP_ODOMETER" ? "Apply reading"
              : decision?.value === "CONFIRMED" && decision.item.kind === "bms" && isInspectionDefect(decision.item.handoff.handoffType) ? "Mark reviewed"
            : decision?.value === "CONFIRMED" && decision.item.kind === "bms" ? "Mark reviewed"
                : decision?.value === "CONFIRMED" && decision.item.kind === "service-odometer" ? "Apply reading"
                : decision?.value === "CONFIRMED" ? "Confirm"
                  : decision?.value === "EXTENSION_APPROVED" ? "Approve extension"
                    : decision?.value === "EXTENSION_REJECTED" ? "Reject extension"
                      : decision?.value === "DISMISSED" && decision.item.kind === "bms" && isInspectionDefect(decision.item.handoff.handoffType) ? "Dismiss report"
                        : decision?.value === "DISMISSED" && decision.item.kind === "bms" && decision.item.handoff.handoffType === "TRIP_ODOMETER" ? "Dismiss reading"
                          : decision?.value === "DISMISSED" && decision.item.kind === "bms" && decision.item.handoff.handoffType === "UTILIZATION_SUMMARY" ? "Dismiss summary"
                            : decision?.value === "DISMISSED" && decision.item.kind === "service-odometer" ? "Dismiss reading"
                          : "Dismiss";

  const renderReviewItem = (item: ReviewItem) => {
    const confirmAllowed = item.kind === "service-odometer"
      ? item.review.isActive && item.review.serviceOdometerReading >= item.review.currentOdometer
      : item.kind === "bms" && item.handoff.handoffType === "TRIP_ODOMETER"
        ? item.canConfirm
        : true;
    const confirmActionLabel = item.kind === "bms"
      ? item.handoff.handoffType === "TRIP_ODOMETER" ? "Apply reading" : isInspectionDefect(item.handoff.handoffType) ? "Mark report reviewed" : "Mark summary reviewed"
      : "Apply reading";
    const dismissActionLabel = item.kind === "bms"
      ? item.handoff.handoffType === "TRIP_ODOMETER" ? "Dismiss reading" : isInspectionDefect(item.handoff.handoffType) ? "Dismiss report" : "Dismiss summary"
      : item.kind === "service-odometer" ? "Dismiss reading" : "Dismiss";
    return <li key={`${item.kind}-${item.id}`} className={`grid min-w-0 gap-4 px-4 py-4 sm:px-5 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start ${item.kind === "bms" && selectedHandoffId === item.id ? "bg-[var(--color-page-bg)]" : ""}`}>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-[var(--color-text-primary)]">{item.plate}</h3>
          <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-medium text-[var(--color-text-secondary)]">{item.title}</span>
        </div>
        <dl aria-label={`${item.title} details`} className="divide-y divide-[var(--color-divider)] rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 text-body sm:px-4">
          {reviewDetails(item).map(({ label, value }) => <div key={label} className="grid min-w-0 grid-cols-1 gap-0.5 py-2.5 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(0,2fr)] sm:gap-x-4">
            <dt className="text-caption font-medium text-[var(--color-text-secondary)]">{label}</dt>
            <dd className="min-w-0 break-words font-medium text-[var(--color-text-primary)]">{value}</dd>
          </div>)}
        </dl>
        {item.kind === "retirement" && (() => {
          const assessment = retirementCostAssessment(item);
          const tone: GuidanceTone = assessment.unavailable ? "neutral" : assessment.high ? "warning" : "success";
          return <GuidancePanel title={assessment.high ? "High-cost estimate" : assessment.unavailable ? "Cost comparison" : "Within high-cost threshold"} tone={tone}>
            <p>{assessment.label}</p>
            {!assessment.unavailable && <p className="mt-1 text-caption opacity-80">Compared with the configured {item.costThreshold?.effectiveThresholdPeriod === "ANNUAL" ? "annual" : "monthly"} threshold. VMMMS cost flags use completed, approved costs across full calendar periods.</p>}
          </GuidancePanel>;
        })()}
        {item.kind === "bms" && <GuidancePanel title="Recommended next step" tone={item.recommendationUrgent ? "warning" : "info"}>
          <p>{item.recommendation}</p>
          {isInspectionDefect(item.handoff.handoffType) ? <Button
            className="mt-2 min-h-11"
            disabled={!canSchedule}
            title={!canSchedule ? "You do not have permission to create maintenance schedules." : undefined}
            onClick={() => setScheduleAction({ vehicleId: item.handoff.vehicleId })}
          >Create VMMMS maintenance schedule</Button> : item.handoff.handoffType === "UTILIZATION_SUMMARY" && item.recommendedSchedule ? <Button
            className="mt-2 min-h-11"
            variant="secondary"
            disabled={!canSchedule}
            title={!canSchedule ? "You do not have permission to update maintenance schedules." : undefined}
            onClick={() => setScheduleAction({ task: item.recommendedSchedule })}
          >Adjust maintenance schedule</Button> : <Button
            className="mt-2 min-h-11"
            variant="secondary"
            onClick={() => navigate(`/vehicles?vehicle=${encodeURIComponent(item.handoff.vehicleId)}`)}
          >View {item.plate} vehicle</Button>}
        </GuidancePanel>}
        {item.kind === "service-odometer" && <GuidancePanel title="Recommended next step" tone={confirmAllowed ? "info" : "warning"}>
          <p>{confirmAllowed ? "Apply the reading to update the vehicle's master odometer. Then review maintenance due dates against the new mileage." : "This reading cannot be applied because the vehicle is inactive or the value is below the master reading."}</p>
          {confirmAllowed && <Button className="mt-2 min-h-11" variant="secondary" onClick={() => navigate(`/vehicles?vehicle=${encodeURIComponent(item.review.vehicleId)}`)}>View {item.plate} vehicle</Button>}
        </GuidancePanel>}
        {item.kind === "registration" && <GuidancePanel title="Adds a new vehicle to VMMMS" tone="info">
          <p>VRMS submitted Make and Model together. Separate the description into the VMMMS Make and Model fields before creating the new truck record. This does not edit or replace an existing vehicle.</p>
        </GuidancePanel>}
        {item.kind === "registration" && item.request.garageId && <p className="text-caption text-[var(--color-text-secondary)]">Requested garage: {formatRecordReference("Garage", item.request.garageId)}</p>}
        {item.kind === "bms" && item.blockedReason && <p className="text-caption text-[var(--color-status-warning)]">{item.blockedReason}</p>}
        {item.kind === "bms" && item.handoff.handoffType === "UTILIZATION_SUMMARY" && <p className="text-caption text-[var(--color-text-secondary)]">Advisory projection only; confirming records the review and does not change an odometer, schedule, or work order.</p>}
        <p className="text-caption text-[var(--color-text-secondary)]">Received {formatDate(item.date)}</p>

      </div>
      <div role="group" aria-label={`${item.plate} ${item.title} actions`} className="flex w-full flex-col gap-2 sm:w-full sm:flex-row sm:flex-wrap sm:justify-start xl:w-auto xl:justify-end">
        {item.kind === "registration" ? canReview
          ? <Link to={`/vehicles?registerRequestId=${encodeURIComponent(item.request.requestId)}`} className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-lg bg-[var(--color-brand-primary)] px-4 text-body font-semibold text-white hover:bg-[var(--color-brand-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] sm:w-auto">Register new truck<ArrowRight aria-hidden="true" className="ml-2 size-4" /></Link>
          : <span className="px-2 text-caption text-[var(--color-text-secondary)]">Operations registration required</span>
          : canReview ? <>
            {item.kind === "extension" ? <>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[9rem]" onClick={() => { setDecision({ item, value: "EXTENSION_APPROVED" }); setReason(""); setExtensionDueDate(""); }}>Approve extension</Button>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[8rem]" variant="danger" onClick={() => { setDecision({ item, value: "EXTENSION_REJECTED" }); setReason(""); setExtensionDueDate(""); }}>Reject extension</Button>
            </> : item.kind === "retirement" ? <>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[10rem]" onClick={() => { setDecision({ item, value: "APPROVED" }); setReason(""); }}>Approve retirement</Button>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[8rem]" variant="danger" onClick={() => { setDecision({ item, value: "DECLINED" }); setReason(""); }}>Decline retirement</Button>
            </> : item.kind === "service-odometer" ? <>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[9rem]" disabled={!confirmAllowed} title={!confirmAllowed ? "This service reading cannot be applied to the current vehicle record." : undefined} onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}><Check aria-hidden="true" className="size-4" />Apply reading</Button>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[8rem]" variant="danger" onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}><X aria-hidden="true" className="size-4" />Dismiss reading</Button>
            </> : <>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[9rem]" disabled={!confirmAllowed} title={!confirmAllowed && item.kind === "bms" ? item.blockedReason : undefined} onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}><Check aria-hidden="true" className="size-4" />{confirmActionLabel}</Button>
              <Button className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap sm:w-auto sm:min-w-[8rem]" variant="danger" onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}><X aria-hidden="true" className="size-4" />{dismissActionLabel}</Button>
            </>}
          </> : <span className="px-2 text-caption text-[var(--color-text-secondary)]">Operations review required</span>}
      </div>
    </li>;
  };

  return <div className="space-y-5">
    <PageHeader icon={ClipboardCheck} title="Requests & reviews" subtitle="Review schedule extensions, vehicle requests, and evidence submitted by VRMS and BMS." action={<PageHeaderRefreshButton aria-label="Refresh requests and reviews" refreshing={refreshing} onClick={() => void load(true)} />} />
    {actionNotice && <ToastNotification type="success" message={actionNotice} />}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-status-error)]/30 bg-[var(--color-status-error)]/5 p-3 text-body text-[var(--color-status-error)]"><span>{error}</span><button type="button" className="font-semibold underline" onClick={() => void load(true)}>Retry</button></div>}
    <nav aria-label="Request and review filters" className="flex flex-wrap gap-2 border-b border-[var(--color-border)] pb-3">
      {groups.map((group) => <button key={group.id} type="button" aria-pressed={selectedGroup === group.id} onClick={() => { const next = new URLSearchParams(searchParams); if (group.id === "all") next.delete("queue"); else next.set("queue", group.id); setSearchParams(next, { replace: true }); }} className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-body font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${selectedGroup === group.id ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white" : "border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]"}`}>
        {group.label}<span className={`rounded-full px-2 py-0.5 text-caption tabular-nums ${selectedGroup === group.id ? "bg-white/15 text-white" : "bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]"}`}>{counts[group.id]}</span>
      </button>)}
    </nav>
    <label className="flex max-w-xl items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3"><Search aria-hidden="true" className="size-4 text-[var(--color-text-secondary)]" /><span className="sr-only">Search requests and reviews</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by plate, request, or evidence..." className="h-11 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-[var(--color-text-secondary)]" /></label>
    {loading ? <p role="status" className="py-8 text-center text-body text-[var(--color-text-secondary)]">Loading requests and reviews...</p> : visibleItems.length === 0 ? <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-5 py-12 text-center"><ClipboardCheck aria-hidden="true" className="mx-auto size-8 text-[var(--color-text-secondary)]" /><h2 className="mt-3 font-semibold">{items.length ? "No matching items" : "Nothing is waiting for review"}</h2><p className="mt-1 text-body text-[var(--color-text-secondary)]">{items.length ? "Change the filter or search term." : "New vehicle requests and cross-system evidence will appear here."}</p></div> : <div className="space-y-4">
      {reviewGroups.filter((group) => selectedGroup === "all" || selectedGroup === group.id).map((group) => {
        const groupItems = visibleItems.filter((item) => item.group === group.id);
        if (groupItems.length === 0) return null;
        return <section key={group.id} aria-labelledby={"requests-review-group-" + group.id} className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-4 py-3 sm:px-5">
            <div>
              <h2 id={"requests-review-group-" + group.id} className="font-semibold text-[var(--color-text-primary)]">{group.label}</h2>
              <p className="mt-0.5 text-body text-[var(--color-text-secondary)]">{groupDescriptions[group.id]}</p>
            </div>
            <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-semibold tabular-nums text-[var(--color-text-secondary)]">{groupItems.length} {groupItems.length === 1 ? "request" : "requests"}</span>
          </header>
          <ul className="divide-y divide-[var(--color-divider)]">{groupItems.map(renderReviewItem)}</ul>
        </section>;
      })}
    </div>}
    <ConfirmationModal
      isOpen={Boolean(decision)}
      title={decisionTitle}
      message={decisionMessage}
      confirmLabel={modalConfirmLabel}
      confirmDisabled={Boolean(decision && ((decision.item.kind === "bms" || decision.value === "DECLINED" || decision.value === "EXTENSION_REJECTED") && !reason.trim() || decision.value === "EXTENSION_APPROVED" && decision.item.kind === "extension" && (!extensionDueDate || extensionDueDate <= (decision.item.request.schedule.targetDueDate ?? ""))))}
      busy={saving}
      variant={decision?.value === "DECLINED" || decision?.value === "DISMISSED" || decision?.value === "EXTENSION_REJECTED" ? "danger" : "primary"}
      onConfirm={() => void submitDecision()}
      onCancel={() => { if (!saving) { setDecision(null); setReason(""); setExtensionDueDate(""); } }}
    />
    <CreateScheduleModal
      isOpen={Boolean(scheduleAction) && canSchedule}
      editingTask={scheduleAction?.task}
      initialVehicleValue={scheduleAction?.vehicleId}
      existingSchedules={maintenanceSchedules}
      onClose={() => setScheduleAction(null)}
      onSaved={async () => {
        const updated = Boolean(scheduleAction?.task);
        setScheduleAction(null);
        setActionNotice(updated ? "Maintenance schedule updated. The BMS summary remains open for review." : "VMMMS maintenance schedule created. The BMS defect report remains open for review.");
        await load(true);
      }}
    />
  </div>;
}

export default function RequestsReviews() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const [activeTab, setActiveTab] = useState<"requests" | "history">("requests");
  const tabs = [
    { id: "requests" as const, label: "Requests & reviews" },
    { id: "history" as const, label: "Review history" },
  ];
  return <div className="space-y-4">
    <nav aria-label="Requests and review views" className="flex flex-wrap gap-1 border-b border-[var(--color-border)]">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={activeTab === tab.id}
          onClick={() => setActiveTab(tab.id)}
          className={`min-h-11 border-b-2 px-3 text-body font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${activeTab === tab.id ? "border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]" : "border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"}`}
        >
          {tab.label}
        </button>
      ))}
    </nav>
    {activeTab === "history"
      ? <WorkflowHistoryPanel />
      : currentUser?.role === "ADMIN"
        ? <AdminReviewInbox />
        : <OperationsRequestsReviews />}
  </div>;
}
