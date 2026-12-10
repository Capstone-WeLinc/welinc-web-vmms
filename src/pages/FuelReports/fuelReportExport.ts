export interface FuelReportExportActions {
  disabled: boolean;
  onPdf: () => void;
  onExcel: () => void;
  onCsv: () => void;
}

export type RegisterFuelReportExportActions = (
  actions: FuelReportExportActions | null,
) => void;
