import { useEffect, useState } from "react";
import { getVmmsDashboardData, type VmmsDashboardData } from "../../lib/api/dashboardService";
import { getFuelAnomalies, type FuelAnomalyRecord } from "../../lib/api/fuelService";
import {
  getMaintenancePredictions,
  getPendingVrmsOdometerReviewCount,
  getPendingVrmsRetirementRequestCount,
  getPendingVrmsVehicleRegisterRequests,
} from "../../lib/api/vmmsApi";

type Resource<T> = { data: T | null; error: string | null; updatedAt: Date | null; loading: boolean };
type Counts = { registration: number | null; retirement: number | null; odometer: number | null };
type Snapshot = {
  scope: string;
  fleet: Resource<VmmsDashboardData>;
  fuel: Resource<FuelAnomalyRecord[]>;
  predictions: Resource<Awaited<ReturnType<typeof getMaintenancePredictions>>>;
  requests: Resource<Counts | null>;
};

const EMPTY_COUNTS: Counts = { registration: null, retirement: null, odometer: null };

function begin<T>(previous: Resource<T> | undefined): Resource<T> {
  return {
    data: previous?.data ?? null,
    error: null,
    updatedAt: previous?.updatedAt ?? null,
    loading: true,
  };
}

function settle<T>(result: PromiseSettledResult<T>, previous: Resource<T> | undefined, label: string): Resource<T> {
  return result.status === "fulfilled"
    ? { data: result.value, error: null, updatedAt: new Date(), loading: false }
    : { data: previous?.data ?? null, updatedAt: previous?.updatedAt ?? null,
        error: `${label} could not be updated.${previous?.updatedAt ? " Showing the last loaded data." : " Retry to load this section."}`,
        loading: false };
}

/** Cancels requests from stale attempts; only the latest scoped responses commit. */
export function useDashboardData(scope: string, fuelEnabled: boolean, predictionsEnabled: boolean, requestsEnabled: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer: number | undefined;
    const controller = new AbortController();
    const schedule = () => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) timer = window.setTimeout(run, 30_000);
    };
    async function run() {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      setSnapshot((previous) => {
        const current = previous?.scope === scope ? previous : null;
        return {
          scope,
          fleet: begin(current?.fleet),
          fuel: begin(current?.fuel),
          predictions: begin(current?.predictions),
          requests: { ...begin(current?.requests), data: current?.requests.data ?? EMPTY_COUNTS },
        };
      });

      const load = <T>(
        request: Promise<T>,
        getPrevious: (current: Snapshot) => Resource<T>,
        update: (current: Snapshot, resource: Resource<T>) => Snapshot,
        label: string,
      ) => {
        const commit = (result: PromiseSettledResult<T>) => {
          if (stopped) return;
          setSnapshot((previous) => {
            const current = previous?.scope === scope ? previous : null;
            if (!current) return previous;
            return update(current, settle(result, getPrevious(current), label));
          });
        };
        return request.then(
          (value) => commit({ status: "fulfilled", value }),
          (reason: unknown) => commit({ status: "rejected", reason }),
        );
      };

      const pending: Promise<unknown>[] = [
        load(
          getVmmsDashboardData(controller.signal),
          (current) => current.fleet,
          (current, fleet) => ({ ...current, fleet }),
          "Fleet data",
        ),
        load(
          fuelEnabled ? getFuelAnomalies(undefined, undefined, controller.signal) : Promise.resolve([]),
          (current) => current.fuel,
          (current, fuel) => ({ ...current, fuel }),
          "Fuel anomalies",
        ),
        load(
          predictionsEnabled ? getMaintenancePredictions(controller.signal) : Promise.resolve([]),
          (current) => current.predictions,
          (current, predictions) => ({ ...current, predictions }),
          "Maintenance predictions",
        ),
      ];

      if (requestsEnabled) {
        let pendingReviews = 3;
        const requestErrors = new Set<string>();
        const loadReviewCount = (key: keyof Counts, label: string, request: Promise<number>) =>
          request.then(
            (count) => updateReviewCount(key, label, count),
            () => updateReviewCount(key, label, null),
          );
        const updateReviewCount = (key: keyof Counts, label: string, count: number | null) => {
          if (stopped) return;
          if (count === null) requestErrors.add(label);
          else requestErrors.delete(label);
          pendingReviews -= 1;
          setSnapshot((previous) => {
            const current = previous?.scope === scope ? previous : null;
            if (!current) return previous;
            const requests = current.requests;
            return {
              ...current,
              requests: {
                data: {
                  ...(requests.data ?? EMPTY_COUNTS),
                  ...(count === null ? {} : { [key]: count }),
                },
                error: requestErrors.size
                  ? `These review counts could not be updated: ${Array.from(requestErrors).join(", ")}.`
                  : null,
                updatedAt: count === null ? requests.updatedAt : new Date(),
                loading: pendingReviews > 0,
              },
            };
          });
        };
        pending.push(
          loadReviewCount(
            "registration",
            "Truck registration",
            getPendingVrmsVehicleRegisterRequests(controller.signal).then((items) => items.length),
          ),
          loadReviewCount(
            "retirement",
            "VRMS retirement",
            getPendingVrmsRetirementRequestCount(controller.signal),
          ),
          loadReviewCount(
            "odometer",
            "Odometer review",
            getPendingVrmsOdometerReviewCount(controller.signal),
          ),
        );
      } else {
        pending.push(load(Promise.resolve(null), (current) => current.requests, (current, requests) => ({ ...current, requests }), "Requests and reviews"));
      }

      await Promise.all(pending);
      if (stopped) return;
      inFlight = false;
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
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scope, fuelEnabled, predictionsEnabled, requestsEnabled, attempt]);

  const current = snapshot?.scope === scope ? snapshot : null;
  return {
    snapshot: current,
    loading: !current || current.fleet.loading,
    refreshing: current?.fleet.loading ?? false,
    refresh: () => setAttempt((value) => value + 1),
  };
}
