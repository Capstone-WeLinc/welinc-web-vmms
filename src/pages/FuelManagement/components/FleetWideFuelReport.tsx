import { useMemo, useState } from 'react';
import type { FuelFillUp } from '../types';
import { Download } from 'lucide-react';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import { exportRowsToCsv, printRowsAsPdf } from '../../../lib/utils/frontendExport';
import { formatFuelExportDate, summarizeFuelFillUps } from '../fuelReportData';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';
import { DataTable, Pagination, SearchInput, SortSelect, TableToolbar } from '../../../components/ui/StandardTable';

export default function FleetWideReport({
  fillUps,
  loading = false,
  onExport,
  exportDisabled = false,
}: {
  fillUps: FuelFillUp[];
  loading?: boolean;
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('cost-desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const rows = useMemo(() => summarizeFuelFillUps(fillUps).map((summary) => ({
    plate: summary.vehicleName,
    model: summary.model,
    count: summary.fillUpsCount,
    liters: summary.totalLiters,
    cost: summary.totalCost,
    validCycles: summary.efficiencyCount,
    validCycleDistanceKm: summary.validCycleDistanceKm,
    validCycleFuelLiters: summary.validCycleFuelLiters,
    efficiency: summary.averageEfficiency,
  })), [fillUps]);
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matchingRows = rows.filter((row) => !query || [row.plate, row.model].some((value) => value.toLowerCase().includes(query)));
    return matchingRows.sort((left, right) => {
      if (sort === 'cost-asc') return left.cost - right.cost;
      if (sort === 'liters-desc') return right.liters - left.liters;
      if (sort === 'vehicle-asc') return left.plate.localeCompare(right.plate);
      return right.cost - left.cost;
    });
  }, [rows, search, sort]);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const fleetTotals = useMemo(() => filteredRows.reduce((totals, row) => ({
    fillUps: totals.fillUps + row.count,
    liters: totals.liters + row.liters,
    cost: totals.cost + row.cost,
    validCycles: totals.validCycles + row.validCycles,
    validCycleDistanceKm: totals.validCycleDistanceKm + row.validCycleDistanceKm,
    validCycleFuelLiters: totals.validCycleFuelLiters + row.validCycleFuelLiters,
  }), { fillUps: 0, liters: 0, cost: 0, validCycles: 0, validCycleDistanceKm: 0, validCycleFuelLiters: 0 }), [filteredRows]);
  const fleetEfficiency = fleetTotals.validCycleFuelLiters > 0
    ? fleetTotals.validCycleDistanceKm / fleetTotals.validCycleFuelLiters
    : null;
  const headers = ['Vehicle', 'Model', 'Fill-ups', 'Total Liters', 'Total Fuel Cost (PHP)', 'Valid Cycles', 'Average Efficiency (km/L)'];
  const data = filteredRows.map((row) => [row.plate, row.model, row.count, row.liters, row.cost, row.validCycles, row.efficiency ?? 'Insufficient Data']);
  const filters: FuelReportExportFilters = { searchApplied: Boolean(search.trim()) };
  const exportExcel = async () => {
    if (!(await (onExport?.('excel', filters) ?? Promise.resolve(true)))) return;
    exportRowsAsXlsx(`fleet_fuel_cost_${formatFuelExportDate(new Date())}.xlsx`, 'Fleet Fuel Cost', [headers, ...data]);
  };
  const exportCsv = async () => {
    if (!(await (onExport?.('csv', filters) ?? Promise.resolve(true)))) return;
    exportRowsToCsv(`fleet_fuel_cost_${formatFuelExportDate(new Date())}.csv`, headers, data);
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end gap-2">
        <button type="button" disabled={exportDisabled || !filteredRows.length} onClick={() => void exportCsv()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Export CSV</button>
        <button type="button" disabled={exportDisabled || !filteredRows.length} onClick={() => void exportExcel()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"><Download size={15} />Export Excel</button>
        <button type="button" disabled={exportDisabled || !filteredRows.length} onClick={() => printRowsAsPdf('Fleet Fuel Cost', headers, data, undefined, () => onExport?.('pdf', filters) ?? Promise.resolve(true))} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"><Download size={15} />Export PDF</button>
      </div>
      <TableToolbar
        search={<SearchInput className="w-full sm:max-w-sm" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} onClear={() => { setSearch(''); setPage(1); }} placeholder="Search vehicle or model..." aria-label="Search fleet-wide fuel costs" />}
        sort={<SortSelect className="w-full sm:w-60" label="Sort fleet-wide fuel costs" value={sort} onChange={(value) => { setSort(value); setPage(1); }} options={[
          { value: 'cost-desc', label: 'Fuel cost: highest first' },
          { value: 'cost-asc', label: 'Fuel cost: lowest first' },
          { value: 'liters-desc', label: 'Liters: highest first' },
          { value: 'vehicle-asc', label: 'Vehicle: A to Z' },
        ]} />}
      />
      <div id="fuel-fleet-report-table" className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <DataTable
          data={pageRows}
          loading={loading}
          getRowKey={(row) => row.plate}
          minWidth="1050px"
          emptyMessage="No vehicles match this search for the selected period."
          columns={[
            { key: 'vehicle', header: 'Vehicle', width: '17%', render: (row) => <span className="font-semibold">{row.plate}</span> },
            { key: 'model', header: 'Model', width: '20%', render: (row) => row.model },
            { key: 'fill-ups', header: 'Fill-ups', align: 'right', width: '10%', render: (row) => <span className="tabular-nums">{row.count}</span> },
            { key: 'liters', header: 'Liters', align: 'right', width: '12%', render: (row) => <span className="tabular-nums">{row.liters.toFixed(2)} L</span> },
            { key: 'cost', header: 'Fuel cost', align: 'right', width: '15%', render: (row) => <span className="tabular-nums">₱{row.cost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span> },
            { key: 'cycles', header: 'Valid cycles', align: 'right', width: '12%', render: (row) => <span className="tabular-nums">{row.validCycles}</span> },
            { key: 'efficiency', header: 'Average km/L', align: 'right', width: '14%', render: (row) => <span className="tabular-nums">{row.efficiency == null ? 'Insufficient data' : `${row.efficiency.toFixed(1)} km/L`}</span> },
          ]}
        />
        {filteredRows.length > 0 && (
          <div className="grid gap-2 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)] px-4 py-3 text-xs text-[var(--color-text-secondary)] sm:grid-cols-2 xl:grid-cols-6">
            <strong className="text-sm text-[var(--color-text-primary)]">Fleet total · {filteredRows.length} vehicles</strong>
            <span>{fleetTotals.fillUps.toLocaleString()} fill-ups</span>
            <span>{fleetTotals.liters.toLocaleString('en-PH', { maximumFractionDigits: 2 })} L</span>
            <span className="font-semibold text-[var(--color-text-primary)]">₱{fleetTotals.cost.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span>{fleetTotals.validCycles.toLocaleString()} valid cycles</span>
            <span>{fleetEfficiency === null ? 'Insufficient data' : `${fleetEfficiency.toFixed(1)} km/L weighted`}</span>
          </div>
        )}
        <div className="border-t border-[var(--color-divider)] px-4">
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredRows.length}
            pageSize={pageSize}
            pageSizeOptions={[5, 10, 20, 50]}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        </div>
      </div>
    </div>
  );
}
