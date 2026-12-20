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
  FilterDropdown,
  FilterSelect,
  TableToolbar,
  ToastNotification,
  countActiveFilterGroups,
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
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [scheduleFilter, setScheduleFilter] = useState<"ALL" | "USED" | "UNUSED">("ALL");
  const [contactFilter, setContactFilter] = useState<"ALL" | "COMPLETE" | "INCOMPLETE">("ALL");
  const [showFilters, setShowFilters] = useState(false);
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
  const [actionToast, setActionToast] = useState("");

  useEffect(() => {
    if (!actionToast) return;
    const timeout = window.setTimeout(() => setActionToast(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [actionToast]);

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) {
      setLoading(true);
      setOpenMenuId(null);
    }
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
  }, {
    ready: !loading,
    paused: showModal || Boolean(deleteTarget || statusChangeTarget || busyProviderId) || saving,
    onError: (error) => {
      setOpenMenuId(null);
      setLoadError(
        `Unable to refresh providers: ${error instanceof Error ? error.message : "Please retry."} Showing the last loaded list.`,
      );
    },
  });

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [refresh]);

  function openCreate() {
    if (!canManage || loading || loadError) return;
    setName("");
    setContactPerson("");
    setPhone("");
    setAddress("");
    setEditingProvider(null);
    setError("");
    setShowModal(true);
  }

  function openEdit(provider: OutsourcedProviderRecord) {
    if (!canManage || loading || loadError) return;
    setName(provider.name);
    setContactPerson(provider.contactPerson ?? "");
    setPhone(provider.phone ?? "");
    setAddress(provider.address ?? "");
    setEditingProvider(provider);
    setError("");
    setShowModal(true);
  }

  async function saveProvider() {
    if (!canManage || saving || loading || loadError) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Provider name is required.");
      return;
    }

    setSaving(true);
    setError("");
    const trimmedContactPerson = contactPerson.trim();
    const trimmedPhone = phone.trim();
    const trimmedAddress = address.trim();
    try {
      if (editingProvider) {
        await updateOutsourcedProvider(editingProvider.id, {
          ...(!providerNameLocked ? { name: trimmedName } : {}),
          contactPerson: trimmedContactPerson,
          phone: trimmedPhone,
          address: trimmedAddress,
        });
      } else {
        await createOutsourcedProvider({
          name: trimmedName,
          contactPerson: trimmedContactPerson,
          phone: trimmedPhone,
          address: trimmedAddress,
        });
      }
      setShowModal(false);
      setName("");
      setContactPerson("");
      setPhone("");
      setAddress("");
      setEditingProvider(null);
      await refresh();
      setActionToast(editingProvider ? "Provider details saved." : "Provider added.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the provider.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(provider: OutsourcedProviderRecord) {
    if (!canManage || loading || loadError || busyProviderId) return;
    setBusyProviderId(provider.id);
    setError("");
    try {
      await updateOutsourcedProvider(provider.id, {
        isActive: !provider.isActive,
      });
      await refresh();
      if (provider.isActive) setStatusChangeTarget(null);
      setActionToast(provider.isActive ? "Provider deactivated." : "Provider activated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update provider.");
    } finally {
      setBusyProviderId(null);
    }
  }

  async function removeProvider() {
    if (!canManage || loading || loadError || busyProviderId || !deleteTarget) return;
    setBusyProviderId(deleteTarget.id);
    setError("");
    try {
      await deleteOutsourcedProvider(deleteTarget.id);
      setDeleteTarget(null);
      await refresh();
      setActionToast("Provider archived.");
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
    if (selectedStatuses.length > 0 && !selectedStatuses.some((status) =>
      status === "Active" ? provider.isActive : !provider.isActive,
    )) return false;
    if (scheduleFilter === "USED" && provider.usageCount === 0) return false;
    if (scheduleFilter === "UNUSED" && provider.usageCount > 0) return false;
    const hasCompleteContact = Boolean(provider.contactPerson?.trim() && provider.phone?.trim() && provider.address?.trim());
    if (contactFilter === "COMPLETE" && !hasCompleteContact) return false;
    if (contactFilter === "INCOMPLETE" && hasCompleteContact) return false;
    return [provider.name, provider.contactPerson, provider.phone, provider.address]
      .filter((value): value is string => Boolean(value?.trim()))
      .map((value) => value.trim())
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const totalPages = Math.max(1, Math.ceil(filteredProviders.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageProviders = filteredProviders.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const statusCounts = {
    Active: providers.filter((provider) => provider.isActive).length,
    Inactive: providers.filter((provider) => !provider.isActive).length,
  };
  const usedProviderCount = providers.filter((provider) => provider.usageCount > 0).length;
  const completeContactCount = providers.filter((provider) => Boolean(
    provider.contactPerson?.trim() && provider.phone?.trim() && provider.address?.trim(),
  )).length;
  const activeFilterCount = countActiveFilterGroups([
    { value: selectedStatuses, allValues: ["Active", "Inactive"] },
    { value: scheduleFilter, defaultValue: "ALL" },
    { value: contactFilter, defaultValue: "ALL" },
  ]);
  const columns: DataTableColumn<OutsourcedProviderRecord>[] = [
    {
      key: "name",
      header: "Provider",
      width: canManage ? "23%" : "27%",
      render: (provider) => (
        <div className="min-w-0 space-y-1">
          <p className="break-words font-semibold text-[var(--color-text-primary)]">{provider.name}</p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact details",
      width: canManage ? "22%" : "24%",
      render: (provider) => {
        const contact = provider.contactPerson?.trim();
        const phone = provider.phone?.trim();
        return (
          <div className="min-w-0 space-y-1.5 text-body">
            <p className="flex min-w-0 items-center gap-2 break-words font-medium text-[var(--color-text-primary)]">
              <UserRound className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
              {contact || <span className="font-normal text-[var(--color-text-secondary)]">Contact not listed</span>}
            </p>
            {phone ? (
              <a
                href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                className="flex min-w-0 items-center gap-2 break-all text-body text-[var(--color-brand-primary)] underline-offset-2 hover:underline"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {phone}
              </a>
            ) : (
              <p className="text-caption text-[var(--color-text-secondary)]">Phone not provided</p>
            )}
          </div>
        );
      },
    },
    {
      key: "address",
      header: "Service address",
      width: canManage ? "23%" : "25%",
      render: (provider) => provider.address?.trim() ? (
        <p className="flex min-w-0 items-start gap-2 break-words text-body text-[var(--color-text-primary)]">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
          <span>{provider.address.trim()}</span>
        </p>
      ) : <span className="text-body text-[var(--color-text-secondary)]">Address not provided</span>,
    },
    {
      key: "usageCount",
      header: "Schedules",
      width: canManage ? "12%" : "13%",
      render: (provider) => (
        <p className="font-semibold tabular-nums text-[var(--color-text-primary)]">{provider.usageCount}</p>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      width: canManage ? "12%" : "11%",
      render: (provider) => (
        <div className="space-y-1.5">
          <StatusBadge status={provider.isActive ? "Active" : "Inactive"} />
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
        if (loadError) {
          return <span className="text-caption text-[var(--color-text-secondary)]" title="Retry to refresh provider data before making changes.">Actions unavailable</span>;
        }
        if (isBusy) {
          return <span className="text-caption text-[var(--color-text-secondary)]">Updating…</span>;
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
      {actionToast && <ToastNotification type="success" message={actionToast} />}
      <PageHeader
        icon={Building2}
        title="OUTSOURCED PROVIDERS"
        subtitle="Manage provider contacts and availability. Names lock after use in a schedule."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <ActionButton onClick={openCreate} disabled={loading || Boolean(loadError)}>
                <Plus className="h-4 w-4" />
                Create Provider
              </ActionButton>
            )}
          </div>
        }
      />

      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="rounded-lg border border-[var(--color-brand-danger)] px-3 py-1.5 font-semibold text-[var(--color-brand-danger)] transition hover:bg-[var(--color-error-bg)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">
          {error}
        </p>
      )}

      <div className="min-w-0">
        <div className="border-b border-[var(--color-divider)] p-5">
          <TableToolbar
            className="!mb-0"
            search={<SearchInput
              placeholder="Search by provider, contact, phone, or address..."
              aria-label="Search providers by name, contact, phone, or address"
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
                setScheduleFilter("ALL");
                setContactFilter("ALL");
                setPage(1);
                setShowFilters(false);
              }}
              activeCount={activeFilterCount}
              showDateRange={false}
              notifyOnChange={false}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <FilterSelect
                  label="Schedule use"
                  ariaLabel="Filter providers by schedule use"
                  value={scheduleFilter}
                  onChange={(value) => { setScheduleFilter(value as typeof scheduleFilter); setPage(1); }}
                  options={[
                    { value: "ALL", label: "All providers", count: providers.length },
                    { value: "USED", label: "Used in schedules", count: usedProviderCount },
                    { value: "UNUSED", label: "Not used in schedules", count: providers.length - usedProviderCount },
                  ]}
                />
                <FilterSelect
                  label="Contact details"
                  ariaLabel="Filter providers by contact detail completeness"
                  value={contactFilter}
                  onChange={(value) => { setContactFilter(value as typeof contactFilter); setPage(1); }}
                  options={[
                    { value: "ALL", label: "Any completeness", count: providers.length },
                    { value: "COMPLETE", label: "Complete details", count: completeContactCount },
                    { value: "INCOMPLETE", label: "Missing details", count: providers.length - completeContactCount },
                  ]}
                />
              </div>
            </FilterDropdown>}
          />
        </div>
        <DataTable<OutsourcedProviderRecord>
          columns={columns}
          data={pageProviders}
          getRowKey={(provider) => provider.id}
          loading={loading}
          minWidth="1060px"
          emptyMessage={loadError && providers.length === 0
            ? "Provider list could not be loaded. Retry to load current records."
            : query || activeFilterCount > 0
              ? "No providers match the current search and filters."
              : "No providers registered yet."}
        />
        {!loading && filteredProviders.length > pageSize && <div className="border-t border-[var(--color-divider)] px-5">
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredProviders.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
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
          validationType="alphanumeric"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Northline Auto Services"
          disabled={providerNameLocked}
          className={providerNameLocked ? "disabled:cursor-not-allowed disabled:bg-[var(--color-page-bg)] disabled:text-[var(--color-text-secondary)]" : ""}
          helperText={providerNameLocked ? "This name is fixed because schedules reference this provider. Contact details can still be updated." : undefined}
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <FormInput
            id="provider-contact-person"
            label="Contact person"
            validationType="letters"
            value={contactPerson}
            onChange={(event) => setContactPerson(event.target.value)}
            placeholder="e.g. Maria Santos"
          />
          <FormInput
            id="provider-phone"
            label="Phone"
            validationType="phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="e.g. +63 912 345 6789"
          />
          <div className="sm:col-span-2">
            <FormInput
              id="provider-address"
              label="Address"
              validationType="alphanumeric"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Shop street address"
            />
          </div>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg border border-[var(--color-brand-danger)] bg-[var(--color-error-bg)] p-3 text-body text-[var(--color-brand-danger)]">{error}</p>}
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
