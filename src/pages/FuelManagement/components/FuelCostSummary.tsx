import type { FuelFillUp } from '../types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { printRowsAsPdf, exportRowsToCsv } from '../../../lib/utils/frontendExport';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import { excludeVoidedFuelFillUps, formatFuelExportDate, summarizeFuelFillUps } from '../fuelReportData';
import { formatRecordReference } from '../../../lib/utils/displayReference';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';
import { DataTable, FilterDropdown, Pagination, SearchInput } from '../../../components/ui/StandardTable';
import FormSelect from '../../../components/ui/FormSelect';
import type { RegisterFuelReportExportActions } from '../../FuelReports/fuelReportExport';

const exportHeaders = ['Vehicle', 'Model', 'Total Fill-Ups', 'Total Liters', 'Average Price per Liter (PHP)', 'Total Fuel Cost (PHP)', 'Valid Cycles', 'Average Efficiency (km/L)'];

interface FuelCostSummaryProps {
  fillUps: FuelFillUp[];
  loading?: boolean;
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
  onExportActionsChange: RegisterFuelReportExportActions;
}

export default function FuelCostSummary({ fillUps = [], loading = false, onExport, exportDisabled = false, onExportActionsChange }: FuelCostSummaryProps) {
  const [selectedVehicle, setSelectedVehicle] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(5);

  const activeFillUps = useMemo(() => excludeVoidedFuelFillUps(fillUps), [fillUps]);
  const uniqueVehicles = useMemo(() => {
    const vehicles = new Map(activeFillUps.filter((fillUp) => fillUp.vehicleId).map((fillUp) => [fillUp.vehicleId, fillUp.vehicleName || formatRecordReference('Vehicle', fillUp.vehicleId)]));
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

  const totalPages = Math.max(1, Math.ceil(summaryData.length / itemsPerPage));

  const exportFilters = useMemo<FuelReportExportFilters>(() => ({
    ...(selectedVehicle !== 'All' ? { vehicleId: selectedVehicle } : {}),
    searchApplied: Boolean(searchQuery.trim()),
  }), [searchQuery, selectedVehicle]);
  const exportRows = useMemo(() => summaryData.map((item) => [
      item.vehicleName, item.model, item.fillUpsCount, item.totalLiters,
      item.totalLiters > 0 ? `₱${(item.totalCost / item.totalLiters).toFixed(2)}` : '₱0.00',
      `₱${item.totalCost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      item.efficiencyCount,
      item.averageEfficiency == null ? 'Insufficient Data' : `${item.averageEfficiency.toFixed(1)} km/L`,
    ]), [summaryData]);
  const handleExportPDF = useCallback(() => {
    if (!summaryData.length) return;
    printRowsAsPdf('Fuel Cost Summary', exportHeaders, exportRows, undefined, () => onExport?.('pdf', exportFilters) ?? Promise.resolve(true));
  }, [exportFilters, exportRows, onExport, summaryData.length]);
  const handleExportExcel = useCallback(async () => {
    if (summaryData.length === 0 || !(await (onExport?.('excel', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsAsXlsx(`fuel_cost_summary_${formatFuelExportDate(new Date())}.xlsx`, 'Fuel Cost Summary', [exportHeaders, ...summaryData.map((item) => [
      item.vehicleName || formatRecordReference('Vehicle', item.vehicleId),
      item.model,
      item.fillUpsCount,
      item.totalLiters,
      item.totalLiters > 0 ? item.totalCost / item.totalLiters : 0,
      item.totalCost,
      item.efficiencyCount,
      item.averageEfficiency ?? 'Insufficient Data',
    ])]);
  }, [exportFilters, onExport, summaryData]);
  const handleExportCsv = useCallback(async () => {
    if (summaryData.length === 0 || !(await (onExport?.('csv', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsToCsv(`fuel_cost_summary_${formatFuelExportDate(new Date())}.csv`, exportHeaders, exportRows);
  }, [exportFilters, exportRows, onExport, summaryData.length]);
  useEffect(() => {
    onExportActionsChange({ disabled: exportDisabled || !summaryData.length, onPdf: handleExportPDF, onExcel: handleExportExcel, onCsv: handleExportCsv });
  }, [exportDisabled, handleExportCsv, handleExportExcel, handleExportPDF, onExportActionsChange, summaryData.length]);
  const startIndex = (Math.min(currentPage, totalPages) - 1) * itemsPerPage;
  const paginatedSummaryData = useMemo(() => {
    return summaryData.slice(startIndex, startIndex + itemsPerPage);
  }, [itemsPerPage, summaryData, startIndex]);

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
            aria-label="Search vehicle or model"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
            onClear={() => { setSearchQuery(''); setCurrentPage(1); }}
            placeholder="Search vehicle or model..."
          />

          <FilterDropdown open={showFilters} onToggle={() => setShowFilters((current) => !current)} statuses={[]} selectedStatuses={[]} onStatusChange={() => {}} dateFrom="" dateTo="" onDateFromChange={() => {}} onDateToChange={() => {}} onClear={() => { setSelectedVehicle('All'); setShowFilters(false); }} showStatuses={false} showDateRange={false} activeCount={selectedVehicle === 'All' ? 0 : 1}>
            <label className="block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="fuel-cost-vehicle-filter">Vehicle</label>
            <FormSelect
              id="fuel-cost-vehicle-filter"
              ariaLabel="Filter by vehicle"
              value={selectedVehicle}
              onChange={(nextVehicle) => { setSelectedVehicle(nextVehicle); setCurrentPage(1); }}
              placeholder="All vehicles"
              options={uniqueVehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.label }))}
              className="mt-2 w-full"
            />
          </FilterDropdown>

        </div>
      </div>

      <div id="fuel-cost-summary-table" className="min-w-0 max-w-full overflow-hidden rounded-xl border border-transparent bg-[var(--color-card-bg)] shadow-card">
        <DataTable
          data={paginatedSummaryData}
          getRowKey={(item) => item.vehicleId}
          loading={loading}
          minWidth="1000px"
          containerClassName="rounded-none border-0 bg-transparent shadow-none"
          emptyMessage="No fuel records match this period and filters."
          columns={[
            { key: 'vehicle', header: 'Vehicle', width: '16%', render: (item) => <span className="font-semibold">{item.vehicleName || 'Vehicle unavailable'}</span> },
            { key: 'model', header: 'Model', width: '17%', render: (item) => item.model },
            { key: 'fill-ups', header: 'Fill-ups', align: 'right', width: '9%', render: (item) => <span className="font-sans tabular-nums">{item.fillUpsCount}</span> },
            { key: 'liters', header: 'Liters', align: 'right', width: '10%', render: (item) => <span className="font-sans tabular-nums">{item.totalLiters.toLocaleString()} L</span> },
            { key: 'avg-price', header: 'Avg price/L', align: 'right', width: '11%', render: (item) => <span className="font-sans tabular-nums">₱{(item.totalLiters > 0 ? item.totalCost / item.totalLiters : 0).toFixed(2)}</span> },
            { key: 'fuel-cost', header: 'Fuel cost', align: 'right', width: '13%', render: (item) => <span className="font-semibold font-sans tabular-nums">₱{item.totalCost.toLocaleString()}</span> },
            { key: 'cycles', header: 'Cycles', align: 'right', width: '9%', render: (item) => <span className="font-sans tabular-nums">{item.efficiencyCount}</span> },
            { key: 'efficiency', header: 'Avg efficiency', align: 'right', width: '15%', render: (item) => <span className={`font-semibold font-sans tabular-nums ${item.averageEfficiency != null && item.averageEfficiency >= 8.0 ? 'text-[var(--color-brand-success)]' : 'text-[var(--color-brand-danger)]'}`}>{item.averageEfficiency == null ? 'Insufficient Data' : `${item.averageEfficiency.toFixed(1)} km/L`}</span> },
          ]}
        />
        {!loading && summaryData.length > 0 && (
          <div className="grid min-w-0 grid-cols-2 gap-4 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)] px-4 py-4 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Fleet fill-ups', fleetTotals.fillUps.toLocaleString()],
              ['Fuel volume', `${fleetTotals.liters.toLocaleString()} L`],
              ['Average price / L', `₱${fleetTotals.avgPricePerLiter.toFixed(2)}`],
              ['Total fuel cost', `₱${fleetTotals.totalCost.toLocaleString()}`],
              ['Valid cycles', fleetTotals.efficiencyCount.toLocaleString()],
              ['Fleet efficiency', fleetTotals.avgEfficiency === null ? 'Insufficient data' : `${fleetTotals.avgEfficiency.toFixed(1)} km/L`],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <div className="text-caption text-[var(--color-text-secondary)]">{label}</div>
                <div className="mt-1 break-words text-body font-semibold tabular-nums text-[var(--color-text-primary)]">{value}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Pagination
        page={Math.min(currentPage, totalPages)}
        totalPages={totalPages}
        totalItems={summaryData.length}
        pageSize={itemsPerPage}
        pageSizeOptions={[5, 10, 20]}
        onPageChange={setCurrentPage}
        onPageSizeChange={(pageSize) => { setItemsPerPage(pageSize); setCurrentPage(1); }}
      />
    </div>
  );
}
