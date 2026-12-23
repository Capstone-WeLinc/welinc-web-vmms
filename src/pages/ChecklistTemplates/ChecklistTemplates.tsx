import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Plus,
  Trash2,
  GripVertical,
  Save,
  X,
} from "lucide-react";
import { buildRecordLifecycleActions } from "../../lib/utils/recordLifecycleActions";
import PageHeader from "../../components/PageHeader/PageHeader";
import {
  ActionButton,
  ActionMenu,
  Button,
  ConfirmationModal,
  DataTable,
  Modal,
  Pagination,
  SearchInput,
  ToastNotification,
} from "../../components/ui";
import {
  getChecklistTemplateRevisions,
  getChecklistTemplates,
  saveChecklistTemplates,
} from "../../lib/api/maintenanceService";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { useAuthStore } from "../../store/authStore";
import { canManageChecklistTemplates } from "../../lib/utils/permissions";

type ChecklistTemplateName = string;
const MAX_TEMPLATE_NAME_LENGTH = 80;
const MAX_CHECKLIST_ITEM_TEXT_LENGTH = 180;
const MAX_CHECKLIST_GUIDANCE_LENGTH = 500;

interface ChecklistItemTemplate {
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

const containerClasses = "space-y-6";

function revisionSummary(revisions: Awaited<ReturnType<typeof getChecklistTemplateRevisions>>) {
  const summary: Record<string, { version: number; historyCount: number }> = {};
  for (const revision of revisions) {
    const current = summary[revision.type] ?? { version: 0, historyCount: 0 };
    if (revision.isActive) current.version = revision.version;
    else current.historyCount += 1;
    summary[revision.type] = current;
  }
  return summary;
}

export default function ChecklistTemplates() {
  const itemsPerPage = 8;
  const currentUser = useAuthStore((state) => state.currentUser);
  const canManage = canManageChecklistTemplates(currentUser);
  const [templates, setTemplates] = useState<
    Record<ChecklistTemplateName, ChecklistItemTemplate[]>
  >({});
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [activeVersions, setActiveVersions] = useState<Record<string, { version: number; historyCount: number }>>({});
  const [selectedType, setSelectedType] = useState<ChecklistTemplateName>("");
  const [editingItems, setEditingItems] = useState<ChecklistItemTemplate[]>([]);
  const [isAddingType, setIsAddingType] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeNameError, setNewTypeNameError] = useState("");
  const [isAddTypeConfirmOpen, setIsAddTypeConfirmOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [itemFilter, setItemFilter] = useState("");
  const [templatePage, setTemplatePage] = useState(1);
  const [checklistPage, setChecklistPage] = useState(1);
  const [editingType, setEditingType] = useState<string | null>(null);
  const [editingTypeValue, setEditingTypeValue] = useState<string>("");
  const [editingTypeError, setEditingTypeError] = useState("");
  const [isEditingChecklist, setIsEditingChecklist] = useState(false);
  const [isPublishingChecklist, setIsPublishingChecklist] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [draftTemplateType, setDraftTemplateType] = useState<string | null>(null);
  const [draftPreviousTemplateType, setDraftPreviousTemplateType] = useState<string | null>(null);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [confirmDeleteType, setConfirmDeleteType] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ChecklistItemTemplate | null>(null);
  const [duplicateType, setDuplicateType] = useState<string | null>(null);
  const [duplicateTypeSource, setDuplicateTypeSource] = useState<string | null>(
    null,
  );
  const [openTemplateActionMenuId, setOpenTemplateActionMenuId] = useState<
    string | null
  >(null);
  const [toast, setToast] = useState<{
    type: "success" | "error" | "warning" | "info";
    message: string;
  } | null>(null);

  useEffect(() => {
    void getChecklistTemplates()
      .then((loadedTemplates) => {
        setTemplates(loadedTemplates);
        const availableTypes = Object.keys(loadedTemplates);
        const initialType = availableTypes.length > 0 ? availableTypes[0] : "";
        setSelectedType(initialType as ChecklistTemplateName);
        setEditingItems(initialType ? [...loadedTemplates[initialType]] : []);
      })
      .catch(() => {
        setTemplates({});
        setSelectedType("");
        setEditingItems([]);
      })
      .finally(() => setTemplatesLoading(false));
    void getChecklistTemplateRevisions()
      .then((revisions) => {
        setActiveVersions(revisionSummary(revisions));
      })
      .catch(() => setActiveVersions({}));

  }, []);

  usePageRefresh(async () => {
    const [loadedTemplates, revisions] = await Promise.all([getChecklistTemplates(), getChecklistTemplateRevisions()]);
    return () => {
      setTemplates(loadedTemplates);
      setActiveVersions(revisionSummary(revisions));
      const nextType = selectedType && loadedTemplates[selectedType]
        ? selectedType : (Object.keys(loadedTemplates)[0] as ChecklistTemplateName | undefined) ?? "";
      setSelectedType(nextType);
      setEditingItems(nextType ? [...loadedTemplates[nextType]] : []);
    };
  }, {
    ready: !templatesLoading,
    pageKey: selectedType,
    paused: Boolean(isEditingChecklist || isAddingType || editingType || isAddTypeConfirmOpen || confirmDeleteType || confirmDeleteItem || duplicateType),
  });

  useEffect(() => {
    const closeActionMenus = () => {
      setOpenTemplateActionMenuId(null);
    };
    document.addEventListener("click", closeActionMenus);
    return () => document.removeEventListener("click", closeActionMenus);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const handleAddItem = () => {
    if (!selectedType || !isEditingChecklist || isPublishingChecklist) return;
    const newItem: ChecklistItemTemplate = {
      id: Date.now().toString(),
      text: "",
      instruction: "",
      expectedResult: "",
      requiresNote: false,
      requiresPhoto: false,
      measurementLabel: "",
      measurementUnit: "",
      measurementMinimum: null,
      measurementMaximum: null,
    };
    setEditingItems((items) => [...items, newItem]);
    setChecklistPage(Math.ceil((editingItems.length + 1) / itemsPerPage));
  };

  const handleUpdateItem = (id: string, changes: Partial<ChecklistItemTemplate>) => {
    if (isPublishingChecklist) return;
    setEditingItems((items) =>
      items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );
  };

  const handleDeleteItem = (item: ChecklistItemTemplate) => {
    if (isPublishingChecklist) return;
    const isUnsavedItem = !(
      templates[selectedType] ?? []
    ).some((savedItem) => savedItem.id === item.id);
    const remainingItems = editingItems.filter(
      (currentItem) => currentItem.id !== item.id,
    );
    const hasRemainingNamedItem = remainingItems.some(
      (currentItem) => currentItem.text.trim() !== "",
    );
    const canRemoveBlankDraft = isUnsavedItem && item.text.trim() === "";

    if (!hasRemainingNamedItem && !canRemoveBlankDraft) {
      setToast({
        type: "warning",
        message: "A checklist template must contain at least one named item.",
      });
      return;
    }

    if (isUnsavedItem && item.text.trim() === "") {
      setEditingItems((items) =>
        items.filter((currentItem) => currentItem.id !== item.id),
      );
      return;
    }

    setConfirmDeleteItem(item);
  };

  const handleReorderItems = (draggedId: string, targetId: string) => {
    if (!isEditingChecklist || isPublishingChecklist) return;

    setEditingItems((items) => {
      const fromIndex = items.findIndex((item) => item.id === draggedId);
      const toIndex = items.findIndex((item) => item.id === targetId);

      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
        return items;
      }

      const updatedItems = [...items];
      const [movedItem] = updatedItems.splice(fromIndex, 1);
      updatedItems.splice(toIndex, 0, movedItem);
      return updatedItems;
    });
  };

  const handleCancelEditChecklist = () => {
    if (!selectedType || isPublishingChecklist) return;

    if (draftTemplateType === selectedType) {
      const nextTemplates = { ...templates };
      delete nextTemplates[selectedType];
      const nextType = draftPreviousTemplateType && nextTemplates[draftPreviousTemplateType]
        ? draftPreviousTemplateType
        : Object.keys(nextTemplates)[0] ?? "";
      setTemplates(nextTemplates);
      setSelectedType(nextType);
      setEditingItems(nextType ? [...nextTemplates[nextType]] : []);
      setDraftTemplateType(null);
      setDraftPreviousTemplateType(null);
      setIsEditingChecklist(false);
      return;
    }

    setEditingItems([...templates[selectedType] ?? []]);
    setIsEditingChecklist(false);
  };

  const handleSave = async () => {
    if (!canSaveTemplate || isPublishingChecklist) return;

    const saveableItems = editingItems
      .filter((item) => item.text.trim() !== "")
      .map((item) => ({
        ...item,
        text: item.text.trim(),
        instruction: item.instruction?.trim() ?? "",
        expectedResult: item.expectedResult?.trim() ?? "",
      }));
    const newTemplates = {
      ...templates,
      [selectedType]: saveableItems,
    };
    setIsPublishingChecklist(true);
    try {
      const publishedTemplates = await saveChecklistTemplates(newTemplates);
      const savedTemplates = {
        ...newTemplates,
        [selectedType]: publishedTemplates[selectedType] ?? saveableItems,
      };
      setTemplates(savedTemplates);
      setEditingItems(savedTemplates[selectedType]);
      setIsEditingChecklist(false);
      setSaveConfirmOpen(false);
      setDraftTemplateType(null);
      setDraftPreviousTemplateType(null);

      try {
        const revisions = await getChecklistTemplateRevisions();
        setActiveVersions(revisionSummary(revisions));
        setToast({ type: "success", message: `Published a new ${selectedType} checklist version. Existing work orders retain their assigned version.` });
      } catch (error) {
        console.error("Checklist published, but version history could not be refreshed", error);
        setToast({ type: "warning", message: `Published the ${selectedType} checklist, but could not refresh its version history.` });
      }
    } catch (error) {
      console.error("Failed to publish checklist changes", error);
      setToast({
        type: "error",
        message: error instanceof Error
          ? `Could not publish checklist changes: ${error.message}`
          : "Could not publish checklist changes. Please retry.",
      });
    } finally {
      setIsPublishingChecklist(false);
    }
  };

  const handleRequestAddType = () => {
    const trimmed = newTypeName.trim();
    if (!trimmed) {
      setNewTypeNameError("Template name is required.");
      return;
    }
    if (trimmed.length > MAX_TEMPLATE_NAME_LENGTH) {
      setNewTypeNameError(`Template names must be ${MAX_TEMPLATE_NAME_LENGTH} characters or fewer.`);
      return;
    }
    setNewTypeNameError("");

    const existingType = Object.keys(templates).find(
      (type) => type.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existingType) {
      setDuplicateType(existingType);
      setDuplicateTypeSource(null);
      return;
    }

    setIsAddTypeConfirmOpen(true);
  };

  const handleConfirmAddType = () => {
    const trimmed = newTypeName.trim();
    if (!trimmed) {
      setIsAddTypeConfirmOpen(false);
      return;
    }

    const existingType = Object.keys(templates).find(
      (type) => type.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existingType) {
      setIsAddTypeConfirmOpen(false);
      setDuplicateType(existingType);
      setDuplicateTypeSource(null);
      return;
    }

    const newTemplates = { [trimmed]: [], ...templates };
    setTemplates(newTemplates);
    setDraftPreviousTemplateType(selectedType || null);
    setDraftTemplateType(trimmed);
    setNewTypeName("");
    setIsAddingType(false);
    setIsAddTypeConfirmOpen(false);
    setSelectedType(trimmed);
    setTemplatePage(1);
    setChecklistPage(1);
    setEditingItems([]);
    setIsEditingChecklist(true);
  };

  const replaceDuplicateType = () => {
    if (!duplicateType) return;

    const replacementItems = duplicateTypeSource
      ? (templates[duplicateTypeSource] ?? [])
      : (templates[duplicateType] ?? []);
    const newTemplates = { ...templates, [duplicateType]: replacementItems };
    if (duplicateTypeSource && duplicateTypeSource !== duplicateType) {
      delete newTemplates[duplicateTypeSource];
    }
    setTemplates(newTemplates);
    setSelectedType(duplicateType);
    setEditingItems([...replacementItems]);
    setNewTypeName("");
    setIsAddingType(false);
    setEditingType(null);
    setEditingTypeValue("");
    setDuplicateType(null);
    setDuplicateTypeSource(null);
    saveChecklistTemplates(newTemplates).catch((error) => {
      console.error("Failed to replace template", error);
    });
  };

  const cancelDuplicateType = () => {
    setDuplicateType(null);
    if (duplicateTypeSource) {
      handleCancelEditType();
    } else {
      setNewTypeName("");
      setIsAddingType(false);
    }
    setDuplicateTypeSource(null);
  };

  const performDeleteType = (typeToDelete: string) => {
    const newTemplates = { ...templates };
    delete newTemplates[typeToDelete];
    setTemplates(newTemplates);
    saveChecklistTemplates(newTemplates).catch((error) => {
      console.error("Failed to save templates", error);
    });

    if (selectedType === typeToDelete) {
      const remainingTypes = Object.keys(newTemplates);
      if (remainingTypes.length > 0) {
        setSelectedType(remainingTypes[0]);
        setEditingItems([...newTemplates[remainingTypes[0]]]);
      } else {
        setSelectedType("");
        setEditingItems([]);
      }
    }
    setConfirmDeleteType(null);
  };

  const performDeleteItem = () => {
    if (!confirmDeleteItem) return;
    const nextItems = editingItems.filter(
      (item) => item.id !== confirmDeleteItem.id,
    );
    if (!nextItems.some((item) => item.text.trim() !== "")) {
      setConfirmDeleteItem(null);
      setToast({
        type: "warning",
        message: "A checklist template must contain at least one named item.",
      });
      return;
    }
    setEditingItems(nextItems);

    if (selectedType) {
      const nextTemplates = {
        ...templates,
        [selectedType]: nextItems,
      };

      setTemplates(nextTemplates);
      setEditingItems(nextItems);
      setIsEditingChecklist(true);
    }

    setConfirmDeleteItem(null);
  };

  const handleStartEditType = (type: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingType(type);
    setEditingTypeValue(type);
  };

  const handleCancelEditType = () => {
    setEditingType(null);
    setEditingTypeValue("");
  };

  const handleSubmitEditType = (oldType: string) => {
    const trimmed = editingTypeValue.trim();
    if (!trimmed) {
      setEditingTypeError("Template name is required.");
      return;
    }
    if (trimmed.length > MAX_TEMPLATE_NAME_LENGTH) {
      setEditingTypeError(`Template names must be ${MAX_TEMPLATE_NAME_LENGTH} characters or fewer.`);
      return;
    }
    if (trimmed === oldType) {
      handleCancelEditType();
      return;
    }
    setEditingTypeError("");
    const existingType = Object.keys(templates).find(
      (type) =>
        type !== oldType && type.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existingType) {
      setDuplicateType(existingType);
      setDuplicateTypeSource(oldType);
      return;
    }
    const newTemplates: Record<ChecklistTemplateName, ChecklistItemTemplate[]> = {
      ...templates,
    };
    newTemplates[trimmed] = newTemplates[oldType] ?? [];
    delete newTemplates[oldType];
    setTemplates(newTemplates);
    saveChecklistTemplates(newTemplates).catch((error) => {
      console.error("Failed to save templates", error);
    });
    if (selectedType === oldType) {
      setSelectedType(trimmed);
      setEditingItems([...newTemplates[trimmed]]);
    }
    setEditingType(null);
    setEditingTypeValue("");
  };

  const hasSelectedTemplate =
    selectedType !== "" &&
    Object.prototype.hasOwnProperty.call(templates, selectedType);
  const hasNamedChecklistItem = editingItems.some(
    (item) => item.text.trim() !== "",
  );
  const allChecklistItemsNamed = editingItems.length > 0 &&
    editingItems.every((item) => item.text.trim() !== "");
  const allOptionalGuidanceValid = editingItems.every((item) => {
    const instruction = item.instruction ?? "";
    const expectedResult = item.expectedResult ?? "";
    return (!instruction || Boolean(instruction.trim())) &&
      (!expectedResult || Boolean(expectedResult.trim()));
  });
  const measurementConfigurationError = (item: ChecklistItemTemplate) => {
    const hasMeasurement = Boolean(item.measurementLabel?.trim() || item.measurementUnit?.trim() || item.measurementMinimum != null || item.measurementMaximum != null);
    if (!hasMeasurement) return "";
    if (!item.measurementLabel?.trim() || !item.measurementUnit?.trim() || (item.measurementMinimum == null && item.measurementMaximum == null)) {
      return "Enter a measurement name, unit, and at least one limit.";
    }
    if ((item.measurementMinimum != null && !Number.isFinite(item.measurementMinimum)) ||
      (item.measurementMaximum != null && !Number.isFinite(item.measurementMaximum)) ||
      (item.measurementMinimum != null && item.measurementMaximum != null && item.measurementMinimum > item.measurementMaximum)) {
      return "Measurement limits are invalid. Minimum must be at or below maximum.";
    }
    return "";
  };
  const allMeasurementConfigurationsValid = editingItems.every((item) => !measurementConfigurationError(item));
  const canSaveTemplate =
    hasSelectedTemplate && allChecklistItemsNamed && allOptionalGuidanceValid &&
    allMeasurementConfigurationsValid;
  const hasTemplateSearch = searchTerm.trim().length > 0;
  const visibleTemplates = Object.keys(templates).filter((type) =>
    type.toLowerCase().includes(searchTerm.trim().toLowerCase()),
  );
  const hasChecklistItemSearch = itemFilter.trim().length > 0;
  const filteredItems = editingItems.filter((item) =>
    item.text.toLowerCase().includes(itemFilter.trim().toLowerCase()),
  );
  const templateTotalPages = Math.max(
    1,
    Math.ceil(visibleTemplates.length / itemsPerPage),
  );
  const checklistTotalPages = Math.max(
    1,
    Math.ceil(filteredItems.length / itemsPerPage),
  );
  const activeTemplatePage = Math.min(templatePage, templateTotalPages);
  const activeChecklistPage = Math.min(checklistPage, checklistTotalPages);
  const paginatedTemplates = visibleTemplates.slice(
    (activeTemplatePage - 1) * itemsPerPage,
    activeTemplatePage * itemsPerPage,
  );
  const paginatedItems = filteredItems.slice(
    (activeChecklistPage - 1) * itemsPerPage,
    activeChecklistPage * itemsPerPage,
  );

  const selectTemplate = (type: string) => {
    if (editingType === type) return;
    if (isEditingChecklist) return;
    if (draftTemplateType === type) return;
    let availableTemplates = templates;
    if (draftTemplateType) {
      availableTemplates = { ...templates };
      delete availableTemplates[draftTemplateType];
      setTemplates(availableTemplates);
      setDraftTemplateType(null);
      setDraftPreviousTemplateType(null);
    }
    const changedTemplate = selectedType !== type;
    setSelectedType(type);
    setChecklistPage(1);
    setIsEditingChecklist(false);
    setEditingItems(
      Object.prototype.hasOwnProperty.call(availableTemplates, type)
        ? [...availableTemplates[type]]
        : [],
    );
    if (changedTemplate) {
      setToast({
        type: "success",
        message: `Now using template: ${type}.`,
      });
    }
  };

  return (
    <div className={containerClasses}>
      <div className="fixed right-6 top-6 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3">
        {toast && <ToastNotification type={toast.type} message={toast.message} />}
      </div>

      <PageHeader
        icon={ClipboardCheck}
        title={"CHECKLIST TEMPLATES"}
        help="checklists"
        subtitle={"Manage and configure checklist templates"}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] xl:items-start">
      <section className="min-w-0 space-y-5">
        <div className="flex flex-col gap-3">
          <SearchInput
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
              setTemplatePage(1);
            }}
            placeholder="Search templates..."
          />

          {isAddingType && canManage ? (
            <div className="flex w-full flex-col gap-2 rounded-xl border border-[var(--color-border)] bg-white p-3">
              <label htmlFor="new-template-name" className="text-caption font-semibold text-[var(--color-text-secondary)]">
                Type name <span className="text-[var(--color-brand-danger)]">*</span>
              </label>
              <input
                id="new-template-name"
                type="text"
                value={newTypeName}
                required
                maxLength={MAX_TEMPLATE_NAME_LENGTH}
                aria-invalid={Boolean(newTypeNameError)}
                aria-describedby={`new-template-name-count${newTypeNameError ? " new-template-name-error" : ""}`}
                onChange={(event) => {
                  setNewTypeName(event.target.value);
                  setNewTypeNameError("");
                }}
                placeholder="Type name..."
                className={`h-10 rounded-lg border bg-white px-3 text-body text-[var(--color-text-primary)] outline-none transition focus:ring-2 focus:ring-[var(--color-brand-primary)]/10 ${newTypeNameError ? "border-[var(--color-brand-danger)] focus:border-[var(--color-brand-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-brand-primary)]"}`}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleRequestAddType();
                  if (event.key === "Escape") {
                    setIsAddingType(false);
                    setNewTypeName("");
                  }
                }}
              />
              <span id="new-template-name-count" className="text-right text-caption text-[var(--color-text-secondary)]">
                {newTypeName.trim().length}/{MAX_TEMPLATE_NAME_LENGTH}
              </span>
              {newTypeNameError ? <p id="new-template-name-error" className="text-caption text-[var(--color-brand-danger)]">{newTypeNameError}</p> : null}
              <div className="grid grid-cols-2 gap-2">
                <ActionButton
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setIsAddingType(false);
                    setNewTypeName("");
                  }}
                >
                  Cancel
                </ActionButton>
                <ActionButton className="w-full" onClick={handleRequestAddType}>Add</ActionButton>
              </div>
            </div>
          ) : (
            canManage ? (
              <ActionButton className="w-full" onClick={() => {
                setNewTypeNameError("");
                setIsAddingType(true);
              }}>
                <Plus className="h-4 w-4" />
                Add New Type
              </ActionButton>
            ) : null
          )}
        </div>

        <DataTable
          data={paginatedTemplates}
          loading={templatesLoading}
          getRowKey={(type) => type}
          minWidth="100%"
          onRowClick={selectTemplate}
          emptyMessage={
            hasTemplateSearch
              ? "No templates match your search."
              : "No templates yet. Add a new type to get started."
          }
          columns={[
            {
              key: "template",
              header: "Template",
              width: "58%",
              render: (type) =>
                editingType === type ? (
                  <div className="grid gap-1">
                    <label htmlFor="edit-template-name" className="text-caption font-semibold text-[var(--color-text-secondary)]">
                      Template type <span className="text-[var(--color-brand-danger)]">*</span>
                    </label>
                    <input
                      id="edit-template-name"
                      type="text"
                      value={editingTypeValue}
                      required
                      maxLength={MAX_TEMPLATE_NAME_LENGTH}
                      aria-invalid={Boolean(editingTypeError)}
                      aria-describedby={`edit-template-name-count${editingTypeError ? " edit-template-name-error" : ""}`}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        setEditingTypeValue(event.target.value);
                        setEditingTypeError("");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") handleSubmitEditType(type);
                        if (event.key === "Escape") handleCancelEditType();
                      }}
                      className={`h-9 w-full rounded-lg border bg-white px-3 text-body font-semibold text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] ${editingTypeError ? "border-[var(--color-brand-danger)]" : "border-[var(--color-border)]"}`}
                      autoFocus
                    />
                    <span id="edit-template-name-count" className="text-right text-caption font-normal text-[var(--color-text-secondary)]">
                      {editingTypeValue.trim().length}/{MAX_TEMPLATE_NAME_LENGTH}
                    </span>
                    {editingTypeError ? <span id="edit-template-name-error" className="text-caption font-normal text-[var(--color-brand-danger)]">{editingTypeError}</span> : null}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold ${
                        selectedType === type ? "text-[var(--color-brand-primary)]" : "text-[var(--color-text-secondary)]"
                      }`}
                    >
                      {type}
                    </span>
                    {selectedType === type ? (
                      <span className="inline-flex h-6 items-center gap-1 rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-brand-primary)]">
                        <CheckCircle2 className="h-3 w-3" />
                        Current
                      </span>
                    ) : null}
                  </div>
                ),
            },
            {
              key: "items",
              header: "Items",
              width: "18%",
              render: (type) => templates[type]?.length ?? 0,
            },
            {
              key: "actions",
              header: "Actions",
              width: "24%",
              align: "center",
              render: (type) =>
                editingType === type ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSubmitEditType(type);
                      }}
                      className="rounded-lg p-2 text-[var(--color-brand-primary)] transition hover:bg-[var(--color-info-bg)]"
                      title="Save Type"
                    >
                      <Save className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCancelEditType();
                      }}
                      className="rounded-lg p-2 text-[var(--color-brand-danger)] transition hover:bg-[var(--color-error-bg)]"
                      title="Cancel Type Edit"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : canManage ? (
                  <ActionMenu
                    open={openTemplateActionMenuId === type}
                    onDismiss={() => setOpenTemplateActionMenuId(null)}
                    onToggle={(event) => {
                      event.stopPropagation();
                      setOpenTemplateActionMenuId((current) =>
                        current === type ? null : type,
                      );
                    }}
                    items={buildRecordLifecycleActions({
                      onEdit: () => {
                        setOpenTemplateActionMenuId(null);
                        handleStartEditType(type);
                      },
                      remove: {
                        label: "Delete",
                        onClick: () => {
                          setOpenTemplateActionMenuId(null);
                          setConfirmDeleteType(type);
                        },
                      },
                    })}
                  />
                ) : null,
            },
          ]}
        />

        {visibleTemplates.length > itemsPerPage ? (
          <Pagination
            page={activeTemplatePage}
            totalPages={templateTotalPages}
            totalItems={visibleTemplates.length}
            pageSize={itemsPerPage}
            pageSizeOptions={[itemsPerPage]}
            onPageChange={setTemplatePage}
            onPageSizeChange={() => undefined}
          />
        ) : null}
      </section>

      <section className="min-w-0 space-y-5">
        <div className="flex flex-col gap-4 border-b border-[var(--color-divider)] pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-subheading font-bold text-[var(--color-text-primary)]">
                {hasSelectedTemplate ? selectedType : "Checklist Items"}
              </h2>
              {activeVersions[selectedType]?.version ? (
                <span className="inline-flex h-6 items-center rounded-pill bg-[var(--color-info-bg)] px-2 text-caption font-semibold text-[var(--color-text-secondary)]">
                  v{activeVersions[selectedType].version} · {activeVersions[selectedType].historyCount} prior
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-body text-[var(--color-text-secondary)]">
              Set instructions, expected results, and evidence mechanics must provide before completing execution.
            </p>
            {!canManage ? (
              <p className="mt-2 text-caption font-medium text-[var(--color-text-secondary)]">
                Checklist templates are read-only for this role. Admin and Operations can publish template changes.
              </p>
            ) : null}
            {canManage && isEditingChecklist && !hasNamedChecklistItem ? (
              <p role="status" className="mt-2 text-caption font-medium text-[var(--color-brand-warning)]">
                Add at least one named checklist item before publishing.
              </p>
            ) : null}
            {canManage && isEditingChecklist && hasNamedChecklistItem && !allChecklistItemsNamed ? (
              <p role="status" className="mt-2 text-caption font-medium text-[var(--color-brand-warning)]">
                Every checklist item needs a name before publishing.
              </p>
            ) : null}
            {canManage && isEditingChecklist && allChecklistItemsNamed && !allOptionalGuidanceValid ? (
              <p role="status" className="mt-2 text-caption font-medium text-[var(--color-brand-warning)]">
                Optional guidance must contain text or be cleared before publishing.
              </p>
            ) : null}
          </div>
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
            {canManage && isEditingChecklist ? (
              <ActionButton variant="secondary" className="shrink-0 px-3" onClick={handleCancelEditChecklist} disabled={isPublishingChecklist}>
                Cancel
              </ActionButton>
            ) : null}
            {canManage ? <ActionButton
              className="shrink-0 px-3"
              onClick={() => {
                if (isEditingChecklist) {
                  setSaveConfirmOpen(true);
                } else {
                  setIsEditingChecklist(true);
                }
              }}
              disabled={!hasSelectedTemplate || (!canSaveTemplate && isEditingChecklist) || isPublishingChecklist}
            >
              {isPublishingChecklist ? "Publishing…" : isEditingChecklist ? "Publish" : "Edit Checklist"}
            </ActionButton> : null}
            {canManage && isEditingChecklist ? <ActionButton
              className="shrink-0 px-3"
              onClick={handleAddItem}
              disabled={isPublishingChecklist}
            >
              <Plus className="h-4 w-4" />
              Add item
            </ActionButton> : null}
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <SearchInput
            value={itemFilter}
            onChange={(event) => {
              setItemFilter(event.target.value);
              setChecklistPage(1);
            }}
            placeholder="Filter checklist items..."
          />
          <p className="text-body text-[var(--color-text-secondary)]">
            Showing {paginatedItems.length} of {filteredItems.length} matching item{filteredItems.length === 1 ? "" : "s"}
          </p>
        </div>

        {templatesLoading ? (
          <div role="status" className="space-y-3" aria-label="Loading checklist items">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-20 animate-pulse rounded-xl border border-[var(--color-divider)] bg-white" />
            ))}
          </div>
        ) : paginatedItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-border)] px-5 py-8 text-center text-body text-[var(--color-text-secondary)]">
            {hasChecklistItemSearch
              ? "No checklist items match your filter."
              : hasSelectedTemplate
                ? "This template has no checklist items. Add an item before publishing."
                : "Select or create a checklist template."}
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedItems.map((item, index) => (
              <article
                key={item.id}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (!draggedItemId || draggedItemId === item.id) {
                    setDraggedItemId(null);
                    return;
                  }
                  handleReorderItems(draggedItemId, item.id);
                  setDraggedItemId(null);
                }}
                className={`min-w-0 rounded-xl border p-4 transition-colors ${
                  draggedItemId === item.id
                    ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)]"
                    : "border-[var(--color-divider)] bg-white"
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-1 inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md bg-[var(--color-page-bg)] px-2 text-caption font-semibold tabular-nums text-[var(--color-text-secondary)]">
                    {(activeChecklistPage - 1) * itemsPerPage + index + 1}
                  </span>
                  {canManage && isEditingChecklist ? (
                    <span
                      draggable={!isPublishingChecklist}
                      onDragStart={() => setDraggedItemId(item.id)}
                      onDragEnd={() => setDraggedItemId(null)}
                      className="mt-2 shrink-0 cursor-grab text-[var(--color-text-secondary)] active:cursor-grabbing"
                      aria-label="Drag to reorder"
                    >
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </span>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    {isEditingChecklist ? (
                      <>
                        <label htmlFor={`checklist-item-${item.id}-name`} className="text-caption font-semibold text-[var(--color-text-secondary)]">
                          Checklist item name <span className="text-[var(--color-brand-danger)]">*</span>
                        </label>
                        <input
                          id={`checklist-item-${item.id}-name`}
                          type="text"
                          value={item.text}
                          required
                          maxLength={MAX_CHECKLIST_ITEM_TEXT_LENGTH}
                          aria-invalid={!item.text.trim()}
                          aria-describedby={`checklist-item-${item.id}-name-count${!item.text.trim() ? ` checklist-item-${item.id}-error` : ""}`}
                          onChange={(event) => handleUpdateItem(item.id, { text: event.target.value })}
                          placeholder="Checklist item name"
                          className={`h-10 w-full min-w-0 rounded-lg border bg-white px-3 text-body font-semibold text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] ${!item.text.trim() ? "border-[var(--color-brand-danger)]" : "border-[var(--color-border)]"}`}
                        />
                        <span id={`checklist-item-${item.id}-name-count`} className="mt-1 block text-right text-caption text-[var(--color-text-secondary)]">{item.text.trim().length}/{MAX_CHECKLIST_ITEM_TEXT_LENGTH}</span>
                        {!item.text.trim() ? <span id={`checklist-item-${item.id}-error`} className="mt-1 block text-caption font-medium text-[var(--color-brand-danger)]">Checklist item name is required.</span> : null}
                      </>
                    ) : (
                      <h3 className="font-semibold text-[var(--color-text-primary)]">{item.text || "Untitled checklist item"}</h3>
                    )}
                  </div>
                  {canManage ? (
                    <button
                      type="button"
                      aria-label={`Delete ${item.text || "checklist item"}`}
                      title="Delete checklist item"
                      disabled={isPublishingChecklist}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDeleteItem(item);
                      }}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition hover:bg-[var(--color-error-bg)] hover:text-[var(--color-brand-danger)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {isEditingChecklist ? (
                  <div className="mt-3 ml-[4.25rem] grid min-w-0 items-start gap-3 lg:grid-cols-2">
                    <label className="flex min-w-0 flex-col gap-1.5 self-start text-caption font-semibold text-[var(--color-text-secondary)]">
                      <span className="flex items-baseline gap-1.5">
                        Mechanic instruction <span className="font-normal">(Optional)</span>
                      </span>
                      <textarea
                        value={item.instruction ?? ""}
                        onChange={(event) => handleUpdateItem(item.id, { instruction: event.target.value })}
                        rows={4}
                        maxLength={MAX_CHECKLIST_GUIDANCE_LENGTH}
                        aria-invalid={Boolean(item.instruction && !item.instruction.trim())}
                        aria-describedby={`checklist-item-${item.id}-instruction-limit${item.instruction && !item.instruction.trim() ? ` checklist-item-${item.id}-instruction-error` : ""}`}
                        placeholder="Explain how to perform this check"
                        className={`h-24 min-h-24 max-h-48 w-full resize-y rounded-lg border bg-white px-3 py-2 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] ${item.instruction && !item.instruction.trim() ? "border-[var(--color-brand-danger)]" : "border-[var(--color-border)]"}`}
                      />
                      {item.instruction && !item.instruction.trim() ? <span id={`checklist-item-${item.id}-instruction-error`} className="text-caption font-medium text-[var(--color-brand-danger)]">Enter instruction text or clear this optional field.</span> : null}
                      <span id={`checklist-item-${item.id}-instruction-limit`} className="text-right text-caption font-normal text-[var(--color-text-secondary)]">{(item.instruction ?? "").length}/{MAX_CHECKLIST_GUIDANCE_LENGTH}</span>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5 self-start text-caption font-semibold text-[var(--color-text-secondary)]">
                      <span className="flex items-baseline gap-1.5">
                        Expected result <span className="font-normal">(Optional)</span>
                      </span>
                      <textarea
                        value={item.expectedResult ?? ""}
                        onChange={(event) => handleUpdateItem(item.id, { expectedResult: event.target.value })}
                        rows={4}
                        maxLength={MAX_CHECKLIST_GUIDANCE_LENGTH}
                        aria-invalid={Boolean(item.expectedResult && !item.expectedResult.trim())}
                        aria-describedby={`checklist-item-${item.id}-expected-limit${item.expectedResult && !item.expectedResult.trim() ? ` checklist-item-${item.id}-expected-error` : ""}`}
                        placeholder="Describe a passing result"
                        className={`h-24 min-h-24 max-h-48 w-full resize-y rounded-lg border bg-white px-3 py-2 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)] ${item.expectedResult && !item.expectedResult.trim() ? "border-[var(--color-brand-danger)]" : "border-[var(--color-border)]"}`}
                      />
                      {item.expectedResult && !item.expectedResult.trim() ? <span id={`checklist-item-${item.id}-expected-error`} className="text-caption font-medium text-[var(--color-brand-danger)]">Enter an expected result or clear this optional field.</span> : null}
                      <span id={`checklist-item-${item.id}-expected-limit`} className="text-right text-caption font-normal text-[var(--color-text-secondary)]">{(item.expectedResult ?? "").length}/{MAX_CHECKLIST_GUIDANCE_LENGTH}</span>
                    </label>
                    <div className="grid min-w-0 gap-3 lg:col-span-2">
                      <fieldset className="grid min-w-0 gap-2 rounded-lg border border-[var(--color-divider)] p-3 sm:grid-cols-2">
                        <legend className="px-1 text-caption font-semibold text-[var(--color-text-secondary)]">Optional measurement check</legend>
                        <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                          Measurement name
                          <input value={item.measurementLabel ?? ""} maxLength={100}
                            onChange={(event) => handleUpdateItem(item.id, { measurementLabel: event.target.value })}
                            placeholder="e.g., brake pad thickness"
                            className="h-9 rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]" />
                        </label>
                        <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                          Unit
                          <input value={item.measurementUnit ?? ""} maxLength={30}
                            onChange={(event) => handleUpdateItem(item.id, { measurementUnit: event.target.value })}
                            placeholder="e.g., mm"
                            className="h-9 rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]" />
                        </label>
                        <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                          Minimum
                          <input type="number" step="any" value={item.measurementMinimum ?? ""}
                            onChange={(event) => handleUpdateItem(item.id, { measurementMinimum: event.target.value === "" ? null : Number(event.target.value) })}
                            placeholder="No minimum"
                            className="h-9 rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]" />
                        </label>
                        <label className="grid gap-1 text-caption font-semibold text-[var(--color-text-secondary)]">
                          Maximum
                          <input type="number" step="any" value={item.measurementMaximum ?? ""}
                            onChange={(event) => handleUpdateItem(item.id, { measurementMaximum: event.target.value === "" ? null : Number(event.target.value) })}
                            placeholder="No maximum"
                            className="h-9 rounded-lg border border-[var(--color-border)] bg-white px-3 text-body font-normal text-[var(--color-text-primary)] outline-none focus:border-[var(--color-brand-primary)]" />
                        </label>
                        {measurementConfigurationError(item) ? <p role="alert" className="text-caption font-medium text-[var(--color-brand-danger)] sm:col-span-2">{measurementConfigurationError(item)}</p> : null}
                      </fieldset>
                    </div>
                    <fieldset className="grid min-w-0 gap-2 border-t border-[var(--color-page-bg)] pt-3 lg:col-span-2 sm:grid-cols-2">
                      <legend className="text-caption font-semibold text-[var(--color-text-secondary)]">Required during mechanic execution</legend>
                      <label className={`flex min-w-0 cursor-pointer items-center justify-between gap-4 rounded-xl border px-3 py-2.5 transition-colors ${item.requiresNote ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)]" : "border-[var(--color-divider)] bg-white hover:bg-[var(--color-page-bg)]"}`}>
                        <span className="min-w-0">
                          <span className="block text-body font-semibold text-[var(--color-text-secondary)]">Require note</span>
                          <span className="mt-0.5 block text-caption font-normal text-[var(--color-text-secondary)]">Mechanic adds a note before submitting.</span>
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={Boolean(item.requiresNote)}
                          onChange={(event) => handleUpdateItem(item.id, { requiresNote: event.target.checked })}
                          disabled={isPublishingChecklist}
                          className="peer sr-only"
                        />
                        <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--color-input-border)] transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform after:content-[''] peer-checked:bg-[var(--color-brand-primary)] peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-brand-primary)]" />
                      </label>
                      <label className={`flex min-w-0 cursor-pointer items-center justify-between gap-4 rounded-xl border px-3 py-2.5 transition-colors ${item.requiresPhoto ? "border-[var(--color-brand-primary)] bg-[var(--color-info-bg)]" : "border-[var(--color-divider)] bg-white hover:bg-[var(--color-page-bg)]"}`}>
                        <span className="min-w-0">
                          <span className="block text-body font-semibold text-[var(--color-text-secondary)]">Require photo</span>
                          <span className="mt-0.5 block text-caption font-normal text-[var(--color-text-secondary)]">Mechanic uploads a photo before submitting.</span>
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={Boolean(item.requiresPhoto)}
                          onChange={(event) => handleUpdateItem(item.id, { requiresPhoto: event.target.checked })}
                          disabled={isPublishingChecklist}
                          className="peer sr-only"
                        />
                        <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--color-input-border)] transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform after:content-[''] peer-checked:bg-[var(--color-brand-primary)] peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-brand-primary)]" />
                      </label>
                    </fieldset>
                  </div>
                ) : (
                  <div className="ml-10 mt-2 space-y-1 text-body text-[var(--color-text-secondary)]">
                    {item.instruction ? <p>{item.instruction}</p> : null}
                    {item.expectedResult ? <p><span className="font-semibold text-[var(--color-text-secondary)]">Expected:</span> {item.expectedResult}</p> : null}
                    {item.measurementLabel && item.measurementUnit ? <p><span className="font-semibold text-[var(--color-text-secondary)]">Measure:</span> {item.measurementLabel} ({item.measurementUnit}); acceptable range {item.measurementMinimum ?? "no minimum"} to {item.measurementMaximum ?? "no maximum"}.</p> : null}
                    {item.requiresNote || item.requiresPhoto ? (
                      <p className="text-caption font-semibold text-[var(--color-text-secondary)]">
                        Required evidence: {[item.requiresNote ? "note" : null, item.requiresPhoto ? "photo" : null].filter(Boolean).join(" and ")}
                      </p>
                    ) : null}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}

        {filteredItems.length > itemsPerPage ? (
          <Pagination
            page={activeChecklistPage}
            totalPages={checklistTotalPages}
            totalItems={filteredItems.length}
            pageSize={itemsPerPage}
            pageSizeOptions={[itemsPerPage]}
            onPageChange={setChecklistPage}
            onPageSizeChange={() => undefined}
          />
        ) : null}
      </section>
      </div>

      <ConfirmationModal
        isOpen={Boolean(confirmDeleteType)}
        variant="danger"
        message={
          confirmDeleteType ? (
            <>
              Are you sure you want to delete this checklist template?
              <span className="mt-2 block font-bold">{confirmDeleteType}</span>
            </>
          ) : (
            ""
          )
        }
        confirmLabel="Yes"
        onConfirm={() => {
          if (confirmDeleteType) performDeleteType(confirmDeleteType);
        }}
        onCancel={() => setConfirmDeleteType(null)}
      />

      <ConfirmationModal
        isOpen={canManage && saveConfirmOpen}
        busy={isPublishingChecklist}
        title="Publish checklist version?"
        message={(
          <p>Publish the current {selectedType} checklist with {editingItems.filter((item) => item.text.trim()).length} item(s)? New work orders will use this version; existing work orders keep their assigned version.</p>
        )}
        confirmLabel={isPublishingChecklist ? "Publishing…" : "Publish checklist"}
        confirmDisabled={!canSaveTemplate || isPublishingChecklist}
        onConfirm={() => void handleSave()}
        onCancel={() => {
          if (!isPublishingChecklist) setSaveConfirmOpen(false);
        }}
      />

      <ConfirmationModal
        isOpen={isAddTypeConfirmOpen}
        message={
          <>
            Are you sure you want to add this checklist template type?
            <span className="mt-2 block font-bold">{newTypeName.trim()}</span>
          </>
        }
        confirmLabel="Add Type"
        onConfirm={handleConfirmAddType}
        onCancel={() => setIsAddTypeConfirmOpen(false)}
      />

      <Modal
        isOpen={Boolean(duplicateType)}
        title="Existing Checklist Template"
        onClose={cancelDuplicateType}
        size="md"
        closeOnOverlay={false}
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={cancelDuplicateType}>Cancel</Button>
            <Button type="button" variant="secondary" onClick={() => setDuplicateType(null)}>Continue Editing</Button>
            <Button type="button" onClick={replaceDuplicateType}>Replace</Button>
          </div>
        )}
      >
        <p className="text-body text-[var(--color-text-secondary)]">
          A template named <span className="font-semibold text-[var(--color-text-primary)]">{duplicateType}</span> already exists.
        </p>
      </Modal>

      <ConfirmationModal
        isOpen={Boolean(confirmDeleteItem)}
        variant="danger"
        message={
          confirmDeleteItem ? (
            <>
              Are you sure you want to delete this checklist item?
              <span className="mt-2 block font-bold">
                {confirmDeleteItem.text || "Untitled checklist item"}
              </span>
            </>
          ) : (
            ""
          )
        }
        confirmLabel="Yes"
        onConfirm={performDeleteItem}
        onCancel={() => setConfirmDeleteItem(null)}
      />
    </div>
  );
}
