import { useCallback, useMemo, useState, type ComponentType } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  Timer,
  Truck,
  Wrench,
} from "lucide-react";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import { ChartTooltip } from "../../components/ui";
import MaintenanceStatusBadge from "../../components/ui/MaintenanceStatusBadge";
import KpiCard from "../../components/ui/KpiCard";
import DatePeriodFilter from "../../components/ui/DatePeriodFilter";
import { type VmmsDashboardData } from "../../lib/api/dashboardService";
import { useDashboardData } from "./useDashboardData";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";
import { useAuthStore } from "../../store/authStore";
import {
  MaintenanceStatus,
  maintenanceStatusLabels,
} from "../../types/maintenance";
import { canEditWorkOrderPriority, canManageSchedules, canSeeVmmsNavigationPath, isMechanicRole } from "../../lib/utils/permissions";
import { useDatePeriodDefault } from "../../lib/utils/datePeriodDefaults";
import {
  buildModel,
  formatDateTime,
  getManilaDateString,
  isDueSoonEligibleStatus,
  normalizeFilters,
  scopeSchedulesForUser,
  type AttentionItem,
  type DashboardFilters,
  type DashboardRange,
} from "./dashboardModel";

const EMPTY_DATA: VmmsDashboardData = { schedules: [], vehicles: [], garages: [] };
const DASHBOARD_PERIOD_OPTIONS = [
  { value: "all", label: "All records" },
  { value: "today", label: "Today" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Custom range" },
];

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
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{subtitle}</p> : null}
        </div>
        {!loading && !unavailable ? action : null}
      </div>
      {loading ? <p role="status" className="px-5 py-8 text-sm text-[var(--color-text-secondary)]">Loading {title.toLowerCase()}…</p>
        : unavailable ? <p role="alert" className="px-5 py-8 text-sm text-[var(--color-text-secondary)]">{notice || "This section is unavailable. Use Refresh to retry."}</p>
          : <>{notice ? <p role="alert" className="px-5 pt-4 text-sm text-[var(--color-status-error)]">{notice}</p> : null}{children}</>}
    </section>
  );
}

function QueueList({
  items,
  emptyText,
  onNavigate,
}: {
  items: AttentionItem[];
  emptyText: string;
  onNavigate: (path: string) => void;
}) {
  if (items.length === 0) {
    return <div className="px-5 py-8 text-sm text-[var(--color-text-secondary)]">{emptyText}</div>;
  }
  return (
    <ul className="divide-y divide-[var(--color-divider)]">
      {items.map((item) => (
        <li key={item.id} className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate font-semibold text-[var(--color-text-primary)]">{item.primary}</p>
              {item.status && (Object.values(MaintenanceStatus) as string[]).includes(item.status) ? (
                <MaintenanceStatusBadge status={item.status as MaintenanceStatus} />
              ) : item.status ? (
                <span className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                  {item.status}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{item.secondary}</p>
            {item.meta ? <p className="mt-1 text-xs font-medium text-[var(--color-text-secondary)]">{item.meta}</p> : null}
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:border-[var(--color-brand-primary)]"
            onClick={() => onNavigate(item.href)}
          >
            {item.ctaLabel}
          </button>
        </li>
      ))}
    </ul>
  );
}

function QueuePanelAction({ shown, total, to }: { shown: number; total: number; to: string }) {
  if (total === 0) {
    return <span className="whitespace-nowrap text-xs text-[var(--color-text-secondary)]">0 items</span>;
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
      <span className="whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
        Showing {shown} of {total}
      </span>
      <Link
        to={to}
        className="whitespace-nowrap rounded font-semibold text-sm text-[var(--color-brand-primary)] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
      >
        View all
      </Link>
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = useAuthStore((state) => state.currentUser);
  const datePeriodDefault = useDatePeriodDefault(
    `vmms-date-period:${currentUser?.id ?? currentUser?.email ?? "guest"}:dashboard`,
    DASHBOARD_PERIOD_OPTIONS.map((option) => option.value),
  );
  const isMechanic = isMechanicRole(currentUser);
  const canSeeOpsPanels = canEditWorkOrderPriority(currentUser);
  const canViewSchedulePredictions = canManageSchedules(currentUser);
  const canManageVehicleRequests = canSeeVmmsNavigationPath("/requests-reviews", currentUser);

  const scope = JSON.stringify([currentUser?.id, canSeeOpsPanels, canViewSchedulePredictions, canManageVehicleRequests]);
  const { snapshot, loading, refreshing, refresh } = useDashboardData(scope, canSeeOpsPanels, canViewSchedulePredictions, canManageVehicleRequests);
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
  const [showAllGarageWorkload, setShowAllGarageWorkload] = useState(false);
  const filters = useMemo(
    () => searchParams.has("range")
      ? normalizeFilters(searchParams.get("range"), searchParams.get("from"), searchParams.get("to"))
      : normalizeFilters(
          datePeriodDefault.savedDefault?.value ?? null,
          datePeriodDefault.savedDefault?.from ?? null,
          datePeriodDefault.savedDefault?.to ?? null,
        ),
    [datePeriodDefault.savedDefault, searchParams],
  );

  const updateFilters = useCallback(
    (next: DashboardFilters) => {
      const params = new URLSearchParams();
      params.set("range", next.range);
      if (next.range === "custom") {
        if (next.from) params.set("from", next.from);
        if (next.to) params.set("to", next.to);
      }
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  const schedules = useMemo(
    () => scopeSchedulesForUser(data.schedules, currentUser, isMechanic),
    [currentUser, data.schedules, isMechanic],
  );

  const model = useMemo(
    () =>
      buildModel({
        data,
        schedules,
        fuelAnomalies: canSeeOpsPanels ? fuelAnomalies ?? [] : [],
        filters,
      }),
    [canSeeOpsPanels, data, filters, fuelAnomalies, schedules],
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
        primary: prediction.vehicleId,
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
          primary: task.workOrderNumber ?? task.vehicleId,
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
    hint?: string;
  }> = [
    { label: "Total Vehicles", value: model.current.totalVehicles, icon: Truck, color: "#2563eb", path: "/vehicles", dataSource: "fleet", hint: "Current fleet scope" },
    { label: "Vehicles Under Maintenance", value: model.current.vehiclesUnderMaintenance, icon: Wrench, color: "#d97706", path: "/vehicles", dataSource: "fleet", hint: "Fleet status: under maintenance" },
    { label: "Open Work Orders", value: model.current.activeWorkOrders, icon: ClipboardList, color: maintenanceStatusColors.IN_PROGRESS, path: "/work-orders", dataSource: "fleet", hint: `In progress or awaiting review across ${model.current.activeWorkOrderTrucks} trucks` },
    { label: "Due Maintenance", value: model.current.due, icon: CalendarClock, color: maintenanceStatusColors.DUE, path: "/maintenance-scheduling", dataSource: "fleet", hint: "Current operational state" },
    { label: "Overdue Maintenance", value: model.current.overdue, icon: AlertTriangle, color: maintenanceStatusColors.OVERDUE, path: "/maintenance-scheduling", dataSource: "fleet", hint: "Needs immediate attention" },
    ...(canSeeOpsPanels
      ? [{
          label: "Open Fuel Anomalies",
          value: snapshot?.fuel.loading
            ? "Loading..."
            : snapshot?.fuel.data
              ? model.current.openFuelAnomalies
              : "Unavailable",
          icon: AlertTriangle,
          color: "#b91c1c",
          path: "/fuel-management?period=all&view=anomaly-detection",
          dataSource: "fuel" as const,
          hint: snapshot?.fuel.loading
            ? "Loading fuel data"
            : snapshot?.fuel.error
              ? "Fuel data unavailable or stale"
              : `${model.current.openFuelAnomalyVehicles} vehicle(s) affected`,
        }]
      : []),
    { label: "Awaiting Review", value: model.current.awaitingReview, icon: Timer, color: maintenanceStatusColors.DONE, path: "/work-orders", dataSource: "fleet", hint: "Done, pending review" },
  ];

  const loadingCards = canSeeOpsPanels ? 7 : 6;
  const requestReviewQueues = requestReviewCounts
    ? [
        {
          key: "vehicle-requests",
          label: "Vehicle requests",
          count: {
            count: (requestReviewCounts.registration?.count ?? 0) + (requestReviewCounts.retirement?.count ?? 0),
            hasMore: Boolean(requestReviewCounts.retirement?.hasMore),
          },
          tone: "bg-blue-50 text-blue-800",
        },
        {
          key: "odometer-evidence",
          label: "Odometer evidence",
            count: {
              count: (requestReviewCounts.odometer?.count ?? 0) + (requestReviewCounts.bmsHandoffs?.odometerEvidence.count ?? 0),
              hasMore: Boolean(requestReviewCounts.odometer?.hasMore),
            },
          tone: "bg-amber-50 text-amber-800",
        },
        {
          key: "bms-handoffs",
          label: "BMS handoffs",
          count: requestReviewCounts.bmsHandoffs?.handoffs ?? null,
          tone: "bg-blue-50 text-blue-800",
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
        subtitle={isMechanic ? "Your assigned maintenance workload" : "Vehicle maintenance operations overview"}
        action={<PageHeaderRefreshButton aria-label="Refresh dashboard" refreshing={refreshing && !loading} onClick={refresh} />}
      />

      {error ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" disabled={refreshing} className="min-h-11 font-bold underline-offset-2 hover:underline disabled:opacity-50" onClick={refresh}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-secondary)]">
        <h2 className="font-semibold text-[var(--color-text-primary)]">Current operations</h2>
        <p role="status">{lastUpdated ? "Fleet data updated " + formatDateTime(lastUpdated) + " (Manila)" : loading ? "Loading dashboard..." : "Fleet data unavailable"}</p>
      </div>

      <div className="dashboard-kpi-strip grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:flex xl:flex-nowrap xl:overflow-x-auto xl:pb-2">
        {loading
          ? Array.from({ length: loadingCards }).map((_, index) => (
              <div key={index} className="min-h-[124px] animate-pulse rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-3 xl:min-w-[128px] xl:flex-1">
                <div className="h-8 w-8 rounded-lg bg-[var(--color-input-bg)]" />
                <div className="mt-3 h-5 w-16 rounded bg-[var(--color-input-bg)]" />
                <div className="mt-2 h-3 w-24 rounded bg-[var(--color-input-bg)]" />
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
                  hint={card.hint}
                  size="compact"
                  onClick={() => navigate(card.path)}
                />
              );
            })}
      </div>

      <Panel title="Period activity" subtitle="Based on recorded work-order dates, not completion dates. Current operations and queues above and below are independent of this period." action={
          <div className="flex flex-wrap items-center gap-2">
            <DatePeriodFilter
              label="Activity period"
              value={filters.range}
              options={DASHBOARD_PERIOD_OPTIONS}
              onChange={(value) => {
                const next: DashboardFilters = {
                  ...filters,
                  range: value as DashboardRange,
                  ...(value !== "custom" ? { from: "", to: "" } : {}),
                };
                updateFilters(next);
                if (next.range !== "custom") {
                  datePeriodDefault.saveDefault({ value: next.range });
                } else if (next.from && next.to && next.from <= next.to) {
                  datePeriodDefault.saveDefault({ value: next.range, from: next.from, to: next.to });
                }
              }}
              customRange={{
                from: filters.from,
                to: filters.to,
                fromLabel: "From date",
                toLabel: "To date",
                onFromChange: (from) => {
                  const next = { ...filters, from };
                  updateFilters(next);
                  if (next.from && next.to && next.from <= next.to) {
                    datePeriodDefault.saveDefault({ value: next.range, from: next.from, to: next.to });
                  }
                },
                onToChange: (to) => {
                  const next = { ...filters, to };
                  updateFilters(next);
                  if (next.from && next.to && next.from <= next.to) {
                    datePeriodDefault.saveDefault({ value: next.range, from: next.from, to: next.to });
                  }
                },
              }}
            />
          </div>
      }>
        <div className="space-y-3 p-5">
          <p className="text-sm text-[var(--color-text-secondary)]">{model.period.label}</p>
          {!model.period.isValid ? <p role="alert" className="text-sm text-[var(--color-status-error)]">Choose a valid start and end date.</p> : loading || unavailable ? <p role="status">{loading ? "Loading period activity..." : "Period activity unavailable. Retry loading fleet data."}</p> : (
            <dl className="grid gap-4 sm:grid-cols-2">
              <div><dt className="text-sm text-[var(--color-text-secondary)]">Work orders recorded</dt><dd className="text-2xl font-bold tabular-nums">{model.periodActivity.workOrdersInPeriod}</dd></div>
              <div><dt className="text-sm text-[var(--color-text-secondary)]">Completed work orders recorded in this period</dt><dd className="text-2xl font-bold tabular-nums">{model.periodActivity.completedInPeriodByDate}</dd></div>
            </dl>
          )}
        </div>
      </Panel>
      {canManageVehicleRequests && snapshot?.requests.error ? <p role="alert" className="rounded-xl border border-[var(--color-border)] p-4 text-sm">{snapshot.requests.error}</p> : null}
      {canManageVehicleRequests && requestsLoading ? <p role="status">Loading requests and reviews...</p> : null}
      {canManageVehicleRequests && snapshot?.requests.data && !snapshot.requests.loading && !snapshot.requests.error && requestReviewTotal === 0 ? <p className="text-sm text-[var(--color-text-secondary)]">No open requests or reviews.</p> : null}
      {canManageVehicleRequests && requestReviewQueues.length > 0 && (
        <section aria-labelledby="pending-vrms-queues-title" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="pending-vrms-queues-title" className="text-base font-bold text-[var(--color-text-primary)]">Requests &amp; reviews</h2>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
              {requestReviewTotal}{requestReviewHasMore ? "+" : ""} {snapshot?.requests.error ? "known pending" : "pending"}
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            {requestReviewQueues.map((queue) => (
              <Link
                key={queue.key}
                to={`/requests-reviews?queue=${queue.key}`}
                className="flex min-h-14 items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5 transition-colors hover:border-[#b8c4d6] hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#070b45]"
              >
                <span className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-bold ${queue.tone}`}>
                  {queue.count?.count ?? 0}{queue.count?.hasMore ? "+" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-[var(--color-text-primary)]">{queue.label}</span>
                  <span className="block text-xs text-[var(--color-text-secondary)]">Waiting for action</span>
                </span>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel
          loading={loading} unavailable={unavailable} title="Overdue maintenance"
          subtitle="Tasks currently overdue and needing action"
          action={<QueuePanelAction shown={model.queues.overdue.length} total={model.current.overdue} to="/work-orders?status=OVERDUE" />}
        >
          <QueueList items={model.queues.overdue} emptyText="No overdue maintenance." onNavigate={navigate} />
        </Panel>
        <Panel
          loading={loading} unavailable={unavailable} title="Due now"
          subtitle="Work orders currently marked due"
          action={<QueuePanelAction shown={dueQueue.length} total={model.current.due} to="/maintenance-scheduling?status=DUE" />}
        >
          <QueueList items={dueQueue} emptyText="No work orders are currently due." onNavigate={navigate} />
        </Panel>
        <Panel
          loading={loading} unavailable={unavailable} title="Due soon (next 7 days)" notice={snapshot?.predictions.error}
          subtitle="Upcoming items with computable due/reference dates"
          action={<QueuePanelAction shown={dueSoonItems.length} total={dueSoonSummary.total} to="/maintenance-scheduling?queue=due-soon" />}
        >
          <QueueList items={dueSoonItems} emptyText="No upcoming work orders detected in the next 7 days." onNavigate={navigate} />
        </Panel>
        <Panel
          loading={loading} unavailable={unavailable} title="Awaiting review"
          subtitle="Completed by mechanic and waiting for review (DONE)"
          action={<QueuePanelAction shown={model.queues.awaitingReview.length} total={model.current.awaitingReview} to="/work-orders?status=DONE" />}
        >
          <QueueList items={model.queues.awaitingReview} emptyText="No work orders are awaiting review." onNavigate={navigate} />
        </Panel>
      </div>

      {canSeeOpsPanels ? (
        <Panel
          loading={fuelLoading} unavailable={fuelUnavailable} notice={snapshot?.fuel.error} title="Open fuel anomalies"
          subtitle="Vehicles/entries flagged for fuel review"
          action={<QueuePanelAction shown={model.queues.openAnomalies.length} total={model.current.openFuelAnomalies} to="/fuel-management?period=all&view=anomaly-detection&status=OPEN" />}
        >
          <QueueList items={model.queues.openAnomalies} emptyText="No open fuel anomalies." onNavigate={navigate} />
        </Panel>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel loading={loading} unavailable={unavailable} title="Maintenance status breakdown" subtitle="Current status of visible, non-cancelled work orders. The date filter applies to period activity, not this status snapshot.">
          <div className="space-y-4 p-5">
            {(() => {
              const total = model.statusBreakdown.reduce((acc, item) => acc + item.count, 0);
              const maxCount = Math.max(1, ...model.statusBreakdown.map((item) => item.count));
              return (
                <>
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--color-text-secondary)]">
                    <span>Work orders by status</span>
                    <span className="font-bold text-[var(--color-text-primary)]">{total} total</span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)]">Percentages show each status&apos;s share of the total; bar lengths compare counts to the largest status.</p>
                  {total === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-input-bg)] px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">
                      No work orders in the current view.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {model.statusBreakdown.map(({ status, count }) => {
                        const pctOfTotal = Math.round((count / total) * 100);
                        const barPct = (count / maxCount) * 100;
                        const color = maintenanceStatusColors[status];
                        return (
                          <div key={status} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
                                <span className="truncate font-semibold text-[var(--color-text-primary)]">
                                  {maintenanceStatusLabels[status]}
                                </span>
                              </div>
                              <div className="shrink-0 text-right">
                                <span className="font-bold text-[var(--color-text-primary)]">{count}</span>
                                <span className="ml-1.5 text-xs text-[var(--color-text-secondary)]">({pctOfTotal}%)</span>
                              </div>
                            </div>
                            <ChartTooltip
                              title={maintenanceStatusLabels[status]}
                              detail={`${count} of ${total} non-cancelled visible work orders (${pctOfTotal}%). Bar length is relative to the largest status count (${maxCount}).`}
                              className="block h-3 w-full"
                            >
                              <div className="h-full w-full overflow-hidden rounded-full bg-[var(--color-input-bg)]">
                                <div
                                  aria-hidden="true"
                                  className="h-full rounded-full transition-all duration-300"
                                  style={{ width: `${barPct}%`, backgroundColor: color }}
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

        <Panel
          loading={loading} unavailable={unavailable} title="Garage workload"
          subtitle="Work orders in progress or awaiting review by garage"
          action={(
            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className="whitespace-nowrap text-xs text-[var(--color-text-secondary)]">
                Showing {Math.min(showAllGarageWorkload ? model.garageWorkload.length : 6, model.garageWorkload.length)} of {model.garageWorkload.length} groups
              </span>
              {model.garageWorkload.length > 6 ? (
                <button
                  type="button"
                  aria-expanded={showAllGarageWorkload}
                  aria-controls="dashboard-garage-workload-list"
                  onClick={() => setShowAllGarageWorkload((current) => !current)}
                  className="whitespace-nowrap rounded font-semibold text-sm text-[var(--color-brand-primary)] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
                >
                  {showAllGarageWorkload ? "Show top 6" : "View all"}
                </button>
              ) : null}
            </div>
          )}
        >
          {model.garageWorkload.length === 0 ? (
            <div className="px-5 py-8 text-sm text-[var(--color-text-secondary)]">No active garage workload.</div>
          ) : (
            <div id="dashboard-garage-workload-list" className="divide-y divide-[var(--color-divider)]">
              {(showAllGarageWorkload ? model.garageWorkload : model.garageWorkload.slice(0, 6)).map((item) => (
                <div key={item.id} className="flex items-center justify-between px-5 py-4">
                  <span className="font-medium text-[var(--color-text-primary)]">{item.name}</span>
                  <span className="inline-flex min-w-10 items-center justify-center rounded-full bg-[var(--color-input-bg)] px-2.5 py-1 text-sm font-bold text-[var(--color-text-primary)]">
                    {item.active}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel loading={loading} unavailable={unavailable} title="Recent work orders" subtitle="Latest visible work orders by recorded date">
        <div className="divide-y divide-[var(--color-divider)] sm:hidden">
          {loading ? Array.from({ length: 4 }, (_, index) => (
            <div key={`recent-loading-${index}`} aria-hidden="true" className="space-y-2 px-4 py-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--color-input-bg)]" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--color-input-bg)]" />
            </div>
          )) : model.recentWorkOrders.map((item) => (
            <article key={item.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 break-words font-bold text-[var(--color-text-primary)]">{item.primary}</p>
                {item.status && (Object.values(MaintenanceStatus) as string[]).includes(item.status) ? (
                  <MaintenanceStatusBadge status={item.status as MaintenanceStatus} />
                ) : (
                  <span className="shrink-0 text-sm text-[var(--color-text-secondary)]">{item.status ?? "—"}</span>
                )}
              </div>
              <p className="mt-1 break-words text-sm text-[var(--color-text-primary)]">{item.secondary}</p>
              <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Recorded {item.meta ?? "—"}</p>
            </article>
          ))}
          {!loading && model.recentWorkOrders.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">No work orders found.</p>
          ) : null}
        </div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="bg-[#070b45] text-xs uppercase text-white">
              <tr>
                {["Work Order", "Vehicle / Assignee", "Recorded Date", "Status"].map((heading) => (
                  <th key={heading} className="px-3 py-2">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-divider)]">
              {!loading && model.recentWorkOrders.length === 0 ? <tr><td colSpan={4} className="px-4 py-8 text-center text-[var(--color-text-secondary)]">No work orders found.</td></tr> : null}
              {loading ? Array.from({ length: 5 }, (_, index) => (
                <tr key={`recent-loading-${index}`} aria-hidden="true">
                  {Array.from({ length: 4 }, (_, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-3"><span className="block h-4 animate-pulse rounded bg-[var(--color-input-bg)]" /></td>
                  ))}
                </tr>
              )) : model.recentWorkOrders.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--color-input-bg)]">
                  <td className="px-3 py-2 font-bold text-[var(--color-text-primary)]">{item.primary}</td>
                  <td className="px-3 py-2 text-[var(--color-text-primary)]">{item.secondary}</td>
                  <td className="px-3 py-2 text-[var(--color-text-secondary)]">{item.meta ?? "—"}</td>
                  <td className="px-3 py-2">
                    {item.status && (Object.values(MaintenanceStatus) as string[]).includes(item.status) ? (
                      <MaintenanceStatusBadge status={item.status as MaintenanceStatus} />
                    ) : (
                      item.status ?? "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
