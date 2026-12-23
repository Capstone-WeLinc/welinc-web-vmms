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
  FilterDropdown,
  FilterSelect,
  TableToolbar,
  countActiveFilterGroups,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import { Modal, FormInput } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { buildRecordLifecycleActions } from "../../lib/utils/recordLifecycleActions";
import { useAuthStore } from "../../store/authStore";
import { canManageVehicles } from "../../lib/utils/permissions";

const emptyForm = () => ({ name: "", address: "" });

export default function Garages() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canManage = canManageVehicles(currentUser);
  const [garages, setGarages] = useState<GarageFullRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[] | null>(null);
  const [garageLoadError, setGarageLoadError] = useState("");
  const [vehicleLoadError, setVehicleLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [assignmentFilter, setAssignmentFilter] = useState<"ALL" | "ASSIGNED" | "UNASSIGNED">("ALL");
  const [showFilters, setShowFilters] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; address?: string }>({});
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
        setOpenMenuId(null);
        setGarageLoadError("Failed to load garages. Retry to check the current list.");
      }
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleLoadError("");
      } else {
        setAssignmentFilter("ALL");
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
        setOpenMenuId(null);
        setGarageLoadError("Failed to refresh garages. Showing the last loaded list.");
      }
      if (vehicleResult.status === "fulfilled") {
        setVehicles(vehicleResult.value);
        setVehicleLoadError("");
      } else {
        setAssignmentFilter("ALL");
        setVehicleLoadError("Vehicle assignments could not be refreshed. Showing the last loaded assignments; garage deletion is disabled until refresh succeeds.");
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
    if (!canManage || loading || garageLoadError) return;
    setForm(emptyForm());
    setFieldErrors({});
    setFormError("");
    setModalMode("create");
    setSelectedId(null);
    setShowModal(true);
  };

  const openEdit = (g: GarageFullRecord) => {
    if (!canManage || loading || garageLoadError) return;
    setForm({ name: g.name, address: g.address ?? "" });
    setFieldErrors({});
    setFormError("");
    setModalMode("edit");
    setSelectedId(g.id);
    setShowModal(true);
  };

  const handleRequestSave = () => {
    if (!canManage || loading || garageLoadError) return;
    const errors: { name?: string; address?: string } = {};
    if (!form.name.trim()) errors.name = "Garage name is required.";
    if (!form.address.trim()) errors.address = "Garage address is required.";
    setFieldErrors(errors);
    setFormError("");
    if (Object.keys(errors).length > 0) return;
    setIsSaveConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!canManage || loading || garageLoadError) return;
    const errors: { name?: string; address?: string } = {};
    if (!form.name.trim()) errors.name = "Garage name is required.";
    if (!form.address.trim()) errors.address = "Garage address is required.";
    setFieldErrors(errors);
    setFormError("");
    if (Object.keys(errors).length > 0) {
      setIsSaveConfirmOpen(false);
      return;
    }
    setSaving(true);
    try {
      if (modalMode === "create") {
        await createGarageRecord({ ...form, name: form.name.trim(), address: form.address.trim(), isActive: true });
        showToast("Garage created successfully.");
      } else if (selectedId) {
        await updateGarageRecord(selectedId, { name: form.name.trim(), address: form.address.trim() });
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
    if (!canManage || loading || garageLoadError) return;
    if (vehicles === null || vehicleLoadError) {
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
    if (!canManage || loading || garageLoadError) return;
    if (!deleteId) return;
    if (vehicles === null || vehicleLoadError) {
      setDeleteError("Vehicle assignments could not be verified. Refresh the list before deleting this garage.");
      return;
    }
    if (vehicles.some((vehicle) => vehicle.garageId === deleteId)) {
      setDeleteError("This garage still has assigned vehicles. Reassign them before deleting the garage.");
      return;
    }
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
    if (!canManage || loading || garageLoadError) return;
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
  const vehicleAssignmentsAvailable = vehiclesByGarage !== null && !vehicleLoadError;

  const query = search.trim().toLowerCase();
  const filtered = garages.filter((garage) => {
    if (selectedStatuses.length > 0 && !selectedStatuses.some((status) =>
      status === "Active" ? garage.isActive : !garage.isActive,
    )) return false;
    const assignedCount = vehiclesByGarage?.get(garage.id)?.length ?? 0;
    if (assignmentFilter === "ASSIGNED" && vehicleAssignmentsAvailable && assignedCount === 0) return false;
    if (assignmentFilter === "UNASSIGNED" && vehicleAssignmentsAvailable && assignedCount > 0) return false;
    const plates = vehicleAssignmentsAvailable
      ? vehiclesByGarage?.get(garage.id)?.map((vehicle) => vehicle.plateNumber) ?? []
      : [];
    return [garage.name, garage.address ?? "", ...plates].join(" ").toLowerCase().includes(query);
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
  const statusCounts = {
    Active: garages.filter((garage) => garage.isActive).length,
    Inactive: garages.filter((garage) => !garage.isActive).length,
  };
  const assignedGarageCount = garages.filter((garage) => (vehiclesByGarage?.get(garage.id)?.length ?? 0) > 0).length;
  const unassignedGarageCount = garages.length - assignedGarageCount;
  const activeFilterCount = countActiveFilterGroups([
    { value: selectedStatuses, allValues: ["Active", "Inactive"] },
    { value: assignmentFilter, defaultValue: "ALL" },
  ]);
  const columns: DataTableColumn<GarageFullRecord>[] = [
    {
      key: "name",
      header: "Garage / Branch",
      width: "23%",
      render: (garage) => <p className="break-words font-semibold text-[var(--color-text-primary)]">{garage.name}</p>,
    },
    {
      key: "address",
      header: "Address",
      width: "34%",
      render: (garage) => <p className="break-words text-body text-[var(--color-text-secondary)]">{garage.address || "Address not provided"}</p>,
    },
    {
      key: "vehicles",
      header: "Vehicles",
      width: "27%",
      render: (garage) => {
        const assigned = vehiclesByGarage?.get(garage.id) ?? [];
        if (vehiclesByGarage === null) {
          return <span className="text-body text-[var(--color-text-secondary)]">Assignment details unavailable</span>;
        }
        if (!vehicleAssignmentsAvailable) {
          return <span className="text-body text-[var(--color-text-secondary)]">Last known: {assigned.length} assigned</span>;
        }
        return (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-2 text-body font-semibold text-[var(--color-text-primary)]">
              <Truck className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
              <span>{assigned.length} assigned</span>
            </span>
            {assigned.length === 0 && <span className="text-body text-[var(--color-text-secondary)]">No vehicles assigned</span>}
          </div>
        );
      },
    },
    {
      key: "isActive",
      header: "Status",
      width: "9%",
      align: "center",
      render: (g) => <StatusBadge status={g.isActive ? "Active" : "Inactive"} />,
    },
  ];

  if (canManage) {
    columns.push({
      key: "actions",
      header: "Actions",
      width: "7%",
      align: "center",
      render: (g) => garageLoadError ? (
        <span className="text-caption text-[var(--color-text-secondary)]">Actions unavailable</span>
      ) : busyGarageId === g.id ? (
        <span className="text-caption text-[var(--color-text-secondary)]">Updating…</span>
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
            remove: vehicles !== null && !vehicleLoadError && !vehicles.some((vehicle) => vehicle.garageId === g.id)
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
    });
  }

  return (
    <div>
      {toast && (
        <ToastNotification message={toast.message} type={toast.type} />
      )}

      <PageHeader
        icon={Warehouse}
        title="SERVICE GARAGES"
        help="garages"
        subtitle="Manage branches assigned to vehicles and maintenance schedules."
        action={
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <ActionButton id="create-garage-btn" onClick={openCreate} disabled={loading || Boolean(garageLoadError)}>
                <Plus className="h-4 w-4" />
                Create Garage
              </ActionButton>
            )}
          </div>
        }
      />

      {(garageLoadError || vehicleLoadError) && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">
          <span>{[garageLoadError, vehicleLoadError].filter(Boolean).join(" ")}</span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-[var(--color-brand-danger)] px-3 py-1.5 font-semibold text-[var(--color-brand-danger)] transition hover:bg-[var(--color-error-bg)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      <div className="min-w-0">
        <div className="border-b border-[var(--color-divider)] p-5">
          <TableToolbar
            className="!mb-0"
            search={<SearchInput
              placeholder="Search garages, addresses, or vehicle plates..."
              aria-label="Search garages by name, address, or assigned vehicle plate"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              className="w-full max-w-[30rem]"
            />}
            actions={<FilterDropdown
              open={showFilters}
              onToggle={() => { setOpenMenuId(null); setShowFilters((current) => !current); }}
              statuses={["Active", "Inactive"]}
              statusCounts={statusCounts}
              selectedStatuses={selectedStatuses}
              onStatusChange={(statuses) => { setSelectedStatuses(statuses); setPage(1); }}
              dateFrom=""
              dateTo=""
              onDateFromChange={() => {}}
              onDateToChange={() => {}}
              onClear={() => {
                setSelectedStatuses([]);
                setAssignmentFilter("ALL");
                setPage(1);
                setShowFilters(false);
              }}
              activeCount={activeFilterCount}
              showDateRange={false}
              notifyOnChange={false}
            >
              <FilterSelect
                label="Vehicle assignments"
                ariaLabel="Filter garages by vehicle assignments"
                value={assignmentFilter}
                disabled={!vehicleAssignmentsAvailable}
                onChange={(value) => {
                  setAssignmentFilter(value as typeof assignmentFilter);
                  setPage(1);
                }}
                options={[
                  { value: "ALL", label: "All garages", count: garages.length },
                  { value: "ASSIGNED", label: "Has assigned vehicles", count: vehicleAssignmentsAvailable ? assignedGarageCount : undefined },
                  { value: "UNASSIGNED", label: "No assigned vehicles", count: vehicleAssignmentsAvailable ? unassignedGarageCount : undefined },
                ]}
              />
            </FilterDropdown>}
          />
        </div>
        <DataTable<GarageFullRecord>
          columns={columns}
          data={pageRows}
          getRowKey={(garage) => garage.id}
          loading={loading}
          minWidth="820px"
          emptyMessage={garageLoadError && garages.length === 0
            ? "Garage list could not be loaded. Retry to see current records."
            : query || activeFilterCount > 0
              ? "No garages match the current search and filters."
              : "No garages registered yet."}
        />
        {!loading && filtered.length > pageSize && <div className="border-t border-[var(--color-divider)] px-5">
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        </div>}
      </div>
      {/* Create / Edit Modal */}
      <Modal
        isOpen={canManage && showModal}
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
            <div className="rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-caption font-semibold text-[var(--color-brand-danger)]">
              {formError}
            </div>
          )}

          <FormInput
            id="garage-name"
            label="Garage Name"
            validationType="alphanumeric"
            required
            error={Boolean(fieldErrors.name)}
            errorMessage={fieldErrors.name}
            value={form.name}
            onChange={(e) => {
              const name = e.target.value;
              setForm({ ...form, name });
              if (name.trim()) setFieldErrors((current) => ({ ...current, name: undefined }));
            }}
            placeholder="e.g. Sta. Rosa Terminal"
          />

          <FormInput
            id="garage-address"
            label="Address"
            required
            error={Boolean(fieldErrors.address)}
            errorMessage={fieldErrors.address}
            maxLength={500}
            value={form.address}
            onChange={(e) => {
              const address = e.target.value;
              setForm({ ...form, address });
              if (address.trim()) setFieldErrors((current) => ({ ...current, address: undefined }));
            }}
            placeholder="Street, barangay, city, province, postal code"
          />

        </div>
      </Modal>

      <ConfirmationModal
        isOpen={canManage && isSaveConfirmOpen}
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
        isOpen={canManage && !!deleteId}
        title="Delete Garage"
        message={(
          <>
            <p>Are you sure you want to delete garage "{deleteName}"? This action cannot be undone.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">{deleteError}</p>}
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
        isOpen={canManage && activeChangeTarget !== null}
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
