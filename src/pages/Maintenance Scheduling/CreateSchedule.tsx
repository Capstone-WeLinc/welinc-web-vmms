import { useEffect, useState } from "react";
import { useAuthStore } from "../../store/authStore";
import { canManageSchedules } from "../../lib/utils/permissions";
import { philippineToday } from "../../lib/utils/scheduleStartDate";
import { scheduleMileageError } from "../../lib/utils/scheduleMileage";
import {
  timeIntervalFields,
  timeIntervalError,
  timeIntervalReferenceDate,
} from "../../lib/utils/timeInterval";
import {
  CalendarDays,
  ClipboardCheck,
  Wrench,
  ShieldCheck,
  Clock3,
} from "lucide-react";
import { Button, DatePicker, FormSelect, Modal, SearchableSelect, ToastNotification } from "../../components/ui";
import {
  createMaintenanceSchedule,
  updateMaintenanceSchedule,
  getChecklistTemplates,
  getChecklistTemplateId,
} from "../../lib/api/maintenanceService";
import {
  getOutsourcedProviders,
  getUsers,
  getBmsMaintenancePreview,
  previewMaintenanceSchedulePrediction,
  releaseBmsMaintenanceHold,
  type OutsourcedProviderRecord,
  type UserRecord,
  type BmsMaintenanceScheduleOptions,
  type BmsMaintenanceConflict,
  type BmsMaintenancePreview,
} from "../../lib/api/vmmsApi";
import { ApiError } from "../../lib/api/httpClient";
import {
  getGarages,
} from "../../lib/api/locationService";
import {
  getVehicles,
  getVehicleMaintenanceDefaults,
  type VehicleOption,
  type VehicleMaintenanceDefaults,
} from "../../lib/api/vehicleService";
import {
  AccountType,
  accountTypeLabels,
  MaintenancePriority,
  maintenancePriorityLabels,
  MaintenanceStatus,
  MaintenanceTriggerType,
  maintenanceTriggerTypeLabels,
  type MaintenancePredictionPreview,
  type MaintenanceTask,
} from "../../types/maintenance";

type ChecklistTemplateName = string;

interface ChecklistItemTemplate {
  id: string;
  text: string;
}

const NON_NEGATIVE_NUMBER_PATTERN = /^\d+$/;
const SCHEDULE_SECTION_CLASS = "space-y-3 border-b border-[var(--color-border)] pb-4";
const SCHEDULE_SECTION_HEADER_CLASS = "mb-3 flex items-center gap-3";
const SCHEDULE_SECTION_TITLE_CLASS = "text-sm font-bold text-[var(--color-text-primary)]";
const SCHEDULE_FIELD_LABEL_CLASS = "mb-1.5 block text-sm font-medium text-[var(--color-text-secondary)]";
const SCHEDULE_FIELD_CONTROL_CLASS = "w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2.5 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-primary)]/20 disabled:cursor-not-allowed disabled:opacity-60";
const ACCOUNT_TYPE_OPTIONS = [
  AccountType.IN_HOUSE,
  AccountType.OUTSOURCED,
] as const;
type BmsConflictReview = BmsMaintenanceScheduleOptions & {
  bmsScheduleId?: string;
  bmsHoldRequestId?: string;
  bmsConflictAcknowledgement?: string;
  conflicts: BmsMaintenanceConflict[];
};
type BmsPreviewReview = BmsMaintenancePreview & { key: string };
const getTodayDateText = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export default function CreateScheduleModal({
  isOpen,
  editingTask,
  initialDueDate,
  existingSchedules,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  editingTask?: MaintenanceTask;
  initialDueDate?: string;
  existingSchedules: MaintenanceTask[];
  onClose: () => void;
  onSaved?: (task: MaintenanceTask) => void | Promise<void>;
}) {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canSchedule = canManageSchedules(currentUser);
  const [checklistTemplate, setChecklistTemplateName] =
    useState<ChecklistTemplateName>("");
  const [templates, setTemplates] = useState<
    Record<ChecklistTemplateName, ChecklistItemTemplate[]>
  >({});
  const [isTemplatesLoading, setIsTemplatesLoading] = useState(true);
  const [vehicleId, setVehicleId] = useState("");
  const [targetDueDate, setTargetDueDate] = useState('');
  const [dueDateTouched, setDueDateTouched] = useState(false);
  const [assignedMechanic, setAssignedMechanic] = useState("");
  const [mechanics, setMechanics] = useState<UserRecord[]>([]);
  const [chiefMechanicId, setChiefMechanicId] = useState("");
  const [chiefMechanic, setChiefMechanic] = useState("");
  const [chiefMechanics, setChiefMechanics] = useState<UserRecord[]>([]);
  const [isChiefMechanicsLoading, setIsChiefMechanicsLoading] = useState(true);
  const [garages, setGarages] = useState<{ id: string; name: string }[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [accountType, setAccountType] = useState<AccountType | "">("");
  const [priority, setPriority] = useState<MaintenancePriority>(MaintenancePriority.MEDIUM);
  const [outsourcedProvider, setOutsourcedProvider] = useState("");
  const [outsourcedProviders, setOutsourcedProviders] = useState<OutsourcedProviderRecord[]>([]);
  const [systemAffected, setSystemAffected] = useState("");
  const [odometerReading, setOdometerReading] = useState("");
  const [intervalKm, setIntervalKm] = useState("");
  const [intervalFieldTouched, setIntervalFieldTouched] = useState(false);
  const [bufferDistanceKm, setBufferDistanceKm] = useState("");
  const [startingReferenceReadingKm, setStartingReferenceReadingKm] =
    useState("");
  const [odometerEstimate, setOdometerEstimate] =
    useState<MaintenancePredictionPreview | null>(null);
  const [odometerEstimateLoading, setOdometerEstimateLoading] = useState(false);
  const [odometerEstimateError, setOdometerEstimateError] = useState("");
  const [odometerMileageMode, setOdometerMileageMode] = useState<
    "DEFAULT" | "CUSTOM"
  >("CUSTOM");
  const [odometerMileageModeTouched, setOdometerMileageModeTouched] =
    useState(false);
  const [vehicleMaintenanceDefaults, setVehicleMaintenanceDefaults] =
    useState<VehicleMaintenanceDefaults | null>(null);
  const [maintenanceDefaultsLoading, setMaintenanceDefaultsLoading] =
    useState(false);
  const [maintenanceDefaultsError, setMaintenanceDefaultsError] = useState("");
  const [timeIntervalValue, setTimeIntervalValue] = useState('3');
  const [timeIntervalUnit, setTimeIntervalUnit] = useState<'DAYS' | 'MONTHS'>('MONTHS');
  const [triggerType, setTriggerType] = useState<
    MaintenanceTriggerType
  >(MaintenanceTriggerType.ODOMETER);
  const [notes, setNotes] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "error" | "warning" | "info";
    message: string;
  } | null>(null);
  const [duplicateSchedule, setDuplicateSchedule] =
    useState<MaintenanceTask | null>(null);
  const [bmsConflictReview, setBmsConflictReview] = useState<BmsConflictReview | null>(null);
  const [bmsPreviewReview, setBmsPreviewReview] = useState<BmsPreviewReview | null>(null);
  const [bmsUnavailableReview, setBmsUnavailableReview] = useState<{
    message: string;
    options: BmsMaintenanceScheduleOptions;
  } | null>(null);
  const [bmsOperationOptions, setBmsOperationOptions] = useState<BmsMaintenanceScheduleOptions | null>(null);
  const [bmsOperationKey, setBmsOperationKey] = useState("");

  useEffect(() => {
    getOutsourcedProviders().then(setOutsourcedProviders).catch(() => setOutsourcedProviders([]));
  }, []);

  useEffect(() => {
    getChecklistTemplates()
      .then((loadedTemplates) => {
        setTemplates(loadedTemplates);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => setIsTemplatesLoading(false));

    getUsers()
      .then((users) => {
        setMechanics(users.filter((u) => u.role === "MECHANIC"));
        setChiefMechanics(users.filter((u) => u.role === "CHIEF_MECHANIC"));
      })
      .catch(() => {
        console.error("Failed to load users");
      })
      .finally(() => setIsChiefMechanicsLoading(false));

    getGarages()
      .then((g) => setGarages(g))
      .catch(() => console.error("Failed to load garages"));

    getVehicles()
      .then((loadedVehicles) => setVehicles(loadedVehicles))
      .catch(() => console.error("Failed to load vehicles"));
  }, []);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        setIntervalFieldTouched(false);
        setDueDateTouched(false);
        if (editingTask) {
          setOdometerMileageMode("CUSTOM");
          setOdometerMileageModeTouched(true);
          setVehicleId(editingTask.vehicleId);
          setTargetDueDate(editingTask.targetDueDate ?? editingTask.dueDate ?? '');
          setChecklistTemplateName(editingTask.title);
          setAssignedMechanic(editingTask.assignedDriver ?? "");
          setChiefMechanicId(editingTask.chiefMechanicId ?? "");
          setChiefMechanic(editingTask.chiefMechanic ?? "");
          setNotes(editingTask.notes ?? "");
          setAccountType(
            editingTask.accountType &&
            ACCOUNT_TYPE_OPTIONS.includes(editingTask.accountType)
              ? (editingTask.accountType ?? "")
              : "",
          );
          setPriority(editingTask.priority ?? MaintenancePriority.MEDIUM);
          setOutsourcedProvider(editingTask.outsourcedProvider ?? "");
          setSystemAffected(editingTask.systemAffected ?? "");
          setOdometerReading(editingTask.odometerReading ?? "");
          setTriggerType(editingTask.triggerType ?? MaintenanceTriggerType.ODOMETER);
          setIntervalKm(editingTask.intervalKm ?? "");
          setBufferDistanceKm(editingTask.bufferDistanceKm ?? "");
          setStartingReferenceReadingKm(
            editingTask.startingReferenceReadingKm ?? "",
          );

          const interval = timeIntervalFields(editingTask);
          setTimeIntervalValue(String(interval.value));
          setTimeIntervalUnit(interval.unit);

        } else {
          // Reset all fields for new schedule
          setOdometerMileageMode("DEFAULT");
          setOdometerMileageModeTouched(false);
          setTargetDueDate(initialDueDate ?? '');
          setVehicleId("");
          setChecklistTemplateName("");
          setAssignedMechanic("");
          setChiefMechanicId("");
          setChiefMechanic("");
          setNotes("");
          setAccountType("");
          setPriority(MaintenancePriority.MEDIUM);
          setOutsourcedProvider("");
          setSystemAffected("");
          setOdometerReading("");
          setTriggerType(MaintenanceTriggerType.ODOMETER);
          setIntervalKm("");
          setBufferDistanceKm("");
          setStartingReferenceReadingKm("");
          setTimeIntervalValue('3');
          setTimeIntervalUnit('MONTHS');
        }
        setVehicleMaintenanceDefaults(null);
        setMaintenanceDefaultsError("");
      });
    }
  }, [isOpen, editingTask, initialDueDate]);

  useEffect(() => {
    if (!isOpen) return;
    if (triggerType !== MaintenanceTriggerType.ODOMETER) {
      const frame = requestAnimationFrame(() =>
        setMaintenanceDefaultsLoading(false),
      );
      return () => cancelAnimationFrame(frame);
    }

    let active = true;
    const frame = requestAnimationFrame(() => {
      setVehicleMaintenanceDefaults(null);
      setMaintenanceDefaultsError("");
      if (!vehicleId || !checklistTemplate) {
        setMaintenanceDefaultsLoading(false);
        return;
      }

      const selectedVehicle = vehicles.find(
        (vehicle) => vehicle.value === vehicleId,
      );
      if (!selectedVehicle?.id) {
        setMaintenanceDefaultsLoading(false);
        setOdometerMileageMode("CUSTOM");
        setMaintenanceDefaultsError(
          "Vehicle defaults are unavailable. Enter custom interval and buffer values.",
        );
        return;
      }

      setMaintenanceDefaultsLoading(true);
      getVehicleMaintenanceDefaults(selectedVehicle.id)
        .then((defaults) => {
          if (!active) return;
          setVehicleMaintenanceDefaults(defaults);
          const category = defaults.categories.find(
            (item) =>
              item.type.trim().toLowerCase() ===
              checklistTemplate.trim().toLowerCase(),
          );
          const hasCategoryOverride =
            category?.intervalKm != null &&
            category.bufferDistanceKm != null;
          const intervalKm = hasCategoryOverride
            ? category.intervalKm
            : defaults.baseIntervalKm;
          const bufferDistanceKm = hasCategoryOverride
            ? category.bufferDistanceKm
            : defaults.baseBufferDistanceKm;
          if (intervalKm != null && bufferDistanceKm != null) {
            if (!odometerMileageModeTouched) {
              setOdometerMileageMode("DEFAULT");
              setIntervalKm(String(intervalKm));
              setBufferDistanceKm(String(bufferDistanceKm));
            }
          } else {
            setOdometerMileageMode("CUSTOM");
          }
        })
        .catch((error: unknown) => {
          if (!active) return;
          setOdometerMileageMode("CUSTOM");
          setMaintenanceDefaultsError(
            error instanceof Error
              ? error.message
              : "Could not load vehicle maintenance defaults.",
          );
        })
        .finally(() => {
          if (active) setMaintenanceDefaultsLoading(false);
        });
    });

    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [
    isOpen,
    triggerType,
    vehicleId,
    checklistTemplate,
    vehicles,
    odometerMileageModeTouched,
  ]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const notifyDisabledField = (message: string) => {
    setToast({ type: "info", message });
  };

  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.value === vehicleId,
  );
  const selectedGarageId = selectedVehicle
    ? selectedVehicle.branchGarageId ?? null
    : editingTask?.vehicleId === vehicleId
      ? editingTask.garageId ?? null
      : null;
  const selectedGarageName = selectedGarageId
    ? garages.find((garage) => garage.id === selectedGarageId)?.name ??
      selectedGarageId
    : vehicleId
      ? "Unassigned"
      : "Select a vehicle";
  const selectableTemplateNames = Object.entries(templates)
    .filter(([, items]) => items.some((item) => item.text.trim() !== ""))
    .map(([templateName]) => templateName);
  const isSelectedTemplateUsable =
    selectableTemplateNames.includes(checklistTemplate);
  const categoryMaintenanceDefault =
    vehicleMaintenanceDefaults?.categories.find(
      (item) =>
        item.type.trim().toLowerCase() ===
        checklistTemplate.trim().toLowerCase(),
    );
  const categoryIntervalKm = categoryMaintenanceDefault?.intervalKm;
  const categoryBufferDistanceKm =
    categoryMaintenanceDefault?.bufferDistanceKm;
  const resolvedMaintenanceDefault =
    categoryIntervalKm != null && categoryBufferDistanceKm != null
      ? {
          intervalKm: categoryIntervalKm,
          bufferDistanceKm: categoryBufferDistanceKm,
          source: "Checklist type override",
        }
      : vehicleMaintenanceDefaults?.baseIntervalKm != null &&
          vehicleMaintenanceDefaults.baseBufferDistanceKm != null
        ? {
            intervalKm: vehicleMaintenanceDefaults.baseIntervalKm,
            bufferDistanceKm:
              vehicleMaintenanceDefaults.baseBufferDistanceKm,
            source: "Vehicle base default",
          }
        : null;
  const effectiveIntervalKm =
    triggerType === MaintenanceTriggerType.ODOMETER &&
    odometerMileageMode === "DEFAULT" && resolvedMaintenanceDefault
      ? String(resolvedMaintenanceDefault.intervalKm)
      : intervalKm;
  const effectiveBufferDistanceKm =
    triggerType === MaintenanceTriggerType.ODOMETER &&
    odometerMileageMode === "DEFAULT" && resolvedMaintenanceDefault
      ? String(resolvedMaintenanceDefault.bufferDistanceKm)
      : bufferDistanceKm;
  const startingReferenceNumber = Number(startingReferenceReadingKm);
  const intervalNumber = Number(effectiveIntervalKm);
  const estimatedDueOdometer =
    triggerType === MaintenanceTriggerType.ODOMETER &&
    NON_NEGATIVE_NUMBER_PATTERN.test(startingReferenceReadingKm.trim()) &&
    NON_NEGATIVE_NUMBER_PATTERN.test(effectiveIntervalKm.trim()) &&
    Number.isSafeInteger(startingReferenceNumber) &&
    Number.isSafeInteger(intervalNumber) &&
    intervalNumber > 0 &&
    Number.isSafeInteger(startingReferenceNumber + intervalNumber)
      ? startingReferenceNumber + intervalNumber
      : null;
  const canKeepSavedOdometerEstimate = Boolean(
    editingTask?.triggerType === MaintenanceTriggerType.ODOMETER &&
      editingTask.vehicleId.trim().toLowerCase() ===
        vehicleId.trim().toLowerCase() &&
      estimatedDueOdometer != null &&
      editingTask.dueOdometer === estimatedDueOdometer,
  );
  const expectedReturnDate =
    triggerType === MaintenanceTriggerType.TIME
      ? targetDueDate
      : odometerEstimate?.estimatedDueDate ??
        (canKeepSavedOdometerEstimate
          ? editingTask?.expectedReturnDate ?? ""
          : "");
  const odometerDefaultsError =
    triggerType === MaintenanceTriggerType.ODOMETER &&
    vehicleId &&
    checklistTemplate &&
    odometerMileageMode === "DEFAULT" &&
    !maintenanceDefaultsLoading &&
    !resolvedMaintenanceDefault
      ? maintenanceDefaultsError ||
        "No default is configured. Choose Custom and enter an interval and buffer."
      : "";
  const internalStartDate = editingTask?.startDate || philippineToday();
  const bmsHoldStartDate = expectedReturnDate || internalStartDate;
  const requiredFieldValues = [
    vehicleId,
    odometerReading,
    accountType,
    ...(triggerType !== MaintenanceTriggerType.ODOMETER
      ? [targetDueDate]
      : []),
    ...(accountType === AccountType.OUTSOURCED ? [outsourcedProvider] : []),
    checklistTemplate,
    assignedMechanic,
    ...(triggerType === MaintenanceTriggerType.ODOMETER
      ? [
          effectiveIntervalKm,
          effectiveBufferDistanceKm,
          startingReferenceReadingKm,
        ]
      : []),
    ...(triggerType === MaintenanceTriggerType.TIME
      ? [timeIntervalValue, timeIntervalUnit]
      : []),
  ];
  const targetDueDateValidationError = triggerType === MaintenanceTriggerType.ODOMETER
    ? ''
    : !targetDueDate
      ? 'Due date is required for calendar-based schedules.'
      : targetDueDate < internalStartDate
        ? 'Due date cannot be earlier than the schedule start date.'
        : '';
  const targetDueDateError = dueDateTouched ? targetDueDateValidationError : '';
  const mileageError = odometerDefaultsError || scheduleMileageError({
    vehicleId, title: checklistTemplate, triggerType, odometerReading,
    intervalKm:
      triggerType === MaintenanceTriggerType.ODOMETER ? effectiveIntervalKm : "",
    bufferDistanceKm:
      triggerType === MaintenanceTriggerType.ODOMETER ? effectiveBufferDistanceKm : "",
    startingReferenceReadingKm:
      triggerType === MaintenanceTriggerType.ODOMETER ? startingReferenceReadingKm : "",
  }, vehicles.find((vehicle) => vehicle.value === vehicleId)?.odometer, editingTask);
  const startingReferenceReadingError = mileageError ===
    'A non-negative starting reference reading is required for odometer scheduling.'
    ? mileageError
    : '';
  const maintenanceIntervalError = mileageError === 'Maintenance interval must be greater than zero.'
    ? mileageError
    : '';
  const showMaintenanceIntervalError =
    intervalFieldTouched && Boolean(maintenanceIntervalError);
  const intervalError = triggerType === MaintenanceTriggerType.TIME ? timeIntervalError(timeIntervalValue, timeIntervalUnit) : '';

  useEffect(() => {
    if (
      !isOpen ||
      triggerType !== MaintenanceTriggerType.ODOMETER ||
      !vehicleId ||
      estimatedDueOdometer == null
    ) {
      // Keep the estimate state aligned with the active vehicle and trigger fields.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOdometerEstimate(null);
      setOdometerEstimateLoading(false);
      setOdometerEstimateError("");
      return;
    }

    let cancelled = false;
    setOdometerEstimateLoading(true);
    setOdometerEstimateError("");
    const timeout = window.setTimeout(() => {
      void previewMaintenanceSchedulePrediction(vehicleId, estimatedDueOdometer)
        .then((estimate) => {
          if (!cancelled) setOdometerEstimate(estimate);
        })
        .catch(() => {
          if (!cancelled) {
            setOdometerEstimate(null);
            setOdometerEstimateError("Could not load the estimate. Try again shortly.");
          }
        })
        .finally(() => {
          if (!cancelled) setOdometerEstimateLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [isOpen, triggerType, vehicleId, estimatedDueOdometer]);
  const isFormComplete =
    !targetDueDateError &&
    !mileageError &&
    !maintenanceDefaultsLoading &&
    !intervalError &&
    requiredFieldValues.every((value) => value.trim().length > 0) &&
    isSelectedTemplateUsable &&
    [
      odometerReading,
      ...(triggerType === MaintenanceTriggerType.ODOMETER
        ? [
            effectiveIntervalKm,
            effectiveBufferDistanceKm,
            startingReferenceReadingKm,
          ]
        : []),
    ].every((value) => NON_NEGATIVE_NUMBER_PATTERN.test(value.trim()));

  const saveSchedule = async (bmsOptions?: BmsMaintenanceScheduleOptions) => {
    if (!canSchedule) return;
    if (
      triggerType === MaintenanceTriggerType.ODOMETER &&
      odometerEstimateLoading
    ) {
      setToast({
        type: "info",
        message: "Wait for the estimated due date to finish calculating.",
      });
      return;
    }
    if (targetDueDateError) { setToast({ type: 'error', message: targetDueDateError }); return; }
    if (maintenanceDefaultsLoading) {
      setToast({ type: "error", message: "Wait for vehicle defaults to finish loading." });
      return;
    }
    if (mileageError) { setToast({ type: 'error', message: mileageError }); return; }
    if (intervalError) { setToast({ type: 'error', message: intervalError }); return; }
    const isTimeBased = triggerType === MaintenanceTriggerType.TIME;
    const submittedTargetDueDate =
      triggerType === MaintenanceTriggerType.ODOMETER ? '' : targetDueDate;
    const submittedStartReferenceDate = isTimeBased
      ? timeIntervalReferenceDate(
          submittedTargetDueDate,
          timeIntervalValue,
          timeIntervalUnit,
        )
      : "";
    if (isTimeBased && !submittedStartReferenceDate) {
      setToast({
        type: "error",
        message: "The reference date could not be calculated. Check Due Date and the time interval.",
      });
      return;
    }
    setIsSaving(true);
    try {
      const checklistTemplateId = await getChecklistTemplateId(checklistTemplate);
      const selectedMechanic = mechanics.find(
        (mechanic) => mechanic.name === assignedMechanic,
      );
      const selectedChiefMechanic = chiefMechanics.find(
        (cm) => cm.id === chiefMechanicId || cm.name === chiefMechanic,
      );
      const resolvedChiefMechanicId = selectedChiefMechanic?.id || (chiefMechanicId ? chiefMechanicId : undefined);
      const resolvedChiefMechanicName = selectedChiefMechanic?.name || (chiefMechanic ? chiefMechanic : undefined);

      const timeConfig = isTimeBased ? { timeIntervalValue: Number(timeIntervalValue), timeIntervalUnit } : {};
      const isOdometerBased = triggerType === MaintenanceTriggerType.ODOMETER;
      const submittedIntervalKm = isOdometerBased ? effectiveIntervalKm : "";
      const submittedBufferDistanceKm = isOdometerBased ? effectiveBufferDistanceKm : "";
      const submittedStartingReferenceReadingKm = isOdometerBased
        ? startingReferenceReadingKm
        : "";

      if (editingTask) {
        const targetSchedule = editingTask;

        const updated: MaintenanceTask = {
          ...targetSchedule,
          vehicleId,
          startDate: internalStartDate,
          targetDueDate: submittedTargetDueDate,
          expectedReturnDate: expectedReturnDate || null,
          title: checklistTemplate,
          checklistTemplateId,
          assignedDriver: assignedMechanic,
          assignedMechanicId: selectedMechanic?.id,
          assignedMechanicEmail: selectedMechanic?.email,
          chiefMechanicId: resolvedChiefMechanicId,
          chiefMechanic: resolvedChiefMechanicName,
          notes,
          garageId: selectedGarageId,
          accountType: accountType || undefined,
          priority,
          outsourcedProvider:
            accountType === AccountType.OUTSOURCED ? outsourcedProvider.trim() : "",
          systemAffected,
          odometerReading,
          triggerType,
          useVehicleDefaults:
            triggerType === MaintenanceTriggerType.ODOMETER &&
            odometerMileageMode === "DEFAULT",
          startReferenceDate: submittedStartReferenceDate,
          intervalKm: submittedIntervalKm,
          bufferDistanceKm: submittedBufferDistanceKm,
          startingReferenceReadingKm: submittedStartingReferenceReadingKm,
          ...timeConfig,
          ...bmsOptions,
        };
        const saved = await updateMaintenanceSchedule(updated);
        await onSaved?.(saved);
      } else {
        const task = await createMaintenanceSchedule({
          startDate: internalStartDate,
          targetDueDate: submittedTargetDueDate,
          expectedReturnDate: expectedReturnDate || null,
          vehicleId,
          title: checklistTemplate,
          checklistTemplateId,
          status: MaintenanceStatus.UPCOMING,
          date: getTodayDateText(),
          assignedDriver: assignedMechanic,
          assignedMechanicId: selectedMechanic?.id,
          assignedMechanicEmail: selectedMechanic?.email,
          chiefMechanicId: resolvedChiefMechanicId,
          chiefMechanic: resolvedChiefMechanicName,
          notes,
          garageId: selectedGarageId,
          accountType: accountType || undefined,
          priority,
          outsourcedProvider:
            accountType === AccountType.OUTSOURCED ? outsourcedProvider.trim() : "",
          systemAffected,
          odometerReading,
          triggerType,
          useVehicleDefaults:
            triggerType === MaintenanceTriggerType.ODOMETER &&
            odometerMileageMode === "DEFAULT",
          startReferenceDate: submittedStartReferenceDate,
          intervalKm: submittedIntervalKm,
          bufferDistanceKm: submittedBufferDistanceKm,
          startingReferenceReadingKm: submittedStartingReferenceReadingKm,
          ...timeConfig,
          ...bmsOptions,
        });
        await onSaved?.(task);
      }

      // Reset form state
      setTargetDueDate('');
      setVehicleId("");
      setChecklistTemplateName("");
      setAssignedMechanic("");
      setChiefMechanicId("");
      setChiefMechanic("");
      setNotes("");
      setAccountType("");
      setPriority(MaintenancePriority.MEDIUM);
      setOutsourcedProvider("");
      setSystemAffected("");
      setOdometerReading("");
      setTriggerType(MaintenanceTriggerType.ODOMETER);
      setIntervalKm("");
      setBufferDistanceKm("");
      setStartingReferenceReadingKm("");
      setTimeIntervalValue('3');
      setTimeIntervalUnit('MONTHS');
      setDuplicateSchedule(null);
      setBmsConflictReview(null);
      setBmsPreviewReview(null);
      setBmsOperationOptions(null);
      setBmsOperationKey("");

      onClose();
    } catch (error) {
      console.error("Failed to save schedule", error);
      if (error instanceof ApiError && typeof error.data === "object" && error.data !== null) {
        const response = error.data as Partial<BmsConflictReview> & { code?: string };
        if (
          response.code === "BMS_CONFLICT_REVIEW_REQUIRED" &&
          response.bmsScheduleId && response.bmsHoldRequestId && response.bmsConflictAcknowledgement &&
          Array.isArray(response.conflicts)
        ) {
          setBmsConflictReview({
            bmsScheduleId: response.bmsScheduleId,
            bmsHoldRequestId: response.bmsHoldRequestId,
            bmsConflictAcknowledgement: response.bmsConflictAcknowledgement,
            conflicts: response.conflicts,
          });
          return;
        }
        if (
          response.code === "MAINTENANCE_CONFLICT" &&
          Array.isArray(response.conflicts)
        ) {
          setBmsConflictReview({ conflicts: response.conflicts });
          return;
        }
      }
      setToast({ type: "error", message: error instanceof Error ? error.message : "Schedule was not saved. Refresh and try again." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSchedule = async (bmsOptions?: BmsMaintenanceScheduleOptions, previewReviewed = false) => {
    if (!isFormComplete) return;

    // The server also checks persisted Upcoming status (display status may be
    // calculated as Due Soon/Overdue) and protects against concurrent saves.
    const duplicate = editingTask && editingTask.status !== MaintenanceStatus.UPCOMING
      ? null
      : existingSchedules.find(
      (schedule) =>
        schedule.status === MaintenanceStatus.UPCOMING &&
        schedule.id !== editingTask?.id &&
        schedule.vehicleId.trim().toLowerCase() ===
          vehicleId.trim().toLowerCase() &&
        schedule.title.trim().toLowerCase() ===
          checklistTemplate.trim().toLowerCase(),
    );

    if (duplicate) {
      setDuplicateSchedule(duplicate);
      return;
    }

    const dateKey = `${vehicleId}|${bmsHoldStartDate}|${bmsHoldStartDate}`;
    let operationOptions = bmsOptions ?? bmsOperationOptions;
    if (!operationOptions || bmsOperationKey !== dateKey) {
      operationOptions = {
        bmsScheduleId: editingTask?.id ?? crypto.randomUUID(),
        bmsHoldRequestId: crypto.randomUUID(),
      };
      setBmsOperationOptions(operationOptions);
      setBmsOperationKey(dateKey);
    }

    if (!previewReviewed && bmsPreviewReview?.key !== dateKey) {
      const selectedVehicle = vehicles.find((vehicle) => vehicle.value === vehicleId);
      if (!selectedVehicle?.id) {
        setToast({ type: "error", message: "BMS maintenance planning requires the selected vehicle record." });
        return;
      }
      setIsSaving(true);
      try {
        const preview = await getBmsMaintenancePreview(
          selectedVehicle.id,
          bmsHoldStartDate,
          bmsHoldStartDate,
        );
        setBmsPreviewReview({ ...preview, key: dateKey });
      } catch (error) {
        if (error instanceof ApiError && error.status < 500) {
          setToast({
            type: "error",
            message: error.message || "Could not check BMS bookings for these dates.",
          });
          return;
        }
        setBmsUnavailableReview({
          message: error instanceof Error ? error.message : "Could not check BMS bookings for these dates.",
          options: operationOptions,
        });
      } finally {
        setIsSaving(false);
      }
      return;
    }

    setBmsPreviewReview(null);
    await saveSchedule(operationOptions);
  };

  const availableVehicles = vehicles.filter(
    (vehicle) =>
      (vehicle.status ?? "AVAILABLE").trim().toUpperCase() === "AVAILABLE" ||
      vehicle.value === editingTask?.vehicleId,
  );
  const templateExists = Object.prototype.hasOwnProperty.call(
    templates,
    checklistTemplate,
  );
  const mechanicExists = mechanics.some((m) => m.name === assignedMechanic);
  const modalTitle = editingTask
    ? "EDIT MAINTENANCE SCHEDULE"
    : "CREATE MAINTENANCE SCHEDULE";
  const modalSubtitle = editingTask
    ? "Update schedule details, trigger rules, assignment, and checklist template."
    : "Set up a new maintenance schedule with vehicle, trigger, assignment, and checklist details.";
  const submitLabel = editingTask ? "Update Schedule" : "Create Schedule";

  /*
  const renderCalendar = (
    calendarDate: Date,
    onDaySelect: (value: string) => void,
    onNavigate: (monthOffset: number) => void,
  ) => {
    const { year, month, firstDayOfWeek, daysInMonth } =
      getCalendarDays(calendarDate);

    return (
      <div className="card-base w-72">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={() => onNavigate(-1)}
            className="h-9 w-9 rounded-full border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"
          >
            <span className="font-bold">‹</span>
          </button>
          <div className="text-sm font-medium text-[var(--color-text-primary)]">
            {formatCalendarLabel(calendarDate)}
          </div>
          <button
            type="button"
            onClick={() => onNavigate(1)}
            className="h-9 w-9 rounded-full border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:bg-[var(--color-card-bg-hover)]"
          >
            <span className="font-bold">›</span>
          </button>
        </div>
        <div className="mb-2 grid grid-cols-7 gap-1 text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
            <div key={day} className="text-center">
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 text-sm text-[var(--color-text-primary)]">
          {Array.from({ length: firstDayOfWeek }).map((_, index) => (
            <div key={`blank-${index}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, index) => {
            const day = index + 1;
            return (
                <button
                key={day}
                type="button"
                onClick={() =>
                  onDaySelect(formatIsoDate(new Date(year, month, day)))
                }
                className="h-9 rounded-lg bg-[var(--color-card-bg)] hover:bg-[var(--color-card-bg-hover)] transition"
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  */
  if (!isOpen || !canSchedule) return null;

  return (
    <>
      <Modal
        isOpen={isOpen && canSchedule}
        title={modalTitle}
        message={modalSubtitle}
        onClose={onClose}
        size="lg"
        className="!max-w-6xl !max-h-[92dvh] !h-auto"
        bodyClassName="!flex-[0_1_auto]"
        busy={isSaving}
        closeDisabled={isSaving}
        closeOnOverlay={false}
        footer={(
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p role="status" className="text-xs text-[var(--color-text-secondary)]">
              {isSaving
                ? "Saving schedule…"
                : isFormComplete
                  ? "All required information is ready."
                  : "Complete the required fields to enable saving."}
            </p>
            <div className="flex items-center justify-end gap-3">
              <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Button>
              <Button type="button" onClick={() => void handleSaveSchedule()} disabled={isSaving || !isFormComplete} loading={isSaving}>
                {isSaving ? "Saving…" : submitLabel}
              </Button>
            </div>
          </div>
        )}
      >
      <div className="fixed right-6 top-6 z-[80] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3">
        {toast && <ToastNotification type={toast.type} message={toast.message} />}
      </div>
        {/* Body */}
        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          <section className={`order-4 ${SCHEDULE_SECTION_CLASS}`}>
            <div className={SCHEDULE_SECTION_HEADER_CLASS}>
              <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-2 text-amber-700">
                <CalendarDays className="h-4 w-4" />
              </div>
              <h3 className={SCHEDULE_SECTION_TITLE_CLASS}>Schedule Timing and Priority</h3>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {triggerType === MaintenanceTriggerType.ODOMETER && (
                <div>
                  <label htmlFor="schedule-estimated-due-date" className={SCHEDULE_FIELD_LABEL_CLASS}>
                    Estimated due date
                  </label>
                  <input
                    id="schedule-estimated-due-date"
                    type="text"
                    readOnly
                    disabled
                    value={odometerEstimate?.estimatedDueDate
                      ? new Date(`${odometerEstimate.estimatedDueDate}T00:00:00+08:00`).toLocaleDateString(
                          "en-PH",
                          { timeZone: "Asia/Manila", dateStyle: "medium" },
                        )
                      : ""}
                    placeholder={odometerEstimateLoading ? "Calculating estimate…" : "Estimate unavailable"}
                    aria-describedby="schedule-estimated-due-date-help"
                    className={SCHEDULE_FIELD_CONTROL_CLASS}
                  />
                  <p id="schedule-estimated-due-date-help" className="mt-1 text-xs text-[var(--color-text-secondary)]">
                    {odometerEstimateLoading
                      ? "Calculating from recent odometer readings…"
                      : odometerEstimate
                        ? `Estimated at ${odometerEstimate.dueOdometer.toLocaleString("en-PH")} km, based on ${odometerEstimate.historyCount} readings.`
                        : odometerEstimateError
                          ? odometerEstimateError
                        : estimatedDueOdometer == null || !vehicleId
                          ? "Select a vehicle and enter an interval to calculate an estimate."
                          : vehicles.find((vehicle) => vehicle.value === vehicleId)?.odometer != null &&
                              estimatedDueOdometer <= (vehicles.find((vehicle) => vehicle.value === vehicleId)?.odometer ?? 0)
                            ? "The odometer threshold has already been reached."
                            : "At least 3 increasing odometer readings across 30 days, including the current reading, are needed."}
                  </p>
                </div>
              )}
              {triggerType === MaintenanceTriggerType.TIME && (
                <div>
                  <label htmlFor="schedule-due-date" className={SCHEDULE_FIELD_LABEL_CLASS}>Due Date *</label>
                  <input id="schedule-due-date" type="date" required value={targetDueDate}
                    min={internalStartDate}
                    onChange={(event) => {
                      setDueDateTouched(true);
                      setTargetDueDate(event.target.value);
                    }}
                    aria-invalid={Boolean(targetDueDateError)} aria-describedby="schedule-due-date-error"
                    className={SCHEDULE_FIELD_CONTROL_CLASS} />
                  {targetDueDateError && <p id="schedule-due-date-error" role="alert" className="mt-1 text-sm text-red-600">{targetDueDateError}</p>}
                </div>
              )}
              <div>
                <label htmlFor="schedule-priority" className={SCHEDULE_FIELD_LABEL_CLASS}>Work-order priority</label>
                <FormSelect
                  id="schedule-priority"
                  value={priority}
                  options={Object.values(MaintenancePriority).map((value) => ({
                    value,
                    label: maintenancePriorityLabels[value],
                  }))}
                  onChange={(value) => setPriority(value as MaintenancePriority)}
                  placeholder="Select priority"
                />
              </div>
            </div>
          </section>
          {mileageError && !startingReferenceReadingError && !maintenanceIntervalError && <p role="alert" className="order-5 text-sm text-red-600">{mileageError}</p>}
          {intervalError && <p role="alert" className="order-5 text-sm text-red-600">{intervalError}</p>}
          {/* Vehicle Information */}
          <section className={`order-2 ${SCHEDULE_SECTION_CLASS}`}>
            <div className={SCHEDULE_SECTION_HEADER_CLASS}>
              <div className="rounded-2xl border border-[var(--color-status-info)]/30 bg-[var(--color-status-info)]/10 p-2 text-[#0369a1]">
                <Wrench className="h-4 w-4" />
              </div>
              <div>
                <h3 className={SCHEDULE_SECTION_TITLE_CLASS}>Vehicle Information</h3>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="schedule-vehicle" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Vehicle *
                </label>
                <SearchableSelect
                    id="schedule-vehicle"
                    options={availableVehicles.map((vehicle) => ({
                      value: vehicle.value,
                      label: vehicle.label,
                    }))}
                    value={vehicleId}
                    onChange={(nextVehicleId) => {
                      const selectedVehicle = vehicles.find(
                        (vehicle) => vehicle.value === nextVehicleId,
                      );
                      setVehicleId(nextVehicleId);
                      setOdometerReading(
                        selectedVehicle?.odometer !== undefined
                          ? String(selectedVehicle.odometer)
                          : "",
                      );
                      setStartingReferenceReadingKm(
                        selectedVehicle?.odometer !== undefined
                          ? String(selectedVehicle.odometer)
                          : "",
                      );
                    }}
                    placeholder={
                      availableVehicles.length > 0
                        ? "Search registered vehicles"
                        : "No vehicles available"
                    }
                    disabled={availableVehicles.length === 0}
                    className={SCHEDULE_FIELD_CONTROL_CLASS}
                  />
              </div>
              <div className="flex gap-4">
                <div className="flex-1">
                  <label htmlFor="schedule-odometer-reading" className={SCHEDULE_FIELD_LABEL_CLASS}>
                    Starting odometer (km) *
                  </label>
                <input
                    id="schedule-odometer-reading"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]+"
                    title="Enter a whole number of kilometers."
                    required
                    placeholder="e.g., 12000"
                    value={odometerReading}
                    disabled
                    aria-describedby="schedule-odometer-reading-help"
                    onChange={(e) =>
                      setOdometerReading(
                        e.target.value,
                      )
                    }
                    className={SCHEDULE_FIELD_CONTROL_CLASS}
                  />
                  <p id="schedule-odometer-reading-help" className="mt-1 text-xs text-[var(--color-text-secondary)]">Taken from the selected vehicle record. Update the vehicle record if this reading is incorrect.</p>
                </div>
              </div>

              <div>
                  <label htmlFor="schedule-garage" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Garage (assigned to vehicle)
                </label>
                <input
                  id="schedule-garage"
                  readOnly
                  disabled
                  value={selectedGarageName}
                  aria-describedby="schedule-garage-help"
                  className={SCHEDULE_FIELD_CONTROL_CLASS}
                />
                <p
                  id="schedule-garage-help"
                  className="mt-1 text-xs text-[var(--color-text-secondary)]"
                >
                  Garage assignment comes from the vehicle record.
                </p>
              </div>

              <div>
                <label htmlFor="schedule-account-type" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Account type *
                </label>
                <FormSelect
                  id="schedule-account-type"
                  value={accountType}
                  options={ACCOUNT_TYPE_OPTIONS.map((option) => ({
                    value: option,
                    label: accountTypeLabels[option],
                  }))}
                  onChange={(value) => {
                    setAccountType(value as AccountType);
                    if (value !== AccountType.OUTSOURCED) {
                      setOutsourcedProvider("");
                    }
                  }}
                  placeholder="Select account type"
                  required
                />
              </div>

              {accountType === AccountType.OUTSOURCED ? (
                <div>
                  <label htmlFor="schedule-provider" className="mb-1.5 block text-sm font-medium text-[var(--color-text-secondary)]">
                    Outsourced company / service provider *
                  </label>
                  <SearchableSelect
                    id="schedule-provider"
                    options={outsourcedProviders
                      .filter((provider) => provider.isActive || provider.name === outsourcedProvider)
                      .map((provider) => ({
                        value: provider.name,
                        label: `${provider.name}${provider.isActive ? "" : " (inactive)"}`,
                      }))}
                    value={outsourcedProvider}
                    onChange={setOutsourcedProvider}
                    placeholder="Search registered providers"
                    className={SCHEDULE_FIELD_CONTROL_CLASS}
                  />
                  {outsourcedProviders.filter((provider) => provider.isActive).length === 0 && (
                    <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Operations must register an active provider before outsourced work can be scheduled.</p>
                  )}
                </div>
              ) : null}

            </div>
          </section>

          {/* Schedule Trigger */}
          <section className={`order-3 ${SCHEDULE_SECTION_CLASS}`}>
            <div className={SCHEDULE_SECTION_HEADER_CLASS}>
              <div className="rounded-2xl border border-violet-400/30 bg-violet-400/10 p-2 text-violet-700">
                <Clock3 className="h-4 w-4" />
              </div>
              <div>
                <h3 className={SCHEDULE_SECTION_TITLE_CLASS}>Schedule Trigger</h3>
              </div>
            </div>
            <fieldset className="mb-5">
              <legend className="sr-only">Schedule trigger</legend>
              <div className="flex flex-wrap gap-3">
              {(
                [
                  { value: MaintenanceTriggerType.ODOMETER, label: "Odometer-Based" },
                  { value: MaintenanceTriggerType.TIME, label: maintenanceTriggerTypeLabels[MaintenanceTriggerType.TIME] },
                  { value: MaintenanceTriggerType.MANUAL, label: maintenanceTriggerTypeLabels[MaintenanceTriggerType.MANUAL] },
                ] as const
              ).map((option) => (
                <label
                  key={option.value}
                  className={`group flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                    triggerType === option.value
                      ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)]/10 text-[var(--color-brand-primary)]"
                      : "border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)] hover:border-[var(--color-brand-primary)]/50 hover:bg-[var(--color-card-bg-hover)]"
                  } focus-within:ring-2 focus-within:ring-[var(--color-brand-primary)]/40 focus-within:ring-offset-2`}
                >
                  <input
                    type="radio"
                    name="trigger"
                    value={option.value}
                    checked={triggerType === option.value}
                    onChange={() => setTriggerType(option.value)}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      triggerType === option.value
                        ? "border-[var(--color-brand-primary)] bg-white"
                        : "border-[var(--color-border)] bg-[var(--color-input-bg)] group-hover:border-[var(--color-brand-primary)]/60"
                    }`}
                  >
                    {triggerType === option.value ? (
                      <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-brand-primary)]" />
                    ) : null}
                  </span>
                  {option.label}
                </label>
              ))}
            </div>
            </fieldset>

            {triggerType === MaintenanceTriggerType.ODOMETER && (
              <fieldset className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4">
                <legend className="px-1 text-sm font-bold text-[var(--color-text-primary)]">
                  Interval and buffer source
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label
                    className={`flex items-start gap-3 rounded-lg border p-3 ${
                      odometerMileageMode === "DEFAULT"
                        ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)]/5"
                        : "border-[var(--color-border)]"
                    } ${
                      resolvedMaintenanceDefault
                        ? "cursor-pointer"
                        : "cursor-not-allowed opacity-60"
                    }`}
                  >
                    <input
                      type="radio"
                      name="odometer-mileage-mode"
                      value="DEFAULT"
                      checked={odometerMileageMode === "DEFAULT"}
                      disabled={
                        maintenanceDefaultsLoading ||
                        !resolvedMaintenanceDefault
                      }
                      onChange={() => {
                        if (!resolvedMaintenanceDefault) return;
                        setOdometerMileageModeTouched(true);
                        setOdometerMileageMode("DEFAULT");
                        setIntervalKm(
                          String(resolvedMaintenanceDefault.intervalKm),
                        );
                        setBufferDistanceKm(
                          String(resolvedMaintenanceDefault.bufferDistanceKm),
                        );
                      }}
                      className="mt-1 h-4 w-4 accent-[var(--color-brand-primary)]"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[var(--color-text-primary)]">
                        Use vehicle default
                      </span>
                      <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">
                        {maintenanceDefaultsLoading
                          ? "Loading defaults…"
                          : resolvedMaintenanceDefault
                            ? `${resolvedMaintenanceDefault.source}: ${resolvedMaintenanceDefault.intervalKm.toLocaleString()} km interval, ${resolvedMaintenanceDefault.bufferDistanceKm.toLocaleString()} km buffer`
                            : "No applicable default is configured."}
                      </span>
                    </span>
                  </label>
                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                      odometerMileageMode === "CUSTOM"
                        ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)]/5"
                        : "border-[var(--color-border)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="odometer-mileage-mode"
                      value="CUSTOM"
                      checked={odometerMileageMode === "CUSTOM"}
                      onChange={() => {
                        setOdometerMileageModeTouched(true);
                        setOdometerMileageMode("CUSTOM");
                      }}
                      className="mt-1 h-4 w-4 accent-[var(--color-brand-primary)]"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[var(--color-text-primary)]">
                        Custom for this schedule
                      </span>
                      <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">
                        Enter both values below. This does not change vehicle defaults.
                      </span>
                    </span>
                  </label>
                </div>
                {maintenanceDefaultsError && (
                  <p role="alert" className="mt-3 text-sm text-red-600">
                    {maintenanceDefaultsError}
                  </p>
                )}
                {!maintenanceDefaultsLoading &&
                  !resolvedMaintenanceDefault &&
                  !maintenanceDefaultsError &&
                  vehicleId &&
                  checklistTemplate && (
                    <p className="mt-3 text-xs text-[var(--color-text-secondary)]">
                      No defaults are configured for this vehicle and checklist
                      type. Enter Custom values to continue.
                    </p>
                  )}
              </fieldset>
            )}

            {triggerType === MaintenanceTriggerType.ODOMETER && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:items-start mb-4">
              <div
                className="flex h-full flex-col"
              >
                <label htmlFor="schedule-interval-km" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Interval (km) *
                </label>
                <input
                  id="schedule-interval-km"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  title="Enter a whole number of kilometers."
                  required
                  placeholder="e.g., 5000"
                  value={effectiveIntervalKm}
                  aria-invalid={showMaintenanceIntervalError}
                  aria-describedby={showMaintenanceIntervalError ? "schedule-interval-km-error" : undefined}
                  onChange={(e) => {
                    setIntervalFieldTouched(true);
                    setIntervalKm(e.target.value)
                  }}
                  disabled={odometerMileageMode === "DEFAULT"}
                  className={`${SCHEDULE_FIELD_CONTROL_CLASS} ${odometerMileageMode === "DEFAULT" ? "text-[var(--color-text-secondary)]" : ""}`}
                />
                {showMaintenanceIntervalError && (
                  <p id="schedule-interval-km-error" role="alert" className="mt-1 text-sm text-red-600">
                    {maintenanceIntervalError}
                  </p>
                )}
              </div>
              <div
                className="flex h-full flex-col"
              >
                <label htmlFor="schedule-buffer-km" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Buffer distance (km) *
                </label>
                <input
                  id="schedule-buffer-km"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  title="Enter a whole number of kilometers."
                  required
                  placeholder="e.g., 500"
                  value={effectiveBufferDistanceKm}
                  onChange={(e) =>
                    setBufferDistanceKm(
                      e.target.value,
                    )
                  }
                  disabled={odometerMileageMode === "DEFAULT"}
                  className={`${SCHEDULE_FIELD_CONTROL_CLASS} ${odometerMileageMode === "DEFAULT" ? "text-[var(--color-text-secondary)]" : ""}`}
                />
              </div>
              <div
                className="flex h-full flex-col"
              >
                <label htmlFor="schedule-starting-reference-reading" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Starting reference reading (km) *
                </label>
                <input
                  id="schedule-starting-reference-reading"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  title="Enter a whole number of kilometers."
                  required
                  placeholder="e.g., 12000"
                  value={startingReferenceReadingKm}
                  disabled
                  aria-invalid={Boolean(startingReferenceReadingError)}
                  aria-describedby={startingReferenceReadingError ? "schedule-starting-reference-reading-error" : undefined}
                  onChange={(e) =>
                    setStartingReferenceReadingKm(
                      e.target.value,
                    )
                  }
                  className={SCHEDULE_FIELD_CONTROL_CLASS}
                />
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">The schedule reference is set from the saved schedule or the vehicle reading.</p>
                {startingReferenceReadingError && (
                  <p id="schedule-starting-reference-reading-error" role="alert" className="mt-1 text-sm text-red-600">
                    {startingReferenceReadingError}
                  </p>
                )}
              </div>
            </div>

            )}
            {triggerType === MaintenanceTriggerType.TIME && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Repeat every *
                </label>
                <div className="relative">
                  <input aria-label="Time interval value" type="text" inputMode="numeric" pattern="[0-9]+" title="Enter a whole number of days or months." required
                    value={timeIntervalValue} onChange={(event) => setTimeIntervalValue(event.target.value)}
                    className="mb-2 w-full rounded border border-[var(--color-border)] bg-[var(--color-input-bg)] p-2" />
                  <FormSelect
                    id="schedule-time-interval-unit"
                    value={timeIntervalUnit}
                    options={[
                      { value: "DAYS", label: "Days" },
                      { value: "MONTHS", label: "Months" },
                    ]}
                    onChange={(value) => setTimeIntervalUnit(value as "DAYS" | "MONTHS")}
                    placeholder="Select unit"
                  ariaLabel="Time interval unit"
                  />
                </div>
              </div>
              <p className="self-center text-sm text-[var(--color-text-secondary)]">
                The reference date is calculated from the due date and this interval.
              </p>
            </div>
            )}
            {triggerType === MaintenanceTriggerType.MANUAL && (
              <div className="max-w-xl">
                <label htmlFor="schedule-due-date" className={SCHEDULE_FIELD_LABEL_CLASS}>Due Date *</label>
                <DatePicker
                  id="schedule-due-date"
                  value={targetDueDate}
                  minDate={internalStartDate}
                  onChange={(value) => {
                    setDueDateTouched(true);
                    setTargetDueDate(value);
                  }}
                  className="max-w-xl"
                />
                {targetDueDateError && <p id="schedule-due-date-error" role="alert" className="mt-1 text-sm text-red-600">{targetDueDateError}</p>}
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Set the planned service date. Manual schedules do not repeat automatically.</p>
              </div>
            )}
          </section>

          {/* Maintenance Details */}
          <section className={`order-1 ${SCHEDULE_SECTION_CLASS}`}>
            <div className={SCHEDULE_SECTION_HEADER_CLASS}>
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-2 text-emerald-700">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <h3
                  data-autofocus
                  tabIndex={-1}
                  className={SCHEDULE_SECTION_TITLE_CLASS}
                >
                  Maintenance Details
                </h3>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <p className={SCHEDULE_FIELD_LABEL_CLASS}>Vehicle return estimate</p>
                <p
                  id="schedule-expected-return-date"
                  className={`${SCHEDULE_FIELD_CONTROL_CLASS} flex items-center bg-slate-50 text-[var(--color-text-secondary)]`}
                  role="status"
                >
                  {expectedReturnDate
                    ? new Date(`${expectedReturnDate}T00:00:00+08:00`).toLocaleDateString(
                        "en-PH",
                        { year: "numeric", month: "short", day: "numeric" },
                      )
                    : odometerEstimateLoading
                      ? "Calculating estimate…"
                      : "Not estimated"}
                </p>
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  Uses the Due Date or odometer estimate. An existing estimate is kept if a new prediction is unavailable.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="schedule-checklist-template" className={SCHEDULE_FIELD_LABEL_CLASS}>
                  Checklist template *
                </label>
                <div className="relative">
                  <FormSelect
                    id="schedule-checklist-template"
                    value={checklistTemplate}
                    disabled={isTemplatesLoading}
                    options={[
                      ...(checklistTemplate && !templateExists
                        ? [{ value: checklistTemplate, label: checklistTemplate }]
                        : []),
                      ...(Object.keys(templates) as ChecklistTemplateName[]).map((type) => {
                        const hasChecklistItems = selectableTemplateNames.includes(type);
                        return {
                          value: type,
                          label: `${type}${hasChecklistItems ? "" : " (No checklist items)"}`,
                          disabled: !hasChecklistItems,
                        };
                      }),
                    ]}
                    onChange={setChecklistTemplateName}
                    placeholder={isTemplatesLoading
                      ? "Loading templates…"
                      : selectableTemplateNames.length === 0
                        ? "No templates with checklist items available"
                        : "Select a checklist template"}
                    required
                  />
                </div>
              </div>
              <div>
              <label htmlFor="schedule-assigned-mechanic" className={SCHEDULE_FIELD_LABEL_CLASS}>
                Assigned mechanic *
              </label>
              <div
                className="relative"
                onPointerDownCapture={() => {
                  if (mechanics.length === 0 && !assignedMechanic) {
                    notifyDisabledField("Assigned mechanic is disabled because no mechanic users are available.");
                  }
                }}
              >
                <SearchableSelect
                  id="schedule-assigned-mechanic"
                  options={[
                    ...(assignedMechanic && !mechanicExists
                      ? [{ value: assignedMechanic, label: assignedMechanic }]
                      : []),
                    ...mechanics.map((mechanic) => ({
                      value: mechanic.name,
                      label: mechanic.name,
                    })),
                  ]}
                  value={assignedMechanic}
                  disabled={mechanics.length === 0 && !assignedMechanic}
                  onChange={setAssignedMechanic}
                  placeholder={mechanics.length > 0 ? "Search mechanics" : "No mechanics available"}
                  className={SCHEDULE_FIELD_CONTROL_CLASS}
                />
              </div>
            </div>

            <div>
              <label htmlFor="schedule-chief-mechanic" className={SCHEDULE_FIELD_LABEL_CLASS}>
                Chief mechanic
              </label>
              <div
                className="relative"
                onPointerDownCapture={() => {
                  if (chiefMechanics.length === 0 && !chiefMechanic) {
                    notifyDisabledField("Chief mechanic is disabled because no chief mechanic users are available.");
                  }
                }}
              >
                <SearchableSelect
                  id="schedule-chief-mechanic"
                  options={[
                    ...(chiefMechanic && !chiefMechanics.some(
                      (mechanic) => mechanic.id === chiefMechanicId || mechanic.name === chiefMechanic,
                    )
                      ? [{
                          value: chiefMechanicId || chiefMechanic,
                          label: chiefMechanic,
                        }]
                      : []),
                    ...chiefMechanics.map((mechanic) => ({
                      value: mechanic.id,
                      label: mechanic.name,
                    })),
                  ]}
                  value={chiefMechanicId || chiefMechanic}
                  disabled={isChiefMechanicsLoading || (chiefMechanics.length === 0 && !chiefMechanic)}
                  onChange={(val) => {
                    const selected = chiefMechanics.find((cm) => cm.id === val || cm.name === val);
                    if (selected) {
                      setChiefMechanicId(selected.id);
                      setChiefMechanic(selected.name);
                    } else {
                      setChiefMechanicId(val);
                      setChiefMechanic(val);
                    }
                  }}
                  placeholder={
                    isChiefMechanicsLoading
                      ? "Loading chief mechanics"
                      : chiefMechanics.length > 0
                        ? "Search chief mechanics"
                        : "No chief mechanics available"
                  }
                  className={SCHEDULE_FIELD_CONTROL_CLASS}
                />
              </div>
            </div>
            </div>
          </section>

          {/* Work Order Checklist Preview */}
          <section className={`order-6 ${SCHEDULE_SECTION_CLASS}`}>
            <div className={SCHEDULE_SECTION_HEADER_CLASS}>
              <div className="rounded-2xl border border-[var(--color-status-info)]/30 bg-[var(--color-status-info)]/10 p-2 text-[#0369a1]">
                <ClipboardCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className={SCHEDULE_SECTION_TITLE_CLASS}>Work Order Checklist Preview</h3>
              </div>
            </div>
            <div className="max-w-4xl rounded-xl border border-[var(--color-border)] bg-[var(--color-input-bg)] p-3 sm:p-4">
              <h3 className="mb-2 text-sm font-bold text-[var(--color-text-primary)]">
                Work Order Checklist
              </h3>
              <p className="mb-3 text-sm text-[var(--color-text-secondary)]">
                This work order checklist template will be attached to the work
                order based on the selected Checklist Template (
                {checklistTemplate || "No template selected"}
                ).
              </p>
              <ul className="space-y-1" aria-label="Checklist items">
                {Object.prototype.hasOwnProperty.call(
                  templates,
                  checklistTemplate,
                ) && templates[checklistTemplate]?.length > 0 ? (
                  templates[checklistTemplate].map((item) => (
                    <li key={item.id} className="flex items-start gap-2.5 rounded-lg px-1 py-1">
                      <span aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-card-bg)]" />
                      <span className="text-sm leading-5 text-[var(--color-text-secondary)]">
                        {item.text}
                      </span>
                    </li>
                  ))
                ) : (
                  <li className="list-none px-1 py-1 text-sm italic text-[var(--color-text-secondary)]">
                    No checklist items defined for this type.
                  </li>
                )}
              </ul>
            </div>
          </section>
        </div>

        {/* Footer */}
      </Modal>

      <Modal
        isOpen={bmsUnavailableReview !== null}
        title="BMS booking check unavailable"
        message="VMMS can still save this schedule. It will be marked as awaiting BMS confirmation, and VMMS will retry the hold automatically."
        onClose={() => !isSaving && setBmsUnavailableReview(null)}
        size="sm"
        busy={isSaving}
        closeDisabled={isSaving}
        closeOnOverlay={!isSaving}
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" disabled={isSaving} onClick={() => setBmsUnavailableReview(null)}>Keep editing</Button>
            <Button
              type="button"
              disabled={isSaving || !bmsUnavailableReview}
              loading={isSaving}
              onClick={() => {
                const review = bmsUnavailableReview;
                if (!review) return;
                setBmsUnavailableReview(null);
                void saveSchedule(review.options);
              }}
            >
              Save schedule and retry BMS
            </Button>
          </div>
        )}
      >
        {bmsUnavailableReview && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
            {bmsUnavailableReview.message}
          </p>
        )}
      </Modal>

      <Modal
        isOpen={bmsPreviewReview !== null}
        title="Check BMS bookings before scheduling"
        message="This read-only check shows the truck's bookings. Maintenance takes priority; BMS handles affected bookings after the maintenance dates are confirmed."
        onClose={() => setBmsPreviewReview(null)}
        size="md"
        closeOnOverlay={false}
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBmsPreviewReview(null)} disabled={isSaving}>Back to schedule</Button>
            <Button type="button" disabled={isSaving || !isFormComplete} loading={isSaving} onClick={() => void handleSaveSchedule(undefined, true)}>
              Reserve dates and save
            </Button>
          </div>
        )}
      >
        {bmsPreviewReview && (
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-secondary)]">
              <span className="font-semibold text-[var(--color-text-primary)]">{vehicleId}</span> · {bmsPreviewReview.startDate} through {bmsPreviewReview.endDate}
            </p>
            <div className="rounded-lg border border-[var(--color-border)] px-3 py-2.5">
              <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Upcoming BMS schedule</h3>
              {bmsPreviewReview.schedule.items.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">No upcoming BMS assignments were returned.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--color-divider)] text-sm">
                  {bmsPreviewReview.schedule.items.slice(0, 10).map((item, index) => (
                    <li key={`${String(item.bookingNumber ?? item.jobOrderNumber ?? "assignment")}-${index}`} className="py-2 text-[var(--color-text-secondary)]">
                      <span className="font-medium text-[var(--color-text-primary)]">{String(item.bookingNumber ? `Booking ${item.bookingNumber}` : item.jobOrderNumber ? `Job ${item.jobOrderNumber}` : "BMS assignment")}</span>
                      {item.serviceDate ? ` · ${String(item.serviceDate)}` : ""}{item.dispatchTime ? ` ${String(item.dispatchTime)}` : ""}{item.status ? ` · ${String(item.status)}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              {bmsPreviewReview.schedule.items.length > 10 && <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Showing the first 10 of {bmsPreviewReview.schedule.items.length} assignments.</p>}
            </div>
            <div className="rounded-lg border border-[var(--color-border)] px-3 py-2.5">
              <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Bookings in the selected dates</h3>
              {bmsPreviewReview.dateCheck.conflicts.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">No bookings or maintenance blocks were returned for this date range.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--color-divider)] text-sm">
                  {bmsPreviewReview.dateCheck.conflicts.map((conflict, index) => (
                    <li key={`${conflict.bookingNumber ?? conflict.jobOrderNumber ?? "conflict"}-${index}`} className="py-2">
                      <span className="font-medium text-[var(--color-text-primary)]">{conflict.bookingNumber ? `Booking ${conflict.bookingNumber}` : conflict.jobOrderNumber ? `Job ${conflict.jobOrderNumber}` : "Maintenance block"}</span>
                      <span className="text-[var(--color-text-secondary)]"> · {conflict.serviceDate}{conflict.dispatchTime ? ` ${conflict.dispatchTime}` : ""} · {conflict.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Bookings do not block this VMMS schedule. BMS reserves the maintenance dates first and flags affected bookings for rescheduling after VMMS confirms the maintenance. This preview does not change bookings.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={bmsConflictReview !== null}
        title="Bookings overlap this maintenance window"
        message="BMS found bookings or maintenance blocks inside the selected dates. Review them before continuing."
        onClose={() => undefined}
        size="md"
        closeOnOverlay={false}
        closeOnEscape={false}
        closeDisabled
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isSaving}
              onClick={() => {
                const review = bmsConflictReview;
                if (!review) return;
                if (!review.bmsHoldRequestId) {
                  setBmsConflictReview(null);
                  return;
                }
                setIsSaving(true);
                void releaseBmsMaintenanceHold(review.bmsHoldRequestId)
                  .then(() => {
                    setBmsConflictReview(null);
                    setToast({ type: "info", message: "BMS booking hold release was queued. Review the dates before saving again." });
                  })
                  .catch((error: unknown) => setToast({ type: "error", message: error instanceof Error ? error.message : "Could not release the BMS hold." }))
                  .finally(() => setIsSaving(false));
              }}
            >Change dates</Button>
            {bmsConflictReview?.bmsHoldRequestId && bmsConflictReview.bmsScheduleId && bmsConflictReview.bmsConflictAcknowledgement && (
              <Button
                type="button"
                disabled={isSaving || !isFormComplete}
                loading={isSaving}
                onClick={() => {
                  if (!bmsConflictReview) return;
                  void handleSaveSchedule({
                    bmsScheduleId: bmsConflictReview.bmsScheduleId,
                    bmsHoldRequestId: bmsConflictReview.bmsHoldRequestId,
                    bmsConflictAcknowledgement: bmsConflictReview.bmsConflictAcknowledgement,
                  });
                }}
              >Review and continue</Button>
            )}
          </div>
        )}
      >
        {bmsConflictReview && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--color-text-secondary)]">
              Continuing confirms the maintenance block. BMS flags affected bookings for rescheduling; Operations should coordinate replacement dates with dispatch. Bookings are not cancelled.
            </p>
            <ul className="divide-y divide-[var(--color-divider)] rounded-lg border border-[var(--color-border)]">
              {bmsConflictReview.conflicts.map((conflict, index) => (
                <li key={`${conflict.bookingNumber ?? conflict.jobOrderNumber ?? "booking"}-${index}`} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-2">
                  <span className="font-medium text-[var(--color-text-primary)]">
                    {conflict.bookingNumber ? `Booking ${conflict.bookingNumber}` : conflict.jobOrderNumber ? `Job ${conflict.jobOrderNumber}` : "BMS booking"}
                  </span>
                  <span className="text-[var(--color-text-secondary)]">
                    {conflict.serviceDate}{conflict.dispatchTime ? ` · ${conflict.dispatchTime}` : ""} · {conflict.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(duplicateSchedule)}
        title="Existing Maintenance Schedule"
        onClose={() => setDuplicateSchedule(null)}
        size="md"
        closeDisabled={isSaving}
        closeOnOverlay={false}
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { setDuplicateSchedule(null); onClose(); }} disabled={isSaving}>Cancel</Button>
            <Button type="button" variant="secondary" onClick={() => setDuplicateSchedule(null)} disabled={isSaving}>Continue Editing</Button>
          </div>
        )}
      >
        {duplicateSchedule && <div className="space-y-2 text-sm text-[var(--color-text-secondary)]">
          <p>A pending schedule of this type already exists for this truck.</p>
          <p>
            <span className="font-semibold text-[var(--color-text-primary)]">{duplicateSchedule.vehicleId}</span>{" "}
            using <span className="font-semibold text-[var(--color-text-primary)]">{duplicateSchedule.title}</span>{" "}
            on <span className="font-semibold text-[var(--color-text-primary)]">{duplicateSchedule.date}</span>.
          </p>
        </div>}
      </Modal>
    </>
  );
}
