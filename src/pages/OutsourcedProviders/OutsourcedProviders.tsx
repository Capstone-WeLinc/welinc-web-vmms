import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { Check, Pencil, Plus, Trash2, Warehouse, X } from "lucide-react";
import {
  ActionMenu,
  ConfirmationModal,
  DataTable,
  FormInput,
  Modal,
  SearchInput,
  StatusBadge,
  Pagination,
} from "../../components/ui";
import type { DataTableColumn } from "../../components/ui";
import PageHeader from "../../components/PageHeader/PageHeader";
import { useAuthStore } from "../../store/authStore";
import { usePageRefresh } from "../../lib/hooks/usePageRefresh";
import { canManageSchedules } from "../../lib/utils/permissions";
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [editingProvider, setEditingProvider] = useState<OutsourcedProviderRecord | null>(null);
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
    setName(provider.name);
    setContactPerson(provider.contactPerson ?? "");
    setPhone(provider.phone ?? "");
    setAddress(provider.address ?? "");
    setEditingProvider(provider);
    setError("");
    setShowModal(true);
  }

  async function saveProvider() {
    if (saving) return;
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
          name: trimmedName,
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

  const filteredProviders = providers.filter((provider) =>
    provider.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filteredProviders.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageProviders = filteredProviders.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const columns: DataTableColumn<OutsourcedProviderRecord>[] = [
    {
      key: "name",
      header: "Provider Name",
      width: "40%",
      render: (provider) => (
        <div className="space-y-1">
          <p className="font-bold text-[#141827]">{provider.name}</p>
          {(provider.contactPerson || provider.phone || provider.address) && (
            <p className="text-xs leading-5 text-[#64748b]">
              {[provider.contactPerson, provider.phone, provider.address]
                .filter(Boolean)
                .join(" | ")}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "usageCount",
      header: "Used by",
      width: "25%",
      render: (provider) =>
        provider.usageCount === 0
          ? "Not used"
          : `${provider.usageCount} ${provider.usageCount === 1 ? "schedule" : "schedules"}`,
    },
    {
      key: "isActive",
      header: "Status",
      width: "20%",
      align: "center",
      render: (provider) => <StatusBadge status={provider.isActive ? "Active" : "Inactive"} />,
    },
  ];

  if (canManage) {
    columns.push({
      key: "actions",
      header: "Actions",
      width: "15%",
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
            items={[
              {
                label: "Edit details",
                icon: Pencil,
                onClick: () => {
                  setOpenMenuId(null);
                  openEdit(provider);
                },
              },
              ...(!isUsed
                ? [
                    {
                      label: "Archive",
                      icon: Trash2,
                      danger: true,
                      onClick: () => {
                        setOpenMenuId(null);
                        setDeleteTarget(provider);
                      },
                    },
                  ]
                : []),
              {
                label: provider.isActive ? "Deactivate" : "Activate",
                icon: provider.isActive ? X : Check,
                onClick: () => {
                  setOpenMenuId(null);
                  if (provider.isActive) setStatusChangeTarget(provider);
                  else void toggle(provider);
                },
              },
            ]}
          />
        );
      },
    });
  }

  return (
    <div>
      <PageHeader
        icon={Warehouse}
        title="OUTSOURCED PROVIDERS"
        subtitle="Manage provider contacts and availability. Names remain fixed after use in a schedule."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <button
                type="button"
                onClick={openCreate}
                className="flex items-center gap-2 rounded-xl bg-[#070b45] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#11175f]"
              >
                <Plus className="h-4 w-4" />
                Create Provider
              </button>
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

      <div className="overflow-hidden rounded-2xl border border-[#dde4ef] bg-white">
        <div className="border-b border-[#dde4ef] p-5">
          <SearchInput
            placeholder="Search providers by name…"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            className="max-w-sm"
          />
        </div>
        <DataTable<OutsourcedProviderRecord>
            columns={columns}
            data={pageProviders}
            getRowKey={(provider) => provider.id}
            loading={loading}
            emptyMessage={loadError && providers.length === 0 ? "Provider list could not be loaded." : providers.length ? "No providers match your search." : "No providers registered."}
          />
        {!loading && filteredProviders.length > pageSize && <div className="border-t border-[#dde4ef] px-5">
          <Pagination page={currentPage} totalPages={totalPages} totalItems={filteredProviders.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
        </div>}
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
