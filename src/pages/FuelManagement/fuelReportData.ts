import type { FuelFillUp } from './types';

export interface FuelLogFilters {
  search?: string;
  vehicleId?: string;
  date?: string;
  station?: string;
}

export interface FuelVehicleSummary {
  vehicleId: string;
  vehicleName: string;
  model: string;
  fillUpsCount: number;
  totalLiters: number;
  totalCost: number;
  efficiencyCount: number;
  validCycleDistanceKm: number;
  validCycleFuelLiters: number;
  averageEfficiency: number | null;
}

export function summarizeFuelEfficiency(fillUps: FuelFillUp[]) {
  const validCycles = excludeVoidedFuelFillUps(fillUps).filter(
    (fillUp) =>
      fillUp.isFullTank === true &&
      fillUp.efficiency !== null &&
      fillUp.efficiency !== undefined &&
      Number.isFinite(fillUp.efficiency) &&
      fillUp.efficiency > 0 &&
      Number.isFinite(fillUp.liters) &&
      fillUp.liters > 0,
  );
  const validCycleFuelLiters = validCycles.reduce(
    (total, fillUp) => total + fillUp.liters,
    0,
  );
  const validCycleDistanceKm = validCycles.reduce(
    (total, fillUp) => total + (fillUp.efficiency ?? 0) * fillUp.liters,
    0,
  );
  return {
    validCycleCount: validCycles.length,
    validCycleFuelLiters,
    validCycleDistanceKm,
    averageEfficiency:
      validCycleFuelLiters > 0
        ? validCycleDistanceKm / validCycleFuelLiters
        : null,
  };
}

export function formatFuelExportDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Render API date values as calendar dates without exposing ISO timestamps or shifting date-only values. */
export function formatFuelEntryDate(value: string | null | undefined): string {
  if (!value) return 'Unavailable';

  const calendarDate = value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  if (calendarDate) return calendarDate;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Unavailable';

  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function excludeVoidedFuelFillUps(fillUps: FuelFillUp[]): FuelFillUp[] {
  return fillUps.filter((fillUp) => !fillUp.isVoided);
}

export function filterFuelFillUps(fillUps: FuelFillUp[], filters: FuelLogFilters): FuelFillUp[] {
  const search = filters.search?.trim().toLowerCase() ?? '';
  const station = filters.station?.trim().toLowerCase() ?? '';
  return fillUps.filter((fillUp) => {
    const matchesSearch = !search || [fillUp.vehicleName, fillUp.vehicleId, fillUp.station]
      .some((value) => value?.toLowerCase().includes(search));
    const matchesVehicle = !filters.vehicleId || filters.vehicleId === 'All' || fillUp.vehicleId === filters.vehicleId;
    const matchesDate = !filters.date || fillUp.date === filters.date;
    const matchesStation = !station || (fillUp.station ?? '').toLowerCase().includes(station);
    return matchesSearch && matchesVehicle && matchesDate && matchesStation;
  });
}

export function summarizeFuelFillUps(fillUps: FuelFillUp[]): FuelVehicleSummary[] {
  const rows = new Map<string, FuelFillUp[]>();
  for (const entry of excludeVoidedFuelFillUps(fillUps)) {
    const group = rows.get(entry.vehicleId) ?? [];
    group.push(entry);
    rows.set(entry.vehicleId, group);
  }

  return [...rows.entries()].map(([vehicleId, entries]) => {
    const efficiency = summarizeFuelEfficiency(entries);
    return {
      vehicleId,
      vehicleName: entries[0].vehicleName || vehicleId,
      model: entries[0].vehicleModel || '',
      fillUpsCount: entries.length,
      totalLiters: entries.reduce((sum, entry) => sum + (entry.liters || 0), 0),
      totalCost: entries.reduce((sum, entry) => sum + (entry.totalCost || 0), 0),
      efficiencyCount: efficiency.validCycleCount,
      validCycleDistanceKm: efficiency.validCycleDistanceKm,
      validCycleFuelLiters: efficiency.validCycleFuelLiters,
      averageEfficiency: efficiency.averageEfficiency,
    };
  });
}

export const fuelLogExportHeaders = [
  'Vehicle', 'ID', 'Model', 'Date', 'Liters', 'Price/L', 'Total Cost', 'Odometer',
  'Efficiency', 'Classification', 'Anomaly Status', 'Resolution Note', 'Station', 'Filled By',
  'PO Number', 'SI Number', 'Product',
];

export function buildFuelLogExportRows(fillUps: FuelFillUp[]): Array<Array<string | number>> {
  return excludeVoidedFuelFillUps(fillUps).map((fillUp) => [
    fillUp.vehicleName, fillUp.vehicleId, fillUp.vehicleModel, fillUp.date, fillUp.liters,
    fillUp.pricePerLiter, fillUp.totalCost, fillUp.odometer, fillUp.efficiency ?? 'N/A',
    fillUp.fuelClassification ?? 'Insufficient Data', fillUp.anomaly?.status ?? '',
    fillUp.anomaly?.note ?? '', fillUp.station, fillUp.filledBy,
    fillUp.poNumber ?? '', fillUp.siNumber ?? '', fillUp.product ?? '',
  ]);
}
