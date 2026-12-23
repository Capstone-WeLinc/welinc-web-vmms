import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import PageErrorBoundary from './components/PageErrorBoundary';
import Sidebar from './components/Sidebar/Sidebar';
import Navbar from './components/Navbar/Navbar';
import SessionExpiryNotice from './components/session/SessionExpiryNotice';
import { useBackend } from './lib/api/httpClient';
import { useAuthStore } from './store/authStore';
import { bootSession, PORTAL_URL } from './lib/session/session';
import { useSidebarCollapsed } from './lib/hooks/useSidebarCollapsed';
import { ToastNotification } from './components/ui/StandardTable';
import type { UiNoticeType } from './lib/utils/uiNotice';
import { canSeeVmmsNavigationPath } from './lib/utils/permissions';
import { HelpProvider } from './features/help/HelpProvider';
import { GettingStartedDialog } from './features/help/GettingStartedDialog';

interface GlobalNotice {
  type: UiNoticeType;
  message: string;
  id: number;
}

const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const SchedulingPage = lazy(() => import('./pages/Maintenance Scheduling/MaintenanceScheduling'));
const ChecklistTemplates = lazy(() => import('./pages/ChecklistTemplates/ChecklistTemplates'));
const WorkOrders = lazy(() => import('./pages/WorkOrders/WorkOrders'));
const MaintenanceLogs = lazy(() => import('./pages/MaintenanceLogs/MaintenanceLogs'));
const FuelManagement = lazy(() => import('./pages/FuelManagement/FuelManagement'));
const Profile = lazy(() => import('./pages/Profile/Profile'));
const AIAnalyticsPage = lazy(() => import('./pages/AIAnalytics/AIAnalytics'));
const Vehicles = lazy(() => import('./pages/Vehicles/Vehicles'));
const Garages = lazy(() => import('./pages/Garages/Garages'));
const OutsourcedProviders = lazy(() => import('./pages/OutsourcedProviders/OutsourcedProviders'));
const MaintenanceReports = lazy(() => import('./pages/MaintenanceReports/MaintenanceReports'));
const MaintenanceCosting = lazy(() => import('./pages/MaintenanceCosting/MaintenanceCosting'));
const AuditLogs = lazy(() => import('./pages/AuditLogs/AuditLogs'));
const Settings = lazy(() => import('./pages/Settings/Settings'));
const RequestsReviews = lazy(() => import('./pages/RequestsReviews/RequestsReviews'));

function ScheduleEditorRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (!params.has('edit')) params.set('create', 'true');
  const nextSearch = params.toString();
  return <Navigate to={`/maintenance-scheduling${nextSearch ? `?${nextSearch}` : ''}`} replace />;
}

function PageLoadingState() {
  return (
    <div role="status" aria-label="Loading page" className="space-y-6">
      <span className="sr-only">Loading page…</span>
      <div aria-hidden="true" className="animate-pulse">
        <div className="mb-6 flex items-center gap-4 border-b border-[var(--color-border)] pb-5">
          <div className="h-11 w-11 shrink-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-5 w-44 max-w-full rounded bg-[var(--color-card-bg)]" />
            <div className="h-3 w-64 max-w-full rounded bg-[var(--color-card-bg)]" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="min-h-32 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
              <div className="h-8 w-8 rounded-lg bg-[var(--color-page-bg)]" />
              <div className="mt-4 h-5 w-16 rounded bg-[var(--color-page-bg)]" />
              <div className="mt-2 h-3 w-28 max-w-full rounded bg-[var(--color-page-bg)]" />
            </div>
          ))}
        </div>
        <div className="h-64 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]" />
      </div>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  const [adminCodeRequired, setAdminCodeRequired] = useState(false);
  const [isMobileNavigationOpen, setIsMobileNavigationOpen] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<GlobalNotice | null>(null);
  const authenticated = useAuthStore((state) => state.authenticated);
  const currentUser = useAuthStore((state) => state.currentUser);
  const { collapsed: sidebarCollapsed, toggle: toggleSidebar } = useSidebarCollapsed(currentUser?.id);
  const sessionStatus = useAuthStore((state) => state.status);

  useEffect(() => {
    const showNotice = () => setAdminCodeRequired(true);
    window.addEventListener('admin-code-required', showNotice);
    return () => window.removeEventListener('admin-code-required', showNotice);
  }, []);

  useEffect(() => {
    const showUiNotice = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: UiNoticeType; message?: string }>).detail;
      if (!detail || typeof detail.message !== 'string' || !detail.message || !detail.type) return;
      setGlobalNotice({ type: detail.type, message: detail.message, id: Date.now() });
    };
    window.addEventListener('vmms-ui-notice', showUiNotice);
    return () => window.removeEventListener('vmms-ui-notice', showUiNotice);
  }, []);

  useEffect(() => {
    if (!globalNotice) return;
    const timeout = window.setTimeout(() => setGlobalNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [globalNotice]);

  if (useBackend && !authenticated) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        {sessionStatus === 'unavailable' ? (
          <div role="alert" className="max-w-md">
            <p className="font-semibold">Can't reach the shared sign in service</p>
            <p className="mt-2 text-body text-[var(--color-text-secondary)]">Check your connection, then try again.</p>
            <button
              type="button"
              className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-[var(--color-brand-primary)] px-4 py-2 text-body font-semibold text-white transition hover:bg-[var(--color-brand-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/30 focus-visible:ring-offset-2"
              onClick={() => void bootSession()}
            >
              Retry
            </button>
          </div>
        ) : (
          <p>Connecting to the shared sign in service…</p>
        )}
      </div>
    );
  }

  if (useBackend && authenticated && !['ADMIN', 'OPERATIONS'].includes(currentUser?.role ?? '')) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div className="max-w-md">
          <h1 className="text-heading font-semibold">Use the VMMMS mobile app</h1>
          <p className="mt-2 text-body text-[var(--color-text-secondary)]">
            This account does not have access to the VMMMS web app. Mechanics and Chief Mechanics use the mobile app.
          </p>
          <a className="mt-4 inline-block font-semibold underline" href={`${PORTAL_URL}/?from=VMMS`}>
            Return to the app launcher
          </a>
        </div>
      </div>
    );
  }

  return (
    <HelpProvider user={currentUser}>
    <div className="min-h-screen bg-[var(--color-page-bg)] text-[var(--color-text-primary)] transition-colors duration-300">
      <a href="#vmms-main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded focus:bg-white focus:p-3 focus:text-black">Skip to main content</a>
      <Sidebar
        currentUser={currentUser}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebar}
        mobileOpen={isMobileNavigationOpen}
        onMobileClose={() => setIsMobileNavigationOpen(false)}
      />
      <div className={`${sidebarCollapsed ? 'xl:ml-16' : 'xl:ml-60'} flex min-h-screen min-w-0 flex-col`}>
        <Navbar onMenuClick={() => setIsMobileNavigationOpen(true)} />
        <main id="vmms-main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {adminCodeRequired && (
            <div role="alert" className="mb-5 rounded-lg border border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] p-4 text-body text-[var(--color-brand-warning)]">
              Confirm your sign in in the portal to continue.{' '}
              <a className="font-semibold underline" href={`${PORTAL_URL}/admin`} target="_blank" rel="noreferrer">Open portal administration</a>
            </div>
          )}
          <SessionExpiryNotice />
          <PageErrorBoundary key={pathname}>
          <Suspense
            fallback={<PageLoadingState />}
          >
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/maintenance-scheduling/create" element={<ScheduleEditorRedirect />} />
              <Route path="/maintenance-scheduling" element={<SchedulingPage />} />
              <Route path="/work-orders" element={<WorkOrders />} />
              <Route path="/maintenance-logs/:logId" element={<MaintenanceLogs />} />
              <Route path="/maintenance-logs" element={<MaintenanceLogs />} />
              <Route path="/checklist-templates" element={<ChecklistTemplates />} />
              <Route path="/inspection-checklists" element={<Navigate to="/checklist-templates" replace />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/ai-analytics" element={<AIAnalyticsPage />} />
              <Route path="/reports" element={<MaintenanceReports />} />
              <Route path="/maintenance-reports" element={<Navigate to="/reports" replace />} />
              <Route path="/maintenance-costing" element={<MaintenanceCosting />} />
              <Route path="/fuel-management" element={<FuelManagement />} />
              <Route path="/vehicles" element={<Vehicles />} />
              <Route path="/requests-reviews" element={canSeeVmmsNavigationPath('/requests-reviews', currentUser) ? <RequestsReviews /> : <Navigate to="/dashboard" replace />} />
              <Route path="/garages" element={<Garages />} />
              <Route path="/outsourced-providers" element={<OutsourcedProviders />} />
              <Route path="/bms-handoffs" element={canSeeVmmsNavigationPath('/requests-reviews', currentUser) ? <Navigate to="/requests-reviews?queue=bms-handoffs" replace /> : <Navigate to="/dashboard" replace />} />
              <Route
                path="/audit-logs"
                element={canSeeVmmsNavigationPath('/audit-logs', currentUser) ? <AuditLogs /> : <Navigate to="/dashboard" replace />}
              />
              <Route
                path="/settings"
                element={canSeeVmmsNavigationPath('/settings', currentUser) ? <Settings /> : <Navigate to="/dashboard" replace />}
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
          </PageErrorBoundary>
        </main>
      </div>
      {globalNotice && <ToastNotification key={globalNotice.id} type={globalNotice.type} message={globalNotice.message} />}
    </div>
    <GettingStartedDialog />
    </HelpProvider>
  );
}
