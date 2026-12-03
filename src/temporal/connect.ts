import { logger } from '../logger';

/** Retries until a dependency is reachable (Temporal may still be booting under docker compose). */
export async function retry<T>(label: string, fn: () => Promise<T>, attempts = 30, delayMs = 2000): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      logger.warn({ attempt: i, err: (err as Error).message }, `${label} not ready, retrying`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
