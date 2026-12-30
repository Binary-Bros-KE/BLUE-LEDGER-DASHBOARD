import type { Subscription } from "./types";

/** How a business pays, in place of the retired plan name. */
export function billingLabel(subscription: Pick<Subscription, "billingCycle">): string {
  if (subscription.billingCycle === "MONTHLY") return "Monthly";
  if (subscription.billingCycle === "YEARLY") return "Yearly";
  return "One-time";
}

/** "YYYY-MM-DD" a year after `date`, the default first yearly fee (the onboarding anniversary). */
export function anniversaryOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return `${y + 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** The first due date the server picks when none is given (SERVER tenant-service createTenant):
 * yearly = the onboarding anniversary; monthly = the 1st of the month the trial ends in (the day
 * after it), or of the onboarding month with no trial. */
export function defaultFirstDueDate(billing: "MONTHLY" | "YEARLY", startDate: string, trialEndsAt: string | null): string {
  if (!startDate) return "";
  if (billing === "YEARLY") return anniversaryOf(startDate);
  const from = trialEndsAt ? new Date(`${trialEndsAt}T00:00:00Z`) : new Date(`${startDate}T00:00:00Z`);
  if (trialEndsAt) from.setUTCDate(from.getUTCDate() + 1);
  return `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, "0")}-01`;
}
