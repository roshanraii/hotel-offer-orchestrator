import { Router } from 'express';
import type { SupplierHotel, SupplierId } from '../types';
import { logger } from '../logger';

const DATA: Record<SupplierId, SupplierHotel[]> = {
  A: [
    { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
    { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
    { hotelId: 'a3', name: 'Taj Palace', price: 12000, city: 'delhi', commissionPct: 12 },
    { hotelId: 'a4', name: 'Imperial', price: 9500, city: 'delhi', commissionPct: 15 },
    { hotelId: 'a5', name: 'ITC Maurya', price: 14500, city: 'delhi', commissionPct: 11 },
    { hotelId: 'a6', name: 'Sea Breeze', price: 7200, city: 'mumbai', commissionPct: 9 },
    { hotelId: 'a7', name: 'Holtin', price: 6400, city: 'mumbai', commissionPct: 10 },
  ],
  B: [
    { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
    { hotelId: 'b2', name: 'Radison', price: 6200, city: 'delhi', commissionPct: 15 },
    { hotelId: 'b3', name: 'The Leela Residency', price: 11000, city: 'delhi', commissionPct: 14 },
    { hotelId: 'b4', name: 'Imperial', price: 9800, city: 'delhi', commissionPct: 12 },
    { hotelId: 'b5', name: 'itc maurya ', price: 13900, city: 'delhi', commissionPct: 16 }, // name casing differs on purpose
    { hotelId: 'b6', name: 'Sea Breeze', price: 6900, city: 'mumbai', commissionPct: 11 },
  ],
};

/** In-memory switch used to simulate a supplier outage. */
export const supplierDown: Record<SupplierId, boolean> = { A: false, B: false };

export function mockSupplierRouter(): Router {
  const router = Router();

  (['A', 'B'] as SupplierId[]).forEach((id) => {
    router.get(`/supplier${id}/hotels`, (req, res) => {
      if (supplierDown[id]) {
        logger.warn({ supplier: id }, 'mock supplier is DOWN');
        return res.status(503).json({ error: `Supplier ${id} unavailable` });
      }
      const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : undefined;
      res.json(city ? DATA[id].filter((h) => h.city === city) : DATA[id]);
    });
  });

  // Postman helper: POST /admin/suppliers/A/down  |  /admin/suppliers/A/up
  router.post('/admin/suppliers/:id/:state', (req, res) => {
    const id = req.params.id.toUpperCase() as SupplierId;
    if (id !== 'A' && id !== 'B') return res.status(404).json({ error: 'unknown supplier' });
    if (req.params.state !== 'down' && req.params.state !== 'up') {
      return res.status(400).json({ error: 'state must be "up" or "down"' });
    }
    supplierDown[id] = req.params.state === 'down';
    logger.info({ supplier: id, down: supplierDown[id] }, 'supplier state changed');
    res.json({ supplier: id, down: supplierDown[id] });
  });

  return router;
}
