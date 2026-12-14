import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, ClipboardCheck, Search, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import Button from "../../components/ui/Button";
import { ConfirmationModal } from "../../components/ui/StandardTable";
import {
  confirmVrmsOdometerReview,
  decideBmsOperationalHandoff,
  decideVrmsRetirementRequest,
  dismissVrmsOdometerReview,
  getBmsOperationalHandoffs,
  getPendingVrmsOdometerReviews,
  getPendingVrmsRetirementRequests,
  getPendingVrmsVehicleRegisterRequests,
  getVehicleRecords,
  type BmsOperationalHandoff,
  type PendingVrmsOdometerReview,
  type PendingVrmsRetirementRequest,
  type PendingVrmsVehicleRegisterRequest,
} from "../../lib/api/vmmsApi";
import { useAuthStore } from "../../store/authStore";
import { canManageVehicles } from "../../lib/utils/permissions";

type Queue = "all" | "vehicle-requests" | "odometer-evidence" | "bms-handoffs";
type ReviewItem =
  | { kind: "registration"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; request: PendingVrmsVehicleRegisterRequest }
  | { kind: "retirement"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; request: PendingVrmsRetirementRequest }
  | { kind: "service-odometer"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; review: PendingVrmsOdometerReview }
  | { kind: "bms"; id: string; group: Exclude<Queue, "all">; plate: string; title: string; detail: string; date: string; handoff: BmsOperationalHandoff; canConfirm: boolean; blockedReason: string };
type Decision = { item: ReviewItem; value: "APPROVED" | "DECLINED" | "CONFIRMED" | "DISMISSED" };
const groups: Array<{ id: Queue; label: string }> = [
  { id: "all", label: "All open" },
  { id: "vehicle-requests", label: "Vehicle requests" },
  { id: "odometer-evidence", label: "Odometer evidence" },
  { id: "bms-handoffs", label: "Pretrip handoffs" },
];
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
};
const titleForHandoff = (type: BmsOperationalHandoff["handoffType"]) => ({
  TRIP_ODOMETER: "Completed trip odometer",
  UTILIZATION_SUMMARY: "Utilization summary",
  PRE_TRIP_DEFECT: "Pre-trip inspection defect",
}[type]);

async function loadAllQueues() {
  const [registrationResult, handoffResult, vehicleResult] = await Promise.allSettled([
    getPendingVrmsVehicleRegisterRequests(), getBmsOperationalHandoffs(), getVehicleRecords(),
  ]);
  const sourceErrors: string[] = [];
  if (registrationResult.status === "rejected") sourceErrors.push("Truck registration requests are unavailable.");
  if (handoffResult.status === "rejected") sourceErrors.push("Pretrip handoffs are unavailable.");
  if (vehicleResult.status === "rejected") sourceErrors.push("Vehicle records are unavailable; BMS trip readings cannot be confirmed.");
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
  return { registrations, retirements, odometerReviews, handoffs, vehicles, sourceErrors };
}

export default function RequestsReviews() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canReview = canManageVehicles(currentUser);
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedGroup = (groups.some((group) => group.id === searchParams.get("queue")) ? searchParams.get("queue") : "all") as Queue;
  const selectedHandoffId = searchParams.get("handoff");
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const result = await loadAllQueues();
      setError(result.sourceErrors.join(" "));
      const next: ReviewItem[] = [
        ...result.registrations.map((request): ReviewItem => ({ kind: "registration", id: request.requestId, group: "vehicle-requests", plate: request.plateNumber, title: "Truck registration", detail: `${request.model} · Requested by ${request.requestedByName}${request.note ? ` · ${request.note}` : ""}`, date: request.occurredAt || request.createdAt, request })),
        ...result.retirements.map((request): ReviewItem => ({ kind: "retirement", id: request.requestId, group: "vehicle-requests", plate: request.vehiclePlate, title: "VRMS retirement request", detail: `${request.repairTicketNumber} · ${request.reason}${request.estimatedRepairCost === null ? "" : ` · Estimate ₱${request.estimatedRepairCost.toLocaleString("en-PH")}`}`, date: request.occurredAt, request })),
        ...result.odometerReviews.map((review): ReviewItem => ({ kind: "service-odometer", id: review.id, group: "odometer-evidence", plate: review.plateNumber, title: "VRMS service odometer", detail: `${review.serviceOdometerReading.toLocaleString()} km · current ${review.currentOdometer.toLocaleString()} km · ${review.repairTicketNumber ?? `Ticket ${review.repairTicketId.slice(0, 8)}`}${review.outsideShopName ? ` · ${review.outsideShopName}` : ""}`, date: review.occurredAt, review })),
        ...result.handoffs.map((handoff): ReviewItem => {
          const vehicle = result.vehicles.find((row) => row.id === handoff.vehicleId || row.plateNumber.toUpperCase() === handoff.vehiclePlate.toUpperCase());
          const reading = Number(handoff.payload.odometerKm);
          const tripCanConfirm = handoff.handoffType !== "TRIP_ODOMETER" || Boolean(vehicle?.isActive && Number.isFinite(reading) && reading >= vehicle.odometer);
          const blockedReason = handoff.handoffType !== "TRIP_ODOMETER" ? "" : !vehicle ? "Vehicle master reading could not be found; confirmation is disabled." : !vehicle.isActive ? "This vehicle is inactive; dismiss the reading instead of confirming it." : !Number.isFinite(reading) ? "The reported trip reading is invalid and cannot be confirmed." : reading < vehicle.odometer ? "The reported reading is below the current master reading and cannot be confirmed." : "";
          const detail = handoff.handoffType === "TRIP_ODOMETER" ? `${Number.isFinite(reading) ? `${reading.toLocaleString()} km` : "Reading unavailable"} · completed trip ${String(handoff.payload.tripId ?? "")}${vehicle ? ` · current ${vehicle.odometer.toLocaleString()} km` : ""}` : handoff.handoffType === "UTILIZATION_SUMMARY" ? `${String(handoff.payload.totalDistanceKm ?? "Distance unavailable")} km reported` : "Failed pre-trip inspection items require review";
          return { kind: "bms", id: handoff.id, group: handoff.handoffType === "TRIP_ODOMETER" ? "odometer-evidence" : "bms-handoffs", plate: handoff.vehiclePlate, title: titleForHandoff(handoff.handoffType), detail, date: handoff.receivedAt, handoff, canConfirm: tripCanConfirm, blockedReason };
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
    const needsReason = decision.item.kind === "bms" || decision.value === "DECLINED";
    if (needsReason && !reason.trim()) return;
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
      }
      setDecision(null);
      setReason("");
      await load(true);
    } catch {
      setError("The decision could not be saved. Refresh and try again.");
    } finally {
      setSaving(false);
    }
  };

  const decisionTitle = decision?.value === "APPROVED"
    ? "Approve retirement request"
    : decision?.value === "DECLINED"
      ? "Decline retirement request"
      : decision?.value === "CONFIRMED"
        ? "Confirm evidence"
        : "Dismiss evidence";
  const decisionMessage = decision ? (
    <div className="space-y-3 text-left">
      <p>{decision.item.title}: <strong>{decision.item.plate}</strong></p>
      <p>{decision.value === "APPROVED"
        ? "Approval deactivates the VMMS vehicle and queues the decision for VRMS."
        : decision.item.kind === "service-odometer" && decision.value === "CONFIRMED"
          ? "Confirming applies this service reading to the vehicle master odometer."
          : decision.item.kind === "bms" && decision.item.handoff.handoffType === "TRIP_ODOMETER" && decision.value === "CONFIRMED"
            ? "Confirming applies the completed-trip reading to the vehicle master odometer."
            : "This decision is recorded in the review audit history."}</p>
      {(decision.item.kind === "bms" || decision.value === "DECLINED") && <label className="block text-sm font-medium" htmlFor="requests-review-reason">
        Decision reason {(decision.item.kind === "bms" || decision.value === "DECLINED") && <span className="text-red-700">*</span>}
        <textarea id="requests-review-reason" required={decision.item.kind === "bms" || decision.value === "DECLINED"} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} rows={3} className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2 text-sm" />
      </label>}
    </div>
  ) : null;

  return <div className="space-y-5">
    <PageHeader icon={ClipboardCheck} title="Requests & reviews" subtitle="One Operations queue for vehicle requests and evidence submitted by VRMS and BMS." action={<PageHeaderRefreshButton aria-label="Refresh requests and reviews" refreshing={refreshing} onClick={() => void load(true)} />} />
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-status-error)]/30 bg-[var(--color-status-error)]/5 p-3 text-sm text-[var(--color-status-error)]"><span>{error}</span><button type="button" className="font-semibold underline" onClick={() => void load(true)}>Retry</button></div>}
    <nav aria-label="Request and review filters" className="flex flex-wrap gap-2 border-b border-[var(--color-border)] pb-3">
      {groups.map((group) => <button key={group.id} type="button" aria-pressed={selectedGroup === group.id} onClick={() => { const next = new URLSearchParams(searchParams); if (group.id === "all") next.delete("queue"); else next.set("queue", group.id); setSearchParams(next, { replace: true }); }} className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45] ${selectedGroup === group.id ? "border-[#1a1f6e] bg-[#1a1f6e] text-white" : "border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]"}`}>
        {group.label}<span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${selectedGroup === group.id ? "bg-white/15 text-white" : "bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]"}`}>{counts[group.id]}</span>
      </button>)}
    </nav>
    <label className="flex max-w-xl items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3"><Search aria-hidden="true" className="size-4 text-[var(--color-text-secondary)]" /><span className="sr-only">Search requests and reviews</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by plate, request, or evidence..." className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--color-text-secondary)]" /></label>
    {loading ? <p role="status" className="py-8 text-center text-sm text-[var(--color-text-secondary)]">Loading requests and reviews…</p> : visibleItems.length === 0 ? <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-5 py-12 text-center"><ClipboardCheck aria-hidden="true" className="mx-auto size-8 text-[var(--color-text-secondary)]" /><h2 className="mt-3 font-semibold">{items.length ? "No matching items" : "Nothing is waiting for review"}</h2><p className="mt-1 text-sm text-[var(--color-text-secondary)]">{items.length ? "Change the filter or search term." : "New vehicle requests and cross-system evidence will appear here."}</p></div> : <section aria-label="Open requests and reviews" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]"><ul className="divide-y divide-[var(--color-divider)]">
      {visibleItems.map((item) => {
        const confirmAllowed = item.kind === "service-odometer" ? item.review.isActive && item.review.serviceOdometerReading >= item.review.currentOdometer : item.kind === "bms" && item.handoff.handoffType === "TRIP_ODOMETER" ? item.canConfirm : true;
        return <li key={`${item.kind}-${item.id}`} className={`grid gap-4 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center ${item.kind === "bms" && selectedHandoffId === item.id ? "bg-[#f2f3fb]" : ""}`}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[var(--color-text-primary)]">{item.plate}</span><span className="rounded-full bg-[var(--color-page-bg)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-secondary)]">{item.title}</span></div><p className="mt-1 text-sm text-[var(--color-text-secondary)]">{item.detail}</p><p className="mt-1 text-xs text-[var(--color-text-secondary)]">Received {formatDate(item.date)}</p>{item.kind === "registration" && item.request.garageId && <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Requested garage ID: {item.request.garageId}</p>}{item.kind === "bms" && item.blockedReason && <p className="mt-2 text-xs text-[var(--color-status-warning)]">{item.blockedReason}</p>}{item.kind === "bms" && item.handoff.handoffType === "UTILIZATION_SUMMARY" && <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Evidence only. Confirming does not change an odometer, schedule, or work order.</p>}{item.kind === "service-odometer" && !confirmAllowed && <p className="mt-2 text-xs text-[var(--color-status-warning)]">This reading cannot be confirmed because the vehicle is inactive or the value is below the master reading.</p>}
            {item.kind === "bms" && <details className="mt-2 text-sm"><summary className="w-fit cursor-pointer font-medium text-[var(--color-brand-primary)] underline underline-offset-2">Evidence details</summary><dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">{item.handoff.handoffType === "UTILIZATION_SUMMARY" && <><div><dt className="text-xs text-[var(--color-text-secondary)]">Period</dt><dd>{String(item.handoff.payload.periodStart ?? "Not provided")} to {String(item.handoff.payload.periodEnd ?? "Not provided")}</dd></div><div><dt className="text-xs text-[var(--color-text-secondary)]">Completed trips</dt><dd>{String(item.handoff.payload.completedTripCount ?? item.handoff.payload.tripCount ?? "Not provided")}</dd></div></>}{item.handoff.handoffType === "PRE_TRIP_DEFECT" && <div><dt className="text-xs text-[var(--color-text-secondary)]">Failed items</dt><dd>{Array.isArray(item.handoff.payload.failedItems) ? item.handoff.payload.failedItems.map((entry, index) => { const failed = typeof entry === "object" && entry !== null ? entry as Record<string, unknown> : {}; return `${String(failed.itemCode ?? `Item ${index + 1}`)} · ${String(failed.severity ?? "Unspecified")}`; }).join(", ") || "No item details provided" : "No item details provided"}</dd></div>}{item.handoff.handoffType === "TRIP_ODOMETER" && <><div><dt className="text-xs text-[var(--color-text-secondary)]">BMS trip ID</dt><dd>{String(item.handoff.payload.tripId ?? "Not provided")}</dd></div><div><dt className="text-xs text-[var(--color-text-secondary)]">Vehicle master reading</dt><dd>{item.detail.split(" · ").at(-1) ?? "Unavailable"}</dd></div></>}</dl></details>}
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">{item.kind === "registration" ? canReview ? <Link to={`/vehicles?registerRequestId=${encodeURIComponent(item.request.requestId)}`} className="inline-flex min-h-10 items-center rounded-lg bg-[#1a1f6e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#252b82] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]">Start vehicle registration<ArrowRight aria-hidden="true" className="ml-2 size-4" /></Link> : <span className="text-xs text-[var(--color-text-secondary)]">Operations registration required</span> : canReview ? <>
            {item.kind === "retirement" ? <><Button onClick={() => { setDecision({ item, value: "APPROVED" }); setReason(""); }}>Approve retirement</Button><Button variant="secondary" onClick={() => { setDecision({ item, value: "DECLINED" }); setReason(""); }}>Decline</Button></> : item.kind === "service-odometer" ? <><Button disabled={!confirmAllowed} onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}><Check className="mr-1.5 size-4" />Confirm reading</Button><Button variant="secondary" onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}><X className="mr-1.5 size-4" />Dismiss</Button></> : <><Button disabled={!confirmAllowed} onClick={() => { setDecision({ item, value: "CONFIRMED" }); setReason(""); }}><Check className="mr-1.5 size-4" />Confirm</Button><Button variant="secondary" onClick={() => { setDecision({ item, value: "DISMISSED" }); setReason(""); }}><X className="mr-1.5 size-4" />Dismiss</Button></>}
          </> : <span className="text-xs text-[var(--color-text-secondary)]">Operations review required</span>}</div>
        </li>;
      })}
    </ul></section>}
    <ConfirmationModal
      isOpen={Boolean(decision)}
      title={decisionTitle}
      message={decisionMessage}
      confirmLabel={saving ? "Saving…" : decision?.value === "APPROVED" ? "Approve and send" : decision?.value === "DECLINED" ? "Decline request" : decision?.value === "CONFIRMED" ? "Confirm" : "Dismiss"}
      confirmDisabled={Boolean(decision && (decision.item.kind === "bms" || decision.value === "DECLINED") && !reason.trim())}
      busy={saving}
      variant={decision?.value === "DECLINED" || decision?.value === "DISMISSED" ? "danger" : "primary"}
      onConfirm={() => void submitDecision()}
      onCancel={() => { if (!saving) { setDecision(null); setReason(""); } }}
    />
  </div>;
}
