import express, { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Client, Connection } from '@temporalio/client';
import { config } from './config';
import { logger } from './logger';
import { filterHotelsByPrice, getRedis } from './redis';
import { mockSupplierRouter } from './suppliers/mock';
import { retry } from './temporal/connect';
import type { WorkflowResult } from './types';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  logger.info({ method: req.method, url: req.originalUrl }, 'request');
  next();
});

let temporal: Client | undefined;
let temporalConn: Connection | undefined;

// ---- Mock suppliers -------------------------------------------------------
app.use(mockSupplierRouter());

// ---- GET /api/hotels?city=delhi[&minPrice=..][&maxPrice=..] ---------------
const parsePrice = (v: unknown, name: string): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (typeof v !== 'string' || !Number.isFinite(n) || n < 0) {
    throw new HttpError(400, `${name} must be a non-negative number`);
  }
  return n;
};

app.get('/api/hotels', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
    if (!city) throw new HttpError(400, 'city query parameter is required');
    const min = parsePrice(req.query.minPrice, 'minPrice');
    const max = parsePrice(req.query.maxPrice, 'maxPrice');
    if (min !== undefined && max !== undefined && min > max) {
      throw new HttpError(400, 'minPrice cannot be greater than maxPrice');
    }
    if (!temporal) throw new HttpError(503, 'Temporal client not ready');

    const result = await temporal.workflow.execute<(c: string) => Promise<WorkflowResult>>('hotelOffersWorkflow', {
      taskQueue: config.taskQueue,
      workflowId: `hotel-offers-${city}-${randomUUID()}`,
      args: [city],
      workflowExecutionTimeout: config.workflowTimeoutMs,
    });

    if (result.warnings.length) res.setHeader('X-Supplier-Warnings', result.warnings.join(' | '));

    const filtered = min !== undefined || max !== undefined;
    const hotels = filtered ? await filterHotelsByPrice(city, min, max) : result.hotels;
    res.json(hotels);
  } catch (err) {
    next(err);
  }
});

// ---- GET /health ----------------------------------------------------------
async function probe(fn: () => Promise<unknown>): Promise<{ status: 'up' | 'down'; error?: string }> {
  try {
    await fn();
    return { status: 'up' };
  } catch (err) {
    return { status: 'down', error: (err as Error).message };
  }
}

app.get('/health', async (_req, res) => {
  const supplierProbe = (id: 'A' | 'B') =>
    probe(async () => {
      const r = await fetch(`${config.supplierBaseUrl}/supplier${id}/hotels?city=health`, {
        signal: AbortSignal.timeout(config.supplierTimeoutMs),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    });

  const [supplierA, supplierB, redis, temporalStatus] = await Promise.all([
    supplierProbe('A'),
    supplierProbe('B'),
    probe(() => getRedis().ping()),
    probe(async () => {
      if (!temporalConn) throw new Error('not connected');
      await temporalConn.workflowService.getSystemInfo({});
    }),
  ]);

  const suppliersUp = [supplierA, supplierB].filter((s) => s.status === 'up').length;
  const infraUp = redis.status === 'up' && temporalStatus.status === 'up';
  const status = !infraUp || suppliersUp === 0 ? 'down' : suppliersUp === 2 ? 'ok' : 'degraded';

  res.status(status === 'down' ? 503 : 200).json({
    status,
    suppliers: { 'Supplier A': supplierA, 'Supplier B': supplierB },
    dependencies: { redis, temporal: temporalStatus },
  });
});

// ---- Error handling -------------------------------------------------------
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  const message = (err as Error).message ?? 'unknown error';
  logger.error({ err: message }, 'request failed');
  // Workflow failures (e.g. both suppliers down) surface as a bad gateway.
  res.status(502).json({ error: 'Failed to fetch hotel offers', detail: message });
});

async function main() {
  temporalConn = await retry('temporal', () => Connection.connect({ address: config.temporalAddress }));
  temporal = new Client({ connection: temporalConn, namespace: config.temporalNamespace });
  app.listen(config.port, () => logger.info({ port: config.port }, 'api listening'));
}

main().catch((err) => {
  logger.error({ err }, 'api crashed');
  process.exit(1);
});
