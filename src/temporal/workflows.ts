import { proxyActivities, log } from '@temporalio/workflow';
import type * as activities from './activities';
import { pickBestOffers } from '../dedupe';
import type { SupplierHotel, SupplierId, WorkflowResult } from '../types';

const { fetchSupplierHotels, saveHotelsToCache } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10 seconds',
  retry: { initialInterval: '500 milliseconds', backoffCoefficient: 2, maximumAttempts: 3 },
});

const SUPPLIERS: SupplierId[] = ['A', 'B'];

export async function hotelOffersWorkflow(city: string): Promise<WorkflowResult> {
  // 1. Call both suppliers in parallel; one failing must not sink the other.
  const settled = await Promise.allSettled(SUPPLIERS.map((s) => fetchSupplierHotels(s, city)));

  const lists: { supplier: string; hotels: SupplierHotel[] }[] = [];
  const warnings: string[] = [];
  settled.forEach((r, i) => {
    const label = `Supplier ${SUPPLIERS[i]}`;
    if (r.status === 'fulfilled') {
      lists.push({ supplier: label, hotels: r.value });
    } else {
      const reason = r.reason as Error & { cause?: Error };
      const msg = reason?.cause?.message ?? reason?.message ?? String(reason);
      warnings.push(`${label} unavailable: ${msg}`);
      log.warn('supplier failed', { supplier: label, city, reason: msg });
    }
  });

  if (lists.length === 0) {
    throw new Error(`All suppliers failed for city "${city}": ${warnings.join('; ')}`);
  }

  // 2. Dedupe by name, cheapest offer wins.
  const hotels = pickBestOffers(lists);

  // 3. Persist the de-duplicated list in Redis (used for price-range filtering).
  await saveHotelsToCache(city, hotels);

  log.info('workflow complete', { city, count: hotels.length, warnings: warnings.length });
  return { hotels, warnings };
}
