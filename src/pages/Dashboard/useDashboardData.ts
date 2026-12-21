import { useEffect, useState } from "react";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import { getFuelAnomalies, type FuelAnomalyRecord } from "../../lib/api/fuelService";
import { getBmsOperationalHandoffs, getMaintenancePredictions, getPendingVrmsOdometerReviewCountSummary, getPendingVrmsRetirementRequestCountSummary, getPendingVrmsVehicleRegisterRequests, getVehicles, type PendingQueueCountSummary } from "../../lib/api/vmmsApi";

type Resource<T> = { data: T | null; error: string | null; updatedAt: Date | null; loading: boolean };
function useDashboardResource<T>(scope: string, load: (signal: AbortSignal) => Promise<T>, enabled: boolean, attempt: number, label: string) {
  const [entry, setEntry] = useState<{ scope: string; value: Resource<T> } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | undefined;
    let controller: AbortController | null = null;
    const run = async () => {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      setRefreshing(true);
      controller = new AbortController();
      setEntry((previous) => {
        const current = previous?.scope === scope ? previous.value : null;
        return { scope, value: { data: current?.data ?? null, error: null, updatedAt: current?.updatedAt ?? null, loading: current?.data == null } };
      });
      try {
        const data = await load(controller.signal);
        if (!stopped) setEntry({ scope, value: { data, error: null, updatedAt: new Date(), loading: false } });
      } catch {
        if (!stopped) setEntry((previous) => {
          const current = previous?.scope === scope ? previous.value : null;
          return { scope, value: {
            data: current?.data ?? null,
            updatedAt: current?.updatedAt ?? null,
            error: `${label} could not be updated.${current?.updatedAt ? " Showing the last loaded data." : " Retry to load this section."}`,
            loading: false,
          } };
        });
      } finally {
        inFlight = false;
        if (!stopped) setRefreshing(false);
        controller = null;
        if (!stopped && !document.hidden) timer = window.setTimeout(() => void run(), 30_000);
      }
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void run();
    };
    timer = window.setTimeout(() => void run(), 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scope, load, enabled, attempt, label]);
  const current = enabled && entry?.scope === scope ? entry.value : null;
  return { ...(current ?? { data: null, error: null, updatedAt: null, loading: enabled }), refreshing };
}

const loadFleet = async (signal: AbortSignal): Promise<VmmsDashboardData> => {
  const [dashboardData, scheduleStatusVehicles] = await Promise.all([
    getVmmsDashboardData(signal),
    getVehicles(false, signal),
  ]);
  return { ...dashboardData, scheduleStatusVehicles };
};
const loadFuel = (signal: AbortSignal) => getFuelAnomalies(undefined, undefined, signal);
const loadPredictions = (signal: AbortSignal) => getMaintenancePredictions(signal);
const loadRegistration = async (signal: AbortSignal): Promise<PendingQueueCountSummary> => ({
  count: (await getPendingVrmsVehicleRegisterRequests(signal)).length,
  hasMore: false,
});
const loadRetirement = (signal: AbortSignal) => getPendingVrmsRetirementRequestCountSummary(signal);
const loadOdometer = (signal: AbortSignal) => getPendingVrmsOdometerReviewCountSummary(signal);
type BmsQueueCounts = { odometerEvidence: PendingQueueCountSummary; handoffs: PendingQueueCountSummary };
const loadBmsHandoffs = async (): Promise<BmsQueueCounts> => {
  const items = await getBmsOperationalHandoffs();
  return {
    odometerEvidence: { count: items.filter((item) => item.handoffType === "TRIP_ODOMETER").length, hasMore: false },
    handoffs: { count: items.filter((item) => item.handoffType !== "TRIP_ODOMETER").length, hasMore: false },
  };
};

export function useDashboardData(scope: string, fuelEnabled: boolean, predictionsEnabled: boolean, requestsEnabled: boolean, vehicleQueuesEnabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const fleet = useDashboardResource<VmmsDashboardData>(scope, loadFleet, true, attempt, "Fleet data");
  const fuel = useDashboardResource<FuelAnomalyRecord[]>(scope, loadFuel, fuelEnabled, attempt, "Fuel anomalies");
  const predictions = useDashboardResource<Awaited<ReturnType<typeof getMaintenancePredictions>>>(scope, loadPredictions, predictionsEnabled, attempt, "Maintenance predictions");
  const registration = useDashboardResource<PendingQueueCountSummary>(scope, loadRegistration, vehicleQueuesEnabled, attempt, "Truck registration");
  const retirement = useDashboardResource<PendingQueueCountSummary>(scope, loadRetirement, vehicleQueuesEnabled, attempt, "VRMS retirement");
  const odometer = useDashboardResource<PendingQueueCountSummary>(scope, loadOdometer, vehicleQueuesEnabled, attempt, "Odometer review");
  const bmsHandoffs = useDashboardResource<BmsQueueCounts>(scope, loadBmsHandoffs, requestsEnabled, attempt, "Trip handoffs");
  const requestErrors = [[registration.error, "Truck registration"], [retirement.error, "VRMS retirement"], [odometer.error, "Odometer review"], [bmsHandoffs.error, "Trip handoffs"]].flatMap(([message, label]) => message ? [label] : []);
  const requests: Resource<{ registration: PendingQueueCountSummary | null; retirement: PendingQueueCountSummary | null; odometer: PendingQueueCountSummary | null; bmsHandoffs: BmsQueueCounts | null }> = {
    data: requestsEnabled ? { registration: registration.data, retirement: retirement.data, odometer: odometer.data, bmsHandoffs: bmsHandoffs.data } : null,
    error: requestErrors.length ? `These review counts could not be updated: ${requestErrors.join(", ")}.` : null,
    updatedAt: [registration.updatedAt, retirement.updatedAt, odometer.updatedAt, bmsHandoffs.updatedAt].filter((value): value is Date => Boolean(value)).sort((a,b) => b.getTime()-a.getTime())[0] ?? null,
    loading: requestsEnabled && (registration.loading || retirement.loading || odometer.loading || bmsHandoffs.loading),
  };
  return { snapshot: { fleet, fuel, predictions, requests }, loading: fleet.loading, refreshing: fleet.refreshing, refresh: () => setAttempt((value) => value + 1) };
}
