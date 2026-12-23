import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BrainCircuit,
  Search,
  TrendingUp,
  AlertTriangle,
  ShieldCheck,
  Activity,
  Sparkles,
  RefreshCw,
  FileText,
  AlertOctagon,
  Car,
  Clock,
  ChevronDown,
  Layers,
  Wrench,
  CheckCircle2,
} from "lucide-react";
import PageHeader, { PageHeaderRefreshButton } from "../../components/PageHeader/PageHeader";
import { Card, Button, Badge, ChartTooltip, ExportButton, KpiCard } from "../../components/ui";
import { FilterDropdown, SearchInput } from "../../components/ui/StandardTable";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { standaloneColorTokenStyles, standaloneTypographyStyles } from "../../lib/utils/standaloneTypography";
import {
  getAnalyticsDataHealth,
  getAnalyticsOverview,
  getAnalyticsVehicles,
  getAnalyticsAlerts,
  getAnalyticsInsights,
  getAnalyticsInsightJobStatus,
  retryAnalyticsInsightGeneration,
  getAnalyticsReport,
  searchMaintenanceSchedules,
  type AnalyticsOverviewResponse,
  type AnalyticsDataHealthResponse,
  type AnalyticsInsightMetric,
  type AnalyticsVehicleResponse,
  type AnalyticsAlertResponse,
  type AnalyticsInsightsResponse,
  type AnalyticsInsightJobStatus,
  type AnalyticsReportResponse,
  type ScheduleSearchResult,
} from "../../lib/api/analyticsService";
import {
  getMaintenanceSchedules,
  getMaintenancePredictions,
  getVrmsRepeatRepairAlerts,
  getVehicles,
  type VrmsRepeatRepairAlert,
} from "../../lib/api/vmmsApi";
import {
  getEffectiveMaintenanceStatus,
  getMaintenanceStatusCounts,
  maintenanceStatusCountOrder,
  type MaintenanceStatusCounts,
} from "../../lib/utils/maintenanceStatusCounts";
import { useAuthStore } from "../../store/authStore";
import { showUiNotice } from "../../lib/utils/uiNotice";
import { formatRecordReference } from "../../lib/utils/displayReference";
import { formatWorkOrderNumberForDisplay } from "../../lib/utils/workOrderNumber";
import { canEditWorkOrderPriority, canManageSchedules } from "../../lib/utils/permissions";
import { maintenanceStatusColors } from "../../lib/utils/maintenanceStatusPresentation";
import {
  MaintenanceStatus,
  maintenanceStatusLabels,
  type MaintenancePrediction,
} from "../../types/maintenance";

const ANALYTICS_REQUEST_TIMEOUT_MS = 30_000;
const UNAVAILABLE_DATA_HEALTH: AnalyticsDataHealthResponse = {
  state: "unavailable",
  reason: "data_health_request_failed",
  generatedAt: null,
  sourceMaxUpdatedAt: null,
  ageSeconds: null,
  maxAgeMinutes: 0,
  sourceCoverage: {
    state: "unavailable",
    vehicles: { source: null, mart: null },
    schedules: { source: null, mart: null },
    statusesMatch: null,
    maintenanceCostMatches: null,
  },
  semanticIndex: {
    state: "unavailable",
    searchMode: "keyword_fallback",
    eligibleRecords: null,
    indexedRecords: null,
    coveragePercentage: null,
    unmatchedRecords: null,
  },
};

const formatValue = (value: unknown) => {
  if (typeof value === "number") {
    return value.toLocaleString();
  }
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  return String(value);
};

const formatDate = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
};

const formatDateTime = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
};

function formatManilaDate(value: string): string {
  const date = new Date(`${value}T00:00:00+08:00`);
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
  }).format(date);
}

function getDaysUntilDate(value: string): number {
  const dueDate = new Date(value);
  const today = new Date();
  dueDate.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  return Math.max(
    0,
    Math.ceil((dueDate.getTime() - today.getTime()) / 86_400_000),
  );
}

function formatAge(seconds: number | null): string {
  if (seconds === null) return "Unavailable";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function formatInsightMetric(metric: AnalyticsInsightMetric): string {
  if (metric.unit === "currency") {
    return `₱${metric.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }
  if (metric.unit === "percent") return `${metric.value}%`;
  return `${metric.value.toLocaleString()}${metric.unit ? ` ${metric.unit}` : ""}`;
}

/** Inline bold: **text** → <strong>text</strong> */
function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={i} className="font-semibold text-[var(--color-text-primary)]">{part.slice(2, -2)}</strong>
      : part
  );
}

type AiBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; items: string[] }
  | { kind: "numbered"; items: string[] };

function parseAiSummary(raw: string): AiBlock[] {
  // Normalise line endings and strip markdown heading hashes
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/\$/g, "₱")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();

  const lines = text.split("\n");
  const blocks: AiBlock[] = [];

  let bulletAccum: string[] = [];
  let numberedAccum: string[] = [];

  const flushBullet = () => {
    if (bulletAccum.length) { blocks.push({ kind: "bullet", items: [...bulletAccum] }); bulletAccum = []; }
  };
  const flushNumbered = () => {
    if (numberedAccum.length) { blocks.push({ kind: "numbered", items: [...numberedAccum] }); numberedAccum = []; }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue; // treat blank lines as visual breaks only

    // Numbered list item: "1. …" or "1) …"
    const numberedMatch = line.match(/^\d+[).]\s+(.+)/);
    if (numberedMatch) {
      flushBullet();
      numberedAccum.push(numberedMatch[1]);
      continue;
    }

    // Bullet list item: "- …" or "* …" or "• …"
    const bulletMatch = line.match(/^[-*•]\s+(.+)/);
    if (bulletMatch) {
      flushNumbered();
      bulletAccum.push(bulletMatch[1]);
      continue;
    }

    // Anything else — flush lists first
    flushBullet();
    flushNumbered();

    // Detect inline section heading patterns: ends with ":" and is short, or is ALL-CAPS short phrase
    const isHeading =
      (line.endsWith(":") && line.length < 80 && !line.includes(".")) ||
      /^[A-Z][A-Z\s\d&/–-]{4,}$/.test(line);

    if (isHeading) {
      blocks.push({ kind: "heading", text: line.replace(/:$/, "") });
    } else {
      blocks.push({ kind: "paragraph", text: line });
    }
  }

  flushBullet();
  flushNumbered();

  return blocks;
}

function renderAiSummary(summary?: string) {
  if (!summary?.trim()) {
    return (
      <p className="text-body text-[var(--color-text-secondary)]">
        No saved AI insight is available for this data revision. Provider
        generation is separate from analytics and does not run on page refresh.
      </p>
    );
  }

  const blocks = parseAiSummary(summary);

  return (
    <div className="space-y-3">
      {blocks.map((block, i) => {
        if (block.kind === "heading") {
          return (
            <p key={i} className={`${i > 0 ? "pt-2" : ""} text-caption font-bold text-[var(--color-brand-primary)]`}>
              {block.text}
            </p>
          );
        }

        if (block.kind === "numbered") {
          return (
            <ol key={i} className="space-y-1.5 pl-4 text-body leading-relaxed text-[var(--color-text-secondary)]" style={{ listStyleType: "decimal" }}>
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ol>
          );
        }

        if (block.kind === "bullet") {
          return (
            <ul key={i} className="space-y-1.5 pl-4 text-body leading-relaxed text-[var(--color-text-secondary)]" style={{ listStyleType: "disc" }}>
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }

        // paragraph
        return (
          <p key={i} className="text-body leading-relaxed text-[var(--color-text-secondary)]">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}

function MetricTile({ label, value, hint, icon: Icon }: { label: string; value: string; hint: string; icon: typeof Activity }) {
  return (
    <KpiCard
      label={label}
      value={value}
      hint={hint}
      icon={<Icon className="h-5 w-5" />}
      color="var(--color-brand-primary)"
      iconBackgroundColor="var(--color-info-bg)"
    />
  );
}

function StatusBars({ items }: { items: Array<{ status: string; label?: string; percentage?: number; scheduleCount?: number }> }) {
  const normalizedItems = items.map((item) => ({
    status: String(item.status ?? "Unknown"),
    label: item.label ?? String(item.status ?? "Unknown"),
    percentage: Number(item.percentage ?? 0),
    scheduleCount: Number(item.scheduleCount ?? 0),
  }));

  const totalCount = normalizedItems.reduce((sum, item) => sum + (item.scheduleCount || 0), 0);

  const itemsWithPct = normalizedItems.map((item) => {
    const sharePercentage = totalCount > 0 ? (item.scheduleCount / totalCount) * 100 : item.percentage;
    return {
      ...item,
      sharePercentage: Math.min(100, Math.max(0, sharePercentage)),
      displayPercentage: Math.round(Math.min(100, Math.max(0, sharePercentage))),
    };
  });

  const getStatusConfig = (status: string) => {
    const key = status.toUpperCase();
    const color = maintenanceStatusColors[key as MaintenanceStatus] ?? maintenanceStatusColors[MaintenanceStatus.CANCELLED];
    if (key === "PENDING") {
      return {
        color: "var(--color-text-secondary)",
        text: "text-[var(--color-text-secondary)]",
        lightBg: "bg-[var(--color-page-bg)] border-[var(--color-border)]",
        icon: Layers,
      };
    }
    if (key === "DUE") {
      return {
        color,
        text: "text-[var(--color-brand-warning)]",
        lightBg: "bg-[var(--color-warning-bg)] border-[var(--color-brand-warning)]",
        icon: Clock,
      };
    }
    if (key === "COMPLETED") {
      return {
        color,
        text: "text-[var(--color-brand-success)]",
        lightBg: "bg-[var(--color-success-bg)] border-[var(--color-brand-success)]",
        icon: CheckCircle2,
      };
    }
    if (key === "OVERDUE") {
      return {
        color,
        text: "text-[var(--color-brand-danger)]",
        lightBg: "bg-[var(--color-error-bg)] border-[var(--color-brand-danger)]",
        icon: AlertTriangle,
      };
    }
    if (key === "IN_PROGRESS" || key === "IN PROGRESS" || key === "DONE") {
      return {
        color,
        text: "text-[var(--color-brand-primary)]",
        lightBg: "bg-[var(--color-info-bg)] border-[var(--color-brand-primary)]",
        icon: Clock,
      };
    }
    return {
      color,
      text: "text-[var(--color-text-secondary)]",
      lightBg: "bg-[var(--color-page-bg)] border-[var(--color-border)]",
      icon: Layers,
    };
  };

  return (
    <div className="space-y-4">
      {/* Total schedules summary header */}
      <div className="flex items-center justify-between text-caption font-semibold text-[var(--color-text-secondary)]">
        <span>Non-cancelled schedules</span>
        <span className="font-bold text-[var(--color-text-primary)]">{totalCount} total schedules</span>
      </div>

      {/* Multi-Segment Stacked Proportion Distribution Bar */}
      <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-input-bg)] p-0.5">
        {totalCount > 0 ? (
          itemsWithPct.map((item) => {
            if (item.displayPercentage === 0) return null;
            const config = getStatusConfig(item.status);
            return (
              <ChartTooltip
                key={item.status}
                title={item.label}
                detail={`${item.scheduleCount} schedules (${item.sharePercentage.toFixed(1)}% of ${totalCount} non-cancelled schedules).`}
                indicatorColor={config.color}
                className="h-full shrink-0 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                style={{ width: `${item.sharePercentage}%`, backgroundColor: config.color }}
              />
            );
          })
        ) : (
          <div className="h-full w-full rounded-full bg-[var(--color-border)] opacity-30" />
        )}
      </div>

      {/* Categorical Details Breakdown Grid */}
      <div className="grid gap-2.5 sm:grid-cols-2">
        {itemsWithPct.map((item) => {
          const config = getStatusConfig(item.status);
          const Icon = config.icon;

          return (
            <ChartTooltip
              key={item.status}
              title={item.label}
              detail={`${item.scheduleCount} schedules (${item.sharePercentage.toFixed(1)}% of ${totalCount} non-cancelled schedules).`}
              indicatorColor={config.color}
              className={`flex items-center justify-between rounded-xl border p-3 ${config.lightBg}`}
            >
              <div className="flex items-center gap-2.5">
                <div className={`flex h-7 w-7 items-center justify-center rounded-lg bg-white/60 dark:bg-black/20 ${config.text}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-caption font-bold text-[var(--color-text-primary)]">{item.label}</p>
                  <p className="text-caption text-[var(--color-text-secondary)]">{item.scheduleCount} schedules</p>
                </div>
              </div>
              <div className="text-right">
                <span className={`inline-flex h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold ${config.text}`}>
                  {item.displayPercentage}%
                </span>
                <p className="mt-0.5 text-caption font-medium text-[var(--color-text-secondary)]">fleet share</p>
              </div>
            </ChartTooltip>
          );
        })}
      </div>
    </div>
  );
}

function TrendBars({ items }: { items: Array<{ monthKey: string; scheduledCount?: number; completedCount?: number; activeCount?: number; overdueCount?: number }> }) {
  const normalizedItems = items.map((item) => ({
    monthKey: String(item.monthKey ?? "Unknown"),
    scheduledCount: Number(item.scheduledCount ?? 0),
    completedCount: Number(item.completedCount ?? 0),
    activeCount: Number(item.activeCount ?? 0),
    overdueCount: Number(item.overdueCount ?? 0),
  }));

  const maxVal = Math.max(
    1,
    ...normalizedItems.flatMap((item) => [item.scheduledCount, item.completedCount])
  );

  return (
    <div className="mt-4 flex items-end gap-3 overflow-x-auto pb-2">
      {normalizedItems.map((item) => {
        const scheduled = item.scheduledCount;
        const completed = item.completedCount;
        const scheduledHeight = scheduled > 0 ? Math.max(12, Math.round((scheduled / maxVal) * 100)) : 4;
        const completedHeight = completed > 0 ? Math.max(12, Math.round((completed / maxVal) * 100)) : 4;

        return (
          <div key={item.monthKey} className="min-w-[75px] flex-1 text-center">
            <div className="flex h-32 items-end justify-center gap-1.5 rounded-xl border border-[var(--color-border)]/50 bg-[var(--color-input-bg)] p-2">
              <ChartTooltip
                title={`Scheduled in ${item.monthKey}`}
                detail={`${scheduled} scheduled · ${completed} completed · ${item.activeCount} in progress · ${item.overdueCount} overdue`}
                indicatorColor="var(--color-brand-primary)"
                className="group relative flex h-full w-full flex-col items-center justify-end"
              >
                <span className="mb-1 text-caption font-bold text-[var(--color-brand-primary)] transition-opacity group-hover:opacity-100 sm:opacity-80">
                  {scheduled}
                </span>
                <div
                  aria-hidden="true"
                  className="w-full rounded-t-md bg-[var(--color-brand-primary)] transition-all duration-300 hover:brightness-110"
                  style={{ height: `${scheduledHeight}%` }}
                />
              </ChartTooltip>

              <ChartTooltip
                title={`Completed in ${item.monthKey}`}
                detail={`${completed} completed · ${scheduled} scheduled · ${item.activeCount} in progress · ${item.overdueCount} overdue`}
                indicatorColor="var(--color-brand-success)"
                className="group relative flex h-full w-full flex-col items-center justify-end"
              >
                <span className="mb-1 text-caption font-bold text-[var(--color-brand-success)] transition-opacity group-hover:opacity-100 sm:opacity-80">
                  {completed}
                </span>
                <div
                  aria-hidden="true"
                  className="w-full rounded-t-md bg-[var(--color-brand-success)] transition-all duration-300 hover:brightness-110"
                  style={{ height: `${completedHeight}%` }}
                />
              </ChartTooltip>
            </div>
            <p className="mt-2 text-caption font-semibold text-[var(--color-text-secondary)]">
              {item.monthKey.slice(5)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export default function AIAnalyticsPage({ initialTab = "overview" }: { initialTab?: "overview" | "vehicles" | "alerts" | "report" }) {
  const currentUser = useAuthStore((state) => state.currentUser);
  const isAdmin = currentUser?.role === "ADMIN";
  const canRetryInsights = canEditWorkOrderPriority(currentUser);
  const canViewRepeatRepairAlerts = canEditWorkOrderPriority(currentUser);
  const canViewSchedulePredictions = canManageSchedules(currentUser);
  const [activeTab, setActiveTab] = useState<"overview" | "vehicles" | "alerts" | "report">(initialTab);
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [vehicles, setVehicles] = useState<AnalyticsVehicleResponse | null>(null);
  const [alerts, setAlerts] = useState<AnalyticsAlertResponse | null>(null);
  const [schedulePredictions, setSchedulePredictions] = useState<
    MaintenancePrediction[] | null
  >(null);
  const [schedulePredictionsError, setSchedulePredictionsError] = useState<
    string | null
  >(null);
  const [aiInsights, setAiInsights] = useState<AnalyticsInsightsResponse | null>(null);
  const [aiInsightsError, setAiInsightsError] = useState<string | null>(null);
  const [aiInsightStatus, setAiInsightStatus] =
    useState<AnalyticsInsightJobStatus | null>(null);
  const [aiInsightStatusError, setAiInsightStatusError] =
    useState<string | null>(null);
  const [dataHealth, setDataHealth] = useState<AnalyticsDataHealthResponse | null>(null);
  const [dataHealthRequestFailed, setDataHealthRequestFailed] = useState(false);
  const [fullReport, setFullReport] = useState<AnalyticsReportResponse | null>(null);
  const [fullReportLoading, setFullReportLoading] = useState(false);
  const [fullReportError, setFullReportError] = useState<string | null>(null);
  const [liveScheduleStatusCounts, setLiveScheduleStatusCounts] = useState<MaintenanceStatusCounts | null>(null);
  const [liveVehicleStatusCounts, setLiveVehicleStatusCounts] = useState<Map<string, MaintenanceStatusCounts> | null>(null);
  const [liveScheduleIdsWithDueDates, setLiveScheduleIdsWithDueDates] = useState<Set<string>>(() => new Set());
  const [workOrderNumbers, setWorkOrderNumbers] = useState<Record<string, string>>({});
  const [vrmsRepeatRepairAlerts, setVrmsRepeatRepairAlerts] = useState<
    VrmsRepeatRepairAlert[]
  >([]);
  const [repeatRepairCursor, setRepeatRepairCursor] = useState<string | null>(
    null,
  );
  const [repeatRepairError, setRepeatRepairError] = useState<string | null>(
    null,
  );
  const [loadingMoreRepeatRepairs, setLoadingMoreRepeatRepairs] =
    useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ScheduleSearchResult[]>([]);
  const [isReportExportMenuOpen, setIsReportExportMenuOpen] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshingInsights, setRefreshingInsights] = useState(false);
  const [retryingInsights, setRetryingInsights] = useState(false);
  const [vehicleRiskFilter, setVehicleRiskFilter] = useState<"ALL" | "HIGH" | "MEDIUM" | "LOW">("ALL");
  const [showVehicleRiskFilters, setShowVehicleRiskFilters] = useState(false);
  const [vehicleSearch, setVehicleSearch] = useState("");
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<"ALL" | "HIGH" | "MEDIUM" | "LOW">("ALL");
  const [alertTypeFilter, setAlertTypeFilter] = useState("ALL");
  const [showAlertFilters, setShowAlertFilters] = useState(false);

  const initialLoadStarted = useRef(false);
  const coreFetchInFlight = useRef<Promise<() => void> | null>(null);
  const optionalRequestsInFlight = useRef(new Set<string>());
  const lastReportRequestKey = useRef<number | null>(null);
  const reportRequestId = useRef(0);
  const [reportReloadKey, setReportReloadKey] = useState(0);
  const fetchOptionalData = useCallback((background: boolean) => {
    const launch = <T,>(
      key: string,
      load: () => Promise<T>,
      onSuccess: (value: T) => void,
      onError: (error: unknown) => void,
    ) => {
      if (optionalRequestsInFlight.current.has(key)) return;
      optionalRequestsInFlight.current.add(key);
      void load()
        .then(onSuccess)
        .catch(onError)
        .finally(() => optionalRequestsInFlight.current.delete(key));
    };

    launch(
      "ai-insights",
      getAnalyticsInsights,
      (value) => {
        setAiInsights(value);
        setAiInsightsError(null);
      },
      (err) => {
        if (!background) {
          setAiInsightsError(
            err instanceof Error ? err.message : "AI insights are unavailable.",
          );
        }
      },
    );
    launch(
      "ai-insight-status",
      getAnalyticsInsightJobStatus,
      (value) => {
        setAiInsightStatus(value);
        setAiInsightStatusError(null);
      },
      (err) => {
        if (!background) {
          setAiInsightStatusError(
            err instanceof Error
              ? err.message
              : "AI report status is unavailable.",
          );
        }
      },
    );
    launch(
      "data-health",
      getAnalyticsDataHealth,
      (value) => {
        setDataHealth(value);
        setDataHealthRequestFailed(false);
      },
      () => {
        setDataHealth((current) => current ?? UNAVAILABLE_DATA_HEALTH);
        setDataHealthRequestFailed(true);
      },
    );

    if (canViewSchedulePredictions) {
      launch(
        "schedule-predictions",
        getMaintenancePredictions,
        (value) => {
          setSchedulePredictions(value);
          setSchedulePredictionsError(null);
        },
        (err) => {
          if (!background) {
            setSchedulePredictionsError(
              err instanceof Error
                ? err.message
                : "Could not load projected maintenance dates.",
            );
          }
        },
      );
    }

    if (canViewRepeatRepairAlerts) {
      launch(
        "repeat-repair-alerts",
        async () => {
          const page = await getVrmsRepeatRepairAlerts();
          while (page.nextCursor && page.items.length < vrmsRepeatRepairAlerts.length) {
            const next = await getVrmsRepeatRepairAlerts(page.nextCursor);
            page.items.push(...next.items);
            page.nextCursor = next.nextCursor;
          }
          return page;
        },
        (page) => {
          setVrmsRepeatRepairAlerts(page.items);
          setRepeatRepairCursor(page.nextCursor);
          setRepeatRepairError(null);
        },
        (err) => {
          setRepeatRepairError(
            err instanceof Error
              ? err.message
              : "Could not load VRMS repeated-repair alerts.",
          );
        },
      );
    }
  }, [canViewRepeatRepairAlerts, canViewSchedulePredictions, vrmsRepeatRepairAlerts.length]);

  const fetchData = useCallback((background = false) => {
    if (coreFetchInFlight.current) return coreFetchInFlight.current;

    const request = (async () => {
      const controller = new AbortController();
      const pendingRequests = new Set([
        "/analytics/overview",
        "/analytics/vehicles",
        "/analytics/alerts",
        "/maintenance-schedules",
        "/vehicles",
      ]);
      const trackRequest = <T,>(path: string, promise: Promise<T>) =>
        promise.finally(() => pendingRequests.delete(path));
      const timeout = window.setTimeout(() => {
        console.warn(
          `[AIAnalytics] Analytics request timed out after ${ANALYTICS_REQUEST_TIMEOUT_MS / 1000}s; still pending: ${Array.from(pendingRequests).join(", ")}`,
        );
        controller.abort(new DOMException("Analytics request timed out", "TimeoutError"));
      }, ANALYTICS_REQUEST_TIMEOUT_MS);
      try {
        const [overviewData, vehicleData, alertsData, schedules, scheduleStatusVehicles] = await Promise.all([
          trackRequest("/analytics/overview", getAnalyticsOverview(controller.signal)),
          trackRequest("/analytics/vehicles", getAnalyticsVehicles(controller.signal)),
          trackRequest("/analytics/alerts", getAnalyticsAlerts(controller.signal)),
          trackRequest("/maintenance-schedules", getMaintenanceSchedules({ signal: controller.signal })),
          trackRequest("/vehicles", getVehicles(false, controller.signal)),
        ]);
        return () => {
          const scheduleOdometers = new Map<string, number | undefined>();
          for (const vehicle of scheduleStatusVehicles) {
            scheduleOdometers.set(vehicle.value, vehicle.odometer);
            if (vehicle.id) scheduleOdometers.set(vehicle.id, vehicle.odometer);
            if (vehicle.plateNumber) scheduleOdometers.set(vehicle.plateNumber, vehicle.odometer);
          }
          const vehicleByIdentifier = new Map<string, (typeof scheduleStatusVehicles)[number]>();
          const normalizeVehicleIdentifier = (value: string | number | null | undefined) =>
            String(value ?? "").trim().toUpperCase();
          for (const vehicle of scheduleStatusVehicles) {
            for (const identifier of [vehicle.value, vehicle.id, vehicle.plateNumber]) {
              if (identifier) vehicleByIdentifier.set(normalizeVehicleIdentifier(identifier), vehicle);
            }
          }
          setLiveScheduleStatusCounts(getMaintenanceStatusCounts(
            schedules,
            (schedule) => scheduleOdometers.get(schedule.vehicleId),
          ));
          setLiveScheduleIdsWithDueDates(new Set(
            schedules
              .filter((schedule) => {
                const dueDate = schedule.targetDueDate ?? schedule.dueDate;
                return Boolean(dueDate && Number.isFinite(Date.parse(dueDate)));
              })
              .map((schedule) => String(schedule.id)),
          ));
          const statusCountsByVehicle = new Map<string, MaintenanceStatusCounts>();
          for (const schedule of schedules) {
            const status = getEffectiveMaintenanceStatus(schedule, scheduleOdometers.get(schedule.vehicleId));
            const vehicle = vehicleByIdentifier.get(normalizeVehicleIdentifier(schedule.vehicleId));
            const identifiers = new Set([
              schedule.vehicleId,
              vehicle?.id,
              vehicle?.value,
              vehicle?.plateNumber,
            ].map(normalizeVehicleIdentifier).filter(Boolean));
            for (const identifier of identifiers) {
              const normalizedIdentifier = normalizeVehicleIdentifier(identifier);
              const counts = statusCountsByVehicle.get(normalizedIdentifier) ?? (
                Object.fromEntries(
                  Object.values(MaintenanceStatus).map((value) => [value, 0]),
                ) as MaintenanceStatusCounts
              );
              counts[status] += 1;
              statusCountsByVehicle.set(normalizedIdentifier, counts);
            }
          }
          setLiveVehicleStatusCounts(statusCountsByVehicle);
          setWorkOrderNumbers(Object.fromEntries(
            schedules.flatMap((schedule) => schedule.workOrderNumber
              ? [[schedule.id, schedule.workOrderNumber]]
              : []),
          ));
          setOverview(overviewData);
          setVehicles(vehicleData);
          setAlerts(alertsData);
          fetchOptionalData(background);
          setHasLoaded(true);
        };
      } catch (err: unknown) {
        if (controller.signal.aborted) {
          throw controller.signal.reason ?? err;
        }
        throw err;
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    coreFetchInFlight.current = request;
    void request.then(
      () => {
        if (coreFetchInFlight.current === request) coreFetchInFlight.current = null;
      },
      () => {
        if (coreFetchInFlight.current === request) coreFetchInFlight.current = null;
      },
    );
    return request;
  }, [fetchOptionalData]);

  const loadData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const commit = await fetchData();
      commit();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        console.warn("[AIAnalytics] Analytics requests were aborted", err);
      } else if (err instanceof DOMException && err.name === "TimeoutError") {
        console.warn("[AIAnalytics] Analytics request timed out", err);
      } else {
        console.error("[AIAnalytics] Failed to load analytics data", err);
      }
      if (showLoading) {
        setError(
          (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError"))
            ? "Analytics took too long to respond. Try refreshing again."
            : "Analytics is temporarily unavailable. Please try again shortly.",
        );
      }
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [fetchData]);

  usePageRefresh(() => fetchData(true), {
    ready: hasLoaded && !loading && !error,
    paused: refreshingInsights || loadingMoreRepeatRepairs,
    pageKey: `${canViewSchedulePredictions}:${canViewRepeatRepairAlerts}`,
  });

  useEffect(() => {
    if (
      aiInsightStatus?.state !== "queued" &&
      aiInsightStatus?.state !== "generating"
    ) {
      return;
    }

    let cancelled = false;
    let requestInFlight = false;
    const pollStatus = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const status = await getAnalyticsInsightJobStatus();
        if (cancelled) return;
        setAiInsightStatus(status);
        setAiInsightStatusError(null);
        if (status.state === "current" || status.hasCurrentInsight) {
          const savedInsight = await getAnalyticsInsights();
          if (cancelled) return;
          setAiInsights(savedInsight);
          setAiInsightsError(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setAiInsightStatusError(
            err instanceof Error ? err.message : "AI report status is unavailable.",
          );
        }
      } finally {
        requestInFlight = false;
      }
    };

    const interval = window.setInterval(() => {
      void pollStatus();
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [aiInsightStatus?.state]);

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!hasLoaded || activeTab !== "report") return;
    if (lastReportRequestKey.current === reportReloadKey) return;

    lastReportRequestKey.current = reportReloadKey;
    const requestId = ++reportRequestId.current;
    setFullReportLoading(true);
    setFullReportError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), ANALYTICS_REQUEST_TIMEOUT_MS);
    void getAnalyticsReport(controller.signal)
      .then((report) => {
        if (requestId === reportRequestId.current) setFullReport(report);
      })
      .catch((err: unknown) => {
        if (requestId === reportRequestId.current) {
          setFullReportError(
            controller.signal.aborted
              ? "Report took too long to respond. Try refreshing again."
              : err instanceof Error
              ? err.message
              : "Could not load the operational report.",
          );
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (requestId === reportRequestId.current) setFullReportLoading(false);
      });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      if (reportRequestId.current === requestId) reportRequestId.current += 1;
    };
  }, [activeTab, hasLoaded, reportReloadKey]);

  const loadMoreRepeatRepairAlerts = async () => {
    if (!repeatRepairCursor || loadingMoreRepeatRepairs) return;
    setLoadingMoreRepeatRepairs(true);
    setRepeatRepairError(null);
    try {
      const page = await getVrmsRepeatRepairAlerts(repeatRepairCursor);
      setVrmsRepeatRepairAlerts((current) => {
        const currentIds = new Set(current.map((alert) => alert.eventId));
        return [
          ...current,
          ...page.items.filter((alert) => !currentIds.has(alert.eventId)),
        ];
      });
      setRepeatRepairCursor(page.nextCursor);
    } catch (err: unknown) {
      setRepeatRepairError(
        err instanceof Error
          ? err.message
          : "Could not load older VRMS repeated-repair alerts.",
      );
    } finally {
      setLoadingMoreRepeatRepairs(false);
    }
  };

  const persistedWorkOrderNumber = (scheduleId: string | number) =>
    formatWorkOrderNumberForDisplay(workOrderNumbers[String(scheduleId)]) ?? "N/A";

  const handleRefreshAnalytics = () => {
    if (activeTab === "report") {
      setReportReloadKey((current) => current + 1);
      return;
    }
    void loadData();
  };

  const handleRefreshInsights = async () => {
    setRefreshingInsights(true);
    setAiInsightsError(null);
    setAiInsightStatusError(null);
    try {
      const [insightsResult, statusResult] = await Promise.allSettled([
        getAnalyticsInsights(),
        getAnalyticsInsightJobStatus(),
      ]);
      if (insightsResult.status === "fulfilled") {
        setAiInsights(insightsResult.value);
      } else {
        setAiInsightsError(
          insightsResult.reason instanceof Error
            ? insightsResult.reason.message
            : "AI insights are unavailable.",
        );
      }
      if (statusResult.status === "fulfilled") {
        setAiInsightStatus(statusResult.value);
      } else {
        setAiInsightStatusError(
          statusResult.reason instanceof Error
            ? statusResult.reason.message
            : "AI report status is unavailable.",
        );
      }
    } finally {
      setRefreshingInsights(false);
    }
  };

  const handleRetryInsights = async () => {
    setRetryingInsights(true);
    setAiInsightStatusError(null);
    try {
      const status = await retryAnalyticsInsightGeneration();
      setAiInsightStatus(status);
      showUiNotice("success", "AI report retry queued for the current data revision.");
    } catch (err: unknown) {
      setAiInsightStatusError(
        err instanceof Error ? err.message : "Could not queue an AI report retry.",
      );
    } finally {
      setRetryingInsights(false);
    }
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void (async () => {
        if (!searchQuery.trim()) {
          setSearchResults([]);
          return;
        }
        const results = await searchMaintenanceSchedules(searchQuery, 6);
        setSearchResults(results);
      })();
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [searchQuery]);

  const snapshot = useMemo(() => overview?.snapshot ?? {}, [overview?.snapshot]);
  const insightEvidence =
    aiInsights && typeof aiInsights === "object" ? aiInsights.evidence : null;
  const summaryMetrics = overview?.summaryMetrics;
  const forecast = overview?.forecast;
  const anomalies = overview?.anomalies;
  const missingNextDueDates = useMemo(() => {
    const schedulesWithDueDates = new Set(liveScheduleIdsWithDueDates);
    for (const prediction of schedulePredictions ?? []) {
      if (Number.isFinite(Date.parse(prediction.estimatedDueDate))) {
        schedulesWithDueDates.add(String(prediction.scheduleId));
      }
    }
    return (anomalies?.missingDates ?? []).filter(
      (anomaly) => !schedulesWithDueDates.has(String(anomaly.scheduleId)),
    );
  }, [anomalies?.missingDates, liveScheduleIdsWithDueDates, schedulePredictions]);
  const maintenanceActionPlan = useMemo(() => {
    type ActionItem = {
      key: string;
      scheduleId: string | null;
      title: string;
      vehicle: string;
      reason: string;
      nextStep: string;
      dueDate: string | null;
      priority: "HIGH" | "REVIEW" | "PLAN";
      rank: number;
    };

    const seenScheduleIds = new Set<string>();
    const items: ActionItem[] = (alerts?.alerts ?? []).map((alert) => {
      const scheduleId = alert.scheduleId ? String(alert.scheduleId) : null;
      if (scheduleId) seenScheduleIds.add(scheduleId);
      const severity = String(alert.severity).toUpperCase();
      const priority: ActionItem["priority"] = severity === "HIGH"
        ? "HIGH"
        : severity === "MEDIUM"
          ? "REVIEW"
          : "PLAN";
      return {
        key: `alert-${alert.alertId}`,
        scheduleId,
        title: alert.maintenanceTitle || "Maintenance follow-up",
        vehicle: alert.vehiclePlate,
        reason: alert.message,
        nextStep: alert.recommendedAction || "Review the maintenance work order and update its status.",
        dueDate: alert.dueDate ? formatDate(alert.dueDate) : null,
        priority,
        rank: severity === "HIGH" ? 0 : severity === "MEDIUM" ? 1 : 2,
      };
    });

    for (const prediction of schedulePredictions ?? []) {
      const scheduleId = String(prediction.scheduleId);
      if (seenScheduleIds.has(scheduleId)) continue;
      seenScheduleIds.add(scheduleId);
      items.push({
        key: `projection-${scheduleId}`,
        scheduleId,
        title: prediction.title,
        vehicle: formatRecordReference("Vehicle", prediction.vehicleId),
        reason: `${prediction.remainingKm.toLocaleString("en-PH")} km remain before the due odometer reading.`,
        nextStep: "Plan a maintenance visit before the projected due date.",
        dueDate: Number.isFinite(Date.parse(prediction.estimatedDueDate))
          ? formatManilaDate(prediction.estimatedDueDate)
          : null,
        priority: "PLAN",
        rank: 3,
      });
    }

    return items.sort((left, right) => left.rank - right.rank).slice(0, 5);
  }, [alerts?.alerts, schedulePredictions]);
  const upcomingDueSchedules = useMemo(
    () =>
      (alerts?.alerts ?? [])
        .filter(
          (alert) =>
            alert.alertType === "DUE_SOON" &&
            Number.isFinite(Date.parse(alert.dueDate ?? "")),
        )
        .sort(
          (left, right) =>
            Date.parse(left.dueDate ?? "") - Date.parse(right.dueDate ?? ""),
        )
        .slice(0, 3),
    [alerts?.alerts],
  );
  const sortedSchedulePredictions = useMemo(
    () =>
      [...(schedulePredictions ?? [])].sort(
        (left, right) => left.daysUntilDue - right.daysUntilDue,
      ),
    [schedulePredictions],
  );
  const projectedDueIn7Days = sortedSchedulePredictions.filter(
    (prediction) => prediction.daysUntilDue <= 7,
  ).length;
  const stats = useMemo(() => {
    return [
      {
        label: "Total Vehicles",
        value: formatValue(snapshot.totalVehicles),
        hint: `Active Fleet Rate: ${summaryMetrics?.activeFleetRate ?? 0}%`,
        icon: Car,
      },
      {
        label: "Total Maintenance Cost",
        value: snapshot.totalMaintenanceCost !== undefined ? `₱${Number(snapshot.totalMaintenanceCost).toLocaleString()}` : "—",
        hint: `Avg/Vehicle: ₱${summaryMetrics?.avgCostPerVehicle ?? 0}`,
        icon: ShieldCheck,
      },
      {
        label: "Overdue Schedules",
        value: liveScheduleStatusCounts
          ? formatValue(liveScheduleStatusCounts[MaintenanceStatus.OVERDUE])
          : "—",
        hint: liveScheduleStatusCounts ? "Current VMMMS schedule status" : "Current status unavailable",
        icon: AlertTriangle,
      },
      {
        label: "Completion Rate",
        value: snapshot.completionRate !== undefined ? `${snapshot.completionRate}%` : "—",
        hint: canViewSchedulePredictions
          ? schedulePredictions === null
            ? "Projected dates unavailable"
            : `Projected due in 7 days: ${projectedDueIn7Days}`
          : `Due in 7 days: ${forecast?.dueIn7Days ?? snapshot.dueWithin7Days ?? 0}`,
        icon: TrendingUp,
      },
    ];
  }, [
    snapshot,
    summaryMetrics,
    liveScheduleStatusCounts,
    forecast,
    canViewSchedulePredictions,
    schedulePredictions,
    projectedDueIn7Days,
  ]);

  const filteredVehicles = useMemo(() => {
    let list = vehicles?.vehicles ?? [];
    if (vehicleRiskFilter !== "ALL") {
      list = list.filter((v) => String(v.riskLevel).toUpperCase() === vehicleRiskFilter);
    }
    if (vehicleSearch.trim()) {
      const q = vehicleSearch.toLowerCase();
      list = list.filter(
        (v) =>
          String(v.plateNumber ?? "").toLowerCase().includes(q) ||
          String(v.vehicleModel ?? "").toLowerCase().includes(q) ||
          String(v.riskReason ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [vehicles, vehicleRiskFilter, vehicleSearch]);

  const filteredAlerts = useMemo(() => {
    let list = alerts?.alerts ?? [];
    if (alertSeverityFilter !== "ALL") {
      list = list.filter((a) => String(a.severity).toUpperCase() === alertSeverityFilter);
    }
    if (alertTypeFilter !== "ALL") list = list.filter((a) => a.alertType === alertTypeFilter);
    return list;
  }, [alerts, alertSeverityFilter, alertTypeFilter]);

  const printCleanAnalyticsReport = (isPdfOnly: boolean) => {
    if (!fullReport) {
      showUiNotice('warning', 'No analytics report data is available to export or print.');
      return;
    }
    const printWin = window.open("", "_blank");
    if (!printWin) {
      showUiNotice('error', 'The browser blocked the print window. Allow pop-ups for this site, then try again.');
      return;
    }

    const generatedDate = fullReport.dataSource?.generatedAt
      ? formatDate(fullReport.dataSource.generatedAt)
      : formatDate(new Date().toISOString());

    const schedulesRows = (fullReport.schedules ?? [])
      .map(
        (s) => `
      <tr>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: bold; font-variant-numeric: lining-nums tabular-nums;">${persistedWorkOrderNumber(s.scheduleId)}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: 600;">${s.vehiclePlate || "—"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${s.maintenanceTitle || "—"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${s.assignedMechanic || "Unassigned"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: 600;">${s.scheduleStatus || "PENDING"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${formatDate(s.nextDueDate)}</td>
      </tr>
    `,
      )
      .join("");

    const vehiclesRows = (fullReport.vehicles ?? [])
      .map(
        (v) => `
      <tr>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: 600;">${v.plateNumber}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${v.vehicleModel || "Commercial Truck"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: bold; color: ${v.riskLevel === "HIGH" ? "var(--color-brand-danger)" : v.riskLevel === "MEDIUM" ? "var(--color-brand-warning)" : "var(--color-brand-success)"}">${String(v.riskLevel).toLowerCase()} (${v.riskScore}/100)</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${v.riskReason || "Normal"}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${(v.currentOdometer || 0).toLocaleString()} KM</td>
      </tr>
    `,
      )
      .join("");

    const alertsRows = (fullReport.alerts ?? [])
      .map(
        (a) => `
      <tr>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: bold; color: ${a.severity === "HIGH" ? "var(--color-brand-danger)" : "var(--color-brand-warning)"}">${String(a.severity).toLowerCase()}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border); font-weight: 600;">${a.maintenanceTitle}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${a.vehiclePlate}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${a.message}</td>
        <td style="padding: 8px 12px; border-bottom: 1px solid var(--color-border);">${a.recommendedAction || "Inspect vehicle"}</td>
      </tr>
    `,
      )
      .join("");

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Aggregated Fleet Analytics Report ${isPdfOnly ? "(PDF Export)" : "(Print Summary)"}</title>
  <style>
    ${standaloneTypographyStyles}
    ${standaloneColorTokenStyles()}
    body { margin: 24px; color: var(--color-text-primary); background: var(--color-card-bg); line-height: 1.5; }
    h1 { font-size: 24px; line-height: 1.2; font-weight: 600; color: var(--color-brand-primary); margin-bottom: 4px; border-bottom: 2px solid var(--color-brand-primary); padding-bottom: 8px; }
    .subtitle { font-size: 13px; color: var(--color-text-secondary); margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
    .card { background: var(--color-page-bg); border: 1px solid var(--color-border); border-radius: 8px; padding: 14px; font-size: 13px; }
    .card-title { font-weight: 600; color: var(--color-brand-primary); margin-bottom: 8px; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 24px; font-size: 13px; }
    th { background: var(--color-brand-primary); color: var(--color-card-bg); padding: 8px 12px; text-align: left; font-size: 13px; font-weight: 500; }
    h2 { font-size: 16px; line-height: 1.3; font-weight: 600; color: var(--color-brand-primary); margin-top: 24px; margin-bottom: 8px; border-bottom: 1px solid var(--color-border); padding-bottom: 4px; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <h1>Vehicle Maintenance &amp; Monitoring Management System</h1>
  <div class="subtitle">Aggregated Fleet Analytics & Diagnostic Report • Generated: ${generatedDate}</div>

  <div class="grid">
    <div class="card">
      <div class="card-title">Report Metadata</div>
      <div>Data Source: <strong>${fullReport.dataSource?.type ?? "DUCKDB_DATAMART"}</strong></div>
      <div>Generated Date: ${generatedDate}</div>
      <div>Total Tracked Vehicles: <strong>${fullReport.vehicles?.length ?? 0}</strong></div>
      <div>Total Active Alerts: <strong>${fullReport.alerts?.length ?? 0}</strong></div>
      <div>Total Maintenance Schedules: <strong>${fullReport.schedules?.length ?? 0}</strong></div>
    </div>
    <div class="card">
      <div class="card-title">Fleet Snapshot Summary</div>
      <div>Total Fleet Vehicles: <strong>${fullReport.snapshot?.totalVehicles ?? 0}</strong></div>
      <div>Total Fleet Schedules: <strong>${fullReport.snapshot?.totalSchedules ?? 0}</strong></div>
      <div>Fleet Completion Rate: <strong>${fullReport.snapshot?.completionRate ?? 0}%</strong></div>
      <div>Fleet Maintenance Spend: <strong>$${(fullReport.snapshot?.totalMaintenanceCost ?? 0).toLocaleString()}</strong></div>
    </div>
  </div>

  <h2>Scheduled Maintenance Jobs Overview (${(fullReport.schedules ?? []).length})</h2>
  <table>
    <thead>
      <tr>
        <th>Work Order No.</th>
        <th>Plate Number</th>
        <th>Maintenance Title</th>
        <th>Mechanic</th>
        <th>Status</th>
        <th>Next Due</th>
      </tr>
    </thead>
    <tbody>
      ${schedulesRows || '<tr><td colspan="6" style="padding:12px;text-align:center;">No schedules available</td></tr>'}
    </tbody>
  </table>

  <h2>Vehicle Risk Assessment Matrix (${(fullReport.vehicles ?? []).length})</h2>
  <table>
    <thead>
      <tr>
        <th>Plate Number</th>
        <th>Vehicle Model</th>
        <th>Risk Level & Score</th>
        <th>Primary Risk Reason</th>
        <th>Current Odometer</th>
      </tr>
    </thead>
    <tbody>
      ${vehiclesRows || '<tr><td colspan="5" style="padding:12px;text-align:center;">No vehicle risk data available</td></tr>'}
    </tbody>
  </table>

  <h2>Active Fleet Diagnostic Alerts (${(fullReport.alerts ?? []).length})</h2>
  <table>
    <thead>
      <tr>
        <th>Severity</th>
        <th>Alert Title</th>
        <th>Plate</th>
        <th>Diagnostic Details</th>
        <th>Recommended Action</th>
      </tr>
    </thead>
    <tbody>
      ${alertsRows || '<tr><td colspan="5" style="padding:12px;text-align:center;">No active alerts</td></tr>'}
    </tbody>
  </table>

  <script>
    window.onload = function() {
      window.focus();
      document.fonts.ready.then(() => window.print());
    };
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        icon={BrainCircuit}
        title="AI / ANALYTICS"
        help="analytics"
        subtitle="Real-time operational analytics, predictive maintenance forecasts, and risk assessment"
        action={<PageHeaderRefreshButton aria-label="Refresh analytics" onClick={handleRefreshAnalytics} refreshing={loading || (activeTab === "report" && fullReportLoading)} />}
      />

      {dataHealth && (
        <section
          aria-label="Analytics snapshot freshness"
          aria-live="polite"
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-body">
              <span className="font-semibold text-[var(--color-text-primary)]">Report data</span>
              <Badge
                variant={dataHealth.state === "current" ? "success" : dataHealth.state === "stale" ? "warning" : "danger"}
                size="sm"
                className="capitalize"
              >
                {dataHealth.state}
              </Badge>
              <span className="text-[var(--color-text-secondary)]">
                Updated {formatDateTime(dataHealth.generatedAt)}
                {dataHealth.ageSeconds !== null ? ` · ${formatAge(dataHealth.ageSeconds)} old` : ""}
              </span>
              {dataHealthRequestFailed && (
                <span role="status" className="text-caption text-[var(--color-brand-warning)]">
                  Latest status check failed.
                </span>
              )}
            </div>
            {isAdmin && (
              <details className="group min-w-0">
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-body font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-input-bg)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]">
                  System diagnostics
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-3 grid gap-3 border-t border-[var(--color-divider)] pt-3 text-caption text-[var(--color-text-secondary)] sm:grid-cols-2 lg:grid-cols-3">
                  <p>Snapshot becomes stale after: {formatAge(dataHealth.maxAgeMinutes * 60)}</p>
                  <p>Source updated: {formatDateTime(dataHealth.sourceMaxUpdatedAt)}</p>
                  <p>
                    Vehicles: {dataHealth.sourceCoverage.vehicles.mart ?? "—"}/
                    {dataHealth.sourceCoverage.vehicles.source ?? "—"} in sync
                  </p>
                  <p>
                    Schedules: {dataHealth.sourceCoverage.schedules.mart ?? "—"}/
                    {dataHealth.sourceCoverage.schedules.source ?? "—"} in sync
                  </p>
                  <p>
                    Source parity: {dataHealth.sourceCoverage.state}
                    {dataHealth.sourceCoverage.statusesMatch === false ? " · status totals differ" : ""}
                  </p>
                  <p>
                    Maintenance-cost parity: {dataHealth.sourceCoverage.maintenanceCostMatches === null
                      ? "unavailable"
                      : dataHealth.sourceCoverage.maintenanceCostMatches ? "verified" : "mismatch"}
                  </p>
                  <p>
                    Semantic index: {dataHealth.semanticIndex.state === "empty"
                      ? "empty (no eligible records)"
                      : dataHealth.semanticIndex.coveragePercentage === null
                        ? `${dataHealth.semanticIndex.state} · ${dataHealth.semanticIndex.searchMode ?? "keyword_fallback"}`
                        : `${dataHealth.semanticIndex.state}: ${dataHealth.semanticIndex.coveragePercentage}% (${dataHealth.semanticIndex.indexedRecords}/${dataHealth.semanticIndex.eligibleRecords}) · ${dataHealth.semanticIndex.searchMode ?? "keyword_fallback"}`}
                  </p>
                  {dataHealth.reason && <p>Snapshot note: {dataHealth.reason.replace(/_/g, " ")}</p>}
                  {dataHealth.semanticIndex.state === "incomplete" && (
                    <p className="sm:col-span-2 lg:col-span-3">
                      Semantic indexing retries in the background. Check analytics service logs for migration or Gemini quota errors if coverage stops increasing.
                    </p>
                  )}
                </div>
              </details>
            )}
          </div>
        </section>
      )}
      {error && hasLoaded && !loading && (
        <p
          role="alert"
          className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-caption text-[var(--color-brand-danger)]"
        >
          Analytics couldn't be refreshed. Showing the previously loaded data.
        </p>
      )}

      {error && !loading && !hasLoaded ? (
        <Card className="p-10 text-center flex flex-col items-center justify-center space-y-4 my-8 border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)]">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--color-error-bg)] text-[var(--color-brand-danger)] border border-[var(--color-brand-danger)]">
            <AlertTriangle size={36} />
          </div>
          <div className="max-w-xl space-y-2">
            <h2 className="text-heading font-bold text-[var(--color-text-primary)]">Analytics data unavailable</h2>
            <p className="text-caption text-[var(--color-brand-danger)] font-medium leading-relaxed">
              {error}
            </p>
            <p className="text-caption text-[var(--color-text-secondary)]">
              Your previously loaded data will remain available after a refresh succeeds.
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={handleRefreshAnalytics}
            disabled={loading}
            className="mt-4 flex items-center gap-2 px-6 py-2.5 text-body font-semibold"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Retry analytics load</span>
          </Button>
        </Card>
      ) : !hasLoaded && loading ? (
        <Card className="p-16 text-center flex flex-col items-center justify-center space-y-4 my-8">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--color-brand-primary)]/10 text-[var(--color-brand-primary)] border border-[var(--color-brand-primary)]/20">
            <Sparkles className="h-8 w-8 animate-spin" />
          </div>
          <div className="max-w-xl space-y-2">
            <h2 className="text-heading font-bold text-[var(--color-text-primary)]">Loading analytics...</h2>
            <p className="text-caption text-[var(--color-text-secondary)]">
              Fetching fleet reports, risk indicators, and maintenance metrics.
            </p>
          </div>
        </Card>
      ) : (
        <>
          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-[var(--color-border)] pb-2">
            <button
              onClick={() => setActiveTab("overview")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-body font-medium transition-colors ${
                activeTab === "overview"
                  ? "bg-[var(--color-brand-primary)] text-white"
                  : "bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <Layers className="h-4 w-4" />
              Overview & Intelligence
            </button>
            <button
              onClick={() => setActiveTab("vehicles")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-body font-medium transition-colors ${
                activeTab === "vehicles"
                  ? "bg-[var(--color-brand-primary)] text-white"
                  : "bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <Car className="h-4 w-4" />
              Vehicle Risk Matrix ({vehicles?.vehicles?.length ?? 0})
            </button>
            <button
              onClick={() => setActiveTab("alerts")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-body font-medium transition-colors ${
                activeTab === "alerts"
                  ? "bg-[var(--color-brand-primary)] text-white"
                  : "bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <AlertOctagon className="h-4 w-4" />
              Priority Alerts ({alerts?.alerts?.length ?? 0})
            </button>
            <button
              onClick={() => setActiveTab("report")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-body font-medium transition-colors ${
                activeTab === "report"
                  ? "bg-[var(--color-brand-primary)] text-white"
                  : "bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <FileText className="h-4 w-4" />
              Full Report & Export
            </button>
          </div>

      {/* OVERVIEW & INTELLIGENCE TAB */}
      {hasLoaded && activeTab === "overview" && (
        <div className="space-y-6">
          {/* DuckDB Schedule Search — standalone card */}
          <Card className="border border-[var(--color-border)] p-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-body font-semibold text-[var(--color-text-primary)]">
                  <Search className="h-4 w-4 text-[var(--color-brand-primary)]" />
                  Schedule Search
                </h3>
                <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">Search maintenance schedules by title, vehicle plate, mechanic, or status.</p>
              </div>
              <SearchInput
                aria-label="Search maintenance schedules"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Try 'brake', 'oil', or plate number…"
              />
            </div>

            {searchResults.length > 0 && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {searchResults.map((res) => (
                  <div
                    key={res.id}
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)]/50 p-3 text-caption transition-colors hover:border-[var(--color-brand-primary)]/40 hover:bg-[var(--color-input-bg)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold leading-snug text-[var(--color-text-primary)]">{res.title}</span>
                      <span className="shrink-0 rounded-md bg-[var(--color-brand-primary)]/12 px-1.5 py-0.5 text-caption font-semibold text-[var(--color-brand-primary)]">
                        {res.status}
                      </span>
                    </div>
                    <div className="mt-2 space-y-1 text-[var(--color-text-secondary)]">
                      <div className="flex items-center gap-1">
                        <Car className="h-3 w-3 shrink-0" />
                        {formatRecordReference("Vehicle", res.vehicleId)}
                      </div>
                      <div className="flex items-center gap-1">
                        <Wrench className="h-3 w-3 shrink-0" />
                        {res.assignedMechanic ?? "Unassigned"}
                      </div>
                      {res.date && (
                        <div className="flex items-center gap-1">
                          <Clock className="h-3 w-3 shrink-0" />
                          Due: {formatDate(res.date)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {searchQuery.trim() && searchResults.length === 0 && (
              <p className="mt-4 text-caption text-[var(--color-text-secondary)]">No schedules found matching that query.</p>
            )}
          </Card>

          {/* Metric Tiles */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => (
              <MetricTile key={stat.label} label={stat.label} value={stat.value} hint={stat.hint} icon={stat.icon} />
            ))}
          </div>

          {/* AI Operational Report — full-width premium card */}
          <Card className="overflow-hidden border border-[var(--color-border)] p-0">
            {/* Card header bar */}
            <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-gradient-to-r from-[var(--color-card-bg)] to-[var(--color-input-bg)] px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-brand-primary)]/10 text-[var(--color-brand-primary)]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-body font-semibold text-[var(--color-text-primary)]">AI Operational Report</h3>
                  <p className="text-caption text-[var(--color-text-secondary)]">Generated once for each changed, validated analytics data revision.</p>
                </div>
              </div>
              <button
                onClick={() => void handleRefreshInsights()}
                disabled={refreshingInsights}
                title={
                  dataHealth?.state === "current"
                    ? "Load the saved insight for the current data revision"
                    : "Load the saved insight; it may be marked stale"
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-1.5 text-caption font-medium text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-brand-primary)] hover:text-[var(--color-brand-primary)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingInsights ? "animate-spin" : ""}`} />
                {refreshingInsights ? "Loading…" : "Reload report"}
              </button>
            </div>

            <div
              aria-live="polite"
              className="flex flex-col gap-1 border-b border-[var(--color-border)] bg-[var(--color-input-bg)]/60 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="text-caption text-[var(--color-text-secondary)]">
                {!aiInsightStatus && aiInsightStatusError
                  ? `Report status unavailable: ${aiInsightStatusError}`
                  : aiInsightStatus?.state === "current"
                    ? "The saved report matches the latest validated analytics data."
                    : aiInsightStatus?.state === "queued"
                      ? `One report is queued for this data revision${aiInsightStatus.runAfter ? ` after ${formatDateTime(aiInsightStatus.runAfter)}` : ""}.`
                      : aiInsightStatus?.state === "generating"
                        ? "Generating one report for the latest validated data revision."
                        : aiInsightStatus?.state === "failed"
                          ? "Report generation failed for this revision. Authorized operations users can retry it."
                          : aiInsightStatus?.state === "completed"
                            ? "Report generation completed, but no saved report matches this data revision."
                          : aiInsightStatus?.state === "blocked"
                            ? "Report generation is paused until analytics data is current."
                            : aiInsightStatusError
                              ? "Report status is unavailable."
                              : "Waiting for a validated analytics sync to schedule a report."}
              </p>
              {aiInsightStatus && aiInsightStatusError && (
                <p className="text-caption text-[var(--color-brand-warning)]">
                  Latest status check failed: {aiInsightStatusError}
                </p>
              )}
              {aiInsightStatus && (
                <span
                  className={`w-fit rounded-md px-2 py-0.5 text-caption font-semibold ${
                    aiInsightStatus.state === "current"
                      ? "bg-[var(--color-success-bg)] text-[var(--color-brand-success)]"
                      : aiInsightStatus.state === "failed" ||
                          aiInsightStatus.state === "blocked"
                        ? "bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                        : aiInsightStatus.state === "generating"
                          ? "bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]"
                          : "bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]"
                  }`}
                >
                  {aiInsightStatus.state.charAt(0).toUpperCase() + aiInsightStatus.state.slice(1)}
                </span>
              )}
              {canRetryInsights && aiInsightStatus?.canRetry && (
                <button
                  type="button"
                  onClick={() => void handleRetryInsights()}
                  disabled={retryingInsights || refreshingInsights}
                  className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-1.5 text-caption font-medium text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-brand-primary)] hover:text-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${retryingInsights ? "animate-spin" : ""}`} />
                  {retryingInsights ? "Queueing retry…" : "Retry generation"}
                </button>
              )}
            </div>

            {/* Report body */}
            <div className="px-6 py-5">
              {refreshingInsights ? (
                <div className="flex items-center gap-3 py-6 text-body text-[var(--color-text-secondary)]">
                  <RefreshCw className="h-4 w-4 animate-spin text-[var(--color-brand-primary)]" />
                  Loading the saved AI report…
                </div>
              ) : (
                <div className="space-y-4">
                  {aiInsightsError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-caption text-[var(--color-brand-danger)]"
                    >
                      AI insights unavailable: {aiInsightsError}
                    </p>
                  )}
                  <div className="prose prose-sm max-w-none text-[var(--color-text-secondary)]">
                    {renderAiSummary(typeof aiInsights === "string" ? aiInsights : aiInsights?.aiSummary)}
                  </div>
                  <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-body font-semibold text-[var(--color-text-primary)]">
                          Prioritized Maintenance Action Plan
                        </h4>
                        <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                          Suggested next steps from current alerts and eligible odometer projections. Review each record before acting.
                        </p>
                      </div>
                      {dataHealth?.state === "stale" && (
                        <Badge variant="warning">Analytics data may be stale</Badge>
                      )}
                    </div>
                    {maintenanceActionPlan.length > 0 ? (
                      <ol className="mt-3 space-y-2">
                        {maintenanceActionPlan.map((item, index) => (
                          <li
                            key={item.key}
                            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-3"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-caption font-bold text-[var(--color-text-secondary)]">{index + 1}.</span>
                                  <p className="font-semibold text-[var(--color-text-primary)]">{item.title}</p>
                                  <Badge variant={item.priority === "HIGH" ? "danger" : item.priority === "REVIEW" ? "warning" : "primary"}>
                                    {item.priority === "HIGH" ? "High priority" : item.priority === "REVIEW" ? "Review" : "Plan ahead"}
                                  </Badge>
                                </div>
                                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                                  {item.vehicle}{item.dueDate ? ` · Due ${item.dueDate}` : ""}
                                </p>
                                <p className="mt-2 text-caption text-[var(--color-text-secondary)]">{item.reason}</p>
                                <p className="mt-2 text-caption">
                                  <span className="font-semibold text-[var(--color-text-primary)]">Next step: </span>
                                  <span className="text-[var(--color-text-secondary)]">{item.nextStep}</span>
                                </p>
                              </div>
                              <a
                                href={item.scheduleId
                                  ? `/work-orders?schedule=${encodeURIComponent(item.scheduleId)}`
                                  : "/work-orders"}
                                className="shrink-0 text-caption font-semibold text-[var(--color-brand-primary)] underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
                              >
                                {item.scheduleId ? "Open work order" : "Open work orders"}
                              </a>
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] p-3 text-caption text-[var(--color-text-secondary)]">
                        No maintenance actions are currently suggested by the available alerts or odometer projections.
                      </p>
                    )}
                  </section>
                  {insightEvidence && (
                    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-caption font-bold text-[var(--color-text-primary)]">
                          Insight evidence
                        </h4>
                        {insightEvidence.isStale && (
                          <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
                            Stale insight
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                        Reporting period: {insightEvidence.reportingPeriod.start ?? "—"}
                        {insightEvidence.reportingPeriod.end
                          ? ` to ${insightEvidence.reportingPeriod.end}`
                          : ""}
                        {" · "}Snapshot {insightEvidence.snapshotKey}
                        {" · "}Generated {formatDateTime(insightEvidence.generatedAt)}
                        {" · "}Age {formatAge(insightEvidence.ageSeconds)}
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {insightEvidence.metrics.map((metric) => (
                          <div key={metric.key} className="text-caption">
                            <span className="text-[var(--color-text-secondary)]">
                              {metric.label}:{" "}
                            </span>
                            <span className="font-semibold text-[var(--color-text-primary)]">
                              {formatInsightMetric(metric)}
                            </span>
                          </div>
                        ))}
                      </div>
                      {insightEvidence.observations.length > 0 && (
                        <div className="mt-3 space-y-1">
                          {insightEvidence.observations.map((observation) => (
                            <p key={observation.label} className="text-caption">
                              <span className="text-[var(--color-text-secondary)]">
                                {observation.label}:{" "}
                              </span>
                              <span className="text-[var(--color-text-primary)]">
                                {observation.value}
                              </span>
                            </p>
                          ))}
                        </div>
                      )}
                      <div className="mt-3">
                        <p className="text-caption font-semibold text-[var(--color-text-primary)]">
                          Limitations
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-caption text-[var(--color-text-secondary)]">
                          {insightEvidence.limitations.map((limitation) => (
                            <li key={limitation}>{limitation}</li>
                          ))}
                        </ul>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
            <div className="space-y-4">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-group font-semibold text-[var(--color-text-primary)]">
                    <Clock className="h-5 w-5 text-[var(--color-brand-warning)]" />
                    {canViewSchedulePredictions
                      ? "Projected odometer due dates"
                      : "Predictive Maintenance Forecast"}
                  </h3>
                  <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
                    {canViewSchedulePredictions
                      ? "Scheduling projections"
                      : "Upcoming Workload"}
                  </span>
                </div>
                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">
                  {canViewSchedulePredictions
                    ? "Read-only odometer estimates from recent vehicle readings, limited to 30 days."
                    : "Analytics estimates from schedule intervals; these are distinct from Operations' odometer projections."}
                </p>
                {canViewSchedulePredictions ? (
                  <div className="mt-5 grid grid-cols-2 gap-3 text-center">
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <p className="text-title font-bold text-[var(--color-brand-danger)]">
                        {schedulePredictions === null
                          ? "—"
                          : projectedDueIn7Days}
                      </p>
                      <p className="mt-1 text-caption font-medium text-[var(--color-text-secondary)]">
                        Next 7 Days
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <p className="text-title font-bold text-[var(--color-brand-warning)]">
                        {schedulePredictions === null
                          ? "—"
                          : sortedSchedulePredictions.length}
                      </p>
                      <p className="mt-1 text-caption font-medium text-[var(--color-text-secondary)]">
                        Next 30 Days
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <p className="text-title font-bold text-[var(--color-brand-danger)]">{forecast?.dueIn7Days ?? 0}</p>
                      <p className="mt-1 text-caption font-medium text-[var(--color-text-secondary)]">Next 7 Days</p>
                    </div>
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <p className="text-title font-bold text-[var(--color-brand-warning)]">{forecast?.dueIn30Days ?? 0}</p>
                      <p className="mt-1 text-caption font-medium text-[var(--color-text-secondary)]">Next 30 Days</p>
                    </div>
                    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4">
                      <p className="text-title font-bold text-[var(--color-brand-primary)]">{forecast?.dueIn90Days ?? 0}</p>
                      <p className="mt-1 text-caption font-medium text-[var(--color-text-secondary)]">Next 90 Days</p>
                    </div>
                  </div>
                )}
                <div className="mt-5 border-t border-[var(--color-border)] pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-body font-semibold text-[var(--color-text-primary)]">
                      {canViewSchedulePredictions
                        ? "Upcoming projected schedules"
                        : "Due in the next 7 days"}
                    </h4>
                    <a
                      href="/maintenance-scheduling"
                      className="shrink-0 text-caption font-semibold text-[var(--color-brand-primary)] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
                    >
                      View schedules
                    </a>
                  </div>
                  {canViewSchedulePredictions ? (
                    schedulePredictionsError ? (
                      <p role="alert" className="mt-2 text-caption text-[var(--color-brand-danger)]">
                        {schedulePredictionsError}
                      </p>
                    ) : schedulePredictions === null ? (
                      <p role="status" className="mt-2 text-caption text-[var(--color-text-secondary)]">
                        Loading projected schedules…
                      </p>
                    ) : sortedSchedulePredictions.length > 0 ? (
                      <ul className="mt-2 divide-y divide-[var(--color-border)]">
                        {sortedSchedulePredictions.slice(0, 3).map((prediction) => (
                          <li
                            key={prediction.scheduleId}
                            className="flex items-center justify-between gap-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-body font-medium text-[var(--color-text-primary)]">
                                {prediction.title}
                              </p>
                              <p className="text-caption text-[var(--color-text-secondary)]">
                                {formatRecordReference("Vehicle", prediction.vehicleId)} · {prediction.remainingKm.toLocaleString("en-PH")} km remaining
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="text-caption font-semibold text-[var(--color-text-primary)]">
                                {formatManilaDate(prediction.estimatedDueDate)}
                              </p>
                              <p className="text-caption text-[var(--color-text-secondary)]">
                                {prediction.daysUntilDue === 0
                                  ? "Expected today"
                                  : `In ${prediction.daysUntilDue} days`}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                        No eligible odometer schedules are projected to reach their due reading within 30 days.
                      </p>
                    )
                  ) : upcomingDueSchedules.length > 0 ? (
                    <ul aria-label="Maintenance due soon" className="mt-2 divide-y divide-[var(--color-border)]">
                      {upcomingDueSchedules.map((schedule) => {
                        const daysUntil = getDaysUntilDate(
                          schedule.dueDate ?? "",
                        );
                        return (
                          <li
                            key={schedule.alertId}
                            className="flex items-center justify-between gap-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-body font-medium text-[var(--color-text-primary)]">
                                {schedule.maintenanceTitle}
                              </p>
                              <p className="text-caption text-[var(--color-text-secondary)]">
                                {schedule.vehiclePlate} · Due {formatDate(schedule.dueDate)}
                              </p>
                            </div>
                            <span className="inline-flex h-6 shrink-0 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">
                              {daysUntil === 0 ? "Today" : `${daysUntil}d`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                      {forecast?.dueIn7Days
                        ? "No date-specific schedules are available for this forecast."
                        : "No maintenance is due in the next 7 days."}
                    </p>
                  )}
                </div>
              </Card>

              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-group font-semibold text-[var(--color-text-primary)]">
                    <AlertTriangle className="h-5 w-5 text-[var(--color-brand-danger)]" />
                    Detected Fleet Anomalies
                  </h3>
                  <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-error-bg)] px-2 text-caption font-semibold text-[var(--color-brand-danger)]">Data integrity</span>
                </div>
                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Automated detection of repeated vehicle component failures and missing due dates.</p>

                <div className="mt-4 space-y-2.5">
                  {(anomalies?.repeatedFailures?.length ?? 0) === 0 && (anomalies?.missingDates?.length ?? 0) === 0 && vrmsRepeatRepairAlerts.length === 0 && !repeatRepairError ? (
                    <p className="text-caption text-[var(--color-text-secondary)]">No anomalies detected in current cycle.</p>
                  ) : (
                    <>
                      {(anomalies?.repeatedFailures ?? []).slice(0, 2).map((r, i) => (
                        <div key={i} className="flex items-center justify-between rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-3 text-caption">
                          <div>
                            <p className="font-semibold text-[var(--color-brand-warning)]">Repeated Failure: {r.vehiclePlate}</p>
                            <p className="text-[var(--color-text-secondary)]">{r.incidentCount} instances of "{r.maintenanceTitle}"</p>
                          </div>
                          <Badge variant="warning">{r.incidentCount}x</Badge>
                        </div>
                      ))}
                      {vrmsRepeatRepairAlerts.map((alert) => (
                        <div key={alert.eventId} className="rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-3 text-caption">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="font-semibold text-[var(--color-brand-warning)]">VRMS Repeated Repair: {alert.vehiclePlate}</p>
                              <p className="text-[var(--color-text-secondary)]">
                                {alert.count} {alert.category} repair{alert.count === 1 ? "" : "s"} within {alert.windowDays} days
                              </p>
                              <p className="mt-1 text-[var(--color-text-secondary)]">
                                Reported {formatDate(alert.occurredAt)}
                              </p>
                              {alert.repairTicketNumbers.length > 0 && (
                                <p className="mt-1 text-[var(--color-text-secondary)]">
                                  Tickets: {alert.repairTicketNumbers.join(", ")}
                                </p>
                              )}
                            </div>
                            <Badge variant="warning">{alert.count}x</Badge>
                          </div>
                        </div>
                      ))}
                      {missingNextDueDates.slice(0, 2).map((m, i) => (
                        <div key={i} className="flex items-center justify-between rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-caption">
                          <div>
                            <p className="font-semibold text-[var(--color-brand-danger)]">Missing Next Due Date: {m.vehiclePlate}</p>
                            <p className="text-[var(--color-text-secondary)]">{persistedWorkOrderNumber(m.scheduleId)} ({m.maintenanceTitle})</p>
                          </div>
                          <Badge variant="danger">Date Missing</Badge>
                        </div>
                      ))}
                      {repeatRepairError && (
                        <p role="alert" className="text-caption text-[var(--color-brand-danger)]">
                          Could not load VRMS repeated-repair alerts: {repeatRepairError}
                        </p>
                      )}
                      {repeatRepairCursor && (
                        <button
                          type="button"
                          onClick={() => void loadMoreRepeatRepairAlerts()}
                          disabled={loadingMoreRepeatRepairs}
                          className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-caption font-semibold disabled:opacity-60"
                        >
                          {loadingMoreRepeatRepairs ? "Loading…" : "Load older repair alerts"}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </Card>
            </div>

            <div className="space-y-4">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-group font-semibold text-[var(--color-text-primary)]">Monthly Maintenance Cycles</h3>
                    <p className="text-caption text-[var(--color-text-secondary)]">Comparison between scheduled work and completed maintenance cycles.</p>
                  </div>
                  <div className="flex items-center gap-3 text-caption">
                    <span className="flex items-center gap-1 text-[var(--color-brand-primary)]"><span className="h-2 w-2 rounded-full bg-[var(--color-brand-primary)]" /> Scheduled</span>
                    <span className="flex items-center gap-1 text-[var(--color-brand-success)]"><span className="h-2 w-2 rounded-full bg-[var(--color-brand-success)]" /> Completed</span>
                  </div>
                </div>
                <TrendBars
                  items={(overview?.monthlyTrend ?? []).map((item) => ({
                    monthKey: String(item.monthKey ?? "Unknown"),
                    scheduledCount: Number(item.scheduledCount ?? 0),
                    completedCount: Number(item.completedCount ?? 0),
                    activeCount: Number(item.activeCount ?? 0),
                    overdueCount: Number(item.overdueCount ?? 0),
                  }))}
                />
              </Card>

              <Card className="p-6">
                <h3 className="text-group font-semibold text-[var(--color-text-primary)]">Current Maintenance Status</h3>
                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Live VMMMS counts across non-cancelled schedules; trend and forecast charts remain period-based analytics.</p>
                <div className="mt-5">
                  <StatusBars
                    items={liveScheduleStatusCounts
                      ? maintenanceStatusCountOrder.map((status) => ({
                          status,
                          label: maintenanceStatusLabels[status],
                          scheduleCount: liveScheduleStatusCounts[status],
                        }))
                      : []}
                  />
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* VEHICLE RISK MATRIX TAB */}
      {hasLoaded && activeTab === "vehicles" && (
        <div className="space-y-4">
          <Card className="p-6">
            <div>
              <div>
                <h3 className="text-group font-semibold text-[var(--color-text-primary)]">Vehicle Maintenance KPI & Risk Assessment Matrix</h3>
                <p className="mt-1 max-w-3xl text-caption leading-relaxed text-[var(--color-text-secondary)]">An operational maintenance follow-up signal, not a physical inspection or legal roadworthiness certification. Scores include schedule health, unresolved checklist findings, open repair follow-up, and verified repeat referrals.</p>
              </div>

              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <SearchInput
                  aria-label="Search vehicles by plate or model"
                  value={vehicleSearch}
                  onChange={(event) => setVehicleSearch(event.target.value)}
                  onClear={() => setVehicleSearch("")}
                  placeholder="Search plate or model..."
                  className="sm:w-96"
                />
                <div className="flex justify-end">
                  <FilterDropdown open={showVehicleRiskFilters} onToggle={() => setShowVehicleRiskFilters((current) => !current)} statuses={[]} selectedStatuses={[]} onStatusChange={() => {}} dateFrom="" dateTo="" onDateFromChange={() => {}} onDateToChange={() => {}} onClear={() => { setVehicleRiskFilter("ALL"); setShowVehicleRiskFilters(false); }} showStatuses={false} showDateRange={false} activeCount={vehicleRiskFilter === "ALL" ? 0 : 1}>
                    <label className="block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="analytics-vehicle-risk-filter">Risk level</label>
                    <select id="analytics-vehicle-risk-filter" value={vehicleRiskFilter} onChange={(event) => setVehicleRiskFilter(event.target.value as typeof vehicleRiskFilter)} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-white px-3 text-body text-[var(--color-text-primary)]">
                      <option value="ALL">All risk levels</option><option value="HIGH">High risk</option><option value="MEDIUM">Medium risk</option><option value="LOW">Low risk</option>
                    </select>
                  </FilterDropdown>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-body font-semibold text-[var(--color-text-primary)]">How the risk score is calculated</p>
                <p className="mt-1 text-caption leading-relaxed text-[var(--color-text-secondary)]">Schedule health contributes up to 50 points, unresolved failed checklist items up to 25, open repair follow-up up to 10, and verified repeat repair referrals up to 15. Repeated referral attempts do not count as new episodes. A low score does not certify that a vehicle is roadworthy.</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2 text-caption font-semibold" aria-label="Risk score ranges">
                <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-success-bg)] px-2 text-caption font-semibold text-[var(--color-brand-success)]">Low: 0–39</span>
                <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">Medium: 40–70</span>
                <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-error-bg)] px-2 text-caption font-semibold text-[var(--color-brand-danger)]">High: 71–100</span>
              </div>
            </div>

            {/* Vehicle Grid */}
            <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredVehicles.map((v) => {
                const liveCounts = liveVehicleStatusCounts?.get(String(v.plateNumber).trim().toUpperCase())
                  ?? liveVehicleStatusCounts?.get(String(v.vehicleId).trim().toUpperCase());
                const liveOpenScheduleCount = liveCounts
                  ? liveCounts[MaintenanceStatus.UPCOMING] +
                    liveCounts[MaintenanceStatus.DUE] +
                    liveCounts[MaintenanceStatus.IN_PROGRESS] +
                    liveCounts[MaintenanceStatus.DONE] +
                    liveCounts[MaintenanceStatus.OVERDUE]
                  : liveVehicleStatusCounts ? 0 : null;
                const liveOverdueCount = liveCounts?.[MaintenanceStatus.OVERDUE]
                  ?? (liveVehicleStatusCounts ? 0 : null);
                const riskLevel = String(v.riskLevel).toUpperCase();
                const outlook = String(v.roadworthinessOutlook ?? (riskLevel === "NOT_ASSESSED" ? "NOT_ASSESSED" : "REVIEW")).toUpperCase();
                let borderClass = "border-[var(--color-border)]";
                let badgeVariant: "danger" | "warning" | "success" = "success";
                if (riskLevel === "HIGH") {
                  borderClass = "border-[var(--color-brand-danger)] bg-[var(--color-error-bg)]";
                  badgeVariant = "danger";
                } else if (riskLevel === "MEDIUM") {
                  borderClass = "border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)]";
                  badgeVariant = "warning";
                } else if (riskLevel === "NOT_ASSESSED") {
                  badgeVariant = "warning";
                }
                const outlookStyle = outlook === "HOLD"
                  ? "border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]"
                  : outlook === "REVIEW"
                    ? "border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]"
                    : outlook === "LOW_RISK"
                      ? "border-[var(--color-brand-success)] bg-[var(--color-success-bg)] text-[var(--color-brand-success)]"
                      : "border-[var(--color-border)] bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]";
                const factors = v.riskFactors;

                return (
                  <div key={String(v.vehicleId ?? v.plateNumber)} className={`rounded-xl border p-4 transition-all ${borderClass}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-group font-bold text-[var(--color-text-primary)]">{v.plateNumber}</p>
                        <p className="text-caption text-[var(--color-text-secondary)]">{v.vehicleModel ?? "Standard Vehicle"}</p>
                      </div>
                      <div className="text-right">
                        <Badge variant={badgeVariant}>{riskLevel === "NOT_ASSESSED" ? "Not assessed" : `${riskLevel.charAt(0)}${riskLevel.slice(1).toLowerCase()} risk`}</Badge>
                        <p className="mt-1 text-caption font-semibold tabular-nums text-[var(--color-text-secondary)]">Score: {v.riskScore == null ? "—" : `${v.riskScore}/100`}</p>
                      </div>
                    </div>

                    <div className={`mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${outlookStyle}`}>
                      <span className="text-caption font-semibold">Maintenance follow-up outlook</span>
                      <span className="text-right text-caption font-bold">{outlook === "LOW_RISK" ? "Low maintenance risk" : outlook === "NOT_ASSESSED" ? "Not assessed" : outlook}<span className="block text-caption font-normal">Internal review only</span></span>
                    </div>

                    <div className="mt-3 rounded-lg border border-[var(--color-border)]/60 bg-[var(--color-card-bg)] p-3 text-caption leading-relaxed text-[var(--color-text-secondary)]">
                      <span className="font-semibold text-[var(--color-text-primary)]">Reason: </span>
                      {v.riskReason ?? (riskLevel === "NOT_ASSESSED" ? "No maintenance history is available to calculate a score." : "No immediate maintenance risk recorded.")}
                    </div>

                    {factors && (
                      <dl className="mt-3 space-y-2" aria-label="Risk score factors">
                        {[
                          { label: "Schedule health", factor: factors.scheduleHealth, detail: factors.scheduleHealth.value },
                          { label: "Unresolved failed checklist items", factor: factors.unresolvedChecklistFindings, detail: `${factors.unresolvedChecklistFindings.value} active finding(s)` },
                          { label: "Open repair follow-up", factor: factors.openRepairFollowUp, detail: factors.openRepairFollowUp.value ? "Awaiting closure and verification" : "None open" },
                          { label: "Repeat repair referrals · 12 months", factor: factors.referralRecurrence, detail: `${factors.referralRecurrence.value} verified episode(s)${factors.referralRecurrence.recurringItemIds.length ? ` · recurring items ${factors.referralRecurrence.recurringItemIds.join(", ")}` : ""}` },
                        ].map(({ label, factor, detail }) => (
                          <div key={label} className="flex items-center justify-between gap-3 text-caption">
                            <dt className="text-[var(--color-text-secondary)]">{label}: <span className="font-medium text-[var(--color-text-primary)]">{detail}</span></dt>
                            <dd className="shrink-0 font-semibold tabular-nums text-[var(--color-text-primary)]">+{factor.points} <span className="font-normal text-[var(--color-text-secondary)]">/ {factor.maximumPoints} pts</span></dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-2 text-caption">
                      <div className="rounded-lg bg-[var(--color-input-bg)] p-2">
                        <span className="text-[var(--color-text-secondary)]">Open Schedules:</span>
                        <p className="font-semibold text-[var(--color-text-primary)]">{formatValue(liveOpenScheduleCount)}</p>
                      </div>
                      <div className="rounded-lg bg-[var(--color-input-bg)] p-2">
                        <span className="text-[var(--color-text-secondary)]">Overdue:</span>
                        <p className="font-semibold text-[var(--color-brand-danger)]">{formatValue(liveOverdueCount)}</p>
                      </div>
                      <div className="rounded-lg bg-[var(--color-input-bg)] p-2">
                        <span className="text-[var(--color-text-secondary)]">Completion Rate:</span>
                        <p className="font-semibold text-[var(--color-brand-primary)]">{formatValue(v.completionRate)}%</p>
                      </div>
                      <div className="rounded-lg bg-[var(--color-input-bg)] p-2">
                        <span className="text-[var(--color-text-secondary)]">Next Due:</span>
                        <p className="font-semibold text-[var(--color-text-primary)]">{formatDate(v.nextDueDate)}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {filteredVehicles.length === 0 && (
              <p className="mt-6 text-center text-caption text-[var(--color-text-secondary)]">No vehicles found matching the filter criteria.</p>
            )}
          </Card>
        </div>
      )}

      {/* PRIORITY ALERTS TAB */}
      {hasLoaded && activeTab === "alerts" && (
        <div className="space-y-4">
          <Card className="p-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-group font-semibold text-[var(--color-text-primary)]">Priority Maintenance Alerts</h3>
                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Actionable alerts generated automatically by the analytics datamart engine.</p>
              </div>

              {/* Severity Filter Pills */}
              <FilterDropdown open={showAlertFilters} onToggle={() => setShowAlertFilters((current) => !current)} statuses={[]} selectedStatuses={[]} onStatusChange={() => {}} dateFrom="" dateTo="" onDateFromChange={() => {}} onDateToChange={() => {}} onClear={() => { setAlertSeverityFilter("ALL"); setAlertTypeFilter("ALL"); setShowAlertFilters(false); }} showStatuses={false} showDateRange={false} activeCount={(alertSeverityFilter === "ALL" ? 0 : 1) + (alertTypeFilter === "ALL" ? 0 : 1)}>
                <label className="block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="analytics-alert-severity-filter">Severity</label>
                <select id="analytics-alert-severity-filter" value={alertSeverityFilter} onChange={(event) => setAlertSeverityFilter(event.target.value as typeof alertSeverityFilter)} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-white px-3 text-body text-[var(--color-text-primary)]">
                  <option value="ALL">All severities</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
                </select>
                <label className="mt-4 block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="analytics-alert-type-filter">Alert type</label>
                <select id="analytics-alert-type-filter" value={alertTypeFilter} onChange={(event) => setAlertTypeFilter(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-white px-3 text-body text-[var(--color-text-primary)]">
                  <option value="ALL">All alert types</option>
                  <option value="OVERDUE_MAINTENANCE">Overdue maintenance</option>
                  <option value="DUE_SOON">Due soon</option>
                  <option value="FAILED_CHECKLIST">Failed checklist</option>
                  <option value="REPAIR_REFERRAL">Repair referral</option>
                  <option value="REPEAT_REPAIR">Repeat repair</option>
                </select>
              </FilterDropdown>
            </div>

            <div className="mt-6 space-y-3">
              {filteredAlerts.map((alert) => {
                const severity = String(alert.severity).toUpperCase();
                let badgeVariant: "danger" | "warning" | "success" = "success";
                if (severity === "HIGH") badgeVariant = "danger";
                if (severity === "MEDIUM") badgeVariant = "warning";

                return (
                  <div key={String(alert.alertId)} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[var(--color-text-primary)]">{alert.maintenanceTitle}</span>
                          <Badge variant={badgeVariant}>{severity.charAt(0)}{severity.slice(1).toLowerCase()}</Badge>
                          {alert.alertType && (
                            <span className="rounded bg-[var(--color-input-bg)] px-2 py-0.5 text-caption font-semibold text-[var(--color-text-secondary)]">
                              {String(alert.alertType).replaceAll("_", " ")}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-caption text-[var(--color-text-secondary)]">{alert.message}</p>
                      </div>

                      <div className="text-right text-caption text-[var(--color-text-secondary)]">
                        <p className="font-semibold text-[var(--color-text-primary)]">Plate: {alert.vehiclePlate}</p>
                        {alert.dueDate && <p className="mt-1">Due Date: {formatDate(alert.dueDate)}</p>}
                      </div>
                    </div>

                    {(alert.checklistItemId || alert.findingNote || alert.referralId || alert.referralStatus || (Number(alert.recurrenceCount) > 0)) && (
                      <div className="mt-3 grid gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3 text-caption sm:grid-cols-2">
                        {alert.checklistItemId && <p><span className="font-semibold text-[var(--color-text-primary)]">Checklist item:</span> {formatRecordReference("Item", alert.checklistItemId)}</p>}
                        {alert.findingNote && <p><span className="font-semibold text-[var(--color-text-primary)]">Finding:</span> {alert.findingNote}</p>}
                        {alert.referralId && <p><span className="font-semibold text-[var(--color-text-primary)]">Repair referral:</span> {formatRecordReference("Referral", alert.referralId)}</p>}
                        {alert.referralStatus && <p><span className="font-semibold text-[var(--color-text-primary)]">Repair status:</span> {String(alert.referralStatus).replaceAll("_", " ")}</p>}
                        {Number(alert.recurrenceCount) > 0 && <p><span className="font-semibold text-[var(--color-text-primary)]">Verified repair episodes · 12 months:</span> {alert.recurrenceCount}</p>}
                        {alert.scheduleId && <p><a className="font-semibold text-[var(--color-brand-primary)] underline underline-offset-2" href={`/work-orders?schedule=${encodeURIComponent(String(alert.scheduleId))}`}>Open work order · {formatRecordReference("Schedule", alert.scheduleId)}</a></p>}
                      </div>
                    )}

                    <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--color-input-bg)] p-3 text-caption">
                      <span className="text-[var(--color-text-secondary)]">
                        <strong className="text-[var(--color-brand-primary)]">Recommended Action: </strong>
                        {alert.recommendedAction ?? "Inspect vehicle and update maintenance work order."}
                      </span>
                    </div>
                  </div>
                );
              })}
              {filteredAlerts.length === 0 && (
                <p className="py-6 text-center text-caption text-[var(--color-text-secondary)]">No alerts matching selected severity filter.</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* FULL REPORT & EXPORT TAB */}
      {hasLoaded && activeTab === "report" && (
        <div className="space-y-4">
          <Card className="p-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-group font-semibold text-[var(--color-text-primary)]">Full Aggregated Analytics Report</h3>
                <p className="mt-1 text-caption text-[var(--color-text-secondary)]">Complete datamart dump including snapshots, vehicles, alerts, monthly trends, and schedule summaries.</p>
              </div>

              <div className="flex items-center gap-3">
                <ExportButton
                  open={isReportExportMenuOpen}
                  onDismiss={() => setIsReportExportMenuOpen(false)}
                  onToggle={(event) => {
                    event.stopPropagation();
                    setIsReportExportMenuOpen((current) => !current);
                  }}
                  onPdf={() => printCleanAnalyticsReport(true)}
                  disabled={!fullReport}
                />
                <Button variant="primary" size="sm" disabled={!fullReport} onClick={() => printCleanAnalyticsReport(false)}>
                  <FileText className="mr-2 h-4 w-4" />
                  Print Summary
                </Button>
              </div>
            </div>

            {fullReportLoading && !fullReport && (
              <p role="status" className="mt-4 text-caption text-[var(--color-text-secondary)]">
                Loading the operational report…
              </p>
            )}

            {fullReportError && (
              <p role="alert" className="mt-4 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-caption text-[var(--color-brand-danger)]">
                Operational report unavailable: {fullReportError}. Use Refresh Analytics to try again.
              </p>
            )}

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4 text-caption space-y-2">
                <p className="font-bold text-[var(--color-text-primary)]">Report Metadata</p>
                <p>Data Source Type: {fullReport?.dataSource?.type ?? "DUCKDB_DATAMART"}</p>
                <p>Generated At: {formatDate(fullReport?.dataSource?.generatedAt)}</p>
                <p>Total Tracked Vehicles: {fullReport?.vehicles?.length ?? 0}</p>
                <p>Total Active Alerts: {fullReport?.alerts?.length ?? 0}</p>
                <p>Total Maintenance Schedules: {fullReport?.schedules?.length ?? 0}</p>
              </div>

              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-4 text-caption space-y-2">
                <p className="font-bold text-[var(--color-text-primary)]">Fleet Snapshot Summary</p>
                <p>Total Fleet Vehicles: {formatValue(fullReport?.snapshot?.totalVehicles)}</p>
                <p>Total Fleet Schedules: {formatValue(fullReport?.snapshot?.totalSchedules)}</p>
                <p>Fleet Completion Rate: {formatValue(fullReport?.snapshot?.completionRate)}%</p>
                <p>Fleet Total Maintenance Spend: ${formatValue(fullReport?.snapshot?.totalMaintenanceCost)}</p>
              </div>
            </div>

            {/* Schedule Summary Table */}
            <div className="mt-6">
              <h4 className="text-body font-semibold text-[var(--color-text-primary)]">Scheduled Maintenance Jobs Overview</h4>
              <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--color-border)]">
                <table className="w-full text-left text-caption">
                  <thead className="border-b border-[var(--color-border)] bg-[var(--color-input-bg)] font-semibold text-[var(--color-text-primary)]">
                    <tr>
                      <th className="p-3">Work Order No.</th>
                      <th className="p-3">Plate</th>
                      <th className="p-3">Maintenance Title</th>
                      <th className="p-3">Mechanic</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Next Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {(fullReport?.schedules ?? []).slice(0, 10).map((s) => (
                      <tr key={String(s.scheduleId)} className="hover:bg-[var(--color-input-bg)]/40">
                        <td className="p-3 font-sans tabular-nums font-semibold">{persistedWorkOrderNumber(s.scheduleId)}</td>
                        <td className="p-3 font-semibold">{s.vehiclePlate}</td>
                        <td className="p-3">{s.maintenanceTitle}</td>
                        <td className="p-3">{s.assignedMechanic ?? "Unassigned"}</td>
                        <td className="p-3">
                          <Badge variant={s.scheduleStatus === "COMPLETED" ? "success" : s.scheduleStatus === "OVERDUE" ? "danger" : "warning"}>
                            {s.scheduleStatus ?? "PENDING"}
                          </Badge>
                        </td>
                        <td className="p-3">{formatDate(s.nextDueDate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Card>
        </div>
      )}
        </>
      )}
    </div>
  );
}
