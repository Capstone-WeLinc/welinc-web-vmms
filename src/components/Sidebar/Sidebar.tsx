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
import type { UserRecord } from "../../lib/mocks/vmmsMocks";
import Modal from "../ui/Modal";
import { getFuelAnomalies } from "../../lib/api/fuelService";
import {
  getBmsOperationalHandoffs,
  getMaintenanceSchedules,
  getPendingMaintenanceScheduleExtensionCount,
  getPendingVrmsOdometerReviewCountSummary,
  getPendingVrmsRetirementRequestCountSummary,
  getPendingVrmsVehicleRegisterRequests,
} from "../../lib/api/vmmsApi";
import { canSeeVmmsNavigationPath } from "../../lib/utils/permissions";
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
}

interface NavGroup {
  category: string;
  icon: LucideIcon;
  items: NavItem[];
}

type AttentionCount = { count: number; hasMore?: boolean };

const formatAttentionCount = ({ count, hasMore = false }: AttentionCount) =>
  count > 99 ? "99+" : `${count}${hasMore ? "+" : ""}`;

const navGroups: NavGroup[] = [
  {
    category: "Overview",
    icon: LayoutDashboard,
    items: [
      { label: "Dashboard", icon: LayoutDashboard, path: "/dashboard" },
      { label: "Analytics", icon: BrainCircuit, path: "/ai-analytics" },
    ],
  },
  {
    category: "Assets",
    icon: Building2,
    items: [
      { label: "Fleet Vehicles", icon: Truck, path: "/vehicles" },
      { label: "Service Garages", icon: Warehouse, path: "/garages" },
      { label: "Outsourced Providers", icon: Building2, path: "/outsourced-providers" },
    ],
  },
  {
    category: "Operations",
    icon: CalendarClock,
    items: [
      { label: "Requests & reviews", icon: ClipboardCheck, path: "/requests-reviews" },
      { label: "Scheduling", icon: CalendarClock, path: "/maintenance-scheduling" },
      { label: "Work Orders", icon: Wrench, path: "/work-orders" },
      { label: "Checklists", icon: ClipboardCheck, path: "/checklist-templates" },
      { label: "Service Logs", icon: ClipboardList, path: "/maintenance-logs" },
      { label: "Reports", icon: FileBarChart2, path: "/reports" },
    ],
  },
  {
    category: "Finance",
    icon: CircleDollarSign,
    items: [
      { label: "Fuel Management", icon: Fuel, path: "/fuel-management" },
      { label: "Maintenance Costing", icon: CircleDollarSign, path: "/maintenance-costing" },
    ],
  },
  {
    category: "Administration",
    icon: Settings2,
    items: [
      { label: "Settings", icon: Settings2, path: "/settings" },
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
  `flex h-10 w-full items-center rounded-md text-sm font-medium tracking-tight outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-white/70 ${collapsed ? "justify-center px-0" : "justify-start gap-3 px-2.5"}`;

function VmmsTitleMark() {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#f4c400] font-bold text-[#0f1445]">
      W
    </span>
  );
}

function WeLincFooterMark() {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#252a54]">
      <svg viewBox="0 0 24 20" width="20" height="17" fill="none">
        <path d="M3 17 9 3M9 17l6-14M15 17l6-14" stroke="#f4c400" strokeWidth="3.5" strokeLinecap="square" />
      </svg>
    </span>
  );
}

function SidebarIdentity({ user, collapsed }: { user?: UserRecord | null; collapsed: boolean }) {
  const role = user ? roleLabels[user.role] : "Fleet maintenance";

  return (
    <div
      role="group"
      aria-label={collapsed ? `VMMS, ${role}` : undefined}
      title={collapsed ? `VMMS · ${role}` : undefined}
      className={`flex w-full items-center gap-2.5 px-1 py-1.5 text-white ${collapsed ? "justify-center px-0" : ""}`}
    >
      <VmmsTitleMark />
      {!collapsed && (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-bold leading-5">VMMS</span>
          <span className="truncate text-[11px] font-normal text-white/65">{role}</span>
        </span>
      )}
    </div>
  );
}

function SidebarNavigation({
  groups,
  collapsed,
  onNavigate,
  attentionCounts,
  onExpandForGroup,
}: {
  groups: NavGroup[];
  collapsed: boolean;
  onNavigate?: () => void;
  attentionCounts: Record<string, AttentionCount>;
  onExpandForGroup?: () => void;
}) {
  const { pathname } = useLocation();
  const [manualOpen, setManualOpen] = useState<string[] | null>(null);
  const activeCategory = groups.find((group) =>
    group.items.some((item) => {
      const itemPath = item.path.split("?")[0];
      return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
    }),
  )?.category;
  const openCategories = manualOpen ??
    [activeCategory ?? groups[0]?.category].filter((category): category is string => Boolean(category));
  const groupId = (category: string) => `sidebar-group-${category.toLowerCase().replace(/\s+/g, "-")}`;

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {groups.map((group, groupIndex) => {
        const GroupIcon = group.icon;
        const groupAttention = group.items.reduce<AttentionCount>((total, item) => {
          const current = attentionCounts[item.path] ?? { count: 0 };
          return { count: total.count + current.count, hasMore: total.hasMore || current.hasMore };
        }, { count: 0 });
        const groupAttentionText = formatAttentionCount(groupAttention);
        return (
        <section key={group.category}>
          {collapsed ? (
            <button
              type="button"
              title={group.category}
              aria-label={groupAttention.count > 0 ? `${group.category}, ${groupAttentionText} items need action` : group.category}
              onClick={() => {
                setManualOpen([...new Set([...openCategories, group.category])]);
                onExpandForGroup?.();
              }}
              className={`relative flex size-10 w-full items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/70 ${activeCategory === group.category ? "bg-white/[0.13] text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"} ${groupIndex > 0 ? "mt-1" : ""}`}
            >
              <GroupIcon aria-hidden="true" className="size-5" strokeWidth={1.9} />
              {groupAttention.count > 0 && (
                <span aria-hidden="true" className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 py-0.5 text-[9px] font-bold leading-none text-white">
                  {groupAttentionText}
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              aria-expanded={openCategories.includes(group.category)}
              aria-controls={groupId(group.category)}
              onClick={() => {
                const nextOpenCategories = openCategories.includes(group.category)
                  ? openCategories.filter((category) => category !== group.category)
                  : [...openCategories, group.category];
                setManualOpen(nextOpenCategories);
              }}
              className={`flex min-h-10 w-full items-center justify-between rounded-md px-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-white/65 outline-none transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 ${groupIndex > 0 ? "mt-1" : ""}`}
            >
              {group.category}
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 transition-transform ${openCategories.includes(group.category) ? "rotate-180" : ""}`}
              />
            </button>
          )}
          <ul
            id={groupId(group.category)}
            hidden={collapsed || !openCategories.includes(group.category)}
            style={{ display: !collapsed && openCategories.includes(group.category) ? "flex" : "none" }}
            className="m-0 list-none flex-col gap-0.5 p-0"
          >
            {group.items.map((item) => {
              const Icon = item.icon;
              const attentionCount = attentionCounts[item.path] ?? { count: 0 };
              const attentionCountText = formatAttentionCount(attentionCount);
              const className = ({ isActive }: { isActive: boolean }) =>
                `${linkClasses(collapsed)} ${isActive ? "bg-white/[0.13] font-semibold text-white" : "text-white/[0.72] hover:bg-white/[0.08] hover:text-white"}`;
              const content = (
                <>
                  <Icon aria-hidden="true" className="size-4.5 shrink-0" strokeWidth={1.9} />
                  {!collapsed && (
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  )}
                  {!collapsed && attentionCount.count > 0 && (
                    <>
                      <span aria-hidden="true" className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                        {attentionCountText}
                      </span>
                      <span className="sr-only">{attentionCountText} items need action</span>
                    </>
                  )}
                  {collapsed && <span className="sr-only">{item.label}</span>}
                </>
              );
              return (
                <li key={item.path}>
                  {item.externalHref ? (
                    <a href={item.externalHref} target="_blank" rel="noreferrer" title={item.label} onClick={onNavigate} className={`${linkClasses(collapsed)} text-white/[0.72] hover:bg-white/[0.08] hover:text-white`}>
                      {content}
                    </a>
                  ) : (
                    <NavLink to={item.path} end={item.path === "/dashboard"} title={collapsed ? item.label : undefined} onClick={onNavigate} className={className}>
                      {content}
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
          <span className="truncate text-sm font-semibold text-white">WeLinc Logistics</span>
        </span>
      )}
      {showToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`absolute right-3 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg border border-white/35 bg-[#252a54] text-white outline-none transition-colors hover:border-white/65 hover:bg-[#343a70] focus-visible:ring-2 focus-visible:ring-white/80 ${collapsed ? "left-1/2 right-auto -translate-x-1/2" : ""}`}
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
  const visibleGroups = useMemo(
    () =>
      navGroups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => canSeeVmmsNavigationPath(item.path, currentUser)),
        }))
        .filter((group) => group.items.length > 0),
    [currentUser],
  );
  const userId = currentUser?.id ?? null;
  const canViewOperationsQueues = Boolean(currentUser && ["ADMIN", "OPERATIONS"].includes(currentUser.role));
  const canViewFuelQueue = Boolean(currentUser && ["ADMIN", "OPERATIONS", "CHIEF_MECHANIC"].includes(currentUser.role));
  const isAdmin = currentUser?.role === "ADMIN";
  const canViewVehicleQueue = canSeeVmmsNavigationPath("/requests-reviews", currentUser);
  const [attentionSnapshot, setAttentionSnapshot] = useState<{
    userId: string | null;
    counts: Record<string, AttentionCount>;
  }>({ userId: null, counts: {} });
  const attentionCounts = attentionSnapshot.userId === userId ? attentionSnapshot.counts : {};

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const refreshCounts = async () => {
      const [schedulesResult, anomaliesResult, registrationsResult, retirementsResult, odometerResult, extensionsResult, handoffsResult] = await Promise.allSettled([
        canViewOperationsQueues ? getMaintenanceSchedules() : Promise.resolve(null),
        canViewFuelQueue ? getFuelAnomalies() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsVehicleRegisterRequests() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsRetirementRequestCountSummary() : Promise.resolve(null),
        canViewVehicleQueue ? getPendingVrmsOdometerReviewCountSummary() : Promise.resolve(null),
        isAdmin ? getPendingMaintenanceScheduleExtensionCount() : Promise.resolve(0),
        canViewVehicleQueue ? getBmsOperationalHandoffs() : Promise.resolve(null),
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
          const pendingLogReviewCount = isAdmin
            ? schedules.reduce((total, task) => total +
              (isCompletedTask(task.status)
                ? (task.cancellations ?? []).filter((request) => request.reviewStatus === "PENDING").length
                : 0) +
              (task.maintenanceLogUnlockRequests ?? []).filter((request) => request.reviewStatus === "PENDING").length, 0)
            : 0;
          counts["/maintenance-scheduling"] = { count: pendingCancellationCount +
            (isAdmin && extensionsResult.status === "fulfilled" ? extensionsResult.value : 0) };
          delete counts["/work-orders"];
          if (isAdmin) counts["/maintenance-logs"] = { count: pendingLogReviewCount };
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
            count: registrationsResult.value.length + retirementsResult.value.count + odometerResult.value.count + handoffsResult.value.length,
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
  }, [canViewFuelQueue, canViewOperationsQueues, canViewVehicleQueue, isAdmin, userId]);

  return (
    <>
      <aside className={`fixed inset-y-0 left-0 z-20 hidden flex-col bg-[#0f1445] text-white transition-[width] duration-300 ease-out xl:flex ${collapsed ? "w-16" : "w-60"}`}>
        <div className={`shrink-0 pt-3 ${collapsed ? "px-2" : "px-3"}`}>
          <SidebarIdentity user={currentUser} collapsed={collapsed} />
          <hr aria-hidden="true" className="mx-0.5 mt-3.5 border-white/[0.12]" />
        </div>
        <div className={`sidebar-scrollbar-hidden flex-1 overflow-x-hidden overflow-y-auto py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${collapsed ? "px-2" : "px-3"}`}>
          <SidebarNavigation
            groups={visibleGroups}
            collapsed={collapsed}
            attentionCounts={attentionCounts}
            onExpandForGroup={() => onToggleCollapsed()}
          />
        </div>
        <SidebarFooter collapsed={collapsed} onToggle={onToggleCollapsed} />
      </aside>

      <Modal
        isOpen={Boolean(mobileOpen)}
        ariaLabel="VMMS navigation"
        onClose={() => onMobileClose?.()}
        presentation="slide-over"
        slideOverFrom="left"
        overlayClassName="!justify-start !p-0 xl:hidden"
        className="!h-full !max-w-none !w-72 !rounded-none !border-0 !bg-[#0f1445] !p-0 !text-white !shadow-2xl"
        bodyClassName="!overflow-hidden !p-0"
        showCloseButton={false}
      >
          <aside className="flex h-full w-72 max-w-[calc(100vw-2rem)] flex-col bg-[#0f1445] text-white">
            <div className="flex shrink-0 items-center gap-2 pt-3 pr-2 pl-3">
              <div className="min-w-0 flex-1"><SidebarIdentity user={currentUser} collapsed={false} /></div>
              <button type="button" aria-label="Close menu" onClick={onMobileClose} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-white outline-none hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-white/70">
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <hr aria-hidden="true" className="mx-3.5 mt-3.5 border-white/[0.12]" />
            <div className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SidebarNavigation groups={visibleGroups} collapsed={false} onNavigate={onMobileClose} attentionCounts={attentionCounts} />
            </div>
        <SidebarFooter collapsed={false} showToggle={false} />
          </aside>
      </Modal>
    </>
  );
}
