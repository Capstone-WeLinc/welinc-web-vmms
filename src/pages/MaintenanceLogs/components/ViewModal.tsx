import { ArrowLeft, Ban, CalendarDays, Car, CircleDollarSign, ClipboardCheck, KeyRound, Pencil, ShieldCheck, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { DetailField as LabelValue, DetailGrid, DetailSection, MaintenanceStatusBadge } from "../../../components/ui";
import WorkOrderAttachmentPreview from "../../../components/WorkOrderAttachmentPreview";
import { MaintenanceStatus } from "../../../types/maintenance";

export interface MaintenanceLogDetail {
  id: string;
  isFormalLog: boolean;
  logNumber: string;
  plateNo: string;
  vehicleModel?: string;
  workOrder: string;
  workOrderNumber: string;
  class: "Preventive" | "Repair";
  date: string;
  startedAt?: string | null;
  completedAt: string | null;
  garage: string;
  accountType: string;
  outsourcedProvider?: string;
  triggerType: string;
  intervalKm: string;
  bufferDistanceKm: string;
  odometerReading: number;
  status: "Completed" | "Cancelled" | "Voided" | "Flagged";
  mechanic: string;
  chiefMechanic: string;
  checklistCompleted: number;
  checklistTotal: number;
  checklistItems: Array<{ item: string; status: string; note: string }>;
  executionCompleted: number;
  executionTotal: number;
  executionItems: Array<{
    id: string;
    item: string;
    status: string;
    note: string;
    partsUsed: string;
    quantity: string;
    unitPrice: number;
    lineTotal: number;
    attachments: Array<{ id: string; name: string; storageName?: string; contentType?: string }>;
  }>;
  changedParts: number;
  laborCost: number;
  partsCost: number;
  materialCost: number;
  costBreakdown: Array<{
    item: string;
    partsUsed: string;
    quantity: string;
    unitPrice: number;
    lineTotal: number;
  }>;
  cost: number;
  remarks: string;
  technicianSignature: string;
  approvalStatus: string;
  unlockRequests: Array<{
    id: string;
    actorName: string;
    reason: string;
    reviewStatus: string;
    reviewedByName?: string | null;
    reviewReason?: string | null;
    createdAt?: string;
    reviewedAt?: string | null;
    activatedAt?: string | null;
    consumedAt?: string | null;
  }>;
  cancellationRequests: Array<{
    id: string;
    actorId?: string;
    actorRole?: string | null;
    actorName: string;
    reason: string;
    reviewStatus: string;
    reviewedByName?: string | null;
    reviewReason?: string | null;
    reviewedAt?: string | null;
  }>;
}

export type MaintenanceLogAction =
  | "unlock"
  | "void"
  | "approve-void"
  | "reject-void"
  | "approve-unlock"
  | "reject-unlock";

interface ViewPageProps {
  log: MaintenanceLogDetail;
  isAdmin: boolean;
  isOperations: boolean;
  currentUserId?: string;
  onBack: () => void;
  onAction: (
    action: MaintenanceLogAction,
    log: MaintenanceLogDetail,
    requestId?: string,
  ) => void;
  onEdit: (log: MaintenanceLogDetail) => void;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const formatTitleCase = (value: string) => value
  .trim()
  .replace(/[_]+/g, " ")
  .toLocaleLowerCase()
  .replace(/(^|[\s-])([a-z])/g, (_match, separator: string, letter: string) => `${separator}${letter.toLocaleUpperCase()}`);

const getLogStatusBadge = (status: MaintenanceLogDetail["status"]) => ({
  status: status === "Completed"
    ? MaintenanceStatus.COMPLETED
    : status === "Flagged"
      ? MaintenanceStatus.OVERDUE
      : MaintenanceStatus.CANCELLED,
  label: status,
});

const ProgressSummary = ({ completed, total }: { completed: number; total: number }) => {
  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  return (
    <div className="min-w-36">
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-[var(--color-text-secondary)]">Progress</span>
        <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{completed}/{total}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--color-input-bg)]" role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(total, 1)} aria-valuenow={Math.min(completed, total)} aria-label={`${completed} of ${total} items complete`}>
        <div className="h-full rounded-full bg-[var(--color-brand-primary)] transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
};

const getProgressStatusBadge = (status: string) => {
  const normalized = status.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const knownStatuses: Record<string, { label: string; className: string }> = {
    pass: { label: "Pass", className: "bg-emerald-50 text-emerald-800" },
    fail: { label: "Fail", className: "bg-red-50 text-red-800" },
    changed: { label: "Changed", className: "bg-blue-50 text-blue-800" },
    checked: { label: "Checked", className: "bg-emerald-50 text-emerald-800" },
    notchecked: { label: "Not checked", className: "bg-amber-50 text-amber-900" },
    pending: { label: "Pending", className: "bg-slate-100 text-slate-700" },
  };
  return knownStatuses[normalized] ?? {
    label: status.trim() || "Not recorded",
    className: "bg-slate-100 text-slate-700",
  };
};

const formatDate = (value?: string | null) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" }).format(date);
};

const formatDateTime = (value?: string | null) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
};

const getUnlockWindowState = (request: MaintenanceLogDetail["unlockRequests"][number]) => {
  if (request.reviewStatus !== "APPROVED" || request.consumedAt || !request.activatedAt) return null;
  const expiresAt = new Date(request.activatedAt).getTime() + 15 * 60 * 1000;
  return expiresAt > Date.now() ? { label: "Edit window active", expiresAt } : { label: "Edit window expired", expiresAt };
};

const formatWorkOrderTimestamp = (value?: string | null) => {
  if (!value) return "Not started";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Manila",
      }).format(date);
};

const ActionButton = ({
  children,
  onClick,
  danger = false,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
      danger
        ? "border-red-200 bg-white text-red-700 hover:bg-red-50 focus-visible:outline-red-700"
        : "border-[var(--color-border)] bg-white text-[var(--color-text-primary)] hover:bg-[var(--color-input-bg)] focus-visible:outline-[#070b45]"
    }`}
  >
    {children}
  </button>
);

export default function MaintenanceLogDetailsPage({
  log,
  isAdmin,
  isOperations,
  currentUserId,
  onBack,
  onAction,
  onEdit,
}: ViewPageProps) {
  const pendingVoid = log.cancellationRequests.find(
    (request) => request.reviewStatus === "PENDING",
  );
  const pendingUnlock = log.unlockRequests.find(
    (request) => request.reviewStatus === "PENDING",
  );
  const activeUnlock = log.unlockRequests.some(
    (request) => request.reviewStatus === "APPROVED" && !request.consumedAt,
  );
  const closed = log.status === "Completed" || log.status === "Cancelled" || log.status === "Voided";
  const canReviewVoid = Boolean(
    isAdmin && currentUserId && pendingVoid && pendingVoid.actorId !== currentUserId,
  );
  const canRequestUnlock = Boolean(isOperations && log.isFormalLog && closed && !pendingVoid && !pendingUnlock && !activeUnlock);
  const canRequestVoid = Boolean((isOperations || isAdmin) && log.isFormalLog && log.status === "Completed" && !pendingVoid && !pendingUnlock);
  const canEditUnlocked = Boolean(isOperations && log.isFormalLog && activeUnlock);
  const canReviewUnlock = Boolean(isAdmin && log.isFormalLog && pendingUnlock);
  const hasAvailableActions = canRequestUnlock || canRequestVoid || canEditUnlocked || canReviewUnlock || Boolean(canReviewVoid && log.isFormalLog);
  const statusBadge = getLogStatusBadge(log.status);
  const ClassIcon = log.class === "Repair" ? Wrench : ShieldCheck;

  return (
    <main className="space-y-6" aria-labelledby="maintenance-log-detail-title">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-lg py-2 pr-3 text-sm font-semibold text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-brand-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Back to Maintenance Logs
      </button>

      <header className="overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-card-bg)] shadow-sm">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-brand-primary)]">Maintenance record</p>
            <h1 id="maintenance-log-detail-title" className="mt-1 text-2xl font-bold text-[var(--color-text-primary)]">
              Log {log.logNumber}
            </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            {log.workOrderNumber} · {log.workOrder}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <MaintenanceStatusBadge status={statusBadge.status} label={statusBadge.label} />
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold ${log.class === "Repair" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            <ClassIcon aria-hidden="true" className="size-3.5" />
            {log.class}
          </span>
        </div>
        </div>
        <div className="grid gap-3 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)]/60 p-4 sm:grid-cols-3 sm:p-5">
          <div className="flex min-w-0 items-start gap-3 rounded-xl bg-[var(--color-card-bg)] p-3">
            <Car aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--color-brand-primary)]" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--color-text-secondary)]">Vehicle</p>
              <p className="mt-0.5 break-words text-sm font-bold text-[var(--color-text-primary)]">{log.plateNo}</p>
              {log.vehicleModel && <p className="mt-0.5 break-words text-xs text-[var(--color-text-secondary)]">{log.vehicleModel}</p>}
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-3 rounded-xl bg-[var(--color-card-bg)] p-3">
            <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--color-brand-primary)]" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--color-text-secondary)]">Completed</p>
              <p className="mt-0.5 break-words text-sm font-bold text-[var(--color-text-primary)]">{formatDate(log.completedAt)}</p>
              {log.completedAt && <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">{formatWorkOrderTimestamp(log.completedAt)}</p>}
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-3 rounded-xl bg-[var(--color-card-bg)] p-3">
            <CircleDollarSign aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--color-text-secondary)]">Total cost</p>
              <p className="mt-0.5 break-words text-sm font-bold tabular-nums text-[var(--color-text-primary)]">{formatCurrency(log.cost)}</p>
            </div>
          </div>
        </div>
      </header>

      {(pendingVoid || pendingUnlock) && (
        <section className="grid gap-3 sm:grid-cols-2" aria-label="Pending maintenance log requests">
          {pendingVoid && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4" role="status">
              <p className="text-sm font-semibold text-amber-950">Void request awaiting Admin review</p>
              <p className="mt-1 text-sm text-amber-900">Requested by {pendingVoid.actorName}. {pendingVoid.reason}</p>
            </div>
          )}
          {pendingUnlock && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4" role="status">
              <p className="text-sm font-semibold text-blue-950">Unlock request awaiting Admin review</p>
              <p className="mt-1 text-sm text-blue-900">Requested by {pendingUnlock.actorName}. {pendingUnlock.reason}</p>
            </div>
          )}
        </section>
      )}

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 sm:p-5" aria-label="Maintenance log actions">
        <div className="mb-3">
          <h2 className="text-sm font-bold text-[var(--color-text-primary)]">Available actions</h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">Actions follow the log review and correction workflow.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        {canRequestUnlock && (
          <ActionButton onClick={() => onAction("unlock", log)}>
            <KeyRound size={16} aria-hidden="true" /> Request unlock
          </ActionButton>
        )}
        {canRequestVoid && (
          <ActionButton danger onClick={() => onAction("void", log)}>
            <Ban size={16} aria-hidden="true" /> Request void
          </ActionButton>
        )}
        {canEditUnlocked && (
          <ActionButton onClick={() => onEdit(log)}>
            <Pencil size={16} aria-hidden="true" /> Edit unlocked log
          </ActionButton>
        )}
        {canReviewUnlock && pendingUnlock && (
          <>
            <ActionButton onClick={() => onAction("approve-unlock", log, pendingUnlock.id)}>
              <KeyRound size={16} aria-hidden="true" /> Approve unlock
            </ActionButton>
            <ActionButton danger onClick={() => onAction("reject-unlock", log, pendingUnlock.id)}>
              <Ban size={16} aria-hidden="true" /> Reject unlock
            </ActionButton>
          </>
        )}
        {canReviewVoid && log.isFormalLog && pendingVoid && (
          <>
            <ActionButton onClick={() => onAction("approve-void", log, pendingVoid.id)}>
              Approve void
            </ActionButton>
            <ActionButton danger onClick={() => onAction("reject-void", log, pendingVoid.id)}>
              <Ban size={16} aria-hidden="true" /> Reject void
            </ActionButton>
          </>
        )}
        {isAdmin && currentUserId && pendingVoid?.actorId === currentUserId && (
          <p className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
            Your void request is waiting for another Admin to review it.
          </p>
        )}
        {!hasAvailableActions && !pendingVoid && !pendingUnlock && (
          <p className="w-full text-sm text-[var(--color-text-secondary)]">
            {isOperations || isAdmin ? "No actions are currently available for this log." : "This record is read-only for your role."}
          </p>
        )}
        </div>
      </section>

      <DetailSection title="Record details" description="Vehicle, service, assignment, and schedule information.">
        <DetailGrid className="mt-4">
          <LabelValue label="Vehicle plate" value={log.plateNo} />
          {log.vehicleModel && <LabelValue label="Vehicle model" value={log.vehicleModel} />}
          <LabelValue label="Work order" value={`${log.workOrderNumber} · ${log.workOrder}`} />
          <LabelValue label="Maintenance class" value={log.class} />
          <LabelValue label="Status" value={log.status} />
          <LabelValue label="Date created" value={formatDate(log.date)} />
          <LabelValue label="Started at" value={formatWorkOrderTimestamp(log.startedAt)} />
          <LabelValue label="Service odometer" value={`${log.odometerReading.toLocaleString("en-PH")} km`} />
          <LabelValue label="Assigned mechanic" value={log.mechanic} />
          <LabelValue label="Garage" value={log.garage} />
          <LabelValue label="Account type" value={log.accountType} />
          {log.accountType === "Outsourced" && log.outsourcedProvider && <LabelValue label="Outsourced provider" value={log.outsourcedProvider} />}
          <LabelValue label="Schedule trigger" value={log.triggerType} />
          <LabelValue label="Interval" value={log.intervalKm === "N/A" ? "Not applicable" : `${log.intervalKm} km`} />
          <LabelValue label="Buffer distance" value={log.bufferDistanceKm === "N/A" ? "Not applicable" : `${log.bufferDistanceKm} km`} />
          <LabelValue label="Date completed" value={formatDate(log.completedAt)} />
        </DetailGrid>
      </DetailSection>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><ClipboardCheck aria-hidden="true" className="size-5" /></span>
            <div>
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">Checklist</h2>
              <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">Inspection items recorded for this service.</p>
            </div>
          </div>
          <ProgressSummary completed={log.checklistCompleted} total={log.checklistTotal} />
        </div>
        {log.checklistItems.length ? (
          <ul className="mt-4 divide-y divide-[var(--color-divider)]">
            {log.checklistItems.map((item, index) => (
              <li key={`${item.item}-${index}`} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div>
                  <p className="text-base font-semibold text-[var(--color-text-primary)]">{item.item}</p>
                  {item.note && <p className="mt-1 whitespace-pre-wrap text-base leading-6 text-[var(--color-text-secondary)]">{item.note}</p>}
                </div>
                <span className={`rounded-full px-2.5 py-1 text-sm font-semibold ${getProgressStatusBadge(item.status).className}`}>
                  {getProgressStatusBadge(item.status).label}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 rounded-lg border border-dashed border-[var(--color-border)] px-4 py-6 text-center text-sm text-[var(--color-text-secondary)]">No checklist details were recorded.</p>}
      </section>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">Execution and parts</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {log.executionCompleted} of {log.executionTotal} execution items completed · {log.changedParts} with parts recorded
            </p>
          </div>
          <ProgressSummary completed={log.executionCompleted} total={log.executionTotal} />
        </div>
        {log.executionItems.length ? (
          <div className="mt-4 divide-y divide-[var(--color-divider)]">
            {log.executionItems.map((item, index) => (
              <article key={`${item.id}-${index}`} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--color-text-primary)]">{item.item}</h3>
                    {item.note && <p className="mt-1 whitespace-pre-wrap text-base leading-6 text-[var(--color-text-secondary)]">{item.note}</p>}
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-sm font-semibold ${getProgressStatusBadge(item.status).className}`}>
                    {getProgressStatusBadge(item.status).label}
                  </span>
                </div>
                {(item.partsUsed !== "Not recorded" || item.quantity !== "Not recorded" || item.unitPrice > 0 || item.lineTotal > 0) && (
                  <dl className="mt-3 grid gap-3 rounded-lg bg-[var(--color-input-bg)] p-3 sm:grid-cols-4">
                    <LabelValue label="Parts used" value={item.partsUsed} />
                    <LabelValue label="Quantity" value={item.quantity} />
                    <LabelValue label="Unit price" value={formatCurrency(item.unitPrice)} />
                    <LabelValue label="Line total" value={formatCurrency(item.lineTotal)} />
                  </dl>
                )}
                {item.attachments.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-3 text-sm">
                    {item.attachments.map((attachment) => (
                      <li key={attachment.id || attachment.name}>
                        <WorkOrderAttachmentPreview taskId={log.id} attachment={attachment} />
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        ) : <p className="mt-4 rounded-lg border border-dashed border-[var(--color-border)] px-4 py-6 text-center text-sm text-[var(--color-text-secondary)]">No execution details were recorded.</p>}
      </section>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">Cost summary</h2>
            <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">Itemized parts and labor for this maintenance log.</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-right">
            <p className="text-xs font-semibold text-emerald-800">Total maintenance cost</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-emerald-900">{formatCurrency(log.cost)}</p>
          </div>
        </div>
        <div className="mx-auto mt-4 max-w-6xl overflow-x-auto rounded-xl border border-[var(--color-border)]">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-[var(--color-input-bg)] text-xs font-semibold text-[var(--color-text-secondary)]">
              <tr>
                <th className="px-4 py-3">Execution item</th>
                <th className="px-4 py-3">Parts used</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3 text-right">Unit price</th>
                <th className="px-4 py-3 text-right">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-divider)]">
              {log.costBreakdown.map((line, index) => (
                <tr key={`${line.item}-${index}`} className="transition-colors hover:bg-[var(--color-input-bg)]/60">
                  <td className="px-4 py-3 font-medium text-[var(--color-text-primary)]">{line.item}</td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">{line.partsUsed}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{line.quantity}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(line.unitPrice)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatCurrency(line.lineTotal)}</td>
                </tr>
              ))}
              {!log.costBreakdown.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-[var(--color-text-secondary)]">No material costs recorded.</td></tr>}
            </tbody>
          </table>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-[var(--color-input-bg)] p-3"><dt className="text-xs font-medium text-[var(--color-text-secondary)]">Materials subtotal</dt><dd className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{formatCurrency(log.partsCost)}</dd></div>
          <div className="rounded-lg bg-[var(--color-input-bg)] p-3"><dt className="text-xs font-medium text-[var(--color-text-secondary)]">Labor</dt><dd className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{formatCurrency(log.laborCost)}</dd></div>
        </dl>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">Maintenance remarks</h2>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--color-text-secondary)]">{!log.remarks || log.remarks === "N/A" ? "No remarks recorded." : log.remarks}</p>
        </div>
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">Verification and audit state</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <LabelValue label="Approval status" value={log.approvalStatus} />
            <LabelValue label="Chief mechanic" value={log.chiefMechanic} />
            {log.technicianSignature && log.technicianSignature !== "N/A" && (
              <LabelValue label="Technician signature" value={log.technicianSignature} />
            )}
          </dl>
          {log.unlockRequests.length > 0 && (
            <div className="mt-5">
              <h3 className="text-sm font-semibold">Unlock request history</h3>
              <ul className="mt-2 space-y-3">
                {log.unlockRequests.map((request) => {
                  const editWindow = getUnlockWindowState(request);
                  const statusClass = request.reviewStatus === "APPROVED"
                    ? "bg-emerald-50 text-emerald-800"
                    : request.reviewStatus === "REJECTED"
                      ? "bg-red-50 text-red-800"
                      : "bg-amber-50 text-amber-900";
                  return (
                    <li key={request.id} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[var(--color-text-primary)]">{request.actorName}</p>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}>{formatTitleCase(request.reviewStatus)}</span>
                      </div>
                      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div><dt className="text-xs text-[var(--color-text-secondary)]">Requested</dt><dd className="mt-0.5">{formatDateTime(request.createdAt)}</dd></div>
                        <div><dt className="text-xs text-[var(--color-text-secondary)]">Reviewed by</dt><dd className="mt-0.5">{request.reviewedByName || "Awaiting Admin review"}</dd></div>
                        <div className="sm:col-span-2"><dt className="text-xs text-[var(--color-text-secondary)]">Request reason</dt><dd className="mt-0.5 whitespace-pre-wrap break-words">{request.reason}</dd></div>
                        {request.reviewReason && <div className="sm:col-span-2"><dt className="text-xs text-[var(--color-text-secondary)]">Rejection reason</dt><dd className="mt-0.5 whitespace-pre-wrap break-words">{request.reviewReason}</dd></div>}
                        {request.reviewedAt && <div><dt className="text-xs text-[var(--color-text-secondary)]">Decision time</dt><dd className="mt-0.5">{formatDateTime(request.reviewedAt)}</dd></div>}
                        {editWindow && <div><dt className="text-xs text-[var(--color-text-secondary)]">Edit window</dt><dd className="mt-0.5">{editWindow.label} · until {formatDateTime(new Date(editWindow.expiresAt).toISOString())}</dd></div>}
                        {request.consumedAt && <div><dt className="text-xs text-[var(--color-text-secondary)]">Correction saved</dt><dd className="mt-0.5">{formatDateTime(request.consumedAt)}</dd></div>}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {log.cancellationRequests.length > 0 && <div className="mt-5"><h3 className="text-sm font-semibold">Void history</h3><ul className="mt-2 space-y-2">{log.cancellationRequests.map((request) => <li key={request.id} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3 text-sm"><p className="font-semibold">{formatTitleCase(request.reviewStatus)} · {request.actorName}</p><p className="mt-1 text-[var(--color-text-secondary)]">{request.reason}</p>{request.reviewReason && <p className="mt-1 text-[var(--color-text-secondary)]">Review note: {request.reviewReason}</p>}</li>)}</ul></div>}
        </div>
      </section>
    </main>
  );
}
