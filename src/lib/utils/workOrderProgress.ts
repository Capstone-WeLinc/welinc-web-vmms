export type WebExecutionItem = {
  id: string;
  text: string;
  status: "checked" | "changed" | "notChecked" | "pending";
  note: string;
  partsUsed?: string;
  partsCost?: string;
  quantity?: string;
  measurementValue?: string;
  instructions?: string | null;
  expectedResult?: string | null;
  requiredEvidence?: string | null;
  measurementLabel?: string | null;
  measurementUnit?: string | null;
  measurementMinimum?: number | string | null;
  measurementMaximum?: number | string | null;
  measurementOutOfRange?: boolean;
  attachments?: WebWorkOrderAttachment[];
};

export type WebWorkOrderAttachment = {
  id: string;
  name: string;
  sizeMb: number;
  contentType?: string;
  storageName?: string;
};

export function mergeUploadedWorkOrderAttachments(
  existing: WebWorkOrderAttachment[],
  uploaded: WebWorkOrderAttachment[],
): WebWorkOrderAttachment[] {
  return [
    ...existing.filter((attachment) => attachment.storageName || !uploaded.some(
      (file) => file.name.toLowerCase() === attachment.name.toLowerCase(),
    )),
    ...uploaded,
  ];
}

export type WebChecklistItem = {
  id: string;
  text: string;
  status: "pass" | "fail" | "notChecked" | "pending";
  note: string;
};

export type WebInspectionReview = {
  outcome: "PASS" | "FAILED" | "NOT_CHECKED" | "REJECTED";
  items: Array<{
    id: string;
    label: string;
    status: "pass" | "fail" | "notChecked";
    note: string;
  }>;
  remarks: string;
  actorId: string;
  reviewedAt: string;
};

export type WebExecutionRecord = {
  done: boolean;
  items: WebExecutionItem[];
  attachments?: string[];
  remarks?: string;
  maintenanceRemarks?: string;
  serviceOdometerReading?: string;
  laborCost?: string;
  technicianSignature?: string;
  maintenanceClass?: "REPAIR" | "PREVENTIVE" | "";
};

export type WebMaintenanceRepairHold = {
  state: "BLOCKED" | "READY_TO_RESUME";
  repairTickets: { id: string; number: string | null }[];
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asText = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const uniqueRowsById = (rows: unknown[]) => {
  const seen = new Set<string>();
  return rows.filter((raw) => {
    const item = asRecord(raw);
    if (!item || typeof item.id !== "string" || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
};

export function mapWorkOrderProgress(value: unknown): {
  checklist?: WebChecklistItem[];
  execution?: WebExecutionRecord;
  inspectionHistory?: WebInspectionReview[];
  mechanicReturnedItemIds?: string[];
  workflowStatus?: string;
  maintenanceRepairHold?: WebMaintenanceRepairHold | null;
} | null {
  const progress = asRecord(value);
  if (!progress) return null;

  const partDetails = asRecord(progress.partDetails) ?? {};
  const mobileExecution = Array.isArray(progress.executionItems)
    ? progress.executionItems
    : null;
  const legacyExecution = asRecord(progress.execution);
  const rawExecution = mobileExecution ??
    (Array.isArray(legacyExecution?.items) ? legacyExecution.items : null);
  const rawMaintenanceClass = progress.maintenanceClass;
  const maintenanceClass: WebExecutionRecord["maintenanceClass"] =
    rawMaintenanceClass === "REPAIR" || rawMaintenanceClass === "PREVENTIVE"
      ? rawMaintenanceClass
      : "";

  const execution = rawExecution
    ? {
        done:
          progress.mechanicSubmitted === true ||
          progress.workflowStatus === "Done" ||
          (mobileExecution === null && legacyExecution?.done === true),
        items: uniqueRowsById(rawExecution).flatMap(
          (raw): WebExecutionItem[] => {
          const item = asRecord(raw);
          if (!item || typeof item.id !== "string") return [];
          const part = asRecord(partDetails[item.id]) ?? {};
          const status = ["checked", "changed", "notChecked", "pending"].includes(
            String(item.status),
          )
            ? (item.status as WebExecutionItem["status"])
            : "pending";
          const attachmentsValue = Array.isArray(part.attachments)
            ? part.attachments
            : Array.isArray(item.attachments)
              ? item.attachments
              : [];
          return [{
            id: item.id,
            text: asText(item.label) || asText(item.text) || item.id,
            status,
            note: asText(item.note),
            partsUsed: asText(part.partsUsed) || asText(item.partsUsed),
            partsCost: asText(part.materialCost) || asText(item.partsCost),
            quantity: asText(part.quantity) || asText(item.quantity) || "1",
            measurementValue: asText(item.measurementValue),
            instructions: typeof item.instructions === "string" ? item.instructions : null,
            expectedResult: typeof item.expectedResult === "string" ? item.expectedResult : null,
            requiredEvidence: typeof item.requiredEvidence === "string" ? item.requiredEvidence : null,
            measurementLabel: typeof item.measurementLabel === "string" ? item.measurementLabel : null,
            measurementUnit: typeof item.measurementUnit === "string" ? item.measurementUnit : null,
            measurementMinimum: typeof item.measurementMinimum === "number" || typeof item.measurementMinimum === "string" ? item.measurementMinimum : null,
            measurementMaximum: typeof item.measurementMaximum === "number" || typeof item.measurementMaximum === "string" ? item.measurementMaximum : null,
            measurementOutOfRange: item.measurementOutOfRange === true,
            attachments: attachmentsValue.flatMap((attachment, index) => {
              if (typeof attachment === "string") {
                return [{ id: "", name: attachment, sizeMb: 0 }];
              }
              const record = asRecord(attachment);
              const name = asText(record?.name);
              if (!record || !name) return [];
              return [{
                id: asText(record.id) || `legacy-${item.id}-${index}`,
                name,
                sizeMb: Number.isFinite(Number(record.sizeMb)) ? Number(record.sizeMb) : 0,
                ...(typeof record.contentType === "string" ? { contentType: record.contentType } : {}),
                ...(typeof record.storageName === "string" ? { storageName: record.storageName } : {}),
              }];
            }),
          }];
          },
        ),
        attachments: Array.isArray(legacyExecution?.attachments)
          ? legacyExecution.attachments.filter((item): item is string => typeof item === "string")
          : [],
        remarks: asText(progress.inspectorRemarks) || asText(legacyExecution?.remarks),
        maintenanceRemarks: asText(progress.maintenanceRemarks) || asText(legacyExecution?.maintenanceRemarks),
        serviceOdometerReading: asText(progress.serviceOdometerReading),
        laborCost: asText(progress.laborCost),
        technicianSignature: asText(progress.chiefMechanic) || asText(legacyExecution?.technicianSignature),
        maintenanceClass,
      }
    : undefined;

  const rawChecklist = Array.isArray(progress.inspectionItems)
    ? progress.inspectionItems
    : Array.isArray(progress.checklist)
      ? progress.checklist
      : null;
  const checklist = rawChecklist
    ? uniqueRowsById(rawChecklist).flatMap((raw): WebChecklistItem[] => {
        const item = asRecord(raw);
        if (!item || typeof item.id !== "string") return [];
        const status = ["pass", "fail", "notChecked", "pending"].includes(String(item.status))
          ? (item.status as WebChecklistItem["status"])
          : "pending";
        return [{
          id: item.id,
          text: asText(item.label) || asText(item.text) || item.id,
          status,
          note: asText(item.note),
        }];
      })
    : undefined;

  const inspectionHistory = Array.isArray(progress.inspectionHistory)
    ? progress.inspectionHistory.flatMap((raw): WebInspectionReview[] => {
        const review = asRecord(raw);
        if (
          !review ||
          (review.outcome !== "PASS" &&
            review.outcome !== "FAILED" &&
            review.outcome !== "NOT_CHECKED" &&
            review.outcome !== "REJECTED") ||
          typeof review.remarks !== "string" ||
          typeof review.actorId !== "string" ||
          typeof review.reviewedAt !== "string"
        ) return [];
        const items = Array.isArray(review.items)
          ? review.items.flatMap((rawItem) => {
              const item = asRecord(rawItem);
              if (
                !item ||
                typeof item.id !== "string" ||
                typeof item.label !== "string" ||
                (item.status !== "pass" && item.status !== "fail" && item.status !== "notChecked")
              ) return [];
              const status: WebInspectionReview["items"][number]["status"] = item.status;
              return [{
                id: item.id,
                label: item.label,
                status,
                note: asText(item.note),
              }];
            })
          : [];
        return [{
          outcome: review.outcome,
          items,
          remarks: review.remarks,
          actorId: review.actorId,
          reviewedAt: review.reviewedAt,
        }];
      })
    : [];
  const storedReturnedItemIds = Array.isArray(progress.mechanicReturnedItemIds)
    ? progress.mechanicReturnedItemIds.filter(
        (itemId): itemId is string => typeof itemId === "string",
      )
    : [];
  const latestReview = inspectionHistory[inspectionHistory.length - 1];
  const mechanicReturnedItemIds = Array.isArray(progress.mechanicReturnedItemIds)
    ? storedReturnedItemIds
    : progress.workflowStatus === "Returned" && latestReview?.outcome === "NOT_CHECKED"
      ? latestReview.items
          .filter((item) => item.status === "notChecked")
          .map((item) => item.id)
      : (progress.workflowStatus === "For Repair" || progress.mechanicReturned === true) &&
          latestReview?.outcome === "FAILED"
        ? latestReview.items
            .filter((item) => item.status === "fail")
            .map((item) => item.id)
      : undefined;
  const rawRepairHold = asRecord(progress.maintenanceRepairHold);
  const maintenanceRepairHold: WebMaintenanceRepairHold | null =
    rawRepairHold?.state === "BLOCKED" || rawRepairHold?.state === "READY_TO_RESUME"
      ? {
          state: rawRepairHold.state,
          repairTickets: Array.isArray(rawRepairHold.repairTickets)
            ? rawRepairHold.repairTickets.flatMap((raw) => {
                const ticket = asRecord(raw);
                return typeof ticket?.id === "string"
                  ? [{
                      id: ticket.id,
                      number: typeof ticket.number === "string" ? ticket.number : null,
                    }]
                  : [];
              })
            : [],
        }
      : null;

  return {
    checklist,
    execution,
    inspectionHistory,
    mechanicReturnedItemIds,
    maintenanceRepairHold,
    workflowStatus:
      typeof progress.workflowStatus === "string"
        ? progress.workflowStatus
        : undefined,
  };
}

export function buildBackendWorkOrderProgress(
  checklist: WebChecklistItem[],
  execution: WebExecutionRecord,
  previousValue: unknown,
): Record<string, unknown> {
  const previous = asRecord(previousValue) ?? {};
  const previousParts = asRecord(previous.partDetails) ?? {};
  const partDetails: Record<string, Record<string, unknown>> = {};
  const executionItems = execution.items.map((item) => {
    const oldParts = asRecord(previousParts[item.id]) ?? {};
    const attachments = item.attachments !== undefined
      ? item.attachments
      : Array.isArray(oldParts.attachments)
        ? oldParts.attachments
        : [];
    partDetails[item.id] = {
      ...oldParts,
      partsUsed: item.partsUsed ?? asText(oldParts.partsUsed),
      materialCost: item.partsCost ?? asText(oldParts.materialCost),
      quantity: item.quantity || asText(oldParts.quantity) || "1",
      attachments,
    };
    return {
      id: item.id,
      label: item.text,
      status: item.status,
      note: item.note,
      ...(item.measurementValue?.trim() ? { measurementValue: Number(item.measurementValue) } : {}),
    };
  });

  return {
    action: "SAVE",
    ...(Array.isArray(previous.mechanicReturnedItemIds)
      ? { mechanicReturnedItemIds: previous.mechanicReturnedItemIds.filter((itemId): itemId is string => typeof itemId === "string") }
      : {}),
    executionItems,
    partDetails,
    inspectionItems: checklist.map((item) => ({
      id: item.id,
      label: item.text,
      status: item.status,
      note: item.note,
    })),
    inspectorRemarks:
      execution.remarks ?? asText(previous.inspectorRemarks),
    maintenanceRemarks:
      execution.maintenanceRemarks ?? asText(previous.maintenanceRemarks),
    maintenanceClass: execution.maintenanceClass ?? previous.maintenanceClass,
    serviceOdometerReading:
      execution.serviceOdometerReading ?? previous.serviceOdometerReading,
    laborCost: execution.laborCost ?? previous.laborCost,
    rejectionRemarks: asText(previous.rejectionRemarks),
  };
}
