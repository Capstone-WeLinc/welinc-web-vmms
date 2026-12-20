import { describe, expect, it } from 'vitest';
import { displayedVehicleStatus, matchesVehicleStatus } from './vehicleTransitStatus';

const availableVehicle = {
  id: 'vehicle-1',
  isActive: true,
  status: 'AVAILABLE' as const,
};

describe('BMS In Transit vehicle display status', () => {
  it('shows and filters a BMS-listed available vehicle as In Transit', () => {
    const inTransit = new Set([availableVehicle.id]);

    expect(displayedVehicleStatus(availableVehicle, inTransit)).toBe('IN_TRANSIT');
    expect(matchesVehicleStatus(availableVehicle, 'IN_TRANSIT', inTransit)).toBe(true);
    expect(matchesVehicleStatus(availableVehicle, 'AVAILABLE', inTransit)).toBe(false);
  });

  it.each(['UNDER_REPAIR', 'UNDER_MAINTENANCE'] as const)(
    'keeps %s ahead of the BMS In Transit label and filter',
    (status) => {
      const vehicle = { ...availableVehicle, status };
      const inTransit = new Set([vehicle.id]);

      expect(displayedVehicleStatus(vehicle, inTransit)).toBe(status);
      expect(matchesVehicleStatus(vehicle, status, inTransit)).toBe(true);
      expect(matchesVehicleStatus(vehicle, 'IN_TRANSIT', inTransit)).toBe(false);
    },
  );
});
