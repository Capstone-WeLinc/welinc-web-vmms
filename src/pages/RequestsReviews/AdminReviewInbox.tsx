import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCheck, Fuel, Search, Wrench } from "lucide-react";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import { ConfirmationModal } from "../../components/ui/StandardTable";
import { ToastNotification } from "../../components/ui";
import { useSearchParams } from "react-router-dom";
import { getFuelEntries, reviewFuelChangeRequest } from "../../lib/api/fuelService";
import {
  getMaintenanceSchedules,
  reviewMaintenanceScheduleCancellation,
  type MaintenanceTask,
} from "../../lib/api/maintenanceService";
import { getVehicles } from "../../lib/api/vmmsApi";
import type { FuelFillUp, FuelChangeRequest } from "../FuelManagement/types";
import { useAuthStore } from "../../store/authStore";
import { formatWorkOrderNumberForDisplay } from "../../lib/utils/workOrderNumber";

type ReviewKind = "schedule-cancellation" | "maintenance-void" | "fuel-void";
type ReviewItem = {
  id: string;
  kind: ReviewKind;
  subject: string;
  vehicle: string;
  requestedBy: string;
  actorId?: string;
  requestedAt: string;
  reason: string;
  scheduleId?: string;
  fuelFillUp?: FuelFillUp;
  request?: FuelChangeRequest;
};
type ReviewDecision = { item: ReviewItem; value: "APPROVE" | "REJECT" };
type QueueFilter = "all" | "schedule" | "maintenance" | "fuel";

const filters: Array<{ id: QueueFilter; label: string; icon: typeof ClipboardCheck }> = [
  { id: "all", label: "All pending", icon: ClipboardCheck },
  { id: "schedule", label: "Schedule Cancellations", icon: ClipboardCheck },
  { id: "maintenance", label: "Void Maintenance Logs", icon: Wrench },
  { id: "fuel", label: "Void Fuel Logs", icon: Fuel },
];

const formatDate = (value?: string | null) => {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
};
const isCompleted = (status?: string | null) => ["DONE", "COMPLETED"].includes((status ?? "").toUpperCase());

function toReviewItems(
  schedules: MaintenanceTask[],
  fuelEntries: FuelFillUp[],
  vehicleLabels: Map<string, string>,
): ReviewItem[] {
  const pendingScheduleRequests = schedules.flatMap((schedule) => (schedule.cancellations ?? [])
    .filter((request) => request.reviewStatus === "PENDING")
    .map((request): ReviewItem => {
      const isLogVoid = isCompleted(request.previousStatus) || isCompleted(schedule.status);
      return {
        id: request.id,
        kind: isLogVoid ? "maintenance-void" : "schedule-cancellation",
        subject: isLogVoid ? "Maintenance log void" : "Schedule cancellation",
        vehicle: [vehicleLabels.get(schedule.vehicleId), formatWorkOrderNumberForDisplay(schedule.workOrderNumber) || schedule.title].filter(Boolean).join(" · "),
        requestedBy: request.actorName,
        actorId: request.actorId,
        requestedAt: request.createdAt,
        reason: request.reason,
        scheduleId: schedule.id,
      };
    }));
  const pendingFuelRequests = fuelEntries.flatMap((fillUp) => (fillUp.changeRequests ?? [])
    .filter((request) => request.kind === "VOID" && request.reviewStatus === "PENDING")
    .map((request): ReviewItem => ({
      id: request.id,
      kind: "fuel-void",
      subject: "Fuel fill-up void",
      vehicle: fillUp.vehicleName,
      requestedBy: request.actorEmail,
      actorId: request.actorId,
      requestedAt: request.createdAt,
      reason: request.reason,
      fuelFillUp: fillUp,
      request,
    })));
  return [...pendingScheduleRequests, ...pendingFuelRequests]
    .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
}

export default function AdminReviewInbox() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const selectedFilter = filters.some((item) => item.id === searchParams.get("queue"))
    ? searchParams.get("queue") as QueueFilter
    : "all";
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionNotice, setActionNotice] = useState("");

  useEffect(() => {
    if (!actionNotice) return;
    const timeout = window.setTimeout(() => setActionNotice(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [actionNotice]);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    const [schedules, fuel, vehicles] = await Promise.allSettled([
      getMaintenanceSchedules({ includeDeleted: true }),
      getFuelEntries(),
      getVehicles(false),
    ]);
    const failures = [
      schedules.status === "rejected" ? "Schedule and maintenance-log requests could not be loaded." : "",
      fuel.status === "rejected" ? "Fuel void requests could not be loaded." : "",
    ].filter(Boolean);
    setError(failures.join(" "));
    setItems(toReviewItems(
      schedules.status === "fulfilled" ? schedules.value : [],
      fuel.status === "fulfilled" ? fuel.value : [],
      new Map((vehicles.status === "fulfilled" ? vehicles.value : []).map((vehicle) => [vehicle.id ?? vehicle.value, vehicle.plateNumber ?? vehicle.label])),
    ));
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const counts = useMemo(() => ({
    all: items.length,
    schedule: items.filter((item) => item.kind === "schedule-cancellation").length,
    maintenance: items.filter((item) => item.kind === "maintenance-void").length,
    fuel: items.filter((item) => item.kind === "fuel-void").length,
  }), [items]);
  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesFilter = selectedFilter === "all" ||
      (selectedFilter === "schedule" && ["extension", "schedule-cancellation"].includes(item.kind)) ||
      (selectedFilter === "maintenance" && item.kind === "maintenance-void") ||
      (selectedFilter === "fuel" && item.kind === "fuel-void");
    const query = search.trim().toLowerCase();
    return matchesFilter && (!query || `${item.vehicle} ${item.subject} ${item.requestedBy} ${item.reason}`.toLowerCase().includes(query));
  }), [items, search, selectedFilter]);

  const openDecision = (item: ReviewItem, value: ReviewDecision["value"]) => {
    setDecision({ item, value });
    setReviewReason("");
  };

  const saveDecision = async () => {
    if (!decision || !currentUser || saving) return;
    const { item, value } = decision;
    const reason = reviewReason.trim();
    if (value === "REJECT" && !reason) return;
    setSaving(true);
    setError("");
    try {
      if ((item.kind === "schedule-cancellation" || item.kind === "maintenance-void") && item.scheduleId) {
        await reviewMaintenanceScheduleCancellation(item.scheduleId, item.id, value, reason || undefined);
      } else if (item.kind === "fuel-void" && item.fuelFillUp) {
        await reviewFuelChangeRequest(item.fuelFillUp.id, item.id, value, reason || undefined);
      }
      setDecision(null);
      await load(true);
      setActionNotice(`${item.subject} ${value === "APPROVE" ? "approved" : "rejected"}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The review decision could not be saved. Refresh and try again.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDisabled = saving || (decision?.value === "REJECT" && !reviewReason.trim());
  const modalMessage = decision ? <div className="space-y-4 text-left">
    <p><strong>{decision.item.vehicle}</strong> · {decision.item.subject}</p>
    <p className="text-body text-[var(--color-text-secondary)]">Requested by {decision.item.requestedBy} on {formatDate(decision.item.requestedAt)}.</p>
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-page-bg)] p-3 text-body">
      <p className="font-semibold">Request reason</p>
      <p className="mt-1 whitespace-pre-wrap">{decision.item.reason}</p>
    </div>
    {decision.value === "REJECT" && <label className="block text-body font-medium" htmlFor="review-rejection-reason">
      Rejection reason <span className="text-[var(--color-brand-danger)]">*</span>
      <textarea id="review-rejection-reason" required maxLength={2000} rows={3} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--color-input-border)] bg-white p-3" />
    </label>}
    {decision.item.kind === "fuel-void" && <p className="text-body text-[var(--color-text-secondary)]">Fuel fill-up: {formatDate(decision.item.fuelFillUp?.date)} · {decision.item.fuelFillUp?.liters.toLocaleString()} L · ₱{decision.item.fuelFillUp?.totalCost.toLocaleString("en-PH")}</p>}
  </div> : null;

  return <div className="space-y-5">
    <PageHeader icon={ClipboardCheck} title="Requests & reviews" subtitle="Review schedule cancellations, maintenance log voids, and fuel voids in one place." action={<PageHeaderRefreshButton aria-label="Refresh requests and reviews" refreshing={refreshing} onClick={() => void load(true)} />} />
    {actionNotice && <ToastNotification type="success" message={actionNotice} />}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-status-error)]/30 bg-[var(--color-status-error)]/5 p-3 text-body text-[var(--color-status-error)]"><span>{error}</span><button type="button" className="font-semibold underline" onClick={() => void load(true)}>Retry</button></div>}
    <nav aria-label="Review queue filters" className="flex flex-wrap gap-2">
      {filters.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={selectedFilter === id} onClick={() => { const next = new URLSearchParams(searchParams); if (id === "all") next.delete("queue"); else next.set("queue", id); setSearchParams(next, { replace: true }); }} className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-body font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${selectedFilter === id ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white" : "border-[var(--color-border)] bg-white text-[var(--color-text-primary)] hover:bg-[var(--color-page-bg)]"}`}>
        <Icon aria-hidden="true" className="size-4" />{label}<span className={`rounded-full px-2 py-0.5 text-caption tabular-nums ${selectedFilter === id ? "bg-white/15 text-white" : "bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]"}`}>{counts[id]}</span>
      </button>)}
    </nav>
    <label className="flex max-w-xl items-center gap-2 rounded-xl border border-[var(--color-input-border)] bg-white px-3"><Search aria-hidden="true" className="size-4 text-[var(--color-text-secondary)]" /><span className="sr-only">Search pending requests</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search vehicle, request, or reason" className="h-11 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-[var(--color-text-secondary)]" /></label>
    <section aria-label="Pending review requests" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-4 sm:px-5">
        <div><h2 className="text-group font-semibold">Pending review</h2><p className="mt-1 text-body text-[var(--color-text-secondary)]">Review the reason and record details before deciding.</p></div>
        <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-semibold text-[var(--color-text-secondary)]">{loading ? "Loading" : `${visibleItems.length} ${visibleItems.length === 1 ? "request" : "requests"}`}</span>
      </header>
      {loading ? <p role="status" className="px-5 py-12 text-center text-body text-[var(--color-text-secondary)]">Loading review requests…</p> : visibleItems.length === 0 ? <div className="px-5 py-12 text-center"><ClipboardCheck aria-hidden="true" className="mx-auto size-8 text-[var(--color-text-secondary)]" /><h3 className="mt-3 font-semibold">{items.length ? "No matching requests" : "Nothing is waiting for review"}</h3><p className="mt-1 text-body text-[var(--color-text-secondary)]">{items.length ? "Choose another filter or search term." : "New cancellation, maintenance log, and fuel requests will appear here."}</p></div> : <ul className="divide-y divide-[var(--color-divider)]">
        {visibleItems.map((item) => <li key={`${item.kind}-${item.id}`} className="grid gap-4 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[var(--color-text-primary)]">{item.vehicle}</span><span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-page-bg)] px-2 text-caption font-medium text-[var(--color-text-secondary)]">{item.subject}</span></div><p className="mt-2 text-body text-[var(--color-text-secondary)]">Requested by {item.requestedBy} · {formatDate(item.requestedAt)}</p><p className="mt-2 whitespace-pre-wrap text-body">{item.reason}</p></div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">{item.actorId === currentUser?.id ? <span className="text-caption text-[var(--color-text-secondary)]">You can’t review your own request.</span> : <><button type="button" onClick={() => openDecision(item, "APPROVE")} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--color-brand-primary)] px-4 text-body font-semibold text-white hover:bg-[var(--color-brand-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">Approve</button><button type="button" onClick={() => openDecision(item, "REJECT")} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--color-brand-danger)] bg-white px-4 text-body font-semibold text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">Reject</button></>}</div>
        </li>)}
      </ul>}
    </section>
    <ConfirmationModal isOpen={Boolean(decision)} title={decision ? `${decision.value === "APPROVE" ? "Approve" : "Reject"} ${decision.item.subject.toLowerCase()}?` : "Review request"} message={modalMessage} confirmLabel={saving ? "Saving…" : decision?.value === "APPROVE" ? "Approve request" : "Reject request"} variant={decision?.value === "REJECT" ? "danger" : "primary"} confirmDisabled={confirmDisabled} busy={saving} onConfirm={() => void saveDecision()} onCancel={() => { if (!saving) setDecision(null); }} />
  </div>;
}
