export type SupplierId = 'A' | 'B';

export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
}

/** Shape returned to API clients. */
export interface HotelOffer {
  name: string;
  price: number;
  supplier: string; // "Supplier A" | "Supplier B"
  commissionPct: number;
}

export interface WorkflowResult {
  hotels: HotelOffer[];
  /** Non-fatal problems, e.g. one supplier unavailable. */
  warnings: string[];
}
