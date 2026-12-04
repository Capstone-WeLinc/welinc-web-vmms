import type { FuelFillUp } from '../types';
import { Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { printRowsAsPdf, exportRowsToCsv } from '../../../lib/utils/frontendExport';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import { excludeVoidedFuelFillUps, formatFuelExportDate, summarizeFuelFillUps } from '../fuelReportData';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';
import { DataTable, SearchInput } from '../../../components/ui/StandardTable';
import FormSelect from '../../../components/ui/FormSelect';

interface FuelCostSummaryProps {
  fillUps: FuelFillUp[];
  loading?: boolean;
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
}

export default function FuelCostSummary({ fillUps = [], loading = false, onExport, exportDisabled = false }: FuelCostSummaryProps) {
  const [selectedVehicle, setSelectedVehicle] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const activeFillUps = useMemo(() => excludeVoidedFuelFillUps(fillUps), [fillUps]);
  const uniqueVehicles = useMemo(() => {
    const vehicles = new Map(activeFillUps.filter((fillUp) => fillUp.vehicleId).map((fillUp) => [fillUp.vehicleId, fillUp.vehicleName || fillUp.vehicleId]));
    return [{ id: 'All', label: 'All Vehicles' }, ...Array.from(vehicles, ([id, label]) => ({ id, label }))];
  }, [activeFillUps]);

  const filteredFillUps = useMemo(() => {
    return activeFillUps.filter(f => {
      const matchesVehicle = selectedVehicle === 'All' || f.vehicleId === selectedVehicle;

      const cleanQuery = searchQuery.trim().toLowerCase();
      const matchesSearch = !cleanQuery ? true : (
        (f.vehicleId?.toLowerCase().includes(cleanQuery)) ||
        (f.vehicleName?.toLowerCase().includes(cleanQuery)) ||
        (f.vehicleModel?.toLowerCase().includes(cleanQuery))
      );

      return matchesVehicle && matchesSearch;
    });
  }, [activeFillUps, selectedVehicle, searchQuery]);

  const summaryData = useMemo(() => summarizeFuelFillUps(filteredFillUps), [filteredFillUps]);

  const totalPages = Math.ceil(summaryData.length / itemsPerPage);

  const exportFilters: FuelReportExportFilters = {
    ...(selectedVehicle !== 'All' ? { vehicleId: selectedVehicle } : {}),
    searchApplied: Boolean(searchQuery.trim()),
  };
  const exportHeaders = ['Vehicle', 'Model', 'Total Fill-Ups', 'Total Liters', 'Average Price per Liter (PHP)', 'Total Fuel Cost (PHP)', 'Valid Cycles', 'Average Efficiency (km/L)'];
  const exportRows = summaryData.map((item) => [
      item.vehicleName, item.model, item.fillUpsCount, item.totalLiters,
      item.totalLiters > 0 ? `₱${(item.totalCost / item.totalLiters).toFixed(2)}` : '₱0.00',
      `₱${item.totalCost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      item.efficiencyCount,
      item.averageEfficiency == null ? 'Insufficient Data' : `${item.averageEfficiency.toFixed(1)} km/L`,
    ]);
  const handleExportPDF = () => {
    if (!summaryData.length) return;
    printRowsAsPdf('Fuel Cost Summary', exportHeaders, exportRows, undefined, () => onExport?.('pdf', exportFilters) ?? Promise.resolve(true));
  };
  const handleExportExcel = async () => {
    if (summaryData.length === 0 || !(await (onExport?.('excel', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsAsXlsx(`fuel_cost_summary_${formatFuelExportDate(new Date())}.xlsx`, 'Fuel Cost Summary', [exportHeaders, ...summaryData.map((item) => [
      item.vehicleName || item.vehicleId,
      item.model,
      item.fillUpsCount,
      item.totalLiters,
      item.totalLiters > 0 ? item.totalCost / item.totalLiters : 0,
      item.totalCost,
      item.efficiencyCount,
      item.averageEfficiency ?? 'Insufficient Data',
    ])]);
  };
  const handleExportCsv = async () => {
    if (summaryData.length === 0 || !(await (onExport?.('csv', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsToCsv(`fuel_cost_summary_${formatFuelExportDate(new Date())}.csv`, exportHeaders, exportRows);
  };
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedSummaryData = useMemo(() => {
    return summaryData.slice(startIndex, startIndex + itemsPerPage);
  }, [summaryData, startIndex]);

  // Calculate fleet-wide totals based on filtered dataset
  const fleetTotals = useMemo(() => {
    const totals = summaryData.reduce(
      (acc, item) => {
        acc.fillUps += item.fillUpsCount;
        acc.liters += item.totalLiters;
        acc.totalCost += item.totalCost;
        acc.efficiencyDistance += item.validCycleDistanceKm;
        acc.efficiencyFuel += item.validCycleFuelLiters;
        acc.efficiencyCount += item.efficiencyCount;
        return acc;
      },
      { fillUps: 0, liters: 0, totalCost: 0, efficiencyDistance: 0, efficiencyFuel: 0, efficiencyCount: 0 }
    );

    return {
      ...totals,
      avgPricePerLiter: totals.liters > 0 ? totals.totalCost / totals.liters : 0,
      avgEfficiency: totals.efficiencyFuel > 0 ? totals.efficiencyDistance / totals.efficiencyFuel : null,
    };
  }, [summaryData]);

  return (
    <div className="min-w-0 max-w-full space-y-6">

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div className="flex flex-wrap items-center gap-3">

          <SearchInput
            className="w-full sm:w-60"
            aria-label="Search vehicle or model"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
            onClear={() => { setSearchQuery(''); setCurrentPage(1); }}
            placeholder="Search vehicle or model..."
          />

          <FormSelect
            id="fuel-cost-vehicle-filter"
            ariaLabel="Filter by vehicle"
            value={selectedVehicle}
            onChange={(nextVehicle) => {
              setSelectedVehicle(nextVehicle);
              setCurrentPage(1);
            }}
            placeholder="Filter by vehicle"
            options={uniqueVehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.label }))}
            className="h-11 min-w-[13rem] sm:w-auto"
          />

        </div>
        <div className="flex items-center gap-2.5">
          <button type="button" disabled={exportDisabled || !summaryData.length} onClick={() => void handleExportCsv()} className="rounded-xl border px-4 h-11 text-sm font-medium disabled:opacity-50">Export CSV</button>
          <button type="button" disabled={exportDisabled || !summaryData.length} onClick={() => void handleExportExcel()} className="rounded-xl bg-[var(--color-brand-success)]/15 border border-[var(--color-brand-success)]/20 px-4 h-11 text-sm font-medium text-[var(--color-brand-success)] hover:bg-[var(--color-brand-success)]/25 transition active:scale-95 cursor-pointer flex items-center gap-2 disabled:opacity-50">
            <Download size={16} />
            Export .xlsx
          </button>
          <button type="button" disabled={exportDisabled || !summaryData.length} onClick={handleExportPDF} className="rounded-xl bg-[var(--color-brand-primary)]/15 border border-[var(--color-brand-primary)]/20 px-4 h-11 text-sm font-medium text-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary)]/25 transition active:scale-95 cursor-pointer flex items-center gap-2 disabled:opacity-50">
            <Download size={16} />
            Export PDF
          </button>
        </div>

      </div>

      <div id="fuel-cost-summary-table" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[#dde4ef] bg-white shadow-sm">
        <DataTable
          data={paginatedSummaryData}
          getRowKey={(item) => item.vehicleId}
          loading={loading}
          minWidth="1100px"
          emptyMessage="No fuel records match this period and filters."
          columns={[
            { key: 'vehicle', header: 'Vehicle', width: '16%', render: (item) => <span className="font-semibold">{item.vehicleName || 'Vehicle unavailable'}</span> },
            { key: 'model', header: 'Model', width: '17%', render: (item) => item.model },
            { key: 'fill-ups', header: 'Fill-ups', align: 'right', width: '9%', render: (item) => <span className="font-mono tabular-nums">{item.fillUpsCount}</span> },
            { key: 'liters', header: 'Liters', align: 'right', width: '10%', render: (item) => <span className="font-mono tabular-nums">{item.totalLiters.toLocaleString()} L</span> },
            { key: 'avg-price', header: 'Avg price/L', align: 'right', width: '11%', render: (item) => <span className="font-mono tabular-nums">₱{(item.totalLiters > 0 ? item.totalCost / item.totalLiters : 0).toFixed(2)}</span> },
            { key: 'fuel-cost', header: 'Fuel cost', align: 'right', width: '13%', render: (item) => <span className="font-semibold font-mono tabular-nums">₱{item.totalCost.toLocaleString()}</span> },
            { key: 'cycles', header: 'Cycles', align: 'right', width: '9%', render: (item) => <span className="font-mono tabular-nums">{item.efficiencyCount}</span> },
            { key: 'efficiency', header: 'Avg efficiency', align: 'right', width: '15%', render: (item) => <span className={`font-semibold font-mono tabular-nums ${item.averageEfficiency != null && item.averageEfficiency >= 8.0 ? 'text-[var(--color-brand-success)]' : 'text-[var(--color-brand-danger)]'}`}>{item.averageEfficiency == null ? 'Insufficient Data' : `${item.averageEfficiency.toFixed(1)} km/L`}</span> },
          ]}
        />
        {!loading && summaryData.length > 0 && (
          <div className="grid min-w-0 grid-cols-2 gap-3 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)] px-4 py-3 text-xs text-[var(--color-text-secondary)] sm:grid-cols-4 xl:grid-cols-8">
            <strong className="text-sm text-[var(--color-text-primary)]">Fleet total</strong>
            <span>{fleetTotals.fillUps.toLocaleString()} fill-ups</span>
            <span>{fleetTotals.liters.toLocaleString()} L</span>
            <span>₱{fleetTotals.avgPricePerLiter.toFixed(2)} / L</span>
            <span className="font-semibold text-[var(--color-text-primary)]">₱{fleetTotals.totalCost.toLocaleString()}</span>
            <span>{fleetTotals.efficiencyCount.toLocaleString()} cycles</span>
            <span className="font-semibold text-[var(--color-brand-primary)]">{fleetTotals.avgEfficiency === null ? 'Insufficient data' : `${fleetTotals.avgEfficiency.toFixed(1)} km/L`}</span>
            <span>{summaryData.length} vehicles</span>
          </div>
        )}
      </div>

      <div className="pt-2 flex items-center justify-between text-sm text-[var(--color-text-secondary)]">
        <div>
          Showing <span className="text-[var(--color-text-primary)] font-semibold">{paginatedSummaryData.length}</span> of{' '}
          <span className="text-[var(--color-text-primary)] font-semibold">{summaryData.length}</span> matching entries
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
            disabled={currentPage === 1}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-20 transition cursor-pointer disabled:cursor-not-allowed"
            aria-label="Previous Page"
          >
            <ChevronLeft size={16} />
          </button>

          <span className="text-xs text-[var(--color-text-secondary)] select-none font-medium">
            Page {currentPage} of {totalPages || 1}
          </span>

          <button
            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
            disabled={currentPage === totalPages || totalPages === 0}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-20 transition cursor-pointer disabled:cursor-not-allowed"
            aria-label="Next Page"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
