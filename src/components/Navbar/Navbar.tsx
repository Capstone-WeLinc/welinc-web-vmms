import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  FileText,
  Fuel,
  Grip,
  LayoutGrid,
  LogOut,
  Menu,
  ShieldCheck,
  Settings,
  Truck,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button, ConfirmationModal, Modal, ToastNotification } from "../ui";
import { fetchJSON } from "../../lib/api/httpClient";
import { useAuthStore } from "../../store/authStore";
import { PORTAL_URL, signOut } from "../../lib/session/session";
import {
  canOpenSuiteManagement,
  canSwitchSystem,
  openSystemUrl,
  otherSystemDestinations,
  switchSystemUrl,
  systemRoleTag,
  type SystemCatalog,
} from "../../lib/session/switchSystem";
import { getProfilePictureUrl } from "../../lib/utils/profilePicture";
import { showDesktopNotification } from "../../lib/notifications/desktopPopups";
import NotificationPreferencesPanel from "./NotificationPreferencesPanel";

interface NotificationRecord {
  id: string;
  source: "general" | "maintenance";
  category: "MAINTENANCE" | "FUEL" | "REPORT" | "INTEGRATION" | "GENERAL";
  eventCode?: string | null;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
  actionTarget: { type: string; id: string | null } | null;
}

interface NotificationInboxResponse {
  items: NotificationRecord[];
  nextCursor: string | null;
  counts: { total: number; unread: number };
}

interface NotificationGroup {
  key: string;
  items: NotificationRecord[];
}

const categoryMeta: Record<
  NotificationRecord["category"],
  { label: string; className: string; icon: LucideIcon }
> = {
  MAINTENANCE: { label: "Maintenance", className: "bg-indigo-50 text-indigo-800", icon: Wrench },
  FUEL: { label: "Fuel", className: "bg-amber-50 text-amber-900", icon: Fuel },
  REPORT: { label: "Report", className: "bg-blue-50 text-blue-800", icon: FileText },
  INTEGRATION: { label: "Event", className: "bg-violet-50 text-violet-800", icon: ArrowLeftRight },
  GENERAL: { label: "General", className: "bg-slate-100 text-slate-700", icon: Bell },
};

function hasKnownAction(target: NotificationRecord["actionTarget"]): boolean {
  if (!target) return false;
  return target.type === "MAINTENANCE_SCHEDULE" || target.type === "FUEL_MANAGEMENT" || target.type === "REPORTS" || target.type === "BMS_HANDOFF";
}

function getNotificationSearchTerm(notification: NotificationRecord): string {
  const text = `${notification.title} ${notification.message}`;
  const workOrderNumber = text.match(/\bWO[-\s]?\d{6,}(?:[-\s]?\d+)?\b/i)?.[0];
  if (workOrderNumber) return workOrderNumber;
  const vehiclePlate = text.match(/\b[A-Z]{2,3}[-\s]?\d{3,4}\b/i)?.[0];
  if (vehiclePlate) return vehiclePlate.replace(/\s+/g, " ").trim();
  return notification.message.trim() || notification.title.trim();
}

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function mergeNotifications(...groups: NotificationRecord[][]): NotificationRecord[] {
  const byKey = new Map<string, NotificationRecord>();
  for (const notification of groups.flat()) {
    byKey.set(`${notification.source}:${notification.id}`, notification);
  }
  return [...byKey.values()].sort((left, right) =>
    Date.parse(right.createdAt) - Date.parse(left.createdAt)
    || right.id.localeCompare(left.id)
    || left.source.localeCompare(right.source),
  );
}

function groupNotifications(items: NotificationRecord[]): NotificationGroup[] {
  const groups = new Map<string, NotificationRecord[]>();
  for (const item of items) {
    const target = item.actionTarget;
    const key = target?.id ? `${target.type}:${target.id}` : `${item.source}:${item.id}`;
    const current = groups.get(key) ?? [];
    current.push(item);
    groups.set(key, current);
  }
  return Array.from(groups, ([key, groupedItems]) => ({ key, items: groupedItems }));
}

function matchesNotificationFilters(notification: NotificationRecord, readState: string) {
  if (readState === "UNREAD" && notification.isRead) return false;
  if (readState === "READ" && !notification.isRead) return false;
  return true;
}

const routeMeta: Record<string, { group: string; label: string }> = {
  "/dashboard": { group: "Overview", label: "Dashboard" },
  "/ai-analytics": { group: "Overview", label: "Analytics" },
  "/vehicles": { group: "Assets", label: "Fleet Vehicles" },
  "/garages": { group: "Assets", label: "Service Garages" },
  "/outsourced-providers": { group: "Assets", label: "Outsourced Providers" },
  "/maintenance-scheduling": { group: "Operations", label: "Scheduling" },
  "/work-orders": { group: "Operations", label: "Work Orders" },
  "/checklist-templates": { group: "Operations", label: "Checklists" },
  "/maintenance-logs": { group: "Operations", label: "Service Logs" },
  "/reports": { group: "Operations", label: "Reports" },
  "/requests-reviews": { group: "Operations", label: "Requests & reviews" },
  "/fuel-management": { group: "Finance", label: "Fuel Management" },
  "/maintenance-costing": { group: "Finance", label: "Maintenance Costing" },
  "/audit-logs": { group: "Administration", label: "Audit Logs" },
  "/settings": { group: "Administration", label: "Settings" },
  "/profile": { group: "Account", label: "Profile" },
};

function breadcrumbForPath(pathname: string): { group: string; label: string } {
  const exact = routeMeta[pathname];
  if (exact) return exact;

  const parentRoute = Object.entries(routeMeta)
    .filter(([route]) => pathname.startsWith(`${route}/`))
    .sort(([left], [right]) => right.length - left.length)[0]?.[1];
  if (parentRoute) return parentRoute;

  const segment = pathname.split("/").filter(Boolean).pop() ?? "dashboard";
  const label = segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return { group: "VMMS", label: label || "Dashboard" };
}

export default function Navbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const currentUser = useAuthStore((state) => state.currentUser);
  const otherSystems = otherSystemDestinations(currentUser);
  const userId = currentUser?.id ?? null;
  const { group: currentGroup, label: currentLabel } = breadcrumbForPath(pathname);

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notificationView, setNotificationView] = useState<"inbox" | "settings">("inbox");
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationUserId, setNotificationUserId] = useState(userId);
  const [actionToast, setActionToast] = useState("");
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isSystemSwitcherOpen, setIsSystemSwitcherOpen] = useState(false);
  const [systemCatalog, setSystemCatalog] = useState<SystemCatalog[]>([]);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [isSignOutErrorOpen, setIsSignOutErrorOpen] = useState(false);
  const [isNarrowNotificationView, setIsNarrowNotificationView] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 639px)").matches);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const systemSwitcherRef = useRef<HTMLDivElement | null>(null);
  const systemCatalogRequestedRef = useRef(false);
  const accountMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const systemSwitcherButtonRef = useRef<HTMLButtonElement | null>(null);
  const [readFilter, setReadFilter] = useState("UNREAD");
  const [expandedNotificationGroups, setExpandedNotificationGroups] = useState<Set<string>>(() => new Set());
  const requestUserId = useRef(userId);
  const touchedNotificationIdsRef = useRef(new Set<string>());
  const seenNotificationIdsRef = useRef(new Set<string>());
  const notificationInitialLoadUserIdRef = useRef<string | null>(null);
  const openNotificationRef = useRef<(notification: NotificationRecord) => void>(() => undefined);
  const queryKey = JSON.stringify([userId, readFilter]);
  const notificationQueryRef = useRef(queryKey);
  const notificationRevisionRef = useRef(0);
  const loadMoreInFlightRef = useRef(false);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 639px)");
    const update = () => setIsNarrowNotificationView(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!isSystemSwitcherOpen || systemCatalogRequestedRef.current) return;
    systemCatalogRequestedRef.current = true;
    void fetchJSON<{ systems?: SystemCatalog[] }>("/auth/systems")
      .then((answer) => {
        setSystemCatalog(Array.isArray(answer.systems) ? answer.systems : []);
      })
      .catch(() => {
        systemCatalogRequestedRef.current = false;
      });
  }, [isSystemSwitcherOpen]);

  const loadNotifications = useCallback(async (
    cursor?: string,
    append = false,
    preserveLoadedPages = false,
    query = { readState: readFilter },
  ) => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      setNextCursor(null);
      return;
    }
    if (append && loadMoreInFlightRef.current) return;
    if (append) loadMoreInFlightRef.current = true;
    const requestQuery = JSON.stringify([userId, query.readState]);
    const requestRevision = notificationRevisionRef.current;
    const isCurrentRequest = () => requestUserId.current === userId
      && notificationQueryRef.current === requestQuery
      && notificationRevisionRef.current === requestRevision;

    try {
      if (append) setIsLoadingMore(true);
      else setIsLoadingNotifications(true);
      setNotificationError(null);
      const params = new URLSearchParams({ limit: "30", readState: query.readState });
      if (cursor) params.set("cursor", cursor);
      const response = await fetchJSON<NotificationInboxResponse>(`/notifications/inbox?${params.toString()}`);
      if (!response || !Array.isArray(response.items) || !response.counts
        || !Number.isFinite(response.counts.total) || !Number.isFinite(response.counts.unread)) {
        throw new Error("The notification service returned an invalid inbox response.");
      }
      if (!isCurrentRequest()) return;
      if (!append && document.visibilityState === "hidden" && notificationInitialLoadUserIdRef.current === userId) {
        response.items.forEach((item) => {
          const key = `${item.source}:${item.id}`;
          if (!item.isRead && !seenNotificationIdsRef.current.has(key)) {
            showDesktopNotification(item, () => openNotificationRef.current(item));
          }
        });
      }
      response.items.forEach((item) => {
        seenNotificationIdsRef.current.add(`${item.source}:${item.id}`);
        if (seenNotificationIdsRef.current.size > 500) {
          const oldest = seenNotificationIdsRef.current.values().next().value;
          if (oldest) seenNotificationIdsRef.current.delete(oldest);
        }
      });
      if (!append) notificationInitialLoadUserIdRef.current = userId;
      setNotifications((current) => {
        if (append || preserveLoadedPages) {
          const retained = current.filter((item) => matchesNotificationFilters(item, query.readState)
            || (query.readState === "UNREAD" && touchedNotificationIdsRef.current.has(`${item.source}:${item.id}`)));
          return mergeNotifications(retained, response.items);
        }
        return response.items;
      });
      setUnreadCount(response.counts.unread);
      if (!preserveLoadedPages) setNextCursor(response.nextCursor);
      else setNextCursor((current) => current ?? response.nextCursor);
    } catch (error) {
      if (isCurrentRequest()) {
        setNotificationError(error instanceof Error ? error.message : "Unable to load notifications.");
      }
    } finally {
      if (append) loadMoreInFlightRef.current = false;
      if (isCurrentRequest()) {
        setIsLoadingNotifications(false);
        setIsLoadingMore(false);
      }
    }
  }, [readFilter, userId]);

  useEffect(() => {
    const userChanged = requestUserId.current !== userId;
    requestUserId.current = userId;
    notificationQueryRef.current = queryKey;
    if (userChanged) {
      touchedNotificationIdsRef.current.clear();
      seenNotificationIdsRef.current.clear();
      notificationInitialLoadUserIdRef.current = null;
      setNotificationUserId(userId);
      setNotifications([]);
      setUnreadCount(0);
      setNextCursor(null);
      setNotificationError(null);
    }
    if (!userId) return;
    const initialLoad = window.setTimeout(() => void loadNotifications(), 0);
    const refreshInbox = () => void loadNotifications(undefined, false, true);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refreshInbox();
    };
    const interval = window.setInterval(refreshInbox, 15_000);
    window.addEventListener("focus", refreshInbox);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshInbox);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [userId, loadNotifications, queryKey]);

  const markNotificationAsRead = useCallback(async (notification: NotificationRecord) => {
    notificationRevisionRef.current += 1;
    try {
      const result = await fetchJSON<{ updated: number }>(
        `/notifications/inbox/${notification.source}/${notification.id}/read`,
        {
          method: "PATCH",
        },
      );
      if (requestUserId.current !== userId) return;
      setNotificationError(null);
      setNotifications((current) => current.flatMap((item) => {
        if (item.id !== notification.id || item.source !== notification.source) return [item];
        if (readFilter === "UNREAD" && !touchedNotificationIdsRef.current.has(`${item.source}:${item.id}`)) return [];
        return [{ ...item, isRead: true }];
      }));
      if (!notification.isRead && result.updated > 0) {
        setUnreadCount((current) => Math.max(0, current - 1));
      }
      void loadNotifications(undefined, false, true);
    } catch (error) {
      if (requestUserId.current === userId) {
        setNotificationError(error instanceof Error ? error.message : "Unable to mark the notification as read.");
      }
    }
  }, [loadNotifications, readFilter, userId]);

  const markNotificationAsUnread = async (notification: NotificationRecord) => {
    notificationRevisionRef.current += 1;
    try {
      const result = await fetchJSON<{ updated: number; counts: { unread: number } }>(
        `/notifications/inbox/${notification.source}/${notification.id}/unread`,
        { method: "PATCH" },
      );
      if (requestUserId.current !== userId) return;
      touchedNotificationIdsRef.current.add(`${notification.source}:${notification.id}`);
      setNotificationError(null);
      setNotifications((current) => current.map((item) => item.id === notification.id && item.source === notification.source
        ? { ...item, isRead: false }
        : item));
      setUnreadCount(result.counts.unread);
      void loadNotifications(undefined, false, true);
    } catch {
      if (requestUserId.current === userId) {
        setNotificationError("Could not update this notification. Try again.");
      }
    }
  };

  const markAllNotificationsAsRead = async () => {
    if (!userId || isMarkingAllRead || visibleUnreadCount === 0) return;

    notificationRevisionRef.current += 1;
    setIsMarkingAllRead(true);
    try {
      await fetchJSON<{ updated: number }>("/notifications/inbox/read-all", { method: "PATCH" });
      if (requestUserId.current !== userId) return;
      notifications.forEach((notification) => touchedNotificationIdsRef.current.add(`${notification.source}:${notification.id}`));
      setNotifications((current) => current.map((notification) => ({ ...notification, isRead: true })));
      setUnreadCount(0);
      setNotificationError(null);
      void loadNotifications(undefined, false, true);
    } catch (error) {
      if (requestUserId.current === userId) {
        setNotificationError(error instanceof Error ? error.message : "Unable to mark notifications as read.");
      }
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  const hasCurrentUserData = notificationUserId === userId;
  const visibleNotifications = hasCurrentUserData ? notifications : [];
  const visibleUnreadCount = hasCurrentUserData ? unreadCount : 0;
  const visibleNextCursor = hasCurrentUserData ? nextCursor : null;
  const visibleError = hasCurrentUserData ? notificationError : null;
  const visibleNotificationGroups = groupNotifications(visibleNotifications);

  const rememberGroup = (group: NotificationGroup) => {
    group.items.forEach((item) => touchedNotificationIdsRef.current.add(`${item.source}:${item.id}`));
  };

  const toggleNotificationGroup = (group: NotificationGroup) => {
    rememberGroup(group);
    setExpandedNotificationGroups((current) => {
      const next = new Set(current);
      if (next.has(group.key)) next.delete(group.key);
      else next.add(group.key);
      return next;
    });
  };

  useEffect(() => {
    if (!isAccountMenuOpen && !isSystemSwitcherOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setIsAccountMenuOpen(false);
      if (!systemSwitcherRef.current?.contains(event.target as Node)) setIsSystemSwitcherOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsAccountMenuOpen(false);
        setIsSystemSwitcherOpen(false);
        if (isAccountMenuOpen) accountMenuButtonRef.current?.focus();
        else if (isSystemSwitcherOpen) systemSwitcherButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isAccountMenuOpen, isSystemSwitcherOpen]);

  useEffect(() => {
    if (isAccountMenuOpen) {
      accountMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    }
  }, [isAccountMenuOpen]);

  useEffect(() => {
    if (isSystemSwitcherOpen) {
      systemSwitcherRef.current?.querySelector<HTMLAnchorElement>("a[href]")?.focus();
    }
  }, [isSystemSwitcherOpen]);

  useEffect(() => {
    // Route changes intentionally close transient navigation menus.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsAccountMenuOpen(false);
    setIsSystemSwitcherOpen(false);
  }, [pathname]);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    const result = await signOut();
    setIsSigningOut(false);
    setIsLogoutModalOpen(false);
    if (result === "failed") setIsSignOutErrorOpen(true);
  };

  const retrySignOut = () => {
    setIsSignOutErrorOpen(false);
    void handleSignOut();
  };

  useEffect(() => {
    if (!actionToast) return;
    const timeout = window.setTimeout(() => setActionToast(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [actionToast]);

  const openNotification = useCallback((notification: NotificationRecord, markRead = true) => {
    const target = notification.actionTarget;
    const searchTerm = getNotificationSearchTerm(notification);
    if (markRead && !notification.isRead) {
      void markNotificationAsRead(notification);
      if (!hasKnownAction(target)) setActionToast("Notification marked as read.");
    }
    if (!target) {
      return;
    }
    if (target.type === "MAINTENANCE_SCHEDULE") {
      const params = new URLSearchParams();
      if (searchTerm) params.set("search", searchTerm);
      setIsNotificationsOpen(false);
      if (/^schedule extension requested$/i.test(notification.title)) {
        params.set("queue", "extensions");
        setActionToast("Opening pending schedule extension requests.");
        navigate(`/maintenance-scheduling?${params.toString()}`);
      } else if (/^schedule extension (approved|rejected)$/i.test(notification.title)) {
        if (target.id) params.set("schedule", target.id);
        setActionToast("Opening the work order and extension history.");
        navigate(`/work-orders${params.size ? `?${params.toString()}` : ""}`);
      } else {
        setActionToast(searchTerm ? `Searching schedules for ${searchTerm}.` : "Opening Maintenance Scheduling.");
        navigate(`/maintenance-scheduling${params.size ? `?${params.toString()}` : ""}`);
      }
    } else if (target.type === "FUEL_MANAGEMENT") {
      const params = new URLSearchParams();
      params.set("period", "all");
      if (target.id) params.set("record", target.id);
      setActionToast(target.id ? "Opening the related fuel record." : "Opening all fuel records.");
      setIsNotificationsOpen(false);
      navigate(`/fuel-management?${params.toString()}`);
    } else if (target.type === "REPORTS") {
      setIsNotificationsOpen(false);
      setActionToast("Opening Maintenance Reports.");
      navigate("/reports");
    } else if (target.type === "BMS_HANDOFF" && target.id) {
      setIsNotificationsOpen(false);
      setActionToast("Opening the BMS review item.");
      navigate(`/requests-reviews?queue=bms-handoffs&handoff=${encodeURIComponent(target.id)}`);
    }
  }, [markNotificationAsRead, navigate]);

  useEffect(() => {
    openNotificationRef.current = (notification) => openNotification(notification);
  }, [openNotification]);

  const closeNotifications = () => {
    setIsNotificationsOpen(false);
    setNotificationView("inbox");
  };

  return (
    <>
      {actionToast && <ToastNotification type="info" message={actionToast} />}
      <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b border-[var(--color-border)] bg-white px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open menu"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-primary)] outline-none transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30 xl:hidden"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex items-center gap-1.5 text-sm">
            <li className="text-[var(--color-text-secondary)] max-sm:hidden">{currentGroup}</li>
            <li aria-hidden="true" className="text-[var(--color-text-secondary)] max-sm:hidden">
              <ChevronRight className="size-4" />
            </li>
            <li
              aria-current="page"
              className="truncate font-medium text-[var(--color-text-primary)]"
            >
              {currentLabel}
            </li>
          </ol>
        </nav>

        <button
          type="button"
          onClick={() => {
            touchedNotificationIdsRef.current.clear();
            setReadFilter("UNREAD");
            setExpandedNotificationGroups(new Set());
            setNotificationView("inbox");
            setIsNotificationsOpen(true);
          }}
          title="Notifications"
          aria-label={`Notifications${visibleUnreadCount ? `, ${visibleUnreadCount} unread` : ""}`}
          className="relative inline-flex size-10 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
        >
          <Bell size={18} strokeWidth={1.8} aria-hidden="true" />
          {visibleUnreadCount > 0 && (
            <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-brand-primary)] px-1 text-xs font-semibold tabular-nums text-white ring-2 ring-white">
              {visibleUnreadCount > 99 ? "99+" : visibleUnreadCount}
            </span>
          )}
        </button>
        {canSwitchSystem(currentUser) && (
          <div className="relative" ref={systemSwitcherRef}>
            <button
              ref={systemSwitcherButtonRef}
              type="button"
              aria-label="Switch system"
              aria-expanded={isSystemSwitcherOpen}
              aria-haspopup="dialog"
              aria-controls="system-switcher-menu"
              onClick={() => setIsSystemSwitcherOpen((open) => !open)}
              className="flex size-10 items-center justify-center rounded-full text-[var(--color-text-primary)] outline-none transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
            >
              <Grip aria-hidden="true" className="size-5" />
            </button>
            {isSystemSwitcherOpen && (
              <div id="system-switcher-menu" role="dialog" aria-label="Switch system" className="absolute right-0 top-full z-50 mt-2 w-[min(27rem,calc(100vw-1.5rem))] rounded-2xl border border-[var(--color-border)] bg-white p-3 shadow-xl">
                <div className="flex items-center px-2 pb-2.5 pt-1">
                  <span className="flex-1 text-sm font-semibold text-[var(--color-text-secondary)]">Switch to</span>
                  <a
                    href={switchSystemUrl()}
                    className="flex h-8 items-center gap-1.5 rounded-full border border-[var(--color-border)] px-3 text-sm font-semibold text-[#1a1f6e] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
                  >
                    <LayoutGrid aria-hidden="true" className="size-3.5" />
                    Launcher
                  </a>
                </div>
                <div className="flex flex-col gap-2">
                  <Link
                    to="/dashboard"
                    aria-current="page"
                    className="flex items-center gap-3 rounded-2xl border-2 border-[#1a1f6e] bg-[#f1f3f8] px-3 py-2.5 text-left text-[var(--color-text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1a1f6e] text-[#e8b800]">
                      <Truck aria-hidden="true" className="size-5" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-semibold">VMMS</span>
                      <span className="truncate text-xs text-[var(--color-text-secondary)]">Maintenance schedules and fleet operations</span>
                    </span>
                    <span className="rounded-md bg-[#1a1f6e] px-2 py-0.5 text-xs font-semibold text-white">
                      You are here
                    </span>
                  </Link>
                  {otherSystems.map((system) => {
                    const SystemIcon = system.code === "BMS" ? CalendarCheck : Wrench;
                    const roleTag = systemRoleTag(currentUser, system.code, systemCatalog);
                    return (
                      <a
                        key={system.code}
                        href={openSystemUrl(system.code)}
                        className="flex items-center gap-3 rounded-2xl border border-[var(--color-border)] px-3.5 py-3 text-left text-[var(--color-text-primary)] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#eef0fa] text-[#1a1f6e]">
                          <SystemIcon aria-hidden="true" className="size-5" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-semibold">{system.code}</span>
                          <span className="truncate text-xs text-[var(--color-text-secondary)]">{system.description}</span>
                        </span>
                        {roleTag && (
                          <span className="rounded-md bg-[#eef0fa] px-2 py-0.5 text-xs font-semibold text-[#1a1f6e]">
                            {roleTag}
                          </span>
                        )}
                      </a>
                    );
                  })}
                  {canOpenSuiteManagement(currentUser) && (
                    <a
                      href={`${PORTAL_URL || ""}/admin`}
                      className="flex items-center gap-3 rounded-2xl border border-[var(--color-border)] px-3.5 py-3 text-left text-[var(--color-text-primary)] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#eef0fa] text-[#1a1f6e]">
                        <ShieldCheck aria-hidden="true" className="size-5" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-semibold">Suite management</span>
                        <span className="truncate text-xs text-[var(--color-text-secondary)]">Users and permissions</span>
                      </span>
                      <span className="rounded-md bg-[#eef0fa] px-2 py-0.5 text-xs font-semibold text-[#1a1f6e]">Admin</span>
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {currentUser && (
          <div ref={accountMenuRef} className="relative">
            <button
              ref={accountMenuButtonRef}
              type="button"
              onClick={() => setIsAccountMenuOpen((open) => !open)}
              aria-expanded={isAccountMenuOpen}
              aria-haspopup="menu"
              aria-controls="account-menu"
              aria-label={`Account menu for ${currentUser.name || currentUser.email}`}
              className="flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#1a1f6e]/30"
            >
              {getProfilePictureUrl(currentUser.profilePicture) ? (
                <img
                  src={getProfilePictureUrl(currentUser.profilePicture)!}
                  alt=""
                  aria-hidden="true"
                  className="size-10 rounded-full object-cover transition-opacity hover:opacity-90"
                />
              ) : (
                <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-[#1a1f6e] text-xs font-semibold text-white transition-opacity hover:opacity-90">
                  {(currentUser.name || currentUser.email || "AD").split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
                </span>
              )}
            </button>
            {isAccountMenuOpen && (
              <div
                id="account-menu"
                role="menu"
                aria-label="Account menu"
                onKeyDown={(event) => {
                  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
                  const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
                  let nextIndex: number | null = null;
                  if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
                  if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
                  if (event.key === "Home") nextIndex = 0;
                  if (event.key === "End") nextIndex = items.length - 1;
                  if (nextIndex !== null && items.length > 0) {
                    event.preventDefault();
                    items[nextIndex]?.focus();
                  }
                }}
                className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 shadow-xl"
              >
                <div className="border-b border-[var(--color-divider)] px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">{currentUser.name}</p>
                  <p className="truncate text-xs text-[var(--color-text-secondary)]">{currentUser.email}</p>
                </div>
                <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); navigate("/profile"); }} className="mt-1 flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]">
                  <UserRound className="size-4" aria-hidden="true" /> Your profile
                </button>
                <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); setIsLogoutModalOpen(true); }} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-red-700 hover:bg-red-50">
                  <LogOut className="size-4" aria-hidden="true" /> Sign out
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <ConfirmationModal
        isOpen={isLogoutModalOpen}
        busy={isSigningOut}
        title="Confirm Sign Out"
        message="Are you sure you want to sign out of your account?"
        onConfirm={() => void handleSignOut()}
        onCancel={() => setIsLogoutModalOpen(false)}
        confirmLabel="Sign Out"
        variant="danger"
      />
      <Modal
        isOpen={isSignOutErrorOpen}
        title="Couldn't sign out"
        message="VMMS could not reach the sign-in service, so your session may still be active. Check your connection and try again."
        onClose={() => setIsSignOutErrorOpen(false)}
        size="sm"
        footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setIsSignOutErrorOpen(false)}>Stay here</Button><Button onClick={retrySignOut}>Try again</Button></div>}
      />

      <Modal
        isOpen={isNotificationsOpen}
        title={
          notificationView === "settings" ? (
            <span className="flex min-w-0 items-center gap-2">
              <button type="button" onClick={() => setNotificationView("inbox")} aria-label="Back to notifications" className="-ml-2 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#070b45]"><ArrowLeft className="size-5" aria-hidden="true" /></button>
              <span>Notification settings</span>
            </span>
          ) : (
            <span>Notifications</span>
          )
        }
        onClose={closeNotifications}
        size="lg"
        presentation={isNarrowNotificationView ? "slide-over" : "dialog"}
        slideOverFrom="right"
        bodyClassName={notificationView === "inbox" ? "!p-0 !overflow-hidden flex min-h-0" : "!p-0 !overflow-y-auto"}
        overlayClassName={isNarrowNotificationView ? "!items-stretch !justify-end !p-0" : "!items-start !justify-end !bg-transparent !p-0"}
        className={isNarrowNotificationView
          ? "!h-full !max-h-full !w-full !max-w-none !rounded-none !p-0 flex flex-col overflow-hidden"
          : "!fixed !right-4 !top-[72px] !m-0 !h-[min(620px,calc(100dvh-88px))] !max-h-[calc(100dvh-88px)] !w-[400px] !max-w-[calc(100vw-2rem)] !rounded-xl !p-0 flex flex-col overflow-hidden"}
      >
        {notificationView === "settings" ? <div className="px-5 py-4"><NotificationPreferencesPanel userId={userId ?? ""} /></div> : <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 space-y-3 border-b border-[var(--color-divider)] px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto" />
              <button type="button" onClick={() => void markAllNotificationsAsRead()} disabled={visibleUnreadCount === 0 || isMarkingAllRead} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50">
                <CheckCheck className="size-4" aria-hidden="true" />
                {isMarkingAllRead ? "Marking read..." : "Mark all read"}
              </button>
              <button type="button" onClick={() => setNotificationView("settings")} aria-label="Notification settings" title="Notification settings" className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
                <Settings className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1" role="group" aria-label="Notification view">
                {([['UNREAD', 'Unread'], ['ALL', 'All']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={readFilter === value} onClick={() => { notificationRevisionRef.current += 1; touchedNotificationIdsRef.current.clear(); setExpandedNotificationGroups(new Set()); notificationQueryRef.current = JSON.stringify([userId, value]); setReadFilter(value); }} className={`min-h-9 rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-brand-primary)] ${readFilter === value ? "bg-[var(--color-brand-primary)] text-white" : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"}`}>
                    {label}
                  </button>
                ))}
              </div>

            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {isLoadingNotifications && visibleNotifications.length > 0 ? (
            <p role="status" className="text-xs text-[var(--color-text-secondary)]">
              Updating notifications...
            </p>
          ) : null}
          {visibleError ? (
            <div role="alert" className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between">
              <span className="break-words">{visibleError}</span>
              <button type="button" onClick={() => void loadNotifications()} className="shrink-0 self-start font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800 sm:self-auto">
                Retry
              </button>
            </div>
          ) : null}
          {isLoadingNotifications && visibleNotifications.length === 0 ? (
            <p role="status" aria-live="polite" className="py-8 text-center text-sm text-[var(--color-text-secondary)]">
              Loading notifications...
            </p>
          ) : visibleError && visibleNotifications.length === 0 ? null : visibleNotifications.length === 0 ? (
            <div role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-5 py-10 text-center">
              <Bell className="mx-auto size-6 text-[var(--color-text-secondary)]" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-[var(--color-text-primary)]">
                {readFilter === "UNREAD" ? "You're all caught up" : "No notifications yet"}
              </p>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{readFilter === "UNREAD" ? "New maintenance, fuel, review, and report alerts appear here." : "When VMMS has an update for you, it appears here."}</p>

            </div>
          ) : (
            <ul className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
              {visibleNotificationGroups.map((group) => {
                const notification = group.items[0];
                const critical = notification.severity.toUpperCase() === "CRITICAL";
                const actionable = hasKnownAction(notification.actionTarget);
                const category = categoryMeta[notification.category];
                const CategoryIcon = category.icon;
                const unreadCount = group.items.filter((item) => !item.isRead).length;
                const expanded = expandedNotificationGroups.has(group.key);
                return (
                  <li key={group.key} className="border-b border-[var(--color-divider)] last:border-b-0">
                    <div className="flex items-start gap-1 pr-2">
                    <button
                      type="button"
                      onClick={() => {
                        group.items.filter((item) => !item.isRead).forEach((item) => void markNotificationAsRead(item));
                        openNotification(notification, false);
                      }}
                      disabled={notification.isRead && !actionable}
                      aria-label={`${critical ? "Critical alert. " : ""}${notification.title}. ${notification.message}. ${unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"} in this group. ` : "Read."}${actionable ? " Open related item." : unreadCount ? " Mark as read." : ""}`}
                      className={`group flex min-w-0 flex-1 items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-default disabled:opacity-100 ${
                        unreadCount ? "bg-[#fffaf0] hover:bg-[#fff6df]" : ""
                      }`}
                    >
                      <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${category.className}`}>
                        <CategoryIcon size={15} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className={`break-words text-sm ${unreadCount ? "font-semibold" : "font-medium"} ${critical ? "text-red-900" : "text-[var(--color-text-primary)]"}`}>
                            {notification.title}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${category.className}`}>
                            {category.label}
                          </span>
                          {critical ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-900">
                              <AlertTriangle size={12} aria-hidden="true" />
                              Critical
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-1 block break-words text-sm leading-5 text-[var(--color-text-secondary)]">
                          {notification.message}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-secondary)]">
                          <time dateTime={notification.createdAt} title={notification.createdAt}>
                            {formatNotificationDate(notification.createdAt)}
                          </time>
                          {actionable ? (
                            <span className="font-semibold text-[var(--color-brand-primary)]">Open related item</span>
                          ) : unreadCount ? (
                            <span className="font-semibold text-[var(--color-brand-primary)]">Mark as read</span>
                          ) : null}
                          {group.items.length > 1 ? <span className="font-medium text-[var(--color-text-secondary)]">{group.items.length} updates</span> : null}
                        </span>
                      </span>
                      {unreadCount ? (
                        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#d7a900]" aria-hidden="true" />
                      ) : null}
                    </button>
                    {notification.isRead ? <button type="button" onClick={() => void markNotificationAsUnread(notification)} aria-label="Mark newest notification as unread" className="mt-2 inline-flex min-h-9 shrink-0 items-center rounded-lg px-2 text-xs font-semibold text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">Mark unread</button> : null}
                    {group.items.length > 1 ? <button type="button" aria-expanded={expanded} aria-controls={`notification-group-${group.key}`} aria-label={expanded ? "Hide notification updates" : `Show ${group.items.length} notification updates`} onClick={() => toggleNotificationGroup(group)} className="mt-2 flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]"><ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" /></button> : null}
                    </div>
                    {expanded && group.items.length > 1 ? <ul id={`notification-group-${group.key}`} className="border-t border-[var(--color-divider)] bg-[var(--color-page-bg)]/50 pl-5">
                      {group.items.slice(1).map((item) => {
                        const itemCategory = categoryMeta[item.category];
                        const ItemIcon = itemCategory.icon;
                        return <li key={`${item.source}-${item.id}`} className="border-b border-[var(--color-divider)] last:border-b-0">
                          <div className="flex items-start gap-2 px-4 py-3">
                            <button type="button" onClick={() => openNotification(item)} className={`flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)] ${item.isRead ? "" : "bg-[#fffaf0]"}`}>
                              <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ${itemCategory.className}`}><ItemIcon size={14} aria-hidden="true" /></span>
                              <span className="min-w-0 flex-1"><span className={`block text-sm ${item.isRead ? "font-normal" : "font-semibold"} text-[var(--color-text-primary)]`}>{item.title}</span><span className="mt-0.5 block break-words text-sm text-[var(--color-text-secondary)]">{item.message}</span><time dateTime={item.createdAt} className="mt-1 block text-xs text-[var(--color-text-secondary)]">{formatNotificationDate(item.createdAt)}</time></span>
                              {!item.isRead ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#d7a900]" aria-label="Unread" /> : null}
                            </button>
                            {item.isRead ? <button type="button" onClick={() => void markNotificationAsUnread(item)} className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-semibold text-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">Mark unread</button> : null}
                          </div>
                        </li>;
                      })}
                    </ul> : null}
                  </li>
                );
              })}
            </ul>
          )}
          {visibleNextCursor ? (
            <button
              type="button"
              onClick={() => void loadNotifications(visibleNextCursor, true)}
              disabled={isLoadingMore}
              className="min-h-10 w-full rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-brand-primary)] transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
            >
              {isLoadingMore ? "Loading..." : "Load older notifications"}
            </button>
          ) : null}
          </div>
        </div>}
      </Modal>
    </>
  );
}
