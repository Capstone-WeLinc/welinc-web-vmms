import { useMemo, useState } from 'react';
import { ChartTooltip } from '../../../components/ui';
import { Pagination } from '../../../components/ui/Pagination';
import { FilterDropdown, SearchInput } from '../../../components/ui/StandardTable';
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
  const [showTrendFilters, setShowTrendFilters] = useState(false);
  const [vehiclePage, setVehiclePage] = useState(1);
  const [vehiclePageSize, setVehiclePageSize] = useState(10);
  const buckets = useMemo(() => buildEfficiencyBuckets(fillUps), [fillUps]);
  const chart = useMemo(() => {
    const observed = buckets.flatMap((bucket) => bucket.efficiency === null ? [] : [bucket.efficiency]);
    if (fleetAvg !== null) observed.push(fleetAvg);
    if (!observed.length) return null;

    const observedMin = Math.min(...observed);
    const observedMax = Math.max(...observed);
    const padding = Math.max((observedMax - observedMin) * 0.25, 0.25);
    const yMin = Math.max(0, Math.floor((observedMin - padding) * 10) / 10);
    let yMax = Math.ceil((observedMax + padding) * 10) / 10;
    if (yMax <= yMin) yMax = yMin + 0.5;

    const width = Math.max(760, buckets.length * 82);
    const height = 310;
    const margins = { top: 22, right: 24, bottom: 68, left: 56 };
    const plotWidth = width - margins.left - margins.right;
    const plotHeight = height - margins.top - margins.bottom;
    const yFor = (value: number) => margins.top + ((yMax - value) / (yMax - yMin)) * plotHeight;
    const points = buckets.map((bucket, index) => ({
      ...bucket,
      x: margins.left + (buckets.length <= 1 ? plotWidth / 2 : (index / (buckets.length - 1)) * plotWidth),
      y: bucket.efficiency === null ? null : yFor(bucket.efficiency),
    }));
    const segments: string[] = [];
    let segment: string[] = [];
    for (const point of points) {
      if (point.y === null) {
        if (segment.length) segments.push(segment.join(' '));
        segment = [];
      } else {
        segment.push(`${segment.length ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
      }
    }
    if (segment.length) segments.push(segment.join(' '));

    return {
      width,
      height,
      margins,
      plotWidth,
      plotHeight,
      yMin,
      yMax,
      points,
      segments,
      ticks: Array.from({ length: 5 }, (_, index) => yMin + ((yMax - yMin) * index) / 4),
      fleetY: fleetAvg === null ? null : yFor(fleetAvg),
    };
  }, [buckets, fleetAvg]);
  const validCycleTotal = buckets.reduce((total, bucket) => total + bucket.cycles, 0);
  const hasTrendData = buckets.some((bucket) => bucket.efficiency !== null);
  const maxVehicleDelta = Math.max(
    0.1,
    Math.ceil(Math.max(0, ...vehicles.flatMap((vehicle) => vehicle.avgEfficiency === null || fleetAvg === null ? [] : [Math.abs(vehicle.avgEfficiency - fleetAvg)])) * 10) / 10,
  );
  const filteredVehicles = useMemo(() => vehicles.filter((vehicle) => {
    const searchText = search.trim().toLowerCase();
    const matchesSearch = !searchText || [vehicle.vehicleName, vehicle.vehicleId, vehicle.model]
      .some((value) => value.toLowerCase().includes(searchText));
    const matchesTrend = trendFilter === 'all' || (vehicle.avgEfficiency !== null && fleetAvg !== null &&
      (trendFilter === 'above' ? vehicle.avgEfficiency >= fleetAvg : vehicle.avgEfficiency < fleetAvg));
    return matchesSearch && matchesTrend;
  }).sort((left, right) => {
    if (left.avgEfficiency === null) return right.avgEfficiency === null ? 0 : 1;
    if (right.avgEfficiency === null) return -1;
    if (fleetAvg === null) return 0;
    return (right.avgEfficiency - fleetAvg) - (left.avgEfficiency - fleetAvg);
  }), [vehicles, search, trendFilter, fleetAvg]);
  const vehicleTotalPages = Math.max(1, Math.ceil(filteredVehicles.length / vehiclePageSize));
  const currentVehiclePage = Math.min(vehiclePage, vehicleTotalPages);
  const visibleVehicles = filteredVehicles.slice((currentVehiclePage - 1) * vehiclePageSize, currentVehiclePage * vehiclePageSize);

  return (
    <div className="space-y-6">
      <section aria-labelledby="efficiency-period-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="efficiency-period-title" className="text-subheading font-semibold text-[var(--color-text-primary)]">Efficiency over time</h2>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">{periodLabel} · valid full-tank cycles · distance ÷ fuel used</p>
          </div>
          <div className="text-right text-body text-[var(--color-text-secondary)]">
            {fleetAvg !== null ? <p>Period fleet average <strong className="tabular-nums text-[var(--color-text-primary)]">{fleetAvg.toFixed(2)} km/L</strong></p> : <p>Fleet average unavailable</p>}
            <p>{validCycleTotal.toLocaleString()} valid cycles</p>
          </div>
        </div>
        {!buckets.length ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">No fuel records are available for this period.</p>
        ) : !hasTrendData || !chart ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">No valid full-tank cycles are available to calculate an efficiency trend.</p>
        ) : (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-2"><span className="h-0.5 w-5 bg-[var(--color-brand-primary)]" />Weighted efficiency</span>
              {fleetAvg !== null && <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-[var(--color-brand-warning)]" />Period fleet average</span>}
              <span className="ml-auto">Y-axis is zoomed to show small changes; read its tick labels.</span>
            </div>
            <div className="overflow-x-auto">
              <svg
                role="img"
                aria-labelledby="efficiency-trend-chart-title efficiency-trend-chart-description"
                viewBox={`0 0 ${chart.width} ${chart.height}`}
                className="h-[310px] w-full"
                style={{ minWidth: `${chart.width}px` }}
              >
                <title id="efficiency-trend-chart-title">Weighted fuel efficiency over time</title>
                <desc id="efficiency-trend-chart-description">Each point is the distance-weighted km per liter from valid full-tank cycles in that period. The dashed line is the weighted fleet average. Periods without valid cycles are left as gaps. The vertical scale is zoomed and its values are labeled.</desc>
                {chart.ticks.map((tick) => {
                  const y = chart.margins.top + ((chart.yMax - tick) / (chart.yMax - chart.yMin)) * chart.plotHeight;
                  return <g key={tick}>
                    <line x1={chart.margins.left} x2={chart.width - chart.margins.right} y1={y} y2={y} stroke="var(--color-border)" strokeWidth="1" />
                    <text x={chart.margins.left - 10} y={y + 4} textAnchor="end" fill="var(--color-text-secondary)" fontSize="13">{tick.toFixed(2)}</text>
                  </g>;
                })}
                <line x1={chart.margins.left} x2={chart.margins.left} y1={chart.margins.top} y2={chart.height - chart.margins.bottom} stroke="var(--color-text-secondary)" strokeWidth="1" />
                <line x1={chart.margins.left} x2={chart.width - chart.margins.right} y1={chart.height - chart.margins.bottom} y2={chart.height - chart.margins.bottom} stroke="var(--color-text-secondary)" strokeWidth="1" />
                <text transform={`translate(14 ${chart.height / 2}) rotate(-90)`} textAnchor="middle" fill="var(--color-text-secondary)" fontSize="13">km/L</text>
                {chart.fleetY !== null && <line x1={chart.margins.left} x2={chart.width - chart.margins.right} y1={chart.fleetY} y2={chart.fleetY} stroke="var(--color-brand-warning)" strokeWidth="2" strokeDasharray="6 5" />}
                {chart.segments.map((path, index) => <path key={index} d={path} fill="none" stroke="var(--color-brand-primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
                {chart.points.map((point) => (
                  <g key={point.key}>
                    {point.y !== null ? (
                      <ChartTooltip
                        svg
                        title={point.label}
                        detail={`${point.efficiency?.toFixed(2)} km/L from ${point.cycles} valid cycles${fleetAvg === null ? '' : `; period average ${fleetAvg.toFixed(2)} km/L`}.`}
                        indicatorColor="var(--color-brand-primary)"
                      >
                        <circle cx={point.x} cy={point.y} r="6" fill="var(--color-brand-primary)" stroke="white" strokeWidth="2">
                          <title>{`${point.label}: ${point.efficiency?.toFixed(2)} km/L; ${point.cycles} valid cycles${fleetAvg === null ? '' : `; period average ${fleetAvg.toFixed(2)} km/L`}`}</title>
                        </circle>
                      </ChartTooltip>
                    ) : null}
                    <text x={point.x} y={chart.height - chart.margins.bottom + 20} textAnchor="middle" fill="var(--color-text-secondary)" fontSize="13">{point.label}</text>
                    <text x={point.x} y={chart.height - 12} textAnchor="middle" fill="var(--color-text-secondary)" fontSize="13">{point.cycles} cycles</text>
                  </g>
                ))}
              </svg>
            </div>
            <p className="mt-3 text-caption text-[var(--color-text-secondary)]">Each period is weighted by liters, so valid cycles contribute according to fuel used. Missing periods are gaps, not zero efficiency; cycle counts show the sample size.</p>
          </div>
        )}
      </section>

      <section aria-labelledby="efficiency-vehicle-title" className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <h2 id="efficiency-vehicle-title" className="text-group font-bold text-[var(--color-text-primary)]">Vehicle efficiency vs fleet</h2>
              <p className="mt-1 text-body text-[var(--color-text-secondary)]">Bars show each vehicle&apos;s difference from the same-period, liters-weighted fleet average.</p>
            </div>
            <FilterDropdown open={showTrendFilters} onToggle={() => setShowTrendFilters((current) => !current)} statuses={[]} selectedStatuses={[]} onStatusChange={() => {}} dateFrom="" dateTo="" onDateFromChange={() => {}} onDateToChange={() => {}} onClear={() => { setTrendFilter('all'); setShowTrendFilters(false); }} showStatuses={false} showDateRange={false} activeCount={trendFilter === 'all' ? 0 : 1}>
              <label className="block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="fuel-efficiency-trend-filter">Compare with fleet average</label>
              <select id="fuel-efficiency-trend-filter" value={trendFilter} onChange={(event) => { setTrendFilter(event.target.value as typeof trendFilter); setVehiclePage(1); }} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-white px-3 text-body text-[var(--color-text-primary)]">
                <option value="all">All vehicles</option><option value="above">At or above average</option><option value="below">Below average</option>
              </select>
            </FilterDropdown>
          </div>
          <div className="border-t border-[var(--color-divider)] px-5 py-3">
            <div className="w-full sm:max-w-md">
              <SearchInput
                aria-label="Search vehicles"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setVehiclePage(1); }}
                onClear={() => { setSearch(''); setVehiclePage(1); }}
                placeholder="Search by name, plate, or model"
              />
            </div>
          </div>
        </div>
        {!filteredVehicles.length ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">No vehicles match this comparison.</p>
        ) : (
          <figure className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
            <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-divider)] px-4 py-3 text-body">
              {fleetAvg !== null ? <span className="text-[var(--color-text-secondary)]">Fleet reference <strong className="text-[var(--color-text-primary)]">{fleetAvg.toFixed(2)} km/L</strong></span> : <span className="text-[var(--color-text-secondary)]">Fleet reference unavailable</span>}
              <span className="text-caption text-[var(--color-text-secondary)]">Sorted from highest to lowest relative efficiency</span>
            </figcaption>
            {fleetAvg === null ? (
              <p className="px-4 py-6 text-body text-[var(--color-text-secondary)]">A fleet average is needed to compare vehicle performance.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-x-5 gap-y-2 px-4 pt-3 text-caption text-[var(--color-text-secondary)]" aria-label="Chart legend">
                  <span className="inline-flex items-center gap-2"><span className="h-2 w-5 rounded-full bg-[var(--color-brand-success)]" />Above fleet average</span>
                  <span className="inline-flex items-center gap-2"><span className="h-2 w-5 rounded-full bg-[var(--color-brand-warning)]" />Below fleet average</span>
                  <span className="inline-flex items-center gap-2"><span className="h-4 w-px bg-[var(--color-text-secondary)]" />Fleet average reference</span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(160px,1.5fr)_auto] items-end gap-3 px-4 pb-2 pt-4 text-caption text-[var(--color-text-secondary)] max-sm:hidden">
                  <span>Vehicle</span>
                  <div className="grid grid-cols-3 text-center tabular-nums">
                    <span>−{maxVehicleDelta.toFixed(1)}</span><span>Fleet average</span><span>+{maxVehicleDelta.toFixed(1)} km/L</span>
                  </div>
                  <span className="text-right">Observed / difference</span>
                </div>
                <div role="list" aria-label="Vehicle fuel efficiency differences from fleet average">
                  {visibleVehicles.map((vehicle, index) => {
                    const delta = vehicle.avgEfficiency === null ? null : vehicle.avgEfficiency - fleetAvg;
                    const barWidth = delta === null ? 0 : Math.min(50, (Math.abs(delta) / maxVehicleDelta) * 50);
                    const percentDifference = delta === null || fleetAvg === 0 ? null : (delta / fleetAvg) * 100;
                    return (
                      <div key={vehicle.vehicleId} role="listitem" className={`grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(160px,1.5fr)_auto] sm:items-center ${index > 0 ? 'border-t border-[var(--color-divider)]' : ''}`}>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[var(--color-text-primary)]">{vehicle.vehicleName}</p>
                          <p className="truncate text-caption text-[var(--color-text-secondary)]">{vehicle.model || 'Model unavailable'} · {vehicle.fillUps} valid cycles</p>
                        </div>
                        <ChartTooltip
                          title={vehicle.vehicleName}
                          detail={delta === null
                            ? `Insufficient valid cycles for comparison. ${vehicle.fillUps} valid cycles recorded.`
                            : `${vehicle.avgEfficiency?.toFixed(2)} km/L vs fleet average ${fleetAvg.toFixed(2)} km/L (${delta > 0 ? '+' : ''}${delta.toFixed(2)} km/L; ${percentDifference === null ? 'percentage unavailable' : `${percentDifference > 0 ? '+' : ''}${percentDifference.toFixed(1)}%`}). Based on ${vehicle.fillUps} valid cycles.`}
                          indicatorColor={delta === null || delta === 0 ? "var(--color-brand-primary)" : delta > 0 ? "var(--color-brand-success)" : "var(--color-brand-warning)"}
                          className="relative h-5 rounded bg-[var(--color-page-bg)]"
                        >
                          <span aria-hidden="true" className="absolute inset-y-0 left-1/2 z-10 w-px bg-[var(--color-text-secondary)]" />
                          {delta !== null && delta !== 0 && <span aria-hidden="true" className={`absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full ${delta > 0 ? 'bg-[var(--color-brand-success)]' : 'bg-[var(--color-brand-warning)]'}`} style={{ left: delta > 0 ? '50%' : `${50 - barWidth}%`, width: `${barWidth}%` }} />}
                          {delta === 0 && <span aria-hidden="true" className="absolute left-1/2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--color-brand-primary)]" />}
                        </ChartTooltip>
                        <div className="text-body sm:text-right">
                          {vehicle.avgEfficiency === null ? <p className="font-semibold text-[var(--color-text-secondary)]">Insufficient valid cycles</p> : <>
                            <p className="font-semibold tabular-nums text-[var(--color-text-primary)]">{vehicle.avgEfficiency.toFixed(2)} km/L</p>
                            <p className={`text-caption font-medium tabular-nums ${delta !== null && delta > 0 ? 'text-[var(--color-brand-success)]' : delta !== null && delta < 0 ? 'text-[var(--color-brand-warning)]' : 'text-[var(--color-text-secondary)]'}`}>
                              {delta === 0 ? 'At fleet average' : `${delta !== null && delta > 0 ? '+' : ''}${delta?.toFixed(2)} km/L${percentDifference === null ? '' : ` (${percentDifference > 0 ? '+' : ''}${percentDifference.toFixed(1)}%)`}`}
                            </p>
                          </>}
                        </div>
                      </div>
                    );
                  })}
                </div>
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
                <p className="px-4 pb-4 pt-2 text-caption text-[var(--color-text-secondary)]">Cycle counts make sample size visible. This comparison is descriptive; it does not adjust for truck model, route, load, or driver.</p>
              </>
            )}
          </figure>
        )}
      </section>
    </div>
  );
}
