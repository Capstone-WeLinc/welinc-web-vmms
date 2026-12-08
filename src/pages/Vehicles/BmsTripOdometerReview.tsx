import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Gauge, X } from "lucide-react";
import { ConfirmationModal } from "../../components/ui";
import {
  decideBmsOperationalHandoff,
  getBmsOperationalHandoffs,
  type BmsOperationalHandoff,
} from "../../lib/api/maintenanceService";
import type { VehicleRecord } from "../../lib/api/vmmsApi";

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
    <section aria-labelledby="bms-trip-odometer-title" className="mb-5 overflow-hidden rounded-2xl border border-[#dde4ef] bg-white">
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-center gap-3 px-5 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-amber-50 p-2 text-amber-800">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="bms-trip-odometer-title" className="text-base font-bold text-[#141827]">BMS trip odometer review</h2>
            <p className="mt-1 text-sm text-[#64748b]">Review completed trip readings against each vehicle’s master odometer.</p>
          </div>
        </div>
        <span className="justify-self-center whitespace-nowrap rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
          {loading ? "Loading…" : `${pendingCount} pending`}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="bms-trip-odometer-content"
          onClick={() => setOpen((current) => !current)}
          className="justify-self-end rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#141827] hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
        >
          {open ? "Hide" : "View"}
        </button>
      </div>

      <div id="bms-trip-odometer-content" hidden={!open} className="border-t border-[#edf1f6]">
      {error && <p role="alert" className="px-5 py-4 text-sm text-red-700">{error} Close and reopen odometer review to try again.</p>}
      {feedback && <p role="status" className="px-5 py-4 text-sm text-emerald-800">{feedback}</p>}
      {loading ? (
        <div aria-label="Loading BMS trip odometer readings" className="space-y-3 px-5 py-5">
          {[0, 1].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
        </div>
      ) : !error && items.length === 0 ? (
        <p className="px-5 py-5 text-sm text-[#64748b]">No completed BMS trip readings are waiting for review.</p>
      ) : (
        <ol className="divide-y divide-[#edf1f6]">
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
                      <h4 className="font-bold text-[#141827]">{item.vehiclePlate}</h4>
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-[#344158]">
                        BMS trip {readText(item.payload, "tripId")}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[#64748b]">Completed {formatTripDate(readText(item.payload, "completedAt"))}</p>
                    {!vehicle && <p className="mt-1 text-sm text-amber-800">Vehicle master reading could not be found; confirmation is disabled.</p>}
                    {vehicle && !vehicle.isActive && <p className="mt-1 text-sm text-amber-800">This vehicle is inactive; dismiss the reading instead of confirming it.</p>}
                    {vehicle && reading !== null && reading < vehicle.odometer && <p className="mt-1 text-sm text-red-700">The reported reading is below the current master reading and cannot be confirmed.</p>}
                    {reading === null && <p className="mt-1 text-sm text-red-700">The reported trip reading is invalid and cannot be confirmed.</p>}
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs font-medium text-[#64748b]">Current master</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-[#141827]">{vehicle ? `${vehicle.odometer.toLocaleString()} km` : "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-[#64748b]">BMS trip reading</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-[#141827]">{reading === null ? "Invalid reading" : `${reading.toLocaleString()} km`}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button
                      type="button"
                      disabled={!canConfirm || saving}
                      onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}
                      className="inline-flex items-center rounded-lg bg-[#070b45] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#11175f] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
                    >
                      <Check className="mr-1.5 h-4 w-4" /> Confirm reading
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}
                      className="inline-flex items-center rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm font-semibold text-[#344158] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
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
            <p className="font-semibold">{decision.item.vehiclePlate} · Trip {readText(decision.item.payload, "tripId")} · {readText(decision.item.payload, "odometerKm")} km</p>
            <label className="block text-sm font-semibold" htmlFor="bms-trip-review-reason">Review reason <span className="text-red-600">*</span></label>
            <textarea
              id="bms-trip-review-reason"
              value={reason}
              maxLength={1000}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              disabled={saving}
              className="block w-full rounded-lg border border-[#c8ced8] bg-white px-3 py-2 text-sm text-[#141827] focus:border-[#070b45] focus:outline-none focus:ring-2 focus:ring-[#070b45]/10"
            />
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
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
