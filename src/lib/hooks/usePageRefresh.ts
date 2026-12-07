import { useEffectEvent, useLayoutEffect, useRef } from "react";

type PageRefreshOptions = {
  ready: boolean;
  paused?: boolean;
  pageKey?: string;
  intervalMs?: number;
};

/**
 * Fetch without changing page state, then return a synchronous commit function.
 * Like VRMS, keep loaded content on failure and discard results when the page
 * changes or editing starts. Initial loads and explicit retries belong to the page.
 */
export function usePageRefresh(
  fetchUpdate: () => Promise<() => void>,
  { ready, paused = false, pageKey = "", intervalMs = 60_000 }: PageRefreshOptions,
) {
  const fetchLatest = useEffectEvent(fetchUpdate);
  const inFlight = useRef(false);

  useLayoutEffect(() => {
    if (!ready || paused) return;
    let stopped = false;
    let failures = 0;
    let timer: number | undefined;

    const schedule = () => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) {
        timer = window.setTimeout(run, intervalMs * (failures >= 3 ? 3 : 1));
      }
    };
    async function run() {
      if (stopped || document.hidden) return;
      if (inFlight.current) {
        schedule();
        return;
      }
      inFlight.current = true;
      try {
        const commit = await fetchLatest();
        if (!stopped) commit();
        failures = 0;
      } catch {
        // A background failure must never replace loaded content with an error page.
        failures += 1;
      } finally {
        inFlight.current = false;
        schedule();
      }
    }
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void run();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ready, paused, pageKey, intervalMs]);
}
