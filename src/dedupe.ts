// Pure module (no Node imports) so it is safe to use inside the Temporal workflow sandbox.
import type { HotelOffer, SupplierHotel } from './types';

export const normalizeName = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Dedupes hotels across suppliers by (normalized) name, keeping the cheapest offer.
 * On equal price the earlier supplier in the input order wins (A before B).
 * Result is sorted by price ascending, then name.
 */
export function pickBestOffers(
  lists: { supplier: string; hotels: SupplierHotel[] }[],
): HotelOffer[] {
  const best = new Map<string, HotelOffer>();
  for (const { supplier, hotels } of lists) {
    for (const h of hotels) {
      const key = normalizeName(h.name);
      const current = best.get(key);
      if (!current || h.price < current.price) {
        best.set(key, {
          name: h.name.trim(),
          price: h.price,
          supplier,
          commissionPct: h.commissionPct,
        });
      }
    }
  }
  return [...best.values()].sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
}
