import { fetchJSON } from './httpClient';

export type MaintenanceCostThresholdPeriod = 'MONTHLY' | 'ANNUAL';

export type MaintenanceCostRecord = {
  id: string;
  workOrderNumber: string;
  title: string;
  type: string;
  completedAt: string;
  mechanicName: string;
  partsCost: number | null;
  laborCost: number | null;
  totalCost: number;
};

export type MaintenanceCostTruck = {
  vehicleId: string;
  plateNumber: string;
  make: string | null;
  model: string;
  garageName: string | null;
  isActive: boolean;
  totalCost: number;
  overrideThreshold?: number | null;
  overrideThresholdPeriod?: MaintenanceCostThresholdPeriod | null;
  effectiveThreshold?: number | null;
  effectiveThresholdPeriod?: MaintenanceCostThresholdPeriod;
  thresholdSource?: 'VEHICLE_OVERRIDE' | 'FLEET_DEFAULT' | 'UNCONFIGURED';
  flagged: boolean;
  recurringHighCost: boolean;
  records: MaintenanceCostRecord[];
};

export type MaintenanceCostingDashboard = {
  period: { from: string; to: string };
  threshold: number | null;
  thresholdPeriod: MaintenanceCostThresholdPeriod;
  totalMaintenanceCosts: number;
  mostCostlyTruck: { vehicleId: string; plateNumber: string; totalCost: number } | null;
  averageCostPerTruck: number;
  totalActiveTrucks: number;
  trucksWithCosts: number;
  trucks: MaintenanceCostTruck[];
};

export type MaintenanceCostThresholdVehicle = {
  vehicleId: string;
  plateNumber: string;
  make: string | null;
  model: string;
  isActive: boolean;
  overrideThreshold: number | null;
  overrideThresholdPeriod: MaintenanceCostThresholdPeriod | null;
  effectiveThreshold: number | null;
  effectiveThresholdPeriod: MaintenanceCostThresholdPeriod;
  thresholdSource: 'VEHICLE_OVERRIDE' | 'FLEET_DEFAULT' | 'UNCONFIGURED';
  updatedAt: string | null;
};

export type MaintenanceCostThresholdSettings = {
  fleetThreshold: number | null;
  fleetThresholdPeriod: MaintenanceCostThresholdPeriod;
  fleetUpdatedAt: string | null;
  vehicles: MaintenanceCostThresholdVehicle[];
};

const MAINTENANCE_COSTING_TIMEOUT_MS = 30_000;

function fetchMaintenanceCostingDashboard(path: string) {
  const controller = new AbortController();
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(new Error('Maintenance costing did not respond within 30 seconds. Retry to load the report.'));
      controller.abort();
    }, MAINTENANCE_COSTING_TIMEOUT_MS);
  });

  return Promise.race([
    fetchJSON<MaintenanceCostingDashboard>(path, { signal: controller.signal }),
    timeout,
  ]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  });
}

export async function getMaintenanceCostingDashboard(from: string, to: string) {
  const query = new URLSearchParams({ from, to });
  return fetchMaintenanceCostingDashboard(`/maintenance-costing?${query.toString()}`);
}

export async function getAllMaintenanceCostingDashboard() {
  return fetchMaintenanceCostingDashboard('/maintenance-costing?all=true');
}

export async function updateMaintenanceCostThreshold(threshold: number, period: MaintenanceCostThresholdPeriod) {
  return fetchJSON<{ threshold: number; period: MaintenanceCostThresholdPeriod; updatedAt: string }>('/maintenance-costing/threshold', {
    method: 'PATCH',
    body: JSON.stringify({ threshold, period }),
  });
}

export async function getMaintenanceCostThresholdSettings() {
  return fetchJSON<MaintenanceCostThresholdSettings>(
    '/maintenance-costing/thresholds',
  );
}

export async function setVehicleMaintenanceCostThreshold(
  vehicleId: string,
  threshold: number,
  period: MaintenanceCostThresholdPeriod,
) {
  return fetchJSON<{
    vehicleId: string;
    overrideThreshold: number;
    overrideThresholdPeriod: MaintenanceCostThresholdPeriod;
    updatedAt: string;
  }>(`/maintenance-costing/thresholds/${encodeURIComponent(vehicleId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ threshold, period }),
  });
}

export async function clearVehicleMaintenanceCostThreshold(vehicleId: string) {
  return fetchJSON<{
    vehicleId: string;
    overrideThreshold: null;
    cleared: boolean;
  }>(`/maintenance-costing/thresholds/${encodeURIComponent(vehicleId)}`, {
    method: 'DELETE',
  });
}

export async function exportMaintenanceCostingXlsx(
  from: string,
  to: string,
  selectedTruckId?: string,
) {
  const query = new URLSearchParams({ from, to });
  if (selectedTruckId) query.set('selectedTruckId', selectedTruckId);
  return fetchJSON<Blob>(`/maintenance-costing/export.xlsx?${query.toString()}`);
}

export async function auditMaintenanceCostingPdfExport(
  from: string,
  to: string,
  selectedTruckId?: string,
) {
  return fetchJSON<{ recorded: boolean }>('/maintenance-costing/export/pdf', {
    method: 'POST',
    body: JSON.stringify({ from, to, selectedTruckId }),
  });
}

export async function auditMaintenanceReportExport(
  from: string,
  to: string,
  format: 'PDF' | 'CSV' | 'XLS' | 'XLSX',
) {
  return fetchJSON<{ recorded: boolean }>('/maintenance-costing/export/report', {
    method: 'POST',
    body: JSON.stringify({ from, to, format }),
  });
}
