export type ChecklistTemplateName = string;

export interface ChecklistItemTemplate {
  id: string;
  text: string;
  instruction?: string | null;
  expectedResult?: string | null;
  requiresNote?: boolean;
  requiresPhoto?: boolean;
  measurementLabel?: string | null;
  measurementUnit?: string | null;
  measurementMinimum?: number | null;
  measurementMaximum?: number | null;
}
