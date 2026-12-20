// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Settings from './Settings';
import { getMaintenanceCostThresholdSettings } from '../../lib/api/costingService';
import { getSettingsCatalog } from '../../lib/api/settingsService';

vi.mock('../../store/authStore', () => ({
  useAuthStore: (selector: (state: { currentUser: { id: string; role: string } }) => unknown) => selector({
    currentUser: { id: 'admin-1', role: 'ADMIN' },
  }),
}));

vi.mock('../../lib/api/costingService', () => ({
  clearVehicleMaintenanceCostThreshold: vi.fn(),
  getMaintenanceCostThresholdSettings: vi.fn(),
  setVehicleMaintenanceCostThreshold: vi.fn(),
  updateMaintenanceCostThreshold: vi.fn(),
}));

vi.mock('../../lib/api/settingsService', () => ({
  getSettingsCatalog: vi.fn(),
  updateSettingsCatalog: vi.fn(),
}));

vi.mock('./NumberCodingCalendarSection', () => ({
  default: () => <div>Number coding calendar content</div>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Settings tabs', () => {
  it('shows one category at a time and supports arrow-key navigation', async () => {
    vi.mocked(getSettingsCatalog).mockResolvedValue([{
      key: 'fuel_anomaly_threshold_percent',
      label: 'Fuel anomaly threshold',
      description: 'Flag fuel differences over this percentage.',
      unit: 'percent',
      valueType: 'decimal',
      defaultValue: 15,
      currentValue: 20,
      effectiveValue: 20,
      updatedAt: null,
      constraints: { min: 1, max: 99, maxDecimalPlaces: 2 },
      editable: true,
    }]);
    vi.mocked(getMaintenanceCostThresholdSettings).mockResolvedValue({
      fleetThreshold: 1000,
      fleetThresholdPeriod: 'MONTHLY',
      fleetUpdatedAt: null,
      vehicles: [],
    });

    render(<Settings />);
    await screen.findByText('Fuel anomaly threshold');

    const fleetTab = screen.getByRole('tab', { name: 'Fleet thresholds' });
    const vehicleTab = screen.getByRole('tab', { name: 'Vehicle overrides' });
    const codingTab = screen.getByRole('tab', { name: 'Number coding' });
    expect(fleetTab.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('settings-panel-fleet')?.hidden).toBe(false);
    expect(document.getElementById('settings-panel-vehicles')?.hidden).toBe(true);
    expect(document.getElementById('settings-panel-number-coding')?.hidden).toBe(true);

    fireEvent.keyDown(fleetTab, { key: 'ArrowRight' });
    await waitFor(() => expect(vehicleTab.getAttribute('aria-selected')).toBe('true'));
    expect(document.activeElement).toBe(vehicleTab);

    fireEvent.keyDown(vehicleTab, { key: 'ArrowRight' });
    await waitFor(() => expect(codingTab.getAttribute('aria-selected')).toBe('true'));
    expect(document.getElementById('settings-panel-number-coding')?.hidden).toBe(false);
  });
});
