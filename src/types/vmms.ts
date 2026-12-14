export type DashboardStat = {
  label: string;
  value: string;
  change: string;
  icon: string;
  color: string;
  bgColor: string;
};

export type ActivityItem = {
  action: string;
  vehicle: string;
  time: string;
  status: "completed" | "scheduled" | "in-progress" | "failed";
};

export type MaintenanceItem = {
  vehicle: string;
  task: string;
  due: string;
  priority: "high" | "medium" | "low";
};

export type UserStatus = "Active" | "Inactive" | "Suspended";

export type UserRecord = {
  id: string;
  name: string;
  email: string;
  contact?: string | null;
  profilePicture?: string | null;
  username?: string;
  role: "ADMIN" | "MECHANIC" | "OPERATIONS" | "CHIEF_MECHANIC";
  status: UserStatus;
  lastActive: string;
  updatedAt?: string;
  isLocked?: boolean;
  lockedAt?: string | null;
  systems?: string[];
  systemRoles?: { system: string; roles: string[] }[];
  suiteAdmin?: boolean;
};

export type UserRole = UserRecord["role"];

export type UserCreateInput = {
  name: string;
  email: string;
  username?: string;
  password?: string;
  role?: UserRole;
  isActive?: boolean;
};

export type GarageRecord = { id: string; name: string };
export type SystemRecord = { id: string; name: string };

export type VehicleRecord = {
  id: string;
  plateNumber: string;
  make: string | null;
  model: string;
  year: number | null;
  engineType: string | null;
  truckSizeCategory: string | null;
  dimensions: string | null;
  odometer: number;
  lastMaintenanceDate: string | null;
  garageId: string | null;
  garageName?: string | null;
  status: "AVAILABLE" | "IN_TRANSIT" | "UNDER_MAINTENANCE" | "UNDER_REPAIR";
  isActive: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type VehicleRecordInput = Omit<
  VehicleRecord,
  | "id"
  | "garageId"
  | "garageName"
  | "make"
  | "year"
  | "engineType"
  | "truckSizeCategory"
  | "lastMaintenanceDate"
  | "status"
  | "isActive"
  | "createdAt"
  | "updatedAt"
> & {
  garageId: string;
  make: string;
  year: number;
  engineType: string;
  truckSizeCategory: string;
};

export type GarageFullRecord = {
  id: string;
  name: string;
  address: string | null;
  isActive: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};
