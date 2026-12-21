import { useEffect, useMemo, useState } from "react";
import Card from "../../components/ui/Card";
import { getWorkflowReviewHistory, type WorkflowHistoryEvent } from "../../lib/api/vmmsApi";
import { formatRecordReference } from "../../lib/utils/displayReference";

function eventLabel(value: string) {
  return value.toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
}

function subjectLabel(event: WorkflowHistoryEvent) {
  const details = event.details ?? {};
  const vehicle = details.vehiclePlate ?? details.plateNumber ?? details.workOrderNumber ?? details.repairTicketNumber;
  const requestType = details.requestType;
  let subject = event.subjectType.toLowerCase().replaceAll("_", " ");
  if (event.subjectType === "MAINTENANCE_CANCELLATION") {
    subject = requestType === "MAINTENANCE_LOG_VOID" ? "Maintenance log void" : "Schedule cancellation";
  } else if (event.subjectType === "FUEL_VOID_REQUEST") {
    subject = "Fuel log void";
  }
  return `${eventLabel(subject)}${typeof vehicle === "string" && vehicle ? ` · ${vehicle}` : ""}`;
}

export default function WorkflowHistoryPanel() {
  const [events, setEvents] = useState<WorkflowHistoryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getWorkflowReviewHistory()
      .then((result) => { if (active) { setEvents(result); setHasMore(result.length === 100); } })
      .catch(() => { if (active) setError("Review history could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const loadOlder = async () => {
    if (loadingOlder || !hasMore) return;
    const nextPage = page + 1;
    setLoadingOlder(true);
    try {
      const result = await getWorkflowReviewHistory(nextPage);
      setEvents((current) => [...current, ...result]);
      setPage(nextPage);
      setHasMore(result.length === 100);
    } catch {
      setError("Older review history could not be loaded.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const groups = useMemo(() => {
    const grouped = new Map<string, WorkflowHistoryEvent[]>();
    for (const event of events) {
      const key = `${event.subjectType}:${event.subjectId}`;
      grouped.set(key, [...(grouped.get(key) ?? []), event]);
    }
    return [...grouped.values()].map((recordEvents) =>
      [...recordEvents].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    );
  }, [events]);

  if (loading) return <Card title="Review history"><p className="text-body text-[var(--color-text-secondary)]">Loading review history…</p></Card>;
  if (error) return <Card title="Review history"><p role="alert" className="text-body text-[var(--color-brand-danger)]">{error}</p></Card>;
  if (!groups.length) return <Card title="Review history"><p className="text-body text-[var(--color-text-secondary)]">No review history is available yet.</p></Card>;

  return <Card title="Review history" subtitle="Recent request and decision activity, grouped by record.">
    <div className="space-y-3">
      {groups.map((recordEvents) => {
        const first = recordEvents[0];
        return <section key={`${first.subjectType}:${first.subjectId}`} className="rounded-lg border border-[var(--color-divider)] p-3">
          <h3 className="font-semibold text-[var(--color-text-primary)]">{subjectLabel(first)}</h3>
          <p className="text-caption text-[var(--color-text-secondary)]">{formatRecordReference("Record", first.subjectId)}</p>
          <ol className="mt-3 space-y-2 border-l border-[var(--color-divider)] pl-3">
            {recordEvents.map((event) => <li key={event.id} className="text-body">
              <p className="font-medium text-[var(--color-text-primary)]">{eventLabel(event.eventType)}{event.fromStatus || event.toStatus ? ` · ${event.fromStatus ?? "New"} → ${event.toStatus ?? "Updated"}` : ""}</p>
              <p className="text-caption text-[var(--color-text-secondary)]">{new Date(event.createdAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })} · {event.actorEmail ?? event.source}{event.actorRole ? ` · ${event.actorRole}` : ""}</p>
              {event.reason && <p className="mt-1 text-[var(--color-text-secondary)]">Reason: {event.reason}</p>}
            </li>)}
          </ol>
        </section>;
      })}
      {hasMore && <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] disabled:opacity-60">
        {loadingOlder ? "Loading…" : "Load older history"}
      </button>}
    </div>
  </Card>;
}
