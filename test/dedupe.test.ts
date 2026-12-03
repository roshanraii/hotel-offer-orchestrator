import assert from 'node:assert/strict';
import { pickBestOffers } from '../src/dedupe';

const h = (name: string, price: number, commissionPct = 10) => ({ hotelId: name, name, price, city: 'delhi', commissionPct });

const out = pickBestOffers([
  { supplier: 'Supplier A', hotels: [h('Holtin', 6000), h('Radison', 5900, 13), h('OnlyA', 100)] },
  { supplier: 'Supplier B', hotels: [h('Holtin', 5340, 20), h('radison ', 6200), h('OnlyB', 50)] },
]);

assert.deepEqual(out.map((o) => [o.name, o.price, o.supplier]), [
  ['OnlyB', 50, 'Supplier B'],
  ['OnlyA', 100, 'Supplier A'],
  ['Holtin', 5340, 'Supplier B'],
  ['Radison', 5900, 'Supplier A'],
]);
assert.equal(pickBestOffers([{ supplier: 'Supplier A', hotels: [h('X', 1)] }, { supplier: 'Supplier B', hotels: [h('x', 1)] }])[0].supplier, 'Supplier A');
console.log('dedupe tests passed');
