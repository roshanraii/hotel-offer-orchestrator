import Redis from 'ioredis';
import { config } from './config';
import { normalizeName } from './dedupe';
import type { HotelOffer } from './types';

let client: Redis | undefined;
export const getRedis = (): Redis => (client ??= new Redis(config.redisUrl, { maxRetriesPerRequest: 3 }));

const hashKey = (city: string) => `hotels:${city}`; // field = normalized name, value = JSON offer
const zsetKey = (city: string) => `hotels:${city}:by_price`; // member = normalized name, score = price

/** Atomically replaces the cached, de-duplicated list for a city. */
export async function saveHotels(city: string, hotels: HotelOffer[]): Promise<void> {
  const redis = getRedis();
  const tx = redis.multi().del(hashKey(city), zsetKey(city));
  for (const h of hotels) {
    const member = normalizeName(h.name);
    tx.hset(hashKey(city), member, JSON.stringify(h));
    tx.zadd(zsetKey(city), h.price, member);
  }
  if (hotels.length) {
    tx.expire(hashKey(city), config.cacheTtlSeconds).expire(zsetKey(city), config.cacheTtlSeconds);
  }
  await tx.exec();
}

/** Price filtering happens in Redis (ZRANGEBYSCORE, inclusive bounds), results ordered by price. */
export async function filterHotelsByPrice(
  city: string,
  min?: number,
  max?: number,
): Promise<HotelOffer[]> {
  const redis = getRedis();
  const members = await redis.zrangebyscore(zsetKey(city), min ?? '-inf', max ?? '+inf');
  if (!members.length) return [];
  const raw = await redis.hmget(hashKey(city), ...members);
  return raw.filter((v): v is string => v !== null).map((v) => JSON.parse(v) as HotelOffer);
}
