// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as renderWithTestingLibrary, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import FuelManagement from './FuelManagement';
import type { FuelChangeRequest, FuelFillUp } from './types';
import {
  deleteFuelAnomalyAttachment,
  getFuelAnomalyAttachment,
  getFuelAnomalies,
  getFuelAnomalyThreshold,
  getFuelEntries,
  getFuelStations,
  referFuelAnomalyForRepair,
  recordFuelReportExport,
  uploadFuelAnomalyAttachment,
  voidFuelEntry,
} from '../../lib/api/fuelService';
import { getVehicles } from '../../lib/api/vmmsApi';
import { exportRowsAsXlsx } from '../../lib/utils/excelExport';
import { printRowsAsPdf } from '../../lib/utils/frontendExport';
import {
  formatFuelAnomalyDetectedAt,
  getFuelAnomalyAgeDays,
} from './fuelAnomalyTime';

const authMock = vi.hoisted(() => ({ role: 'ADMIN' }));

const render = (ui: Parameters<typeof renderWithTestingLibrary>[0]) =>
  renderWithTestingLibrary(ui, { wrapper: MemoryRouter });
const firstMenuItem = (name: string | RegExp) => screen.getAllByRole('menuitem', { name })[0];
const fuelTable = () => {
  const table = document.querySelector<HTMLTableElement>('#fuel-log-table table');
  if (!table) throw new Error('Fuel log table was not rendered.');
  return within(table);
};
const selectFuelPeriod = async (user: ReturnType<typeof userEvent.setup>, option: string) => {
  await user.click(screen.getByRole('button', { name: 'Fuel period' }));
  await user.click(screen.getByRole('button', { name: new RegExp(`^${option}$`) }));
};
const selectFuelMonth = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByLabelText('Fuel month'));
  const monthDialog = await screen.findByRole('dialog', { name: 'Choose month, November 2026' });
  await user.click(within(monthDialog).getByRole('button', { name: /^November$/ }));
};
const enterFuelMultiSelect = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
  await user.click(firstMenuItem('Select multiple'));
};

vi.mock('../../store/authStore', () => ({
  useAuthStore: (selector: (state: { currentUser: { id: string; email: string; role: string } }) => unknown) => selector({ currentUser: { id: 'admin-user', email: 'admin@example.test', role: authMock.role } }),
}));
vi.mock('../../lib/api/httpClient', () => ({ useBackend: true }));
vi.mock('../../lib/api/fuelService', () => ({
  getFuelEntries: vi.fn(),
  getFuelStations: vi.fn(),
  getFuelAnomalies: vi.fn(),
  getFuelAnomalyThreshold: vi.fn(),
  recordFuelReportExport: vi.fn(),
  acknowledgeFuelAnomaly: vi.fn(),
  createFuelEntry: vi.fn(),
  createFuelStation: vi.fn(),
  getFuelAnomalyAttachment: vi.fn(),
  deleteFuelAnomalyAttachment: vi.fn(),
  updateFuelAnomaly: vi.fn(),
  updateFuelAnomalyThreshold: vi.fn(),
  uploadFuelAnomalyAttachment: vi.fn(),
  referFuelAnomalyForRepair: vi.fn(),
  voidFuelEntry: vi.fn(),
}));
vi.mock('../../lib/api/vmmsApi', () => ({
  getVehicles: vi.fn(),
  retryWorkOrderRepairReferral: vi.fn(),
}));
vi.mock('../../lib/utils/excelExport', () => ({ exportRowsAsXlsx: vi.fn() }));
vi.mock('../../lib/utils/frontendExport', () => ({
  exportRowsToCsv: vi.fn(),
  printRowsAsPdf: vi.fn((_title, _headers, _rows, _onAfterPrint, beforePrint) => {
    if (beforePrint) void beforePrint();
    return true;
  }),
}));

const fillUps: FuelFillUp[] = [
  { id: 'fill-1', vehicleId: 'truck-a', vehicleName: 'NDG 5821', vehicleModel: 'Truck A', date: '2026-11-10', liters: 100, pricePerLiter: 60, totalCost: 6000, odometer: 1000, station: 'Petron', filledBy: 'Driver A', efficiency: 10, trend: 'normal', isFullTank: true, isVoided: false },
  { id: 'fill-2', vehicleId: 'truck-a', vehicleName: 'NDG 5821', vehicleModel: 'Truck A', date: '2026-11-10', liters: 30, pricePerLiter: 60, totalCost: 1800, odometer: 1200, station: 'Shell', filledBy: 'Driver A', efficiency: null, trend: 'normal', isFullTank: false, isVoided: false },
  { id: 'fill-3', vehicleId: 'truck-b', vehicleName: 'CAK 9043', vehicleModel: 'Truck B', date: '2026-11-11', liters: 80, pricePerLiter: 62.5, totalCost: 5000, odometer: 2000, station: 'Petron', filledBy: 'Driver B', efficiency: 5, trend: 'below', isFullTank: true, isVoided: false },
  { id: 'fill-voided', vehicleId: 'truck-a', vehicleName: 'NDG 5821', vehicleModel: 'Truck A', date: '2026-11-10', liters: 500, pricePerLiter: 60, totalCost: 30000, odometer: 1100, station: 'Petron', filledBy: 'Driver A', efficiency: 1, trend: 'below', isFullTank: true, isVoided: true, voidReason: 'Duplicate entry' },
];
let currentFillUps: FuelFillUp[] = [];

function requestVoidMock(id: string, reason = 'test reason'): FuelChangeRequest {
  const entry = currentFillUps.find((item) => item.id === id);
  const request: FuelChangeRequest = {
    id: `request-${id}`,
    kind: 'VOID',
    actorId: authMock.role === 'ADMIN' ? 'admin-user' : 'operations-user',
    actorEmail: 'operations@example.test',
    actorRole: authMock.role as 'ADMIN' | 'OPERATIONS',
    reason,
    reviewStatus: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  if (entry) entry.changeRequests = [...(entry.changeRequests ?? []), request];
  return request;
}

const kpiValue = (label: string) => {
  const labelNode = screen.getAllByText(label, { exact: true })[0];
  return labelNode.closest('article, button')?.querySelector('.text-stat')?.textContent ?? '';
};
const visibleText = (text: string) => fuelTable().queryAllByText(text);

describe('Fuel Management period and log filters', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-15T12:00:00.000Z'));
    vi.clearAllMocks();
    authMock.role = 'ADMIN';
    currentFillUps = fillUps.map((item) => ({ ...item }));
    vi.mocked(getFuelEntries).mockImplementation(async (from, to) => currentFillUps.filter((item) => Boolean(from && to && item.date >= from && item.date <= to)));
    vi.mocked(getFuelStations).mockResolvedValue([{ id: 'petron', name: 'Petron' }, { id: 'shell', name: 'Shell' }]);
    vi.mocked(getFuelAnomalies).mockResolvedValue([]);
    vi.mocked(getFuelAnomalyThreshold).mockResolvedValue({ thresholdPercent: 20, updatedAt: null, updatedByEmail: null });
    vi.mocked(getVehicles).mockResolvedValue([]);
    vi.mocked(recordFuelReportExport).mockResolvedValue(undefined);
    vi.mocked(voidFuelEntry).mockImplementation(async (id, reason) => requestVoidMock(id, reason));
    vi.mocked(exportRowsAsXlsx).mockReset();
    vi.mocked(printRowsAsPdf).mockClear();
  });

  it('calculates anomaly age using elapsed 24-hour periods across Manila midnight', () => {
    const detectedAt = Date.parse('2026-11-01T15:59:59.999Z');
    const dayMs = 24 * 60 * 60 * 1000;

    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + dayMs - 1)).toBe(0);
    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + dayMs)).toBe(1);
    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + 3 * dayMs - 1)).toBe(2);
    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + 3 * dayMs)).toBe(3);
    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + 7 * dayMs - 1)).toBe(6);
    expect(getFuelAnomalyAgeDays(new Date(detectedAt).toISOString(), detectedAt + 7 * dayMs)).toBe(7);
  });

  it('shows first-detected time and elapsed age for open anomalies', async () => {
    const createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    vi.mocked(getFuelAnomalies).mockResolvedValue([
      {
        id: 'anomaly-aged',
        vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
        efficiency: 5,
        rollingAverage: 10,
        status: 'OPEN',
        severity: 'WARNING',
        note: null,
        acknowledgedAt: null,
        createdAt,
        fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
      },
    ]);
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));

    expect(screen.getByText(formatFuelAnomalyDetectedAt(createdAt))).toBeTruthy();
    expect(screen.getByText('1 day')).toBeTruthy();
  });

  it('keeps KPIs and fuel log exports aligned when log filters change after a period is applied', async () => {
    const user = userEvent.setup();
    render(<FuelManagement />);

    await waitFor(() => expect(getFuelEntries).toHaveBeenCalled());
    await selectFuelPeriod(user, 'Monthly');
    await user.click(screen.getByLabelText('Fuel month'));
    const monthDialog = await screen.findByRole('dialog', { name: 'Choose month, November 2026' });
    await user.click(within(monthDialog).getByRole('button', { name: /^November$/ }));
    await waitFor(() => expect(getFuelEntries).toHaveBeenCalledWith('2026-11-01', '2026-11-30'));
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Vehicle'), 'truck-a');
    await user.click(screen.getByLabelText('Date'));
    const dateDialog = await screen.findByRole('dialog', { name: 'Choose date, November 2026' });
    await user.click(within(dateDialog).getByRole('button', { name: /^10$/ }));
    await user.type(screen.getByLabelText('Station'), 'Petron');
    await waitFor(() => {
      expect(kpiValue('Total Fill-ups')).toBe('1');
      expect(kpiValue('Total Liters')).toBe('100L');
      expect(kpiValue('Total Fuel Cost')).toContain('6,000');
    });

    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'Excel' }));
    await waitFor(() => expect(recordFuelReportExport).toHaveBeenCalledWith({
      format: 'excel',
      from: '2026-11-01',
      to: '2026-11-30',
      view: 'FUEL_LOG',
      filters: {
        periodPreset: 'MONTHLY',
        vehicleId: 'truck-a',
        entryDate: '2026-11-10',
        searchApplied: false,
        stationFilterApplied: true,
      },
    }));
    expect(exportRowsAsXlsx).toHaveBeenCalledTimes(1);
    const exportedTable = vi.mocked(exportRowsAsXlsx).mock.calls[0][2];
    expect(exportedTable).toHaveLength(2);
    expect(exportedTable[1]).toEqual(expect.arrayContaining(['NDG 5821', '2026-11-10', 'Petron']));
    expect(exportedTable[1]).not.toEqual(expect.arrayContaining(['CAK 9043', 'Shell']));

    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'PDF' }));
    await waitFor(() => expect(recordFuelReportExport).toHaveBeenCalledWith({
      format: 'pdf',
      from: '2026-11-01',
      to: '2026-11-30',
      view: 'FUEL_LOG',
      filters: {
        periodPreset: 'MONTHLY',
        vehicleId: 'truck-a',
        entryDate: '2026-11-10',
        searchApplied: false,
        stationFilterApplied: true,
      },
    }));
    expect(printRowsAsPdf).toHaveBeenCalledTimes(1);
    const [pdfTitle, pdfHeaders, pdfRows] = vi.mocked(printRowsAsPdf).mock.calls[0];
    expect(pdfTitle).toBe('Fuel Log');
    expect(pdfHeaders).toContain('Date');
    expect(pdfRows).toHaveLength(1);
    expect(pdfRows[0]).toEqual(expect.arrayContaining(['NDG 5821', '2026-11-10', 'Petron']));
    expect(pdfRows[0]).not.toEqual(expect.arrayContaining(['CAK 9043', 'Shell']));

    await user.click(screen.getByRole('button', { name: 'Efficiency Trends' }));
    expect(visibleText('NDG 5821').length).toBeGreaterThan(0);
    expect(visibleText('CAK 9043')).toHaveLength(0);
    expect(visibleText('10.0 km/L').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Fuel Log' }));
    await user.click(screen.getByRole('button', { name: /Clear all active filters/ }));
    await waitFor(() => {
      expect(kpiValue('Total Fill-ups')).toBe('3');
      expect(kpiValue('Total Liters')).toBe('210L');
    });
  });

  it('submits a void request and keeps the fill-up active until Admin approval', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await selectFuelPeriod(user, 'Monthly');
    await selectFuelMonth(user);
    await waitFor(() => expect(getFuelEntries).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'));

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Vehicle'), 'truck-a');
    await user.type(screen.getByLabelText('Date'), '2026-11-10');
    await waitFor(() => {
      expect(kpiValue('Total Fill-ups')).toBe('2');
      expect(kpiValue('Total Liters')).toBe('130L');
    });

    await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
    await user.click(firstMenuItem(/^Request void$/));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Duplicate fill-up');
    await user.click(screen.getByRole('button', { name: 'Request void for 1 fill-up' }));

    await waitFor(() => expect(voidFuelEntry).toHaveBeenCalledWith('fill-1', 'Duplicate fill-up'));
    expect(kpiValue('Total Fill-ups')).toBe('2');
    expect(kpiValue('Total Liters')).toBe('130L');
    expect(fuelTable().getByText('VOID REQUEST')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'PDF' }));
    await waitFor(() => expect(printRowsAsPdf).toHaveBeenCalledTimes(1));
    expect(vi.mocked(printRowsAsPdf).mock.calls[0][2]).toHaveLength(2);
    expect(vi.mocked(printRowsAsPdf).mock.calls[0][2].flat()).toEqual(expect.arrayContaining(['NDG 5821', '2026-11-10', 30, 'Shell', 100, 6000, 'Petron']));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'Excel' }));
    await waitFor(() => expect(exportRowsAsXlsx).toHaveBeenCalledTimes(1));
    expect(vi.mocked(exportRowsAsXlsx).mock.calls[0][2]).toHaveLength(3);
    expect(vi.mocked(exportRowsAsXlsx).mock.calls[0][2].flat()).toEqual(expect.arrayContaining(['NDG 5821', '2026-11-10', 30, 'Shell', 100, 6000, 'Petron']));

  });

  it('keeps the fill-up active and reports the failure when a void request is rejected', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    vi.mocked(voidFuelEntry).mockRejectedValueOnce(new Error('Void service unavailable.'));
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await selectFuelPeriod(user, 'Monthly');
    await selectFuelMonth(user);
    await waitFor(() => expect(getFuelEntries).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'));

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Vehicle'), 'truck-a');
    await user.type(screen.getByLabelText('Date'), '2026-11-10');
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('2'));
    const fuelEntryRequestCount = vi.mocked(getFuelEntries).mock.calls.length;

    await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
    await user.click(firstMenuItem(/^Request void$/));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Duplicate fill-up');
    await user.click(screen.getByRole('button', { name: 'Request void for 1 fill-up' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Void service unavailable.'));
    expect(voidFuelEntry).toHaveBeenCalledWith('fill-1', 'Duplicate fill-up');
    expect(vi.mocked(getFuelEntries).mock.calls).toHaveLength(fuelEntryRequestCount);
    expect(kpiValue('Total Fill-ups')).toBe('2');
    expect(kpiValue('Total Liters')).toBe('130L');
    expect(kpiValue('Total Fuel Cost')).toContain('7,800');
  });

  it('blocks void confirmation without a reason and does not call the API', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
    await user.click(firstMenuItem(/^Request void$/));

    const confirmButton = screen.getByRole('button', { name: 'Request void for 1 fill-up' }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);
    await user.click(confirmButton);

    expect(voidFuelEntry).not.toHaveBeenCalled();
    expect(kpiValue('Total Fill-ups')).toBe('3');
    expect((screen.getByLabelText('Void reason (required)') as HTMLTextAreaElement).value).toBe('');
  });

  it('bulk voids selected fill-ups with one reason and refreshes reports and exports', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await selectFuelPeriod(user, 'Monthly');
    await selectFuelMonth(user);
    await waitFor(() => expect(getFuelEntries).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'));

    await enterFuelMultiSelect(user);
    await user.click(fuelTable().getAllByRole('checkbox')[2]);
    await user.click(screen.getByRole('button', { name: 'Request void for selected' }));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Duplicate batch entry');
    await user.click(screen.getByRole('button', { name: 'Request void for 2 fill-ups' }));

    await waitFor(() => expect(voidFuelEntry).toHaveBeenCalledTimes(2));
    expect(voidFuelEntry).toHaveBeenNthCalledWith(1, 'fill-1', 'Duplicate batch entry');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(2, 'fill-2', 'Duplicate batch entry');
    await waitFor(() => {
      expect(kpiValue('Total Fill-ups')).toBe('3');
      expect(kpiValue('Total Liters')).toBe('210L');
      expect(kpiValue('Total Fuel Cost')).toContain('12,800');
    });
    expect(fuelTable().getAllByText('VOID REQUEST')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'Excel' }));
    await waitFor(() => expect(exportRowsAsXlsx).toHaveBeenCalledTimes(1));
    expect(vi.mocked(exportRowsAsXlsx).mock.calls[0][2]).toHaveLength(4);
    expect(vi.mocked(exportRowsAsXlsx).mock.calls[0][2].slice(1)).toEqual(expect.arrayContaining([
      expect.arrayContaining(['CAK 9043', '2026-11-11', 80, 'Petron']),
    ]));
  });

  it('preserves a successful first void request when the next bulk request fails', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    vi.mocked(voidFuelEntry).mockImplementationOnce(async (id, reason) => requestVoidMock(id, reason))
      .mockRejectedValueOnce(new Error('Void service unavailable for fill-2.'));
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await selectFuelPeriod(user, 'Monthly');
    await selectFuelMonth(user);
    await waitFor(() => expect(getFuelEntries).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'));

    await enterFuelMultiSelect(user);
    await user.click(fuelTable().getAllByRole('checkbox')[2]);
    await user.click(screen.getByRole('button', { name: 'Request void for selected' }));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Duplicate batch entry');
    await user.click(screen.getByRole('button', { name: 'Request void for 2 fill-ups' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Void service unavailable for fill-2.'));
    expect(voidFuelEntry).toHaveBeenNthCalledWith(1, 'fill-1', 'Duplicate batch entry');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(2, 'fill-2', 'Duplicate batch entry');
    await waitFor(() => {
      expect(kpiValue('Total Fill-ups')).toBe('3');
      expect(kpiValue('Total Liters')).toBe('210L');
      expect(kpiValue('Total Fuel Cost')).toContain('12,800');
    });
    await user.click(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);
    expect(screen.queryByRole('heading', { name: 'Request void for fuel fill-up' })).toBeNull();
    expect(kpiValue('Total Fill-ups')).toBe('3');
    expect(kpiValue('Total Liters')).toBe('210L');
    expect(fuelTable().getAllByText('VOID REQUEST')).toHaveLength(1);
    const shellRow = fuelTable().getByText('Shell').closest('tr');
    expect(shellRow?.textContent).not.toContain('VOID');
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(screen.getByRole('menuitem', { name: 'Excel' }));
    await waitFor(() => expect(exportRowsAsXlsx).toHaveBeenCalledTimes(1));
    const remainingRows = vi.mocked(exportRowsAsXlsx).mock.calls[0][2];
    expect(remainingRows).toHaveLength(4);
    expect(remainingRows.slice(1)).toEqual(expect.arrayContaining([
      expect.arrayContaining(['NDG 5821', '2026-11-10', 30, 'Shell']),
      expect.arrayContaining(['CAK 9043', '2026-11-11', 80, 'Petron']),
    ]));
    expect(remainingRows.flat()).toContain(100);
    expect(remainingRows.flat()).toContain(6000);
  });

  it('keeps a pending void request from being selected again after a partial bulk request failure', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    vi.mocked(voidFuelEntry)
      .mockImplementationOnce(async (id, reason) => requestVoidMock(id, reason))
      .mockRejectedValueOnce(new Error('Temporary failure on the second entry.'));
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await selectFuelPeriod(user, 'Monthly');
    await selectFuelMonth(user);
    await waitFor(() => expect(getFuelEntries).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'));

    await enterFuelMultiSelect(user);
    await user.click(fuelTable().getAllByRole('checkbox')[2]);
    await user.click(screen.getByRole('button', { name: 'Request void for selected' }));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Duplicate batch entry');
    await user.click(screen.getByRole('button', { name: 'Request void for 2 fill-ups' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Temporary failure on the second entry.'));
    expect(voidFuelEntry).toHaveBeenCalledTimes(2);
    expect(kpiValue('Total Fill-ups')).toBe('3');
    expect(kpiValue('Total Liters')).toBe('210L');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(1, 'fill-1', 'Duplicate batch entry');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(2, 'fill-2', 'Duplicate batch entry');
  });

  it('cancels bulk-void confirmation without changing entries or calling the API', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    const requestCount = vi.mocked(getFuelEntries).mock.calls.length;
    await enterFuelMultiSelect(user);
    await user.click(fuelTable().getAllByRole('checkbox')[2]);
    await user.click(screen.getByRole('button', { name: 'Request void for selected' }));
    expect(screen.getByRole('heading', { name: 'Request void for fuel fill-up' })).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);

    expect(screen.queryByRole('heading', { name: 'Request void for fuel fill-up' })).toBeNull();
    expect(voidFuelEntry).not.toHaveBeenCalled();
    expect(vi.mocked(getFuelEntries).mock.calls).toHaveLength(requestCount);
    expect(kpiValue('Total Fill-ups')).toBe('3');
    expect(kpiValue('Total Liters')).toBe('210L');
    expect(screen.getByRole('button', { name: 'Request void for selected' })).toBeTruthy();
  });

  it('disables voided-row selection and excludes voided entries from select-all', async () => {
    const user = userEvent.setup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await enterFuelMultiSelect(user);
    const rowCheckboxes = fuelTable().getAllByRole('checkbox') as HTMLInputElement[];
    expect(rowCheckboxes).toHaveLength(5);
    expect(rowCheckboxes[4].disabled).toBe(true);
    expect(rowCheckboxes[4].checked).toBe(false);

    await user.click(rowCheckboxes[0]);
    expect(rowCheckboxes.slice(1, 4).every((checkbox) => checkbox.checked)).toBe(true);
    expect(rowCheckboxes[4].checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Request void for selected' }));
    expect(screen.getByText(/3 fuel fill-ups selected/)).toBeTruthy();
    await user.type(screen.getByLabelText('Void reason (required)'), 'Approved bulk cleanup');
    await user.click(screen.getByRole('button', { name: 'Request void for 3 fill-ups' }));

    await waitFor(() => expect(voidFuelEntry).toHaveBeenCalledTimes(3));
    expect(voidFuelEntry).toHaveBeenNthCalledWith(1, 'fill-1', 'Approved bulk cleanup');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(2, 'fill-2', 'Approved bulk cleanup');
    expect(voidFuelEntry).toHaveBeenNthCalledWith(3, 'fill-3', 'Approved bulk cleanup');
    expect(voidFuelEntry).not.toHaveBeenCalledWith('fill-voided', 'Approved bulk cleanup');
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    expect(fuelTable().getAllByText('VOID REQUEST')).toHaveLength(3);
  });

  it('allows Admin to request a void and hides review controls for their own request', async () => {
    const user = userEvent.setup();
    authMock.role = 'ADMIN';
    render(<FuelManagement />);

    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    expect(document.querySelectorAll('#fuel-log-table input[type="checkbox"]')).toHaveLength(0);
    await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
    expect(firstMenuItem(/^Request void$/)).toBeTruthy();
    await user.click(firstMenuItem(/^Request void$/));
    await user.type(screen.getByLabelText('Void reason (required)'), 'Admin initiated correction');
    await user.click(screen.getByRole('button', { name: 'Request void for 1 fill-up' }));
    await waitFor(() => expect(fuelTable().getByText('VOID REQUEST')).toBeTruthy());
    await user.click(screen.getAllByRole('button', { name: 'Open row actions' })[0]);
    expect(screen.queryAllByRole('menuitem', { name: 'Review void request' })).toHaveLength(0);
    expect(firstMenuItem('View')).toBeTruthy();
  });

  it('keeps Admin and Operations fuel controls within their outline permissions', async () => {
    const anomaly = {
      id: 'anomaly-critical',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'CRITICAL',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    authMock.role = 'ADMIN';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));

    expect(screen.queryByRole('button', { name: 'Save threshold' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Configure Fuel Stations$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log Fill-up' })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    expect(screen.getByRole('button', { name: 'Acknowledge' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /history/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();

    cleanup();
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    expect(screen.queryByRole('button', { name: 'Save threshold' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Configure Fuel Stations$/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log Fill-up' })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    expect(screen.getByRole('button', { name: 'Save note' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /history/i })).toBeNull();
    expect(screen.getByLabelText(/Attach fuel anomaly report.*max 5 files/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();

    vi.mocked(getFuelAnomalies).mockResolvedValue([{ ...anomaly, acknowledgedAt: '2026-11-10T00:00:00.000Z' }]);
    cleanup();
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull();
  });

  it('hides Save note for resolved fuel anomalies', async () => {
    vi.mocked(getFuelAnomalies).mockResolvedValue([{
      id: 'anomaly-resolved',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'RESOLVED',
      severity: 'ESCALATED',
      note: 'Fuel system was inspected and corrected.',
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    }]);
    authMock.role = 'OPERATIONS';
    renderWithTestingLibrary(<MemoryRouter initialEntries={['/fuel?view=anomaly-detection&status=RESOLVED']}><FuelManagement /></MemoryRouter>);

    expect(await screen.findByText('Fuel system was inspected and corrected.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save note' })).toBeNull();
  });

  it('limits Chief Mechanic to anomaly referrals and sends the selected anomaly to VRMS', async () => {
    const user = userEvent.setup();
    const anomaly = {
      id: 'anomaly-chief',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'CRITICAL',
      note: 'Unexpected consumption',
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    authMock.role = 'CHIEF_MECHANIC';
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    vi.mocked(referFuelAnomalyForRepair).mockResolvedValue({
      id: 'referral-1',
      created: true,
    });

    render(<FuelManagement />);

    expect(await screen.findByText('Fuel Anomaly Referrals')).toBeTruthy();
    expect(await screen.findByText(/NDG 5821/)).toBeTruthy();
    expect(screen.getByText('Unexpected consumption')).toBeTruthy();
    expect(screen.queryByText('Fuel Log')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log Fill-up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export report' })).toBeNull();
    expect(screen.queryByText(/Total Fuel Cost/)).toBeNull();
    expect(getFuelEntries).not.toHaveBeenCalled();
    expect(getFuelStations).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Refer for repair' }));
    await waitFor(() =>
      expect(referFuelAnomalyForRepair).toHaveBeenCalledWith('anomaly-chief'),
    );
    expect(getFuelAnomalies).toHaveBeenCalled();
  });

  it('shows the 10 MB upload limit and handles oversized report selections and server responses', async () => {
    const user = userEvent.setup();
    const anomaly = {
      id: 'anomaly-escalated',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    authMock.role = 'OPERATIONS';
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await user.click(screen.getByRole('button', { name: 'Anomaly Detection' }));

    const fileInput = screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)');
    const exactLimitFile = new File(['pdf'], 'maximum-size.pdf', { type: 'application/pdf' });
    Object.defineProperty(exactLimitFile, 'size', { value: 10 * 1024 * 1024 });
    vi.mocked(uploadFuelAnomalyAttachment).mockResolvedValueOnce({} as never);
    await user.upload(fileInput, exactLimitFile);

    await waitFor(() => expect(uploadFuelAnomalyAttachment).toHaveBeenCalledWith('anomaly-escalated', exactLimitFile));
    expect(screen.queryByRole('alert')).toBeNull();

    const oversizedFile = new File(['pdf'], 'too-large.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversizedFile, 'size', { value: 10 * 1024 * 1024 + 1 });
    await user.upload(fileInput, oversizedFile);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Fuel anomaly reports must be 10 MB or smaller.'));
    expect(uploadFuelAnomalyAttachment).toHaveBeenCalledTimes(1);

    vi.mocked(uploadFuelAnomalyAttachment).mockRejectedValueOnce(Object.assign(new Error('File too large'), { status: 413 }));
    const smallFile = new File(['pdf'], 'server-rejected.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, smallFile);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Fuel anomaly reports must be 10 MB or smaller.'));
    expect(uploadFuelAnomalyAttachment).toHaveBeenCalledTimes(2);
    expect(uploadFuelAnomalyAttachment).toHaveBeenLastCalledWith('anomaly-escalated', smallFile);
  });

  it('refreshes an anomaly after report upload and exposes the attachment for download', async () => {
    const user = userEvent.setup();
    const anomaly = {
      id: 'anomaly-report',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: 'Reviewing high fuel consumption.',
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    let attachments: Array<{ id: string; name: string; contentType: string; createdAt: string }> = [];
    vi.mocked(getFuelAnomalies).mockImplementation(async () => [{ ...anomaly, attachments }]);
    vi.mocked(uploadFuelAnomalyAttachment).mockImplementation(async (_anomalyId, file) => {
      attachments = [{ id: 'attachment-report', name: file.name, contentType: file.type, createdAt: '2026-11-13T00:00:00.000Z' }];
      return { ...anomaly, attachments };
    });
    vi.mocked(getFuelAnomalyAttachment).mockResolvedValue(new Blob(['report contents'], { type: 'application/pdf' }));
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    const anomalyLoadCount = vi.mocked(getFuelAnomalies).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Anomaly Detection' }));

    const file = new File(['report contents'], 'inspection-report.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)'), file);

    await waitFor(() => {
      expect(uploadFuelAnomalyAttachment).toHaveBeenCalledWith('anomaly-report', file);
      expect(vi.mocked(getFuelAnomalies).mock.calls.length).toBeGreaterThan(anomalyLoadCount);
      expect(screen.getByRole('button', { name: 'Download attachment inspection-report.pdf' })).toBeTruthy();
    });

    const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjectURL = vi.fn(() => 'blob:inspection-report');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await user.click(screen.getByRole('button', { name: 'Download attachment inspection-report.pdf' }));

    expect(getFuelAnomalyAttachment).toHaveBeenCalledWith('anomaly-report', 'attachment-report');
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:inspection-report');
    if (originalCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
    else delete (URL as Partial<typeof URL>).createObjectURL;
    if (originalRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
    else delete (URL as Partial<typeof URL>).revokeObjectURL;
    anchorClick.mockRestore();
  });

  it('keeps existing attachments visible and shows the server error when report upload fails', async () => {
    const user = userEvent.setup();
    const anomaly = {
      id: 'anomaly-failed-report',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: 'Reviewing high fuel consumption.',
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      attachments: [{ id: 'existing-report', name: 'existing-report.pdf', contentType: 'application/pdf', createdAt: '2026-11-02T00:00:00.000Z' }],
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    vi.mocked(uploadFuelAnomalyAttachment).mockRejectedValueOnce(new Error('Storage temporarily unavailable.'));
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await user.click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    expect(screen.getByRole('button', { name: 'Download attachment existing-report.pdf' })).toBeTruthy();
    const anomalyLoadCount = vi.mocked(getFuelAnomalies).mock.calls.length;

    const file = new File(['new report'], 'new-report.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)'), file);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Storage temporarily unavailable.'));
    expect(uploadFuelAnomalyAttachment).toHaveBeenCalledWith('anomaly-failed-report', file);
    expect(vi.mocked(getFuelAnomalies).mock.calls).toHaveLength(anomalyLoadCount);
    expect(screen.getByRole('button', { name: 'Download attachment existing-report.pdf' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'new-report.pdf' })).toBeNull();
  });

  it('confirms attachment deletion and refreshes the anomaly list', async () => {
    const user = userEvent.setup();
    const longName = 'fuel-anomaly-inspection-report-with-a-very-long-descriptive-file-name.pdf';
    const attachment = {
      id: 'attachment-to-delete',
      name: longName,
      contentType: 'application/pdf',
      createdAt: '2026-11-02T00:00:00.000Z',
    };
    let attachments = [attachment];
    const anomaly = {
      id: 'anomaly-delete-report',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    vi.mocked(getFuelAnomalies).mockImplementation(async () => [{ ...anomaly, attachments }]);
    vi.mocked(deleteFuelAnomalyAttachment).mockImplementation(async () => {
      attachments = [];
      return { deleted: true };
    });
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await user.click(screen.getByRole('button', { name: 'Anomaly Detection' }));

    const downloadButton = screen.getByRole('button', { name: `Download attachment ${longName}` });
    expect(screen.getByText(longName).className).toContain('truncate');
    expect(downloadButton.getAttribute('title')).toBe(longName);
    expect(screen.getByText('1 of 5 files · up to 10 MB each')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: `Delete attachment ${longName}` }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Delete fuel anomaly attachment?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Delete attachment' }));

    await waitFor(() => expect(deleteFuelAnomalyAttachment).toHaveBeenCalledWith('anomaly-delete-report', 'attachment-to-delete'));
    await waitFor(() => expect(screen.queryByRole('button', { name: `Download attachment ${longName}` })).toBeNull());
    expect(screen.getByText('Fuel anomaly attachment deleted.')).toBeTruthy();
  });

  it('blocks uploads when an anomaly already has five attachments', async () => {
    const attachments = Array.from({ length: 5 }, (_, index) => ({
      id: `attachment-${index + 1}`,
      name: `report-${index + 1}.pdf`,
      contentType: 'application/pdf',
      createdAt: '2026-11-02T00:00:00.000Z',
    }));
    vi.mocked(getFuelAnomalies).mockResolvedValue([{
      id: 'anomaly-full',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      attachments,
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    }]);
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));

    expect(screen.getByText('5 of 5 files · up to 10 MB each')).toBeTruthy();
    expect(screen.getByText('File limit reached')).toBeTruthy();
    expect(screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)')).toHaveProperty('disabled', true);
    expect(uploadFuelAnomalyAttachment).not.toHaveBeenCalled();
  });

  it('rejects unsupported report extensions and MIME types before calling the API', async () => {
    const anomaly = {
      id: 'anomaly-unsupported-report',
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      attachments: [{ id: 'existing-report', name: 'existing-report.pdf', contentType: 'application/pdf', createdAt: '2026-11-02T00:00:00.000Z' }],
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    const anomalyLoadCount = vi.mocked(getFuelAnomalies).mock.calls.length;
    const fileInput = screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)');
    const unsupportedExtension = new File(['unsupported report'], 'report.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    fireEvent.change(fileInput, { target: { files: [unsupportedExtension] } });

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Choose a PDF, JPG, or PNG report.'));
    expect(uploadFuelAnomalyAttachment).not.toHaveBeenCalled();

    const invalidMimeType = new File(['not a pdf'], 'report.pdf', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [invalidMimeType] } });

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Choose a PDF, JPG, or PNG report.'));
    expect(uploadFuelAnomalyAttachment).not.toHaveBeenCalled();
    expect(vi.mocked(getFuelAnomalies).mock.calls).toHaveLength(anomalyLoadCount);
    expect(screen.getByRole('button', { name: 'Download attachment existing-report.pdf' })).toBeTruthy();
  });

  it.each([
    ['report.pdf', 'application/pdf'],
    ['report.jpg', 'image/jpeg'],
    ['report.jpeg', 'image/jpeg'],
    ['report.png', 'image/png'],
  ])('allows valid report file %s through client validation', async (filename, mimeType) => {
    const user = userEvent.setup();
    const anomaly = {
      id: `anomaly-${filename}`,
      vehicle: { plateNumber: 'NDG 5821', model: 'Truck A' },
      efficiency: 5,
      rollingAverage: 10,
      status: 'OPEN',
      severity: 'ESCALATED',
      note: null,
      acknowledgedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      fillUp: { date: '2026-11-01', station: { name: 'Petron' } },
    };
    vi.mocked(getFuelAnomalies).mockResolvedValue([anomaly]);
    vi.mocked(uploadFuelAnomalyAttachment).mockResolvedValue({} as never);
    authMock.role = 'OPERATIONS';
    render(<FuelManagement />);
    await waitFor(() => expect(kpiValue('Total Fill-ups')).toBe('3'));
    await user.click(screen.getByRole('button', { name: 'Anomaly Detection' }));
    const file = new File(['valid report'], filename, { type: mimeType });

    await user.upload(screen.getByLabelText('Attach fuel anomaly report (PDF, JPG, or PNG, max 10 MB each, max 5 files)'), file);

    await waitFor(() => expect(uploadFuelAnomalyAttachment).toHaveBeenCalledWith(anomaly.id, file));
  });
});
