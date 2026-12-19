import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, Settings2 } from 'lucide-react';
import PageHeader from '../../components/PageHeader/PageHeader';
import Button from '../../components/ui/Button';
import { DataTable, SearchInput, type DataTableColumn } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';
import {
  clearVehicleMaintenanceCostThreshold,
  getMaintenanceCostThresholdSettings,
  setVehicleMaintenanceCostThreshold,
  updateMaintenanceCostThreshold,
  type MaintenanceCostThresholdPeriod,
  type MaintenanceCostThresholdSettings,
  type MaintenanceCostThresholdVehicle,
} from '../../lib/api/costingService';
import {
  getSettingsCatalog,
  updateSettingsCatalog,
  type SettingsCatalogEntry,
} from '../../lib/api/settingsService';
import NumberCodingCalendarSection from './NumberCodingCalendarSection';

const formatValue = (entry: SettingsCatalogEntry) => {
  if (entry.effectiveValue == null) return 'Not set';
  if (entry.unit === 'PHP') {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(entry.effectiveValue);
  }
  return `${entry.effectiveValue.toFixed(2)}%`;
};

const formatPhp = (value: number | null | undefined) => value == null
  ? 'Not configured'
  : new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);

const MAX_THRESHOLD = 9999999999.99;
type SettingsTab = 'fleet' | 'vehicles' | 'number-coding';

const thresholdDraftMatches = (
  draft: string | undefined,
  saved: number | null,
  draftPeriod: MaintenanceCostThresholdPeriod,
  savedPeriod: MaintenanceCostThresholdPeriod | null,
) => {
  const normalizedDraft = draft?.trim() ?? '';
  if (saved == null) return normalizedDraft === '';
  const parsedDraft = Number(normalizedDraft);
  return normalizedDraft !== '' && Number.isFinite(parsedDraft) && parsedDraft === saved && draftPeriod === savedPeriod;
};

export default function Settings() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const isAdmin = currentUser?.role === 'ADMIN';
  const [activeTab, setActiveTab] = useState<SettingsTab>('fleet');
  const [entries, setEntries] = useState<SettingsCatalogEntry[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [thresholdSettings, setThresholdSettings] = useState<MaintenanceCostThresholdSettings | null>(null);
  const [vehicleDrafts, setVehicleDrafts] = useState<Record<string, string>>({});
  const [fleetPeriodDraft, setFleetPeriodDraft] = useState<MaintenanceCostThresholdPeriod>('MONTHLY');
  const [vehiclePeriodDrafts, setVehiclePeriodDrafts] = useState<Record<string, MaintenanceCostThresholdPeriod>>({});
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [vehicleScope, setVehicleScope] = useState<'all' | 'overrides' | 'inherited'>('all');
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingVehicleId, setSavingVehicleId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.all([getSettingsCatalog(), getMaintenanceCostThresholdSettings()])
      .then(([catalog, costingThresholds]) => {
        if (!active) return;
        setEntries(catalog);
        setThresholdSettings(costingThresholds);
        setFleetPeriodDraft(costingThresholds.fleetThresholdPeriod);
        setVehicleDrafts(Object.fromEntries(costingThresholds.vehicles.map((vehicle) => [
          vehicle.vehicleId,
          vehicle.overrideThreshold == null ? '' : String(vehicle.overrideThreshold),
        ])));
        setVehiclePeriodDrafts(Object.fromEntries(costingThresholds.vehicles.map((vehicle) => [
          vehicle.vehicleId,
          vehicle.overrideThresholdPeriod ?? vehicle.effectiveThresholdPeriod,
        ])));
        setDrafts(
          Object.fromEntries(
            catalog.map((entry) => [
              entry.key,
              entry.effectiveValue == null ? '' : String(entry.effectiveValue),
            ]),
          ),
        );
      })
      .catch((loadError) => {
        if (active)
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Unable to load settings.',
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const save = async (event: FormEvent<HTMLFormElement>, entry: SettingsCatalogEntry) => {
    event.preventDefault();
    if (!isAdmin) return;

    const raw = drafts[entry.key]?.trim() ?? '';
    const value = Number(raw);
    if (
      !raw ||
      !Number.isFinite(value) ||
      value < entry.constraints.min ||
      value > entry.constraints.max ||
      Math.abs(value * 100 - Math.round(value * 100)) > 1e-8
    ) {
      setError(
        entry.unit === 'PHP'
          ? 'Enter a positive PHP amount with at most two decimal places.'
          : 'Enter a percentage from 1 to 99 with at most two decimal places.',
      );
      return;
    }

    setSavingKey(entry.key);
    setError('');
    setNotice('');
    try {
      if (entry.key === 'maintenance_cost_threshold') {
        const result = await updateMaintenanceCostThreshold(value, fleetPeriodDraft);
        setEntries((current) => current.map((item) => item.key === entry.key
          ? { ...item, currentValue: value, effectiveValue: value, updatedAt: result.updatedAt }
          : item));
        setDrafts((current) => ({ ...current, [entry.key]: String(value) }));
        setFleetPeriodDraft(result.period);
        setThresholdSettings((current) => current ? {
          ...current,
          fleetThreshold: value,
          fleetThresholdPeriod: result.period,
          fleetUpdatedAt: result.updatedAt,
          vehicles: current.vehicles.map((vehicle) => vehicle.overrideThreshold != null
            ? vehicle
            : {
                ...vehicle,
                effectiveThreshold: value,
                effectiveThresholdPeriod: result.period,
                thresholdSource: 'FLEET_DEFAULT',
              }),
        } : current);
        setVehiclePeriodDrafts((current) => Object.fromEntries(
          Object.entries(current).map(([vehicleId, period]) => [
            vehicleId,
            thresholdSettings?.vehicles.find((vehicle) => vehicle.vehicleId === vehicleId)?.overrideThreshold != null
              ? period
              : result.period,
          ]),
        ));
      } else {
        const catalog = await updateSettingsCatalog(entry.key, value);
        setEntries(catalog);
        setDrafts(
          Object.fromEntries(
            catalog.map((item) => [
              item.key,
              item.effectiveValue == null ? '' : String(item.effectiveValue),
            ]),
          ),
        );
      }
      setNotice(`${entry.label} saved.`);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : `Unable to save ${entry.label}.`,
      );
    } finally {
      setSavingKey(null);
    }
  };

  const saveVehicleThreshold = async (vehicle: MaintenanceCostThresholdVehicle) => {
    if (!isAdmin) return;
    const raw = vehicleDrafts[vehicle.vehicleId]?.trim() ?? '';
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0.01 || value > MAX_THRESHOLD || Math.abs(value * 100 - Math.round(value * 100)) > 1e-8) {
      setError('Enter a positive PHP amount with at most two decimal places.');
      return;
    }

    setSavingVehicleId(vehicle.vehicleId);
    setError('');
    setNotice('');
    try {
      const period = vehiclePeriodDrafts[vehicle.vehicleId] ?? vehicle.effectiveThresholdPeriod;
      const result = await setVehicleMaintenanceCostThreshold(vehicle.vehicleId, value, period);
      setThresholdSettings((current) => current ? {
        ...current,
        vehicles: current.vehicles.map((item) => item.vehicleId === vehicle.vehicleId
          ? {
              ...item,
              overrideThreshold: result.overrideThreshold,
              overrideThresholdPeriod: result.overrideThresholdPeriod,
              effectiveThreshold: result.overrideThreshold,
              effectiveThresholdPeriod: result.overrideThresholdPeriod,
              thresholdSource: 'VEHICLE_OVERRIDE',
              updatedAt: result.updatedAt,
            }
          : item),
      } : current);
      setVehicleDrafts((current) => ({ ...current, [vehicle.vehicleId]: String(result.overrideThreshold) }));
      setVehiclePeriodDrafts((current) => ({ ...current, [vehicle.vehicleId]: result.overrideThresholdPeriod }));
      setNotice(`${vehicle.plateNumber} override saved.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : `Unable to save the ${vehicle.plateNumber} override.`);
    } finally {
      setSavingVehicleId(null);
    }
  };

  const applyFleetDefault = async (vehicle: MaintenanceCostThresholdVehicle) => {
    if (!isAdmin) return;
    setSavingVehicleId(vehicle.vehicleId);
    setError('');
    setNotice('');
    try {
      await clearVehicleMaintenanceCostThreshold(vehicle.vehicleId);
      setThresholdSettings((current) => current ? {
        ...current,
        vehicles: current.vehicles.map((item) => item.vehicleId === vehicle.vehicleId
          ? {
              ...item,
              overrideThreshold: null,
              overrideThresholdPeriod: null,
              effectiveThreshold: current.fleetThreshold,
              effectiveThresholdPeriod: current.fleetThresholdPeriod,
              thresholdSource: current.fleetThreshold == null ? 'UNCONFIGURED' : 'FLEET_DEFAULT',
              updatedAt: null,
            }
          : item),
      } : current);
      setVehicleDrafts((current) => ({ ...current, [vehicle.vehicleId]: '' }));
      setVehiclePeriodDrafts((current) => ({
        ...current,
        [vehicle.vehicleId]: thresholdSettings?.fleetThresholdPeriod ?? 'MONTHLY',
      }));
      setNotice(`${vehicle.plateNumber} now uses the fleet default.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : `Unable to restore the fleet default for ${vehicle.plateNumber}.`);
    } finally {
      setSavingVehicleId(null);
    }
  };

  const visibleVehicles = useMemo(() => {
    const query = vehicleSearch.trim().toLocaleLowerCase();
    return (thresholdSettings?.vehicles ?? []).filter((vehicle) => {
      const matchesQuery = !query || `${vehicle.plateNumber} ${vehicle.make ?? ''} ${vehicle.model}`.toLocaleLowerCase().includes(query);
      const hasOverride = vehicle.overrideThreshold != null;
      const matchesScope = vehicleScope === 'all' || (vehicleScope === 'overrides' ? hasOverride : !hasOverride);
      return matchesQuery && matchesScope;
    });
  }, [thresholdSettings?.vehicles, vehicleScope, vehicleSearch]);

  const settingsTabs: { id: SettingsTab; label: string }[] = [
    { id: 'fleet', label: 'Fleet thresholds' },
    { id: 'vehicles', label: 'Vehicle overrides' },
    ...(isAdmin ? [{ id: 'number-coding' as const, label: 'Number coding' }] : []),
  ];

  const selectAdjacentTab = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = settingsTabs.findIndex((tab) => tab.id === activeTab);
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? settingsTabs.length - 1
        : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + settingsTabs.length) % settingsTabs.length;
    const nextTab = settingsTabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`settings-tab-${nextTab.id}`)?.focus();
  };

  const vehicleColumns: DataTableColumn<MaintenanceCostThresholdVehicle>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      width: '28%',
      render: (vehicle) => <div className="min-w-0">
        <p className="font-semibold text-[var(--color-text-primary)]">{vehicle.plateNumber}</p>
        <p className="mt-0.5 truncate text-caption text-[var(--color-text-secondary)]">{[vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Model not recorded'}{vehicle.isActive ? '' : ' · Inactive'}</p>
      </div>,
    },
    {
      key: 'override',
      header: 'Vehicle override (PHP)',
      width: '25%',
      render: (vehicle) => isAdmin ? <div className="grid max-w-64 gap-2">
        <label>
          <span className="sr-only">Threshold override for {vehicle.plateNumber}</span>
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            max={MAX_THRESHOLD}
            step="0.01"
            value={vehicleDrafts[vehicle.vehicleId] ?? ''}
            onChange={(event) => {
              setVehicleDrafts((current) => ({ ...current, [vehicle.vehicleId]: event.target.value }));
              setError('');
              setNotice('');
            }}
            disabled={savingVehicleId === vehicle.vehicleId}
            placeholder="Inherit fleet default"
            className="min-h-11 w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body tabular-nums text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20 disabled:opacity-60"
          />
        </label>
        <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
          Override cadence
          <select
            aria-label={`Threshold override cadence for ${vehicle.plateNumber}`}
            value={vehiclePeriodDrafts[vehicle.vehicleId] ?? vehicle.effectiveThresholdPeriod}
            onChange={(event) => {
              setVehiclePeriodDrafts((current) => ({ ...current, [vehicle.vehicleId]: event.target.value as MaintenanceCostThresholdPeriod }));
              setError('');
              setNotice('');
            }}
            disabled={savingVehicleId === vehicle.vehicleId}
            className="min-h-11 rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
          >
            <option value="MONTHLY">Monthly</option>
            <option value="ANNUAL">Annual</option>
          </select>
        </label>
      </div> : <div className="text-body text-[var(--color-text-secondary)]">
        <p>{vehicle.overrideThreshold == null ? 'None' : formatPhp(vehicle.overrideThreshold)}</p>
        {vehicle.overrideThreshold != null && <p className="mt-0.5 text-caption">{vehicle.overrideThresholdPeriod === 'ANNUAL' ? 'Annual' : 'Monthly'}</p>}
      </div>,
    },
    {
      key: 'effective',
      header: 'Applied threshold',
      width: '22%',
      render: (vehicle) => <div>
        <p className="font-semibold tabular-nums text-[var(--color-text-primary)]">{formatPhp(vehicle.effectiveThreshold)}</p>
        <p className="mt-0.5 text-caption text-[var(--color-text-secondary)]">
          {vehicle.thresholdSource === 'VEHICLE_OVERRIDE' ? 'Vehicle override' : vehicle.thresholdSource === 'FLEET_DEFAULT' ? 'Fleet default' : 'No threshold set'}
          {vehicle.effectiveThreshold != null && ` · ${vehicle.effectiveThresholdPeriod === 'ANNUAL' ? 'Annual' : 'Monthly'}`}
        </p>
      </div>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '25%',
      align: 'right',
      render: (vehicle) => isAdmin ? <div className="flex min-w-48 flex-wrap justify-end gap-2">
        <Button
          type="button"
          size="sm"
          disabled={savingVehicleId === vehicle.vehicleId || thresholdDraftMatches(
            vehicleDrafts[vehicle.vehicleId],
            vehicle.overrideThreshold,
            vehiclePeriodDrafts[vehicle.vehicleId] ?? vehicle.effectiveThresholdPeriod,
            vehicle.overrideThresholdPeriod,
          )}
          loading={savingVehicleId === vehicle.vehicleId}
          onClick={() => void saveVehicleThreshold(vehicle)}
          aria-label={`Save threshold override for ${vehicle.plateNumber}`}
        >Save</Button>
        {vehicle.overrideThreshold != null && <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={savingVehicleId === vehicle.vehicleId}
          onClick={() => void applyFleetDefault(vehicle)}
          aria-label={`Use fleet default for ${vehicle.plateNumber}`}
        >Use fleet default</Button>}
      </div> : <span className="text-body text-[var(--color-text-secondary)]">Read only</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Settings2}
        title="Settings"
        subtitle="Manage fleet thresholds, vehicle overrides, and official number-coding dates."
      />

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--color-brand-danger)]/25 bg-[var(--color-brand-danger)]/5 px-4 py-3 text-body">
          <AlertCircle size={17} className="mt-0.5 shrink-0 text-[var(--color-brand-danger)]" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-[var(--color-brand-success)]/25 bg-[var(--color-brand-success)]/5 px-4 py-3 text-body">
          <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[var(--color-brand-success)]" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <nav className="-mb-2 overflow-x-auto border-b border-[var(--color-border)]" role="tablist" aria-label="Settings categories" aria-orientation="horizontal">
        <div className="flex min-w-max gap-6 sm:gap-8">
          {settingsTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              id={`settings-tab-${tab.id}`}
              role="tab"
              aria-controls={`settings-panel-${tab.id}`}
              aria-selected={activeTab === tab.id}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={selectAdjacentTab}
              className={`inline-flex min-h-12 items-center border-b-2 px-1 text-body font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)] ${activeTab === tab.id ? 'border-[var(--color-brand-primary)] text-[var(--color-brand-primary)]' : 'border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:text-[var(--color-text-primary)]'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      <section id="settings-panel-fleet" role="tabpanel" aria-labelledby="settings-tab-fleet" tabIndex={0} hidden={activeTab !== 'fleet'} className="space-y-6">
      {loading ? (
        <div role="status" className="flex min-h-40 items-center justify-center gap-2 text-body text-[var(--color-text-secondary)]">
          <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          Loading settings…
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-8 text-center text-body text-[var(--color-text-secondary)]">
          No configurable settings are available.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]">
          {entries.map((entry, index) => (
            <section
              key={entry.key}
              className={`grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(240px,320px)] lg:items-end ${
                index > 0 ? 'border-t border-[var(--color-divider)]' : ''
              }`}
            >
              <div>
                <h2 className="font-semibold text-[var(--color-text-primary)]">{entry.label}</h2>
                <p className="mt-1 max-w-2xl text-body text-[var(--color-text-secondary)]">{entry.description}</p>
                <p className="mt-2 text-caption text-[var(--color-text-secondary)]">
                  Effective value: <span className="font-semibold text-[var(--color-text-primary)]">{formatValue(entry)}</span>
                  {entry.updatedAt
                    ? ` · Updated ${new Date(entry.updatedAt).toLocaleString()}`
                    : ' · Using default or unset state'}
                </p>
              </div>

              {isAdmin && entry.editable ? (
                <form onSubmit={(event) => void save(event, entry)} className="flex items-end gap-2">
                  <label className="grid min-w-0 flex-1 gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                    {entry.unit === 'PHP' ? 'Amount (PHP)' : 'Percentage'}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={entry.constraints.min}
                      max={entry.constraints.max}
                      step="0.01"
                      value={drafts[entry.key] ?? ''}
                      onChange={(event) => {
                        setDrafts((current) => ({ ...current, [entry.key]: event.target.value }));
                        setError('');
                        setNotice('');
                      }}
                      disabled={savingKey === entry.key}
                      className="min-h-11 w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 py-2 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
                    />
                  </label>
                  {entry.key === 'maintenance_cost_threshold' && (
                    <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                      Cadence
                      <select
                        aria-label="Fleet maintenance cost threshold cadence"
                        value={fleetPeriodDraft}
                        onChange={(event) => {
                          setFleetPeriodDraft(event.target.value as MaintenanceCostThresholdPeriod);
                          setError('');
                          setNotice('');
                        }}
                        disabled={savingKey === entry.key}
                        className="min-h-11 rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
                      >
                        <option value="MONTHLY">Monthly</option>
                        <option value="ANNUAL">Annual</option>
                      </select>
                    </label>
                  )}
                  <Button
                    type="submit"
                    disabled={savingKey === entry.key}
                    icon={
                      savingKey === entry.key
                        ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                        : undefined
                    }
                    className="min-h-11"
                  >
                    {savingKey === entry.key ? 'Saving…' : 'Save'}
                  </Button>
                </form>
              ) : (
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2.5">
                  <span className="text-caption font-semibold text-[var(--color-text-secondary)]">Read only</span>
                  <p className="mt-0.5 font-semibold tabular-nums text-[var(--color-text-primary)]">{formatValue(entry)}</p>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      </section>

      <section id="settings-panel-vehicles" role="tabpanel" aria-labelledby="settings-tab-vehicles" tabIndex={0} hidden={activeTab !== 'vehicles'} className="space-y-6">
      {thresholdSettings ? (
        <section aria-labelledby="vehicle-threshold-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="vehicle-threshold-heading" className="text-subheading font-bold text-[var(--color-text-primary)]">Maintenance cost overrides by vehicle</h2>
              <p className="mt-1 max-w-3xl text-body text-[var(--color-text-secondary)]">The fleet threshold is the default. Add an override only when a vehicle needs a different high-cost threshold. Clearing an override restores the fleet default.</p>
              <p className="mt-2 text-caption text-[var(--color-text-secondary)]">{thresholdSettings.vehicles.filter((vehicle) => vehicle.overrideThreshold != null).length} overrides · {thresholdSettings.vehicles.length} vehicles</p>
            </div>
            <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
              <SearchInput
                aria-label="Search vehicles for cost threshold overrides"
                value={vehicleSearch}
                onChange={(event) => setVehicleSearch(event.target.value)}
                onClear={() => setVehicleSearch('')}
                placeholder="Search plate or model..."
              />
              <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                Show
                <select
                  aria-label="Filter vehicles by threshold override"
                  value={vehicleScope}
                  onChange={(event) => setVehicleScope(event.target.value as typeof vehicleScope)}
                  className="min-h-11 min-w-44 rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 text-body text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] focus:ring-2 focus:ring-[var(--color-brand-primary)]/20"
                >
                  <option value="all">All vehicles</option>
                  <option value="overrides">Overrides only</option>
                  <option value="inherited">No vehicle override</option>
                </select>
              </label>
            </div>
          </div>
          <DataTable
            columns={vehicleColumns}
            data={visibleVehicles}
            getRowKey={(vehicle) => vehicle.vehicleId}
            minWidth="940px"
            emptyMessage={thresholdSettings.vehicles.length === 0 ? 'No vehicles are available for threshold settings.' : 'No vehicles match this search and filter.'}
          />
        </section>
      ) : loading ? (
        <div role="status" className="flex min-h-40 items-center justify-center gap-2 text-body text-[var(--color-text-secondary)]">
          <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          Loading vehicle thresholds…
        </div>
      ) : (
        <p className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] px-4 py-8 text-center text-body text-[var(--color-text-secondary)]">Vehicle threshold settings are unavailable.</p>
      )}
      </section>

      {isAdmin && currentUser && (
        <section id="settings-panel-number-coding" role="tabpanel" aria-labelledby="settings-tab-number-coding" tabIndex={0} hidden={activeTab !== 'number-coding'}>
          <NumberCodingCalendarSection currentAdminId={currentUser.id} />
        </section>
      )}
    </div>
  );
}
