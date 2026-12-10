// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MaintenanceStatus } from "../../types/maintenance";
import {
  getActiveWorkOrderTruckCount,
  getActiveWorkOrdersByVehicle,
  isActiveWorkOrder,
  isQueuedWorkOrder,
  type WorkOrderQueueTask,
} from "../../lib/utils/workOrderQueue";
import { WorkOrderQueueCue } from "./WorkOrderQueueCue";

const task = (
  id: string,
  status: WorkOrderQueueTask["status"],
  vehicleId = "TRK-1",
  workOrderProgress: unknown = null,
): WorkOrderQueueTask => ({
  id,
  workOrderNumber: `WO-${id}`,
  vehicleId,
  status,
  workOrderProgress,
});

describe("work-order queue rules", () => {
  afterEach(cleanup);

  it.each([
    [MaintenanceStatus.IN_PROGRESS, null, true],
    [MaintenanceStatus.DONE, null, true],
    [MaintenanceStatus.OVERDUE, { overdueFromStatus: "IN_PROGRESS" }, true],
    [MaintenanceStatus.OVERDUE, null, false],
    [MaintenanceStatus.UPCOMING, null, false],
    [MaintenanceStatus.DUE, null, false],
  ] as const)("classifies %s with progress %s as active=%s", (status, progress, active) => {
    const workOrder = task("1", status, "TRK-1", progress);
    expect(isActiveWorkOrder(workOrder)).toBe(active);
    expect(isQueuedWorkOrder(workOrder)).toBe(
      status === MaintenanceStatus.UPCOMING ||
      status === MaintenanceStatus.DUE ||
      (status === MaintenanceStatus.OVERDUE && !active),
    );
  });

  it("counts distinct trucks and groups every active blocker", () => {
    const workOrders = [
      task("1", MaintenanceStatus.IN_PROGRESS, " trk-1 "),
      task("2", MaintenanceStatus.DONE, "TRK-1"),
      task("3", MaintenanceStatus.OVERDUE, "TRK-2", { overdueFromStatus: "IN_PROGRESS" }),
      task("4", MaintenanceStatus.DUE, "TRK-3"),
    ];
    const byVehicle = getActiveWorkOrdersByVehicle(workOrders);

    expect(getActiveWorkOrderTruckCount(workOrders)).toBe(2);
    expect(byVehicle.get("TRK-1")?.map((order) => order.id)).toEqual(["1", "2"]);
    expect(byVehicle.get("TRK-2")?.map((order) => order.id)).toEqual(["3"]);
    expect(byVehicle.has("TRK-3")).toBe(false);
  });

  it("shows the blocking order and status, and opens that order when selected", () => {
    const blocker = task("active", MaintenanceStatus.DONE);
    const onOpen = vi.fn();
    render(<WorkOrderQueueCue blockers={[blocker]} onOpen={onOpen} />);

    expect(screen.getByRole("button", {
      name: "Open blocking work order. Waiting for WO-active (Awaiting review) to close",
    }).textContent).toContain("Waiting on WO-active");
    fireEvent.click(screen.getByRole("button", {
      name: "Open blocking work order. Waiting for WO-active (Awaiting review) to close",
    }));
    expect(onOpen).toHaveBeenCalledWith(blocker);
  });
});
