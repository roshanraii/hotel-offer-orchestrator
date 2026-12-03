# Hotel Offer Orchestrator

Aggregates overlapping hotel offers from two mock suppliers, de-duplicates by hotel name (cheapest offer wins), caches the result in Redis and supports price-range filtering **inside Redis**. Orchestration is done with **Temporal**.

**Stack:** Node.js 20 · TypeScript · Express · Temporal · Redis · Docker Compose

## Architecture

```
Client ──GET /api/hotels──▶ API (Express)
                              │ start workflow & wait
                              ▼
                        Temporal server ◀──────▶ Worker
                                                  │ hotelOffersWorkflow
                  ┌───────────────────────────────┤
                  ▼ (parallel activities)         ▼
        fetchSupplierHotels(A)   fetchSupplierHotels(B)   → /supplierA|B/hotels (mock, served by API)
                  └──────────────┬────────────────┘
                                 ▼ dedupe (pure fn, cheapest per name)
                       saveHotelsToCache (activity) ──▶ Redis
                                                          ▲
API (if minPrice/maxPrice given) ── ZRANGEBYSCORE ────────┘
```

- **Workflow** (`src/temporal/workflows.ts`): runs both supplier activities in parallel with `Promise.allSettled`, dedupes, saves to Redis. Activities retry 3× with exponential backoff. If one supplier is down the workflow still succeeds with the other and reports a warning (`X-Supplier-Warnings` response header). If both fail the API returns `502`.
- **Dedupe** (`src/dedupe.ts`): names are normalised (trim, case-insensitive), cheapest price wins, tie → Supplier A. Output sorted by price ascending.
- **Redis**: per city, a hash `hotels:<city>` (name → offer JSON) and a sorted set `hotels:<city>:by_price` (score = price). Filtering = `ZRANGEBYSCORE` (inclusive) + `HMGET`. Keys expire after 10 min (`CACHE_TTL_SECONDS`).
- **Mock suppliers** (`src/suppliers/mock.ts`): `GET /supplierA/hotels`, `GET /supplierB/hotels` (optional `?city=`), with overlapping hotels, including a name-casing mismatch (`ITC Maurya` / `itc maurya `).

## Run with Docker Compose

```bash
docker compose up --build
```

| Service | URL |
|---|---|
| API | http://localhost:3000 |
| Temporal UI | http://localhost:8233 |

Try it:

```bash
curl "http://localhost:3000/api/hotels?city=delhi"
curl "http://localhost:3000/api/hotels?city=delhi&minPrice=5000&maxPrice=6000"
curl "http://localhost:3000/api/hotels?city=nowhere"     # []
curl "http://localhost:3000/health"
```

Example response:

```json
[
  { "name": "Holtin",  "price": 5340, "supplier": "Supplier B", "commissionPct": 20 },
  { "name": "Radison", "price": 5900, "supplier": "Supplier A", "commissionPct": 13 }
]
```

### Simulating a supplier outage

```bash
curl -X POST localhost:3000/admin/suppliers/A/down   # Supplier A now returns 503
curl -i "localhost:3000/api/hotels?city=delhi"       # still 200, only B's offers + X-Supplier-Warnings header
curl localhost:3000/health                           # status: "degraded"
curl -X POST localhost:3000/admin/suppliers/A/up
```

## Local development (without Docker for the app)

```bash
docker compose up -d redis temporal      # infra only
npm install
npm run dev:api                          # terminal 1
npm run dev:worker                       # terminal 2
npm test                                 # dedupe unit test
```

## API

### `GET /api/hotels?city=<city>[&minPrice=<n>][&maxPrice=<n>]`
- `city` required. `minPrice` / `maxPrice` optional, inclusive, either may be used alone.
- `400` invalid params (missing city, non-numeric price, min > max) · `502` both suppliers failed · `200` otherwise (empty array when no hotels).

### `GET /health`
```json
{
  "status": "ok",
  "suppliers": { "Supplier A": { "status": "up" }, "Supplier B": { "status": "up" } },
  "dependencies": { "redis": { "status": "up" }, "temporal": { "status": "up" } }
}
```
`status` is `ok` (all up), `degraded` (one supplier down, HTTP 200) or `down` (both suppliers, Redis or Temporal down, HTTP 503).

## Configuration (env vars)

| Var | Default |
|---|---|
| `PORT` | 3000 |
| `REDIS_URL` | redis://localhost:6379 |
| `TEMPORAL_ADDRESS` | localhost:7233 |
| `TASK_QUEUE` | hotel-offers |
| `SUPPLIER_BASE_URL` | http://localhost:3000 |
| `SUPPLIER_TIMEOUT_MS` | 3000 |
| `CACHE_TTL_SECONDS` | 600 |
| `LOG_LEVEL` | info |

## Postman

Import `postman/hotel-offer-orchestrator.postman_collection.json` (variable `baseUrl` = `http://localhost:3000`). It covers: overlapping delhi results, price filter, no-result city, validation errors, supplier A down / up, both down (502), and `/health`. Each request has test assertions.

## Deployment notes

The image is a multi-stage build; the same image runs as `api` or `worker` via the container command. For a real deployment, point `TEMPORAL_ADDRESS` at a managed Temporal cluster/Temporal Cloud (replace the dev server), use a managed Redis, and replace the mock `SUPPLIER_BASE_URL` with real supplier clients.
