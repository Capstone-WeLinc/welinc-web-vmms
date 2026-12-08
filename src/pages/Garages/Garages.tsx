import { useState, useEffect, useCallback, type MouseEvent } from "react";
import { Check, Pencil, Plus, Trash2, Warehouse, X } from "lucide-react";
import {
  getVehicleRecords,
  getGarageRecords,
  createGarageRecord,
  updateGarageRecord,
  deleteGarageRecord,
  type GarageFullRecord,
  type VehicleRecord,
} from "../../lib/api/vmmsApi";
import {
  DataTable,
  ConfirmationModal,
  SearchInput,
  StatusBadge,
  ActionMenu,
  ToastNotification,
  Pagination,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import { Modal, FormInput } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";

const emptyForm = (): Omit<GarageFullRecord, "id"> => ({ name: "", isActive: true });

export default function Garages() {
  const [garages, setGarages] = useState<GarageFullRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[] | null>(null);
  const [garageLoadError, setGarageLoadError] = useState("");
  const [vehicleLoadError, setVehicleLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [isSaveConfirmOpen, setIsSaveConfirmOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [activeChangeTarget, setActiveChangeTarget] = useState<GarageFullRecord | null>(null);
  const [busyGarageId, setBusyGarageId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [garageResult, vehicleResult] = await Promise.allSettled([
        getGarageRecords(),
        getVehicleRecords(),
      ]);
      if (garageResult.status === "fulfilled") {
        setGarages(garageResult.value);
        setGarageLoadError("");
      } else {
        setGarageLoadError("Failed to load garages. Retry to check the current list.");
      }
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleLoadError("");
      } else {
        setVehicles(null);
        setVehicleLoadError("Vehicle assignments could not be checked. Garage deletion is disabled until they load.");
      }
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  usePageRefresh(async () => {
    const [garageResult, vehicleResult] = await Promise.allSettled([
      getGarageRecords(),
      getVehicleRecords(),
    ]);
    return () => {
      if (garageResult.status === "fulfilled") {
        setGarages(garageResult.value);
        setGarageLoadError("");
      } else {
        setGarageLoadError("Failed to refresh garages. Showing the last loaded list.");
      }
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleLoadError("");
      } else {
        setVehicles(null);
        setVehicleLoadError("Vehicle assignments could not be checked. Garage deletion is disabled until they load.");
      }
    };
  }, { ready: !loading, paused: showModal || Boolean(deleteId || activeChangeTarget || busyGarageId) || saving });

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  // Close menu on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [openMenuId]);

  const openCreate = () => {
    setForm(emptyForm());
    setFormError("");
    setModalMode("create");
    setSelectedId(null);
    setShowModal(true);
  };

  const openEdit = (g: GarageFullRecord) => {
    setForm({ name: g.name, isActive: g.isActive });
    setFormError("");
    setModalMode("edit");
    setSelectedId(g.id);
    setShowModal(true);
  };

  const handleRequestSave = () => {
    setFormError("");
    if (!form.name.trim()) {
      setFormError("Garage name is required.");
      return;
    }
    setIsSaveConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    setFormError("");
    if (!form.name.trim()) {
      setIsSaveConfirmOpen(false);
      setFormError("Garage name is required.");
      return;
    }
    setSaving(true);
    try {
      if (modalMode === "create") {
        await createGarageRecord({ ...form, name: form.name.trim() });
        showToast("Garage created successfully.");
      } else if (selectedId) {
        await updateGarageRecord(selectedId, { ...form, name: form.name.trim() });
        showToast("Garage updated successfully.");
      }
      setIsSaveConfirmOpen(false);
      setShowModal(false);
      load();
    } catch (err: unknown) {
      setIsSaveConfirmOpen(false);
      setFormError(err instanceof Error ? err.message : "Failed to save garage.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (g: GarageFullRecord) => {
    if (vehicles === null) {
      showToast("Vehicle assignments could not be checked. Retry before deleting a garage.", "error");
      return;
    }
    if (vehicles.some((vehicle) => vehicle.garageId === g.id)) {
      showToast("Reassign this garage's vehicles before deleting it.", "error");
      return;
    }
    setDeleteId(g.id);
    setDeleteName(g.name);
    setDeleteError("");
    setOpenMenuId(null);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setBusyGarageId(deleteId);
    setDeleteError("");
    try {
      await deleteGarageRecord(deleteId);
      await load(false);
      setDeleteId(null);
      showToast("Garage deleted.");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Failed to delete garage.");
    } finally {
      setBusyGarageId(null);
    }
  };

  const toggleGarageActive = async (garage: GarageFullRecord) => {
    if (busyGarageId) return;
    setBusyGarageId(garage.id);
    try {
      await updateGarageRecord(garage.id, { isActive: !garage.isActive });
      showToast(`Garage ${garage.isActive ? "deactivated" : "activated"}.`);
      await load(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Failed to update garage status.", "error");
    } finally {
      setBusyGarageId(null);
    }
  };

  const filtered = garages.filter((g) =>
    g.name.toLowerCase().includes(search.toLowerCase()),
  ).sort((left, right) => {
    if (left.isActive !== right.isActive) return left.isActive ? -1 : 1;
    const leftUpdatedAt = Date.parse(left.updatedAt ?? left.createdAt ?? "");
    const rightUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt ?? "");
    const leftTime = Number.isNaN(leftUpdatedAt) ? Number.NEGATIVE_INFINITY : leftUpdatedAt;
    const rightTime = Number.isNaN(rightUpdatedAt) ? Number.NEGATIVE_INFINITY : rightUpdatedAt;
    if (leftTime !== rightTime) return rightTime - leftTime;
    return left.name.localeCompare(right.name);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const columns: DataTableColumn<GarageFullRecord>[] = [
    {
      key: "name",
      header: "Garage Name",
      width: "65%",
      render: (g) => <span className="font-bold text-[#141827]">{g.name}</span>,
    },
    {
      key: "isActive",
      header: "Status",
      width: "20%",
      align: "center",
      render: (g) => <StatusBadge status={g.isActive ? "Active" : "Inactive"} />,
    },
    {
      key: "actions",
      header: "Actions",
      width: "15%",
      align: "center",
      render: (g) => busyGarageId === g.id ? (
        <span className="text-xs text-[#64748b]">Updating…</span>
      ) : (
        <ActionMenu
          open={openMenuId === g.id}
          onDismiss={() => setOpenMenuId(null)}
          onToggle={(e: MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            setOpenMenuId((prev) => (prev === g.id ? null : g.id));
          }}
          items={[
            { label: "Edit", icon: Pencil, onClick: () => { setOpenMenuId(null); openEdit(g); } },
            ...(vehicles !== null && !vehicles.some((vehicle) => vehicle.garageId === g.id)
              ? [{ label: "Delete", icon: Trash2, onClick: () => confirmDelete(g), danger: true }]
              : []),
            {
              label: g.isActive ? "Deactivate" : "Activate",
              icon: g.isActive ? X : Check,
              onClick: () => {
                setOpenMenuId(null);
                if (g.isActive) setActiveChangeTarget(g);
                else void toggleGarageActive(g);
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div>
      {toast && (
        <ToastNotification message={toast.message} type={toast.type} />
      )}

      <PageHeader
        icon={Warehouse}
        title="SERVICE GARAGES"
        subtitle="Manage maintenance garages and service shop hubs."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              id="create-garage-btn"
              onClick={openCreate}
              className="flex items-center gap-2 rounded-xl bg-[#070b45] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#11175f]"
            >
              <Plus className="h-4 w-4" />
              Create Garage
            </button>
          </div>
        }
      />

      {(garageLoadError || vehicleLoadError) && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{[garageLoadError, vehicleLoadError].filter(Boolean).join(" ")}</span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold text-red-800 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {/* Table Card */}
      <div className="overflow-hidden rounded-2xl border border-[#dde4ef] bg-white">
        <div className="border-b border-[#dde4ef] p-5">
          <SearchInput
            placeholder="Search garages by name…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="max-w-sm"
          />
        </div>

        <DataTable<GarageFullRecord>
            columns={columns}
            data={pageRows}
            getRowKey={(g) => g.id}
            loading={loading}
            emptyMessage={garageLoadError ? "Garage list could not be loaded." : "No garages found."}
          />
        {!loading && filtered.length > pageSize && <div className="border-t border-[#dde4ef] px-5">
          <Pagination page={currentPage} totalPages={totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
        </div>}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={showModal}
        title={modalMode === "create" ? "Create New Garage" : "Edit Garage"}
        onClose={() => {
          if (saving) return;
          setIsSaveConfirmOpen(false);
          setShowModal(false);
        }}
        busy={saving}
        closeDisabled={saving}
        closeOnOverlay={!saving}
        onConfirm={handleRequestSave}
        confirmLabel={saving ? "Saving…" : "Save Garage"}
        size="md"
      >
        <div className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-600">
              {formError}
            </div>
          )}

          <FormInput
            id="garage-name"
            label="Garage Name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Sta. Rosa Terminal"
          />

          {modalMode === "edit" && (
            <label className="flex cursor-pointer select-none items-center gap-2">
              <input
                id="garage-isActive"
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-2 border-[#9aabc1]"
              />
              <span className="text-sm font-semibold text-[#141827]">Active Garage</span>
            </label>
          )}
        </div>
      </Modal>

      <ConfirmationModal
        isOpen={isSaveConfirmOpen}
        title={modalMode === "create" ? "Confirm Create Garage" : "Confirm Save Changes"}
        message={
          modalMode === "create"
            ? `Are you sure you want to create garage "${form.name.trim() || "this garage"}"?`
            : `Are you sure you want to save changes to garage "${form.name.trim() || "this garage"}"?`
        }
        confirmLabel={saving ? "Saving…" : modalMode === "create" ? "Create Garage" : "Save Changes"}
        onConfirm={handleConfirmSave}
        onCancel={() => {
          if (!saving) setIsSaveConfirmOpen(false);
        }}
        confirmDisabled={saving}
        busy={saving}
      />

      {/* Delete Confirmation */}
      <ConfirmationModal
        isOpen={!!deleteId}
        title="Delete Garage"
        message={(
          <>
            <p>Are you sure you want to delete garage "{deleteName}"? This action cannot be undone.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
          </>
        )}
        confirmLabel={busyGarageId === deleteId ? "Deleting…" : "Delete"}
        variant="danger"
        busy={busyGarageId === deleteId}
        onConfirm={handleDelete}
        onCancel={() => {
          if (busyGarageId === null) {
            setDeleteId(null);
            setDeleteError("");
          }
        }}
      />
      <ConfirmationModal
        isOpen={activeChangeTarget !== null}
        title="Deactivate garage?"
        message={activeChangeTarget ? (
          <p>Deactivate {activeChangeTarget.name}? It will no longer be available for new scheduling and assignments. Existing records remain linked to it.</p>
        ) : ""}
        confirmLabel={busyGarageId === activeChangeTarget?.id ? "Deactivating…" : "Deactivate garage"}
        variant="danger"
        busy={busyGarageId === activeChangeTarget?.id}
        onConfirm={() => {
          if (!activeChangeTarget) return;
          void toggleGarageActive(activeChangeTarget).then(() => setActiveChangeTarget(null));
        }}
        onCancel={() => {
          if (busyGarageId === null) setActiveChangeTarget(null);
        }}
      />
    </div>
  );
}
