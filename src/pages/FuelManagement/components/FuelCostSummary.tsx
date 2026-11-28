import type { FuelFillUp } from '../types';
import { Download, ChevronLeft, ChevronRight, Filter, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { printRowsAsPdf, exportRowsToCsv } from '../../../lib/utils/frontendExport';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import { excludeVoidedFuelFillUps, formatFuelExportDate, summarizeFuelFillUps } from '../fuelReportData';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';

interface FuelCostSummaryProps {
  fillUps: FuelFillUp[];
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
}

export default function FuelCostSummary({ fillUps = [], onExport, exportDisabled = false }: FuelCostSummaryProps) {
  const [selectedVehicle, setSelectedVehicle] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const activeFillUps = useMemo(() => excludeVoidedFuelFillUps(fillUps), [fillUps]);
  const uniqueVehicles = useMemo(() => {
    const vehicles = new Map(activeFillUps.filter((fillUp) => fillUp.vehicleId).map((fillUp) => [fillUp.vehicleId, fillUp.vehicleName || fillUp.vehicleId]));
    return [{ id: 'All', label: 'All Vehicles' }, ...Array.from(vehicles, ([id, label]) => ({ id, label }))];
  }, [activeFillUps]);
  const selectedVehicleLabel = uniqueVehicles.find((vehicle) => vehicle.id === selectedVehicle)?.label ?? 'All Vehicles';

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
    <div className="space-y-6">

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div className="flex flex-wrap items-center gap-3">

          <div className="relative flex items-center h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3.5 focus-within:border-[var(--color-brand-primary)]/50 focus-within:ring-1 focus-within:ring-[var(--color-brand-primary)]/30 transition-all duration-200 w-full sm:w-60">
            <input
              type="text"
              value={searchQuery}
              aria-label="Search vehicle or model"
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search vehicle or model..."
              className={`bg-transparent text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] focus:outline-none w-full font-medium ${searchQuery ? 'pr-6' : ''}`}
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-[var(--color-text-secondary)] transition hover:text-[var(--color-text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          <div className="relative flex items-center h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] px-4 hover:bg-[var(--color-card-bg-hover)] transition-all duration-200 cursor-pointer">
            <Filter size={16} className="text-[var(--color-text-secondary)] mr-2 shrink-0" strokeWidth={1.8} />
            <span className="text-sm font-bold text-[var(--color-text-primary)] tracking-wide select-none">
              {selectedVehicleLabel}
            </span>
            <select
              value={selectedVehicle}
              aria-label="Filter by vehicle"
              onChange={(e) => {
                setSelectedVehicle(e.target.value);
                setCurrentPage(1);
              }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none"
            >
              {uniqueVehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id} className="bg-[var(--color-input-bg)] text-[var(--color-text-primary)] text-sm">
                  {vehicle.label}
                </option>
              ))}
            </select>
          </div>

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

      <div id="fuel-cost-summary-table" className="overflow-auto overscroll-contain rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card-bg)] lg:max-h-[min(40rem,calc(100vh-12rem))]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider">Vehicle</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider">Model</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-center">Total Fill-Ups</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-center">Total Liters</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-center">Avg Price/L</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-center">Total Fuel Cost</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-center">Valid Cycles</th>
              <th className="px-4 py-3.5 font-semibold text-xs uppercase tracking-wider text-right">Avg Efficiency</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--color-divider)]">
            {paginatedSummaryData.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">
                  No operational records parsed for this timeline.
                </td>
              </tr>
            ) : (
              paginatedSummaryData.map((item) => {
                const calculatedAvgPrice = item.totalLiters > 0 ? item.totalCost / item.totalLiters : 0;
                const calculatedAvgEfficiency = item.averageEfficiency;

                return (
                  <tr key={item.vehicleId} className="hover:bg-[var(--color-card-bg-hover)] transition-colors">
                    <td className="px-4 py-3 font-semibold text-[var(--color-text-primary)] font-mono">{item.vehicleName || item.vehicleId}</td>
                    <td className="px-4 py-3 text-[var(--color-text-secondary)]">{item.model}</td>
                    <td className="px-4 py-3 text-center text-[var(--color-text-secondary)] font-mono">{item.fillUpsCount}</td>
                    <td className="px-4 py-3 text-center text-[var(--color-text-secondary)] font-mono">{item.totalLiters.toLocaleString()}L</td>
                    <td className="px-4 py-3 text-center text-[var(--color-text-secondary)] font-mono">₱{calculatedAvgPrice.toFixed(2)}</td>
                    <td className="px-4 py-3 text-center text-[var(--color-text-primary)] font-semibold font-mono">₱{item.totalCost.toLocaleString()}</td>
                    <td className="px-4 py-3 text-center text-[var(--color-text-secondary)] font-mono">{item.efficiencyCount}</td>
                    <td className={`px-4 py-3 text-right font-semibold font-mono ${calculatedAvgEfficiency != null && calculatedAvgEfficiency >= 8.0 ? 'text-[var(--color-brand-success)]' : 'text-[var(--color-brand-danger)]'}`}>
                      {calculatedAvgEfficiency == null ? 'Insufficient Data' : `${calculatedAvgEfficiency.toFixed(1)} km/L`}
                    </td>
                  </tr>
                );
              })
            )}

            {summaryData.length > 0 && (
              <tr className="border-t border-[var(--color-border)] bg-[var(--color-card-bg)]/50 font-semibold">
                <td colSpan={2} className="px-4 py-4 text-[var(--color-text-primary)]">Fleet Total</td>
                <td className="px-4 py-4 text-center text-[var(--color-text-primary)] font-mono">{fleetTotals.fillUps}</td>
                <td className="px-4 py-4 text-center text-[var(--color-text-primary)] font-mono">{fleetTotals.liters.toLocaleString()}L</td>
                <td className="px-4 py-4 text-center text-[var(--color-text-secondary)] font-mono">₱{fleetTotals.avgPricePerLiter.toFixed(2)}</td>
                <td className="px-4 py-4 text-center text-[var(--color-text-primary)] font-mono">₱{fleetTotals.totalCost.toLocaleString()}</td>
                <td className="px-4 py-4 text-center text-[var(--color-text-secondary)] font-mono">{fleetTotals.efficiencyCount}</td>
                <td className="px-4 py-4 text-right text-[var(--color-brand-primary)] font-mono">{fleetTotals.avgEfficiency === null ? 'Insufficient Data' : `${fleetTotals.avgEfficiency.toFixed(1)} km/L`}</td>
              </tr>
            )}
          </tbody>
        </table>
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
