import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, RefreshCw, X } from "lucide-react";
import { ActionButton, ConfirmationModal } from "../../components/ui";
import {
  decideBmsOperationalHandoff,
  getBmsOperationalHandoffs,
  getBmsMaintenanceIssues,
  retryBmsMaintenanceEvent,
  confirmBmsMaintenanceConflicts,
  getMaintenanceSchedules,
  type BmsOperationalHandoff,
  type BmsMaintenanceConflict,
  type BmsMaintenanceIssue,
} from "../../lib/api/maintenanceService";
import { getVehicles, type VehicleOption } from "../../lib/api/vehicleService";
import { MaintenanceTriggerType, MaintenanceStatus, type MaintenanceTask } from "../../types/maintenance";
import { useAuthStore } from "../../store/authStore";

type Decision = { item: BmsOperationalHandoff; value: "CONFIRMED" | "DISMISSED" };
const projectionEligibleStatuses = new Set<MaintenanceStatus>([
  MaintenanceStatus.UPCOMING,
  MaintenanceStatus.DUE,
  MaintenanceStatus.OVERDUE,
]);
const textValue = (payload: Record<string, unknown>, key: string) =>
  typeof payload[key] === "string" || typeof payload[key] === "number"
    ? String(payload[key])
    : "Not provided";

function utilizationProjection(
  item: BmsOperationalHandoff,
  vehicles: VehicleOption[],
  schedules: MaintenanceTask[],
) {
  const payload = item.payload;
  const distanceKm = Number(payload.totalDistanceKm);
  const start = typeof payload.periodStart === "string" ? payload.periodStart : "";
  const end = typeof payload.periodEnd === "string" ? payload.periodEnd : "";
  const periodDays = start && end
    ? Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
    : 0;
  const averageDailyKm = periodDays > 0 && distanceKm > 0 ? distanceKm / periodDays : null;
  const vehicle = vehicles.find((row) => row.id === item.vehicleId || row.value === item.vehiclePlate);
  const currentOdometer = Number(vehicle?.odometer);
  const projections = schedules.flatMap((schedule) => {
    if (schedule.vehicleId.trim().toLowerCase() !== item.vehiclePlate.trim().toLowerCase()) return [];
    if (schedule.triggerType !== MaintenanceTriggerType.ODOMETER) return [];
    if (!projectionEligibleStatuses.has(schedule.status)) return [];
    const suppliedDueOdometer = Number(schedule.dueOdometer);
    const referenceKm = Number(schedule.startingReferenceReadingKm);
    const intervalKm = Number(schedule.intervalKm);
    const dueOdometer = Number.isFinite(suppliedDueOdometer) && suppliedDueOdometer > 0
      ? suppliedDueOdometer
      : Number.isFinite(referenceKm) && Number.isFinite(intervalKm) && intervalKm > 0
        ? referenceKm + intervalKm
        : Number.NaN;
    if (!Number.isFinite(currentOdometer) || !Number.isFinite(dueOdometer) || dueOdometer <= currentOdometer) return [];
    const remainingKm = dueOdometer - currentOdometer;
    return [{
      schedule,
      dueOdometer,
      remainingKm,
      days: averageDailyKm && averageDailyKm > 0 ? Math.ceil(remainingKm / averageDailyKm) : null,
    }];
  });
  return { averageDailyKm, projections };
}

export default function BmsOperationalHandoffsPanel() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const isAdmin = currentUser?.role === "ADMIN";
  const [open, setOpen] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [items, setItems] = useState<BmsOperationalHandoff[]>([]);
  const [issues, setIssues] = useState<BmsMaintenanceIssue[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [schedules, setSchedules] = useState<MaintenanceTask[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [handoffs, issueRows, vehicleRows, scheduleRows] = await Promise.all([
        getBmsOperationalHandoffs(), getBmsMaintenanceIssues(), getVehicles(false), getMaintenanceSchedules(),
      ]);
      setItems(handoffs.filter((item) => item.handoffType === "UTILIZATION_SUMMARY"));
      setIssues(issueRows);
      setVehicles(vehicleRows);
      setSchedules(scheduleRows);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load BMS handoffs.");
    } finally {
      setLoading(false);
    }
  }, []);

  const runIssueAction = async (issue: BmsMaintenanceIssue, action: "RETRY" | "CONFIRM_CONFLICTS") => {
    setSaving(true);
    try {
      if (action === "RETRY") await retryBmsMaintenanceEvent(issue.eventId);
      else await confirmBmsMaintenanceConflicts(issue.eventId);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the BMS maintenance event.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (open) {
      // Opening the panel triggers its initial data request.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
  }, [load, open]);

  const submitDecision = async () => {
    if (!decision) return;
    setSaving(true);
    try {
      await decideBmsOperationalHandoff(decision.item.id, decision.value, reason);
      setDecision(null);
      setReason("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the review decision.");
    } finally {
      setSaving(false);
    }
  };

  const decisionLabel = decision?.value === "CONFIRMED" ? "Confirm summary" : "Dismiss summary";
  const reasonRequired = decision !== null;

  return (
    <>
      <div className="order-2">
        <ActionButton variant={issuesOpen ? "secondary" : "primary"} onClick={() => { setIssuesOpen((current) => !current); if (!issuesOpen) void load(); }}>
          {issuesOpen ? "Hide BMS sync issues" : `BMS sync issues${issues.length ? ` (${issues.length})` : ""}`}
        </ActionButton>
      </div>
      {issuesOpen && (
        <section className="order-2 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">BMS maintenance sync</h2>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Failed deliveries and expired holds that need Operations review.</p>
            </div>
            <span className="rounded-full bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">{issues.length} needs attention</span>
          </div>
          {error && <p role="alert" className="mx-5 mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          {loading && <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">Loading BMS sync issues…</p>}
          {!loading && issues.length === 0 && <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">No BMS maintenance sync issues.</p>}
          {!loading && issues.length > 0 && <ul className="divide-y divide-[var(--color-divider)] border-t border-[var(--color-divider)]">
            {issues.map((issue) => {
              const conflicts = Array.isArray(issue.hold?.conflicts) ? issue.hold.conflicts as BmsMaintenanceConflict[] : [];
              const needsConflictReview = issue.status === "NEEDS_REVIEW" && issue.lastErrorCode === "conflicts_after_hold_expiry";
              return <li key={issue.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[var(--color-status-warning)]" />
                    <span className="font-semibold text-[var(--color-text-primary)]">{issue.schedule?.workOrderNumber ?? "Schedule unavailable"} · {issue.eventType.replaceAll("_", " ")}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{issue.status.replaceAll("_", " ")}</span>
                  </div>
                  <p className="text-sm text-[var(--color-text-secondary)]">{issue.schedule?.vehicleId ?? "Vehicle unavailable"} · {issue.schedule?.title ?? "Maintenance schedule"} · {issue.lastErrorCode ?? "No error code"}</p>
                  {conflicts.length > 0 && <ul className="list-inside list-disc text-sm text-[var(--color-text-secondary)]">
                    {conflicts.map((conflict, index) => <li key={`${conflict.bookingNumber ?? conflict.jobOrderNumber ?? "conflict"}-${index}`}>{conflict.bookingNumber ? `Booking ${conflict.bookingNumber}` : conflict.jobOrderNumber ? `Job ${conflict.jobOrderNumber}` : "BMS booking"} · {conflict.serviceDate} · {conflict.status}</li>)}
                  </ul>}
                  {needsConflictReview && <p className="text-sm font-medium text-[var(--color-text-primary)]">The hold expired and new bookings now overlap. Review the conflicts before confirming the maintenance block.</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {needsConflictReview && <ActionButton variant="primary" disabled={saving} onClick={() => void runIssueAction(issue, "CONFIRM_CONFLICTS")}><Check className="mr-1.5 h-4 w-4" /> Acknowledge and retry</ActionButton>}
                  {issue.status === "FAILED" && (isAdmin
                    ? <ActionButton variant="secondary" disabled={saving} onClick={() => void runIssueAction(issue, "RETRY")}><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</ActionButton>
                    : <span className="self-center text-xs text-[var(--color-text-secondary)]">VMMS Admin can retry delivery.</span>)}
                </div>
              </li>;
            })}
          </ul>}
        </section>
      )}
      <div className="order-2">
        <ActionButton variant={open ? "secondary" : "primary"} onClick={() => setOpen((current) => !current)}>
          {open ? "Hide utilization summaries" : "Review utilization summaries"}
        </ActionButton>
      </div>
      {open && (
      <section className="order-2 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div>
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">BMS utilization summaries</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Review utilization summaries received from BMS. This does not create work orders.
            </p>
          </div>
          <span className="rounded-full bg-[var(--color-card-bg-hover)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
            {items.length} pending
          </span>
        </div>

        {error && <p role="alert" className="mx-5 mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {loading && <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">Loading BMS handoffs…</p>}
        {!loading && !error && items.length === 0 && <p role="status" className="px-5 py-4 text-sm text-[var(--color-text-secondary)]">No pending BMS handoffs.</p>}

        {!loading && items.length > 0 && (
          <ul className="divide-y divide-[var(--color-divider)] border-t border-[var(--color-divider)]">
            {items.map((item) => {
              const payload = item.payload;
              const projection = utilizationProjection(item, vehicles, schedules);
              return (
                <li key={item.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-[var(--color-text-primary)]">Utilization summary</h3>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Pending review</span>
                    </div>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      {item.vehiclePlate} · Received {new Date(item.receivedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}
                    </p>
                    <p className="text-sm text-[var(--color-text-primary)]">
                      {textValue(payload, "periodStart")} – {textValue(payload, "periodEnd")} · {textValue(payload, "completedTripCount")} trips · {textValue(payload, "totalDistanceKm")} km · Revision {item.revision ?? "—"}
                    </p>
                    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2.5 text-sm">
                      <p className="font-semibold text-[var(--color-text-primary)]">Maintenance projection</p>
                      {!projection.averageDailyKm ? (
                        <p className="mt-1 text-[var(--color-text-secondary)]">This period has no positive distance data for estimating odometer maintenance timing.</p>
                      ) : projection.projections.length > 0 ? (
                        <ul className="mt-1 space-y-1 text-[var(--color-text-secondary)]">
                          {projection.projections.map(({ schedule, dueOdometer, remainingKm, days }) => (
                            <li key={schedule.id}>
                              <span className="font-medium text-[var(--color-text-primary)]">{schedule.title}</span>: {remainingKm.toLocaleString("en-PH")} km to its {dueOdometer.toLocaleString("en-PH")} km threshold
                              {days !== null ? `; about ${days.toLocaleString("en-PH")} days at ${Math.round(projection.averageDailyKm!).toLocaleString("en-PH")} km/day.` : "."}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-[var(--color-text-secondary)]">Average utilization was {Math.round(projection.averageDailyKm).toLocaleString("en-PH")} km/day. There is no open odometer schedule with a future threshold to project.</p>
                      )}
                      <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Uses this BMS period average and the current VMMS odometer. This is review evidence only; it never changes odometer readings or schedules.</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <ActionButton variant="primary" onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}>
                      <Check className="mr-1.5 h-4 w-4" /> Confirm
                    </ActionButton>
                    <ActionButton variant="secondary" onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}>
                      <X className="mr-1.5 h-4 w-4" /> Dismiss
                    </ActionButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      <ConfirmationModal
        isOpen={decision !== null}
        busy={saving}
        title={decision?.value === "CONFIRMED" ? "Confirm utilization summary?" : "Dismiss utilization summary?"}
        variant={decision?.value === "DISMISSED" ? "danger" : "primary"}
        confirmDisabled={Boolean(reasonRequired && !reason.trim())}
        message={decision ? (
          <div className="space-y-3 text-left">
            <p>{decision.value === "CONFIRMED"
              ? "This records the summary as confirmed. It does not create a schedule or work order."
              : "The report remains in the audit history with your dismissal reason."}</p>
            <p className="font-semibold">Utilization summary · {decision.item.vehiclePlate}</p>
            <label className="block text-sm font-medium">
              Review reason (required for either decision)
              <textarea value={reason} maxLength={1000} rows={3} onChange={(event) => setReason(event.target.value)} disabled={saving}
                className="mt-1.5 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20" />
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          </div>
        ) : ""}
        confirmLabel={decisionLabel}
        onConfirm={() => void submitDecision()}
        onCancel={() => { if (!saving) { setDecision(null); setReason(""); } }}
      />
    </>
  );
}
