import type {
  BmsOperationalHandoff,
  PendingVrmsOdometerReview,
  PendingVrmsRetirementRequest,
  PendingVrmsVehicleRegisterRequest,
} from "../../lib/api/vmmsApi";
import type { VehicleRecord } from "../../types/vmms";

export const vrmsRegistrationRequestMock: PendingVrmsVehicleRegisterRequest = {
  requestId: "vrms-register-001",
  plateNumber: "MCK 4101",
  model: "TATA 1613",
  garageId: "garage-north",
  note: "Additional truck requested for the North depot.",
  requestedByName: "Mila Santos",
  occurredAt: "2026-12-16T02:00:00.000Z",
  createdAt: "2026-12-16T02:00:00.000Z",
  vehicleId: null,
};

export const vrmsRetirementRequestMock: PendingVrmsRetirementRequest = {
  requestId: "vrms-retirement-001",
  vmmsVehicleId: "vehicle-retire-001",
  vehiclePlate: "MCK 4102",
  repairTicketId: "repair-ticket-001",
  repairTicketNumber: "VR-2026-0134",
  reason: "The repair cost exceeds the vehicle replacement threshold.",
  estimatedRepairCost: 87500,
  occurredAt: "2026-12-15T08:30:00.000Z",
};

export const vrmsOdometerReviewMock: PendingVrmsOdometerReview = {
  id: "vrms-odometer-001",
  repairTicketId: "repair-ticket-002",
  repairTicketNumber: "VR-2026-0135",
  outsideShopName: "Northside Fleet Repair",
  vehicleId: "vehicle-odometer-001",
  plateNumber: "MCK 4103",
  currentOdometer: 14500,
  isActive: true,
  serviceOdometerReading: 15200,
  occurredAt: "2026-12-14T10:15:00.000Z",
};

export const bmsTripOdometerHandoffMock: BmsOperationalHandoff = {
  id: "bms-trip-001",
  eventId: "bms-event-trip-001",
  handoffType: "TRIP_ODOMETER",
  vehicleId: "vehicle-trip-001",
  vehiclePlate: "MCK 4104",
  summaryId: null,
  revision: null,
  payload: { tripId: "TRIP-2026-0081", odometerKm: 18750 },
  status: "PENDING",
  receivedAt: "2026-12-16T09:00:00.000Z",
};

export const bmsUtilizationSummaryHandoffMock: BmsOperationalHandoff = {
  id: "bms-utilization-001",
  eventId: "bms-event-utilization-001",
  handoffType: "UTILIZATION_SUMMARY",
  vehicleId: "vehicle-utilization-001",
  vehiclePlate: "MCK 4105",
  summaryId: "summary-2026-12-001",
  revision: 1,
  payload: {
    periodStart: "2026-12-01",
    periodEnd: "2026-12-15",
    totalDistanceKm: 680,
    completedTripCount: 12,
  },
  status: "PENDING",
  receivedAt: "2026-12-16T09:05:00.000Z",
};

export const bmsPreTripDefectHandoffMock: BmsOperationalHandoff = {
  id: "bms-pretrip-defect-001",
  eventId: "bms-event-pretrip-defect-001",
  handoffType: "PRE_TRIP_DEFECT",
  vehicleId: "vehicle-defect-001",
  vehiclePlate: "MCK 4106",
  summaryId: null,
  revision: null,
  payload: {
    failedItems: [
      { itemCode: "BRAKES", severity: "CRITICAL" },
      { itemCode: "HEADLIGHTS", severity: "MINOR" },
    ],
  },
  status: "PENDING",
  receivedAt: "2026-12-16T09:10:00.000Z",
};

export const bmsOperationalHandoffMocks: BmsOperationalHandoff[] = [
  bmsTripOdometerHandoffMock,
  bmsUtilizationSummaryHandoffMock,
  bmsPreTripDefectHandoffMock,
];
export const vmmsVehicleRecordMocks: VehicleRecord[] = [
  {
    id: "vehicle-trip-001",
    plateNumber: "MCK 4104",
    make: "Hino",
    model: "300 Series",
    year: 2023,
    engineType: "Diesel",
    truckSizeCategory: "LIGHT",
    dimensions: null,
    odometer: 18000,
    lastMaintenanceDate: null,
    garageId: "garage-north",
    status: "AVAILABLE",
    isActive: true,
  },
  {
    id: "vehicle-utilization-001",
    plateNumber: "MCK 4105",
    make: "Isuzu",
    model: "N-Series",
    year: 2022,
    engineType: "Diesel",
    truckSizeCategory: "LIGHT",
    dimensions: null,
    odometer: 24800,
    lastMaintenanceDate: null,
    garageId: "garage-north",
    status: "AVAILABLE",
    isActive: true,
  },
];
