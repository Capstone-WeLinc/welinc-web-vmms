import { useState, type FormEvent } from "react";
import { Button, Modal } from "../../../components/ui";
import type { MaintenanceLogEditValues } from "../../../lib/api/maintenanceService";

type EditLog = {
  logNumber: string;
  class: "Repair" | "Preventive";
  odometerReading: number;
  laborCost: number;
  partsCost: number;
  remarks: string;
};

interface EditModalProps {
  log: EditLog | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (values: MaintenanceLogEditValues) => Promise<void>;
}

const inputClass = "mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]";

export default function EditModal({ log, isSaving, onClose, onSave }: EditModalProps) {
  const [maintenanceClass, setMaintenanceClass] = useState<"REPAIR" | "PREVENTIVE">(
    log?.class === "Repair" ? "REPAIR" : "PREVENTIVE",
  );
  const [remarks, setRemarks] = useState(log?.remarks === "N/A" ? "" : log?.remarks ?? "");
  const [odometer, setOdometer] = useState(String(log?.odometerReading ?? ""));
  const [laborCost, setLaborCost] = useState(String(log?.laborCost ?? ""));

  if (!log) return null;

  const parsedOdometer = Number(odometer);
  const parsedLabor = Number(laborCost);
  const valid = Boolean(remarks.trim()) && Number.isSafeInteger(parsedOdometer) && parsedOdometer > 0 &&
    Number.isFinite(parsedLabor) && parsedLabor >= 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || isSaving) return;
    await onSave({
      maintenanceClass,
      maintenanceRemarks: remarks.trim(),
      serviceOdometerReading: parsedOdometer,
      laborCost: parsedLabor,
    });
  };

  return (
    <Modal
      isOpen={Boolean(log)}
      title="Edit maintenance log"
      message={`${log.logNumber} · Save will relock this record.`}
      onClose={onClose}
      size="lg"
      className="max-w-xl"
      busy={isSaving}
      closeDisabled={isSaving}
      closeOnOverlay={!isSaving}
      footer={(
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button type="submit" form="maintenance-log-edit-form" disabled={!valid || isSaving} loading={isSaving}>
            {isSaving ? "Saving…" : "Save and relock"}
          </Button>
        </div>
      )}
    >
      <form id="maintenance-log-edit-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-[var(--color-text-primary)]">Maintenance type <span className="text-[var(--color-brand-danger)]">*</span>
            <select required className={inputClass} value={maintenanceClass} onChange={(event) => setMaintenanceClass(event.target.value as "REPAIR" | "PREVENTIVE")}>
              <option value="PREVENTIVE">Preventive</option>
              <option value="REPAIR">Repair</option>
            </select>
          </label>
          <label className="text-sm font-medium text-[var(--color-text-primary)]">Odometer at service (km) <span className="text-[var(--color-brand-danger)]">*</span>
            <input className={inputClass} type="number" min="1" step="1" required value={odometer} onChange={(event) => setOdometer(event.target.value)} />
          </label>
          <label className="text-sm font-medium text-[var(--color-text-primary)]">Labor cost (₱) <span className="text-[var(--color-brand-danger)]">*</span>
            <input className={inputClass} type="number" min="0" step="0.01" required value={laborCost} onChange={(event) => setLaborCost(event.target.value)} />
          </label>
          <div className="text-sm font-medium text-[var(--color-text-primary)]">Parts cost
            <div className={`${inputClass} font-normal`}>₱{log.partsCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>
        </div>

        <label className="mt-4 block text-sm font-medium text-[var(--color-text-primary)]">Description of work <span className="text-[var(--color-brand-danger)]">*</span>
          <textarea className={`${inputClass} min-h-28`} required maxLength={4000} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
        </label>
        <p className="mt-3 text-sm font-semibold text-[var(--color-text-primary)]">Computed total: ₱{(log.partsCost + (Number.isFinite(parsedLabor) ? parsedLabor : 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
      </form>
    </Modal>
  );
}
