// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import RequestsReviews from "../RequestsReviews/RequestsReviews";

const authMock = vi.hoisted(() => ({ role: "OPERATIONS" }));
const apiMocks = vi.hoisted(() => ({
  getVehicleRecords: vi.fn(),
  getGarageRecords: vi.fn(),
  getPendingVrmsOdometerReviews: vi.fn(),
  getPendingVrmsRetirementRequests: vi.fn(),
  getPendingVrmsVehicleRegisterRequests: vi.fn(),
  getBmsOperationalHandoffs: vi.fn(),
  decideVrmsRetirementRequest: vi.fn(),
  confirmVrmsOdometerReview: vi.fn(),
  dismissVrmsOdometerReview: vi.fn(),
  updateVehicleOdometerRecord: vi.fn(),
}));

vi.mock("../../store/authStore", () => ({
  useAuthStore: (
    selector: (state: { currentUser: { role: string } }) => unknown,
  ) => selector({ currentUser: { role: authMock.role } }),
}));

vi.mock("../../lib/api/vmmsApi", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../lib/api/vmmsApi")>();
  return {
    ...actual,
    getVehicleRecords: apiMocks.getVehicleRecords,
    getGarageRecords: apiMocks.getGarageRecords,
    getPendingVrmsOdometerReviews: apiMocks.getPendingVrmsOdometerReviews,
    getPendingVrmsRetirementRequests: apiMocks.getPendingVrmsRetirementRequests,
    getPendingVrmsVehicleRegisterRequests: apiMocks.getPendingVrmsVehicleRegisterRequests,
    getBmsOperationalHandoffs: apiMocks.getBmsOperationalHandoffs,
    decideVrmsRetirementRequest: apiMocks.decideVrmsRetirementRequest,
    confirmVrmsOdometerReview: apiMocks.confirmVrmsOdometerReview,
    dismissVrmsOdometerReview: apiMocks.dismissVrmsOdometerReview,
    updateVehicleOdometerRecord: apiMocks.updateVehicleOdometerRecord,
  };
});

const pendingReview = {
  id: "c4b5a2e8-59c4-4c18-8bda-97e8df63f1c0",
  repairTicketId: "ee3d6c66-1d30-4c38-9f31-1d8e13b78816",
  repairTicketNumber: "VR-100",
  outsideShopName: "North Shop",
  vehicleId: "23d53ff4-919c-4420-a7d3-83d077c2b93a",
  plateNumber: "TGD 908",
  currentOdometer: 45000,
  isActive: true,
  serviceOdometerReading: 45678,
  occurredAt: "2026-11-27T00:00:00.000Z",
};

const pendingRetirementRequest = {
  requestId: "e35b02b2-0cec-43db-aee7-49b3617e8f91",
  vmmsVehicleId: "23d53ff4-919c-4420-a7d3-83d077c2b93a",
  vehiclePlate: "TGD 908",
  repairTicketId: "ee3d6c66-1d30-4c38-9f31-1d8e13b78816",
  repairTicketNumber: "VR-RET-100",
  reason: "Beyond economical repair",
  estimatedRepairCost: null,
  occurredAt: "2026-11-27T00:00:00.000Z",
};

const vehicle = {
  id: pendingReview.vehicleId,
  plateNumber: pendingReview.plateNumber,
  make: "Isuzu",
  model: "Elf",
  year: 2022,
  engineType: "Diesel",
  truckSizeCategory: "Light Duty",
  odometer: pendingReview.currentOdometer,
  lastMaintenanceDate: null,
  garageId: null,
  garageName: null,
  status: "AVAILABLE" as const,
  isActive: true,
};

describe("Requests and reviews VRMS queues", () => {
  afterEach(cleanup);

  const renderRequestsReviews = (queue: "odometer-evidence" | "vehicle-requests") =>
    render(
      <MemoryRouter initialEntries={[`/requests-reviews?queue=${queue}`]}>
        <RequestsReviews />
      </MemoryRouter>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    authMock.role = "OPERATIONS";
    apiMocks.getVehicleRecords.mockResolvedValue([vehicle]);
    apiMocks.getGarageRecords.mockResolvedValue([]);
    apiMocks.getPendingVrmsVehicleRegisterRequests.mockResolvedValue([]);
    apiMocks.getBmsOperationalHandoffs.mockResolvedValue([]);
    apiMocks.getPendingVrmsOdometerReviews
      .mockResolvedValueOnce({
        items: [pendingReview],
        nextCursor: null,
      })
      .mockResolvedValue({
        items: [],
        nextCursor: null,
      });
    apiMocks.getPendingVrmsRetirementRequests.mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    apiMocks.decideVrmsRetirementRequest.mockResolvedValue({
      requestId: pendingRetirementRequest.requestId,
      decision: "APPROVED",
      reason: null,
      deliveryEventId: "47bcf4b4-c82a-4a51-aa7c-73ae3af34b92",
      deliveryStatus: "QUEUED",
    });
    apiMocks.confirmVrmsOdometerReview.mockResolvedValue({
      id: pendingReview.id,
      status: "CONFIRMED",
    });
    apiMocks.dismissVrmsOdometerReview.mockResolvedValue({
      id: pendingReview.id,
      status: "DISMISSED",
    });
  });

  it("confirms the ticket-linked reading through the confirmation step", async () => {
    const user = userEvent.setup();
    renderRequestsReviews("odometer-evidence");

    await waitFor(() =>
      expect(screen.getByText(/VR-100/)).toBeTruthy(),
    );
    expect(screen.getByText(/45,678 km · current 45,000 km/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Confirm reading" }));
    expect(
      screen.getByRole("heading", { name: "Confirm evidence" }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Confirm" }),
    );

    await waitFor(() =>
      expect(apiMocks.confirmVrmsOdometerReview).toHaveBeenCalledWith(
        pendingReview.id,
      ),
    );
    expect(apiMocks.dismissVrmsOdometerReview).not.toHaveBeenCalled();
    expect(apiMocks.updateVehicleOdometerRecord).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByText("Nothing is waiting for review"),
      ).toBeTruthy(),
    );
  });

  it("dismisses without calling the master odometer update", async () => {
    const user = userEvent.setup();
    renderRequestsReviews("odometer-evidence");

    await waitFor(() =>
      expect(screen.getByText(/VR-100/)).toBeTruthy(),
    );
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(
      screen.getByRole("heading", { name: "Dismiss evidence" }),
    ).toBeTruthy();
    expect(
      screen.getByText("This decision is recorded in the review audit history."),
    ).toBeTruthy();
    const dismissButtons = screen.getAllByRole("button", { name: "Dismiss" });
    await user.click(dismissButtons[dismissButtons.length - 1]);

    await waitFor(() =>
      expect(apiMocks.dismissVrmsOdometerReview).toHaveBeenCalledWith(
        pendingReview.id,
      ),
    );
    expect(apiMocks.confirmVrmsOdometerReview).not.toHaveBeenCalled();
    expect(apiMocks.updateVehicleOdometerRecord).not.toHaveBeenCalled();
  });

  it("disables confirmation for inactive vehicles and lower readings", async () => {
    const user = userEvent.setup();
    apiMocks.getPendingVrmsOdometerReviews.mockReset();
    apiMocks.getPendingVrmsOdometerReviews.mockResolvedValue({
      items: [
        {
          ...pendingReview,
          isActive: false,
          serviceOdometerReading: 44000,
        },
      ],
      nextCursor: null,
    });
    renderRequestsReviews("odometer-evidence");

    const confirmButton = await screen.findByRole("button", {
      name: "Confirm reading",
    });
    expect(confirmButton).toHaveProperty("disabled", true);
    expect(
      screen.getByText(
        /vehicle is inactive or the value is below the master reading\./,
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dismiss" })).toHaveProperty(
      "disabled",
      false,
    );
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
  });

  it("requires a reason before Operations can decline a retirement request", async () => {
    const user = userEvent.setup();
    apiMocks.getPendingVrmsRetirementRequests.mockResolvedValue({
      items: [pendingRetirementRequest],
      nextCursor: null,
    });
    renderRequestsReviews("vehicle-requests");

    await user.click(
      await screen.findByRole("button", { name: "Decline" }),
    );
    const reason = screen.getByRole("textbox", {
      name: "Decision reason *",
    });
    const sendDecline = screen.getByRole("button", { name: "Decline request" });
    expect(sendDecline).toHaveProperty("disabled", true);
    expect(apiMocks.decideVrmsRetirementRequest).not.toHaveBeenCalled();

    await user.type(reason, "Repair remains feasible");
    expect(sendDecline).toHaveProperty("disabled", false);
    await user.click(sendDecline);

    await waitFor(() =>
      expect(apiMocks.decideVrmsRetirementRequest).toHaveBeenCalledWith(
        pendingRetirementRequest.requestId,
        "DECLINED",
        "Repair remains feasible",
      ),
    );
  });

  it("requires confirmation before approving vehicle retirement", async () => {
    const user = userEvent.setup();
    apiMocks.getPendingVrmsRetirementRequests.mockResolvedValue({
      items: [pendingRetirementRequest],
      nextCursor: null,
    });
    renderRequestsReviews("vehicle-requests");

    await user.click(
      await screen.findByRole("button", { name: "Approve retirement" }),
    );
    expect(
      screen.getByText(/Approval deactivates the VMMS vehicle/),
    ).toBeTruthy();
    expect(apiMocks.decideVrmsRetirementRequest).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Approve and send" }));

    await waitFor(() =>
      expect(apiMocks.decideVrmsRetirementRequest).toHaveBeenCalledWith(
        pendingRetirementRequest.requestId,
        "APPROVED",
        undefined,
      ),
    );
  });
});
