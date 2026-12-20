import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Gauge, X } from "lucide-react";
import { ConfirmationModal, ToastNotification } from "../../components/ui";
import {
  decideBmsOperationalHandoff,
  getBmsOperationalHandoffs,
  type BmsOperationalHandoff,
} from "../../lib/api/maintenanceService";
import type { VehicleRecord } from "../../lib/api/vmmsApi";
import { formatRecordReference } from "../../lib/utils/displayReference";

type Decision = {
  item: BmsOperationalHandoff;
  value: "CONFIRMED" | "DISMISSED";
};

const readNumber = (payload: Record<string, unknown>, key: string) => {
  const value = payload[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
};

const readText = (payload: Record<string, unknown>, key: string) => {
  const value = payload[key];
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "Not provided";
};

const formatTripDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
};

export default function BmsTripOdometerReview({
  vehicles,
  onConfirmed,
}: {
  vehicles: VehicleRecord[];
  onConfirmed: () => Promise<void>;
}) {
  const [items, setItems] = useState<BmsOperationalHandoff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const handoffs = await getBmsOperationalHandoffs();
      setItems(handoffs.filter((item) => item.handoffType === "TRIP_ODOMETER"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "BMS trip readings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  const pendingCount = useMemo(() => items.length, [items]);

  const submitDecision = async () => {
    if (!decision || !reason.trim()) return;
    const selected = decision;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      await decideBmsOperationalHandoff(selected.item.id, selected.value, reason.trim());
      setDecision(null);
      setReason("");
      let refreshMessage = "";
      if (selected.value === "CONFIRMED") {
        try {
          await onConfirmed();
        } catch {
          refreshMessage = "Reading confirmed, but the vehicle list could not be refreshed.";
        }
      }
      await load();
      setFeedback(refreshMessage || (selected.value === "CONFIRMED"
        ? "BMS trip reading confirmed and vehicle odometer updated."
        : "BMS trip reading dismissed. Vehicle odometer was not changed."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the BMS reading decision.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="bms-trip-odometer-title" className="mb-5 overflow-hidden rounded-2xl border border-[var(--color-divider)] bg-white">
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-3 px-5 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-[var(--color-warning-bg)] p-2 text-[var(--color-brand-warning)]">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="bms-trip-odometer-title" className="text-group font-bold text-[var(--color-text-primary)]">BMS trip odometer review</h2>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">Review completed trip readings against each vehicle’s master odometer.</p>
          </div>
        </div>
        <span className="inline-flex h-6 items-center justify-self-center whitespace-nowrap rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
          {loading ? "Loading…" : `${pendingCount} pending`}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="bms-trip-odometer-content"
          onClick={() => setOpen((current) => !current)}
          className="justify-self-end rounded-lg border border-[var(--color-input-border)] bg-white px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-page-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
        >
          {open ? "Hide" : "View"}
        </button>
      </div>

      <div id="bms-trip-odometer-content" hidden={!open} className="border-t border-[var(--color-page-bg)]">
      {error && <p role="alert" className="px-5 py-4 text-body text-[var(--color-brand-danger)]">{error} Close and reopen odometer review to try again.</p>}
      {feedback && <ToastNotification type="success" message={feedback} />}
      {loading ? (
        <div aria-label="Loading BMS trip odometer readings" className="space-y-3 px-5 py-5">
          {[0, 1].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-[var(--color-page-bg)]" />)}
        </div>
      ) : !error && items.length === 0 ? (
        <p className="px-5 py-5 text-body text-[var(--color-text-secondary)]">No completed BMS trip readings are waiting for review.</p>
      ) : (
        <ol className="divide-y divide-[var(--color-page-bg)]">
          {items.map((item) => {
            const vehicle = vehicles.find((candidate) =>
              candidate.id === item.vehicleId || candidate.plateNumber.toUpperCase() === item.vehiclePlate.toUpperCase(),
            );
            const reading = readNumber(item.payload, "odometerKm");
            const canConfirm = Boolean(
              vehicle?.isActive && reading !== null && reading >= vehicle.odometer,
            );
            return (
              <li key={item.id}>
                <article className="grid gap-4 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(220px,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-bold text-[var(--color-text-primary)]">{item.vehiclePlate}</h4>
                      <span className="rounded-md bg-[var(--color-page-bg)] px-2 py-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                        {formatRecordReference("BMS trip", readText(item.payload, "tripId"))}
                      </span>
                    </div>
                    <p className="mt-1 text-body text-[var(--color-text-secondary)]">Completed {formatTripDate(readText(item.payload, "completedAt"))}</p>
                    {!vehicle && <p className="mt-1 text-body text-[var(--color-brand-warning)]">Vehicle master reading could not be found; confirmation is disabled.</p>}
                    {vehicle && !vehicle.isActive && <p className="mt-1 text-body text-[var(--color-brand-warning)]">This vehicle is inactive; dismiss the reading instead of confirming it.</p>}
                    {vehicle && reading !== null && reading < vehicle.odometer && <p className="mt-1 text-body text-[var(--color-brand-danger)]">The reported reading is below the current master reading and cannot be confirmed.</p>}
                    {reading === null && <p className="mt-1 text-body text-[var(--color-brand-danger)]">The reported trip reading is invalid and cannot be confirmed.</p>}
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-body">
                    <div>
                      <dt className="text-caption font-medium text-[var(--color-text-secondary)]">Current master</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{vehicle ? `${vehicle.odometer.toLocaleString()} km` : "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt className="text-caption font-medium text-[var(--color-text-secondary)]">BMS trip reading</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{reading === null ? "Invalid reading" : `${reading.toLocaleString()} km`}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button
                      type="button"
                      disabled={!canConfirm || saving}
                      onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}
                      className="inline-flex items-center rounded-lg bg-[var(--color-brand-primary)] px-3 py-2 text-body font-semibold text-white transition hover:bg-[var(--color-brand-dark)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
                    >
                      <Check className="mr-1.5 h-4 w-4" /> Confirm reading
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}
                      className="inline-flex items-center rounded-lg border border-[var(--color-input-border)] bg-white px-3 py-2 text-body font-semibold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-page-bg)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
                    >
                      <X className="mr-1.5 h-4 w-4" /> Dismiss
                    </button>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
      </div>

      <ConfirmationModal
        isOpen={decision !== null}
        title={decision?.value === "CONFIRMED" ? "Confirm BMS trip reading" : "Dismiss BMS trip reading"}
        message={decision ? (
          <div className="space-y-3 text-left">
            <p>{decision.value === "CONFIRMED"
              ? "Confirming updates the vehicle master odometer and affects maintenance schedule thresholds."
              : "Dismiss the trip reading? The vehicle master odometer will remain unchanged."}</p>
            <p className="font-semibold">{decision.item.vehiclePlate} · {formatRecordReference("Trip", readText(decision.item.payload, "tripId"))} · {readText(decision.item.payload, "odometerKm")} km</p>
            <label className="block text-body font-semibold" htmlFor="bms-trip-review-reason">Review reason <span className="text-[var(--color-brand-danger)]">*</span></label>
            <textarea
              id="bms-trip-review-reason"
              value={reason}
              maxLength={1000}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              disabled={saving}
              className="block w-full rounded-lg border border-[var(--color-input-border)] bg-white px-3 py-2 text-body text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/10"
            />
            {error && <p role="alert" className="text-body text-[var(--color-brand-danger)]">{error}</p>}
          </div>
        ) : null}
        confirmLabel={saving ? "Saving…" : decision?.value === "CONFIRMED" ? "Confirm and update" : "Dismiss reading"}
        confirmDisabled={!reason.trim()}
        variant={decision?.value === "DISMISSED" ? "danger" : "primary"}
        busy={saving}
        onConfirm={() => void submitDecision()}
        onCancel={() => { if (!saving) { setDecision(null); setReason(""); } }}
      />
    </section>
  );
}
