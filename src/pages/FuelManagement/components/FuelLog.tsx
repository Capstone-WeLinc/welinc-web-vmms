import type { FuelFillUp } from '../types';
import type { FuelChangeRequest } from '../types';
import { Droplet, Eye, Download, FileSpreadsheet, ListChecks } from 'lucide-react';
import { useCallback, useEffect, useState, useMemo } from 'react';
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
  Pagination,
  SearchInput,
  FilterDropdown,
} from "../../../components/ui";
import type { RegisterFuelReportExportActions } from '../../FuelReports/fuelReportExport';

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
const actionButtonBase = 'inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all duration-200 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2';
const actionButtonFilter = `${actionButtonBase} border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]`;

interface FuelLogProps {
  fillUps: FuelFillUp[];
  loading?: boolean;
  onVoid?: (id: string, reason: string) => Promise<void> | void;
  onRequestEdit?: (id: string, reason: string) => Promise<void> | void;
  onReviewRequest?: (id: string, requestId: string, decision: 'APPROVE' | 'REJECT', reason?: string) => Promise<void> | void;
  onEdit?: (fillUp: FuelFillUp, requestId: string) => void;
  isAdmin?: boolean;
  currentUserId?: string;
  onDownloadReceipt?: (fillUpId: string, name: string) => void;
  onLogFillUp?: () => void;
  stations?: FuelStation[];
  vehicles?: FuelVehicle[];
  onImportComplete?: () => Promise<void>;
  onExport?: (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => Promise<boolean>;
  onExportActionsChange: RegisterFuelReportExportActions;
  exportDisabled?: boolean;
  initialSearch?: string;
  targetFuelEntryId?: string;
  onFiltersChange?: (filters: FuelLogFilters) => void;
}

export default function FuelLog({ fillUps = [], loading = false, onVoid, onRequestEdit, onReviewRequest, onEdit, isAdmin = false, currentUserId, onDownloadReceipt, onLogFillUp, stations = [], vehicles = [], onImportComplete, onExport, onExportActionsChange, exportDisabled = false, initialSearch = '', targetFuelEntryId, onFiltersChange }: FuelLogProps) {
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [selectedViewRecord, setSelectedViewRecord] = useState<FuelFillUp | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [voidTargetIds, setVoidTargetIds] = useState<string[]>([]);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [editRequestTarget, setEditRequestTarget] = useState<FuelFillUp | null>(null);
  const [editRequestReason, setEditRequestReason] = useState('');
  const [editRequestError, setEditRequestError] = useState('');
  const [requestingEdit, setRequestingEdit] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<{ fillUp: FuelFillUp; request: FuelChangeRequest } | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewingRequest, setReviewingRequest] = useState(false);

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
  const selectableFillUps = useMemo(() => filteredFillUps.filter((fillUp) =>
    !fillUp.isVoided &&
    !fillUp.changeRequests?.some((request) => request.kind === 'VOID' && request.reviewStatus === 'PENDING')
  ), [filteredFillUps]);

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
  const selectablePageFillUps = paginatedFillUps.filter((fillUp) => selectableFillUps.some((item) => item.id === fillUp.id));
  const selectablePageIds = selectablePageFillUps.map((fillUp) => fillUp.id);
  const allSelectablePageRowsSelected = selectablePageIds.length > 0 && selectablePageIds.every((id) => selectedIds.includes(id));
  const someSelectablePageRowsSelected = selectablePageIds.some((id) => selectedIds.includes(id));
  const leaveSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds([]);
  };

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
    if (!reason) { setVoidError('A reason is required to request a fuel-entry void.'); return; }
    if (!onVoid || !voidTargetIds.length || isVoiding) return;
    setIsVoiding(true);
    setVoidError('');
    try {
      for (const id of voidTargetIds) {
        await onVoid(id, reason);
        setVoidTargetIds((current) => current.filter((targetId) => targetId !== id));
        setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
      }
      setSelectedIds((current) => current.filter((id) => !voidTargetIds.includes(id)));
      setVoidTargetIds([]);
    } catch (error) {
      setVoidError(error instanceof Error ? error.message : 'Unable to submit the selected void requests.');
    } finally {
      setIsVoiding(false);
    }
  };

  const confirmEditRequest = async () => {
    const reason = editRequestReason.trim();
    if (!reason) { setEditRequestError('A reason is required to request an edit.'); return; }
    if (!editRequestTarget || !onRequestEdit || requestingEdit) return;
    setRequestingEdit(true);
    setEditRequestError('');
    try {
      await onRequestEdit(editRequestTarget.id, reason);
      setEditRequestTarget(null);
      setEditRequestReason('');
    } catch (error) {
      setEditRequestError(error instanceof Error ? error.message : 'Unable to request a fuel-entry edit.');
    } finally {
      setRequestingEdit(false);
    }
  };

  const confirmReviewRequest = async () => {
    if (!reviewTarget || !onReviewRequest || reviewingRequest) return;
    const reason = reviewReason.trim();
    if (reviewDecision === 'REJECT' && !reason) {
      setReviewError('A rejection reason is required.');
      return;
    }
    setReviewingRequest(true);
    setReviewError('');
    try {
      await onReviewRequest(reviewTarget.fillUp.id, reviewTarget.request.id, reviewDecision, reason || undefined);
      setReviewTarget(null);
      setReviewReason('');
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Unable to review this request.');
    } finally {
      setReviewingRequest(false);
    }
  };

  const handleView = (fillUp: FuelFillUp) => {
    setSelectedViewRecord(fillUp);
    setIsViewOpen(true);
  };

  useEffect(() => {
    const closeActionMenu = () => {
      setOpenActionMenuId(null);
    };
    document.addEventListener('click', closeActionMenu);
    return () => document.removeEventListener('click', closeActionMenu);
  }, []);

  const exportFilters = useMemo<FuelReportExportFilters>(() => ({
    ...(vehicleFilter !== 'All' ? { vehicleId: vehicleFilter } : {}),
    ...(dateFilter ? { entryDate: dateFilter } : {}),
    searchApplied: Boolean(search.trim()),
    stationFilterApplied: Boolean(stationFilter.trim()),
  }), [dateFilter, search, stationFilter, vehicleFilter]);
  const exportRows = useMemo(() => buildFuelLogExportRows(filteredFillUps), [filteredFillUps]);
  const handleExportXLSX = useCallback(async () => {
    if (exportRows.length === 0) return;
    if (!(await (onExport?.('excel', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsAsXlsx(`fuel_log_${formatFuelExportDate(new Date())}.xlsx`, 'Fuel Log', [fuelLogExportHeaders, ...exportRows]);
  }, [exportFilters, exportRows, onExport]);

  const handleExportPDF = useCallback(() => {
    if (exportRows.length === 0) return;
    printRowsAsPdf('Fuel Log', fuelLogExportHeaders, exportRows, undefined, () => onExport?.('pdf', exportFilters) ?? Promise.resolve(true));
  }, [exportFilters, exportRows, onExport]);
  const handleExportCsv = useCallback(async () => {
    if (exportRows.length === 0 || !(await (onExport?.('csv', exportFilters) ?? Promise.resolve(true)))) return;
    exportRowsToCsv(`fuel_log_${formatFuelExportDate(new Date())}.csv`, fuelLogExportHeaders, exportRows);
  }, [exportFilters, exportRows, onExport]);

  useEffect(() => {
    onExportActionsChange({
      disabled: exportDisabled || exportRows.length === 0,
      onPdf: handleExportPDF,
      onExcel: handleExportXLSX,
      onCsv: handleExportCsv,
    });
  }, [exportDisabled, exportRows.length, handleExportCsv, handleExportPDF, handleExportXLSX, onExportActionsChange]);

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
            <button type="button" onClick={onLogFillUp} className={actionButtonFilter}>
              <Droplet size={16} strokeWidth={1.8} />
              Log Fill-up
            </button>
          )}
          {onImportComplete && (
            <button type="button" onClick={() => setShowImport(true)} className={actionButtonFilter}>
              <FileSpreadsheet className="text-[var(--color-brand-primary)]" size={16} strokeWidth={1.8} />
              Import Statement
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

      {onVoid && selectionMode && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#cbd2ff] bg-[#f5f6ff] px-4 py-3 sm:flex-row sm:items-center sm:justify-between" role="region" aria-label="Fuel log selection actions">
          <div>
            <p className="text-sm font-semibold text-[#070b45]">
              {selectedIds.length > 0
                ? `${selectedIds.length} fuel fill-up${selectedIds.length === 1 ? '' : 's'} selected`
                : 'Select fuel fill-ups'}
            </p>
            <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">
              {selectedIds.length > 0
                ? 'Submit a void request for each. Records remain active until Admin review.'
                : 'Choose eligible rows using the checkboxes. You can select records across pages.'}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openVoidConfirmation(selectedIds)}
              disabled={selectedIds.length === 0}
              className="rounded-lg bg-[#070b45] px-3 py-2 text-sm font-semibold text-white transition hover:bg-[#151b4f] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#070b45] focus-visible:ring-offset-2"
            >
              Request void for selected
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              disabled={selectedIds.length === 0}
              className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-input-bg)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2"
            >
              Clear selection
            </button>
            <button
              type="button"
              onClick={leaveSelectionMode}
              className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-input-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Table Structure */}
      <div id="fuel-log-table">
        <DataTable
          data={paginatedFillUps}
          loading={loading}
          getRowKey={(fillUp) => fillUp.id}
          onRowClick={handleView}
          getRowClassName={(fillUp) => [
            fillUp.id === targetFuelEntryId ? 'fuel-entry-target-row bg-[var(--color-brand-warning)]/10 outline outline-1 outline-[var(--color-brand-warning)]' : '',
            selectedIds.includes(fillUp.id) ? 'bg-[#f0f2ff] shadow-[inset_4px_0_0_#070b45]' : '',
            selectionMode && !fillUp.isVoided && !fillUp.changeRequests?.some((request) => request.kind === 'VOID' && request.reviewStatus === 'PENDING') ? 'hover:bg-[#f7f8ff]' : '',
          ].filter(Boolean).join(' ')}
          minWidth="1120px"
          emptyMessage="No records found matching your filters."
          columns={[
            ...(onVoid && selectionMode ? [{
              key: 'select',
              align: 'center' as const,
              header: (
                <label className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10" title="Select eligible fill-ups on this page">
                  <input
                    type="checkbox"
                    aria-label="Select eligible fuel fill-ups on this page"
                    aria-checked={someSelectablePageRowsSelected && !allSelectablePageRowsSelected ? 'mixed' : allSelectablePageRowsSelected}
                    ref={(input) => {
                      if (input) input.indeterminate = someSelectablePageRowsSelected && !allSelectablePageRowsSelected;
                    }}
                    className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-[#070b45] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40 disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={selectablePageIds.length === 0}
                    checked={allSelectablePageRowsSelected}
                    onChange={e => {
                      if (e.target.checked) {
                        setSelectedIds((current) => Array.from(new Set([...current, ...selectablePageIds])));
                      } else {
                        setSelectedIds((current) => current.filter((id) => !selectablePageIds.includes(id)));
                      }
                    }}
                  />
                </label>
              ),
              width: '56px',
              render: (fillUp: FuelFillUp) => (
                <label className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[#eef0ff]" onClick={(event) => event.stopPropagation()} title={`Select ${fillUp.vehicleName || fillUp.vehicleId}`}>
                  <input
                    type="checkbox"
                    aria-label={`Select fuel fill-up for ${fillUp.vehicleName || fillUp.vehicleId}`}
                    className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-[#070b45] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#070b45]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    checked={selectedIds.includes(fillUp.id)}
                    disabled={Boolean(fillUp.isVoided || fillUp.changeRequests?.some((request) => request.kind === 'VOID' && request.reviewStatus === 'PENDING'))}
                    onClick={(event) => event.stopPropagation()}
                    onChange={e => {
                      if (fillUp.isVoided) return;
                      if (e.target.checked) {
                        setSelectedIds(prev => prev.includes(fillUp.id) ? prev : [...prev, fillUp.id]);
                      } else {
                        setSelectedIds(prev => prev.filter(id => id !== fillUp.id));
                      }
                    }}
                  />
                </label>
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
            { key: 'date', header: 'Date / Status', width: '15%', render: (fillUp) => <span>{formatFuelEntryDate(fillUp.date)}{fillUp.isVoided && <strong className="ml-2 text-red-600">VOID</strong>}{fillUp.changeRequests?.filter((request) => request.reviewStatus === 'PENDING').map((request) => <strong key={request.id} className="ml-2 text-amber-700">{request.kind} REQUEST</strong>)}<small className="block text-xs">{fillUp.isFullTank ? 'Full tank' : 'Partial'} · {fillUp.isVoided ? 'Excluded' : fillUp.fuelClassification}</small></span> },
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
              render: (fillUp) => {
                const requests = fillUp.changeRequests ?? [];
                const pendingRequest = requests.find((request) => request.reviewStatus === 'PENDING');
                const activeEditRequest = requests.find((request) =>
                  request.kind === 'EDIT' &&
                  request.reviewStatus === 'APPROVED' &&
                  !request.consumedAt &&
                  Boolean(request.activatedAt) &&
                  Date.now() - Date.parse(request.activatedAt ?? '') < 15 * 60 * 1000,
                );
                const currentUserEditRequest = activeEditRequest?.actorId === currentUserId;
                return <ActionMenu
                  open={openActionMenuId === fillUp.id}
                  onDismiss={() => setOpenActionMenuId(null)}
                  onToggle={(event) => {
                    event.stopPropagation();
                    setOpenActionMenuId((current) =>
                      current === fillUp.id ? null : fillUp.id,
                    );
                  }}
                  items={[
                    ...(!selectionMode && onVoid && selectableFillUps.some((item) => item.id === fillUp.id) ? [{
                      label: 'Select multiple',
                      icon: ListChecks,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        setSelectedIds([fillUp.id]);
                        setSelectionMode(true);
                      },
                    }] : []),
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
                    ...(!fillUp.isVoided && onRequestEdit && !pendingRequest && !activeEditRequest ? [{
                      label: 'Request edit',
                      onClick: () => {
                        setOpenActionMenuId(null);
                        setEditRequestTarget(fillUp);
                        setEditRequestReason('');
                        setEditRequestError('');
                      },
                    }] : []),
                    ...(currentUserEditRequest && activeEditRequest && onEdit ? [{
                      label: 'Edit unlocked fill-up',
                      onClick: () => {
                        setOpenActionMenuId(null);
                        onEdit(fillUp, activeEditRequest.id);
                      },
                    }] : []),
                    ...(!fillUp.isVoided && onVoid && !pendingRequest && !activeEditRequest ? [{
                      label: 'Request void',
                      danger: true,
                      onClick: () => {
                        setOpenActionMenuId(null);
                        openVoidConfirmation([fillUp.id]);
                      },
                    }] : []),
                    ...(isAdmin && currentUserId && onReviewRequest && pendingRequest && pendingRequest.actorId !== currentUserId ? [
                      {
                        label: pendingRequest.kind === 'VOID' ? 'Review void request' : 'Review edit request',
                        onClick: () => {
                          setOpenActionMenuId(null);
                          setReviewTarget({ fillUp, request: pendingRequest });
                          setReviewDecision('APPROVE');
                          setReviewReason('');
                          setReviewError('');
                        },
                      },
                    ] : []),
                  ]}
                />;
              },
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
        title="Request void for fuel fill-up"
        variant="danger"
        confirmLabel={isVoiding ? 'Submitting...' : `Request void for ${voidTargetIds.length} ${voidTargetIds.length === 1 ? 'fill-up' : 'fill-ups'}`}
        busy={isVoiding}
        confirmDisabled={!voidReason.trim()}
        message={(
          <div className="space-y-3 text-left">
            <p>Request to void {voidTargetIds.length} selected fuel {voidTargetIds.length === 1 ? 'fill-up' : 'fill-ups'}? Each entry remains active and included in calculations until {isAdmin ? 'another Admin' : 'an Admin'} approves the request.</p>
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
      <ConfirmationModal
        isOpen={editRequestTarget !== null}
        title="Request fuel fill-up edit"
        variant="primary"
        confirmLabel={requestingEdit ? 'Submitting…' : 'Submit edit request'}
        busy={requestingEdit}
        confirmDisabled={!editRequestReason.trim()}
        message={(
          <div className="space-y-3 text-left">
            <p>An Admin must approve this request before the fill-up can be edited. If approved, you will have 15 minutes to make one audited correction.</p>
            <p className="font-semibold">{editRequestTarget?.vehicleName} · {formatFuelEntryDate(editRequestTarget?.date ?? '')}</p>
            <label className="block text-sm font-medium">
              Edit reason <span className="text-[var(--color-brand-danger)]">*</span>
              <textarea aria-label="Edit reason (required)" required maxLength={2000} rows={3} value={editRequestReason} disabled={requestingEdit} onChange={(event) => setEditRequestReason(event.target.value)} className="mt-2 block w-full rounded-lg border border-[#c8ced8] bg-white p-3 text-sm outline-none focus:border-[#070b45]" />
            </label>
            {editRequestError && <p role="alert" className="text-sm text-red-700">{editRequestError}</p>}
          </div>
        )}
        onConfirm={() => { void confirmEditRequest(); }}
        onCancel={() => { if (!requestingEdit) setEditRequestTarget(null); }}
      />
      <ConfirmationModal
        isOpen={reviewTarget !== null}
        title={reviewTarget?.request.kind === 'VOID' ? 'Review fuel void request' : 'Review fuel edit request'}
        variant={reviewDecision === 'REJECT' ? 'danger' : 'primary'}
        confirmLabel={reviewingRequest ? 'Saving…' : reviewDecision === 'APPROVE' ? 'Approve request' : 'Reject request'}
        busy={reviewingRequest}
        confirmDisabled={reviewDecision === 'REJECT' && !reviewReason.trim()}
        message={(
          <div className="space-y-3 text-left">
            <p>{reviewDecision === 'APPROVE'
              ? reviewTarget?.request.kind === 'VOID'
                ? 'Approval voids the fill-up and excludes it from fuel totals and efficiency calculations. It remains in the audit history.'
                : 'Approval grants Operations a 15-minute edit window. The fill-up remains unchanged until the correction is saved.'
              : 'Reject this request? The existing fuel record remains unchanged.'}</p>
            <p className="font-semibold">{reviewTarget?.fillUp.vehicleName} · {formatFuelEntryDate(reviewTarget?.fillUp.date ?? '')}</p>
            <p className="whitespace-pre-wrap text-sm">Request reason: {reviewTarget?.request.reason}</p>
            <label className="block text-sm font-medium">
              Decision
              <select aria-label="Fuel request decision" value={reviewDecision} disabled={reviewingRequest} onChange={(event) => setReviewDecision(event.target.value as 'APPROVE' | 'REJECT')} className="mt-2 block min-h-10 w-full rounded-lg border border-[#c8ced8] bg-white px-3 text-sm">
                <option value="APPROVE">Approve</option>
                <option value="REJECT">Reject</option>
              </select>
            </label>
            {reviewDecision === 'REJECT' && <label className="block text-sm font-medium">
              Rejection reason <span className="text-[var(--color-brand-danger)]">*</span>
              <textarea aria-label="Rejection reason (required)" required maxLength={2000} rows={3} value={reviewReason} disabled={reviewingRequest} onChange={(event) => setReviewReason(event.target.value)} className="mt-2 block w-full rounded-lg border border-[#c8ced8] bg-white p-3 text-sm outline-none focus:border-[#070b45]" />
            </label>}
            {reviewError && <p role="alert" className="text-sm text-red-700">{reviewError}</p>}
          </div>
        )}
        onConfirm={() => { void confirmReviewRequest(); }}
        onCancel={() => { if (!reviewingRequest) setReviewTarget(null); }}
      />
    </div>
  );
}
