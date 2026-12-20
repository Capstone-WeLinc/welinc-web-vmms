// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import RequestsReviews from "./RequestsReviews";
import {
  confirmVrmsOdometerReview,
  decideBmsOperationalHandoff,
  decideVrmsRetirementRequest,
  dismissVrmsOdometerReview,
  getBmsOperationalHandoffs,
  getMaintenanceSchedules,
  getPendingMaintenanceScheduleExtensions,
  getPendingVrmsOdometerReviews,
  getPendingVrmsRetirementRequests,
  getPendingVrmsVehicleRegisterRequests,
  getVehicleRecords,
  getWorkflowReviewHistory,
} from "../../lib/api/vmmsApi";
import { getMaintenanceCostingDashboard } from "../../lib/api/costingService";
import {
  bmsOperationalHandoffMocks,
  vrmsOdometerReviewMock,
  vrmsRegistrationRequestMock,
  vrmsRetirementRequestMock,
  vmmsVehicleRecordMocks,
} from "./requestsReviews.fixtures";

function RouteLocation() {
  const location = useLocation();
  return <output data-testid="route-location">{location.pathname}{location.search}</output>;
}

vi.mock("../Maintenance Scheduling/CreateSchedule", () => ({
  default: ({ isOpen, initialVehicleValue, editingTask }: { isOpen: boolean; initialVehicleValue?: string; editingTask?: { id: string } }) => isOpen
    ? <div role="dialog" aria-label="Maintenance schedule form" data-vehicle-id={initialVehicleValue} data-schedule-id={editingTask?.id} />
    : null,
}));

vi.mock("../../store/authStore", () => ({
  useAuthStore: (selector: (state: { currentUser: { id: string; role: string } }) => unknown) =>
    selector({ currentUser: { id: "operations-user", role: "OPERATIONS" } }),
}));

vi.mock("../../lib/api/vmmsApi", () => ({
  confirmVrmsOdometerReview: vi.fn(),
  decideBmsOperationalHandoff: vi.fn(),
  decideVrmsRetirementRequest: vi.fn(),
  dismissVrmsOdometerReview: vi.fn(),
  getBmsOperationalHandoffs: vi.fn(),
  getMaintenanceSchedules: vi.fn(),
  getPendingMaintenanceScheduleExtensions: vi.fn(),
  getPendingVrmsOdometerReviews: vi.fn(),
  getPendingVrmsRetirementRequests: vi.fn(),
  getPendingVrmsVehicleRegisterRequests: vi.fn(),
  getVehicleRecords: vi.fn(),
  getWorkflowReviewHistory: vi.fn(),
  reviewMaintenanceScheduleExtension: vi.fn(),
}));

vi.mock("../../lib/api/costingService", () => ({
  getMaintenanceCostingDashboard: vi.fn(),
}));

describe("Requests & reviews integration mocks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPendingVrmsVehicleRegisterRequests).mockResolvedValue([vrmsRegistrationRequestMock]);
    vi.mocked(getPendingVrmsRetirementRequests).mockResolvedValue({ items: [vrmsRetirementRequestMock], nextCursor: null });
    vi.mocked(getPendingVrmsOdometerReviews).mockResolvedValue({ items: [vrmsOdometerReviewMock], nextCursor: null });
    vi.mocked(getBmsOperationalHandoffs).mockResolvedValue(bmsOperationalHandoffMocks);
    vi.mocked(getMaintenanceSchedules).mockResolvedValue([]);
    vi.mocked(getVehicleRecords).mockResolvedValue(vmmsVehicleRecordMocks);
    vi.mocked(getWorkflowReviewHistory).mockResolvedValue([]);
    vi.mocked(getPendingMaintenanceScheduleExtensions).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(getMaintenanceCostingDashboard).mockResolvedValue({ trucks: [{ vehicleId: "vehicle-retire-001", effectiveThreshold: 50000, effectiveThresholdPeriod: "MONTHLY", thresholdSource: "FLEET_DEFAULT" }] } as never);
    vi.mocked(confirmVrmsOdometerReview).mockResolvedValue({} as never);
    vi.mocked(dismissVrmsOdometerReview).mockResolvedValue({} as never);
    vi.mocked(decideVrmsRetirementRequest).mockResolvedValue({} as never);
    vi.mocked(decideBmsOperationalHandoff).mockResolvedValue({} as never);
  });

  afterEach(() => cleanup());

  it("shows review history in its own tab and returns to the request queue", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Vehicle requests" })).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "Requests and review views" });
    expect(within(tabs).getByRole("button", { name: "Requests & reviews" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(tabs).getByRole("button", { name: "Review history" }).getAttribute("aria-pressed")).toBe("false");

    await user.click(within(tabs).getByRole("button", { name: "Review history" }));

    expect(await screen.findByRole("heading", { name: "Review history" })).toBeTruthy();
    expect(screen.getByText("No review history is available yet.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Vehicle requests" })).toBeNull();

    await user.click(within(tabs).getByRole("button", { name: "Requests & reviews" }));
    expect(await screen.findByRole("heading", { name: "Vehicle requests" })).toBeTruthy();
  });

  it("renders every pending VRMS request and BMS handoff fixture in the unified inbox", async () => {
    vi.mocked(getMaintenanceSchedules).mockResolvedValue([{
      id: "schedule-utilization-001",
      vehicleId: "MCK 4105",
      title: "Engine oil service",
      status: "UPCOMING",
      triggerType: "ODOMETER",
      dueOdometer: 25000,
      startingReferenceReadingKm: "24800",
      intervalKm: "10000",
    } as never]);
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Vehicle requests" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Odometer evidence" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Trip handoffs" })).toBeTruthy();
    expect(await screen.findByText("New truck registration")).toBeTruthy();
    expect(screen.getByText("Submitted make/model")).toBeTruthy();
    expect(screen.getByText(/Separate the description into the VMMMS Make and Model fields/)).toBeTruthy();
    expect(screen.getByText("VRMS retirement request")).toBeTruthy();
    expect(screen.getByText("High-cost estimate")).toBeTruthy();
    expect(screen.getByText(/exceeds the monthly threshold by.*37,500/)).toBeTruthy();
    expect(screen.getByText(`${String.fromCharCode(0x20b1)}87,500`)).toBeTruthy();
    expect(screen.getByText("VRMS service odometer")).toBeTruthy();
    expect(screen.getByText("Completed trip odometer")).toBeTruthy();
    expect(screen.getByText("Utilization summary")).toBeTruthy();
    expect(screen.getByText("Pre-trip inspection defect")).toBeTruthy();
    expect(screen.getByText(/Safety priority: Brakes marked critical/)).toBeTruthy();
    expect(screen.getByText(/Engine oil service.*about 5 days away/)).toBeTruthy();
    expect(screen.getByText(/Create VMMMS maintenance work for these findings/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create VMMMS maintenance schedule" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Register new truck/ }).getAttribute("href"))
      .toBe(`/vehicles?registerRequestId=${vrmsRegistrationRequestMock.requestId}`);

    const utilizationItem = screen.getByText("Utilization summary").closest("li");
    expect(utilizationItem).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByText("Distance reported")).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByText("680 km")).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByText("Period start")).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByText("Completed trips")).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByRole("button", { name: "Mark summary reviewed" })).toBeTruthy();
    expect(within(utilizationItem as HTMLElement).getByRole("button", { name: "Dismiss summary" })).toBeTruthy();
    const defectItem = screen.getByText("Pre-trip inspection defect").closest("li");
    expect(defectItem).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByRole("button", { name: "Create VMMMS maintenance schedule" })).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByRole("button", { name: "Mark report reviewed" })).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByRole("button", { name: "Dismiss report" })).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByText("Failed inspection items")).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByText("Brakes")).toBeTruthy();
    expect(within(defectItem as HTMLElement).getByText("CRITICAL")).toBeTruthy();
    const tripItem = screen.getByText("Completed trip odometer").closest("li");
    expect(tripItem).toBeTruthy();
    expect(within(tripItem as HTMLElement).getByText("Reported trip odometer")).toBeTruthy();
    expect(within(tripItem as HTMLElement).getByText("Current vehicle odometer")).toBeTruthy();
  });

  it("starts a VMMMS maintenance schedule from a pre-trip defect with the vehicle selected", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    const defectItem = await screen.findByText("Pre-trip inspection defect").then((node) => node.closest("li"));
    expect(defectItem).toBeTruthy();
    await user.click(within(defectItem as HTMLElement).getByRole("button", { name: "Create VMMMS maintenance schedule" }));

    const scheduleDialog = await screen.findByRole("dialog", { name: "Maintenance schedule form" });
    expect(scheduleDialog.getAttribute("data-vehicle-id")).toBe("vehicle-defect-001");
  });

  it("opens the recommended schedule for editing from a utilization review", async () => {
    const user = userEvent.setup();
    vi.mocked(getMaintenanceSchedules).mockResolvedValue([{
      id: "schedule-utilization-001",
      vehicleId: "MCK 4105",
      title: "Engine oil service",
      status: "UPCOMING",
      triggerType: "ODOMETER",
      dueOdometer: 25000,
      startingReferenceReadingKm: "24800",
      intervalKm: "10000",
    } as never]);
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    const utilizationItem = await screen.findByText("Utilization summary").then((node) => node.closest("li"));
    expect(utilizationItem).toBeTruthy();
    await user.click(within(utilizationItem as HTMLElement).getByRole("button", { name: "Adjust maintenance schedule" }));

    const scheduleDialog = await screen.findByRole("dialog", { name: "Maintenance schedule form" });
    expect(scheduleDialog.getAttribute("data-schedule-id")).toBe("schedule-utilization-001");
  });

  it("opens the specific vehicle from an odometer handoff", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><><RequestsReviews /><RouteLocation /></></MemoryRouter>);

    const tripItem = await screen.findByText("Completed trip odometer").then((node) => node.closest("li"));
    expect(tripItem).toBeTruthy();
    await user.click(within(tripItem as HTMLElement).getByRole("button", { name: "View MCK 4104 vehicle" }));

    expect(screen.getByTestId("route-location").textContent)
      .toBe("/vehicles?vehicle=vehicle-trip-001");
  });

  it("confirms a mocked VRMS odometer reading and records the VRMS request decision", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    const serviceReading = await screen.findByText("VRMS service odometer").then((node) => node.closest("li"));
    expect(serviceReading).toBeTruthy();
    await user.click(within(serviceReading as HTMLElement).getByRole("button", { name: "Apply reading" }));
    const decisionDialog = screen.getByRole("alertdialog");
    await user.click(within(decisionDialog).getByRole("button", { name: "Apply reading" }));

    expect(confirmVrmsOdometerReview).toHaveBeenCalledWith(vrmsOdometerReviewMock.id);
  });

  it("approves a mocked VRMS retirement request", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "Approve retirement" }));
    const decisionDialog = screen.getByRole("alertdialog");
    await user.click(within(decisionDialog).getByRole("button", { name: "Approve and send" }));

    expect(decideVrmsRetirementRequest).toHaveBeenCalledWith(vrmsRetirementRequestMock.requestId, "APPROVED", undefined);
  });

  it("identifies a retirement estimate at or below the configured high-cost threshold", async () => {
    vi.mocked(getMaintenanceCostingDashboard).mockResolvedValue({ trucks: [{ vehicleId: "vehicle-retire-001", effectiveThreshold: 100000, effectiveThresholdPeriod: "MONTHLY", thresholdSource: "FLEET_DEFAULT" }] } as never);
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    expect(await screen.findByText("Within high-cost threshold")).toBeTruthy();
    expect(screen.getByText(/below the monthly threshold/)).toBeTruthy();
  });

  it("submits a reasoned decision for a mocked BMS utilization handoff", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    const utilizationItem = await screen.findByText("Utilization summary").then((node) => node.closest("li"));
    expect(utilizationItem).toBeTruthy();
    await user.click(within(utilizationItem as HTMLElement).getByRole("button", { name: "Dismiss summary" }));
    const decisionDialog = await screen.findByRole("alertdialog");
    await user.type(within(decisionDialog).getByRole("textbox"), "Reviewed against the monthly utilization report.");
    await user.click(within(decisionDialog).getByRole("button", { name: "Dismiss summary" }));

    expect(decideBmsOperationalHandoff).toHaveBeenCalledWith(
      "bms-utilization-001",
      "DISMISSED",
      "Reviewed against the monthly utilization report.",
    );
  });

  it("reviews post-trip defects like pre-trip reports without clearing BMS readiness", async () => {
    const user = userEvent.setup();
    vi.mocked(getBmsOperationalHandoffs).mockResolvedValue([{
      id: "bms-posttrip-defect-001",
      eventId: "bms-event-posttrip-defect-001",
      handoffType: "POST_TRIP_DEFECT",
      vehicleId: "vehicle-defect-001",
      vehiclePlate: "MCK 4106",
      summaryId: null,
      revision: null,
      payload: {
        inspectionId: "post-inspection-001",
        tripId: "trip-001",
        checklistVersion: "bms-posttrip-v1",
        completedAt: "2026-12-16T09:00:00.000Z",
        failedItems: [{ itemCode: "BRAKE_OPERATION_WARNING", severity: "CRITICAL" }],
      },
      status: "PENDING",
      receivedAt: "2026-12-16T09:10:00.000Z",
    }]);
    render(<MemoryRouter><RequestsReviews /></MemoryRouter>);

    const item = await screen.findByText("Post-trip inspection defect").then((node) => node.closest("li"));
    expect(item).toBeTruthy();
    expect(within(item as HTMLElement).getByText("post-inspection-001")).toBeTruthy();
    expect(within(item as HTMLElement).getByText("trip-001")).toBeTruthy();
    expect(within(item as HTMLElement).getByText("bms-posttrip-v1")).toBeTruthy();
    expect(within(item as HTMLElement).getByText("12/16/2026, 5:00:00 PM")).toBeTruthy();
    expect(within(item as HTMLElement).getByText(/Safety priority: Brake Operation Warning marked critical/)).toBeTruthy();
    await user.click(within(item as HTMLElement).getByRole("button", { name: "Mark report reviewed" }));
    const decisionDialog = await screen.findByRole("alertdialog");
    expect(within(decisionDialog).getByText(/does not resolve the defect or clear BMS's dispatch hold/)).toBeTruthy();
    await user.type(within(decisionDialog).getByRole("textbox"), "Reviewed post-trip safety evidence.");
    await user.click(within(decisionDialog).getByRole("button", { name: "Mark reviewed" }));

    expect(decideBmsOperationalHandoff).toHaveBeenCalledWith(
      "bms-posttrip-defect-001",
      "CONFIRMED",
      "Reviewed post-trip safety evidence.",
    );
  });

});
