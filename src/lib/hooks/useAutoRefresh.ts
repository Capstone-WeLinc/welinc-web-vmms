import { useEffect, useRef } from "react";

type AutoRefreshOptions = {
  intervalMs?: number;
  enabled?: boolean;
};

export function useAutoRefresh(
  refresh: () => void | Promise<void>,
  { intervalMs = 60_000, enabled = true }: AutoRefreshOptions = {},
) {
  const refreshRef = useRef(refresh);
  const inFlightRef = useRef(false);
  const lastRefreshAtRef = useRef(Date.now());

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;

    const run = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (inFlightRef.current || now - lastRefreshAtRef.current < 5_000) return;

      lastRefreshAtRef.current = now;
      inFlightRef.current = true;
      void Promise.resolve()
        .then(() => refreshRef.current())
        .catch(() => undefined)
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    const interval = window.setInterval(run, intervalMs);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [enabled, intervalMs]);
}
