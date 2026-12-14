import type { FuelFillUp } from '../types';
import { Droplet, Eye, AlertTriangle, Download, FileSpreadsheet, Settings2 } from 'lucide-react';
import { useEffect, useState, useMemo } from 'react';
import { exportRowsToCsv, printRowsAsPdf } from '../../../lib/utils/frontendExport';
import { exportRowsAsXlsx } from '../../../lib/utils/excelExport';
import ViewFuelLogModal from './ViewFuelLogModal';
import ImportFuelStatement from './ImportFuelStatement';
import type { FuelStation, FuelVehicle } from '../../../lib/api/fuelService';
import type { FuelReportExportFilters } from '../../../lib/api/fuelService';
import { buildFuelLogExportRows, filterFuelFillUps, formatFuelEntryDate, formatFuelExportDate, fuelLogExportHeaders, type FuelLogFilters } from '../fuelReportData';
import {
  ActionMenu,
  ConfirmationModal,
  DataTable,
  ExportButton,
  Pagination,
  SearchInput,
  FilterDropdown,
  checkboxClasses,
} from "../../../components/ui";

interface InputFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
  className?: string;
}

function InputField({ label, id, className, ...props }: InputFieldProps) {
  return (
    <div className="flex flex-col gap-1 w-full">
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wider">
          {label}
        </label>
      )}
      <input
        id={id}
        className={`${className ?? ''} w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]`}
        {...props}
      />
    </div>
  );
}

interface SelectOption {
  value: string;
  label: string;
}

interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  id: string;
  options: SelectOption[];
  className?: string;
}

function SelectField({ label, id, options, className, ...props }: SelectFieldProps) {
  return (
    <div className="flex flex-col gap-1 w-full">
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wider">
          {label}
        </label>
      )}
      <select
        id={id}
        className={`${className ?? ''} w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] appearance-none cursor-pointer`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-[var(--color-input-bg)] text-[var(--color-text-primary)]">
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// Semantic className constants and inline style objects
const containerClasses = 'space-y-4';
const searchRowClasses = 'flex flex-col gap-4 md:flex-row md:items-end md:justify-between';
const actionsGroupClasses = 'flex flex-wrap gap-2 shrink-0';
const actionButtonBase = 'flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all duration-200 active:scale-95 cursor-pointer';
const actionButtonFilter = `${actionButtonBase} rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]`;
const successActionButton = `${actionButtonBase} rounded-xl border border-[var(--color-brand-primary)]/20 bg-[var(--color-brand-primary)]/15 text-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary)]/25`;

interface FuelLogProps {
  fillUps: FuelFillUp[];
  loading?: boolean;
  onDelete?: (id: string, reason: string) => Promise<void> | void;
  onDownloadReceipt?: (fillUpId: string, name: string) => void;
  onLogFillUp?: () => void;
  onConfigureStations?: () => void;
  stations?: FuelStation[];
  vehicles?: FuelVehicle[];
  onImportComplete?: () => Promise<void>;
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  exportDisabled?: boolean;
  initialSearch?: string;
  targetFuelEntryId?: string;
  onFiltersChange?: (filters: FuelLogFilters) => void;
}

export default function FuelLog({ fillUps = [], loading = false, onDelete, onDownloadReceipt, onLogFillUp, onConfigureStations, stations = [], vehicles = [], onImportComplete, onExport, exportDisabled = false, initialSearch = '', targetFuelEntryId, onFiltersChange }: FuelLogProps) {
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [selectedViewRecord, setSelectedViewRecord] = useState<FuelFillUp | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [voidTargetIds, setVoidTargetIds] = useState<string[]>([]);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const resetPagination = () => {
    setCurrentPage(1);
    setSelectedIds([]);
  };

  const vehiclesOptions = useMemo(() => {
    const labels = new Map(fillUps.filter((fillUp) => fillUp.vehicleId).map((fillUp) => [fillUp.vehicleId, fillUp.vehicleName || fillUp.vehicleId]));
    return [{ value: 'All', label: 'All Vehicles' }, ...Array.from(labels, ([value, label]) => ({ value, label }))];
  }, [fillUps]);

  const filteredFillUps = useMemo(() => {
    return filterFuelFillUps(fillUps, { search, vehicleId: vehicleFilter, date: dateFilter, station: stationFilter });
  }, [fillUps, search, vehicleFilter, dateFilter, stationFilter]);
  const selectableFillUps = useMemo(() => filteredFillUps.filter((fillUp) => !fillUp.isVoided), [filteredFillUps]);

  useEffect(() => {
    // Keep the parent filter state synchronized with this panel's controls.
    onFiltersChange?.({ search, vehicleId: vehicleFilter, date: dateFilter, station: stationFilter });
  }, [dateFilter, onFiltersChange, search, stationFilter, vehicleFilter]);


  useEffect(() => {
    const selectableIds = new Set(selectableFillUps.map((fillUp) => fillUp.id));
    // Keep bulk selection limited to the currently visible non-voided fuel records.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedIds((current) => current.filter((id) => selectableIds.has(id)));
  }, [selectableFillUps]);

  const totalPages = Math.ceil(filteredFillUps.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedFillUps = filteredFillUps.slice(startIndex, startIndex + itemsPerPage);

  useEffect(() => {
    // Apply a notification link's filters after the route changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearch(initialSearch);
    setVehicleFilter('All');
    setDateFilter('');
    setStationFilter('');
    setCurrentPage(1);
    setSelectedIds([]);
  }, [initialSearch, targetFuelEntryId]);

  useEffect(() => {
    if (!targetFuelEntryId) return;
    const targetIndex = filteredFillUps.findIndex(
      (entry) => entry.id === targetFuelEntryId,
    );
    if (targetIndex < 0) return;
    // Navigate to the page that contains a fuel entry opened from a notification.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrentPage(Math.floor(targetIndex / itemsPerPage) + 1);
  }, [filteredFillUps, itemsPerPage, targetFuelEntryId]);

  useEffect(() => {
    if (!targetFuelEntryId || !paginatedFillUps.some((entry) => entry.id === targetFuelEntryId)) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector('#fuel-log-table .fuel-entry-target-row')
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [paginatedFillUps, targetFuelEntryId]);

  const openVoidConfirmation = (ids: string[]) => {
    setVoidTargetIds(ids);
    setVoidReason('');
    setVoidError('');
  };

  const confirmVoid = async () => {
    const reason = voidReason.trim();
    if (!reason) { setVoidError('A reason is required to void fuel entries.'); return; }
    if (!onDelete || !voidTargetIds.length || isVoiding) return;
    setIsVoiding(true);
    setVoidError('');
    try {
      for (const id of voidTargetIds) {
        await onDelete(id, reason);
        setVoidTargetIds((current) => current.filter((targetId) => targetId !== id));
        setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
      }
      setSelectedIds((current) => current.filter((id) => !voidTargetIds.includes(id)));
      setVoidTargetIds([]);
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Unable to void the selected fuel entries.');
    } finally {
      setIsVoiding(false);
    }
  };

  const handleView = (fillUp: FuelFillUp) => {
    setSelectedViewRecord(fillUp);
    setIsViewOpen(true);
  };

  useEffect(() => {
    const closeActionMenu = () => {
      setOpenActionMenuId(null);
      setIsExportMenuOpen(false);
    };
    document.addEventListener('click', closeActionMenu);
    return () => document.removeEventListener('click', closeActionMenu);
  }, []);

  const exportFilters: FuelReportExportFilters = {
    ...(vehicleFilter !== 'All' ? { vehicleId: vehicleFilter } : {}),
    ...(dateFilter ? { entryDate: dateFilter } : {}),
    searchApplied: Boolean(search.trim()),
    stationFilterApplied: Boolean(stationFilter.trim()),
  };
  const handleExportXLSX = async () => {
    const rows = buildFuelLogExportRows(filteredFillUps);
    if (rows.length === 0) return;
    if (!(await (onExport?.('excel', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsAsXlsx(`fuel_log_${formatFuelExportDate(new Date())}.xlsx`, 'Fuel Log', [fuelLogExportHeaders, ...rows]);
  };

  const handleExportPDF = () => {
    const rows = buildFuelLogExportRows(filteredFillUps);
    if (rows.length === 0) return;
    printRowsAsPdf('Fuel Log', fuelLogExportHeaders, rows, undefined, () => onExport?.('pdf', exportFilters) ?? Promise.resolve(true));
  };
  const handleExportCsv = async () => {
    const rows = buildFuelLogExportRows(filteredFillUps);
    if (rows.length === 0 || !(await (onExport?.('csv', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsToCsv(`fuel_log_${formatFuelExportDate(new Date())}.csv`, fuelLogExportHeaders, rows);
  };

  return (
    <div className={containerClasses}>
      {/* Search + Actions Row */}
      <div className={searchRowClasses}>
        <div className="min-w-0">
          <SearchInput
            placeholder="Search by vehicle name, plate, or station..."
            value={search}
            onChange={(e) => {
              resetPagination();
              setSearch(e.target.value);
            }}
          />
        </div>
        <div className={actionsGroupClasses}>
          {onLogFillUp && (
            <button type="button" onClick={onLogFillUp} className={successActionButton}>
              <Droplet size={16} strokeWidth={1.8} />
              Log Fill-up
            </button>
          )}
          {onImportComplete && (
            <button type="button" onClick={() => setShowImport(true)} className={actionButtonFilter}>
              <FileSpreadsheet size={16} strokeWidth={1.8} />
              Import Statement
            </button>
          )}
          <ExportButton
            disabled={exportDisabled || selectableFillUps.length === 0}
            open={isExportMenuOpen}
            onDismiss={() => setIsExportMenuOpen(false)}
            onToggle={(event) => {
                event.stopPropagation();
                setIsExportMenuOpen((current) => !current);
              }}
            onPdf={() => {
              setIsExportMenuOpen(false);
              handleExportPDF();
            }}
            onExcel={() => {
              setIsExportMenuOpen(false);
              void handleExportXLSX();
            }}
            onCsv={() => {
              setIsExportMenuOpen(false);
              void handleExportCsv();
            }}
          />
          {onConfigureStations && (
            <button
              type="button"
              onClick={onConfigureStations}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#070b45] px-4 text-sm font-bold uppercase text-white transition hover:bg-[#11175f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
            >
              <Settings2 size={16} aria-hidden="true" />
              Configure fuel stations
            </button>
          )}
          <FilterDropdown
            open={showFilters}
            onToggle={() => setShowFilters((current) => !current)}
            statuses={[]}
            selectedStatuses={[]}
            onStatusChange={() => {}}
            dateFrom=""
            dateTo=""
            onDateFromChange={() => {}}
            onDateToChange={() => {}}
            onClear={() => {
              resetPagination();
              setVehicleFilter('All');
              setStationFilter('');
              setDateFilter('');
            }}
            showStatuses={false}
            showDateRange={false}
            activeCount={(vehicleFilter !== 'All' ? 1 : 0) + (stationFilter.trim() ? 1 : 0) + (dateFilter ? 1 : 0)}
            notifyOnChange={false}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Vehicle"
                id="fuelVehicleFilter"
                value={vehicleFilter}
                options={vehiclesOptions}
                onChange={(e) => { resetPagination(); setVehicleFilter(e.target.value); }}
              />
              <InputField
                id="fuelStationFilter"
                label="Station"
                placeholder="e.g. Petron"
                value={stationFilter}
                onChange={(e) => { resetPagination(); setStationFilter(e.target.value); }}
              />
              <InputField
                id="fuelDateFilter"
                label="Date"
                type="date"
                value={dateFilter}
                onChange={(e) => { resetPagination(); setDateFilter(e.target.value); }}
              />
            </div>
          </FilterDropdown>
        </div>
      </div>

      {onDelete && selectedIds.length > 0 && (
        <div className="mb-4 rounded-xl border border-[var(--color-brand-danger)]/30 bg-[var(--color-brand-danger)]/10 p-4 animate-fadeIn">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[var(--color-brand-danger)] shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-bold text-[var(--color-brand-danger)]">
                Void {selectedIds.length} selected record{selectedIds.length > 1 ? 's' : ''}? A reason is required and the entries will remain in the audit history.
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => openVoidConfirmation(selectedIds)}
                className="font-medium rounded-lg transition-all duration-200 active:scale-95 focus:outline-none bg-[var(--color-brand-danger)] hover:bg-[var(--color-brand-danger)]/90 text-white border border-[var(--color-brand-danger)] px-3 py-1.5 text-xs cursor-pointer"
              >
                Void selected
              </button>
              <button
                onClick={() => setSelectedIds([])}
                className="font-medium rounded-lg transition-all duration-200 active:scale-95 focus:outline-none bg-[var(--color-card-bg)] hover:bg-[var(--color-card-bg-hover)] text-[var(--color-text-secondary)] border border-[var(--color-border)] px-3 py-1.5 text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table Structure */}
      <div id="fuel-log-table">
        <DataTable
          data={paginatedFillUps}
          loading={loading}
          getRowKey={(fillUp) => fillUp.id}
          getRowClassName={(fillUp) => fillUp.id === targetFuelEntryId
            ? 'fuel-entry-target-row bg-[var(--color-brand-warning)]/10 outline outline-1 outline-[var(--color-brand-warning)]'
            : ''}
          minWidth="1120px"
          emptyMessage="No records found matching your filters."
          columns={[
            ...(onDelete ? [{
              key: 'select',
              header: (
                <input
                  type="checkbox"
                  className={checkboxClasses}
                  disabled={selectableFillUps.length === 0}
                  checked={selectableFillUps.length > 0 && selectableFillUps.every((fillUp) => selectedIds.includes(fillUp.id))}
                  onChange={e => {
                    if (e.target.checked) {
                      setSelectedIds(selectableFillUps.map((fillUp) => fillUp.id));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                />
              ),
              width: '4%',
              render: (fillUp: FuelFillUp) => (
                <input
                  type="checkbox"
                  className={checkboxClasses}
                  checked={selectedIds.includes(fillUp.id)}
                  disabled={Boolean(fillUp.isVoided)}
                  onClick={(event) => event.stopPropagation()}
                  onChange={e => {
                    if (fillUp.isVoided) return;
                    if (e.target.checked) {
                      setSelectedIds(prev => [...prev, fillUp.id]);
                    } else {
                      setSelectedIds(prev => prev.filter(id => id !== fillUp.id));
                    }
                  }}
                />
              ),
            }] : []),
            {
              key: 'vehicle',
              header: 'Vehicle',
              width: '17%',
              render: (fillUp) => {
                const registeredVehicle = vehicles.find((vehicle) =>
                  vehicle.id === fillUp.vehicleId ||
                  vehicle.value === fillUp.vehicleId ||
                  vehicle.plateNumber === fillUp.vehicleId,
                );
                const responseName = fillUp.vehicleName?.trim() ?? '';
                const responseNameIsId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(responseName);
                const vehicleName = registeredVehicle?.plateNumber ?? registeredVehicle?.value ??
                  (!responseNameIsId && responseName ? responseName : 'Vehicle unavailable');
                return (
                  <div className="min-w-0">
                    <div className="break-words font-bold text-[var(--color-text-primary)]">{vehicleName}</div>
                    {fillUp.vehicleModel?.trim() && (
                      <div className="break-words text-xs text-[var(--color-text-secondary)]">{fillUp.vehicleModel}</div>
                    )}
                  </div>
                );
              },
            },
            { key: 'date', header: 'Date / Status', width: '15%', render: (fillUp) => <span>{formatFuelEntryDate(fillUp.date)}{fillUp.isVoided && <strong className="ml-2 text-red-600">VOID</strong>}<small className="block text-xs">{fillUp.isFullTank ? 'Full tank' : 'Partial'} · {fillUp.isVoided ? 'Excluded' : fillUp.fuelClassification}</small></span> },
            { key: 'liters', header: 'Liters', width: '8%', render: (fillUp) => <span className="font-sans tabular-nums">{fillUp.liters}L</span> },
            { key: 'price', header: 'Price/L', width: '8%', render: (fillUp) => <span className="font-sans tabular-nums">₱{fillUp.pricePerLiter?.toFixed(2)}</span> },
            { key: 'total', header: 'Total Cost', width: '10%', render: (fillUp) => <span className="font-bold font-sans tabular-nums">₱{fillUp.totalCost?.toLocaleString()}</span> },
            { key: 'odometer', header: 'Odometer', width: '10%', render: (fillUp) => <span className="font-sans tabular-nums">{fillUp.odometer?.toLocaleString()} km</span> },
            {
              key: 'efficiency',
              header: 'Efficiency',
              width: '10%',
              render: (fillUp) => (
                <span className={`font-bold font-sans tabular-nums ${fillUp.isVoided ? 'text-[var(--color-text-secondary)]' : fillUp.anomaly ? 'text-[var(--color-brand-danger)]' : 'text-[var(--color-brand-success)]'}`}>
                  {fillUp.isVoided ? '—' : fillUp.efficiency == null ? 'N/A' : `${fillUp.efficiency.toFixed(1)} km/L`}
                </span>
              ),
            },
            {
              key: 'anomalyResolution',
              header: 'Anomaly / Resolution Note',
              width: '16%',
              render: (fillUp) => fillUp.anomaly ? (
                <div className="max-w-56 whitespace-normal text-xs">
                  <strong className="text-[var(--color-brand-danger)]">{fillUp.anomaly.status}</strong>
                  <p className="mt-1">{fillUp.anomaly.note?.trim() || 'No resolution note recorded.'}</p>
                </div>
              ) : <span className="text-[var(--color-text-secondary)]">-</span>,
            },
            { key: 'station', header: 'Station', width: '10%', render: (fillUp) => fillUp.station ?? 'N/A' },
            { key: 'filledBy', header: 'Filled By', width: '10%', render: (fillUp) => fillUp.filledBy ?? 'N/A' },
            {
              key: 'actions',
              header: 'Actions',
              width: '7%',
              align: 'center',
              render: (fillUp) => (
                <ActionMenu
                  open={openActionMenuId === fillUp.id}
                  onDismiss={() => setOpenActionMenuId(null)}
                  onToggle={(event) => {
                    event.stopPropagation();
                    setOpenActionMenuId((current) =>
                      current === fillUp.id ? null : fillUp.id,
                    );
                  }}
                  items={[
                    {
                      label: 'View',
                      icon: Eye,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        handleView(fillUp);
                      },
                    },
                    ...(fillUp.receipt && onDownloadReceipt ? [{
                      label: 'Download receipt',
                      icon: Download,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        if (fillUp.receipt)
                          onDownloadReceipt?.(fillUp.id, fillUp.receipt.name);
                      },
                    }] : []),
                    ...(!fillUp.isVoided && onDelete ? [{
                      label: 'Void',
                      danger: true,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        openVoidConfirmation([fillUp.id]);
                      },
                    }] : []),
                  ]}
                />
              ),
            },
          ]}
        />
      </div>

      <div className="pl-1">
        {filteredFillUps.length > itemsPerPage && (
          <Pagination
            page={Math.min(currentPage, Math.max(1, totalPages))}
            totalPages={Math.max(1, totalPages)}
            totalItems={filteredFillUps.length}
            pageSize={itemsPerPage}
            onPageChange={setCurrentPage}
            onPageSizeChange={(pageSize) => {
              setItemsPerPage(pageSize);
              setCurrentPage(1);
            }}
          />
        )}
        <div className="text-xs text-[var(--color-text-secondary)]">
          {filteredFillUps.length !== fillUps.length && (
            <div>
              <button
                onClick={() => {
                  resetPagination();
                  setSearch('');
                  setVehicleFilter('All');
                  setDateFilter('');
                  setStationFilter('');
                }}
                className="text-[var(--color-brand-primary)] hover:text-[var(--color-brand-primary-dark)] transition text-left cursor-pointer font-medium"
              >
                Clear all active filters (total: {fillUps.length})
              </button>
            </div>
          )}
        </div>
      </div>

      {isViewOpen && selectedViewRecord && (
        <ViewFuelLogModal
          isOpen={isViewOpen}
          onClose={() => {
            setIsViewOpen(false);
            setSelectedViewRecord(null);
          }}
          fillUp={selectedViewRecord}
        />
      )}
      {showImport && onImportComplete && (
        <ImportFuelStatement
          stations={stations}
          vehicles={vehicles}
          onClose={() => setShowImport(false)}
          onImported={onImportComplete}
        />
      )}
      <ConfirmationModal
        isOpen={voidTargetIds.length > 0}
        title="Void Fuel Entry"
        variant="danger"
        confirmLabel={isVoiding ? 'Voiding...' : `Void ${voidTargetIds.length} ${voidTargetIds.length === 1 ? 'Entry' : 'Entries'}`}
        busy={isVoiding}
        confirmDisabled={!voidReason.trim()}
        message={(
          <div className="space-y-3 text-left">
            <p>Void {voidTargetIds.length} selected fuel {voidTargetIds.length === 1 ? 'entry' : 'entries'}? The records will remain in the audit history and be excluded from fuel totals and efficiency calculations.</p>
            <label className="block text-sm font-medium">
              Void reason <span className="text-[var(--color-brand-danger)]">*</span>
              <textarea aria-label="Void reason (required)" required maxLength={2000} rows={3} value={voidReason} disabled={isVoiding} onChange={(event) => setVoidReason(event.target.value)} className="mt-2 block w-full rounded-lg border border-[#c8ced8] bg-white p-3 text-sm outline-none focus:border-[#070b45]" />
            </label>
            {voidError && <p role="alert" className="text-sm text-red-700">{voidError}</p>}
          </div>
        )}
        onConfirm={() => { void confirmVoid(); }}
        onCancel={() => { if (!isVoiding) setVoidTargetIds([]); }}
      />
    </div>
  );
}
