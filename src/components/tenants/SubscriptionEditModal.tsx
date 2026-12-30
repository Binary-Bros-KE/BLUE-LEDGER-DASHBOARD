"use client";

import { useEffect, useState } from "react";
import { DateInput } from "@/components/DateInput";
import { Modal } from "@/components/Modal";
import { api, ApiError } from "@/lib/api";
import { fromCents, toCents } from "@/lib/money";
import type { BillingPeriodEntry, Subscription, SubscriptionBillingStatus, Tenant } from "@/lib/types";

/** The same few terms the onboarding form asks for (plans were retired 2026-12-30). */
type FormState = {
  billing: "MONTHLY" | "YEARLY";
  oneTimeFee: string;
  recurringFee: string;
  status: SubscriptionBillingStatus;
  nextDueDate: string;
  maxBranches: string;
  maxUsers: string;
  maxDevices: string;
};

function toDateInput(value: string | null): string {
  return value ? value.slice(0, 10) : "";
}

function toFormState(tenant: Tenant, subscription: Subscription): FormState {
  const monthly = subscription.billingCycle === "MONTHLY";
  return {
    billing: monthly ? "MONTHLY" : "YEARLY",
    oneTimeFee: monthly ? "" : fromCents(subscription.priceCents),
    recurringFee: monthly ? fromCents(subscription.priceCents) : fromCents(subscription.maintenanceFeeCents),
    status: subscription.status,
    nextDueDate: toDateInput(subscription.nextDueDate),
    maxBranches: String(tenant.maxBranches),
    maxUsers: String(tenant.maxUsers),
    maxDevices: String(tenant.maxDevices),
  };
}

export function SubscriptionEditModal({
  open,
  tenant,
  subscription,
  onClose,
  onSaved,
}: {
  open: boolean;
  tenant: Tenant;
  subscription: Subscription;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => toFormState(tenant, subscription));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<BillingPeriodEntry[]>([]);
  const [waive, setWaive] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(toFormState(tenant, subscription));
    setError(null);
    setWaive(false);
    let cancelled = false;
    api
      .getPaymentSchedule(tenant.id)
      .then((result) => {
        if (!cancelled) setSchedule(result.periods);
      })
      .catch(() => {
        // The server still refuses a due date that skips unpaid periods; this only previews them.
      });
    return () => {
      cancelled = true;
    };
  }, [open, subscription, tenant]);

  const recurringCents = form.recurringFee.trim() ? toCents(form.recurringFee) : 0;
  // Stored like the onboarding form stores it: yearly = LIFETIME (one-time price + yearly fee; no
  // yearly fee = ONCE), monthly = MONTHLY at the monthly fee.
  const billingCycle = form.billing === "MONTHLY" ? "MONTHLY" : recurringCents > 0 ? "YEARLY" : "ONCE";

  // Unpaid periods before the chosen due date's own period — saving waives them (KES 0 "WAIVED"
  // payments), since the calendar and Pay Now always count from the start, never from this date.
  const cutoff = billingCycle === "MONTHLY" ? form.nextDueDate.slice(0, 7) : billingCycle === "YEARLY" ? form.nextDueDate.slice(0, 4) : "";
  const skipped = cutoff ? schedule.filter((entry) => entry.status !== "paid" && entry.key < cutoff) : [];

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const monthly = form.billing === "MONTHLY";
      await api.updateSubscription(tenant.id, {
        subscriptionType: monthly ? "MONTHLY" : "LIFETIME",
        billingCycle,
        status: form.status,
        priceCents: monthly ? recurringCents : form.oneTimeFee.trim() ? toCents(form.oneTimeFee) : 0,
        maintenanceFeeCents: !monthly && recurringCents > 0 ? recurringCents : null,
        nextDueDate: form.nextDueDate || null,
        waiveUnpaidBefore: skipped.length > 0 && waive,
      });
      await api.updateTenant(tenant.id, {
        maxBranches: Number(form.maxBranches),
        maxUsers: Number(form.maxUsers),
        maxDevices: Number(form.maxDevices),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update billing");
    } finally {
      setSaving(false);
    }
  }

  const yearly = form.billing === "YEARLY";

  return (
    <Modal open={open} onClose={onClose} title="Edit Billing" widthClassName="max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="border border-red/30 bg-red/10 px-4 py-2.5 text-sm font-semibold text-red">{error}</div>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Billing"
            value={form.billing}
            onChange={(v) => updateField("billing", v as FormState["billing"])}
            options={[
              { value: "MONTHLY", label: "Monthly" },
              { value: "YEARLY", label: "Yearly (one-time + yearly fee)" },
            ]}
          />
          <SelectField
            label="Billing Status"
            value={form.status}
            onChange={(v) => updateField("status", v as SubscriptionBillingStatus)}
            options={[
              { value: "ACTIVE", label: "Active" },
              { value: "PAST_DUE", label: "Past Due" },
              { value: "CANCELLED", label: "Cancelled" },
            ]}
          />
          {yearly && (
            <NumberField label={`One-time Fee (${tenant.currency})`} value={form.oneTimeFee} onChange={(v) => updateField("oneTimeFee", v)} />
          )}
          <NumberField
            label={`${yearly ? "Yearly Fee" : "Monthly Fee"} (${tenant.currency})`}
            value={form.recurringFee}
            onChange={(v) => updateField("recurringFee", v)}
            required={!yearly}
          />
          <label className="block sm:col-span-2">
            <span className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">Next Due Date</span>
            <DateInput value={form.nextDueDate} onChange={(v) => updateField("nextDueDate", v)} />
            {yearly && <span className="mt-1 block text-[11px] text-navy/50">Every later yearly fee falls on this same day and month.</span>}
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3 border-t border-navy/10 pt-4">
          <NumberField label="Max Branches" value={form.maxBranches} onChange={(v) => updateField("maxBranches", v)} required min={1} />
          <NumberField label="Max Users" value={form.maxUsers} onChange={(v) => updateField("maxUsers", v)} required min={1} />
          <NumberField label="Max Devices" value={form.maxDevices} onChange={(v) => updateField("maxDevices", v)} required min={1} />
        </div>

        {skipped.length > 0 && (
          <div className="border border-gold bg-gold/10 px-4 py-3 text-sm">
            <p className="font-bold text-navy">This due date skips unpaid {skipped.map((entry) => entry.label).join(", ")}.</p>
            <p className="mt-1 text-xs text-navy/70">
              Billing counts from the start of the subscription, so skipped periods stay owed unless they&rsquo;re waived. Waiving records
              each one in Payment History as a KES 0 payment marked WAIVED.
            </p>
            <label className="mt-2 flex items-center gap-2 text-xs font-bold text-navy">
              <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} className="size-4 accent-blue" />
              Waive {skipped.length === 1 ? skipped[0].label : `these ${skipped.length} periods`}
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
            disabled={saving || (skipped.length > 0 && !waive)}
            className="bg-blue px-5 py-2 text-xs font-bold tracking-wide text-white transition hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "SAVING…" : "SAVE CHANGES"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function NumberField({
  label,
  value,
  onChange,
  required = false,
  min = 0,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  min?: number;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold tracking-wide text-navy/60 uppercase">{label}</span>
      <input
        type="number"
        min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="mt-1.5 w-full border border-navy/20 px-3 py-2 text-sm outline-none focus:border-blue"
      />
    </label>
  );
}

function SelectField({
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
