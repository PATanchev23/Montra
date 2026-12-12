import { z } from 'zod';

/*
 * Payouts: money an online shop's sales reach the bank through. A card
 * processor, a marketplace or a courier collecting cash on delivery sends
 * the shop's takings in batches, on its own rhythm and after its fees, so
 * those deposits are told apart from other income and forecast by when they
 * come (forecast.ts), not spread evenly over the days.
 *
 * A deposit is a payout when its description names one of these, as bank
 * statements write them (in Latin or Cyrillic letters).
 */

export interface PayoutProvider {
  id: string;
  name: string;
  /** Money a courier collected from customers on delivery (наложен платеж). */
  cashOnDelivery: boolean;
  pattern: RegExp;
}

// \b only knows Latin letters, so Cyrillic names are matched as they are.
export const PAYOUT_PROVIDERS: readonly PayoutProvider[] = [
  { id: 'stripe', name: 'Stripe', cashOnDelivery: false, pattern: /\bstripe\b/i },
  { id: 'paypal', name: 'PayPal', cashOnDelivery: false, pattern: /\bpay\s?pal\b/i },
  { id: 'mypos', name: 'myPOS', cashOnDelivery: false, pattern: /\bmy\s?pos\b/i },
  { id: 'shopify', name: 'Shopify', cashOnDelivery: false, pattern: /\bshopify\b/i },
  { id: 'sumup', name: 'SumUp', cashOnDelivery: false, pattern: /\bsum\s?up\b/i },
  {
    id: 'viva',
    name: 'Viva Wallet',
    cashOnDelivery: false,
    pattern: /\bviva\s?(wallet|payments|com)\b/i,
  },
  { id: 'klarna', name: 'Klarna', cashOnDelivery: false, pattern: /\bklarna\b/i },
  {
    id: 'emag',
    name: 'eMAG',
    cashOnDelivery: false,
    pattern: /\bemag\b|dante international|емаг/i,
  },
  { id: 'amazon', name: 'Amazon', cashOnDelivery: false, pattern: /\bamazon\b|\bamzn\b/i },
  { id: 'etsy', name: 'Etsy', cashOnDelivery: false, pattern: /\betsy\b/i },
  { id: 'econt', name: 'Econt', cashOnDelivery: true, pattern: /\becont\b|еконт/i },
  { id: 'speedy', name: 'Speedy', cashOnDelivery: true, pattern: /\bspeedy\b|спиди/i },
];

/** The provider a deposit's description names, if any. */
export function payoutProviderOf(description: string): PayoutProvider | null {
  return PAYOUT_PROVIDERS.find((provider) => provider.pattern.test(description)) ?? null;
}

/** A provider whose deposits come often enough to have a rhythm. */
export const payoutSeriesSchema = z.object({
  provider: z.string(),
  name: z.string(),
  cashOnDelivery: z.boolean(),
  /** The usual number of days between deposits. */
  everyDays: z.int().positive(),
  /** A usual deposit: the window's total over its number of deposits. */
  amountCents: z.int().positive(),
  /** Deposits in the window the rhythm was read from. */
  count: z.int().positive(),
  lastDate: z.iso.date(),
  /** When the next one is due; in the past when it is late. */
  expectedDate: z.iso.date(),
  /** Overdue by more than the usual give in its rhythm. */
  late: z.boolean(),
});
export type PayoutSeries = z.infer<typeof payoutSeriesSchema>;
