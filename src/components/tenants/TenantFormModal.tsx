"use client";

import { useEffect, useState } from "react";
import { DateInput } from "@/components/DateInput";
import { Modal } from "@/components/Modal";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { toCents } from "@/lib/money";
import { defaultFirstDueDate } from "@/lib/billing-terms";
import type { BusinessType, Currency, Outlet, Tenant } from "@/lib/types";

// Matches the desktop app's own Business Profile screen exactly (reconciled 2026-07-24).
const BUSINESS_TYPE_OPTIONS: { value: BusinessType; label: string }[] = [
  { value: "retail_shop", label: "Retail Shop" },
  { value: "wholesale_shop", label: "Wholesale Shop" },
  { value: "retail_and_wholesale", label: "Retail & Wholesale" },
  { value: "restaurant", label: "Restaurant" },
  { value: "hotel", label: "Hotel" },
  { value: "pharmacy", label: "Pharmacy" },
  { value: "electronics", label: "Electronics" },
  { value: "hardware", label: "Hardware" },
  { value: "general_store", label: "General Store" },
  { value: "supermarket", label: "Supermarket" },
  { value: "other", label: "Other" },
];
const CURRENCY_OPTIONS: Currency[] = ["KES", "UGX", "TZS", "USD"];
// Starter list of the markets we actually operate in — add more here as new countries onboard.
const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: "Africa/Nairobi", label: "Kenya (Africa/Nairobi)" },
  { value: "Africa/Kampala", label: "Uganda (Africa/Kampala)" },
  { value: "Africa/Dar_es_Salaam", label: "Tanzania (Africa/Dar_es_Salaam)" },
  { value: "Africa/Addis_Ababa", label: "Ethiopia (Africa/Addis_Ababa)" },
];

type FormState = {
  name: string;
  slug: string;
  outletId: string;
  businessType: BusinessType;
  timezone: string;
  currency: Currency;
  ownerName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  // Extended business-profile fields — edit-only (see toFormState/emptyForm below); normally kept
  // current by the desktop app's own push, this is just the other way in.
  businessRegistrationNumber: string;
  kraPin: string;
  email: string;
  alternativePhone: string;
  website: string;
  country: string;
  countyState: string;
  cityTown: string;
  physicalAddress: string;
  ownerPhone: string;
  ownerEmail: string;
  // Billing terms — create only (later changes go through Edit Billing on the tenant's page).
  // Typed straight in; there are no plans to pick from (retired 2026-12-30).
  billing: "MONTHLY" | "YEARLY";
  oneTimeFee: string;
  recurringFee: string;
  /** The onboarding day. */
  startDate: string;
  /** "ACTIVE" = no trial. */
  licenseStatus: "TRIAL" | "ACTIVE";
  trialEndsAt: string;
  /** Only used once edited by hand; otherwise the default from defaultFirstDueDate. */
  nextDueDate: string;
  maxBranches: string;
  maxUsers: string;
  maxDevices: string;
  ecommerceEnabled: boolean;
};

/** 30 days is this outlet's own standard trial length — just a sensible prefill, not enforced;
 * still a plain editable date field. */
function defaultTrialEndsAt(startDate: string): string {
  const start = startDate ? new Date(startDate) : new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + 30);
  return end.toISOString().slice(0, 10);
}

function emptyForm(ownOutletId: string): FormState {
  return {
    name: "",
    slug: "",
    outletId: ownOutletId,
    businessType: "other",
    timezone: "Africa/Nairobi",
    currency: "KES",
    ownerName: "",
    contactEmail: "",
    contactPhone: "",
    notes: "",
    businessRegistrationNumber: "",
    kraPin: "",
    email: "",
    alternativePhone: "",
    website: "",
    country: "",
    countyState: "",
    cityTown: "",
    physicalAddress: "",
    ownerPhone: "",
    ownerEmail: "",
    billing: "MONTHLY",
    oneTimeFee: "",
    recurringFee: "",
    startDate: new Date().toISOString().slice(0, 10),
    licenseStatus: "TRIAL",
    trialEndsAt: defaultTrialEndsAt(new Date().toISOString().slice(0, 10)),
    nextDueDate: "",
    maxBranches: "1",
    maxUsers: "5",
    maxDevices: "5",
    ecommerceEnabled: false,
  };
}

function toFormState(tenant: Tenant): FormState {
  return {
    name: tenant.name,
    slug: tenant.slug,
    outletId: tenant.outletId,
    businessType: tenant.businessType,
    timezone: tenant.timezone,
    currency: tenant.currency,
    ownerName: tenant.ownerName ?? "",
    contactEmail: tenant.contactEmail,
    contactPhone: tenant.contactPhone ?? "",
    notes: tenant.notes ?? "",
    businessRegistrationNumber: tenant.businessRegistrationNumber ?? "",
    kraPin: tenant.kraPin ?? "",
    email: tenant.email ?? "",
    alternativePhone: tenant.alternativePhone ?? "",
    website: tenant.website ?? "",
    country: tenant.country ?? "",
    countyState: tenant.countyState ?? "",
    cityTown: tenant.cityTown ?? "",
    physicalAddress: tenant.physicalAddress ?? "",
    ownerPhone: tenant.ownerPhone ?? "",
    ownerEmail: tenant.ownerEmail ?? "",
    // Not editable here — billing and the license live on the tenant detail page.
    billing: "MONTHLY",
    oneTimeFee: "",
    recurringFee: "",
    startDate: new Date().toISOString().slice(0, 10),
    licenseStatus: "TRIAL",
    trialEndsAt: "",
    nextDueDate: "",
    maxBranches: String(tenant.maxBranches),
    maxUsers: String(tenant.maxUsers),
    maxDevices: String(tenant.maxDevices),
    ecommerceEnabled: tenant.ecommerceEnabled,
  };
}

/** Auto-suggests a slug from the business name — still a normal editable field, just prefilled so
 * nobody has to think up a URL-safe identifier by hand. Only applies while creating. */
function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function TenantFormModal({
  open,
  editingTenant,
  outlets,
  isSuperAdmin,
  ownOutletName,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingTenant: Tenant | null;
  outlets: Outlet[];
  isSuperAdmin: boolean;
  ownOutletName: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { account } = useAuth();
  const [form, setForm] = useState<FormState>(() => emptyForm(account?.outletId ?? ""));
  const [slugTouched, setSlugTouched] = useState(false);
  const [dueTouched, setDueTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!open) return;
    // Resets the form to match the (possibly new) editingTenant whenever the modal opens — the
    // react.dev-endorsed "resetting state when a prop changes" pattern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(editingTenant ? toFormState(editingTenant) : emptyForm(account?.outletId ?? ""));
    setSlugTouched(false);
    setDueTouched(false);
    setError(null);
    setFieldErrors({});
  }, [open, editingTenant, account?.outletId]);

  // Follows the billing, onboarding date and trial until edited by hand.
  const trialEndsAt = form.licenseStatus === "TRIAL" ? form.trialEndsAt || null : null;
  const firstDueDate = dueTouched ? form.nextDueDate : defaultFirstDueDate(form.billing, form.startDate, trialEndsAt);

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleNameChange(value: string): void {
    updateField("name", value);
    if (!editingTenant && !slugTouched) {
      updateField("slug", slugify(value));
    }
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFieldErrors({});

    try {
      if (editingTenant) {
        await api.updateTenant(editingTenant.id, {
          name: form.name,
          outletId: form.outletId,
          businessType: form.businessType,
          timezone: form.timezone,
          currency: form.currency,
          ownerName: form.ownerName || null,
          contactEmail: form.contactEmail,
          contactPhone: form.contactPhone || null,
          notes: form.notes || null,
          businessRegistrationNumber: form.businessRegistrationNumber || null,
          kraPin: form.kraPin || null,
          email: form.email || null,
          alternativePhone: form.alternativePhone || null,
          website: form.website || null,
          country: form.country || null,
          countyState: form.countyState || null,
          cityTown: form.cityTown || null,
          physicalAddress: form.physicalAddress || null,
          ownerPhone: form.ownerPhone || null,
          ownerEmail: form.ownerEmail || null,
        });
      } else {
        await api.createTenant({
          name: form.name,
          slug: form.slug,
          outletId: form.outletId,
          businessType: form.businessType,
          timezone: form.timezone,
          currency: form.currency,
          ownerName: form.ownerName || null,
          contactEmail: form.contactEmail,
          contactPhone: form.contactPhone || null,
          notes: form.notes || null,
          billing: form.billing,
          oneTimeFeeCents: form.billing === "YEARLY" && form.oneTimeFee.trim() ? toCents(form.oneTimeFee) : 0,
          recurringFeeCents: form.recurringFee.trim() ? toCents(form.recurringFee) : 0,
          startDate: form.startDate,
          trialEndsAt,
          nextDueDate: firstDueDate || null,
          maxBranches: Number(form.maxBranches),
          maxUsers: Number(form.maxUsers),
          maxDevices: Number(form.maxDevices),
          ecommerceEnabled: form.ecommerceEnabled,
        });
      }
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError("Something went wrong. Check the API is running.");
      }
    } finally {
      setSaving(false);
    }
  }

  function fieldError(name: string): string | null {
    return fieldErrors[name]?.[0] ?? null;
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTenant ? `Edit ${editingTenant.name}` : "New Tenant"}
      description={
        editingTenant
          ? "Core profile fields only — subscription and license live on the tenant's own detail page."
          : "Name, slug, contact email and billing are required — everything else can be filled in later."
      }
      widthClassName="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <div className="border border-red/30 bg-red/10 px-4 py-2.5 text-sm font-semibold text-red">{error}</div>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Business Name" value={form.name} onChange={handleNameChange} required error={fieldError("name")} />
          <div>
            <Field
              label="Slug"
              value={form.slug}
              onChange={(value) => {
                setSlugTouched(true);
                updateField("slug", value);
              }}
              required
              disabled={Boolean(editingTenant)}
              error={fieldError("slug")}
            />
            {editingTenant && <p className="mt-1 text-[11px] text-navy/50">Can&apos;t be changed after creation.</p>}
          </div>

          {isSuperAdmin ? (
            <Select
              label="Outlet"
              value={form.outletId}
              onChange={(v) => updateField("outletId", v)}
              options={[{ value: "", label: "Select outlet" }, ...outlets.map((o) => ({ value: o.id, label: o.name }))]}
            />
          ) : (
            <ReadOnlyField label="Outlet" value={ownOutletName ?? "No outlet assigned"} />
          )}

          <Select
            label="Business Type"
            value={form.businessType}
            onChange={(v) => updateField("businessType", v as BusinessType)}
            options={BUSINESS_TYPE_OPTIONS}
          />
          <Select
            label="Timezone"
            value={form.timezone}
            onChange={(v) => updateField("timezone", v)}
            options={TIMEZONE_OPTIONS}
          />
          <Select
            label="Currency"
            value={form.currency}
            onChange={(v) => updateField("currency", v as Currency)}
            options={CURRENCY_OPTIONS.map((c) => ({ value: c, label: c }))}
          />
          <Field label="Owner Name" value={form.ownerName} onChange={(v) => updateField("ownerName", v)} />
          <Field
            label="Contact Email"
            type="email"
            value={form.contactEmail}
            onChange={(v) => updateField("contactEmail", v)}
            required
            error={fieldError("contactEmail")}
          />
          <Field label="Contact Phone" value={form.contactPhone} onChange={(v) => updateField("contactPhone", v)} />
        </div>

        <div>
          <label className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">Notes</label>
          <textarea
            value={form.notes}
            onChange={(e) => updateField("notes", e.target.value)}
            rows={2}
            className="mt-1.5 w-full border border-navy/20 px-3 py-2 text-sm outline-none focus:border-blue"
          />
        </div>

        {editingTenant && (
          <div className="space-y-4 border-t border-navy/10 pt-4">
            <p className="text-[11px] font-bold tracking-wide text-green uppercase">
              Extended Business Profile
            </p>
            <p className="text-[11px] text-navy/50">
              Normally kept current by the tenant&apos;s own desktop app — this is just the other way in.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label="Business Registration No."
                value={form.businessRegistrationNumber}
                onChange={(v) => updateField("businessRegistrationNumber", v)}
              />
              <Field label="KRA PIN" value={form.kraPin} onChange={(v) => updateField("kraPin", v)} />
              <Field label="Business Email" type="email" value={form.email} onChange={(v) => updateField("email", v)} />
              <Field label="Alternative Phone" value={form.alternativePhone} onChange={(v) => updateField("alternativePhone", v)} />
              <Field label="Website" value={form.website} onChange={(v) => updateField("website", v)} />
              <Field label="Country" value={form.country} onChange={(v) => updateField("country", v)} />
              <Field label="County / State" value={form.countyState} onChange={(v) => updateField("countyState", v)} />
              <Field label="City / Town" value={form.cityTown} onChange={(v) => updateField("cityTown", v)} />
              <Field
                label="Physical Address"
                value={form.physicalAddress}
                onChange={(v) => updateField("physicalAddress", v)}
              />
              <Field label="Owner Phone" value={form.ownerPhone} onChange={(v) => updateField("ownerPhone", v)} />
              <Field label="Owner Email" type="email" value={form.ownerEmail} onChange={(v) => updateField("ownerEmail", v)} />
            </div>
          </div>
        )}

        {!editingTenant && (
          <div className="space-y-4 border-t border-navy/10 pt-4">
            <p className="text-[11px] font-bold tracking-wide text-green uppercase">Billing</p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Billing"
                value={form.billing}
                onChange={(v) => updateField("billing", v as FormState["billing"])}
                options={[
                  { value: "MONTHLY", label: "Monthly" },
                  { value: "YEARLY", label: "Yearly (one-time + yearly fee)" },
                ]}
              />
              <Field
                label="Onboarding Date"
                type="date"
                value={form.startDate}
                onChange={(v) => updateField("startDate", v)}
                required
              />
              {form.billing === "YEARLY" && (
                <Field
                  label={`One-time Fee (${form.currency})`}
                  type="number"
                  value={form.oneTimeFee}
                  onChange={(v) => updateField("oneTimeFee", v)}
                  error={fieldError("oneTimeFeeCents")}
                />
              )}
              <Field
                label={`${form.billing === "YEARLY" ? "Yearly Fee" : "Monthly Fee"} (${form.currency})`}
                type="number"
                value={form.recurringFee}
                onChange={(v) => updateField("recurringFee", v)}
                required={form.billing === "MONTHLY"}
                error={fieldError("recurringFeeCents")}
              />
              <Select
                label="Free Trial"
                value={form.licenseStatus}
                onChange={(v) => {
                  const status = v as "TRIAL" | "ACTIVE";
                  updateField("licenseStatus", status);
                  if (status === "TRIAL" && !form.trialEndsAt) {
                    updateField("trialEndsAt", defaultTrialEndsAt(form.startDate));
                  }
                }}
                options={[
                  { value: "TRIAL", label: "Yes" },
                  { value: "ACTIVE", label: "No trial" },
                ]}
              />
              {form.licenseStatus === "TRIAL" && (
                <Field
                  label="Trial Ends"
                  type="date"
                  value={form.trialEndsAt}
                  onChange={(v) => updateField("trialEndsAt", v)}
                  required
                  error={fieldError("trialEndsAt")}
                />
              )}
              <div className="sm:col-span-2">
                <Field
                  label="First Payment Due"
                  type="date"
                  value={firstDueDate}
                  onChange={(v) => {
                    setDueTouched(true);
                    updateField("nextDueDate", v);
                  }}
                  required
                  error={fieldError("nextDueDate")}
                />
                <p className="mt-1 text-[11px] text-navy/50">
                  {form.billing === "YEARLY"
                    ? "Defaults to a year after onboarding. Every later yearly fee falls on this same day and month."
                    : "Defaults to the month the trial ends (or the onboarding month with no trial)."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Max Branches" type="number" value={form.maxBranches} onChange={(v) => updateField("maxBranches", v)} required error={fieldError("maxBranches")} />
              <Field label="Max Users" type="number" value={form.maxUsers} onChange={(v) => updateField("maxUsers", v)} required error={fieldError("maxUsers")} />
              <Field label="Max Devices" type="number" value={form.maxDevices} onChange={(v) => updateField("maxDevices", v)} required error={fieldError("maxDevices")} />
            </div>

            <label className="flex items-center gap-2 text-sm font-semibold text-navy">
              <input
                type="checkbox"
                checked={form.ecommerceEnabled}
                onChange={(e) => updateField("ecommerceEnabled", e.target.checked)}
                className="size-4 accent-blue"
              />
              Online store (website)
            </label>
          </div>
        )}

        <div className="flex justify-end gap-3 border-t border-navy/10 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="border border-navy/20 px-4 py-2 text-xs font-bold tracking-wide text-navy transition hover:bg-cream-dark"
          >
            CANCEL
          </button>
          <button
            type="submit"
            disabled={saving}
            className="bg-blue px-5 py-2 text-xs font-bold tracking-wide text-white transition hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "SAVING…" : editingTenant ? "SAVE CHANGES" : "CREATE TENANT"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  disabled = false,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">{label}</span>
      {type === "date" ? (
        <DateInput value={value} onChange={onChange} required={required} disabled={disabled} />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          disabled={disabled}
          className="mt-1.5 w-full border border-navy/20 px-3 py-2 text-sm outline-none focus:border-blue disabled:cursor-not-allowed disabled:bg-cream-dark disabled:text-navy/50"
        />
      )}
      {error && <span className="mt-1 block text-[11px] font-semibold text-red">{error}</span>}
    </label>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">{label}</span>
      <div className="mt-1.5 w-full border border-navy/20 bg-cream-dark px-3 py-2 text-sm text-navy/60">{value}</div>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full border border-navy/20 bg-white px-3 py-2 text-sm outline-none focus:border-blue"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
