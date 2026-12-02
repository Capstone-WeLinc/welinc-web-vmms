import { useMemo, useState } from 'react';
import { Pagination } from '../../../components/ui/Pagination';
import { Search } from 'lucide-react';
import type { FuelFillUp, VehicleEfficiency } from '../types';
import { summarizeFuelEfficiency } from '../fuelReportData';

interface EfficiencyTrendsWithFiltersProps {
  vehicles: VehicleEfficiency[];
  fillUps: FuelFillUp[];
  fleetAvg: number | null;
  periodLabel: string;
}

type EfficiencyBucket = {
  key: string;
  label: string;
  efficiency: number | null;
  cycles: number;
};

const dateFromKey = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

function buildEfficiencyBuckets(fillUps: FuelFillUp[]): EfficiencyBucket[] {
  const entries = fillUps.filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date));
  if (!entries.length) return [];
  const dates = entries.map((entry) => dateFromKey(entry.date)).sort((a, b) => a.getTime() - b.getTime());
  const first = dates[0];
  const last = dates[dates.length - 1];
  const spanDays = Math.max(1, Math.ceil((last.getTime() - first.getTime()) / 86400000) + 1);
  const mode: 'week' | 'month' | 'quarter' | 'year' = spanDays <= 90 ? 'week' : spanDays <= 370 ? 'month' : spanDays <= 1100 ? 'quarter' : 'year';
  const toKey = (date: Date) => {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    if (mode === 'year') return `${year}`;
    if (mode === 'quarter') return `${year}-Q${Math.floor(month / 3) + 1}`;
    if (mode === 'month') return `${year}-${String(month + 1).padStart(2, '0')}`;
    const monday = new Date(date);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    return monday.toISOString().slice(0, 10);
  };
  const keys: string[] = [];
  const cursor = new Date(first);
  while (cursor <= last) {
    const key = toKey(cursor);
    if (keys[keys.length - 1] !== key) keys.push(key);
    if (mode === 'week') cursor.setUTCDate(cursor.getUTCDate() + 7);
    else if (mode === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
    else if (mode === 'quarter') cursor.setUTCMonth(cursor.getUTCMonth() + 3, 1);
    else cursor.setUTCFullYear(cursor.getUTCFullYear() + 1, 0, 1);
  }
  const byBucket = new Map<string, FuelFillUp[]>();
  for (const entry of entries) {
    const key = toKey(dateFromKey(entry.date));
    byBucket.set(key, [...(byBucket.get(key) ?? []), entry]);
  }
  return keys.map((key): EfficiencyBucket => {
    const rows = byBucket.get(key) ?? [];
    const summary = summarizeFuelEfficiency(rows);
    let label = key;
    if (mode === 'week') {
      const start = dateFromKey(key);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 6);
      label = `${start.toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })}–${end.toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
    } else if (mode === 'month') {
      const [year, month] = key.split('-').map(Number);
      label = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    } else if (mode === 'quarter') {
      label = key.replace('-Q', ' Q');
    }
    return { key, label, efficiency: summary.averageEfficiency, cycles: summary.validCycleCount };
  });
}

export default function EfficiencyTrendsWithFilters({ vehicles, fillUps, fleetAvg, periodLabel }: EfficiencyTrendsWithFiltersProps) {
  const [search, setSearch] = useState('');
  const [trendFilter, setTrendFilter] = useState<'all' | 'above' | 'below'>('all');
  const [bucketPage, setBucketPage] = useState(1);
  const [bucketPageSize, setBucketPageSize] = useState(12);
  const [vehiclePage, setVehiclePage] = useState(1);
  const [vehiclePageSize, setVehiclePageSize] = useState(10);
  const buckets = useMemo(() => buildEfficiencyBuckets(fillUps), [fillUps]);
  const filteredVehicles = useMemo(() => vehicles.filter((vehicle) => {
    const searchText = search.trim().toLowerCase();
    const matchesSearch = !searchText || [vehicle.vehicleName, vehicle.vehicleId, vehicle.model]
      .some((value) => value.toLowerCase().includes(searchText));
    const matchesTrend = trendFilter === 'all' || (vehicle.avgEfficiency !== null && fleetAvg !== null &&
      (trendFilter === 'above' ? vehicle.avgEfficiency >= fleetAvg : vehicle.avgEfficiency < fleetAvg));
    return matchesSearch && matchesTrend;
  }), [vehicles, search, trendFilter, fleetAvg]);
  const maxEfficiency = Math.max(1, ...buckets.map((bucket) => bucket.efficiency ?? 0), fleetAvg ?? 0);
  const bucketTotalPages = Math.max(1, Math.ceil(buckets.length / bucketPageSize));
  const currentBucketPage = Math.min(bucketPage, bucketTotalPages);
  const visibleBuckets = buckets.slice((currentBucketPage - 1) * bucketPageSize, currentBucketPage * bucketPageSize);
  const vehicleTotalPages = Math.max(1, Math.ceil(filteredVehicles.length / vehiclePageSize));
  const currentVehiclePage = Math.min(vehiclePage, vehicleTotalPages);
  const visibleVehicles = filteredVehicles.slice((currentVehiclePage - 1) * vehiclePageSize, currentVehiclePage * vehiclePageSize);

  return (
    <div className="space-y-6">
      <section aria-labelledby="efficiency-period-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="efficiency-period-title" className="text-lg font-semibold text-[var(--color-text-primary)]">Efficiency over time</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{periodLabel} · valid full-tank cycles · weighted km/L</p>
          </div>
          {fleetAvg !== null && <p className="text-sm text-[var(--color-text-secondary)]">Period average <strong className="tabular-nums text-[var(--color-text-primary)]">{fleetAvg.toFixed(1)} km/L</strong></p>}
        </div>
        {buckets.length === 0 ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">No fuel records are available for this period.</p>
        ) : (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 sm:p-5">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(76px,1fr))] items-end gap-3" role="list" aria-label="Fuel efficiency by time period">
              {visibleBuckets.map((bucket) => {
                const height = bucket.efficiency === null ? 0 : Math.max(8, (bucket.efficiency / maxEfficiency) * 132);
                return (
                  <div key={bucket.key} role="listitem" className="min-w-0 text-center">
                    <div className="mb-2 h-5 text-xs font-semibold tabular-nums text-[var(--color-text-primary)]">
                      {bucket.efficiency === null ? '—' : `${bucket.efficiency.toFixed(1)}`}
                    </div>
                    <div className="flex h-36 items-end justify-center rounded-md bg-[var(--color-page-bg)] px-2">
                      {bucket.efficiency !== null && <div className="w-full max-w-10 rounded-t-md bg-[var(--color-brand-primary)]" style={{ height }} title={`${bucket.efficiency.toFixed(1)} km/L across ${bucket.cycles} valid cycles`} />}
                    </div>
                    <p className="mt-2 truncate text-xs font-medium text-[var(--color-text-secondary)]" title={bucket.label}>{bucket.label}</p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[var(--color-text-secondary)]">{bucket.cycles} {bucket.cycles === 1 ? 'cycle' : 'cycles'}</p>
                  </div>
                );
              })}
            </div>
            <Pagination
              page={currentBucketPage}
              totalPages={bucketTotalPages}
              totalItems={buckets.length}
              pageSize={bucketPageSize}
              pageSizeOptions={[6, 12, 24]}
              onPageChange={setBucketPage}
              onPageSizeChange={(size) => { setBucketPageSize(size); setBucketPage(1); }}
            />
            <p className="mt-4 text-xs text-[var(--color-text-secondary)]">Empty periods have no valid cycle, so they are left blank rather than counted as zero efficiency.</p>
          </div>
        )}
      </section>

      <section aria-labelledby="efficiency-vehicle-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="efficiency-vehicle-title" className="text-lg font-semibold text-[var(--color-text-primary)]">By vehicle</h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Compare each vehicle with the fleet average for the same period.</p>
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Efficiency comparison filter">
            {([
              ['all', 'All vehicles'], ['above', 'At or above average'], ['below', 'Below average'],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={trendFilter === value} onClick={() => { setTrendFilter(value); setVehiclePage(1); }} className={`rounded-lg border px-3 py-2 text-sm ${trendFilter === value ? 'border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white' : 'border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="relative block max-w-lg">
          <span className="sr-only">Search vehicles</span>
          <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-secondary)]" aria-hidden="true" />
          <input value={search} onChange={(event) => { setSearch(event.target.value); setVehiclePage(1); }} placeholder="Search by name, plate, or model" className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] py-2.5 pl-10 pr-3 text-sm text-[var(--color-text-primary)]" />
        </label>
        {filteredVehicles.length === 0 ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">No vehicles match this comparison.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
            {visibleVehicles.map((vehicle, index) => {
              const ratio = vehicle.avgEfficiency === null ? 0 : Math.min(100, (vehicle.avgEfficiency / maxEfficiency) * 100);
              const above = fleetAvg !== null && vehicle.avgEfficiency !== null && vehicle.avgEfficiency >= fleetAvg;
              return (
                <div key={vehicle.vehicleId} className={`grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(180px,1fr)_auto] sm:items-center ${index > 0 ? 'border-t border-[var(--color-divider)]' : ''}`}>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--color-text-primary)]">{vehicle.vehicleName}</p>
                    <p className="truncate text-xs text-[var(--color-text-secondary)]">{vehicle.vehicleId} · {vehicle.model || 'Model unavailable'}</p>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--color-page-bg)]" aria-label={`${vehicle.vehicleName} efficiency relative to the chart scale`}>
                    {vehicle.avgEfficiency !== null && <div className={`h-full rounded-full ${above ? 'bg-[var(--color-brand-success)]' : 'bg-[var(--color-brand-warning)]'}`} style={{ width: `${ratio}%` }} />}
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-[var(--color-text-primary)] sm:text-right">{vehicle.avgEfficiency === null ? 'Insufficient data' : `${vehicle.avgEfficiency.toFixed(1)} km/L`} <span className="font-normal text-[var(--color-text-secondary)]">· {vehicle.fillUps} cycles</span></p>
                </div>
              );
            })}
            <div className="border-t border-[var(--color-divider)] px-4">
              <Pagination
                page={currentVehiclePage}
                totalPages={vehicleTotalPages}
                totalItems={filteredVehicles.length}
                pageSize={vehiclePageSize}
                pageSizeOptions={[5, 10, 20]}
                onPageChange={setVehiclePage}
                onPageSizeChange={(size) => { setVehiclePageSize(size); setVehiclePage(1); }}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
