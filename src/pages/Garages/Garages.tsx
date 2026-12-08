import { useState, useEffect, useCallback, useMemo, type MouseEvent } from "react";
import { Plus, Truck, Warehouse } from "lucide-react";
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
  ActionButton,
  ToastNotification,
  Pagination,
  SortSelect,
  TableToolbar,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import { Modal, FormInput } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { buildRecordLifecycleActions } from "../../lib/utils/recordLifecycleActions";

const emptyForm = () => ({ name: "" });

export default function Garages() {
  const [garages, setGarages] = useState<GarageFullRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[] | null>(null);
  const [garageLoadError, setGarageLoadError] = useState("");
  const [vehicleLoadError, setVehicleLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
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
    setForm({ name: g.name });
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
        await createGarageRecord({ ...form, name: form.name.trim(), isActive: true });
        showToast("Garage created successfully.");
      } else if (selectedId) {
        await updateGarageRecord(selectedId, { name: form.name.trim() });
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

  const vehiclesByGarage = useMemo(() => {
    if (vehicles === null) return null;
    const grouped = new Map<string, VehicleRecord[]>();
    for (const vehicle of vehicles) {
      if (!vehicle.garageId) continue;
      const assigned = grouped.get(vehicle.garageId) ?? [];
      assigned.push(vehicle);
      grouped.set(vehicle.garageId, assigned);
    }
    return grouped;
  }, [vehicles]);

  const query = search.trim().toLowerCase();
  const filtered = garages.filter((garage) => {
    if (statusFilter === "ACTIVE" && !garage.isActive) return false;
    if (statusFilter === "INACTIVE" && garage.isActive) return false;
    const plates = vehiclesByGarage?.get(garage.id)?.map((vehicle) => vehicle.plateNumber) ?? [];
    return [garage.name, ...plates].join(" ").toLowerCase().includes(query);
  }).sort((left, right) => {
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
  const activeGarageCount = garages.filter((garage) => garage.isActive).length;

  const columns: DataTableColumn<GarageFullRecord>[] = [
    {
      key: "name",
      header: "Garage / Branch",
      width: "34%",
      render: (garage) => {
        const updatedAt = garage.updatedAt ?? garage.createdAt;
        const updatedTime = updatedAt ? Date.parse(updatedAt) : Number.NaN;
        return (
          <div className="min-w-0 space-y-1">
            <p className="break-words font-semibold text-[var(--color-text-primary)]">{garage.name}</p>
            {!Number.isNaN(updatedTime) && (
              <p className="text-xs text-[var(--color-text-secondary)]">
                Updated {new Date(updatedTime).toLocaleDateString()}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "vehicles",
      header: "Vehicles",
      width: "41%",
      render: (garage) => {
        const assigned = vehiclesByGarage?.get(garage.id) ?? [];
        if (vehiclesByGarage === null) {
          return <span className="text-sm text-[var(--color-text-secondary)]">Assignment details unavailable</span>;
        }
        const activeCount = assigned.filter((vehicle) => vehicle.isActive).length;
        const visiblePlates = assigned.slice(0, 3).map((vehicle) => vehicle.plateNumber);
        return (
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
              <Truck className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
              <span>{assigned.length} assigned</span>
              <span className="text-xs font-normal text-[var(--color-text-secondary)]">{activeCount} active</span>
            </div>
            {visiblePlates.length > 0 ? (
              <p className="break-words text-xs text-[var(--color-text-secondary)]">
                {visiblePlates.join(", ")}{assigned.length > visiblePlates.length ? `, +${assigned.length - visiblePlates.length} more` : ""}
              </p>
            ) : (
              <p className="text-xs text-[var(--color-text-secondary)]">No vehicles assigned</p>
            )}
          </div>
        );
      },
    },
    {
      key: "isActive",
      header: "Status",
      width: "15%",
      align: "center",
      render: (g) => <StatusBadge status={g.isActive ? "Active" : "Inactive"} />,
    },
    {
      key: "actions",
      header: "Actions",
      width: "10%",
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
          items={buildRecordLifecycleActions({
            onEdit: () => { setOpenMenuId(null); openEdit(g); },
            remove: vehicles !== null && !vehicles.some((vehicle) => vehicle.garageId === g.id)
              ? { label: "Delete", onClick: () => confirmDelete(g) }
              : undefined,
            isActive: g.isActive,
            onActiveChange: () => {
              setOpenMenuId(null);
              if (g.isActive) setActiveChangeTarget(g);
              else void toggleGarageActive(g);
            },
          })}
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
        subtitle="Manage branches assigned to vehicles and maintenance schedules."
        action={
          <div className="flex flex-wrap gap-2">
            <ActionButton id="create-garage-btn" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Garage
            </ActionButton>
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

      <div className="space-y-4">
        <TableToolbar
          search={
            <SearchInput
              placeholder="Search garages or vehicle plates..."
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              className="min-w-0 w-full sm:flex-1 sm:max-w-md"
            />
          }
          sort={
            <SortSelect
              label="Filter garages by status"
              value={statusFilter}
              onChange={(value) => { setStatusFilter(value as typeof statusFilter); setPage(1); }}
              options={[
                { value: "ALL", label: "All statuses" },
                { value: "ACTIVE", label: "Active garages" },
                { value: "INACTIVE", label: "Inactive garages" },
              ]}
              className="w-full sm:w-48"
            />
          }
          actions={<span className="text-sm text-[var(--color-text-secondary)]">{filtered.length} of {garages.length} garages | {activeGarageCount} active</span>}
        />

        <DataTable<GarageFullRecord>
          columns={columns}
          data={pageRows}
          getRowKey={(garage) => garage.id}
          loading={loading}
          minWidth="820px"
          emptyMessage={garageLoadError && garages.length === 0
            ? "Garage list could not be loaded. Retry to see current records."
            : query || statusFilter !== "ALL"
              ? "No garages match the current search and status filter."
              : "No garages registered yet."}
        />
        {!loading && filtered.length > pageSize && (
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        )}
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
