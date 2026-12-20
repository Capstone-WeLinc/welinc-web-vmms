import type { VehicleRecord } from '../../types/vmms';

export type VehicleStatusFilterValue = VehicleRecord['status'] | 'INACTIVE';

export function displayedVehicleStatus(
  vehicle: Pick<VehicleRecord, 'id' | 'isActive' | 'status'>,
  inTransitVehicleIds: ReadonlySet<string>,
): VehicleRecord['status'] {
  if (vehicle.status === 'UNDER_REPAIR' || vehicle.status === 'UNDER_MAINTENANCE') {
    return vehicle.status;
  }
  return inTransitVehicleIds.has(vehicle.id) ? 'IN_TRANSIT' : vehicle.status;
}

export function matchesVehicleStatus(
  vehicle: Pick<VehicleRecord, 'id' | 'isActive' | 'status'>,
  selectedStatus: VehicleStatusFilterValue,
  inTransitVehicleIds: ReadonlySet<string>,
): boolean {
  if (selectedStatus === 'INACTIVE') return !vehicle.isActive;
  return vehicle.isActive && displayedVehicleStatus(vehicle, inTransitVehicleIds) === selectedStatus;
}
