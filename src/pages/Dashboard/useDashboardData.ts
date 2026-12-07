import { useEffect, useState } from "react";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import { getFuelAnomalies, type FuelAnomalyRecord } from "../../lib/api/fuelService";
import {
  getMaintenancePredictions,
  getPendingVrmsOdometerReviewCount,
  getPendingVrmsRetirementRequestCount,
  getPendingVrmsVehicleRegisterRequests,
} from "../../lib/api/vmmsApi";

type Resource<T> = { data: T | null; error: string | null; updatedAt: Date | null };
type Counts = { registration: number; retirement: number; odometer: number };
type Snapshot = {
  scope: string;
  fleet: Resource<VmmsDashboardData>;
  fuel: Resource<FuelAnomalyRecord[]>;
  predictions: Resource<Awaited<ReturnType<typeof getMaintenancePredictions>>>;
  requests: Resource<Counts | null>;
};

function settle<T>(result: PromiseSettledResult<T>, previous: Resource<T> | undefined, label: string): Resource<T> {
  return result.status === "fulfilled"
    ? { data: result.value, error: null, updatedAt: new Date() }
    : { data: previous?.data ?? null, updatedAt: previous?.updatedAt ?? null,
        error: `${label} could not be updated.${previous?.updatedAt ? " Showing the last loaded data." : " Retry to load this section."}` };
}

/** One visible-tab request at a time; old account/retry responses never commit. */
export function useDashboardData(scope: string, fuelEnabled: boolean, predictionsEnabled: boolean, requestsEnabled: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busyScope, setBusyScope] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) timer = window.setTimeout(run, 30_000);
    };
    async function run() {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      setBusyScope(scope);
      const [fleet, fuel, predictions, requests] = await Promise.allSettled([
        getVmmsDashboardData(),
        fuelEnabled ? getFuelAnomalies() : Promise.resolve([]),
        predictionsEnabled ? getMaintenancePredictions() : Promise.resolve([]),
        requestsEnabled ? Promise.all([
          getPendingVrmsVehicleRegisterRequests(), getPendingVrmsRetirementRequestCount(), getPendingVrmsOdometerReviewCount(),
        ]).then(([registration, retirement, odometer]) => ({ registration: registration.length, retirement, odometer })) : Promise.resolve(null),
      ]);
      if (stopped) return;
      setSnapshot((previous) => {
        const current = previous?.scope === scope ? previous : null;
        return {
          scope,
          fleet: settle(fleet, current?.fleet, "Fleet data"),
          fuel: settle(fuel, current?.fuel, "Fuel anomalies"),
          predictions: settle(predictions, current?.predictions, "Maintenance predictions"),
          requests: settle(requests, current?.requests, "Requests and reviews"),
        };
      });
      inFlight = false;
      setBusyScope(null);
      schedule();
    }
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void run();
    };
    timer = window.setTimeout(run, 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scope, fuelEnabled, predictionsEnabled, requestsEnabled, attempt]);

  const current = snapshot?.scope === scope ? snapshot : null;
  return { snapshot: current, loading: !current, refreshing: busyScope === scope, refresh: () => setAttempt((value) => value + 1) };
}
