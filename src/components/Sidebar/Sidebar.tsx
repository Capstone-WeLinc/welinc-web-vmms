import { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  BrainCircuit,
  Building2,
  CalendarClock,
  ChevronDown,
  CircleDollarSign,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  Fuel,
  LayoutDashboard,
  ScrollText,
  Settings2,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { UserRecord } from "../../types/vmms";
import Modal from "../ui/Modal";
import { getFuelAnomalies, getFuelEntries } from "../../lib/api/fuelService";
import {
  getBmsOperationalHandoffs,
  getMaintenanceSchedules,
  getPendingMaintenanceScheduleExtensionCount,
  getPendingVrmsOdometerReviewCountSummary,
  getPendingVrmsRetirementRequestCountSummary,
  getPendingVrmsVehicleRegisterRequests,
} from "../../lib/api/vmmsApi";
import { canManageSchedules, canSeeVmmsNavigationPath } from "../../lib/utils/permissions";
import { MaintenanceStatus } from "../../types/maintenance";

interface SidebarProps {
  currentUser?: UserRecord | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

interface NavItem {
  label: string;
  icon: LucideIcon;
  path: string;
  externalHref?: string;
  children?: NavItem[];
}

type AttentionCount = { count: number; hasMore?: boolean };

const formatAttentionCount = ({ count, hasMore = false }: AttentionCount) =>
  count > 99 ? "99+" : `${count}${hasMore ? "+" : ""}`;

const navItems: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/dashboard" },
  {
    label: "Vehicles",
    icon: Truck,
    path: "/vehicles",
    children: [
      { label: "Garages", icon: Warehouse, path: "/garages" },
      { label: "Outsourced Providers", icon: Building2, path: "/outsourced-providers" },
    ],
  },
  {
    label: "Scheduling",
    icon: CalendarClock,
    path: "/maintenance-scheduling",
    children: [
      { label: "Requests & reviews", icon: ClipboardCheck, path: "/requests-reviews" },
      { label: "Work Orders", icon: Wrench, path: "/work-orders" },
      { label: "Checklists", icon: ClipboardCheck, path: "/checklist-templates" },
      { label: "Service Logs", icon: ClipboardList, path: "/maintenance-logs" },
    ],
  },
  { label: "Maintenance Costing", icon: CircleDollarSign, path: "/maintenance-costing" },
  { label: "Fuel Management", icon: Fuel, path: "/fuel-management" },
  {
    label: "Reports",
    icon: FileBarChart2,
    path: "/reports",
    children: [
      { label: "Analytics", icon: BrainCircuit, path: "/ai-analytics" },
    ],
  },
  {
    label: "Settings",
    icon: Settings2,
    path: "/settings",
    children: [
      {
        label: "Manage people",
        icon: Users,
        path: "/admin/people?system=VMMS",
        externalHref: `${String(import.meta.env.VITE_PORTAL_URL ?? "").replace(/\/+$/, "")}/admin/people?system=VMMS`,
      },
      { label: "Audit Logs", icon: ScrollText, path: "/audit-logs" },
    ],
  },
];

const roleLabels: Record<UserRecord["role"], string> = {
  ADMIN: "Admin",
  OPERATIONS: "Operations",
  CHIEF_MECHANIC: "Chief Mechanic",
  MECHANIC: "Mechanic",
};

const linkClasses = (collapsed: boolean) =>
  `relative flex h-10 w-full items-center rounded-md text-body font-medium tracking-tight outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-white/70 ${collapsed ? "justify-center px-0" : "justify-start gap-3 px-2.5"}`;

function VmmsTitleMark() {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-highlight)] font-bold text-[var(--color-highlight-foreground)]">
      W
    </span>
  );
}

function WeLincFooterMark() {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-sidebar-mark)]">
      <svg viewBox="0 0 24 20" width="20" height="17" fill="none">
        <path d="M3 17 9 3M9 17l6-14M15 17l6-14" stroke="var(--color-highlight)" strokeWidth="3.5" strokeLinecap="square" />
      </svg>
    </span>
  );
}

function SidebarIdentity({ user, collapsed }: { user?: UserRecord | null; collapsed: boolean }) {
  const role = user ? roleLabels[user.role] : "Fleet maintenance";

  return (
    <div
      role="group"
      aria-label={collapsed ? `VMMMS, ${role}` : undefined}
      title={collapsed ? `VMMMS · ${role}` : undefined}
      className={`flex w-full items-center gap-2.5 px-1 py-1.5 text-white ${collapsed ? "justify-center px-0" : ""}`}
    >
      <VmmsTitleMark />
      {!collapsed && (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-bold leading-5">VMMMS</span>
          <span className="truncate text-caption font-normal text-white/65">{role}</span>
        </span>
      )}
    </div>
  );
}

function SidebarNavigation({
  items,
  collapsed,
  onNavigate,
  attentionCounts,
  onExpandForItem,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
  attentionCounts: Record<string, AttentionCount>;
  onExpandForItem?: (item: NavItem) => void;
}) {
  const { pathname } = useLocation();
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});
  const matchesPath = (path: string) => {
    const basePath = path.split("?")[0];
    return pathname === basePath || pathname.startsWith(`${basePath}/`);
  };
  const itemId = (path: string) => `sidebar-subnav-${path.split("?")[0].replace(/[^a-z0-9]+/gi, "-")}`;

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const children = item.children ?? [];
        const isExpanded = openOverrides[item.path] ?? true;
        const attentionCount = [...children, item].reduce<AttentionCount>((total, entry) => {
          const current = attentionCounts[entry.path] ?? { count: 0 };
          return { count: total.count + current.count, hasMore: total.hasMore || current.hasMore };
        }, { count: 0 });
        const attentionCountText = formatAttentionCount(attentionCount);
        const itemTitle = attentionCount.count > 0
          ? `${item.label}, ${attentionCountText} items need action`
          : item.label;
        const isActive = matchesPath(item.path) && !children.some((child) => matchesPath(child.path));
        const className = `relative ${linkClasses(false)} ${isActive ? "bg-white/[0.13] font-semibold text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"}`;
        const content = (
          <>
            <Icon aria-hidden="true" className="size-4.5 shrink-0" strokeWidth={1.9} />
            {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
            {attentionCount.count > 0 && (
              <>
                <span
                  aria-hidden="true"
                  className={collapsed
                    ? "absolute right-0 top-0 z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-brand-danger)] px-1 text-small font-semibold leading-none text-white ring-2 ring-[var(--color-sidebar)]"
                    : "ml-auto inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-danger)] px-1.5 text-small font-semibold leading-none text-white"}
                >
                  {attentionCountText}
                </span>
                <span className="sr-only">{attentionCountText} items need action</span>
              </>
            )}
            {collapsed && <span className="sr-only">{item.label}</span>}
          </>
        );
        const topLink = item.externalHref ? (
          <a href={item.externalHref} target="_blank" rel="noreferrer" title={itemTitle} onClick={onNavigate} className={`${className} ${collapsed ? "justify-center px-0" : "justify-start gap-3 px-2.5"}`}>
            {content}
          </a>
        ) : collapsed && children.length > 0 ? (
          <button
            type="button"
            title={itemTitle}
            aria-label={attentionCount.count > 0 ? `${item.label}, ${attentionCountText} items need action` : item.label}
            aria-expanded={isExpanded}
            aria-controls={itemId(item.path)}
            onClick={() => {
              setOpenOverrides((current) => ({ ...current, [item.path]: true }));
              onExpandForItem?.(item);
            }}
            className={`${className} justify-center px-0`}
          >
            {content}
          </button>
        ) : (
          <NavLink to={item.path} end={children.length === 0} title={collapsed ? itemTitle : undefined} onClick={onNavigate} className={({ isActive: routeActive }) => `${linkClasses(collapsed)} ${routeActive ? "bg-white/[0.13] font-semibold text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"}`}>
            {content}
          </NavLink>
        );

        return (
          <section key={item.path} className="min-w-0">
            <div className="relative flex items-center">
              <div className="min-w-0 flex-1">{topLink}</div>
              {!collapsed && children.length > 0 && (
                <button
                  type="button"
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} ${item.label}`}
                  aria-expanded={isExpanded}
                  aria-controls={itemId(item.path)}
                  onClick={() => setOpenOverrides((current) => ({ ...current, [item.path]: !isExpanded }))}
                  className="mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-white/65 outline-none transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                </button>
              )}
            </div>
            <ul
              id={itemId(item.path)}
              hidden={collapsed || !isExpanded}
              style={{ display: !collapsed && isExpanded ? "flex" : "none" }}
              className="m-0 ml-5 list-none flex-col gap-0.5 border-l border-white/[0.16] py-1 pl-2"
            >
              {children.map((child) => {
                const ChildIcon = child.icon;
                const childAttention = attentionCounts[child.path] ?? { count: 0 };
                const childLabel = child.path.split("?")[0];
                const childContent = (
                  <>
                    <ChildIcon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.9} />
                    <span className="min-w-0 flex-1 truncate">{child.label}</span>
                    {childAttention.count > 0 && (
                      <>
                        <span aria-hidden="true" className="ml-auto inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-danger)] px-1.5 text-small font-semibold leading-none text-white">{formatAttentionCount(childAttention)}</span>
                        <span className="sr-only">{formatAttentionCount(childAttention)} items need action</span>
                      </>
                    )}
                  </>
                );
                return (
                  <li key={child.path}>
                    {child.externalHref ? (
                      <a href={child.externalHref} target="_blank" rel="noreferrer" onClick={onNavigate} className={`${linkClasses(false)} ${matchesPath(childLabel) ? "bg-white/[0.13] font-semibold text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"}`}>
                        {childContent}
                      </a>
                    ) : (
                      <NavLink to={child.path} className={({ isActive: childActive }) => `${linkClasses(false)} ${childActive ? "bg-white/[0.13] font-semibold text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"}`} onClick={onNavigate}>
                        {childContent}
                      </NavLink>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}

function SidebarFooter({
  collapsed,
  onToggle,
  showToggle = true,
}: {
  collapsed: boolean;
  onToggle?: () => void;
  showToggle?: boolean;
}) {
  return (
    <div className={`relative flex min-h-16 w-full shrink-0 items-center border-t border-white/[0.12] bg-black/15 px-3 py-2.5 ${collapsed ? "justify-center px-2" : ""}`}>
      {!collapsed && (
        <span className="flex min-w-0 flex-1 items-center gap-3 pr-12">
          <WeLincFooterMark />
          <span className="truncate text-body font-semibold text-white">WeLinc Logistics</span>
        </span>
      )}
      {showToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`absolute right-3 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg border border-white/35 bg-[var(--color-sidebar-mark)] text-white outline-none transition-colors hover:border-white/65 hover:bg-[var(--color-sidebar)] focus-visible:ring-2 focus-visible:ring-white/80 ${collapsed ? "left-1/2 right-auto -translate-x-1/2" : ""}`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none">
            <rect x="3.5" y="4" width="17" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
            <path d="M9 4.5v15" stroke="currentColor" strokeWidth="1.8" />
            <path
              d={collapsed ? "m14 9 3 3-3 3" : "m15 9-3 3 3 3"}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}

export default function Sidebar({
  currentUser,
  collapsed,
  onToggleCollapsed,
  mobileOpen = false,
  onMobileClose,
}: SidebarProps) {
  const visibleItems = useMemo(() => {
    const filterItem = (item: NavItem): NavItem[] => {
      const children = (item.children ?? []).flatMap(filterItem);
      if (canSeeVmmsNavigationPath(item.path, currentUser)) {
        return [{ ...item, children: children.length ? children : undefined }];
      }
      // If a parent page is not available to this role, keep any permitted subpages reachable.
      return children;
    };
    return navItems.flatMap(filterItem);
  }, [currentUser]);
  const userId = currentUser?.id ?? null;
  const canViewOperationsQueues = Boolean(currentUser && ["ADMIN", "OPERATIONS"].includes(currentUser.role));
  const isAdmin = currentUser?.role === "ADMIN";
  const canReviewExtensions = canManageSchedules(currentUser);
  const canViewVehicleQueue = canSeeVmmsNavigationPath("/requests-reviews", currentUser) && !isAdmin;
  const [attentionSnapshot, setAttentionSnapshot] = useState<{
    userId: string | null;
    counts: Record<string, AttentionCount>;
  }>({ userId: null, counts: {} });
  const attentionCounts = attentionSnapshot.userId === userId ? attentionSnapshot.counts : {};

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const refreshCounts = async () => {
      const [schedulesResult, anomaliesResult, registrationsResult, retirementsResult, odometerResult, extensionsResult, handoffsResult, fuelEntriesResult] = await Promise.allSettled([
        canViewOperationsQueues ? getMaintenanceSchedules() : Promise.resolve(null),
        canViewOperationsQueues ? getFuelAnomalies() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsVehicleRegisterRequests() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsRetirementRequestCountSummary() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsOdometerReviewCountSummary() : Promise.resolve(null),
        canReviewExtensions ? getPendingMaintenanceScheduleExtensionCount() : Promise.resolve(0),
        canViewVehicleQueue ? getBmsOperationalHandoffs() : Promise.resolve(null),
        isAdmin ? getFuelEntries() : Promise.resolve(null),
      ]);
      if (!active) return;

      setAttentionSnapshot((current) => {
        const counts = current.userId === userId ? { ...current.counts } : {};
        if (schedulesResult.status === "fulfilled" && schedulesResult.value) {
          const schedules = schedulesResult.value;
          const isCompletedTask = (status: MaintenanceStatus) =>
            status === MaintenanceStatus.DONE || status === MaintenanceStatus.COMPLETED;
          const pendingCancellationCount = isAdmin
            ? schedules.reduce((total, task) => total + (isCompletedTask(task.status)
              ? 0
              : (task.cancellations ?? []).filter((request) => request.reviewStatus === "PENDING").length), 0)
            : 0;
          const pendingMaintenanceVoidCount = isAdmin
            ? schedules.reduce((total, task) => total + (isCompletedTask(task.status)
              ? (task.cancellations ?? []).filter((request) => request.reviewStatus === "PENDING").length
              : 0), 0)
            : 0;
          const pendingExtensionCount = canReviewExtensions && extensionsResult.status === "fulfilled" ? extensionsResult.value : 0;
          delete counts["/work-orders"];
          if (isAdmin) {
            const pendingFuelVoids = fuelEntriesResult.status === "fulfilled" && fuelEntriesResult.value
              ? fuelEntriesResult.value.reduce((total, fillUp) => total + (fillUp.changeRequests ?? []).filter((request) => request.kind === "VOID" && request.reviewStatus === "PENDING").length, 0)
              : 0;
            counts["/requests-reviews"] = { count: pendingCancellationCount + pendingMaintenanceVoidCount + pendingExtensionCount + pendingFuelVoids };
          }
        }
        if (anomaliesResult.status === "fulfilled" && anomaliesResult.value) {
          counts["/fuel-management"] = { count: anomaliesResult.value.filter((anomaly) => String(anomaly.status).toUpperCase() === "OPEN").length };
        }
        if (
          canViewVehicleQueue &&
          registrationsResult.status === "fulfilled" &&
          registrationsResult.value &&
          retirementsResult.status === "fulfilled" &&
          retirementsResult.value !== null &&
          odometerResult.status === "fulfilled" &&
          odometerResult.value !== null &&
          handoffsResult.status === "fulfilled" &&
          handoffsResult.value !== null
        ) {
          counts["/requests-reviews"] = {
            count: registrationsResult.value.length + retirementsResult.value.count + odometerResult.value.count + handoffsResult.value.length + (canReviewExtensions && extensionsResult.status === "fulfilled" ? extensionsResult.value : 0),
            hasMore: retirementsResult.value.hasMore || odometerResult.value.hasMore,
          };
        }
        return { userId, counts };
      });
    };
    void refreshCounts();
    const interval = window.setInterval(() => void refreshCounts(), 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [canReviewExtensions, canViewOperationsQueues, canViewVehicleQueue, isAdmin, userId]);

  return (
    <>
      <aside className={`fixed inset-y-0 left-0 z-20 hidden flex-col bg-[var(--color-sidebar)] text-white transition-[width] duration-300 ease-out xl:flex ${collapsed ? "w-16" : "w-60"}`}>
        <div className={`shrink-0 pt-3 ${collapsed ? "px-2" : "px-3"}`}>
          <SidebarIdentity user={currentUser} collapsed={collapsed} />
          <hr aria-hidden="true" className="mx-0.5 mt-3.5 border-white/[0.12]" />
        </div>
        <div className={`sidebar-scrollbar-hidden flex-1 overflow-x-hidden overflow-y-auto py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${collapsed ? "px-2" : "px-3"}`}>
          <SidebarNavigation
            key={`desktop-${userId ?? "anonymous"}`}
            items={visibleItems}
            collapsed={collapsed}
            attentionCounts={attentionCounts}
            onExpandForItem={() => onToggleCollapsed()}
          />
        </div>
        <SidebarFooter collapsed={collapsed} onToggle={onToggleCollapsed} />
      </aside>

      <Modal
        isOpen={Boolean(mobileOpen)}
        ariaLabel="VMMMS navigation"
        onClose={() => onMobileClose?.()}
        presentation="slide-over"
        slideOverFrom="left"
        overlayClassName="!justify-start !p-0 xl:hidden"
        className="!h-full !max-w-none !w-72 !rounded-none !border-0 !bg-[var(--color-sidebar)] !p-0 !text-white !shadow-dialog"
        bodyClassName="!overflow-hidden !p-0"
        showCloseButton={false}
      >
          <aside className="flex h-full w-72 max-w-[calc(100vw-2rem)] flex-col bg-[var(--color-sidebar)] text-white">
            <div className="flex shrink-0 items-center gap-2 pt-3 pr-2 pl-3">
              <div className="min-w-0 flex-1"><SidebarIdentity user={currentUser} collapsed={false} /></div>
              <button type="button" aria-label="Close menu" onClick={onMobileClose} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-white outline-none hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-white/70">
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <hr aria-hidden="true" className="mx-3.5 mt-3.5 border-white/[0.12]" />
            <div className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SidebarNavigation key={`mobile-${userId ?? "anonymous"}`} items={visibleItems} collapsed={false} onNavigate={onMobileClose} attentionCounts={attentionCounts} />
            </div>
        <SidebarFooter collapsed={false} showToggle={false} />
          </aside>
      </Modal>
    </>
  );
}
