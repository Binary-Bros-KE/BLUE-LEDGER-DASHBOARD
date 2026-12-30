"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Eye, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/Badge";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TenantFormModal } from "@/components/tenants/TenantFormModal";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { useAuth } from "@/lib/auth-context";
import { formatCents } from "@/lib/money";
import { ONE_TIME_FEE_TONE, oneTimeFeeStatus } from "@/lib/one-time-fee";
import type { BillingCycle, LicenseStatus, Outlet, Plan, Subscription, Tenant } from "@/lib/types";

const LICENSE_TONE: Record<LicenseStatus, "blue" | "green" | "red" | "muted"> = {
  TRIAL: "blue",
  ACTIVE: "green",
  SUSPENDED: "red",
  CANCELLED: "muted",
};

type CycleFilter = BillingCycle | "all";
type PaymentFilter = "all" | "overdue" | "current";
type Filters = { cycle: CycleFilter; payment: PaymentFilter; outlet: string };

const CYCLE_OPTIONS: { value: CycleFilter; label: string }[] = [
  { value: "all", label: "All billing" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "YEARLY", label: "Yearly" },
  { value: "ONCE", label: "One-time" },
];

const PAYMENT_OPTIONS: { value: PaymentFilter; label: string }[] = [
  { value: "all", label: "All payments" },
  { value: "overdue", label: "Overdue" },
  { value: "current", label: "Up to date" },
];

/** What the tenant is actually billed each period, as the server charges it: a YEARLY plan pays its
 * maintenance fee every year (its priceCents was the one-time purchase, shown small underneath with
 * whether it has been paid). */
function PlanPrice({ tenant, subscription }: { tenant: Tenant; subscription: Subscription }) {
  const oneTime = oneTimeFeeStatus(subscription, tenant.oneTimePaidCents ?? 0, tenant.currency);
  const yearly = subscription.billingCycle === "YEARLY" && subscription.maintenanceFeeCents;
  return (
    <>
      <p>
        {yearly ? `${formatCents(subscription.maintenanceFeeCents, tenant.currency)}/yr` : formatCents(subscription.priceCents, tenant.currency)}
      </p>
      {oneTime && (
        <p className="text-[10px] text-navy/45">
          {yearly ? `One-time ${formatCents(subscription.priceCents, tenant.currency)} · ` : "One-time · "}
          <span className={`font-bold ${ONE_TIME_FEE_TONE[oneTime.state]}`}>{oneTime.label}</span>
        </p>
      )}
    </>
  );
}

/** Every filter combines with the others — e.g. Yearly + Overdue + one outlet. */
function matchesFilters(tenant: Tenant, filters: Filters): boolean {
  if (filters.cycle !== "all" && tenant.subscription?.billingCycle !== filters.cycle) return false;
  if (filters.payment !== "all" && (daysOverdue(tenant) !== null) !== (filters.payment === "overdue")) return false;
  return !filters.outlet || tenant.outletId === filters.outlet;
}

/** Same rule as the Billing tab: overdue once the next due date has passed. */
function daysOverdue(tenant: Tenant, now = Date.now()): number | null {
  const due = tenant.subscription?.nextDueDate;
  if (!due) return null;
  const ms = now - new Date(due).getTime();
  return ms > 0 ? Math.floor(ms / 86_400_000) : null;
}

function NextDue({ tenant }: { tenant: Tenant }) {
  const due = tenant.subscription?.nextDueDate;
  const days = daysOverdue(tenant);
  return (
    <>
      {due ? formatDate(due) : "—"}
      {days !== null && (
        <span className="mt-0.5 block font-bold text-red">
          {days === 0 ? "Overdue today" : `${days} day${days === 1 ? "" : "s"} overdue`}
        </span>
      )}
    </>
  );
}

export default function TenantsPage() {
  const { account } = useAuth();
  const isSuperAdmin = account?.role === "SUPER_ADMIN";

  const [tenants, setTenants] = useState<Tenant[] | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filters, setFilters] = useState<Filters>({ cycle: "all", payment: "all", outlet: "" });

  const [formOpen, setFormOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);

  const [deletingTenant, setDeletingTenant] = useState<Tenant | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [tenantList, outletList, planList] = await Promise.all([
        api.listTenants(),
        // A MARKETER can't call GET /outlets at all (403) — they never need the full list since
        // their own outlet is fixed/hidden in the create form anyway.
        isSuperAdmin ? api.listOutlets() : Promise.resolve([]),
        api.listPlans(),
      ]);
      setTenants(tenantList);
      setOutlets(outletList);
      setPlans(planList);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load tenants — is the API running?");
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    // Fetch-on-mount — the react.dev-endorsed pattern; this rule is stricter than the docs here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [loadAll]);

  const filteredTenants = useMemo(() => {
    if (!tenants) return null;
    const term = searchTerm.trim().toLowerCase();
    return tenants.filter((tenant) => {
      if (!matchesFilters(tenant, filters)) return false;
      return !term || `${tenant.name} ${tenant.slug} ${tenant.contactEmail} ${tenant.ownerName ?? ""}`.toLowerCase().includes(term);
    });
  }, [tenants, searchTerm, filters]);

  // How many tenants an option would show, given the OTHER filters as they are now.
  const countWith = (change: Partial<Filters>) =>
    (tenants ?? []).filter((tenant) => matchesFilters(tenant, { ...filters, ...change })).length;
  const tenantOutlets = useMemo(
    () =>
      [...new Map((tenants ?? []).map((tenant) => [tenant.outletId, tenant.outlet.name])).entries()].sort((a, b) =>
        a[1].localeCompare(b[1]),
      ),
    [tenants],
  );
  const filtersActive = filters.cycle !== "all" || filters.payment !== "all" || filters.outlet !== "";
  const selectClass = "w-full border border-navy/20 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue sm:w-auto";

  function openCreateModal(): void {
    setEditingTenant(null);
    setFormOpen(true);
  }

  function openEditModal(tenant: Tenant): void {
    setEditingTenant(tenant);
    setFormOpen(true);
  }

  async function handleSaved(): Promise<void> {
    setFormOpen(false);
    await loadAll();
  }

  async function handleDelete(): Promise<void> {
    if (!deletingTenant) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      await api.deleteTenant(deletingTenant.id);
      setDeletingTenant(null);
      await loadAll();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Failed to delete tenant");
    } finally {
      setDeleteBusy(false);
    }
  }

  // Shared by the desktop table and the phone cards.
  function tenantActions(tenant: Tenant) {
    return (
      <div className="flex items-center justify-end gap-2">
        <Link
          href={`/tenants/view?id=${tenant.id}`}
          aria-label={`View ${tenant.name}`}
          className="grid size-8 place-items-center border border-navy/15 text-navy/60 transition hover:bg-cream-dark hover:text-navy"
        >
          <Eye className="size-3.5" aria-hidden="true" />
        </Link>
        {isSuperAdmin && (
          <>
            <button
              type="button"
              onClick={() => openEditModal(tenant)}
              aria-label={`Edit ${tenant.name}`}
              className="grid size-8 place-items-center border border-navy/15 text-navy/60 transition hover:bg-cream-dark hover:text-navy"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDeletingTenant(tenant)}
              aria-label={`Delete ${tenant.name}`}
              className="grid size-8 place-items-center border border-navy/15 text-navy/60 transition hover:bg-red/10 hover:text-red"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-[0.16em] text-green uppercase">Clients</p>
          <h1 className="mt-1 font-display text-2xl">Tenants</h1>
          <p className="mt-1 text-sm text-navy/60">
            {isSuperAdmin
              ? "Every Blue Ledger customer and their subscription, in one place."
              : `Clients onboarded by ${account?.outlet?.name ?? "your outlet"}.`}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 bg-blue px-4 py-2.5 text-xs font-bold tracking-wide text-white transition hover:bg-blue-press"
        >
          <Plus className="size-4" aria-hidden="true" />
          NEW TENANT
        </button>
      </div>

      {(loadError || actionError) && (
        <div className="border border-red/30 bg-red/10 px-4 py-3 text-sm font-semibold text-red">{loadError ?? actionError}</div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="block w-full sm:max-w-sm">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-navy/40" aria-hidden="true" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, slug, or email"
              className="w-full border border-navy/20 bg-white py-2.5 pr-3 pl-9 text-sm outline-none focus:border-blue"
            />
          </div>
        </label>
        <select
          value={filters.cycle}
          onChange={(e) => setFilters((prev) => ({ ...prev, cycle: e.target.value as CycleFilter }))}
          aria-label="Billing cycle"
          className={selectClass}
        >
          {CYCLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label} ({countWith({ cycle: option.value })})
            </option>
          ))}
        </select>
        <select
          value={filters.payment}
          onChange={(e) => setFilters((prev) => ({ ...prev, payment: e.target.value as PaymentFilter }))}
          aria-label="Payment status"
          className={`${selectClass} ${filters.payment === "overdue" ? "border-red text-red" : ""}`}
        >
          {PAYMENT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label} ({countWith({ payment: option.value })})
            </option>
          ))}
        </select>
        {tenantOutlets.length > 1 && (
          <select
            value={filters.outlet}
            onChange={(e) => setFilters((prev) => ({ ...prev, outlet: e.target.value }))}
            aria-label="Outlet"
            className={selectClass}
          >
            <option value="">All outlets ({countWith({ outlet: "" })})</option>
            {tenantOutlets.map(([id, name]) => (
              <option key={id} value={id}>
                {name} ({countWith({ outlet: id })})
              </option>
            ))}
          </select>
        )}
        {filtersActive && (
          <button
            type="button"
            onClick={() => setFilters({ cycle: "all", payment: "all", outlet: "" })}
            className="text-xs font-bold text-blue hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="border border-navy/15 bg-white">
        {tenants === null ? (
          <div className="flex min-h-[240px] items-center justify-center text-navy/40">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
          </div>
        ) : filteredTenants && filteredTenants.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 p-10 text-center">
            <p className="font-display text-lg">{tenants.length === 0 ? "No tenants yet" : "No matches"}</p>
            <p className="text-sm text-navy/60">
              {tenants.length === 0 ? "Create the first tenant to get started." : "Try a different search or filter."}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] border-collapse text-sm">
                <thead>
                  <tr className="bg-navy text-left text-[11px] font-bold tracking-wide text-cream uppercase">
                    <th className="px-4 py-3">Tenant</th>
                    {isSuperAdmin && <th className="px-4 py-3">Outlet</th>}
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">License</th>
                    <th className="px-4 py-3">Next Due</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(filteredTenants ?? []).map((tenant) => (
                    <tr key={tenant.id} className="border-b border-navy/10 last:border-0 odd:bg-white even:bg-cream-dark/30">
                      <td className="px-4 py-3">
                        <p className="font-bold">{tenant.name}</p>
                        <p className="text-xs text-navy/50">{tenant.slug}</p>
                      </td>
                      {isSuperAdmin && <td className="px-4 py-3 text-navy/60">{tenant.outlet.name}</td>}
                      <td className="px-4 py-3">
                        <p>{tenant.contactEmail}</p>
                        <p className="text-xs text-navy/50">{tenant.ownerName ?? "—"}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-navy/70">
                        {tenant.subscription ? (
                          <>
                            <p className="font-bold text-navy">{tenant.subscription.plan.name}</p>
                            <PlanPrice tenant={tenant} subscription={tenant.subscription} />
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {tenant.license && <Badge tone={LICENSE_TONE[tenant.license.status]}>{tenant.license.status}</Badge>}
                      </td>
                      <td className="px-4 py-3 text-xs text-navy/60">
                        <NextDue tenant={tenant} />
                      </td>
                      <td className="px-4 py-3">{tenantActions(tenant)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-navy/10 md:hidden">
              {(filteredTenants ?? []).map((tenant) => (
                <li key={tenant.id} className="space-y-3 p-4 odd:bg-white even:bg-cream-dark/30">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/tenants/view?id=${tenant.id}`} className="min-w-0">
                      <p className="truncate font-bold">{tenant.name}</p>
                      <p className="truncate text-xs text-navy/50">
                        {tenant.slug}
                        {isSuperAdmin ? ` · ${tenant.outlet.name}` : ""}
                      </p>
                    </Link>
                    {tenant.license && <Badge tone={LICENSE_TONE[tenant.license.status]}>{tenant.license.status}</Badge>}
                  </div>
                  <div className="text-xs">
                    <p className="truncate text-navy/80">{tenant.contactEmail}</p>
                    <p className="text-navy/50">{tenant.ownerName ?? "—"}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-[10px] font-bold tracking-wide text-navy/40 uppercase">Plan</p>
                      {tenant.subscription ? (
                        <div className="mt-0.5 text-navy/70">
                          <p className="font-bold text-navy">{tenant.subscription.plan.name}</p>
                          <PlanPrice tenant={tenant} subscription={tenant.subscription} />
                        </div>
                      ) : (
                        <p className="mt-0.5 text-navy/50">—</p>
                      )}
                    </div>
                    <div>
                      <p className="text-[10px] font-bold tracking-wide text-navy/40 uppercase">Next due</p>
                      <p className="mt-0.5 text-navy/60">
                        <NextDue tenant={tenant} />
                      </p>
                    </div>
                  </div>
                  {tenantActions(tenant)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <TenantFormModal
        open={formOpen}
        editingTenant={editingTenant}
        outlets={outlets}
        plans={plans}
        isSuperAdmin={isSuperAdmin}
        ownOutletName={account?.outlet?.name ?? null}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={deletingTenant !== null}
        title="Delete tenant?"
        message={`This removes "${deletingTenant?.name}" from the registry. This can't be undone.`}
        confirmLabel="Delete"
        danger
        busy={deleteBusy}
        onConfirm={handleDelete}
        onCancel={() => setDeletingTenant(null)}
      />
    </div>
  );
}
