import { ArrowLeft, Ban, KeyRound, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { DetailField as LabelValue, DetailGrid, DetailSection } from "../../../components/ui/DetailSection";
import WorkOrderAttachmentPreview from "../../../components/WorkOrderAttachmentPreview";

export interface MaintenanceLogDetail {
  id: string;
  isFormalLog: boolean;
  logNumber: string;
  plateNo: string;
  workOrder: string;
  workOrderNumber: string;
  class: "Preventive" | "Repair";
  date: string;
  startedAt?: string | null;
  completedAt: string | null;
  garage: string;
  accountType: string;
  triggerType: string;
  intervalKm: string;
  bufferDistanceKm: string;
  odometerReading: number;
  status: "Completed" | "Cancelled" | "Flagged";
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
  | "delete"
  | "void"
  | "approve-void"
  | "reject-void"
  | "approve-unlock"
  | "reject-unlock";

interface ViewPageProps {
  log: MaintenanceLogDetail;
  isAdmin: boolean;
  isOperations: boolean;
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

const statusBadgeClass: Record<MaintenanceLogDetail["status"], string> = {
  Completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
  Cancelled: "border-slate-200 bg-slate-100 text-slate-700",
  Flagged: "border-amber-200 bg-amber-50 text-amber-900",
};

const maintenanceClassBadge: Record<MaintenanceLogDetail["class"], string> = {
  Preventive: "border-blue-200 bg-blue-50 text-blue-800",
  Repair: "border-orange-200 bg-orange-50 text-orange-800",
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
    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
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
  const closed = log.status === "Completed" || log.status === "Cancelled";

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

      <header className="flex flex-col gap-4 border-b border-[var(--color-divider)] pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 id="maintenance-log-detail-title" className="text-2xl font-bold text-[var(--color-text-primary)]">
            Maintenance Log {log.logNumber}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            {log.workOrderNumber} · {log.workOrder}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1 text-sm font-semibold uppercase ${statusBadgeClass[log.status]}`}>
            {log.status}
          </span>
          <span className={`rounded-full border px-3 py-1 text-sm font-semibold uppercase ${maintenanceClassBadge[log.class]}`}>
            {log.class}
          </span>
        </div>
      </header>

      <section className="flex flex-wrap gap-2" aria-label="Maintenance log actions">
        {isOperations && log.isFormalLog && closed && !pendingVoid && !pendingUnlock && !activeUnlock && (
          <ActionButton onClick={() => onAction("unlock", log)}>
            <KeyRound size={16} aria-hidden="true" /> Request unlock
          </ActionButton>
        )}
        {isOperations && log.isFormalLog && log.status === "Completed" && !pendingVoid && !pendingUnlock && (
          <ActionButton danger onClick={() => onAction("void", log)}>
            <Ban size={16} aria-hidden="true" /> Request void
          </ActionButton>
        )}
        {isOperations && log.isFormalLog && activeUnlock && (
          <ActionButton onClick={() => onEdit(log)}>
            <Pencil size={16} aria-hidden="true" /> Edit unlocked log
          </ActionButton>
        )}
        {isAdmin && log.isFormalLog && pendingUnlock && (
          <>
            <ActionButton onClick={() => onAction("approve-unlock", log, pendingUnlock.id)}>
              <KeyRound size={16} aria-hidden="true" /> Approve unlock
            </ActionButton>
            <ActionButton danger onClick={() => onAction("reject-unlock", log, pendingUnlock.id)}>
              <Ban size={16} aria-hidden="true" /> Reject unlock
            </ActionButton>
          </>
        )}
        {isAdmin && log.isFormalLog && pendingVoid && (
          <>
            <ActionButton onClick={() => onAction("approve-void", log, pendingVoid.id)}>
              Approve void
            </ActionButton>
            <ActionButton danger onClick={() => onAction("reject-void", log, pendingVoid.id)}>
              <Ban size={16} aria-hidden="true" /> Reject void
            </ActionButton>
          </>
        )}
        {isAdmin && log.isFormalLog && !pendingVoid && (
          <ActionButton danger onClick={() => onAction("delete", log)}>
            <Trash2 size={16} aria-hidden="true" /> Delete log
          </ActionButton>
        )}
      </section>

      <DetailSection title="Vehicle and work order">
        <DetailGrid className="mt-4">
          <LabelValue label="Vehicle plate" value={log.plateNo} />
          <LabelValue label="Work order" value={`${log.workOrderNumber} · ${log.workOrder}`} />
          <LabelValue label="Maintenance class" value={log.class} />
          <LabelValue label="Status" value={log.status} />
          <LabelValue label="Date created" value={formatDate(log.date)} />
          <LabelValue label="Started at" value={formatWorkOrderTimestamp(log.startedAt)} />
          <LabelValue label="Service odometer" value={`${log.odometerReading.toLocaleString("en-PH")} km`} />
          <LabelValue label="Assigned mechanic" value={log.mechanic} />
          <LabelValue label="Garage" value={log.garage} />
          <LabelValue label="Account type" value={log.accountType} />
          <LabelValue label="Schedule trigger" value={log.triggerType} />
          <LabelValue label="Interval" value={log.intervalKm === "N/A" ? "Not applicable" : `${log.intervalKm} km`} />
          <LabelValue label="Buffer distance" value={log.bufferDistanceKm === "N/A" ? "Not applicable" : `${log.bufferDistanceKm} km`} />
          <LabelValue label="Date completed" value={formatDate(log.completedAt)} />
        </DetailGrid>
      </DetailSection>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">Checklist</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {log.checklistCompleted} of {log.checklistTotal} items completed
            </p>
          </div>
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
        ) : <p className="mt-4 text-sm text-[var(--color-text-secondary)]">No checklist details were recorded.</p>}
      </section>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">Execution and parts</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {log.executionCompleted} of {log.executionTotal} execution items completed · {log.changedParts} with parts recorded
            </p>
          </div>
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
        ) : <p className="mt-4 text-sm text-[var(--color-text-secondary)]">No execution details were recorded.</p>}
      </section>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
        <h2 className="text-base font-bold text-[var(--color-text-primary)]">Cost summary</h2>
        <div className="mx-auto mt-4 max-w-6xl overflow-x-auto rounded-lg border border-[var(--color-border)]">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-[var(--color-input-bg)] text-sm font-semibold uppercase text-[var(--color-text-secondary)]">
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
                <tr key={`${line.item}-${index}`}>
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
        <dl className="mt-4 grid gap-4 border-t border-[var(--color-divider)] pt-4 sm:grid-cols-3">
          <LabelValue label="Materials subtotal" value={formatCurrency(log.partsCost)} />
          <LabelValue label="Labor" value={formatCurrency(log.laborCost)} />
          <div>
            <dt className="text-sm font-medium text-[var(--color-text-secondary)]">Total maintenance cost</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-emerald-700">{formatCurrency(log.cost)}</dd>
          </div>
        </dl>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5">
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">Maintenance remarks</h2>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--color-text-secondary)]">{log.remarks || "No remarks recorded."}</p>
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
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}>{request.reviewStatus}</span>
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
          {log.cancellationRequests.length > 0 && <div className="mt-5"><h3 className="text-sm font-semibold">Void history</h3><ul className="mt-2 space-y-2">{log.cancellationRequests.map((request) => <li key={request.id} className="rounded-lg bg-[var(--color-input-bg)] p-3 text-sm"><p className="font-semibold">{request.reviewStatus} · {request.actorName}</p><p className="mt-1 text-[var(--color-text-secondary)]">{request.reason}</p>{request.reviewReason && <p className="mt-1 text-[var(--color-text-secondary)]">Review note: {request.reviewReason}</p>}</li>)}</ul></div>}
        </div>
      </section>
    </main>
  );
}
