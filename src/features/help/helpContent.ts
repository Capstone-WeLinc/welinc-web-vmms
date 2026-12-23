import { canSeeVmmsNavigationPath } from '../../lib/utils/permissions';

type PathUser = NonNullable<Parameters<typeof canSeeVmmsNavigationPath>[1]>;
export type HelpUser = (PathUser & { id?: string }) | null | undefined;

export interface HelpStep {
  id: string;
  title: string;
  line: string;
  to: string;
}

const STEPS: HelpStep[] = [
  { id: 'dashboard', title: 'Dashboard', line: 'See what is due, underway, waiting for review, and needs attention.', to: '/dashboard' },
  { id: 'vehicles', title: 'Vehicles', line: 'Keep fleet records, assignments, odometers, and vehicle status current.', to: '/vehicles' },
  { id: 'garages', title: 'Garages', line: 'Review garage details and the fleet assigned to each location.', to: '/garages' },
  { id: 'scheduling', title: 'Maintenance scheduling', line: 'Plan work from time, mileage, or manual maintenance needs.', to: '/maintenance-scheduling' },
  { id: 'work-orders', title: 'Work orders', line: 'Follow assigned maintenance through inspection and review.', to: '/work-orders' },
  { id: 'requests-reviews', title: 'Requests & reviews', line: 'Review fleet requests and operational handoffs that need a decision.', to: '/requests-reviews' },
  { id: 'reports', title: 'Reports', line: 'Review fleet and maintenance activity for a selected period.', to: '/reports' },
  { id: 'fuel-management', title: 'Fuel management', line: 'Review fuel records, usage trends, and flagged anomalies.', to: '/fuel-management' },
  { id: 'maintenance-costing', title: 'Maintenance costing', line: 'Compare completed maintenance costs against fleet thresholds.', to: '/maintenance-costing' },
  { id: 'analytics', title: 'Analytics', line: 'Explore maintenance trends and the evidence behind the summaries.', to: '/ai-analytics' },
  { id: 'settings', title: 'Settings', line: 'Review VMMS configuration and number coding settings.', to: '/settings' },
];

export function allHelpSteps(user: HelpUser): HelpStep[] {
  return STEPS.filter((step) => canSeeVmmsNavigationPath(step.to, user));
}

export function helpSteps(user: HelpUser): HelpStep[] {
  return allHelpSteps(user);
}

export function helpIntro(user: HelpUser): string {
  const role = user?.role?.trim().toUpperCase();
  return role === 'ADMIN'
    ? 'Start with fleet activity, then follow maintenance work and reports across the operation.'
    : 'Keep the fleet moving: review vehicles, plan maintenance, and follow work through review.';
}

export const HELP_TIPS = {
  dashboard: {
    title: 'Dashboard',
    text: 'See current maintenance queues, due work, items awaiting review, and selected fleet indicators. Open a queue to review the records behind it.',
  },
  vehicles: {
    title: 'Vehicles',
    text: 'Maintain the active fleet register, vehicle assignments, and odometer readings. Open a vehicle for its details and maintenance context.',
  },
  garages: {
    title: 'Garages',
    text: 'Review the garages configured for VMMS and their fleet assignments. Garage changes affect where maintenance work is organized.',
  },
  'outsourced-providers': {
    title: 'Outsourced Providers',
    text: 'Maintain the provider details used for outsourced maintenance records. Provider entries identify the outside service organization.',
  },
  scheduling: {
    title: 'Maintenance Scheduling',
    text: 'Create and review maintenance plans for fleet vehicles. Due status is evaluated from the schedule trigger, vehicle readings, and current work state.',
  },
  'requests-reviews': {
    title: 'Requests & reviews',
    text: 'Review incoming vehicle and maintenance requests alongside operational handoffs. Check the record and its history before making a decision.',
  },
  'work-orders': {
    title: 'Work Orders',
    text: 'Track maintenance work, checklist results, and review status. Open a work order to see its vehicle, assignment, and recorded work.',
  },
  checklists: {
    title: 'Checklists',
    text: 'Manage the checklist templates used by maintenance work orders. Changes to a template affect future work using that template.',
  },
  'service-logs': {
    title: 'Service Logs',
    text: 'Review maintenance work recorded for fleet vehicles, including completed work and its costs where your access allows.',
  },
  reports: {
    title: 'Reports',
    text: 'Choose a report and date range to review fleet or maintenance activity. Available exports and scheduled delivery depend on the report.',
  },
  analytics: {
    title: 'Analytics',
    text: 'Review maintenance patterns and operational indicators. Results depend on the available reporting data and selected date range.',
  },
  'maintenance-costing': {
    title: 'Maintenance Costing',
    text: 'Review completed maintenance costs by vehicle and period. Thresholds help identify high-cost records for follow-up.',
  },
  'fuel-management': {
    title: 'Fuel Management',
    text: 'Review fuel entries, consumption, and anomalies. Use the filters to move between records, trends, and flagged items.',
  },
  settings: {
    title: 'Settings',
    text: 'Review the VMMS settings available to your account, including maintenance defaults and number coding configuration.',
  },
  'audit-logs': {
    title: 'Audit Logs',
    text: 'Review recorded changes to VMMS operational data. Filter the log to find events and inspect their available details.',
  },
} as const;

export type HelpTipId = keyof typeof HELP_TIPS;

export const HELP_STEP_PATHS = Object.fromEntries(STEPS.map((step) => [step.id, step.to])) as Record<string, string>;

export function stepForPath(pathname: string, user: HelpUser): string | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const match = allHelpSteps(user).find((step) => path === step.to || path.startsWith(`${step.to}/`));
  return match?.id ?? null;
}
