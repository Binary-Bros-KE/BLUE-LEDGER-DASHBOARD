import { formatCents } from "@/lib/money";
import type { Currency, Subscription } from "@/lib/types";

export type OneTimeFeeStatus = { state: "paid" | "partial" | "unpaid"; label: string };

/** Whether a client's one-time purchase price is settled, from the PAID "one-time" payments the
 * server sums into `oneTimePaidCents`. Only YEARLY (lifetime purchase + yearly maintenance) and
 * ONCE plans have a one-time price; a MONTHLY plan's priceCents is its monthly fee, so null. */
export function oneTimeFeeStatus(subscription: Subscription, paidCents: number, currency: Currency): OneTimeFeeStatus | null {
  if (subscription.billingCycle === "MONTHLY" || subscription.priceCents <= 0) return null;
  if (paidCents >= subscription.priceCents) return { state: "paid", label: "Paid" };
  if (paidCents > 0) return { state: "partial", label: `${formatCents(paidCents, currency)} paid` };
  return { state: "unpaid", label: "Not paid" };
}

export const ONE_TIME_FEE_TONE: Record<OneTimeFeeStatus["state"], string> = {
  paid: "text-green",
  partial: "text-gold-text",
  unpaid: "text-red",
};
