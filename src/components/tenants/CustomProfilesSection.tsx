"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { CUSTOM_PROFILES } from "@/lib/custom-profiles";

/**
 * Custom profiles (lib/custom-profiles.ts): client-specific wording and behaviour, switched on per
 * business. Any profile can be given to any business; desktops pick a change up on their next
 * check-in, phones on their next sign-in or refresh.
 */
export function CustomProfilesSection({
  tenantId,
  enabledCodes,
  onChanged,
}: {
  tenantId: string;
  enabledCodes: string[];
  onChanged: () => Promise<void>;
}) {
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(code: string): Promise<void> {
    setError(null);
    setBusyCode(code);
    const next = enabledCodes.includes(code) ? enabledCodes.filter((c) => c !== code) : [...enabledCodes, code];
    try {
      await api.updateTenant(tenantId, { customProfiles: next });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update custom profiles");
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <section className="border border-navy/15 bg-white p-5">
      <h2 className="font-display text-lg">Custom profiles</h2>
      <p className="mt-1 text-sm text-navy/60">
        Client-specific wording and behaviour. Only businesses with a profile switched on see it; desktops pick it up on
        their next check-in.
      </p>
      {error && <p className="mt-3 text-sm font-semibold text-red-700">{error}</p>}
      <div className="mt-4 space-y-3">
        {CUSTOM_PROFILES.map((profile) => {
          const enabled = enabledCodes.includes(profile.code);
          return (
            <div
              key={profile.code}
              className="flex flex-wrap items-center justify-between gap-3 border border-navy/10 bg-cream-dark/40 p-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-wide text-navy">
                  {profile.label}
                  <span className={`ml-2 text-xs ${enabled ? "text-green-700" : "text-navy/40"}`}>{enabled ? "ON" : "OFF"}</span>
                </p>
                <p className="mt-1 text-sm text-navy/60">{profile.description}</p>
              </div>
              <button
                type="button"
                onClick={() => void toggle(profile.code)}
                disabled={busyCode !== null}
                className="inline-flex items-center gap-1.5 border border-navy/20 px-3 py-2 text-xs font-bold tracking-wide text-navy transition hover:bg-cream-dark disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyCode === profile.code ? "SAVING…" : enabled ? "DISABLE" : "ENABLE"}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
