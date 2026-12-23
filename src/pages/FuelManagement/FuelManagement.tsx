import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Droplet, TrendingUp, AlertTriangle, BarChart3, Settings2, FileText, Trash2 } from 'lucide-react';
import { ConfirmationModal, DatePicker, FormModal, ToastNotification } from '../../components/ui';
import DatePeriodFilter from '../../components/ui/DatePeriodFilter';
import KpiCard from '../../components/ui/KpiCard';
import { Pagination } from '../../components/ui/Pagination';
import { ExportButton, FilterDropdown } from '../../components/ui/StandardTable';
import PageHeader from '../../components/PageHeader/PageHeader';
import FuelLog from './components/FuelLog';
import EfficiencyTrendsWithFilters from './components/EfficiencyTrendsWithFilters';
import LogFuelFillUp from './components/LogFuelFillUp';
import ConfigureFuelStations from './components/ConfigureFuelStations';
import { useAuthStore } from '../../store/authStore';
import { useBackend } from '../../lib/api/httpClient';
import { getMaintenanceCostPeriod, type MaintenanceCostHalf, type MaintenanceCostPeriodType } from '../../lib/utils/maintenanceCostingPeriod';
import { getVehicles, retryWorkOrderRepairReferral } from '../../lib/api/vmmsApi';
import { acknowledgeFuelAnomaly, createFuelEntry, createFuelStation, deleteFuelAnomalyAttachment, getFuelAnomalies, getFuelAnomalyAttachment, getFuelEntries, getFuelReceiptAttachment, getFuelStations, recordFuelReportExport, referFuelAnomalyForRepair, updateFuelAnomaly, updateFuelStation, uploadFuelAnomalyAttachment, voidFuelEntry, type FuelAnomalyRecord, type FuelFillUpInput, type FuelReportExportFilters, type FuelStation, type FuelStationManagement, type FuelStationUpdate, type FuelVehicle } from '../../lib/api/fuelService';
import type { FuelFillUp } from './types';
import { excludeVoidedFuelFillUps, filterFuelFillUps, formatFuelEntryDate, summarizeFuelEfficiency, type FuelLogFilters } from './fuelReportData';
import {
  formatFuelAnomalyDetectedAt,
  getFuelAnomalyAgeDays,
} from './fuelAnomalyTime';
import { getManilaDateKey, getManilaReportDateRange } from '../../lib/utils/reportDateRange';
import { useDatePeriodDefault } from '../../lib/utils/datePeriodDefaults';
import { usePageRefresh } from '../../lib/hooks/usePageRefresh';
import type { FuelReportExportActions, RegisterFuelReportExportActions } from '../FuelReports/fuelReportExport';

type Tab = 'fuel-log' | 'efficiency-trends' | 'anomaly-detection';
type AnomalyStatusFilter = 'OPEN' | 'RESOLVED' | 'ALL';
const anomalyStatusFromSearch = (value: string | null): AnomalyStatusFilter =>
  value === 'RESOLVED' || value === 'ALL' ? value : 'OPEN';
const FUEL_PERIOD_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'bimonthly', label: 'Every 2 months' },
  { value: 'semiannual', label: 'Semi-annually' },
  { value: 'annual', label: 'Annually' },
  { value: 'custom', label: 'Custom range' },
  { value: 'all', label: 'All records' },
];
const MAX_FUEL_ANOMALY_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_FUEL_ANOMALY_ATTACHMENT_COUNT = 5;
const FUEL_ANOMALY_ATTACHMENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

function currentMonthPeriod() {
  return getManilaReportDateRange('this_month')!;
}

export default function FuelManagement() {
  const location = useLocation();
  const fuelSearchParams = new URLSearchParams(location.search);
  const targetSearch = fuelSearchParams.get('search') ?? '';
  const targetDate = fuelSearchParams.get('date') ?? '';
  const targetRecordId = fuelSearchParams.get('record') ?? '';
  const requestedView = fuelSearchParams.get('view');
  const allRecordsRequested = fuelSearchParams.get('period') === 'all';
  const targetFilterKey = `${targetSearch}|${targetDate}|${targetRecordId}`;
  const targetFilterInitialized = useRef<string | null>(null);
  const loadRequestSequence = useRef(0);
  const role = useAuthStore((state) => state.currentUser?.role);
  const currentUserId = useAuthStore((state) => state.currentUser?.id ?? state.currentUser?.email);
  const datePeriodDefault = useDatePeriodDefault(
    `vmms-date-period:${currentUserId ?? 'guest'}:fuel-management`,
    FUEL_PERIOD_OPTIONS.map((option) => option.value),
  );
  const canView = role === 'ADMIN' || role === 'OPERATIONS' || role === 'CHIEF_MECHANIC';
  const isChiefMechanic = role === 'CHIEF_MECHANIC';
  const canWrite = role === 'OPERATIONS';
  const canAcknowledge = role === 'ADMIN';
  const canRefer = role === 'ADMIN' || isChiefMechanic;
  const [activeTab, setActiveTab] = useState<Tab>(() =>
    requestedView === 'anomaly-detection' || requestedView === 'efficiency-trends'
      ? requestedView
      : 'fuel-log',
  );
  const [anomalyStatusFilter, setAnomalyStatusFilter] = useState<AnomalyStatusFilter>(() =>
    anomalyStatusFromSearch(fuelSearchParams.get('status')),
  );
  const [showAnomalyFilters, setShowAnomalyFilters] = useState(false);
  const [anomalyPage, setAnomalyPage] = useState(1);
  const [anomalyPageSize, setAnomalyPageSize] = useState(5);
  const [showLogForm, setShowLogForm] = useState(false);
  const [showStationConfig, setShowStationConfig] = useState(false);
  const [fillUps, setFillUps] = useState<FuelFillUp[]>([]);
  const [pendingFuelVoidCount, setPendingFuelVoidCount] = useState(0);
  const [stations, setStations] = useState<FuelStation[]>([]);
  const [vehicles, setVehicles] = useState<FuelVehicle[]>([]);
  const [anomalies, setAnomalies] = useState<FuelAnomalyRecord[]>([]);
  const [fuelLogFilters, setFuelLogFilters] = useState<FuelLogFilters>({ vehicleId: 'All' });
  const [pageError, setPageError] = useState('');
  const [actionToast, setActionToast] = useState('');
  const [loading, setLoading] = useState(canView);
  const [fuelExporting, setFuelExporting] = useState(false);
  const [fuelLogExportActions, setFuelLogExportActions] = useState<FuelReportExportActions | null>(null);
  const [isFuelLogExportMenuOpen, setIsFuelLogExportMenuOpen] = useState(false);
  const [referringAnomalyId, setReferringAnomalyId] = useState<string | null>(null);
  const [retryingReferralId, setRetryingReferralId] = useState<string | null>(null);
  const [anomalyToResolve, setAnomalyToResolve] = useState<FuelAnomalyRecord | null>(null);
  const [resolvingAnomalyId, setResolvingAnomalyId] = useState<string | null>(null);
  const [attachmentToDelete, setAttachmentToDelete] = useState<{
    anomalyId: string;
    attachment: NonNullable<FuelAnomalyRecord['attachments']>[number];
  } | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [uploadingAttachmentAnomalyId, setUploadingAttachmentAnomalyId] = useState<string | null>(null);
  const [anomalyFormTarget, setAnomalyFormTarget] = useState<{
    mode: 'note' | 'acknowledge';
    anomaly: FuelAnomalyRecord;
  } | null>(null);
  const [anomalyFormError, setAnomalyFormError] = useState('');
  const [savingAnomalyForm, setSavingAnomalyForm] = useState(false);

  const confirmResolveAnomaly = async () => {
    if (!anomalyToResolve || resolvingAnomalyId) return;
    const anomaly = anomalyToResolve;
    setResolvingAnomalyId(anomaly.id);
    setPageError('');
    try {
      await updateFuelAnomaly(anomaly.id);
      await refresh();
      setAnomalyToResolve(null);
      setActionToast('Fuel anomaly resolved.');
    } catch (error) {
      setAnomalyToResolve(null);
      setPageError(error instanceof Error ? error.message : 'Unable to resolve anomaly.');
    } finally {
      setResolvingAnomalyId(null);
    }
  };

  useEffect(() => {
    if (!actionToast) return;
    const timeout = window.setTimeout(() => setActionToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [actionToast]);
  const registerFuelLogExportActions = useCallback<RegisterFuelReportExportActions>((actions) => {
    setFuelLogExportActions(actions);
  }, []);

  const manilaToday = getManilaDateKey(new Date())!;
  const [manilaYear, manilaMonth] = manilaToday.split('-').map(Number);
  const [periodType, setPeriodType] = useState<MaintenanceCostPeriodType | 'all'>(() =>
    allRecordsRequested
      ? 'all'
      : (datePeriodDefault.savedDefault?.value as MaintenanceCostPeriodType | 'all' | undefined) ?? 'monthly',
  );
  const [periodYear, setPeriodYear] = useState(manilaYear);
  const [periodMonth, setPeriodMonth] = useState(manilaMonth);
  const [twoMonthBlock, setTwoMonthBlock] = useState(Math.floor((manilaMonth - 1) / 2) + 1);
  const [periodHalf, setPeriodHalf] = useState<MaintenanceCostHalf>(manilaMonth < 7 ? 'first' : 'second');
  const [from, setFrom] = useState(() => datePeriodDefault.savedDefault?.from ?? currentMonthPeriod().from);
  const [to, setTo] = useState(() => datePeriodDefault.savedDefault?.to ?? currentMonthPeriod().to);
  const initialPeriod = useMemo(() => {
    if (allRecordsRequested || periodType === 'all') return { from: '', to: '' };
    if (periodType === 'custom') return from && to && from <= to ? { from, to } : null;
    return getMaintenanceCostPeriod(
      periodType,
      periodYear,
      periodMonth,
      periodHalf,
      from,
      to,
      twoMonthBlock,
    ) ?? currentMonthPeriod();
  }, [allRecordsRequested, from, periodHalf, periodMonth, periodType, periodYear, to, twoMonthBlock]);
  const [appliedPeriod, setAppliedPeriod] = useState(() => initialPeriod ?? currentMonthPeriod());
  const appliedFrom = appliedPeriod.from;
  const appliedTo = appliedPeriod.to;
  const authorizeFuelLogExport = useCallback(async (format: 'csv' | 'excel' | 'pdf' | 'print', filters: FuelReportExportFilters) => {
    if (fuelExporting) return false;
    setPageError('');
    setFuelExporting(true);
    try {
      await recordFuelReportExport({
        format,
        from: appliedFrom,
        to: appliedTo,
        view: 'FUEL_LOG',
        filters: { periodPreset: periodType.toUpperCase(), ...filters },
      });
      return true;
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to authorize the fuel report export.');
      return false;
    } finally {
      setFuelExporting(false);
    }
  }, [appliedFrom, appliedTo, fuelExporting, periodType]);

  const tabs = [
    { id: 'fuel-log' as const, label: 'Fuel Log', icon: Droplet },
    { id: 'efficiency-trends' as const, label: 'Efficiency Trends', icon: TrendingUp },
    { id: 'anomaly-detection' as const, label: 'Anomaly Detection', icon: AlertTriangle }
  ];

  const load = useCallback(async (period: { from: string; to: string }, showLoading = true, silentRefresh = false) => {
    const requestSequence = ++loadRequestSequence.current;
    if (!canView) { setPageError('Fuel Management is available to Admin, Operations, and Chief Mechanic on the web.'); setLoading(false); return; }
    if (!useBackend) { setPageError('Fuel management requires the VMMMS backend. Configure VITE_API_BASE_URL to use persisted fuel records.'); setLoading(false); return; }
    if (showLoading) setLoading(true);
    if (!silentRefresh) setPageError('');
    try {
      if (isChiefMechanic) {
        const anomalyRows = await getFuelAnomalies();
        if (requestSequence === loadRequestSequence.current) {
          setAnomalies(anomalyRows);
          setPageError('');
        }
        return;
      }
      const anomalyRows = await getFuelAnomalies(
        targetRecordId ? undefined : period.from || undefined,
        targetRecordId ? undefined : period.to || undefined,
      );
      const shouldApplyTargetFilter = Boolean(
        (targetSearch || targetDate || targetRecordId) && targetFilterInitialized.current !== targetFilterKey,
      );
      const filterDate = shouldApplyTargetFilter && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ? targetDate
        : undefined;
      const useAllRecords = (period.from === '' && period.to === '') ||
        Boolean(targetRecordId && shouldApplyTargetFilter);
      const entriesRequest = filterDate
          ? getFuelEntries(filterDate, filterDate)
          : useAllRecords
            ? getFuelEntries()
            : getFuelEntries(period.from || undefined, period.to || undefined);
      const [entries, stationRows, vehicleRows, allEntries] = await Promise.all([
        entriesRequest,
        getFuelStations(),
        getVehicles(),
        canAcknowledge ? (useAllRecords ? entriesRequest : getFuelEntries()) : Promise.resolve(null),
      ]);
      if (requestSequence !== loadRequestSequence.current) return;
      setFillUps(entries); setStations(stationRows); setVehicles(vehicleRows as FuelVehicle[]); setAnomalies(anomalyRows);
      if (allEntries) setPendingFuelVoidCount(allEntries.reduce((total, fillUp) => total + (fillUp.changeRequests ?? []).filter((request) => request.kind === 'VOID' && request.reviewStatus === 'PENDING').length, 0));
      setPageError('');
      if (filterDate && shouldApplyTargetFilter) {
        const targetPeriod = { from: filterDate, to: filterDate };
        setFrom(filterDate);
        setTo(filterDate);
        setPeriodType('custom');
        setAppliedPeriod(targetPeriod);
      } else if (useAllRecords) {
        setPeriodType('all');
        setAppliedPeriod({ from: '', to: '' });
      } else {
        setAppliedPeriod(period);
      }
      if (shouldApplyTargetFilter) targetFilterInitialized.current = targetFilterKey;
    } catch (error) {
      if (requestSequence === loadRequestSequence.current) setPageError(error instanceof Error ? error.message : 'Unable to load fuel records.');
    }
    finally {
      if (requestSequence === loadRequestSequence.current) setLoading(false);
    }
  }, [canAcknowledge, canView, isChiefMechanic, targetDate, targetFilterKey, targetSearch, targetRecordId]);
  const refresh = useCallback((showLoading = false) => load(appliedPeriod, showLoading, true), [appliedPeriod, load]);
  useEffect(() => {
    if (!canView) {
      return;
    }
    if (!initialPeriod) {
      loadRequestSequence.current += 1;
      // Show invalid date-range state directly from the selected URL period.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPageError('Choose a valid custom date range.');
      setLoading(false);
      return;
    }
    setPageError('');
    setAnomalyPage(1);
    const periodLoad = window.setTimeout(() => void load(initialPeriod), 150);
    return () => window.clearTimeout(periodLoad);
  }, [canView, initialPeriod, load]);
  useEffect(() => {
    // The all-records URL option is represented by the period selector state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (allRecordsRequested) setPeriodType('all');
  }, [allRecordsRequested]);
  usePageRefresh(async () => {
    const anomalyRows = await getFuelAnomalies(
      isChiefMechanic || targetRecordId ? undefined : appliedFrom || undefined,
      isChiefMechanic || targetRecordId ? undefined : appliedTo || undefined,
    );
    if (isChiefMechanic) return () => setAnomalies(anomalyRows);
    const [entries, stationRows, vehicleRows] = await Promise.all([
      getFuelEntries(appliedFrom || undefined, appliedTo || undefined), getFuelStations(), getVehicles(),
    ]);
    return () => {
      setFillUps(entries); setStations(stationRows); setVehicles(vehicleRows as FuelVehicle[]);
      setAnomalies(anomalyRows);
    };
  }, {
    ready: canView && !loading && !pageError && Boolean(initialPeriod),
    paused: Boolean(showLogForm || showStationConfig || anomalyFormTarget || anomalyToResolve || fuelExporting || referringAnomalyId || retryingReferralId || savingAnomalyForm || resolvingAnomalyId),
    pageKey: JSON.stringify([initialPeriod, appliedPeriod, targetFilterKey]),
  });

  // Layout className constants (interaction/layout only)
  const containerClasses = 'space-y-6 relative';
  const kpiGridClasses = 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-4';

  const periodFuelFillUps = useMemo(() => excludeVoidedFuelFillUps(fillUps), [fillUps]);
  const visiblePeriodFuelFillUps = useMemo(
    () => filterFuelFillUps(periodFuelFillUps, fuelLogFilters),
    [fuelLogFilters, periodFuelFillUps],
  );

  const totalFillUps = visiblePeriodFuelFillUps.length;
  const totalLiters = visiblePeriodFuelFillUps.reduce((sum, item) => sum + item.liters, 0);
  const totalCost = visiblePeriodFuelFillUps.reduce((sum, item) => sum + item.totalCost, 0);
  const avgEfficiency = summarizeFuelEfficiency(visiblePeriodFuelFillUps).averageEfficiency;

  const handleVoid = async (id: string, reason: string) => {
    await voidFuelEntry(id, reason); await refresh();
    setActionToast('Fuel entry void request submitted.');
  };

  const handleAdd = async (input: FuelFillUpInput, receipt?: File) => {
    await createFuelEntry(input, receipt); await refresh();
    setActionToast('Fuel fill-up saved.');
  };

  const submitAnomalyForm = async (event: FormEvent<HTMLFormElement>) => {
    if (!anomalyFormTarget) return;
    const value = String(new FormData(event.currentTarget).get('anomalyNote') ?? '');
    setSavingAnomalyForm(true);
    setAnomalyFormError('');
    try {
      if (anomalyFormTarget.mode === 'note') {
        await updateFuelAnomaly(anomalyFormTarget.anomaly.id, value);
      } else {
        await acknowledgeFuelAnomaly(anomalyFormTarget.anomaly.id, value);
      }
      await refresh();
      setAnomalyFormTarget(null);
      setActionToast(anomalyFormTarget.mode === 'acknowledge' ? 'Fuel anomaly acknowledged.' : 'Fuel anomaly note saved.');
    } catch (error) {
      setAnomalyFormError(error instanceof Error ? error.message : 'Unable to save this update.');
    } finally {
      setSavingAnomalyForm(false);
    }
  };
  const handleAddStation = async (name: string): Promise<FuelStationManagement> => {
    const station = await createFuelStation(name);
    setStations((current) =>
      [...current, station].sort((first, second) =>
        first.name.localeCompare(second.name),
      ),
    );
    setActionToast('Fuel station added.');
    return station;
  };
  const handleUpdateStation = async (
    id: string,
    update: FuelStationUpdate,
  ): Promise<FuelStationManagement> => {
    const station = await updateFuelStation(id, update);
    setStations((current) => {
      const activeStations = current.filter((item) => item.id !== station.id);
      if (station.isActive)
        activeStations.push({ id: station.id, name: station.name });
      return activeStations.sort((first, second) =>
        first.name.localeCompare(second.name),
      );
    });
    setActionToast('Fuel station details saved.');
    return station;
  };
  const handleImportComplete = async () => {
    await refresh();
    setActionToast('Fuel statement import saved.');
  };

  const handleDownloadReceipt = async (fillUpId: string, name: string) => {
    setPageError('');
    try {
      const blob = await getFuelReceiptAttachment(fillUpId);
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to download receipt.');
    }
  };

  const handleAnomalyReportUpload = async (anomalyId: string, file: File) => {
    const anomaly = anomalies.find((item) => item.id === anomalyId);
    if ((anomaly?.attachments?.length ?? 0) >= MAX_FUEL_ANOMALY_ATTACHMENT_COUNT) {
      setPageError(`An anomaly can have up to ${MAX_FUEL_ANOMALY_ATTACHMENT_COUNT} attached files.`);
      return;
    }
    if (uploadingAttachmentAnomalyId) return;
    setPageError('');
    const extension = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
    if (!FUEL_ANOMALY_ATTACHMENT_TYPES[extension] || file.type.toLowerCase() !== FUEL_ANOMALY_ATTACHMENT_TYPES[extension]) {
      setPageError('Choose a PDF, JPG, or PNG report.');
      return;
    }
    if (file.size > MAX_FUEL_ANOMALY_ATTACHMENT_BYTES) {
      setPageError('Fuel anomaly reports must be 10 MB or smaller.');
      return;
    }
    setUploadingAttachmentAnomalyId(anomalyId);
    try {
      await uploadFuelAnomalyAttachment(anomalyId, file);
      await refresh();
      setActionToast('Fuel anomaly report attached.');
    } catch (error) {
      const isPayloadTooLarge = typeof error === 'object' && error !== null && 'status' in error && error.status === 413;
      setPageError(isPayloadTooLarge
        ? 'Fuel anomaly reports must be 10 MB or smaller.'
        : error instanceof Error ? error.message : 'Unable to upload report.');
    } finally {
      setUploadingAttachmentAnomalyId(null);
    }
  };

  const confirmDeleteAnomalyAttachment = async () => {
    if (!attachmentToDelete || deletingAttachmentId) return;
    const { anomalyId, attachment } = attachmentToDelete;
    setDeletingAttachmentId(attachment.id);
    setPageError('');
    try {
      await deleteFuelAnomalyAttachment(anomalyId, attachment.id);
      await refresh();
      setAttachmentToDelete(null);
      setActionToast('Fuel anomaly attachment deleted.');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to delete the attachment.');
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  const handleReferAnomalyForRepair = async (anomalyId: string) => {
    if (!canRefer || referringAnomalyId) return;
    setReferringAnomalyId(anomalyId);
    setPageError('');
    try {
      await referFuelAnomalyForRepair(anomalyId);
      await refresh();
      setActionToast('Fuel anomaly referred to VRMS.');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to refer the fuel anomaly.');
    } finally {
      setReferringAnomalyId(null);
    }
  };

  const handleRetryFuelReferral = async (referralId: string) => {
    if (role !== 'ADMIN' || retryingReferralId) return;
    setRetryingReferralId(referralId);
    setPageError('');
    try {
      await retryWorkOrderRepairReferral(referralId);
      await refresh();
      setActionToast('Fuel repair referral retry submitted.');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not retry the repair referral.');
    } finally {
      setRetryingReferralId(null);
    }
  };

  const efficiencyByVehicle = useMemo(() => [...new Set(visiblePeriodFuelFillUps.filter((entry) => entry.vehicleId).map((entry) => entry.vehicleId))].map((vehicleId) => {
    const rows = visiblePeriodFuelFillUps.filter((entry) => entry.vehicleId === vehicleId);
    const efficiency = summarizeFuelEfficiency(rows);
    const first = rows[0];
    return { vehicleId, vehicleName: first.vehicleName, model: first.vehicleModel, avgEfficiency: efficiency.averageEfficiency, fillUps: efficiency.validCycleCount, trend: 'normal' as const };
  }), [visiblePeriodFuelFillUps]);
  const anomalyCards = useMemo(() => anomalies.filter((item) => item.status === 'OPEN').map((item) => ({ id: item.id, vehicleId: item.vehicle.plateNumber, vehicleName: item.vehicle.plateNumber, model: item.vehicle.model, efficiency: item.efficiency, status: 'Anomaly' as const, fleetAvg: item.rollingAverage, recommendation: item.note ?? 'Review the fuel entry and add an operations resolution note.' })), [anomalies]);
  const visibleAnomalyCards = useMemo(() => anomalies
    .filter((item) => anomalyStatusFilter === 'ALL' || item.status === anomalyStatusFilter)
    .map((item) => ({ id: item.id, vehicleId: item.vehicle.plateNumber, vehicleName: item.vehicle.plateNumber, model: item.vehicle.model, efficiency: item.efficiency, status: 'Anomaly' as const, fleetAvg: item.rollingAverage, recommendation: item.note ?? 'Review the fuel entry and add an operations resolution note.' })), [anomalies, anomalyStatusFilter]);
  const anomalyTotalPages = Math.max(1, Math.ceil(visibleAnomalyCards.length / anomalyPageSize));
  const currentAnomalyPage = Math.min(anomalyPage, anomalyTotalPages);
  const paginatedAnomalyCards = visibleAnomalyCards.slice((currentAnomalyPage - 1) * anomalyPageSize, currentAnomalyPage * anomalyPageSize);
  const periodLabel = periodType === 'all' || (!appliedFrom && !appliedTo)
    ? 'All records'
    : `${appliedFrom} to ${appliedTo}`;
  const targetedAnomalyId = anomalies.find((anomaly) =>
    anomaly.id === targetRecordId || anomaly.fillUp.id === targetRecordId,
  )?.id;
  useEffect(() => {
    if (!isChiefMechanic || loading || !targetedAnomalyId) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`fuel-anomaly-${targetedAnomalyId}`)
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isChiefMechanic, loading, targetRecordId, targetedAnomalyId]);
  useEffect(() => {
    if (targetSearch || targetDate || targetRecordId) {
      // Deep links select the requested fuel view.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveTab('fuel-log');
    } else if (requestedView === 'anomaly-detection' || requestedView === 'efficiency-trends') {
      setActiveTab(requestedView);
    }
  }, [location.search, requestedView, targetDate, targetRecordId, targetSearch]);

  useEffect(() => {
    // URL status filters are reflected in the anomaly controls.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAnomalyStatusFilter(anomalyStatusFromSearch(new URLSearchParams(location.search).get('status')));
    setAnomalyPage(1);
  }, [location.search]);

  if (!canView) {
    return <div className="space-y-6"><PageHeader icon={Droplet} title="Fuel Management" subtitle="Fuel tracking and reports" /><p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">Fuel Management on the web is available to Admin, Operations, and Chief Mechanic.</p></div>;
  }

  if (isChiefMechanic) {
    return (
      <div className={containerClasses}>
        {actionToast && <ToastNotification type="success" message={actionToast} />}
        <PageHeader
          icon={Droplet}
          title="Fuel Anomaly Referrals"
          subtitle="Review open fuel anomalies and refer them to VRMS."
          action={<span className="inline-flex items-center rounded-md bg-[var(--color-warning-bg)] px-3 py-1.5 text-caption font-semibold text-[var(--color-brand-warning)]">{anomalyCards.length} open</span>}
        />
        {pageError && <div role="alert" className="rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">{pageError}</div>}
        {loading ? (
          <p role="status" className="text-body text-[var(--color-text-secondary)]">Loading fuel anomalies...</p>
        ) : anomalyCards.length === 0 ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">No open fuel anomalies.</p>
        ) : (
          <div className="space-y-3">
            {anomalyCards.map((anomaly) => {
              const record = anomalies.find((item) => item.id === anomaly.id)!;
              return (
                <article
                  id={`fuel-anomaly-${record.id}`}
                  key={record.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                    targetedAnomalyId === record.id
                      ? 'border-[var(--color-brand-warning)] bg-[var(--color-warning-bg)] ring-2 ring-[var(--color-brand-warning)]'
                      : 'border-[var(--color-border)] bg-[var(--color-card-bg)]'
                  }`}
                >
                  <div>
                    <strong>{anomaly.vehicleName} - {anomaly.efficiency.toFixed(1)} km/L</strong>
                    <p className="text-body">Rolling average {anomaly.fleetAvg.toFixed(1)} km/L - {record.severity}</p>
                    <p className="text-body">{record.note || 'Fuel efficiency is outside the expected range.'}</p>
                    {record.repairReferral && (
                      <p className="mt-1 text-body" role="status">
                        VRMS referral: {record.repairReferral.status}
                        {record.repairReferral.repairTicketNumber
                          ? ` · Ticket ${record.repairReferral.repairTicketNumber}`
                          : ''}
                        {record.repairReferral.outcomeReason
                          ? ` · ${record.repairReferral.outcomeReason}`
                          : ''}
                      </p>
                    )}
                  </div>
                  {!record.repairReferral && (
                    <button
                      type="button"
                      disabled={referringAnomalyId !== null}
                      onClick={() => void handleReferAnomalyForRepair(record.id)}
                      className="rounded-lg bg-[var(--color-brand-primary)] px-3 py-2 text-body font-semibold text-white disabled:opacity-60"
                    >
                      {referringAnomalyId === record.id ? 'Referring…' : 'Refer for repair'}
                    </button>
                  )}
                  {record.repairReferral?.status === 'FAILED' && (
                    <p role="status" className="text-body text-[var(--color-brand-warning)]">VMMMS Admin must retry this failed referral.</p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={containerClasses}>
      {actionToast && <ToastNotification type="success" message={actionToast} />}
      <PageHeader
        icon={Droplet}
        title="Fuel Management"
        help="fuel-management"
        subtitle="Consumption tracking, efficiency analysis, and anomaly detection"
        action={
          <div className="flex max-w-full flex-wrap items-center justify-end gap-3">
            <div className="flex max-w-full flex-wrap items-end justify-end gap-2">
              <DatePeriodFilter
                label="Fuel period"
                value={periodType}
                options={FUEL_PERIOD_OPTIONS}
                onChange={(value) => {
                  const next = value as MaintenanceCostPeriodType | 'all';
                  setPeriodType(next);
                  if (next !== 'custom') datePeriodDefault.saveDefault({ value: next });
                  else if (from && to && from <= to) datePeriodDefault.saveDefault({ value: next, from, to });
                }}
                customRange={{
                  from,
                  to,
                  onFromChange: (value) => {
                    setFrom(value);
                    if (periodType === 'custom' && value && to && value <= to) {
                      datePeriodDefault.saveDefault({ value: periodType, from: value, to });
                    }
                  },
                  onToChange: (value) => {
                    setTo(value);
                    if (periodType === 'custom' && from && value && from <= value) {
                      datePeriodDefault.saveDefault({ value: periodType, from, to: value });
                    }
                  },
                }}
              >
                {periodType === 'monthly' && <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Month
                  <DatePicker
                    id="fuel-month"
                    aria-label="Fuel month"
                    selectionMode="month"
                    value={`${periodYear}-${String(periodMonth).padStart(2, '0')}`}
                    onChange={(value) => {
                      const [year, month] = value.split('-').map(Number);
                      if (year && month) { setPeriodYear(year); setPeriodMonth(month); }
                    }}
                    displayFormat="ISO"
                    placeholder="Select month"
                    className="w-full"
                  />
                </label>}
                {periodType === 'bimonthly' && <>
                  <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Two-month period
                    <select aria-label="Fuel two-month period" value={twoMonthBlock} onChange={(event) => setTwoMonthBlock(Number(event.target.value))} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]">
                      <option value={1}>Jan-Feb</option><option value={2}>Mar-Apr</option><option value={3}>May-Jun</option><option value={4}>Jul-Aug</option><option value={5}>Sep-Oct</option><option value={6}>Nov-Dec</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]" /></label>
                </>}
                {periodType === 'semiannual' && <>
                  <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Half-year
                    <select aria-label="Fuel half-year" value={periodHalf} onChange={(event) => setPeriodHalf(event.target.value as MaintenanceCostHalf)} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]"><option value="first">First half (Jan-Jun)</option><option value="second">Second half (Jul-Dec)</option></select>
                  </label>
                  <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]" /></label>
                </>}
                {periodType === 'annual' && <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)]" /></label>}
              </DatePeriodFilter>
            </div>
            {activeTab === 'fuel-log' && (
              <ExportButton
                disabled={!fuelLogExportActions || fuelLogExportActions.disabled || fuelExporting}
                open={isFuelLogExportMenuOpen}
                onDismiss={() => setIsFuelLogExportMenuOpen(false)}
                onToggle={(event) => {
                  event.stopPropagation();
                  setIsFuelLogExportMenuOpen((current) => !current);
                }}
                onPdf={() => {
                  setIsFuelLogExportMenuOpen(false);
                  fuelLogExportActions?.onPdf();
                }}
                onExcel={() => {
                  setIsFuelLogExportMenuOpen(false);
                  void fuelLogExportActions?.onExcel();
                }}
                onCsv={() => {
                  setIsFuelLogExportMenuOpen(false);
                  void fuelLogExportActions?.onCsv();
                }}
              />
            )}
            {activeTab === 'fuel-log' && canWrite && (
              <button
                type="button"
                onClick={() => setShowStationConfig(true)}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--color-brand-primary)] px-4 text-body font-semibold text-white transition hover:bg-[var(--color-brand-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2"
              >
                <Settings2 size={16} aria-hidden="true" />
                Configure Fuel Stations
              </button>
            )}
          </div>
        }
      />
      {canAcknowledge && pendingFuelVoidCount > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 sm:px-5">
        <div><p className="font-semibold">{pendingFuelVoidCount} fuel void {pendingFuelVoidCount === 1 ? 'request' : 'requests'} awaiting review</p><p className="mt-1 text-body text-[var(--color-text-secondary)]">The selected fuel period may not include every pending request.</p></div>
        <Link to="/requests-reviews?queue=fuel" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--color-brand-primary)] px-4 text-body font-semibold text-white hover:bg-[var(--color-brand-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]">Review fuel requests</Link>
      </div>}
      {pageError && <div role="alert" className="rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">{pageError}</div>}
      {loading && <div className="text-body text-[var(--color-text-secondary)]">Loading fuel records...</div>}
      {/* KPI Cards */}
      <div className={kpiGridClasses}>
        <KpiCard
          size="compact"
          icon={<Droplet size={20} strokeWidth={1.8} />}
          value={totalFillUps.toString()}
          label="Total Fill-ups"
          color="var(--color-brand-primary)"
          iconBackgroundColor="var(--color-info-bg)"
        />
        <KpiCard
          size="compact"
          icon={<BarChart3 size={20} strokeWidth={1.8} />}
          value={`${totalLiters.toLocaleString()}L`}
          label="Total Liters"
          color="var(--color-brand-success)"
          iconBackgroundColor="var(--color-success-bg)"
        />
        <KpiCard
          size="compact"
          icon={<AlertTriangle size={20} strokeWidth={1.8} />}
          value={`₱${totalCost.toLocaleString()}`}
          label="Total Fuel Cost"
          color="var(--color-brand-danger)"
          iconBackgroundColor="var(--color-error-bg)"
        />
        <KpiCard
          size="compact"
          icon={<TrendingUp size={20} strokeWidth={1.8} />}
          value={avgEfficiency === null ? 'Insufficient Data' : `${avgEfficiency.toFixed(1)} km/L`}
          label="Avg Efficiency"
          hint="Valid full-tank cycles"
          color="var(--color-brand-success)"
          iconBackgroundColor="var(--color-success-bg)"
        />
      </div>
      {!loading && !pageError && periodFuelFillUps.length === 0 && <div role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">{periodType === 'all' ? 'No fuel records are available.' : `No fuel records for ${appliedFrom} to ${appliedTo}.`} Choose another period or have Operations log a fill-up.</div>}
      {fuelExporting && <p role="status" className="text-body text-[var(--color-text-secondary)]">Authorizing fuel report export…</p>}

      {/* Tabs Layout */}
      <div className="flex flex-wrap items-center">
        <div
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1"
          role="group"
          aria-label="Fuel management views"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-label={tab.label}
                aria-pressed={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-lg border px-3 text-body font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2 ${
                  isActive
                    ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                    : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                <Icon className="mr-2 h-4 w-4" strokeWidth={1.8} />
                {tab.label}
                {tab.id === 'anomaly-detection' && (
                  <span className={`ml-2 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-caption font-bold tabular-nums ${isActive ? 'bg-white/20 text-white' : 'bg-[var(--color-brand-warning)]/15 text-[var(--color-brand-warning)]'}`}>
                    {anomalyCards.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content Panels */}
      <div className="space-y-6">
        <div hidden={activeTab !== 'fuel-log'}>
          <FuelLog
            fillUps={fillUps}
            loading={loading}
            exportDisabled={loading || Boolean(pageError) || fuelExporting}
            onVoid={canWrite || canAcknowledge ? handleVoid : undefined}
            isAdmin={canAcknowledge}
            currentUserId={currentUserId}
            onDownloadReceipt={canWrite ? handleDownloadReceipt : undefined}
            onLogFillUp={canWrite ? () => setShowLogForm(true) : undefined}
            stations={stations}
            vehicles={vehicles}
            onFiltersChange={setFuelLogFilters}
            onExportActionsChange={registerFuelLogExportActions}
            onImportComplete={canWrite ? handleImportComplete : undefined}
            initialSearch={targetSearch}
            targetFuelEntryId={targetRecordId
              ? fillUps.find((entry) => entry.id === targetRecordId)?.id ??
                anomalies.find((anomaly) => anomaly.id === targetRecordId)?.fillUp.id
              : undefined}
            onExport={authorizeFuelLogExport}
          />
        </div>
        {activeTab === 'efficiency-trends' && (
          <div>
            <EfficiencyTrendsWithFilters key={periodLabel} vehicles={efficiencyByVehicle} fillUps={visiblePeriodFuelFillUps} fleetAvg={avgEfficiency} periodLabel={periodLabel} />
          </div>
        )}
        {activeTab === 'anomaly-detection' && <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-transparent bg-[var(--color-card-bg)] px-5 py-4 shadow-card">
            <div>
              <h2 className="text-subheading font-bold text-[var(--color-text-primary)]">Anomaly review</h2>
              <p className="mt-1 text-body text-[var(--color-text-secondary)]">Findings are matched by fuel entry date for {periodLabel.toLowerCase()}.</p>
            </div>
            <FilterDropdown open={showAnomalyFilters} onToggle={() => setShowAnomalyFilters((current) => !current)} statuses={[]} selectedStatuses={[]} onStatusChange={() => {}} dateFrom="" dateTo="" onDateFromChange={() => {}} onDateToChange={() => {}} onClear={() => { setAnomalyStatusFilter('ALL'); setAnomalyPage(1); setShowAnomalyFilters(false); }} showStatuses={false} showDateRange={false} activeCount={anomalyStatusFilter === 'ALL' ? 0 : 1}>
              <label className="block text-body font-semibold text-[var(--color-text-primary)]" htmlFor="fuel-anomaly-status-filter">Status</label>
              <select id="fuel-anomaly-status-filter" value={anomalyStatusFilter} onChange={(event) => { setAnomalyStatusFilter(event.target.value as AnomalyStatusFilter); setAnomalyPage(1); }} className="mt-2 h-11 w-full rounded-lg border border-[var(--color-border)] bg-white px-3 text-body text-[var(--color-text-primary)]">
                <option value="ALL">All ({anomalies.length})</option><option value="OPEN">Open ({anomalies.filter((item) => item.status === 'OPEN').length})</option><option value="RESOLVED">Resolved ({anomalies.filter((item) => item.status === 'RESOLVED').length})</option>
              </select>
            </FilterDropdown>
          </div>
          {visibleAnomalyCards.length === 0 ? <p className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-body text-[var(--color-text-secondary)]">No {anomalyStatusFilter === 'ALL' ? '' : `${anomalyStatusFilter.toLowerCase()} `}fuel anomalies in this period.</p> : <>{paginatedAnomalyCards.map((anomaly) => {
          const record = anomalies.find((item) => item.id === anomaly.id)!;
          const ageDays = getFuelAnomalyAgeDays(record.createdAt);
          const percentageDrop = record.rollingAverage > 0 ? Math.max(0, (1 - record.efficiency / record.rollingAverage) * 100) : null;
          return (
            <article key={record.id} className={`overflow-hidden rounded-xl border border-transparent border-l-4 bg-[var(--color-card-bg)] shadow-card ${record.severity === 'CRITICAL' ? 'border-l-[var(--color-brand-danger)]' : record.severity === 'ESCALATED' ? 'border-l-[var(--color-brand-warning)]' : 'border-l-[var(--color-brand-primary)]'}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] bg-[var(--color-card-bg)] px-5 py-4">
                <div className="min-w-0">
                  <h3 className="text-group font-bold text-[var(--color-text-primary)]">{anomaly.vehicleName}</h3>
                  <p className="mt-0.5 text-body text-[var(--color-text-secondary)]">{anomaly.model || 'Vehicle model unavailable'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {record.severity !== record.status && <span className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${record.severity === 'CRITICAL' ? 'bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]' : 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]'}`}>{record.severity === 'CRITICAL' ? 'Critical' : 'Escalated'}</span>}
                  <span className={`inline-flex h-6 items-center rounded-pill px-2 text-caption font-semibold ${record.status === 'RESOLVED' ? 'bg-[var(--color-success-bg)] text-[var(--color-brand-success)]' : 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]'}`}>{record.status === 'RESOLVED' ? 'Resolved' : 'Open'}</span>
                </div>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4 sm:p-5">
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Fuel efficiency</p>
                  <p className="mt-1 text-group font-bold tabular-nums text-[var(--color-text-primary)]">{anomaly.efficiency.toFixed(1)} <span className="text-body font-semibold">km/L</span></p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Vehicle baseline</p>
                  <p className="mt-1 text-group font-bold tabular-nums text-[var(--color-text-primary)]">{anomaly.fleetAvg.toFixed(1)} <span className="text-body font-semibold">km/L</span></p>
                </div>
                <div className="rounded-lg border border-[var(--color-brand-danger)]/20 bg-[var(--color-brand-danger)]/5 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Change from baseline</p>
                  <p className="mt-1 text-group font-bold tabular-nums text-[var(--color-brand-danger)]">{percentageDrop === null ? 'Unavailable' : `${percentageDrop.toFixed(1)}% lower`}</p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Detection rule</p>
                  <p className="mt-1 text-body font-bold text-[var(--color-text-primary)]">{record.thresholdPercent == null ? 'Threshold unavailable' : `${record.thresholdPercent}% below baseline`}</p>
                  <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">{record.baselineSamples == null ? 'Baseline sample count unavailable' : `Based on ${record.baselineSamples} prior cycle${record.baselineSamples === 1 ? '' : 's'}`}</p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Fuel entry date</p>
                  <p className="mt-1 text-body font-bold text-[var(--color-text-primary)]">{formatFuelEntryDate(record.fillUp.entryDate)}</p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Detected on</p>
                  <p className="mt-1 text-body font-bold text-[var(--color-text-primary)]">{formatFuelAnomalyDetectedAt(record.createdAt)}</p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <p className="text-caption font-medium text-[var(--color-text-secondary)]">Age</p>
                  <p className="mt-1 text-body font-bold text-[var(--color-text-primary)]">{ageDays === null ? 'Unavailable' : `${ageDays} ${ageDays === 1 ? 'day' : 'days'}`}</p>
                </div>
                <div className="rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3 sm:col-span-2 xl:col-span-4">
                  <p className="text-caption font-semibold text-[var(--color-text-secondary)]">Resolution note</p>
                  <p className="mt-1 whitespace-pre-wrap text-body leading-6 text-[var(--color-text-primary)]">{record.note || 'No resolution note recorded.'}</p>
                </div>
                {(Boolean(record.attachments?.length) || (canWrite && record.status === 'OPEN' && (record.severity === 'ESCALATED' || record.severity === 'CRITICAL'))) && <section aria-label="Fuel anomaly attachments" className="sm:col-span-2 xl:col-span-4 rounded-lg border border-[var(--color-divider)] bg-[var(--color-page-bg)]/60 px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-caption font-semibold text-[var(--color-text-secondary)]">Attachments</p>
                    <p className="text-caption tabular-nums text-[var(--color-text-secondary)]">{record.attachments?.length ?? 0} of {MAX_FUEL_ANOMALY_ATTACHMENT_COUNT} files · up to 10 MB each</p>
                  </div>
                  {(record.attachments?.length ?? 0) > 0 ? <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {record.attachments?.map((attachment) => (
                      <li key={attachment.id} className="flex min-w-0 items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card-bg)] p-1">
                        <button
                          type="button"
                          title={attachment.name}
                          aria-label={`Download attachment ${attachment.name}`}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-caption font-medium text-[var(--color-brand-primary)] hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]"
                          onClick={async () => {
                            const file = await getFuelAnomalyAttachment(record.id, attachment.id);
                            const url = URL.createObjectURL(file);
                            const link = document.createElement('a');
                            link.href = url;
                            link.download = attachment.name;
                            link.click();
                            URL.revokeObjectURL(url);
                          }}
                        >
                          <FileText aria-hidden="true" size={16} className="shrink-0" />
                          <span className="truncate">{attachment.name}</span>
                        </button>
                        {canWrite && <button
                          type="button"
                          title={`Delete ${attachment.name}`}
                          aria-label={`Delete attachment ${attachment.name}`}
                          disabled={deletingAttachmentId !== null}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-error-bg)] hover:text-[var(--color-brand-danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-danger)] disabled:cursor-not-allowed disabled:opacity-50"
                          onClick={() => setAttachmentToDelete({ anomalyId: record.id, attachment })}
                        >
                          <Trash2 aria-hidden="true" size={16} />
                        </button>}
                      </li>
                    ))}
                  </ul> : <p className="mt-2 text-caption text-[var(--color-text-secondary)]">No reports attached yet.</p>}
                  {canWrite && record.status === 'OPEN' && (record.severity === 'ESCALATED' || record.severity === 'CRITICAL') && <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className={`inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] transition focus-within:ring-2 focus-within:ring-[var(--color-brand-primary)] ${(record.attachments?.length ?? 0) >= MAX_FUEL_ANOMALY_ATTACHMENT_COUNT || uploadingAttachmentAnomalyId !== null ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-[var(--color-card-bg-hover)]'}`}>
                      {uploadingAttachmentAnomalyId === record.id ? 'Uploading report…' : (record.attachments?.length ?? 0) >= MAX_FUEL_ANOMALY_ATTACHMENT_COUNT ? 'File limit reached' : 'Attach report'}
                      <input
                        aria-label={`Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max ${MAX_FUEL_ANOMALY_ATTACHMENT_COUNT} files)`}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        disabled={(record.attachments?.length ?? 0) >= MAX_FUEL_ANOMALY_ATTACHMENT_COUNT || uploadingAttachmentAnomalyId !== null}
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = '';
                          if (file) void handleAnomalyReportUpload(record.id, file);
                        }}
                      />
                    </label>
                  </div>}
                </section>}
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-divider)] bg-[var(--color-page-bg)]/50 px-5 py-3">
                {canRefer && !record.repairReferral && (
                  <button
                    type="button"
                    disabled={referringAnomalyId !== null}
                    onClick={() => void handleReferAnomalyForRepair(record.id)}
                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {referringAnomalyId === record.id ? 'Referring…' : 'Refer for repair'}
                  </button>
                )}
                {record.repairReferral && (
                  <span className="self-center text-body text-[var(--color-text-secondary)]">
                    VRMS referral: {record.repairReferral.status}
                    {record.repairReferral.repairTicketNumber
                      ? ` · ${record.repairReferral.repairTicketNumber}`
                      : ''}
                  </span>
                )}
                {role === 'ADMIN' && record.repairReferral?.status === 'FAILED' && (
                  <button
                    type="button"
                    disabled={retryingReferralId !== null}
                    onClick={() => void handleRetryFuelReferral(record.repairReferral!.id)}
                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] px-3 py-2 text-body font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-card-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {retryingReferralId === record.repairReferral.id ? 'Retrying…' : 'Retry referral'}
                  </button>
                )}
                {canWrite && <>
                  {record.status !== 'RESOLVED' && <button type="button" onClick={() => {
                    setAnomalyFormTarget({ mode: 'note', anomaly: record });
                    setAnomalyFormError('');
                  }} className="rounded-lg bg-[var(--color-brand-primary)] px-3.5 py-2 text-body font-semibold text-white transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2">Save note</button>}
                  {record.status !== 'RESOLVED' && (record.severity !== 'CRITICAL' || record.acknowledgedAt) && (
                    <button type="button" onClick={() => setAnomalyToResolve(record)} className="rounded-lg border border-[var(--color-brand-success)]/30 bg-[var(--color-brand-success)]/10 px-3.5 py-2 text-body font-semibold text-[var(--color-brand-success)] transition hover:bg-[var(--color-brand-success)]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-success)]">Resolve</button>
                  )}
                </>}
                {canAcknowledge && record.severity === 'CRITICAL' && !record.acknowledgedAt && (
                  <button type="button" onClick={() => {
                    setAnomalyFormTarget({ mode: 'acknowledge', anomaly: record });
                    setAnomalyFormError('');
                  }} className="rounded-lg bg-[var(--color-brand-danger)] px-3.5 py-2 text-body font-semibold text-white transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-danger)] focus-visible:ring-offset-2">Acknowledge</button>
                )}
              </div>
            </article>
          );
        })}<Pagination
            page={currentAnomalyPage}
            totalPages={anomalyTotalPages}
            totalItems={visibleAnomalyCards.length}
            pageSize={anomalyPageSize}
            pageSizeOptions={[5, 10, 20]}
            onPageChange={setAnomalyPage}
            onPageSizeChange={(size) => { setAnomalyPageSize(size); setAnomalyPage(1); }}
          /></>}</div>}
      </div>

      {/* Action Modals */}
      {showLogForm && (
        <LogFuelFillUp
          onClose={() => setShowLogForm(false)}
          onAdd={handleAdd}
          onCreateStation={handleAddStation}
          vehicles={vehicles}
          stations={stations}
        />
      )}
      {showStationConfig && (
        <ConfigureFuelStations
          onClose={() => setShowStationConfig(false)}
          onAddStation={handleAddStation}
          onUpdateStation={handleUpdateStation}
        />
      )}
      <FormModal
        isOpen={Boolean(anomalyFormTarget)}
        title={anomalyFormTarget?.mode === 'note' ? 'Resolution note' : 'Acknowledge critical anomaly'}
        message={anomalyFormTarget?.mode === 'note'
          ? 'Add or update the resolution note for this fuel anomaly.'
          : 'Confirm that you reviewed this critical anomaly. A remark is optional.'}
        submitLabel={anomalyFormTarget?.mode === 'note' ? 'Save note' : 'Acknowledge anomaly'}
        busy={savingAnomalyForm}
        onSubmit={submitAnomalyForm}
        onClose={() => {
          if (!savingAnomalyForm) {
            setAnomalyFormTarget(null);
            setAnomalyFormError('');
          }
        }}
      >
        <div className="space-y-2">
          <label htmlFor="anomalyNote" className="block text-body font-semibold text-[var(--color-text-primary)]">
            {anomalyFormTarget?.mode === 'note' ? 'Resolution note' : 'Acknowledgment remark (Optional)'}
          </label>
          <textarea
            id="anomalyNote"
            name="anomalyNote"
            data-autofocus
            rows={4}
            maxLength={2000}
            className="w-full resize-y rounded-xl border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-4 py-3 text-body text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
            aria-invalid={Boolean(anomalyFormError)}
            aria-describedby={anomalyFormError ? 'anomalyNote-error' : undefined}
          />
          {anomalyFormError && <p id="anomalyNote-error" role="alert" className="text-body text-[var(--color-brand-danger)]">{anomalyFormError}</p>}
        </div>
      </FormModal>
      <ConfirmationModal
        isOpen={anomalyToResolve !== null}
        title="Resolve fuel anomaly?"
        message="This will mark the fuel anomaly as resolved. You can still review its recorded details afterward."
        confirmLabel={resolvingAnomalyId ? 'Resolving…' : 'Resolve anomaly'}
        variant="primary"
        busy={resolvingAnomalyId !== null}
        onConfirm={() => void confirmResolveAnomaly()}
        onCancel={() => {
          if (resolvingAnomalyId === null) setAnomalyToResolve(null);
        }}
      />
      <ConfirmationModal
        isOpen={attachmentToDelete !== null}
        title="Delete fuel anomaly attachment?"
        message={attachmentToDelete ? `Delete “${attachmentToDelete.attachment.name}” from this anomaly? The attachment will no longer be available to download.` : ''}
        confirmLabel={deletingAttachmentId ? 'Deleting…' : 'Delete attachment'}
        variant="danger"
        busy={deletingAttachmentId !== null}
        onConfirm={() => void confirmDeleteAnomalyAttachment()}
        onCancel={() => {
          if (deletingAttachmentId === null) setAttachmentToDelete(null);
        }}
      />

    </div>
  );
}
