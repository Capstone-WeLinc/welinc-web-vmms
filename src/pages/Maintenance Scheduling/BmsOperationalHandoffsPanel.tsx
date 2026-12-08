import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { ActionButton, ConfirmationModal } from "../../components/ui";
import {
  decideBmsOperationalHandoff,
  getBmsOperationalHandoffs,
  type BmsOperationalHandoff,
} from "../../lib/api/maintenanceService";

type Decision = { item: BmsOperationalHandoff; value: "CONFIRMED" | "DISMISSED" };
const textValue = (payload: Record<string, unknown>, key: string) =>
  typeof payload[key] === "string" || typeof payload[key] === "number"
    ? String(payload[key])
    : "Not provided";

export default function BmsOperationalHandoffsPanel() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BmsOperationalHandoff[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems((await getBmsOperationalHandoffs()).filter((item) => item.handoffType === "UTILIZATION_SUMMARY"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load BMS handoffs.");
    } finally {
      setLoading(false);
    }
  }, []);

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
