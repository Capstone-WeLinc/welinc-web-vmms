import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { Building2, MapPin, Phone, Plus, UserRound } from "lucide-react";
import {
  ActionMenu,
  ActionButton,
  ConfirmationModal,
  DataTable,
  FormInput,
  Modal,
  SearchInput,
  StatusBadge,
  Pagination,
  SortSelect,
  TableToolbar,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { useAuthStore } from "../../store/authStore";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { canManageSchedules } from "../../lib/utils/permissions";
import { buildRecordLifecycleActions } from "../../lib/utils/recordLifecycleActions";
import {
  createOutsourcedProvider,
  deleteOutsourcedProvider,
  getOutsourcedProviders,
  updateOutsourcedProvider,
  type OutsourcedProviderRecord,
} from "../../lib/api/vmmsApi";

export default function OutsourcedProviders() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const canManage = canManageSchedules(currentUser);
  const [providers, setProviders] = useState<OutsourcedProviderRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [editingProvider, setEditingProvider] = useState<OutsourcedProviderRecord | null>(null);
  const providerNameLocked = Boolean(editingProvider && editingProvider.usageCount > 0);
  const [showModal, setShowModal] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<OutsourcedProviderRecord | null>(null);
  const [statusChangeTarget, setStatusChangeTarget] =
    useState<OutsourcedProviderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      setProviders(await getOutsourcedProviders());
      setLoadError("");
    } catch (e) {
      if (showLoading) setLoadError(e instanceof Error ? e.message : "Unable to load providers.");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  usePageRefresh(async () => {
    const data = await getOutsourcedProviders();
    return () => {
      setProviders(data);
      setLoadError("");
    };
  }, { ready: !loading, paused: showModal || Boolean(deleteTarget || statusChangeTarget || busyProviderId) || saving });

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [refresh]);

  function openCreate() {
    setName("");
    setContactPerson("");
    setPhone("");
    setAddress("");
    setEditingProvider(null);
    setError("");
    setShowModal(true);
  }

  function openEdit(provider: OutsourcedProviderRecord) {
    if (!canManage) return;
    setName(provider.name);
    setContactPerson(provider.contactPerson ?? "");
    setPhone(provider.phone ?? "");
    setAddress(provider.address ?? "");
    setEditingProvider(provider);
    setError("");
    setShowModal(true);
  }

  async function saveProvider() {
    if (!canManage || saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Provider name is required.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      if (editingProvider) {
        await updateOutsourcedProvider(editingProvider.id, {
          ...(!providerNameLocked ? { name: trimmedName } : {}),
          contactPerson,
          phone,
          address,
        });
      } else {
        await createOutsourcedProvider({
          name: trimmedName,
          contactPerson,
          phone,
          address,
        });
      }
      setShowModal(false);
      setName("");
      setContactPerson("");
      setPhone("");
      setAddress("");
      setEditingProvider(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the provider.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(provider: OutsourcedProviderRecord) {
    setBusyProviderId(provider.id);
    setError("");
    try {
      await updateOutsourcedProvider(provider.id, {
        isActive: !provider.isActive,
      });
      await refresh();
      if (provider.isActive) setStatusChangeTarget(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update provider.");
    } finally {
      setBusyProviderId(null);
    }
  }

  async function removeProvider() {
    if (!deleteTarget) return;
    setBusyProviderId(deleteTarget.id);
    setError("");
    try {
      await deleteOutsourcedProvider(deleteTarget.id);
      setDeleteTarget(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to archive provider.");
    } finally {
      setBusyProviderId(null);
    }
  }

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [openMenuId]);

  const query = search.trim().toLowerCase();
  const filteredProviders = providers.filter((provider) => {
    if (statusFilter === "ACTIVE" && !provider.isActive) return false;
    if (statusFilter === "INACTIVE" && provider.isActive) return false;
    return [provider.name, provider.contactPerson, provider.phone, provider.address]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const totalPages = Math.max(1, Math.ceil(filteredProviders.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageProviders = filteredProviders.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const activeProviderCount = providers.filter((provider) => provider.isActive).length;
  const totalScheduleReferences = providers.reduce((total, provider) => total + provider.usageCount, 0);
  const columns: DataTableColumn<OutsourcedProviderRecord>[] = [
    {
      key: "name",
      header: "Provider",
      width: canManage ? "23%" : "27%",
      render: (provider) => (
        <div className="min-w-0 space-y-1">
          <p className="break-words font-semibold text-[var(--color-text-primary)]">{provider.name}</p>
          <p className="text-xs text-[var(--color-text-secondary)]">Registered service provider</p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact details",
      width: canManage ? "22%" : "24%",
      render: (provider) => (
        <div className="min-w-0 space-y-1.5 text-sm">
          <p className="flex min-w-0 items-center gap-2 break-words font-medium text-[var(--color-text-primary)]">
            <UserRound className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
            {provider.contactPerson || <span className="font-normal text-[var(--color-text-secondary)]">Contact not listed</span>}
          </p>
          {provider.phone ? (
            <a
              href={`tel:${provider.phone.replace(/[^\d+]/g, "")}`}
              className="flex min-w-0 items-center gap-2 break-all text-sm text-[var(--color-brand-primary)] underline-offset-2 hover:underline"
            >
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {provider.phone}
            </a>
          ) : (
            <p className="text-xs text-[var(--color-text-secondary)]">Phone not provided</p>
          )}
        </div>
      ),
    },
    {
      key: "address",
      header: "Service address",
      width: canManage ? "23%" : "25%",
      render: (provider) => provider.address ? (
        <p className="flex min-w-0 items-start gap-2 break-words text-sm text-[var(--color-text-primary)]">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
          <span>{provider.address}</span>
        </p>
      ) : <span className="text-sm text-[var(--color-text-secondary)]">Address not provided</span>,
    },
    {
      key: "usageCount",
      header: "Schedules",
      width: canManage ? "12%" : "13%",
      render: (provider) => (
        <div className="space-y-0.5">
          <p className="font-semibold tabular-nums text-[var(--color-text-primary)]">{provider.usageCount}</p>
          <p className="text-xs text-[var(--color-text-secondary)]">
            {provider.usageCount === 1 ? "schedule reference" : "schedule references"}
          </p>
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      width: canManage ? "12%" : "11%",
      render: (provider) => (
        <div className="space-y-1.5">
          <StatusBadge status={provider.isActive ? "Active" : "Inactive"} />
          <p className="text-xs text-[var(--color-text-secondary)]">
            {provider.isActive ? "Available for new schedules" : "Unavailable for new schedules"}
          </p>
        </div>
      ),
    },
  ];

  if (canManage) {
    columns.push({
      key: "actions",
      header: "Actions",
      width: "8%",
      align: "center",
      render: (provider) => {
        const isBusy = busyProviderId === provider.id;
        const isUsed = provider.usageCount > 0;
        if (isBusy) {
          return <span className="text-xs text-[#64748b]">Updating…</span>;
        }

        return (
          <ActionMenu
            open={openMenuId === provider.id}
            onDismiss={() => setOpenMenuId(null)}
            onToggle={(event: MouseEvent<HTMLButtonElement>) => {
              event.stopPropagation();
              setOpenMenuId((current) => (current === provider.id ? null : provider.id));
            }}
            items={buildRecordLifecycleActions({
              onEdit: () => {
                setOpenMenuId(null);
                openEdit(provider);
              },
              remove: !isUsed ? {
                label: "Archive",
                onClick: () => {
                  setOpenMenuId(null);
                  setDeleteTarget(provider);
                },
              } : undefined,
              isActive: provider.isActive,
              onActiveChange: () => {
                setOpenMenuId(null);
                if (provider.isActive) setStatusChangeTarget(provider);
                else void toggle(provider);
              },
            })}
          />
        );
      },
    });
  }

  return (
    <div>
      <PageHeader
        icon={Building2}
        title="OUTSOURCED PROVIDERS"
        subtitle="Manage provider contacts and availability. Names lock after use in a schedule."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <ActionButton onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Create Provider
              </ActionButton>
            )}
          </div>
        }
      />

      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold text-red-800 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="space-y-4">
        <TableToolbar
          search={
            <SearchInput
              placeholder="Search by provider, contact, phone, or address..."
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              className="min-w-0 w-full sm:flex-1 sm:max-w-md"
            />
          }
          sort={
            <SortSelect
              label="Filter providers by status"
              value={statusFilter}
              onChange={(value) => { setStatusFilter(value as typeof statusFilter); setPage(1); }}
              options={[
                { value: "ALL", label: "All statuses" },
                { value: "ACTIVE", label: "Active providers" },
                { value: "INACTIVE", label: "Inactive providers" },
              ]}
              className="w-full sm:w-52"
            />
          }
          actions={<span className="max-w-full text-sm text-[var(--color-text-secondary)]">{filteredProviders.length} shown | {activeProviderCount} active | {totalScheduleReferences} schedule references</span>}
        />

        <DataTable<OutsourcedProviderRecord>
          columns={columns}
          data={pageProviders}
          getRowKey={(provider) => provider.id}
          loading={loading}
          minWidth="1100px"
          emptyMessage={loadError && providers.length === 0
            ? "Provider list could not be loaded. Retry to load current records."
            : query || statusFilter !== "ALL"
              ? "No providers match the current search and status filter."
              : "No providers registered yet."}
        />
        {!loading && filteredProviders.length > pageSize && (
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredProviders.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        )}
      </div>
      <Modal
        isOpen={showModal}
        title={editingProvider ? "Edit Provider" : "Create New Provider"}
        onClose={() => {
          if (saving) return;
          setShowModal(false);
          setError("");
        }}
        busy={saving}
        closeDisabled={saving}
        closeOnOverlay={!saving}
        onConfirm={() => void saveProvider()}
        confirmLabel={saving ? "Saving…" : editingProvider ? "Save Provider" : "Create Provider"}
        size="md"
      >
        <FormInput
          id="provider-name"
          label="Provider Name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Northline Auto Services"
          disabled={providerNameLocked}
          className={providerNameLocked ? "disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600" : ""}
          helperText={providerNameLocked ? "This name is fixed because schedules reference this provider. Contact details can still be updated." : undefined}
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <FormInput
            id="provider-contact-person"
            label="Contact person"
            value={contactPerson}
            onChange={(event) => setContactPerson(event.target.value)}
            placeholder="e.g. Maria Santos"
          />
          <FormInput
            id="provider-phone"
            label="Phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="e.g. +63 912 345 6789"
          />
          <div className="sm:col-span-2">
            <FormInput
              id="provider-address"
              label="Address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Shop street address"
            />
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </Modal>

      <ConfirmationModal
        isOpen={deleteTarget !== null}
        title="Archive outsourced provider"
        message={
          deleteTarget
            ? `Archive "${deleteTarget.name}"? It will be removed from the provider list while its record is retained. Create a provider with the same name to restore it.`
            : ""
        }
        confirmLabel={
          busyProviderId === deleteTarget?.id ? "Archiving…" : "Archive provider"
        }
        variant="danger"
        busy={busyProviderId === deleteTarget?.id}
        onConfirm={() => void removeProvider()}
        onCancel={() => {
          if (busyProviderId === null) setDeleteTarget(null);
        }}
      />
      <ConfirmationModal
        isOpen={statusChangeTarget !== null}
        title="Deactivate outsourced provider?"
        variant="danger"
        message={statusChangeTarget ? (
          <p>Deactivate {statusChangeTarget.name}? It will no longer be available for new outsourced maintenance schedules. Existing schedule and service history will remain.</p>
        ) : ""}
        confirmLabel={busyProviderId === statusChangeTarget?.id ? "Deactivating…" : "Deactivate provider"}
        busy={busyProviderId === statusChangeTarget?.id}
        onConfirm={() => {
          if (statusChangeTarget) void toggle(statusChangeTarget);
        }}
        onCancel={() => {
          if (busyProviderId === null) setStatusChangeTarget(null);
        }}
      />
    </div>
  );
}
