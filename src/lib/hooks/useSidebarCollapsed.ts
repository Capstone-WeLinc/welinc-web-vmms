import { useState } from "react";

function readCollapsed(key: string) {
  try {
    return localStorage.getItem(key) === "collapsed";
  } catch {
    return false;
  }
}

/** Saves the navigation width choice per user, matching the Suite Admin sidebar. */
export function useSidebarCollapsed(userId?: string | null) {
  const key = `welinc:sidebar:${userId ?? "anonymous"}`;
  const [state, setState] = useState(() => ({ key, collapsed: readCollapsed(key) }));

  if (state.key !== key) {
    setState({ key, collapsed: readCollapsed(key) });
  }

  const toggle = () => {
    const collapsed = !state.collapsed;
    setState({ key, collapsed });
    try {
      localStorage.setItem(key, collapsed ? "collapsed" : "expanded");
    } catch {
      // Keep the current session usable when browser storage is unavailable.
    }
  };

  return { collapsed: state.collapsed, toggle };
}
