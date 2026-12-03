export type VehicleBranchRecord = {
  garageId: string | null;
  garageName?: string | null;
  plateNumber: string;
  isActive: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type VehicleSortMode =
  | "RECENT"
  | "BRANCH_ASC"
  | "BRANCH_DESC";

export function filterAndSortVehiclesByBranch<T extends VehicleBranchRecord>(
  vehicles: T[],
  garageId: string,
  sortMode: VehicleSortMode,
): T[] {
  const filtered = vehicles.filter((vehicle) => {
    if (garageId === "all") return true;
    return vehicle.garageId === garageId;
  });

  return [...filtered].sort((left, right) => {
    if (left.isActive !== right.isActive) return left.isActive ? -1 : 1;

    const branchOrder = (left.garageName ?? "Unassigned").localeCompare(
      right.garageName ?? "Unassigned",
    );
    if (left.isActive && sortMode !== "RECENT" && branchOrder !== 0) {
      return branchOrder * (sortMode === "BRANCH_ASC" ? 1 : -1);
    }

    const leftUpdatedAt = Date.parse(left.updatedAt ?? left.createdAt ?? "");
    const rightUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt ?? "");
    const leftTime = Number.isNaN(leftUpdatedAt) ? Number.NEGATIVE_INFINITY : leftUpdatedAt;
    const rightTime = Number.isNaN(rightUpdatedAt) ? Number.NEGATIVE_INFINITY : rightUpdatedAt;
    if (leftTime !== rightTime) return rightTime - leftTime;
    if (!left.isActive && sortMode !== "RECENT" && branchOrder !== 0) {
      return branchOrder * (sortMode === "BRANCH_ASC" ? 1 : -1);
    }
    return left.plateNumber.localeCompare(right.plateNumber);
  });
}
