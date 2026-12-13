export type ChecklistTemplateName = string;

export interface ChecklistItemTemplate {
  id: string;
  text: string;
  instruction?: string | null;
  expectedResult?: string | null;
  requiresNote?: boolean;
  requiresPhoto?: boolean;
}
