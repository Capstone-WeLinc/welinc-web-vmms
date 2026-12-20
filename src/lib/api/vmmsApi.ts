import { apiRequest, fetchJSON, useBackend } from "./httpClient";
import type {
  ActivityItem,
  GarageFullRecord,
  MaintenanceItem,
  SystemRecord,
  UserRecord,
  UserRole,
  VehicleRecord,
  VehicleRecordInput,
} from "../../types/vmms";

export interface VehicleOption {
  id?: string;
  value: string;
  label: string;
  plateNumber?: string;
  model?: string;
  status?: string;
  odometer?: number;
  branchGarageId?: string | null;
}

export interface PendingVrmsOdometerReview {
  id: string;
  repairTicketId: string;
  repairTicketNumber: string | null;
  outsideShopName: string | null;
  vehicleId: string;
  plateNumber: string;
  currentOdometer: number;
  isActive: boolean;
  serviceOdometerReading: number;
  occurredAt: string;
}

export interface PendingVrmsOdometerReviewPage {
  items: PendingVrmsOdometerReview[];
  nextCursor: string | null;
}

export interface PendingVrmsRetirementRequest {
  requestId: string;
  vmmsVehicleId: string;
  vehiclePlate: string;
  repairTicketId: string;
  repairTicketNumber: string;
  reason: string;
  estimatedRepairCost: number | null;
  occurredAt: string;
}

export interface PendingVrmsRetirementRequestPage {
  items: PendingVrmsRetirementRequest[];
  nextCursor: string | null;
}

export interface PendingVrmsVehicleRegisterRequest {
  requestId: string;
  plateNumber: string;
  model: string;
  garageId: string | null;
  note: string | null;
  requestedByName: string;
  occurredAt: string;
  createdAt: string;
  vehicleId: string | null;
}

export interface VrmsRepeatRepairAlert {
  eventId: string;
  vmmsVehicleId: string;
  vehiclePlate: string;
  category: string;
  repairTicketNumbers: string[];
  windowDays: number;
  count: number;
  occurredAt: string;
}

export interface VrmsRepeatRepairAlertPage {
  items: VrmsRepeatRepairAlert[];
  nextCursor: string | null;
}

export interface MaintenanceLogEditValues {
  maintenanceClass?: 'REPAIR' | 'PREVENTIVE';
  maintenanceRemarks?: string;
  serviceOdometerReading?: number;
  laborCost?: number;
}

import {
  AccountType,
  MaintenanceIntervalType,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTriggerType,
  type MaintenancePrediction,
  type MaintenancePredictionPreview,
  type MaintenanceTask,
  type VehicleRepairHistoryItem,
  type WorkOrderRepairReferral,
} from "../../types/maintenance";
import {
  getCalculatedMaintenanceStatus,
  isInProgressStatus,
} from "../utils/workOrders";
import type {
  ChecklistTemplateName,
  ChecklistItemTemplate,
} from "../../data/ChecklistData";
const useMaintenanceScheduleBackend = useBackend;
const vehicleMaintenanceStatus = "UNDER MAINTENANCE";

function normalizeMaintenanceStatusValue(status?: string | null): MaintenanceStatus {
  const normalized = (status ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");

  if (normalized === "in-progress") return MaintenanceStatus.IN_PROGRESS;
  if (normalized === "done") return MaintenanceStatus.DONE;
  if (normalized === "completed") return MaintenanceStatus.COMPLETED;
  if (normalized === "due") return MaintenanceStatus.DUE;
  if (normalized === "overdue") return MaintenanceStatus.OVERDUE;
  if (normalized === "cancelled") return MaintenanceStatus.CANCELLED;
  return MaintenanceStatus.UPCOMING;
}

function normalizeAccountTypeValue(value?: string | null) {
  const normalized = (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized) return undefined;
  if (normalized === "outsourced") return AccountType.OUTSOURCED;
  return AccountType.IN_HOUSE;
}

function normalizeTriggerTypeValue(value?: string | null) {
  const normalized = (value ?? "").trim().toUpperCase();
  if (normalized === MaintenanceTriggerType.TIME) return MaintenanceTriggerType.TIME;
  if (normalized === MaintenanceTriggerType.MANUAL) return MaintenanceTriggerType.MANUAL;
  if (normalized === MaintenanceTriggerType.ODOMETER) return MaintenanceTriggerType.ODOMETER;
  return undefined;
}

function normalizeIntervalTypeValue(value?: string | null) {
  const normalized = (value ?? "").trim().toUpperCase().replace(/-/g, "_");
  if (normalized === MaintenanceIntervalType.DAILY) return MaintenanceIntervalType.DAILY;
  if (normalized === MaintenanceIntervalType.WEEKLY) return MaintenanceIntervalType.WEEKLY;
  if (normalized === MaintenanceIntervalType.MONTHLY) return MaintenanceIntervalType.MONTHLY;
  if (normalized === MaintenanceIntervalType.QUARTERLY) return MaintenanceIntervalType.QUARTERLY;
  if (normalized === MaintenanceIntervalType.SEMI_ANNUALLY) return MaintenanceIntervalType.SEMI_ANNUALLY;
  if (normalized === "YEARLY" || normalized === MaintenanceIntervalType.ANNUALLY) {
    return MaintenanceIntervalType.ANNUALLY;
  }
  return undefined;
}

function formatLocalDateText(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeMaintenanceTask(
  task: MaintenanceTask,
  recalculateStatus = false,
): MaintenanceTask {
  const rawTask = task as MaintenanceTask & {
    createdAt?: string | null;
    log_number?: string | null;
    target_due_date?: string | null;
    expected_return_date?: string | null;
  };
  const date =
    task.date ||
    (typeof rawTask.createdAt === "string" ? rawTask.createdAt.slice(0, 10) : "") ||
    formatLocalDateText();
  const targetDueDate = task.targetDueDate ?? rawTask.target_due_date ?? null;
  const dueDate = task.dueDate ?? targetDueDate;
  const computedStatusRaw = (task as MaintenanceTask & { computedStatus?: string | null }).computedStatus;
  const normalizedTask = {
    ...task,
    workOrderNumber:
      task.workOrderNumber ??
      (task as MaintenanceTask & { work_order_number?: string }).work_order_number,
    logNumber: task.logNumber ?? rawTask.log_number ?? null,
    targetDueDate,
    expectedReturnDate:
      task.expectedReturnDate ?? rawTask.expected_return_date ?? dueDate,
    dueDate,
    dueOdometer: task.dueOdometer ?? (task as MaintenanceTask & { due_odometer?: number | null }).due_odometer ?? null,
    date,
    status: normalizeMaintenanceStatusValue(task.status),
    computedStatus: computedStatusRaw ? normalizeMaintenanceStatusValue(computedStatusRaw) : undefined,
    priority: Object.values(MaintenancePriority).includes(task.priority as MaintenancePriority)
      ? task.priority
      : MaintenancePriority.MEDIUM,
    accountType: normalizeAccountTypeValue(task.accountType),
    outsourcedProvider: task.outsourcedProvider,
    triggerType: normalizeTriggerTypeValue(task.triggerType),
    intervalType: normalizeIntervalTypeValue(task.intervalType),
    assignedDriver:
      task.assignedDriver ??
      (task as MaintenanceTask & { assignedMechanic?: string }).assignedMechanic ??
      "",
    chiefMechanicId: task.chiefMechanicId,
    chiefMechanic: task.chiefMechanic,
  };

  const backendPreferredStatus =
    normalizedTask.status === MaintenanceStatus.DONE ||
    normalizedTask.status === MaintenanceStatus.COMPLETED ||
    normalizedTask.status === MaintenanceStatus.CANCELLED
      ? normalizedTask.status
      : normalizedTask.computedStatus ?? normalizedTask.status;
  return {
    ...normalizedTask,
    status: recalculateStatus
      ? getCalculatedMaintenanceStatus({ ...normalizedTask, status: backendPreferredStatus })
      : backendPreferredStatus,
  };
}

function normalizeRole(role?: string | null) {
  return (role ?? "").trim().toUpperCase();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeUserRecord(user: unknown): UserRecord {
  const userObj = isPlainObject(user) ? user : {};
  const roleAssignments = Array.isArray(userObj.roles)
    ? userObj.roles.filter(isPlainObject)
    : [];
  const roleFromVmmsAssignment = roleAssignments.find(
    (entry) =>
      typeof entry.system === "string" &&
      entry.system.trim().toUpperCase() === "VMMS" &&
      typeof entry.role === "string" &&
      entry.role.trim().length > 0,
  )?.role;
  const fallbackRole = typeof roleFromVmmsAssignment === "string"
    ? roleFromVmmsAssignment
    : roleAssignments.length === 0 && typeof userObj.role === "string"
      ? userObj.role
      : undefined;

  return {
    ...userObj,
    role: normalizeRole(fallbackRole) as UserRole,
    updatedAt:
      typeof userObj.updatedAt === "string"
        ? userObj.updatedAt
        : typeof userObj.lastActive === "string"
          ? userObj.lastActive
          : undefined,
    status:
      typeof userObj.status === "string"
        ? userObj.status
        : userObj.isActive === false
        ? "Inactive"
        : "Active",
  } as UserRecord;
}

export async function getDashboardStats() {
  const [vehicles, schedules] = await Promise.all([
    getVehicles(),
    getMaintenanceSchedules(),
  ]);

  const now = new Date();
  const oneWeekAgo = new Date(now);
  oneWeekAgo.setDate(now.getDate() - 7);

  const totalVehicles = String(vehicles.length);
  const activeWorkOrders = String(
    schedules.filter((s) => (s.status ?? "") !== MaintenanceStatus.COMPLETED).length,
  );
  const overdueMaintenance = String(
    schedules.filter((s) => {
      if (!s.date) return false;
      const d = new Date(s.date);
      return d < now && (s.status ?? "") !== MaintenanceStatus.COMPLETED;
    }).length,
  );
  const completedThisWeek = String(
    schedules.filter((s) => {
      if ((s.status ?? "") !== MaintenanceStatus.COMPLETED) return false;
      if (!s.date) return false;
      const d = new Date(s.date);
      return d >= oneWeekAgo && d <= now;
    }).length,
  );

  return [
    {
      label: "Total Vehicles",
      value: totalVehicles,
      change: "",
      icon: "Truck",
      color: "var(--color-brand-primary)",
      bgColor: "var(--color-info-bg)",
    },
    {
      label: "Active Work Orders",
      value: activeWorkOrders,
      change: "",
      icon: "Wrench",
      color: "var(--color-brand-warning)",
      bgColor: "var(--color-warning-bg)",
    },
    {
      label: "Overdue Maintenance",
      value: overdueMaintenance,
      change: "",
      icon: "AlertTriangle",
      color: "var(--color-brand-danger)",
      bgColor: "var(--color-error-bg)",
    },
    {
      label: "Completed This Week",
      value: completedThisWeek,
      change: "",
      icon: "CheckCircle2",
      color: "var(--color-brand-success)",
      bgColor: "var(--color-success-bg)",
    },
  ];
}

export async function getRecentActivity(): Promise<ActivityItem[]> {
  const schedules = await getMaintenanceSchedules({ includeDeleted: true });
  return schedules
    .filter((schedule) => !schedule.deletedAt)
    .sort((left, right) => (right.date ?? "").localeCompare(left.date ?? ""))
    .slice(0, 8)
    .map((schedule) => ({
      action: `${schedule.title} work order`,
      vehicle: schedule.vehicleId,
      time: schedule.date ?? "",
      status:
        schedule.status === MaintenanceStatus.COMPLETED
          ? "completed"
          : schedule.status === MaintenanceStatus.IN_PROGRESS
            ? "in-progress"
            : schedule.status === MaintenanceStatus.OVERDUE
              ? "failed"
              : "scheduled",
    }));
}

export async function getUpcomingMaintenance(): Promise<MaintenanceItem[]> {
  const schedules = await getMaintenanceSchedules();
  return schedules
    .filter((schedule) =>
      schedule.status !== MaintenanceStatus.COMPLETED &&
      schedule.status !== MaintenanceStatus.CANCELLED,
    )
    .sort((left, right) =>
      (left.targetDueDate ?? left.dueDate ?? left.date ?? "").localeCompare(
        right.targetDueDate ?? right.dueDate ?? right.date ?? "",
      ),
    )
    .slice(0, 8)
    .map((schedule) => ({
      vehicle: schedule.vehicleId,
      task: schedule.title,
      due: schedule.targetDueDate ?? schedule.dueDate ?? schedule.date ?? "",
      priority: (schedule.priority ?? MaintenancePriority.MEDIUM).toLowerCase() as MaintenanceItem["priority"],
    }));
}

export async function getWorkOrders() {
  return getMaintenanceSchedules({ includeDeleted: true });
}

export async function getUsers(): Promise<UserRecord[]> {
  const people = await fetchJSON<Array<{
    id: string;
    userId?: string;
    name: string;
    email: string;
    role: UserRecord["role"];
    temporaryRoles?: string[];
  }>>('/mechanics');
  return people
    .filter((person) => !person.temporaryRoles?.includes(person.role))
    .map((person) => normalizeUserRecord({
      id: person.userId ?? person.id,
      name: person.name,
      email: person.email,
      role: person.role,
      status: 'Active',
      lastActive: '',
    }));
}
export async function getGarages(signal?: AbortSignal) {
  return fetchJSON<{ id: string; name: string; address?: string | null }[]>("/garages", { signal });
}

export async function getSystems(): Promise<SystemRecord[]> {
  return fetchJSON<SystemRecord[]>("/systems");
}

export interface OutsourcedProviderRecord {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  usageCount: number;
}

type OutsourcedProviderMutationRecord = Omit<
  OutsourcedProviderRecord,
  "usageCount"
>;

export async function getOutsourcedProviders() {
  return fetchJSON<OutsourcedProviderRecord[]>("/config/outsourced-providers");
}

export type OutsourcedProviderValues = {
  name: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
};

export async function createOutsourcedProvider(values: OutsourcedProviderValues) {
  return fetchJSON<OutsourcedProviderMutationRecord>("/config/outsourced-providers", {
    method: "POST",
    body: JSON.stringify(values),
  });
}

export async function updateOutsourcedProvider(
  id: string,
  values: Partial<OutsourcedProviderValues> & { isActive?: boolean },
) {
  return fetchJSON<OutsourcedProviderMutationRecord>(
    `/config/outsourced-providers/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(values),
    },
  );
}

export async function deleteOutsourcedProvider(id: string) {
  return fetchJSON<OutsourcedProviderMutationRecord>(
    `/config/outsourced-providers/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function updateWorkOrder(task: MaintenanceTask) {
  const updatedTask = await updateMaintenanceSchedule(task);
  if (isInProgressStatus(updatedTask.status)) {
    updateVehicleStatus(updatedTask.vehicleId, vehicleMaintenanceStatus).catch(
      (error) => {
        console.error("Failed to update vehicle status", error);
      },
    );
  }

  return updatedTask;
}

export async function updateWorkOrderProgress(
  taskId: string,
  progress: unknown,
) {
  return fetchJSON<{
    id: string;
    status?: MaintenanceStatus;
    approvalStatus?: string;
    workOrderProgress: unknown;
    repairReferral?: WorkOrderRepairReferral | null;
    partsCost?: number | string;
    laborCost?: number | string;
    totalCost?: number | string;
  }>(
    `/maintenance-schedules/${encodeURIComponent(taskId)}/progress`,
    {
      method: "PATCH",
      body: JSON.stringify(progress),
    },
  );
}

export async function retryWorkOrderRepairReferral(
  referralId: string,
): Promise<WorkOrderRepairReferral> {
  return fetchJSON<WorkOrderRepairReferral>(
    `/integrations/vrms/repair-referrals/${encodeURIComponent(referralId)}/retry`,
    { method: "POST" },
  );
}

export async function getWorkOrderRepairStatus(
  taskId: string,
): Promise<{
  repairReferral: WorkOrderRepairReferral | null;
  repairTicket: {
    repairTicketId: string;
    repairTicketNumber: string | null;
    status: string;
    outsideShopName: string | null;
  } | null;
}> {
  return fetchJSON<{
    repairReferral: WorkOrderRepairReferral | null;
    repairTicket: {
      repairTicketId: string;
      repairTicketNumber: string | null;
      status: string;
      outsideShopName: string | null;
    } | null;
  }>(
    `/maintenance-schedules/${encodeURIComponent(taskId)}/repair-status`,
  );
}

export type WorkOrderAttachment = {
  id: string;
  name: string;
  sizeMb: number;
  contentType?: string;
  storageName?: string;
};

export async function uploadWorkOrderAttachment(taskId: string, itemId: string, file: File): Promise<WorkOrderAttachment> {
  const body = new FormData();
  body.append("itemId", itemId);
  body.append("file", file);
  return apiRequest<WorkOrderAttachment>(`/maintenance-schedules/${encodeURIComponent(taskId)}/attachments`, {
    method: "POST",
    body,
  });
}

export async function deleteWorkOrderAttachment(taskId: string, attachmentId: string): Promise<void> {
  await apiRequest<void>(`/maintenance-schedules/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`, {
    method: "DELETE",
  });
}

export async function getWorkOrderAttachmentBlob(
  taskId: string,
  attachmentId: string,
): Promise<Blob> {
  return apiRequest<Blob>(
    `/maintenance-schedules/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
}

export async function openWorkOrderAttachment(
  taskId: string,
  attachment: Pick<WorkOrderAttachment, "id" | "name">,
): Promise<void> {
  const preview = window.open("about:blank", "_blank");
  if (!preview) throw new Error("Allow pop-ups to open this attachment.");
  try {
    const blob = await getWorkOrderAttachmentBlob(taskId, attachment.id);
    const objectUrl = URL.createObjectURL(blob);
    preview.location.href = objectUrl;
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (error) {
    preview.close();
    throw error;
  }
}

export async function getChecklistTemplates() {
  return fetchJSON<Record<ChecklistTemplateName, ChecklistItemTemplate[]>>(
    "/checklists",
  );
}

export interface ChecklistTemplateRevision {
  id: string;
  type: string;
  version: number;
  isActive: boolean;
  items: ChecklistItemTemplate[];
}

export async function getChecklistTemplateRevisions(): Promise<ChecklistTemplateRevision[]> {
  return fetchJSON<ChecklistTemplateRevision[]>("/checklists/snapshot");
}

export async function getChecklistTemplateId(type: string): Promise<string | undefined> {
  const template = await fetchJSON<{ id: string; items: ChecklistItemTemplate[] } | null>(
    `/checklists/type/${encodeURIComponent(type)}`,
  );
  if (!template?.id || !template.items?.length) throw new Error('The selected checklist is unavailable or empty. Refresh the templates and try again.');
  return template.id;
}

export async function saveChecklistTemplates(
  templates: Record<ChecklistTemplateName, ChecklistItemTemplate[]>,
) {
  const payload = Object.fromEntries(
    Object.entries(templates).map(([type, items]) => [type, { items }]),
  );
  return fetchJSON<Record<ChecklistTemplateName, ChecklistItemTemplate[]>>(
    "/checklists/sync",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export type CreateMaintenanceScheduleInput = Omit<MaintenanceTask, "id">;

export interface BmsOperationalHandoff {
  id: string;
  eventId: string;
  handoffType: "TRIP_ODOMETER" | "UTILIZATION_SUMMARY" | "PRE_TRIP_DEFECT" | "POST_TRIP_DEFECT";
  vehicleId: string;
  vehiclePlate: string;
  summaryId: string | null;
  revision: number | null;
  payload: Record<string, unknown>;
  status: string;
  receivedAt: string;
}

export type WorkflowHistoryEvent = {
  id: string;
  subjectType: string;
  subjectId: string;
  eventType: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  source: string;
  reason: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
};

export async function getWorkflowReviewHistory(page = 0): Promise<WorkflowHistoryEvent[]> {
  return fetchJSON<WorkflowHistoryEvent[]>(`/workflow-history/reviews?page=${page}`);
}

export async function getWorkflowHistory(
  subjectType: string,
  subjectId: string,
): Promise<WorkflowHistoryEvent[]> {
  return fetchJSON<WorkflowHistoryEvent[]>(
    `/workflow-history/${encodeURIComponent(subjectType)}/${encodeURIComponent(subjectId)}`,
  );
}

export async function getBmsOperationalHandoffs(): Promise<BmsOperationalHandoff[]> {
  return fetchJSON<BmsOperationalHandoff[]>("/bms-operational-handoffs/pending");
}

export async function decideBmsOperationalHandoff(
  id: string,
  decision: "CONFIRMED" | "DISMISSED",
  reason?: string,
) {
  if (!useMaintenanceScheduleBackend) throw new Error("Pretrip handoff review requires the connected backend.");
  return fetchJSON<BmsOperationalHandoff>(`/bms-operational-handoffs/${encodeURIComponent(id)}/decision`, {
    method: "POST",
    body: JSON.stringify({ decision, reason }),
  });
}

export interface MaintenanceScheduleExtensionRequest {
  id: string;
  actorName: string;
  requestedDueDate: string | null;
  approvedDueDate: string | null;
  reason: string;
  reviewStatus: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  reviewedByName: string | null;
  reviewReason: string | null;
  requestedAt: string;
  reviewedAt: string | null;
}

export interface MaintenanceScheduleExtensionHistory {
  currentTargetDueDate: string | null;
  requests: MaintenanceScheduleExtensionRequest[];
  extensionEvents: {
    extensionId: string;
    eventType: "REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";
    actorName: string;
    previousDueDate: string | null;
    requestedDueDate: string | null;
    approvedDueDate: string | null;
    reason: string | null;
    recordedAt: string;
  }[];
  rescheduleEvents: {
    source: "MANUAL" | "EXTENSION_APPROVAL";
    actorName: string;
    previousStartDate: string | null;
    newStartDate: string | null;
    previousTargetDueDate: string | null;
    newTargetDueDate: string | null;
    changedAt: string;
  }[];
}

export interface PendingMaintenanceScheduleExtension {
  id: string;
  scheduleId: string;
  actorName: string;
  requestedDueDate: string | null;
  approvedDueDate: string | null;
  reason: string;
  requestedAt: string;
  schedule: {
    workOrderNumber: string | null;
    vehicleId: string;
    title: string;
    status: MaintenanceStatus;
    targetDueDate: string | null;
    assignedMechanic: string;
  };
}

export interface MaintenanceScheduleExtensionReviewResult {
  id: string;
  scheduleId: string;
  reviewStatus: "APPROVED" | "REJECTED";
  requestedDueDate: string | null;
  approvedDueDate: string | null;
  targetDueDate: string | null;
  status: MaintenanceStatus;
  reviewedByName: string;
  reviewReason: string | null;
  reviewedAt: string;
}

export async function getMaintenanceSchedules(options?: {
  statuses?: string[];
  includeDeleted?: boolean;
  signal?: AbortSignal;
}) {
  const allowedStatuses = options?.statuses?.map((status) => status.trim()).filter(Boolean);
  const includeDeleted = options?.includeDeleted === true;

  const queryParams = new URLSearchParams();
  allowedStatuses?.forEach((status) => queryParams.append("status", status));
  if (includeDeleted) queryParams.set("includeDeleted", "true");
  const query = queryParams.size ? `?${queryParams.toString()}` : "";

  const schedules = (await fetchJSON<MaintenanceTask[]>("/maintenance-schedules" + query, { signal: options?.signal }))
    .map((schedule) => normalizeMaintenanceTask(schedule));

  return allowedStatuses?.length
    ? schedules.filter((schedule) => allowedStatuses.includes(schedule.status))
    : schedules;
}

export async function getMaintenancePredictions(signal?: AbortSignal): Promise<
  MaintenancePrediction[]
> {
  if (!useMaintenanceScheduleBackend) {
    throw new Error("Predictive maintenance requires the VMMMS API.");
  }
  return fetchJSON<MaintenancePrediction[]>("/maintenance-schedules/predictions", { signal });
}

export async function previewMaintenanceSchedulePrediction(
  vehiclePlate: string,
  dueOdometer: number,
): Promise<MaintenancePredictionPreview | null> {
  const query = new URLSearchParams({ vehiclePlate, dueOdometer: String(dueOdometer) });
  return fetchJSON<MaintenancePredictionPreview | null>(
    `/maintenance-schedules/predictions/preview?${query.toString()}`,
  );
}

export async function createMaintenanceSchedule(
  schedule: CreateMaintenanceScheduleInput,
) {
  // Backend expects a narrower DTO — only send supported fields
  const payload = {
    timeIntervalValue: schedule.timeIntervalValue,
    timeIntervalUnit: schedule.timeIntervalUnit,
    startDate: schedule.startDate,
    targetDueDate: schedule.targetDueDate,
    expectedReturnDate: schedule.expectedReturnDate || null,
    checklistTemplateId: schedule.checklistTemplateId,
    vehicleId: schedule.vehicleId,
    title: schedule.title,
    assignedDriver: schedule.assignedDriver,
    chiefMechanicId: schedule.chiefMechanicId,
    chiefMechanic: schedule.chiefMechanic,
    status: schedule.status,
    priority: schedule.priority ?? MaintenancePriority.MEDIUM,
    garageId: schedule.garageId,
    accountType: schedule.accountType,
    outsourcedProvider: schedule.outsourcedProvider,
    odometerReading: schedule.odometerReading,
    triggerType: schedule.triggerType,
    intervalKm: schedule.intervalKm,
    bufferDistanceKm: schedule.bufferDistanceKm,
    useVehicleDefaults: schedule.useVehicleDefaults,
    startingReferenceReadingKm: schedule.startingReferenceReadingKm,
    intervalType: schedule.intervalType,
    startReferenceDate: schedule.startReferenceDate,
  };

  return fetchJSON<MaintenanceTask>("/maintenance-schedules", {
    method: "POST",
    body: JSON.stringify(payload),
  }).then(normalizeMaintenanceTask);
}

export async function updateMaintenanceSchedule(schedule: MaintenanceTask) {
  const payload = {
    timeIntervalValue: schedule.timeIntervalValue,
    timeIntervalUnit: schedule.timeIntervalUnit,
    startDate: schedule.startDate,
    targetDueDate: schedule.targetDueDate,
    expectedReturnDate: schedule.expectedReturnDate || null,
    checklistTemplateId: schedule.checklistTemplateId,
    vehicleId: schedule.vehicleId,
    title: schedule.title,
    assignedDriver: schedule.assignedDriver,
    chiefMechanicId: schedule.chiefMechanicId,
    chiefMechanic: schedule.chiefMechanic,
    status: schedule.status,
    priority: schedule.priority ?? MaintenancePriority.MEDIUM,
    garageId: schedule.garageId,
    accountType: schedule.accountType,
    outsourcedProvider: schedule.outsourcedProvider,
    odometerReading: schedule.odometerReading,
    triggerType: schedule.triggerType,
    intervalKm: schedule.intervalKm,
    bufferDistanceKm: schedule.bufferDistanceKm,
    useVehicleDefaults: schedule.useVehicleDefaults,
    startingReferenceReadingKm: schedule.startingReferenceReadingKm,
    intervalType: schedule.intervalType,
    startReferenceDate: schedule.startReferenceDate,
  };

  return fetchJSON<MaintenanceTask>(
    `/maintenance-schedules/${encodeURIComponent(schedule.id)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  ).then(normalizeMaintenanceTask);
}

export async function updateWorkOrderPriority(
  id: string,
  priority: MaintenancePriority,
): Promise<Pick<MaintenanceTask, "id" | "priority">> {
  const result = await fetchJSON<{ id: string; priority: MaintenancePriority }>(
    `/maintenance-schedules/${encodeURIComponent(id)}/priority`,
    { method: "PATCH", body: JSON.stringify({ priority }) },
  );
  return result;
}

export async function cancelMaintenanceSchedule(schedule: MaintenanceTask, reason: string): Promise<MaintenanceTask> {
  if (!useMaintenanceScheduleBackend) throw new Error('Cancellation requires a connected backend to record the Operations audit trail.');
  const result = await fetchJSON<Pick<MaintenanceTask, 'id' | 'status' | 'cancellations'>>(
    `/maintenance-schedules/${encodeURIComponent(schedule.id)}/cancel`,
    { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
  );
  return { ...schedule, ...result };
}

export async function reviewMaintenanceScheduleCancellation(
  scheduleId: string,
  requestId: string,
  decision: 'APPROVE' | 'REJECT',
  reason?: string,
): Promise<Pick<MaintenanceTask, 'id' | 'status' | 'cancellations'>> {
  if (!useMaintenanceScheduleBackend) throw new Error('Cancellation review requires the connected backend.');
  const result = await fetchJSON<Pick<MaintenanceTask, 'id' | 'status' | 'cancellations'>>(
    `/maintenance-schedules/${encodeURIComponent(scheduleId)}/cancellation-requests/${encodeURIComponent(requestId)}/review`,
    { method: 'POST', body: JSON.stringify({ decision, reason: reason?.trim() }) },
  );
  return result;
}

export async function getMaintenanceScheduleExtensionHistory(
  scheduleId: string,
): Promise<MaintenanceScheduleExtensionHistory> {
  if (!useMaintenanceScheduleBackend) {
    throw new Error("Schedule extension history requires the connected backend audit trail.");
  }
  return fetchJSON<MaintenanceScheduleExtensionHistory>(
    `/maintenance-schedules/${encodeURIComponent(scheduleId)}/extensions`,
  );
}

export async function getPendingMaintenanceScheduleExtensions(
  cursor?: string | null,
): Promise<{
  items: PendingMaintenanceScheduleExtension[];
  nextCursor: string | null;
}> {
  if (!useMaintenanceScheduleBackend) {
    throw new Error("Extension review requires the connected backend.");
  }
  const query = cursor
    ? `?cursor=${encodeURIComponent(cursor)}`
    : "";
  return fetchJSON<{
    items: PendingMaintenanceScheduleExtension[];
    nextCursor: string | null;
  }>(
    `/maintenance-schedules/extensions/pending${query}`,
  );
}

export async function getPendingMaintenanceScheduleExtensionCount(): Promise<number> {
  let cursor: string | null = null;
  let count = 0;

  do {
    const page = await getPendingMaintenanceScheduleExtensions(cursor);
    count += page.items.length;
    cursor = page.nextCursor;
  } while (cursor);

  return count;
}

export async function reviewMaintenanceScheduleExtension(
  scheduleId: string,
  requestId: string,
  decision: "APPROVE" | "REJECT",
  reason?: string,
  targetDueDate?: string,
): Promise<MaintenanceScheduleExtensionReviewResult> {
  if (!useMaintenanceScheduleBackend) {
    throw new Error("Extension review requires the connected backend.");
  }
  return fetchJSON<MaintenanceScheduleExtensionReviewResult>(
    `/maintenance-schedules/${encodeURIComponent(scheduleId)}/extensions/${encodeURIComponent(requestId)}/review`,
    {
      method: "POST",
      body: JSON.stringify({ decision, reason: reason?.trim(), targetDueDate }),
    },
  );
}

export async function cancelMaintenanceLog(schedule: MaintenanceTask, reason: string): Promise<MaintenanceTask> {
  if (!useMaintenanceScheduleBackend) throw new Error('Maintenance log cancellation requires the backend audit trail.');
  const result = await fetchJSON<Pick<MaintenanceTask, 'id' | 'status' | 'cancellations'>>(
    `/maintenance-schedules/${encodeURIComponent(schedule.id)}/cancel-log`,
    { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
  );
  return { ...schedule, ...result };
}

export async function unlockMaintenanceLog(id: string, reason: string) {
  if (!useMaintenanceScheduleBackend) throw new Error('Maintenance-log unlock requires the backend audit trail.');
  return fetchJSON<{ id: string; scheduleId: string; createdAt: string; reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'LEGACY'; actorId: string; actorName: string; reason: string; reviewedAt: string | null; activatedAt: string | null; consumedAt: string | null }>(
    `/maintenance-schedules/${encodeURIComponent(id)}/unlock-log`,
    { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
  );
}

export async function reviewMaintenanceLogUnlock(
  scheduleId: string, requestId: string, decision: 'APPROVE' | 'REJECT', reason?: string,
) {
  return fetchJSON<{
    id: string;
    scheduleId: string;
    reviewStatus: 'APPROVED' | 'REJECTED';
    reviewedById: string;
    reviewedByName: string;
    reviewReason: string | null;
    reviewedAt: string;
    activatedAt: string | null;
  }>(
    `/maintenance-schedules/${encodeURIComponent(scheduleId)}/unlock-requests/${encodeURIComponent(requestId)}/review`,
    { method: 'POST', body: JSON.stringify({ decision, reason: reason?.trim() }) },
  );
}

export async function updateMaintenanceLog(id: string, changes: MaintenanceLogEditValues) {
  if (!useMaintenanceScheduleBackend) throw new Error('Maintenance-log editing requires the backend audit trail.');
  return fetchJSON<{
    id: string;
    status: MaintenanceStatus;
    workOrderProgress: Record<string, unknown>;
    partsCost: number;
    laborCost: number;
    totalCost: number;
    relocked: true;
  }>(`/maintenance-schedules/${encodeURIComponent(id)}/log-edit`, {
    method: 'PATCH', body: JSON.stringify(changes),
  });
}

export async function voidMaintenanceLog(id: string, reason: string) {
  if (!useMaintenanceScheduleBackend) throw new Error('Maintenance-log voiding requires the backend audit trail.');
  return fetchJSON<Pick<MaintenanceTask, 'id' | 'status' | 'cancellations'>>(
    `/maintenance-schedules/${encodeURIComponent(id)}/void-log`,
    { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
  );
}

export async function deleteMaintenanceSchedule(id: string) {
  return fetchJSON<void>(`/maintenance-schedules/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getVehicles(activeOnly = true, signal?: AbortSignal): Promise<VehicleOption[]> {
  const vehicles = await fetchJSON<
    Array<{
      id: string;
      plateNumber: string;
      model: string;
      status?: string;
      odometer?: number;
      garageId?: string | null;
    }>
  >(`/vehicles${activeOnly ? "?activeOnly=true" : ""}`, { signal });

  return vehicles.map((vehicle) => ({
    id: vehicle.id,
    value: vehicle.plateNumber,
    label: `${vehicle.plateNumber} - ${vehicle.model}`,
    plateNumber: vehicle.plateNumber,
    model: vehicle.model,
    status: vehicle.status,
    odometer: vehicle.odometer,
    branchGarageId: vehicle.garageId,
  }));
}

export async function updateVehicleStatus(vehicleId: string, status: string) {
  return fetchJSON<{ vehicleId: string; status: string }>(
    `/vehicles/${encodeURIComponent(vehicleId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

export type {
  MaintenanceTask,
  MaintenanceStatus,
  ChecklistTemplateName,
  ChecklistItemTemplate,
};

// Re-export the shared VMMS data contracts used by feature modules.
export type {
  DashboardStat,
  ActivityItem,
  MaintenanceItem,
  UserStatus,
  UserRecord,
  UserRole,
  UserCreateInput,
  VehicleRecord,
  VehicleRecordInput,
  GarageFullRecord,
} from "../../types/vmms";

// ─── Vehicle Management CRUD ───────────────────────────────────────────────

export type VehicleAuditEntry = {
  id: string;
  email: string;
  action: string;
  fieldName: string;
  previousValue: string | null;
  newValue: string | null;
  createdAt: string;
};

export type VehicleMaintenanceCategoryDefault = {
  checklistTemplateId: string;
  type: string;
  intervalKm: number | null;
  bufferDistanceKm: number | null;
};

export type VehicleMaintenanceDefaults = {
  vehicleId: string;
  plateNumber: string;
  baseIntervalKm: number | null;
  baseBufferDistanceKm: number | null;
  categories: VehicleMaintenanceCategoryDefault[];
};

export type UpdateVehicleMaintenanceDefaultsInput = {
  baseIntervalKm: string;
  baseBufferDistanceKm: string;
  categoryOverrides: Array<{
    checklistTemplateId: string;
    intervalKm: string;
    bufferDistanceKm: string;
  }>;
};

export type AuditLogRecord = {
  id: string;
  source: "business";
  category:
    | "vehicle"
    | "fuel"
    | "maintenance_schedule"
    | "maintenance_costing";
  actor: string;
  action: string;
  entity: string;
  details: string | null;
  previousValue: string | null;
  newValue: string | null;
  createdAt: string;
};

export async function getAuditLogs(): Promise<AuditLogRecord[]> {
  const result = await fetchJSON<{ records?: Omit<AuditLogRecord, "source">[] }>("/audit-logs/business");
  return (result.records ?? []).map((record) => ({ ...record, source: "business" }));
}
export async function getVehicleRecords(): Promise<VehicleRecord[]> {
  return fetchJSON<VehicleRecord[]>("/vehicles");
}

export async function getInTransitVehicleIds(): Promise<string[]> {
  const result = await fetchJSON<{ vehicleIds: string[] }>("/vehicles/in-transit");
  return Array.isArray(result.vehicleIds)
    ? result.vehicleIds.filter((id): id is string => typeof id === "string")
    : [];
}

export async function getVehicleAuditHistory(vehicleId: string): Promise<VehicleAuditEntry[]> {
  return fetchJSON<VehicleAuditEntry[]>(`/vehicles/${encodeURIComponent(vehicleId)}/audit`);
}

export async function getVehicleRepairHistory(
  vehicleId: string,
  cursor?: string | null,
  limit = 50,
): Promise<{ items: VehicleRepairHistoryItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return fetchJSON<{
    items: VehicleRepairHistoryItem[];
    nextCursor: string | null;
  }>(
    `/vehicles/${encodeURIComponent(vehicleId)}/repair-history?${params.toString()}`,
  );
}

export async function getVehicleMaintenanceDefaults(
  vehicleId: string,
): Promise<VehicleMaintenanceDefaults> {
  return fetchJSON<VehicleMaintenanceDefaults>(
    `/vehicles/${encodeURIComponent(vehicleId)}/maintenance-defaults`,
  );
}

export async function updateVehicleMaintenanceDefaults(
  vehicleId: string,
  input: UpdateVehicleMaintenanceDefaultsInput,
): Promise<VehicleMaintenanceDefaults> {
  return fetchJSON<VehicleMaintenanceDefaults>(
    `/vehicles/${encodeURIComponent(vehicleId)}/maintenance-defaults`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
}

export async function createVehicleRecord(
  dto: VehicleRecordInput,
): Promise<VehicleRecord> {
  return fetchJSON<VehicleRecord>("/vehicles", {
    method: "POST",
    body: JSON.stringify(dto),
  });
}

export type VehicleImportResult = {
  imported: number;
  rows: VehicleImportRow[];
};

export type VehicleImportRow = {
  row: number;
  plateNumber: string;
  make: string;
  model: string;
  year: string;
  engineType: string;
  truckSizeCategory: string;
  garageBranch: string;
  odometerBaseline: string;
  errors: string[];
};

export async function previewVehicleImport(file: File): Promise<VehicleImportResult> {
  if (!useBackend) throw new Error("Vehicle import requires the VMMMS backend.");
  const body = new FormData();
  body.append("file", file);
  return apiRequest<VehicleImportResult>("/vehicles/import/preview", { method: "POST", body });
}

export async function saveVehicleImport(rows: VehicleImportRow[]): Promise<VehicleImportResult> {
  if (!useBackend) throw new Error("Vehicle import requires the VMMMS backend.");
  return fetchJSON<VehicleImportResult>("/vehicles/import", {
    method: "POST",
    body: JSON.stringify({ rows }),
  });
}

export type OdometerImportStatus = "READY" | "UPDATED" | "UNCHANGED" | "ERROR";

export type OdometerImportRow = {
  row: number;
  plateNumber: string;
  odometerReading: string;
  currentOdometer: number | null;
  status: OdometerImportStatus;
  errors: string[];
};

export type OdometerImportInput = Pick<
  OdometerImportRow,
  "row" | "plateNumber" | "odometerReading"
>;

export type OdometerImportResult = {
  updated: number;
  unchanged: number;
  rows: OdometerImportRow[];
};

export type BulkVehicleOdometerUpdateResult = {
  updated: number;
  unchanged: number;
  failed: number;
  results: Array<{
    vehicleId: string;
    odometer: number;
    currentOdometer: number | null;
    status: "UPDATED" | "UNCHANGED" | "ERROR";
    message?: string;
  }>;
};

export async function previewOdometerImport(file: File): Promise<OdometerImportResult> {
  if (!useBackend) throw new Error("Odometer import requires the VMMMS backend.");
  const body = new FormData();
  body.append("file", file);
  return apiRequest<OdometerImportResult>("/vehicles/odometer/import/preview", {
    method: "POST",
    body,
  });
}

export async function saveOdometerImport(
  rows: OdometerImportInput[],
): Promise<OdometerImportResult> {
  if (!useBackend) throw new Error("Odometer import requires the VMMMS backend.");
  return fetchJSON<OdometerImportResult>("/vehicles/odometer/import", {
    method: "POST",
    body: JSON.stringify({ rows }),
  });
}

export async function updateVehicleRecord(
  id: string,
  dto: Partial<Omit<VehicleRecord, "id" | "garageId" | "garageName" | "odometer" | "createdAt" | "updatedAt">> & { garageId?: string },
): Promise<VehicleRecord> {
  return fetchJSON<VehicleRecord>(`/vehicles/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(dto),
  });
}

export async function updateVehicleOdometerRecord(
  id: string,
  odometer: number,
): Promise<VehicleRecord> {
  if (!Number.isSafeInteger(odometer) || odometer < 1 || odometer > 2147483647) {
    throw new Error("Enter a positive whole-number odometer reading.");
  }
  return fetchJSON<VehicleRecord>(`/vehicles/${encodeURIComponent(id)}/odometer`, {
    method: "PATCH",
    body: JSON.stringify({ odometer }),
  });
}

export async function getPendingVrmsOdometerReviews(
  cursor?: string,
  signal?: AbortSignal,
): Promise<PendingVrmsOdometerReviewPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return fetchJSON<PendingVrmsOdometerReviewPage>(
    `/vehicles/odometer-reviews/pending${query}`,
    { signal },
  );
}

export type PendingQueueCountSummary = {
  count: number;
  hasMore: boolean;
};

async function countPendingPages<T>(
  loadPage: (
    cursor?: string,
    signal?: AbortSignal,
  ) => Promise<{ items: T[]; nextCursor: string | null }>,
  signal?: AbortSignal,
): Promise<PendingQueueCountSummary> {
  let cursor: string | undefined;
  let count = 0;
  const seenCursors = new Set<string>();

  do {
    const page = await loadPage(cursor, signal);
    count += page.items.length;
    if (!page.nextCursor) return { count, hasMore: false };
    if (seenCursors.has(page.nextCursor)) return { count, hasMore: true };
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);

  return { count, hasMore: false };
}

export async function getPendingVrmsOdometerReviewCountSummary(
  signal?: AbortSignal,
): Promise<PendingQueueCountSummary> {
  return countPendingPages(getPendingVrmsOdometerReviews, signal);
}

export async function getPendingVrmsRetirementRequests(
  cursor?: string,
  signal?: AbortSignal,
): Promise<PendingVrmsRetirementRequestPage> {
  if (!useBackend) {
    throw new Error('VRMS retirement requests require the backend.');
  }
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return fetchJSON<PendingVrmsRetirementRequestPage>(
    `/integrations/vrms/retirement-requests/pending${query}`,
    { signal },
  );
}

export async function getPendingVrmsRetirementRequestCountSummary(
  signal?: AbortSignal,
): Promise<PendingQueueCountSummary> {
  return countPendingPages(getPendingVrmsRetirementRequests, signal);
}

export async function getPendingVrmsVehicleRegisterRequests(signal?: AbortSignal): Promise<PendingVrmsVehicleRegisterRequest[]> {
  return fetchJSON<PendingVrmsVehicleRegisterRequest[]>(
    '/integrations/vrms/vehicle-register-requests/pending',
    { signal },
  );
}

export async function decideVrmsRetirementRequest(
  requestId: string,
  decision: 'APPROVED' | 'DECLINED',
  reason?: string,
) {
  if (!useBackend) {
    throw new Error('VRMS retirement decisions require the backend.');
  }
  return fetchJSON<{
    requestId: string;
    decision: 'APPROVED' | 'DECLINED';
    reason: string | null;
    deliveryEventId: string;
    deliveryStatus: 'QUEUED';
  }>(
    `/integrations/vrms/retirement-requests/${encodeURIComponent(requestId)}/decision`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }),
    },
  );
}

export async function getVrmsRepeatRepairAlerts(
  cursor?: string,
): Promise<VrmsRepeatRepairAlertPage> {
  if (!useBackend) {
    throw new Error('VRMS repeated-repair alerts require the backend.');
  }
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return fetchJSON<VrmsRepeatRepairAlertPage>(
    `/integrations/vrms/repeat-repairs${query}`,
  );
}

export async function confirmVrmsOdometerReview(id: string) {
  if (!useBackend) {
    throw new Error("VRMS odometer review requires the backend.");
  }
  return fetchJSON<{ id: string; status: "CONFIRMED" }>(
    `/vehicles/odometer-reviews/${encodeURIComponent(id)}/confirm`,
    { method: "POST" },
  );
}

export async function dismissVrmsOdometerReview(id: string) {
  if (!useBackend) {
    throw new Error("VRMS odometer review requires the backend.");
  }
  return fetchJSON<{ id: string; status: "DISMISSED" }>(
    `/vehicles/odometer-reviews/${encodeURIComponent(id)}/dismiss`,
    { method: "POST" },
  );
}

export async function bulkUpdateVehicleOdometerRecords(
  items: Array<{ vehicleId: string; odometer: number }>,
): Promise<BulkVehicleOdometerUpdateResult> {
  return fetchJSON<BulkVehicleOdometerUpdateResult>("/vehicles/odometer/bulk", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export async function deleteVehicleRecord(id: string): Promise<void> {
  return fetchJSON<void>(`/vehicles/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ─── Garage Management CRUD ────────────────────────────────────────────────

export async function getGarageRecords(): Promise<GarageFullRecord[]> {
  return fetchJSON<GarageFullRecord[]>("/garages");
}

export async function createGarageRecord(
  dto: Omit<GarageFullRecord, "id" | "createdAt" | "updatedAt">,
): Promise<GarageFullRecord> {
  return fetchJSON<GarageFullRecord>("/garages", {
    method: "POST",
    body: JSON.stringify(dto),
  });
}

export async function updateGarageRecord(
  id: string,
  dto: Partial<Omit<GarageFullRecord, "id" | "createdAt" | "updatedAt">>,
): Promise<GarageFullRecord> {
  return fetchJSON<GarageFullRecord>(`/garages/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(dto),
  });
}

export async function deleteGarageRecord(id: string): Promise<void> {
  return fetchJSON<void>(`/garages/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
