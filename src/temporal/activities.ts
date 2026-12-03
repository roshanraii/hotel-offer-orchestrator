import { Context } from '@temporalio/activity';
import { config } from '../config';
import { logger } from '../logger';
import { saveHotels } from '../redis';
import type { HotelOffer, SupplierHotel, SupplierId } from '../types';

export async function fetchSupplierHotels(supplier: SupplierId, city: string): Promise<SupplierHotel[]> {
  const { attempt } = Context.current().info;
  const url = `${config.supplierBaseUrl}/supplier${supplier}/hotels?city=${encodeURIComponent(city)}`;
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(config.supplierTimeoutMs) });
    if (!res.ok) throw new Error(`Supplier ${supplier} responded ${res.status}`);
    const hotels = (await res.json()) as SupplierHotel[];
    logger.info({ supplier, city, attempt, count: hotels.length, ms: Date.now() - started }, 'supplier fetched');
    return hotels;
  } catch (err) {
    logger.error({ supplier, city, attempt, err: (err as Error).message }, 'supplier fetch failed');
    throw err; // let Temporal retry per the workflow's retry policy
  }
}

export async function saveHotelsToCache(city: string, hotels: HotelOffer[]): Promise<void> {
  try {
    await saveHotels(city, hotels);
    logger.info({ city, count: hotels.length }, 'hotels cached in redis');
  } catch (err) {
    logger.error({ city, err: (err as Error).message }, 'redis save failed');
    throw err;
  }
}
