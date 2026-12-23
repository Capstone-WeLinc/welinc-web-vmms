import { useMemo, type ComponentType } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Fuel,
  LayoutDashboard,
  Timer,
  Wrench,
} from "lucide-react";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import { ChartTooltip } from "../../components/ui";
import MaintenanceStatusBadge from "../../components/ui/MaintenanceStatusBadge";
import KpiCard from "../../components/ui/KpiCard";
import { type VmmsDashboardData } from "../../lib/api/dashboardService";
import { useDashboardData } from "./useDashboardData";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";
import { useAuthStore } from "../../store/authStore";
import { formatRecordReference } from "../../lib/utils/displayReference";
import { formatWorkOrderNumberForDisplay } from "../../lib/utils/workOrderNumber";
import {
  MaintenanceStatus,
  maintenanceStatusLabels,
} from "../../types/maintenance";
import { canEditWorkOrderPriority, canManageSchedules, canSeeVmmsNavigationPath, isMechanicRole } from "../../lib/utils/permissions";
import {
  DEFAULT_FILTERS,
  buildModel,
  formatDateTime,
  getManilaDateString,
  isDueSoonEligibleStatus,
  type AttentionItem,
} from "./dashboardModel";

const EMPTY_DATA: VmmsDashboardData = { schedules: [], vehicles: [], garages: [] };

function Panel({
  title,
  subtitle,
  children,
  action,
  loading = false,
  unavailable = false,
  notice,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  loading?: boolean;
  unavailable?: boolean;
  notice?: string | null;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-divider)] px-5 py-4">
        <div>
          <h2 className="text-group font-bold text-[var(--color-text-primary)]">{title}</h2>
          {subtitle ? <p className="mt-1 text-body text-[var(--color-text-secondary)]">{subtitle}</p> : null}
        </div>
        {!loading && !unavailable ? action : null}
      </div>
      {loading ? <p role="status" className="px-5 py-8 text-body text-[var(--color-text-secondary)]">Loading {title.toLowerCase()}…</p>
        : unavailable ? <p role="alert" className="px-5 py-8 text-body text-[var(--color-text-secondary)]">{notice || "This section is unavailable. Use Refresh to retry."}</p>
          : <>{notice ? <p role="alert" className="px-5 pt-4 text-body text-[var(--color-status-error)]">{notice}</p> : null}{children}</>}
    </section>
  );
}

function WorkQueueCard({
  title,
  description,
  icon: Icon,
  color,
  count,
  items,
  to,
  emptyText,
  loading = false,
  unavailable = false,
  notice,
}: {
  title: string;
  description: string;
  icon: ComponentType<{ size?: number }>;
  color: string;
  count: number;
  items: AttentionItem[];
  to: string;
  emptyText: string;
  loading?: boolean;
  unavailable?: boolean;
  notice?: string | null;
}) {
  return (
    <section aria-label={title} aria-busy={loading} className="flex min-w-0 flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-input-bg)]" style={{ color }}>
            <Icon size={18} />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-body font-bold text-[var(--color-text-primary)]">{title}</h3>
            <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">{description}</p>
          </div>
        </div>
        <span className="shrink-0 text-title font-bold tabular-nums text-[var(--color-text-primary)]" aria-label={`${loading ? "Loading" : unavailable ? "Unavailable" : count} ${title.toLowerCase()}`}>
          {loading ? "—" : unavailable ? "—" : count}
        </span>
      </div>

      {notice ? <p role="alert" className="mt-3 rounded-lg bg-[var(--color-error-bg)] px-3 py-2 text-caption text-[var(--color-brand-danger)]">{notice}</p> : null}

      {loading ? (
        <div role="status" aria-label={`Loading ${title.toLowerCase()}`} className="mt-4 space-y-3">
          {[0, 1].map((key) => <div key={key} aria-hidden="true" className="space-y-2"><div className="h-3 w-2/3 animate-pulse rounded bg-[var(--color-input-bg)]" /><div className="h-3 w-1/2 animate-pulse rounded bg-[var(--color-input-bg)]" /></div>)}
        </div>
      ) : unavailable ? (
        <p role="status" className="mt-4 rounded-lg bg-[var(--color-input-bg)] px-3 py-3 text-caption text-[var(--color-text-secondary)]">Queue data is unavailable.</p>
      ) : items.length > 0 ? (
        <ul className="mt-3 divide-y divide-[var(--color-divider)]">
          {items.slice(0, 3).map((item) => (
            <li key={item.id}>
              <Link to={item.href} className="group flex min-w-0 items-center gap-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/40">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold text-[var(--color-text-primary)]">{item.primary}</span>
                  <span className="mt-0.5 block truncate text-caption text-[var(--color-text-secondary)]">{item.secondary}{item.meta ? ` · ${item.meta}` : ""}</span>
                </span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-[var(--color-text-secondary)] group-hover:text-[var(--color-brand-primary)]" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg bg-[var(--color-input-bg)] px-3 py-3 text-caption text-[var(--color-text-secondary)]">{emptyText}</p>
      )}

      <Link to={to} className="mt-auto inline-flex min-h-9 items-center gap-1.5 self-start pt-3 text-body font-semibold text-[var(--color-brand-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
        View all <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </section>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((state) => state.currentUser);
  const isMechanic = isMechanicRole(currentUser);
  const canSeeOpsPanels = canEditWorkOrderPriority(currentUser);
  const canViewSchedulePredictions = canManageSchedules(currentUser);
  const canManageVehicleRequests = canSeeVmmsNavigationPath("/requests-reviews", currentUser);
  const canReviewOperationsVehicleQueues = currentUser?.role === "OPERATIONS";

  const scope = JSON.stringify([currentUser?.id, canSeeOpsPanels, canViewSchedulePredictions, canManageVehicleRequests, canReviewOperationsVehicleQueues]);
  const { snapshot, loading, refreshing, refresh } = useDashboardData(scope, canSeeOpsPanels, canViewSchedulePredictions, canManageVehicleRequests, canReviewOperationsVehicleQueues);
  const data = snapshot?.fleet.data ?? EMPTY_DATA;
  const fuelAnomalies = snapshot?.fuel.data;
  const schedulePredictions = snapshot?.predictions.data;
  const requestReviewCounts = snapshot?.requests.data;
  const error = snapshot?.fleet.error;
  const lastUpdated = snapshot?.fleet.updatedAt;
  const unavailable = !loading && !snapshot?.fleet.data;
  const fuelLoading = snapshot?.fuel.loading ?? loading;
  const fuelUnavailable = !fuelLoading && !snapshot?.fuel.data;
  const requestsLoading = snapshot?.requests.loading ?? loading;

  // The maintenance API already applies actor and role scoping. Keep the
  // Dashboard on that same schedule set instead of narrowing it again here.
  const schedules = data.schedules;

  const model = useMemo(
    () =>
      buildModel({
        data,
        schedules,
        fuelAnomalies: canSeeOpsPanels ? fuelAnomalies ?? [] : [],
        filters: DEFAULT_FILTERS,
      }),
    [canSeeOpsPanels, data, fuelAnomalies, schedules],
  );

  const dueSoonSummary = useMemo(() => {
    const schedulesById = new Map(schedules.map((task) => [task.id, task]));
    const includedScheduleIds = new Set(model.queueTotals.dueSoonScheduleIds);
    const projectedItems: AttentionItem[] = (schedulePredictions ?? []).flatMap((prediction) => {
      if (prediction.daysUntilDue < 0 || prediction.daysUntilDue > 7) return [];
      const schedule = schedulesById.get(prediction.scheduleId);
      if (
        !schedule ||
        !isDueSoonEligibleStatus(schedule.status) ||
        includedScheduleIds.has(prediction.scheduleId)
      ) {
        return [];
      }
      includedScheduleIds.add(prediction.scheduleId);
      return [{
        id: prediction.scheduleId,
        primary: formatRecordReference("Vehicle", prediction.vehicleId),
        secondary: prediction.title,
        status: schedule.status,
        href: `/maintenance-scheduling?search=${encodeURIComponent(prediction.workOrderNumber)}`,
        ctaLabel: "Open schedule",
        meta: prediction.daysUntilDue === 0
          ? `Estimated due today · ${prediction.remainingKm.toLocaleString("en-PH")} km remaining`
          : `Estimated due in ${prediction.daysUntilDue} days · ${prediction.remainingKm.toLocaleString("en-PH")} km remaining`,
      }];
    });

    const predictionsById = new Map((schedulePredictions ?? []).map((prediction) => [prediction.scheduleId, prediction]));
    const startOfToday = new Date(getManilaDateString() + "T00:00:00+08:00");
    const dueTime = (item: AttentionItem) => {
      const prediction = predictionsById.get(item.id);
      if (prediction) return startOfToday.getTime() + prediction.daysUntilDue * 86_400_000;

      const task = schedulesById.get(item.id);
      const rawDate = task?.targetDueDate || task?.dueDate || task?.startDate || task?.startReferenceDate || task?.date;
      const parsedDate = rawDate ? new Date(rawDate).getTime() : Number.NaN;
      return Number.isNaN(parsedDate) ? Number.POSITIVE_INFINITY : parsedDate;
    };

    return {
      items: [...model.queues.dueSoon, ...projectedItems]
        .sort((a, b) => dueTime(a) - dueTime(b))
        .slice(0, 5),
      total: model.queueTotals.dueSoon + projectedItems.length,
    };
  }, [model.queueTotals, model.queues.dueSoon, schedulePredictions, schedules]);
  const dueSoonItems = dueSoonSummary.items;

  const dueQueue = useMemo(
    () =>
      schedules
        .filter((task) => task.status === MaintenanceStatus.DUE)
        .sort((a, b) => {
          const getDueTime = (task: (typeof schedules)[number]) => {
            const rawDate = task.targetDueDate || task.dueDate || task.startDate || task.startReferenceDate || task.date;
            const parsedDate = rawDate ? new Date(rawDate).getTime() : Number.NaN;
            return Number.isNaN(parsedDate) ? Number.POSITIVE_INFINITY : parsedDate;
          };
          return getDueTime(a) - getDueTime(b);
        })
        .slice(0, 5)
        .map((task) => ({
          id: task.id,
          primary: formatWorkOrderNumberForDisplay(task.workOrderNumber) ?? formatRecordReference("Vehicle", task.vehicleId),
          secondary: task.assignedDriver || "Unassigned mechanic",
          status: task.status,
          href: `/maintenance-scheduling?search=${encodeURIComponent(task.workOrderNumber ?? task.title ?? "")}`,
          ctaLabel: "Open schedule",
          meta: "Due now",
        })),
    [schedules],
  );

  const summaryCards: Array<{
    label: string;
    value: string | number;
    icon: ComponentType<{ size?: number }>;
    color: string;
    path: string;
    dataSource: "fleet" | "fuel";
  }> = [
    { label: "Overdue", value: model.current.overdue, icon: AlertTriangle, color: maintenanceStatusColors.OVERDUE, path: "/work-orders?status=OVERDUE", dataSource: "fleet" },
    { label: "Due now", value: model.current.due, icon: CalendarClock, color: maintenanceStatusColors.DUE, path: "/maintenance-scheduling?status=DUE", dataSource: "fleet" },
    { label: "Due soon", value: dueSoonSummary.total, icon: CalendarClock, color: maintenanceStatusColors.UPCOMING, path: "/maintenance-scheduling?queue=due-soon", dataSource: "fleet" },
    { label: "In progress", value: model.statusBreakdown.find((item) => item.status === MaintenanceStatus.IN_PROGRESS)?.count ?? 0, icon: Wrench, color: maintenanceStatusColors.IN_PROGRESS, path: "/work-orders?status=IN_PROGRESS", dataSource: "fleet" },
    { label: "Awaiting review", value: model.current.awaitingReview, icon: Timer, color: maintenanceStatusColors.DONE, path: "/work-orders?status=DONE", dataSource: "fleet" },
    ...(canSeeOpsPanels ? [{
      label: "Fuel anomalies",
      value: snapshot?.fuel.loading
        ? "Loading..."
        : snapshot?.fuel.data
          ? model.current.openFuelAnomalies
          : "Unavailable",
      icon: Fuel,
      color: "var(--color-brand-danger)",
      path: "/fuel-management?period=all&view=anomaly-detection&status=OPEN",
      dataSource: "fuel" as const,
    }] : []),
  ];

  const loadingCards = summaryCards.length;
  const requestReviewQueues = requestReviewCounts
    ? [
        {
          key: "vehicle-requests",
          label: "Vehicle requests",
          count: {
            count: (requestReviewCounts.registration?.count ?? 0) + (requestReviewCounts.retirement?.count ?? 0),
            hasMore: Boolean(requestReviewCounts.retirement?.hasMore),
          },
          tone: "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]",
        },
        {
          key: "odometer-evidence",
          label: "Odometer evidence",
            count: {
              count: (requestReviewCounts.odometer?.count ?? 0) + (requestReviewCounts.bmsHandoffs?.odometerEvidence.count ?? 0),
              hasMore: Boolean(requestReviewCounts.odometer?.hasMore),
            },
          tone: "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]",
        },
        {
          key: "bms-handoffs",
          label: "Trip handoffs",
          count: requestReviewCounts.bmsHandoffs?.handoffs ?? null,
          tone: "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]",
        },
      ].filter((queue) => (queue.count?.count ?? 0) > 0)
    : [];
  const requestReviewTotal = requestReviewQueues.reduce((total, queue) => total + (queue.count?.count ?? 0), 0);
  const requestReviewHasMore = requestReviewQueues.some((queue) => queue.count?.hasMore);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={LayoutDashboard}
        title="DASHBOARD"
        help="dashboard"
        subtitle={isMechanic ? "Your assigned maintenance workload" : "Vehicle maintenance operations overview"}
        action={<PageHeaderRefreshButton aria-label="Refresh dashboard" refreshing={refreshing && !loading} onClick={refresh} />}
      />

      {error ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-4 text-body text-[var(--color-brand-danger)]">
          <span>{error}</span>
          <button type="button" disabled={refreshing} className="min-h-11 font-bold underline-offset-2 hover:underline disabled:opacity-50" onClick={refresh}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 text-body text-[var(--color-text-secondary)]">
        <h2 className="font-semibold text-[var(--color-text-primary)]">Work queue overview</h2>
        <p role="status">{lastUpdated ? "Fleet data updated " + formatDateTime(lastUpdated) + " (Manila)" : loading ? "Loading dashboard..." : "Fleet data unavailable"}</p>
      </div>

      <div className={`dashboard-kpi-strip grid auto-rows-fr grid-cols-2 gap-4 sm:grid-cols-3 ${canSeeOpsPanels ? "xl:grid-cols-6" : "xl:grid-cols-5"}`}>
        {loading
          ? Array.from({ length: loadingCards }).map((_, index) => (
              <div key={index} className="flex min-h-[96px] animate-pulse items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                <div className="h-12 w-12 shrink-0 rounded-full bg-[var(--color-input-bg)]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-5 w-3/4 rounded bg-[var(--color-input-bg)]" />
                  <div className="h-6 w-10 rounded bg-[var(--color-input-bg)]" />
                </div>
              </div>
            ))
          : summaryCards.map((card) => {
              const Icon = card.icon;
              return (
                <KpiCard
                  key={card.label}
                  label={card.label}
                  value={card.dataSource === "fleet" && unavailable ? "Unavailable" : card.value}
                  icon={<Icon size={20} />}
                  color={card.color}
                  size="compact"
                  onClick={() => navigate(card.path)}
                />
              );
            })}
      </div>

      {canManageVehicleRequests && snapshot?.requests.error ? <p role="alert" className="rounded-xl border border-[var(--color-border)] p-4 text-body">{snapshot.requests.error}</p> : null}
      {canManageVehicleRequests && requestsLoading ? <p role="status">Loading requests and reviews...</p> : null}
      {canManageVehicleRequests && requestReviewQueues.length > 0 && (
        <section aria-labelledby="pending-vrms-queues-title" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="pending-vrms-queues-title" className="text-group font-bold text-[var(--color-text-primary)]">Requests &amp; reviews</h2>
            <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
              {requestReviewTotal}{requestReviewHasMore ? "+" : ""} {snapshot?.requests.error ? "known pending" : "pending"}
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            {requestReviewQueues.map((queue) => (
              <Link
                key={queue.key}
                to={`/requests-reviews?queue=${queue.key}`}
                className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5 transition-colors hover:border-[var(--color-border)] hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
              >
                <span className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-body font-bold ${queue.tone}`}>
                  {queue.count?.count ?? 0}{queue.count?.hasMore ? "+" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold text-[var(--color-text-primary)]">{queue.label}</span>
                  <span className="block text-caption text-[var(--color-text-secondary)]">Waiting for action</span>
                </span>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="dashboard-work-queues-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="dashboard-work-queues-title" className="text-group font-bold text-[var(--color-text-primary)]">Work queues</h2>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">Priority maintenance, active work and items waiting for review</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          <WorkQueueCard title="Overdue" description="Past the due date" icon={AlertTriangle} color={maintenanceStatusColors.OVERDUE} count={model.current.overdue} items={model.queues.overdue} to="/work-orders?status=OVERDUE" emptyText="No overdue maintenance." loading={loading} unavailable={unavailable} />
          <WorkQueueCard title="Due now" description="Ready for maintenance" icon={CalendarClock} color={maintenanceStatusColors.DUE} count={model.current.due} items={dueQueue} to="/maintenance-scheduling?status=DUE" emptyText="Nothing is due right now." loading={loading} unavailable={unavailable} />
          <WorkQueueCard title="Due soon" description="Expected within 7 days" icon={CalendarClock} color={maintenanceStatusColors.UPCOMING} count={dueSoonSummary.total} items={dueSoonItems} to="/maintenance-scheduling?queue=due-soon" emptyText="No work is due in the next 7 days." loading={loading} unavailable={unavailable} notice={snapshot?.predictions.error} />
          <WorkQueueCard title="In progress" description="Maintenance underway" icon={Wrench} color={maintenanceStatusColors.IN_PROGRESS} count={model.statusBreakdown.find((item) => item.status === MaintenanceStatus.IN_PROGRESS)?.count ?? 0} items={model.queues.inProgress} to="/work-orders?status=IN_PROGRESS" emptyText="No maintenance is in progress." loading={loading} unavailable={unavailable} />
          <WorkQueueCard title="Awaiting review" description="Completed and ready to review" icon={Timer} color={maintenanceStatusColors.DONE} count={model.current.awaitingReview} items={model.queues.awaitingReview} to="/work-orders?status=DONE" emptyText="No work orders are waiting for review." loading={loading} unavailable={unavailable} />
          {canSeeOpsPanels ? <WorkQueueCard title="Open fuel anomalies" description="Flagged fuel entries" icon={Fuel} color="var(--color-brand-danger)" count={model.current.openFuelAnomalies} items={model.queues.openAnomalies} to="/fuel-management?period=all&view=anomaly-detection&status=OPEN" emptyText="No open fuel anomalies." loading={fuelLoading} unavailable={fuelUnavailable} notice={snapshot?.fuel.error} /> : null}
        </div>
      </section>

      <div className="grid gap-6">
        <Panel loading={loading} unavailable={unavailable} title="Maintenance status" subtitle="Current status of visible, non-cancelled work orders">
          <div className="space-y-4 p-5">
            {(() => {
              const total = model.statusBreakdown.reduce((acc, item) => acc + item.count, 0);
              return (
                <>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-caption font-medium text-[var(--color-text-secondary)]">Visible work orders</p>
                      <p className="mt-0.5 text-title font-bold tabular-nums text-[var(--color-text-primary)]">{total}</p>
                    </div>
                    <span className="pb-1 text-caption text-[var(--color-text-secondary)]">by status</span>
                  </div>
                  {total === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-input-bg)] px-4 py-8 text-center text-body text-[var(--color-text-secondary)]">
                      No work orders in the current view.
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {model.statusBreakdown.map(({ status, count }) => {
                        const pctOfTotal = Math.round((count / total) * 100);
                        const color = maintenanceStatusColors[status];
                        return (
                          <div key={status} className="rounded-xl border border-[var(--color-border)] bg-white p-3.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2">
                                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                <span className="truncate text-body font-semibold text-[var(--color-text-primary)]">{maintenanceStatusLabels[status]}</span>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <span className="font-bold text-[var(--color-text-primary)]">{count}</span>
                                <span className="ml-1.5 text-caption text-[var(--color-text-secondary)]">{pctOfTotal}%</span>
                              </div>
                            </div>
                            <ChartTooltip
                              title={maintenanceStatusLabels[status]}
                              detail={`${count} of ${total} visible work orders (${pctOfTotal}%).`}
                              indicatorColor={color}
                              className="mt-3 block h-1.5 w-full"
                            >
                              <div className="h-full w-full overflow-hidden rounded-full bg-[var(--color-input-bg)]">
                                <div
                                  aria-hidden="true"
                                  className="h-full rounded-full"
                                  style={{ width: `${pctOfTotal}%`, backgroundColor: color }}
                                />
                              </div>
                            </ChartTooltip>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </Panel>

      </div>

      <Panel
        loading={loading}
        unavailable={unavailable}
        title="Recent work orders"
        subtitle="Latest work orders by recorded date"
        action={(
          <Link to="/work-orders" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-body font-semibold text-[var(--color-brand-primary)] hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
            View all <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        )}
      >
        {loading ? (
          <div aria-label="Loading recent work orders" role="status" className="grid gap-3 p-4 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={`recent-loading-${index}`} aria-hidden="true" className="rounded-xl border border-[var(--color-border)] p-4">
                <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--color-input-bg)]" />
                <div className="mt-3 h-3 w-1/2 animate-pulse rounded bg-[var(--color-input-bg)]" />
              </div>
            ))}
          </div>
        ) : model.recentWorkOrders.length === 0 ? (
          <p className="px-4 py-8 text-center text-body text-[var(--color-text-secondary)]">No work orders found.</p>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {model.recentWorkOrders.map((item) => (
              <Link
                key={item.id}
                to={item.href}
                aria-label={`${item.primary}, ${item.secondary}, ${item.status ?? "status unavailable"}. Open work order`}
                className="group block min-w-0 rounded-xl border border-[var(--color-border)] bg-white p-4 outline-none hover:border-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[var(--color-text-primary)]">{item.primary}</p>
                    <p className="mt-1 truncate text-body text-[var(--color-text-secondary)]">{item.secondary}</p>
                  </div>
                  {item.status && (Object.values(MaintenanceStatus) as string[]).includes(item.status) ? (
                    <MaintenanceStatusBadge status={item.status as MaintenanceStatus} />
                  ) : (
                    <span className="shrink-0 text-caption text-[var(--color-text-secondary)]">{item.status ?? "—"}</span>
                  )}
                </div>
                <div className="mt-4 flex items-center gap-2 border-t border-[var(--color-divider)] pt-3 text-caption text-[var(--color-text-secondary)]">
                  <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
                  <span className="truncate">{item.meta ?? "Date unavailable"}</span>
                  <ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-[var(--color-brand-primary)]" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
