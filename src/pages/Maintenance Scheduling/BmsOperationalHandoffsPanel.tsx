import { useCallback, useState } from "react";
import { Check, X } from "lucide-react";
import { ActionButton, ConfirmationModal } from "../../components/ui";
import {
  decideBmsOperationalHandoff,
  getBmsOperationalHandoffs,
  getMaintenanceSchedules,
  type BmsOperationalHandoff,
} from "../../lib/api/maintenanceService";
import { getVehicles, type VehicleOption } from "../../lib/api/vehicleService";
import { MaintenanceTriggerType, MaintenanceStatus, type MaintenanceTask } from "../../types/maintenance";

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
  const [utilizationPanelOpen] = useState(false);
  const [items, setItems] = useState<BmsOperationalHandoff[]>([]);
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
      const [handoffs, vehicleRows, scheduleRows] = await Promise.all([
        getBmsOperationalHandoffs(), getVehicles(false), getMaintenanceSchedules(),
      ]);
      setItems(handoffs.filter((item) => item.handoffType === "UTILIZATION_SUMMARY"));
      setVehicles(vehicleRows);
      setSchedules(scheduleRows);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load BMS utilization summaries.");
    } finally {
      setLoading(false);
    }
  }, []);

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
      {utilizationPanelOpen && (
      <section className="order-2 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div>
            <h2 className="text-group font-bold text-[var(--color-text-primary)]">BMS utilization summaries</h2>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">
              Review utilization summaries received from BMS. This does not create work orders.
            </p>
          </div>
          <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-card-bg-hover)] px-2 text-caption font-semibold tabular-nums text-[var(--color-text-secondary)]">
            {items.length} pending
          </span>
        </div>

        {error && <p role="alert" className="mx-5 mb-3 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] px-3 py-2 text-body text-[var(--color-brand-danger)]">{error}</p>}
        {loading && <p role="status" className="px-5 py-4 text-body text-[var(--color-text-secondary)]">Loading utilization summaries…</p>}
        {!loading && !error && items.length === 0 && <p role="status" className="px-5 py-4 text-body text-[var(--color-text-secondary)]">No pending utilization summaries.</p>}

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
                      <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">Pending review</span>
                    </div>
                    <p className="text-body text-[var(--color-text-secondary)]">
                      {item.vehiclePlate} · Received {new Date(item.receivedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}
                    </p>
                    <p className="text-body text-[var(--color-text-primary)]">
                      {textValue(payload, "periodStart")} – {textValue(payload, "periodEnd")} · {textValue(payload, "completedTripCount")} trips · {textValue(payload, "totalDistanceKm")} km · Revision {item.revision ?? "—"}
                    </p>
                    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2.5 text-body">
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
                      <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Uses this BMS period average and the current VMMMS odometer. This is review evidence only; it never changes odometer readings or schedules.</p>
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
            <label className="block text-body font-medium">
              Review reason <span className="text-[var(--color-brand-danger)]">*</span>
              <textarea required value={reason} maxLength={1000} rows={3} onChange={(event) => setReason(event.target.value)} disabled={saving}
                className="mt-1.5 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20" />
            </label>
            {error && <p role="alert" className="text-body text-[var(--color-brand-danger)]">{error}</p>}
          </div>
        ) : ""}
        confirmLabel={decisionLabel}
        onConfirm={() => void submitDecision()}
        onCancel={() => { if (!saving) { setDecision(null); setReason(""); } }}
      />
    </>
  );
}
