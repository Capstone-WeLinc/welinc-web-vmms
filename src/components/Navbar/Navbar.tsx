import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Grip,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  ShieldCheck,
  Settings,
  Truck,
  UserRound,
  Wrench,
  X,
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
import { useHelp } from "../../features/help/helpContext";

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

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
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

interface BreadcrumbItem {
  label: string;
  to?: string;
}

const vmmsCrumb: BreadcrumbItem = { label: "VMMMS", to: "/dashboard" };

const routeBreadcrumbs: Record<string, BreadcrumbItem[]> = {
  "/": [vmmsCrumb, { label: "Dashboard" }],
  "/login": [vmmsCrumb, { label: "Dashboard" }],
  "/dashboard": [vmmsCrumb, { label: "Dashboard" }],
  "/ai-analytics": [vmmsCrumb, { label: "Reports", to: "/reports" }, { label: "Analytics" }],
  "/vehicles": [vmmsCrumb, { label: "Vehicles" }],
  "/garages": [vmmsCrumb, { label: "Vehicles", to: "/vehicles" }, { label: "Garages" }],
  "/outsourced-providers": [vmmsCrumb, { label: "Vehicles", to: "/vehicles" }, { label: "Outsourced Providers" }],
  "/maintenance-scheduling": [vmmsCrumb, { label: "Scheduling" }],
  "/work-orders": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Work Orders" }],
  "/checklist-templates": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Checklists" }],
  "/inspection-checklists": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Checklists" }],
  "/maintenance-logs": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Service Logs" }],
  "/reports": [vmmsCrumb, { label: "Reports" }],
  "/maintenance-reports": [vmmsCrumb, { label: "Reports" }],
  "/requests-reviews": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Requests & reviews" }],
  "/bms-handoffs": [vmmsCrumb, { label: "Scheduling", to: "/maintenance-scheduling" }, { label: "Requests & reviews" }],
  "/fuel-management": [vmmsCrumb, { label: "Fuel Management" }],
  "/maintenance-costing": [vmmsCrumb, { label: "Maintenance Costing" }],
  "/audit-logs": [vmmsCrumb, { label: "Settings", to: "/settings" }, { label: "Audit Logs" }],
  "/settings": [vmmsCrumb, { label: "Settings" }],
  "/profile": [vmmsCrumb, { label: "Profile" }],
  "/admin/people": [vmmsCrumb, { label: "Settings", to: "/settings" }, { label: "Manage people" }],
};

function breadcrumbForPath(pathname: string): BreadcrumbItem[] {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  const exact = routeBreadcrumbs[normalizedPath];
  if (exact) return exact;

  const parentRoute = Object.entries(routeBreadcrumbs)
    .filter(([route]) => route !== "/" && normalizedPath.startsWith(`${route}/`))
    .sort(([left], [right]) => right.length - left.length)[0]?.[1];
  if (parentRoute) return parentRoute;

  const segment = normalizedPath.split("/").filter(Boolean).pop() ?? "dashboard";
  const label = segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return [vmmsCrumb, { label: label || "Dashboard" }];
}

export default function Navbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const currentUser = useAuthStore((state) => state.currentUser);
  const help = useHelp();
  const otherSystems = otherSystemDestinations(currentUser);
  const userId = currentUser?.id ?? null;
  const breadcrumbs = breadcrumbForPath(pathname);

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
  const notificationPopoverRef = useRef<HTMLDivElement | null>(null);
  const notificationButtonRef = useRef<HTMLButtonElement | null>(null);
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
    } catch {
      if (isCurrentRequest()) {
        setNotificationError("Couldn't load your notifications.");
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
    } catch {
      if (requestUserId.current === userId) {
        setNotificationError("Couldn't update this notification. Try again.");
      }
    }
  }, [loadNotifications, readFilter, userId]);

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
    } catch {
      if (requestUserId.current === userId) {
        setNotificationError("Couldn't mark notifications as read. Try again.");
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
    if (target.type === "FUEL_MANAGEMENT" || notification.eventCode === "FUEL_ESCALATION") {
      const params = new URLSearchParams();
      params.set("period", "all");
      if (target.id) params.set("record", target.id);
      setActionToast(target.id ? "Opening the related fuel record." : "Opening all fuel records.");
      setIsNotificationsOpen(false);
      navigate(`/fuel-management?${params.toString()}`);
    } else if (target.type === "MAINTENANCE_SCHEDULE") {
      if (notification.eventCode?.startsWith("MAINTENANCE_LOG_") && target.id) {
        setIsNotificationsOpen(false);
        setActionToast("Opening the related maintenance log.");
        navigate(`/maintenance-logs/${encodeURIComponent(target.id)}`);
        return;
      }
      const params = new URLSearchParams();
      if (searchTerm) params.set("search", searchTerm);
      setIsNotificationsOpen(false);
      if (/^(assigned work order cancelled|schedule cancellation approved|maintenance log void approved)$/i.test(notification.title)) {
        params.set("status", "Cancelled");
        setActionToast(searchTerm ? `Opening the cancelled work order ${searchTerm} in Maintenance Logs.` : "Opening cancelled work orders in Maintenance Logs.");
        navigate(`/maintenance-logs?${params.toString()}`);
      } else if (/^schedule extension requested$/i.test(notification.title)) {
        params.set("queue", "schedule-extensions");
        setActionToast("Opening pending schedule extension requests.");
        navigate(`/requests-reviews?${params.toString()}`);
      } else if (/^schedule extension (approved|rejected)$/i.test(notification.title)) {
        if (target.id) params.set("schedule", target.id);
        setActionToast("Opening the work order and extension history.");
        navigate(`/work-orders${params.size ? `?${params.toString()}` : ""}`);
      } else {
        setActionToast(searchTerm ? `Searching schedules for ${searchTerm}.` : "Opening Maintenance Scheduling.");
        navigate(`/maintenance-scheduling${params.size ? `?${params.toString()}` : ""}`);
      }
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

  const closeNotifications = useCallback(() => {
    setIsNotificationsOpen(false);
    setNotificationView("inbox");
  }, []);

  useEffect(() => {
    if (!isNotificationsOpen || isNarrowNotificationView) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Element && !notificationPopoverRef.current?.contains(event.target) && !event.target.closest("#vmms-notifications-panel")) {
        closeNotifications();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeNotifications();
        notificationButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isNotificationsOpen, isNarrowNotificationView, closeNotifications]);

  return (
    <>
      {actionToast && <ToastNotification type="info" message={actionToast} />}
      <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b border-[var(--color-border)] bg-white px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open menu"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-primary)] outline-none transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30 xl:hidden"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1.5 text-body">
            {breadcrumbs.map((breadcrumb, index) => (
              <li key={`${breadcrumb.label}-${index}`} className={`flex min-w-0 items-center gap-1.5 ${index === breadcrumbs.length - 1 ? "" : "shrink-0 max-sm:hidden"}`}>
                {index > 0 && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--color-text-secondary)]" />}
                {breadcrumb.to && index < breadcrumbs.length - 1 ? (
                  <Link
                    to={breadcrumb.to}
                    className="truncate rounded-sm text-[var(--color-text-secondary)] outline-none transition-colors hover:text-[var(--color-text-primary)] hover:underline focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
                  >
                    {breadcrumb.label}
                  </Link>
                ) : (
                  <span
                    aria-current={index === breadcrumbs.length - 1 ? "page" : undefined}
                    className={`min-w-0 truncate ${index === breadcrumbs.length - 1 ? "font-medium text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"}`}
                  >
                    {breadcrumb.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>

        <div ref={notificationPopoverRef} className="relative">
          <button
            ref={notificationButtonRef}
            type="button"
            aria-expanded={isNotificationsOpen}
            aria-haspopup="dialog"
            aria-controls="vmms-notifications-panel"
            onClick={() => {
              if (!isNotificationsOpen) {
                touchedNotificationIdsRef.current.clear();
                setReadFilter("UNREAD");
                setExpandedNotificationGroups(new Set());
                setNotificationView("inbox");
              }
              setIsNotificationsOpen((open) => !open);
            }}
            title="Notifications"
            aria-label={`Notifications${visibleUnreadCount ? `, ${visibleUnreadCount} unread` : ""}`}
            className="relative inline-flex size-10 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
          >
            <Bell size={18} strokeWidth={1.8} aria-hidden="true" />
            {visibleUnreadCount > 0 && (
              <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-brand-primary)] px-1 text-caption font-semibold tabular-nums text-white ring-2 ring-white">
                {visibleUnreadCount > 99 ? "99+" : visibleUnreadCount}
              </span>
            )}
          </button>
        </div>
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
              className="flex size-10 items-center justify-center rounded-full text-[var(--color-text-primary)] outline-none transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
            >
              <Grip aria-hidden="true" className="size-5" />
            </button>
            {isSystemSwitcherOpen && (
              <div id="system-switcher-menu" role="dialog" aria-label="Switch system" className="absolute right-0 top-full z-50 mt-2 w-[min(27rem,calc(100vw-1.5rem))] rounded-2xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-3 shadow-pop">
                <div className="flex items-center px-2 pb-2.5 pt-1">
                  <span className="flex-1 text-body font-semibold text-[var(--color-text-secondary)]">Switch to</span>
                  <a
                    href={switchSystemUrl()}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 text-body font-semibold text-[var(--color-brand-primary)] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
                  >
                    <LayoutGrid aria-hidden="true" className="size-3.5" />
                    Launcher
                  </a>
                </div>
                <div className="flex flex-col gap-2">
                  <Link
                    to="/dashboard"
                    aria-current="page"
                    className="flex items-center gap-3 rounded-xl border-2 border-[var(--color-brand-primary)] bg-[var(--color-info-bg)] px-3 py-2.5 text-left text-[var(--color-text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-primary)] text-white">
                      <Truck aria-hidden="true" className="size-5" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body font-semibold">VMMMS</span>
                      <span className="truncate text-caption text-[var(--color-text-secondary)]">Maintenance schedules and fleet operations</span>
                    </span>
                    <span className="rounded-md bg-[var(--color-brand-primary)] px-2 py-0.5 text-caption font-semibold text-white">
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
                        className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] px-3.5 py-3 text-left text-[var(--color-text-primary)] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]">
                          <SystemIcon aria-hidden="true" className="size-5" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-body font-semibold">{system.code}</span>
                          <span className="truncate text-caption text-[var(--color-text-secondary)]">{system.description}</span>
                        </span>
                        {roleTag && (
                          <span className="rounded-md bg-[var(--color-info-bg)] px-2 py-0.5 text-caption font-semibold text-[var(--color-brand-primary)]">
                            {roleTag}
                          </span>
                        )}
                      </a>
                    );
                  })}
                  {canOpenSuiteManagement(currentUser) && (
                    <a
                      href={`${PORTAL_URL || ""}/admin`}
                      className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] px-3.5 py-3 text-left text-[var(--color-text-primary)] outline-none hover:bg-[var(--color-card-bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]">
                        <ShieldCheck aria-hidden="true" className="size-5" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-body font-semibold">Suite management</span>
                        <span className="truncate text-caption text-[var(--color-text-secondary)]">Users and permissions</span>
                      </span>
                      <span className="rounded-md bg-[var(--color-info-bg)] px-2 py-0.5 text-caption font-semibold text-[var(--color-brand-primary)]">Admin</span>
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
              className="flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]/30"
            >
              {getProfilePictureUrl(currentUser.profilePicture) ? (
                <img
                  src={getProfilePictureUrl(currentUser.profilePicture)!}
                  alt=""
                  aria-hidden="true"
                  className="size-10 rounded-full object-cover transition-opacity hover:opacity-90"
                />
              ) : (
                <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-[var(--color-brand-primary)] text-caption font-semibold text-white transition-opacity hover:opacity-90">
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
                className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1.5 shadow-pop"
              >
                <div className="border-b border-[var(--color-divider)] px-3 py-2.5">
                  <p className="truncate text-body font-semibold text-[var(--color-text-primary)]">{currentUser.name}</p>
                  <p className="truncate text-caption text-[var(--color-text-secondary)]">{currentUser.email}</p>
                </div>
                <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); navigate("/profile"); }} className="mt-1 flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]">
                  <UserRound className="size-4" aria-hidden="true" /> Your profile
                </button>
                {help?.steps.length ? (
                  <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); help.openWelcome(); }} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-body text-[var(--color-text-primary)] hover:bg-[var(--color-card-bg-hover)]">
                    <ListChecks className="size-4" aria-hidden="true" /> Getting started
                  </button>
                ) : null}
                <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); setIsLogoutModalOpen(true); }} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-body text-[var(--color-brand-danger)] hover:bg-[var(--color-error-bg)]">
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
        message="VMMMS could not reach the sign-in service, so your session may still be active. Check your connection and try again."
        onClose={() => setIsSignOutErrorOpen(false)}
        size="sm"
        footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setIsSignOutErrorOpen(false)}>Stay here</Button><Button onClick={retrySignOut}>Try again</Button></div>}
      />

      {isNarrowNotificationView ? <Modal
        isOpen={isNotificationsOpen}
        ariaLabel={notificationView === "settings" ? "Notification settings" : "Notifications"}
        showCloseButton={false}
        onClose={closeNotifications}
        size="lg"
        presentation="slide-over"
        slideOverFrom="right"
        bodyClassName="!p-0 !overflow-hidden flex min-h-0 flex-1"
        overlayClassName="!z-[90] !items-end !justify-center !p-0 sm:!items-stretch sm:!justify-end"
        className="!h-[85dvh] !max-h-[85dvh] !w-full !max-w-none !rounded-t-2xl !rounded-b-none !p-0 flex flex-col overflow-hidden sm:!h-full sm:!max-h-full sm:!w-3/4 sm:!max-w-sm sm:!rounded-l-2xl sm:!rounded-t-none sm:!rounded-r-none"
      >
        {notificationView === "settings" ? <NotificationPreferencesPanel userId={userId ?? ""} role={currentUser?.role} onBack={() => setNotificationView("inbox")} onClose={closeNotifications} /> : <div id="vmms-notifications-panel" className="relative flex min-h-0 flex-1 flex-col text-left">
          <div className="shrink-0 space-y-3 border-b border-[var(--color-divider)] px-4 pt-3 pb-3">
            <span aria-hidden="true" className="mx-auto mb-1 block h-1.5 w-10 rounded-full bg-[var(--color-border)] sm:hidden" />
            <div className="flex items-center gap-2 pr-12 sm:pr-0">
              <h2 className="min-w-0 flex-1 text-subheading font-semibold leading-[1.35] text-[var(--color-text-primary)]">Notifications</h2>
              <button type="button" onClick={() => void markAllNotificationsAsRead()} disabled={visibleUnreadCount === 0 || isMarkingAllRead} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-body font-semibold text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50">
                <CheckCheck className="size-4" aria-hidden="true" />
                {isMarkingAllRead ? "Marking read..." : "Mark all read"}
              </button>
              <button type="button" onClick={() => setNotificationView("settings")} aria-label="Notification settings" title="Notification settings" className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
                <Settings className="size-4" aria-hidden="true" />
              </button>
              {isNarrowNotificationView && <button type="button" onClick={closeNotifications} aria-label="Close notifications" className="absolute right-2 top-2 inline-flex size-10 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]"><X className="size-5" aria-hidden="true" /></button>}
            </div>
            <div className="inline-flex h-9 max-w-full shrink-0 items-center gap-0.5 self-start rounded-lg bg-[var(--color-page-bg)] p-[3px]" role="group" aria-label="Show">
                {([['UNREAD', 'Unread'], ['ALL', 'All']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={readFilter === value} onClick={() => { notificationRevisionRef.current += 1; touchedNotificationIdsRef.current.clear(); setExpandedNotificationGroups(new Set()); notificationQueryRef.current = JSON.stringify([userId, value]); setReadFilter(value); }} className={`inline-flex h-full items-center justify-center whitespace-nowrap rounded-md px-3 text-body transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-page-bg)] ${readFilter === value ? "bg-[var(--color-card-bg)] font-semibold text-[var(--color-brand-primary)]" : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"}`}>
                    {label}
                  </button>
                ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {isLoadingNotifications && visibleNotifications.length > 0 ? (
            <p role="status" className="px-4 pt-3 text-caption text-[var(--color-text-secondary)]">
              Updating notifications...
            </p>
          ) : null}
          {visibleError ? (
            <div role="alert" className="flex items-center gap-3 border-b border-[var(--color-divider)] px-4 py-3 text-body text-[var(--color-text-primary)]">
              <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]"><AlertTriangle className="size-4" /></span>
              <span className="min-w-0 flex-1">{visibleError}</span>
              <button type="button" onClick={() => void loadNotifications()} className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">
                Retry
              </button>
            </div>
          ) : null}
          {isLoadingNotifications && visibleNotifications.length === 0 ? (
            <ul aria-label="Loading notifications" className="flex flex-col">
              {[0, 1, 2].map((row) => <li key={row} className="flex gap-3 border-b border-[var(--color-divider)] px-4 py-3 last:border-b-0"><span className="mt-2 size-2 animate-pulse rounded-full bg-[var(--color-divider)]" /><span className="flex min-w-0 flex-1 flex-col gap-2"><span className="h-5 w-40 animate-pulse rounded bg-[var(--color-divider)]" /><span className="h-4 w-full animate-pulse rounded bg-[var(--color-divider)]" /><span className="h-4 w-3/4 animate-pulse rounded bg-[var(--color-divider)]" /></span></li>)}
            </ul>
          ) : visibleError && visibleNotifications.length === 0 ? null : visibleNotifications.length === 0 ? (
            <div role="status" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]"><Bell className="size-5" /></span>
              <p className="text-body font-semibold text-[var(--color-text-primary)]">
                {readFilter === "UNREAD" ? "You're all caught up" : "No notifications yet"}
              </p>
              <p className="text-small leading-[1.45] text-[var(--color-text-secondary)]">{readFilter === "UNREAD" ? "New assignments, maintenance, fuel, and review updates appear here." : "When VMMMS has an update for you, it appears here."}</p>
            </div>
          ) : (
            <ul className="flex flex-col">
              {visibleNotificationGroups.map((group) => {
                const notification = group.items[0];
                const critical = notification.severity.toUpperCase() === "CRITICAL";
                const actionable = hasKnownAction(notification.actionTarget);
                const unreadCount = group.items.filter((item) => !item.isRead).length;
                const expanded = expandedNotificationGroups.has(group.key);
                return (
                  <li key={group.key} className="group/notification relative border-t border-[var(--color-divider)] first:border-t-0">
                    <div className="flex items-start gap-1 pr-2">
                    <button
                      type="button"
                      onClick={() => {
                        group.items.filter((item) => !item.isRead).forEach((item) => void markNotificationAsRead(item));
                        openNotification(notification, false);
                      }}
                      disabled={notification.isRead && !actionable}
                      aria-label={`${critical ? "Critical alert. " : ""}${notification.title}. ${notification.message}. ${unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"} in this group. ` : "Read."}${actionable ? " Open related item." : unreadCount ? " Mark as read." : ""}`}
                        className="group flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-3 pr-3 pl-5 text-left transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-default disabled:opacity-100"
                    >
                      {unreadCount > 0 ? <span aria-hidden="true" className="absolute top-1/2 left-2 size-1.5 -translate-y-1/2 rounded-full bg-[var(--color-brand-primary)]" /> : null}
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className={`break-words text-body leading-normal ${unreadCount ? "font-semibold" : "font-medium"} ${critical ? "text-[var(--color-brand-danger)]" : "text-[var(--color-text-primary)]"}`}>
                            {notification.title}
                          </span>
                        <span className="line-clamp-2 break-words text-small leading-[1.45] text-[var(--color-text-secondary)]">
                          {notification.message}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption leading-[1.4] text-[var(--color-text-secondary)]">
                          {actionable ? <span className="font-medium text-[var(--color-text-secondary)]">Open related item</span> : null}
                          {group.items.length > 1 ? <span className="font-medium text-[var(--color-text-secondary)]">{group.items.length} updates</span> : null}
                        </span>
                      </span>
                      <time dateTime={notification.createdAt} title={notification.createdAt} className="shrink-0 self-start pt-px text-caption tabular-nums text-[var(--color-text-secondary)]">
                        {formatNotificationTime(notification.createdAt)}
                      </time>
                    </button>
                    {group.items.length > 1 ? <button type="button" aria-expanded={expanded} aria-controls={`notification-group-${group.key}`} aria-label={expanded ? "Hide notification updates" : `Show ${group.items.length} notification updates`} onClick={() => toggleNotificationGroup(group)} className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]"><ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" /></button> : null}
                    </div>
                    {expanded && group.items.length > 1 ? <ul id={`notification-group-${group.key}`} className="border-t border-[var(--color-divider)] bg-[var(--color-page-bg)] pl-5">
                      {group.items.slice(1).map((item) => {
                        return <li key={`${item.source}-${item.id}`} className="border-b border-[var(--color-divider)] last:border-b-0">
                          <div className="flex items-start gap-2 px-4 py-3">
                            <button type="button" onClick={() => openNotification(item)} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg px-1 py-1 text-left transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)]">
                              <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${item.isRead ? "bg-transparent" : "bg-[var(--color-brand-primary)]"}`} />
                              <span className="min-w-0 flex-1"><span className={`block text-body ${item.isRead ? "font-medium" : "font-semibold"} text-[var(--color-text-primary)]`}>{item.title}</span><span className="mt-1 block line-clamp-2 break-words text-small leading-[1.45] text-[var(--color-text-secondary)]">{item.message}</span><time dateTime={item.createdAt} className="mt-1 block text-caption text-[var(--color-text-secondary)]">{formatNotificationTime(item.createdAt)}</time></span>
                            </button>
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
              className="min-h-10 w-full rounded-lg border border-[var(--color-border)] px-4 py-2 text-body font-semibold text-[var(--color-brand-primary)] transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
            >
              {isLoadingMore ? "Loading..." : "Load older notifications"}
            </button>
          ) : null}
          </div>
        </div>}
      </Modal> : isNotificationsOpen ? <div id="vmms-notifications-panel" role="dialog" aria-label={notificationView === "settings" ? "Notification settings" : "Notifications"} className="fixed right-4 top-[72px] z-[90] flex h-[min(560px,calc(100dvh-88px))] max-h-[calc(100dvh-88px)] w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] shadow-pop">
        {notificationView === "settings" ? <NotificationPreferencesPanel userId={userId ?? ""} role={currentUser?.role} onBack={() => setNotificationView("inbox")} onClose={closeNotifications} /> : <div className="relative flex min-h-0 flex-1 flex-col text-left">
          <div className="shrink-0 space-y-3 border-b border-[var(--color-divider)] px-4 pt-4 pb-3">
            <div className="flex items-center gap-2 pr-12 sm:pr-0">
              <h2 className="min-w-0 flex-1 text-subheading font-semibold leading-[1.35] text-[var(--color-text-primary)]">Notifications</h2>
              <button type="button" onClick={() => void markAllNotificationsAsRead()} disabled={visibleUnreadCount === 0 || isMarkingAllRead} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-body font-semibold text-[var(--color-brand-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50">
                <CheckCheck className="size-4" aria-hidden="true" />
                {isMarkingAllRead ? "Marking read..." : "Mark all read"}
              </button>
              <button type="button" onClick={() => setNotificationView("settings")} aria-label="Notification settings" title="Notification settings" className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">
                <Settings className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="inline-flex h-10 max-w-full shrink-0 items-center gap-0.5 self-start rounded-lg bg-[var(--color-page-bg)] p-[3px]" role="group" aria-label="Show">
              {([['UNREAD', 'Unread'], ['ALL', 'All']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={readFilter === value} onClick={() => { notificationRevisionRef.current += 1; touchedNotificationIdsRef.current.clear(); setExpandedNotificationGroups(new Set()); notificationQueryRef.current = JSON.stringify([userId, value]); setReadFilter(value); }} className={`inline-flex h-full items-center justify-center whitespace-nowrap rounded-md px-3 text-body transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-page-bg)] ${readFilter === value ? "bg-[var(--color-card-bg)] font-semibold text-[var(--color-brand-primary)]" : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"}`}>{label}</button>)}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {isLoadingNotifications && visibleNotifications.length > 0 && <p role="status" className="px-4 pt-3 text-caption text-[var(--color-text-secondary)]">Updating notifications...</p>}
            {visibleError ? <div role="alert" className="flex items-center gap-3 border-b border-[var(--color-divider)] px-4 py-3 text-body text-[var(--color-text-primary)]"><span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]"><AlertTriangle className="size-4" /></span><span className="min-w-0 flex-1">{visibleError}</span><button type="button" onClick={() => void loadNotifications()} className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-card-bg-hover)]">Retry</button></div> : null}
            {isLoadingNotifications && visibleNotifications.length === 0 ? (
              <ul aria-label="Loading notifications" className="flex flex-col">{[0, 1, 2].map((row) => <li key={row} className="flex gap-3 border-b border-[var(--color-divider)] px-4 py-3"><span className="mt-2 size-2 animate-pulse rounded-full bg-[var(--color-divider)]" /><span className="flex min-w-0 flex-1 flex-col gap-2"><span className="h-5 w-40 animate-pulse rounded bg-[var(--color-divider)]" /><span className="h-4 w-full animate-pulse rounded bg-[var(--color-divider)]" /></span></li>)}</ul>
            ) : visibleError && visibleNotifications.length === 0 ? null : visibleNotifications.length === 0 ? (
              <div role="status" className="flex flex-col items-center gap-3 px-6 py-10 text-center"><span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-[var(--color-info-bg)] text-[var(--color-brand-primary)]"><Bell className="size-5" /></span><p className="text-body font-semibold text-[var(--color-text-primary)]">{readFilter === "UNREAD" ? "You're all caught up" : "No notifications yet"}</p><p className="text-small leading-[1.45] text-[var(--color-text-secondary)]">{readFilter === "UNREAD" ? "New assignments, maintenance, fuel, and review updates appear here." : "When VMMMS has an update for you, it appears here."}</p></div>
            ) : (
              <ul className="flex flex-col">
                {visibleNotificationGroups.map((group) => {
                  const notification = group.items[0];
                  const critical = notification.severity.toUpperCase() === "CRITICAL";
                  const actionable = hasKnownAction(notification.actionTarget);
                  const unreadCount = group.items.filter((item) => !item.isRead).length;
                  const expanded = expandedNotificationGroups.has(group.key);
                  return <li key={group.key} className="group/notification relative border-t border-[var(--color-divider)] first:border-t-0">
                    <div className="flex items-start gap-1 pr-2">
                      <button
                        type="button"
                        onClick={() => { group.items.filter((item) => !item.isRead).forEach((item) => void markNotificationAsRead(item)); openNotification(notification, false); }}
                        disabled={notification.isRead && !actionable}
                        aria-label={`${critical ? "Critical alert. " : ""}${notification.title}. ${notification.message}. ${unreadCount ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"} in this group. ` : "Read."}${actionable ? " Open related item." : unreadCount ? " Mark as read." : ""}`}
                        className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-3 pr-3 pl-5 text-left transition-colors hover:bg-[var(--color-card-bg-hover)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-default disabled:opacity-100"
                      >
                        {unreadCount > 0 ? <span aria-hidden="true" className="absolute top-1/2 left-2 size-1.5 -translate-y-1/2 rounded-full bg-[var(--color-brand-primary)]" /> : null}
                        <span className="flex min-w-0 flex-1 flex-col gap-1"><span className={`break-words text-body leading-normal ${unreadCount ? "font-semibold" : "font-medium"} ${critical ? "text-[var(--color-brand-danger)]" : "text-[var(--color-text-primary)]"}`}>{notification.title}</span><span className="line-clamp-2 break-words text-small leading-[1.45] text-[var(--color-text-secondary)]">{notification.message}</span><span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-[var(--color-text-secondary)]">{actionable && <span>Open related item</span>}{group.items.length > 1 && <span>{group.items.length} updates</span>}</span></span>
                        <time dateTime={notification.createdAt} title={notification.createdAt} className="shrink-0 self-start pt-px text-caption tabular-nums text-[var(--color-text-secondary)]">{formatNotificationTime(notification.createdAt)}</time>
                      </button>
                      {group.items.length > 1 && <button type="button" aria-expanded={expanded} aria-controls={`notification-group-${group.key}`} aria-label={expanded ? "Hide notification updates" : `Show ${group.items.length} notification updates`} onClick={() => toggleNotificationGroup(group)} className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"><ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" /></button>}
                    </div>
                    {expanded && group.items.length > 1 && <ul id={`notification-group-${group.key}`} className="border-t border-[var(--color-divider)] bg-[var(--color-page-bg)] pl-5">{group.items.slice(1).map((item) => <li key={`${item.source}-${item.id}`} className="border-b border-[var(--color-divider)] last:border-b-0"><button type="button" onClick={() => openNotification(item)} className="flex min-w-0 w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--color-card-bg-hover)]"><span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${item.isRead ? "bg-transparent" : "bg-[var(--color-brand-primary)]"}`} /><span className="min-w-0 flex-1"><span className="block text-body font-medium text-[var(--color-text-primary)]">{item.title}</span><span className="mt-1 block line-clamp-2 break-words text-small text-[var(--color-text-secondary)]">{item.message}</span><time dateTime={item.createdAt} className="mt-1 block text-caption text-[var(--color-text-secondary)]">{formatNotificationTime(item.createdAt)}</time></span></button></li>)}</ul>}
                  </li>;
                })}
              </ul>
            )}
            {visibleNextCursor && <button type="button" onClick={() => void loadNotifications(visibleNextCursor, true)} disabled={isLoadingMore} className="min-h-10 w-full rounded-lg border border-[var(--color-border)] px-4 py-2 text-body font-semibold text-[var(--color-brand-primary)]">{isLoadingMore ? "Loading..." : "Load older notifications"}</button>}
          </div>
        </div>}
      </div> : null}
    </>
  );
}
