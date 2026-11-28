import type { FuelFillUp } from '../types';
import { Download } from 'lucide-react';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import { exportRowsToCsv, printRowsAsPdf } from '../../../lib/utils/frontendExport';
import { formatFuelExportDate, summarizeFuelFillUps } from '../fuelReportData';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';

export default function FleetWideReport({
  fillUps,
  onExport,
  exportDisabled = false,
}: {
  fillUps: FuelFillUp[];
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
}) {
  const rows = summarizeFuelFillUps(fillUps).map((summary) => ({
    plate: summary.vehicleName,
    model: summary.model,
    count: summary.fillUpsCount,
    liters: summary.totalLiters,
    cost: summary.totalCost,
    validCycles: summary.efficiencyCount,
    efficiency: summary.averageEfficiency,
  }));
  const headers = ['Vehicle', 'Model', 'Fill-ups', 'Total Liters', 'Total Fuel Cost (PHP)', 'Valid Cycles', 'Average Efficiency (km/L)'];
  const data = rows.map((row) => [row.plate, row.model, row.count, row.liters, row.cost, row.validCycles, row.efficiency ?? 'Insufficient Data']);
  const filters: FuelReportExportFilters = {};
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
        <button type="button" disabled={exportDisabled || !rows.length} onClick={() => void exportCsv()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Export CSV</button>
        <button type="button" disabled={exportDisabled || !rows.length} onClick={() => void exportExcel()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"><Download size={15} />Export Excel</button>
        <button type="button" disabled={exportDisabled || !rows.length} onClick={() => printRowsAsPdf('Fleet Fuel Cost', headers, data, undefined, () => onExport?.('pdf', filters) ?? Promise.resolve(true))} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"><Download size={15} />Export PDF</button>
      </div>
      <div id="fuel-fleet-report-table" className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card-bg)]">
        <table className="w-full text-left text-sm">
          <thead><tr><th className="p-2">Vehicle</th><th className="p-2">Model</th><th className="p-2">Fill-ups</th><th className="p-2">Liters</th><th className="p-2">Fuel cost</th><th className="p-2">Valid Cycles</th><th className="p-2">Average km/L</th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.plate} className="border-t"><td className="p-2">{row.plate}</td><td className="p-2">{row.model}</td><td className="p-2">{row.count}</td><td className="p-2">{row.liters.toFixed(2)} L</td><td className="p-2">₱{row.cost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td><td className="p-2">{row.validCycles}</td><td className="p-2">{row.efficiency == null ? 'Insufficient Data' : `${row.efficiency.toFixed(1)} km/L`}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={7} className="p-4 text-center">No fuel records for this period.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
