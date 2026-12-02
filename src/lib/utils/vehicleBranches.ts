export type VehicleBranchRecord = {
  garageId: string | null;
  garageName?: string | null;
  plateNumber: string;
};

export type VehicleSortMode =
  | "BRANCH_ASC"
  | "BRANCH_DESC"
  | "NONE";

export function filterAndSortVehiclesByBranch<T extends VehicleBranchRecord>(
  vehicles: T[],
  garageId: string,
  sortMode: VehicleSortMode,
): T[] {
  const filtered = vehicles.filter((vehicle) => {
    if (garageId === "all") return true;
    return vehicle.garageId === garageId;
  });

  if (sortMode === "NONE") return filtered;

  return [...filtered].sort((left, right) => {
    const direction = sortMode === "BRANCH_ASC" ? 1 : -1;
    const branchOrder = (left.garageName ?? "Unassigned").localeCompare(
      right.garageName ?? "Unassigned",
    );
    if (branchOrder !== 0) return branchOrder * direction;
    return left.plateNumber.localeCompare(right.plateNumber);
  });
}
