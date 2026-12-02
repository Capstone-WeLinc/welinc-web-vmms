import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Droplet, TrendingUp, AlertTriangle, BarChart3, Settings2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import DatePeriodFilter from '../../components/ui/DatePeriodFilter';
import KpiCard from '../../components/ui/KpiCard';
import PageHeader from '../../components/PageHeader/PageHeader';
import FuelLog from './components/FuelLog';
import EfficiencyTrendsWithFilters from './components/EfficiencyTrendsWithFilters';
import LogFuelFillUp from './components/LogFuelFillUp';
import ConfigureFuelStations from './components/ConfigureFuelStations';
import { useAuthStore } from '../../store/authStore';
import { useBackend } from '../../lib/api/httpClient';
import { getMaintenanceCostPeriod, type MaintenanceCostHalf, type MaintenanceCostPeriodType } from '../../lib/utils/maintenanceCostingPeriod';
import { getVehicles, retryWorkOrderRepairReferral } from '../../lib/api/vmmsApi';
import { acknowledgeFuelAnomaly, createFuelEntry, createFuelStation, getFuelAnomalies, getFuelAnomalyAttachment, getFuelAnomalyThreshold, getFuelEntries, getFuelReceiptAttachment, getFuelStations, recordFuelReportExport, referFuelAnomalyForRepair, updateFuelAnomaly, updateFuelAnomalyThreshold, updateFuelStation, uploadFuelAnomalyAttachment, voidFuelEntry, type FuelAnomalyRecord, type FuelFillUpInput, type FuelReportExportFilters, type FuelStation, type FuelStationManagement, type FuelStationUpdate, type FuelVehicle } from '../../lib/api/fuelService';
import type { FuelFillUp } from './types';
import { excludeVoidedFuelFillUps, summarizeFuelEfficiency } from './fuelReportData';
import {
  formatFuelAnomalyDetectedAt,
  getFuelAnomalyAgeDays,
} from './fuelAnomalyTime';
import { getManilaDateKey, getManilaReportDateRange } from '../../lib/utils/reportDateRange';
import { useDatePeriodDefault } from '../../lib/utils/datePeriodDefaults';
import { useAutoRefresh } from '../../lib/hooks/useAutoRefresh';

type Tab = 'fuel-log' | 'efficiency-trends' | 'anomaly-detection';
const FUEL_PERIOD_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'bimonthly', label: 'Every 2 months' },
  { value: 'semiannual', label: 'Semi-annually' },
  { value: 'annual', label: 'Annually' },
  { value: 'custom', label: 'Custom range' },
  { value: 'all', label: 'All records' },
];
const MAX_FUEL_ANOMALY_ATTACHMENT_BYTES = 10 * 1024 * 1024;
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
  const [showLogForm, setShowLogForm] = useState(false);
  const [showStationConfig, setShowStationConfig] = useState(false);
  const [fillUps, setFillUps] = useState<FuelFillUp[]>([]);
  const [fuelLogFilteredFillUps, setFuelLogFilteredFillUps] = useState<FuelFillUp[]>([]);
  const [hasFuelLogFilterSnapshot, setHasFuelLogFilterSnapshot] = useState(false);
  const [stations, setStations] = useState<FuelStation[]>([]);
  const [vehicles, setVehicles] = useState<FuelVehicle[]>([]);
  const [anomalies, setAnomalies] = useState<FuelAnomalyRecord[]>([]);
  const [anomalyThreshold, setAnomalyThreshold] = useState(20);
  const [thresholdDraft, setThresholdDraft] = useState('20');
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [pageError, setPageError] = useState('');
  const [loading, setLoading] = useState(canView);
  const [fuelExporting, setFuelExporting] = useState(false);
  const [dataStale, setDataStale] = useState(false);
  const [referringAnomalyId, setReferringAnomalyId] = useState<string | null>(null);
  const [retryingReferralId, setRetryingReferralId] = useState<string | null>(null);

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
    if (periodType === 'custom') return { from, to };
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
  const [appliedPeriod, setAppliedPeriod] = useState(initialPeriod);
  const appliedFrom = appliedPeriod.from;
  const appliedTo = appliedPeriod.to;

  const tabs = [
    { id: 'fuel-log' as const, label: 'Fuel Log', icon: Droplet },
    { id: 'efficiency-trends' as const, label: 'Efficiency Trends', icon: TrendingUp },
    { id: 'anomaly-detection' as const, label: 'Anomaly Detection', icon: AlertTriangle }
  ];

  const load = useCallback(async (period: { from: string; to: string }, showLoading = true) => {
    if (!canView) { setPageError('Fuel Management is available to Admin, Operations, and Chief Mechanic on the web.'); setLoading(false); return; }
    if (!useBackend) { setPageError('Fuel management requires the VMMS backend. Configure VITE_API_BASE_URL to use persisted fuel records.'); setLoading(false); return; }
    if (showLoading) setLoading(true);
    else {
      setDataStale(true);
    }
    setPageError('');
    try {
      if (isChiefMechanic) {
        setAnomalies(await getFuelAnomalies());
        return;
      }
      const anomalyRows = await getFuelAnomalies();
      const shouldApplyTargetFilter = Boolean(
        (targetSearch || targetDate || targetRecordId) && targetFilterInitialized.current !== targetFilterKey,
      );
      const filterDate = shouldApplyTargetFilter && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ? targetDate
        : undefined;
      const useAllRecords = (period.from === '' && period.to === '') ||
        Boolean(targetRecordId && shouldApplyTargetFilter);
      const [entries, stationRows, vehicleRows, threshold] = await Promise.all([
        filterDate
          ? getFuelEntries(filterDate, filterDate)
          : useAllRecords
            ? getFuelEntries()
            : getFuelEntries(period.from || undefined, period.to || undefined),
        getFuelStations(),
        getVehicles(),
        getFuelAnomalyThreshold(),
      ]);
      setFillUps(entries); setStations(stationRows); setVehicles(vehicleRows as FuelVehicle[]); setAnomalies(anomalyRows); setAnomalyThreshold(threshold.thresholdPercent); setThresholdDraft(String(threshold.thresholdPercent));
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
      setDataStale(false);
    } catch (error) { setPageError(error instanceof Error ? error.message : 'Unable to load fuel records.'); setDataStale(true); }
    finally {
      if (showLoading) setLoading(false);
    }
  }, [canView, isChiefMechanic, targetDate, targetFilterKey, targetSearch, targetRecordId]);
  const refresh = useCallback((showLoading = false) => load(appliedPeriod, showLoading), [appliedPeriod, load]);
  const refreshPage = useCallback(() => load(appliedPeriod, false), [appliedPeriod, load]);
  useEffect(() => {
    if (!canView) {
      return;
    }
    // The initial fetch owns the loading state for this page.
    const initialLoad = window.setTimeout(() => void load(initialPeriod), 0);
    return () => window.clearTimeout(initialLoad);
  }, [canView, initialPeriod, load]);
  useEffect(() => {
    if (allRecordsRequested) setPeriodType('all');
  }, [allRecordsRequested]);
  useAutoRefresh(refreshPage, { enabled: canView && !showLogForm && !showStationConfig && !fuelExporting && !savingThreshold });

  // Layout className constants (interaction/layout only)
  const containerClasses = 'space-y-6 relative';
  const kpiGridClasses = 'grid gap-4 sm:grid-cols-2 2xl:grid-cols-4';

  const handleFilteredFillUpsChange = useCallback((filtered: FuelFillUp[]) => {
    setFuelLogFilteredFillUps(filtered);
    setHasFuelLogFilterSnapshot(true);
  }, []);
  const filteredFuelData = hasFuelLogFilterSnapshot ? fuelLogFilteredFillUps : fillUps;
  const kpiFilteredFillUps = useMemo(() => excludeVoidedFuelFillUps(filteredFuelData), [filteredFuelData]);

  const totalFillUps = kpiFilteredFillUps.length;
  const totalLiters = kpiFilteredFillUps.reduce((sum, item) => sum + item.liters, 0);
  const totalCost = kpiFilteredFillUps.reduce((sum, item) => sum + item.totalCost, 0);
  const avgEfficiency = summarizeFuelEfficiency(kpiFilteredFillUps).averageEfficiency;

  const handleVoid = async (id: string, reason: string) => {
    await voidFuelEntry(id, reason); await refresh();
  };

  const handleAdd = async (input: FuelFillUpInput, receipt?: File) => {
    await createFuelEntry(input, receipt); await refresh();
  };
  const handleAddStation = async (name: string): Promise<FuelStationManagement> => {
    const station = await createFuelStation(name);
    setStations((current) =>
      [...current, station].sort((first, second) =>
        first.name.localeCompare(second.name),
      ),
    );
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
    return station;
  };
  const handleImportComplete = async () => {
    await refresh();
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

  const handleSaveThreshold = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = Number(thresholdDraft);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 99) { setPageError('Choose a threshold from 1% to 99%.'); return; }
    setSavingThreshold(true); setPageError('');
    try { const saved = await updateFuelAnomalyThreshold(parsed); setAnomalyThreshold(saved.thresholdPercent); setThresholdDraft(String(saved.thresholdPercent)); }
    catch (error) { setPageError(error instanceof Error ? error.message : 'Only Admin can change the anomaly threshold.'); }
    finally { setSavingThreshold(false); }
  };

  const handleAnomalyReportUpload = async (anomalyId: string, file: File) => {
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
    try {
      await uploadFuelAnomalyAttachment(anomalyId, file);
      await refresh();
    } catch (error) {
      const isPayloadTooLarge = typeof error === 'object' && error !== null && 'status' in error && error.status === 413;
      setPageError(isPayloadTooLarge
        ? 'Fuel anomaly reports must be 10 MB or smaller.'
        : error instanceof Error ? error.message : 'Unable to upload report.');
    }
  };

  const handleReferAnomalyForRepair = async (anomalyId: string) => {
    if (!canRefer || referringAnomalyId) return;
    setReferringAnomalyId(anomalyId);
    setPageError('');
    try {
      await referFuelAnomalyForRepair(anomalyId);
      await refresh();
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
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not retry the repair referral.');
    } finally {
      setRetryingReferralId(null);
    }
  };

  const applyPeriod = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (periodType === 'all') {
      setPageError('');
      void load({ from: '', to: '' });
      return;
    }
    const period = getMaintenanceCostPeriod(periodType, periodYear, periodMonth, periodHalf, from, to, twoMonthBlock);
    if (!period) { setPageError('Choose a valid date range.'); return; }
    void load(period);
  };

  const efficiencyByVehicle = useMemo(() => [...new Set(kpiFilteredFillUps.filter((entry) => entry.vehicleId).map((entry) => entry.vehicleId))].map((vehicleId) => {
    const rows = kpiFilteredFillUps.filter((entry) => entry.vehicleId === vehicleId);
    const efficiency = summarizeFuelEfficiency(rows);
    const first = rows[0];
    return { vehicleId, vehicleName: first.vehicleName, model: first.vehicleModel, avgEfficiency: efficiency.averageEfficiency, fillUps: efficiency.validCycleCount, trend: 'normal' as const };
  }), [kpiFilteredFillUps]);
  const anomalyCards = useMemo(() => anomalies.filter((item) => item.status === 'OPEN').map((item) => ({ id: item.id, vehicleId: item.vehicle.plateNumber, vehicleName: item.vehicle.plateNumber, model: item.vehicle.model, efficiency: item.efficiency, status: 'Anomaly' as const, fleetAvg: item.rollingAverage, recommendation: item.note ?? 'Review the fuel entry and add an operations resolution note.' })), [anomalies]);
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
      setActiveTab('fuel-log');
    } else if (requestedView === 'anomaly-detection' || requestedView === 'efficiency-trends') {
      setActiveTab(requestedView);
    }
  }, [location.search, requestedView, targetDate, targetRecordId, targetSearch]);

  if (!canView) {
    return <div className="space-y-6"><PageHeader icon={Droplet} title="Fuel Management" subtitle="Fuel tracking and reports" /><p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">Fuel Management on the web is available to Admin, Operations, and Chief Mechanic.</p></div>;
  }

  if (isChiefMechanic) {
    return (
      <div className={containerClasses}>
        <PageHeader
          icon={Droplet}
          title="Fuel Anomaly Referrals"
          subtitle="Review open fuel anomalies and refer them to VRMS."
          action={<span className="inline-flex items-center rounded-full border border-[var(--color-brand-warning)]/25 bg-[var(--color-brand-warning)]/10 px-3 py-1.5 text-sm font-semibold text-[var(--color-brand-warning)]">{anomalyCards.length} open</span>}
        />
        {pageError && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700">{pageError}</div>}
        {loading ? (
          <p role="status" className="text-sm text-[var(--color-text-secondary)]">Loading fuel anomalies...</p>
        ) : anomalyCards.length === 0 ? (
          <p role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">No open fuel anomalies.</p>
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
                      ? 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-300'
                      : 'border-[var(--color-border)] bg-[var(--color-card-bg)]'
                  }`}
                >
                  <div>
                    <strong>{anomaly.vehicleName} - {anomaly.efficiency.toFixed(1)} km/L</strong>
                    <p className="text-sm">Rolling average {anomaly.fleetAvg.toFixed(1)} km/L - {record.severity}</p>
                    <p className="text-sm">{record.note || 'Fuel efficiency is outside the expected range.'}</p>
                    {record.repairReferral && (
                      <p className="mt-1 text-sm" role="status">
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
                      className="rounded-lg bg-[var(--color-brand-primary)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                    >
                      {referringAnomalyId === record.id ? 'Referring…' : 'Refer for repair'}
                    </button>
                  )}
                  {record.repairReferral?.status === 'FAILED' && (
                    <p role="status" className="text-sm text-amber-700">VMMS Admin must retry this failed referral.</p>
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
      <PageHeader
        icon={Droplet}
        title="Fuel Management"
        subtitle="Consumption tracking, efficiency analysis, and anomaly detection"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                icon={<Settings2 size={16} aria-hidden="true" />}
                onClick={() => setShowStationConfig(true)}
                className="min-h-11 w-full sm:w-auto"
              >
                Configure fuel stations
              </Button>
            )}
          </div>
        }
      />
      {pageError && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700">{pageError}</div>}
      {loading && <div className="text-sm text-[var(--color-text-secondary)]">Loading fuel records...</div>}
      <form onSubmit={handleSaveThreshold} className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
        <div><div className="text-sm font-semibold">Fuel anomaly threshold</div><p className="text-xs text-[var(--color-text-secondary)]">Flag efficiency when it falls this far below the truck's rolling average.</p></div>
        {role === 'ADMIN' ? <label className="text-sm">Percent<input required type="number" min="1" max="99" step="0.01" value={thresholdDraft} onChange={(event) => setThresholdDraft(event.target.value)} className="ml-2 w-24 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-2 py-1.5" /></label> : <strong>{anomalyThreshold}%</strong>}
        {role === 'ADMIN' && <button disabled={savingThreshold} className="rounded-lg bg-[var(--color-brand-primary)] px-3 py-2 text-sm text-white">{savingThreshold ? 'Saving...' : 'Save threshold'}</button>}
      </form>
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
        <form className="flex flex-wrap items-end gap-3" onSubmit={applyPeriod}>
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
          {periodType === 'monthly' && <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Month
            <input aria-label="Fuel month" type="month" value={`${periodYear}-${String(periodMonth).padStart(2, '0')}`} onChange={(event) => { const [year, month] = event.target.value.split('-').map(Number); if (year && month) { setPeriodYear(year); setPeriodMonth(month); } }} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" />
          </label>}
          {periodType === 'bimonthly' && <>
            <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Two-month period
              <select aria-label="Fuel two-month period" value={twoMonthBlock} onChange={(event) => setTwoMonthBlock(Number(event.target.value))} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]">
                <option value={1}>Jan-Feb</option><option value={2}>Mar-Apr</option><option value={3}>May-Jun</option><option value={4}>Jul-Aug</option><option value={5}>Sep-Oct</option><option value={6}>Nov-Dec</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" /></label>
          </>}
          {periodType === 'semiannual' && <>
            <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Half-year
              <select aria-label="Fuel half-year" value={periodHalf} onChange={(event) => setPeriodHalf(event.target.value as MaintenanceCostHalf)} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]"><option value="first">First half (Jan-Jun)</option><option value="second">Second half (Jul-Dec)</option></select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" /></label>
          </>}
          {periodType === 'annual' && <label className="grid gap-1 text-xs font-semibold text-[var(--color-text-secondary)]">Year<input aria-label="Fuel year" type="number" min="1900" max="9999" value={periodYear} onChange={(event) => setPeriodYear(Number(event.target.value))} className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)]" /></label>}
          </DatePeriodFilter>
          <button type="submit" disabled={loading} className="rounded-lg bg-[#070b45] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Apply Period</button>
        </form>
        <div className="text-sm text-[var(--color-text-secondary)]">Showing {appliedFrom} to {appliedTo}</div>
      </div>
      {/* KPI Cards */}
      <div className={kpiGridClasses}>
        <KpiCard
          icon={<Droplet size={20} strokeWidth={1.8} />}
          value={totalFillUps.toString()}
          label="Total Fill-ups"
          color="#3b82f6"
          iconBackgroundColor="rgba(59, 130, 246, 0.12)"
        />
        <KpiCard
          icon={<BarChart3 size={20} strokeWidth={1.8} />}
          value={`${totalLiters.toLocaleString()}L`}
          label="Total Liters"
          color="#10b981"
          iconBackgroundColor="rgba(16, 185, 129, 0.12)"
        />
        <KpiCard
          icon={<AlertTriangle size={20} strokeWidth={1.8} />}
          value={`₱${totalCost.toLocaleString()}`}
          label="Total Fuel Cost"
          color="#ef4444"
          iconBackgroundColor="rgba(239, 68, 68, 0.12)"
        />
        <KpiCard
          icon={<TrendingUp size={20} strokeWidth={1.8} />}
          value={avgEfficiency === null ? 'Insufficient Data' : `${avgEfficiency.toFixed(1)} km/L`}
          label="Avg Efficiency"
          hint="Valid full-tank cycles"
          color="#10b981"
          iconBackgroundColor="rgba(16, 185, 129, 0.12)"
        />
      </div>
      {!loading && !pageError && kpiFilteredFillUps.length === 0 && <div role="status" className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">{periodType === 'all' ? 'No fuel records are available.' : `No fuel records for ${appliedFrom} to ${appliedTo}.`} Choose another period or have Operations log a fill-up.</div>}
      {dataStale && !pageError && <p role="status" className="text-sm text-amber-700">Refreshing fuel records. Exports are temporarily disabled until the refresh completes.</p>}
      {fuelExporting && <p role="status" className="text-sm text-[var(--color-text-secondary)]">Authorizing fuel report export…</p>}

      {/* Tabs Layout */}
      <div className="flex flex-wrap items-center">
        <div
          className="inline-flex max-w-full overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-1"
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
                className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-warning)] ${
                  isActive
                    ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                    : "border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                <Icon className="mr-2 h-4 w-4" strokeWidth={1.8} />
                {tab.label}
                {tab.id === 'anomaly-detection' && (
                  <span className={`ml-2 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ${isActive ? 'bg-white/20 text-white' : 'bg-[var(--color-brand-warning)]/15 text-[var(--color-brand-warning)]'}`}>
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
            exportDisabled={loading || Boolean(pageError) || dataStale || fuelExporting}
            onDelete={canWrite ? handleVoid : undefined}
            onDownloadReceipt={canWrite ? handleDownloadReceipt : undefined}
            onLogFillUp={canWrite ? () => setShowLogForm(true) : undefined}
            stations={stations}
            vehicles={vehicles}
            onImportComplete={canWrite ? handleImportComplete : undefined}
            onFilteredFillUpsChange={handleFilteredFillUpsChange}
            initialSearch={targetSearch}
            targetFuelEntryId={targetRecordId
              ? fillUps.find((entry) => entry.id === targetRecordId)?.id ??
                anomalies.find((anomaly) => anomaly.id === targetRecordId)?.fillUp.id
              : undefined}
            onExport={async (format, filters: FuelReportExportFilters) => {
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
            }}
          />
        </div>
        {activeTab === 'efficiency-trends' && (
          <div>
            <EfficiencyTrendsWithFilters vehicles={efficiencyByVehicle} fleetAvg={avgEfficiency} />
          </div>
        )}
        {activeTab === 'anomaly-detection' && <div className="space-y-4">{anomalyCards.length === 0 ? <p className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 text-sm text-[var(--color-text-secondary)]">No open fuel anomalies.</p> : anomalyCards.map((anomaly) => {
          const record = anomalies.find((item) => item.id === anomaly.id)!;
          const ageDays = getFuelAnomalyAgeDays(record.createdAt);
          return (
            <article key={record.id} className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-divider)] px-4 py-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-[var(--color-text-primary)]">{anomaly.vehicleName}</h3>
                  <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">{anomaly.model || 'Vehicle model unavailable'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[var(--color-brand-danger)]/25 bg-[var(--color-brand-danger)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--color-brand-danger)]">{record.severity}</span>
                  <span className="rounded-full border border-[var(--color-brand-warning)]/25 bg-[var(--color-brand-warning)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--color-brand-warning)]">Status: {record.status}</span>
                </div>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg bg-[var(--color-input-bg)] px-3 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">Fuel efficiency</p>
                  <p className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{anomaly.efficiency.toFixed(1)} km/L</p>
                </div>
                <div className="rounded-lg bg-[var(--color-input-bg)] px-3 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">Rolling fleet average</p>
                  <p className="mt-1 font-semibold tabular-nums text-[var(--color-text-primary)]">{anomaly.fleetAvg.toFixed(1)} km/L</p>
                </div>
                <div className="rounded-lg bg-[var(--color-input-bg)] px-3 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">First detected</p>
                  <p className="mt-1 font-semibold text-[var(--color-text-primary)]">First detected: {formatFuelAnomalyDetectedAt(record.createdAt)}</p>
                </div>
                <div className="rounded-lg bg-[var(--color-input-bg)] px-3 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">Age</p>
                  <p className="mt-1 font-semibold text-[var(--color-text-primary)]">Age: {ageDays === null ? 'Unavailable' : `${ageDays} ${ageDays === 1 ? 'day' : 'days'}`}</p>
                </div>
                <div className="sm:col-span-2 xl:col-span-4">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">Resolution note</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-primary)]">{record.note || 'No resolution note recorded.'}</p>
                </div>
                {Boolean(record.attachments?.length) && <div className="sm:col-span-2 xl:col-span-4">
                  <p className="text-xs font-medium text-[var(--color-text-secondary)]">Attachments</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                  {record.attachments?.map((attachment) => (
                    <button key={attachment.id} type="button" className="rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-brand-primary)] underline underline-offset-2 hover:bg-[var(--color-card-bg-hover)]" onClick={async () => {
                      const file = await getFuelAnomalyAttachment(record.id, attachment.id);
                      const url = URL.createObjectURL(file);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = attachment.name;
                      link.click();
                      URL.revokeObjectURL(url);
                    }}>{attachment.name}</button>
                  ))}
                  </div>
                </div>
                }
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-divider)] bg-[var(--color-input-bg)]/50 px-4 py-3">
                {canRefer && !record.repairReferral && (
                  <button
                    type="button"
                    disabled={referringAnomalyId !== null}
                    onClick={() => void handleReferAnomalyForRepair(record.id)}
                    className="rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
                  >
                    {referringAnomalyId === record.id ? 'Referring…' : 'Refer for repair'}
                  </button>
                )}
                {record.repairReferral && (
                  <span className="self-center text-sm text-[var(--color-text-secondary)]">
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
                    className="rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
                  >
                    {retryingReferralId === record.repairReferral.id ? 'Retrying…' : 'Retry referral'}
                  </button>
                )}
                {canWrite && <>
                  <button onClick={async () => {
                    const note = window.prompt('Add or update resolution note');
                    if (note !== null) {
                      try { await updateFuelAnomaly(record.id, note); await refresh(); }
                      catch (error) { setPageError(error instanceof Error ? error.message : 'Unable to save note.'); }
                    }
                  }} className="rounded-lg border px-3 py-2 text-sm">Save note</button>
                  {(record.severity === 'ESCALATED' || record.severity === 'CRITICAL') && (
                    <label className="cursor-pointer rounded-lg border px-3 py-2 text-sm">Attach report (PDF, JPG, PNG; max 10 MB)
                      <input aria-label="Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB)" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="hidden" onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.currentTarget.value = '';
                        if (file) void handleAnomalyReportUpload(record.id, file);
                      }} />
                    </label>
                  )}
                  {(record.severity !== 'CRITICAL' || record.acknowledgedAt) && (
                    <button onClick={async () => {
                      try { await updateFuelAnomaly(record.id); await refresh(); }
                      catch (error) { setPageError(error instanceof Error ? error.message : 'Unable to resolve anomaly.'); }
                    }} className="rounded-lg border px-3 py-2 text-sm">Resolve</button>
                  )}
                </>}
                {canAcknowledge && record.severity === 'CRITICAL' && !record.acknowledgedAt && (
                  <button onClick={async () => {
                    const remark = window.prompt('Optional acknowledgment remark') ?? '';
                    try { await acknowledgeFuelAnomaly(record.id, remark); await refresh(); }
                    catch (error) { setPageError(error instanceof Error ? error.message : 'Unable to acknowledge anomaly.'); }
                  }} className="rounded-lg border px-3 py-2 text-sm">Acknowledge</button>
                )}
              </div>
            </article>
          );
        })}</div>}
      </div>

      {/* Action Modals */}
      {showLogForm && (
        <LogFuelFillUp
          onClose={() => setShowLogForm(false)}
          onAdd={handleAdd}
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

    </div>
  );
}
