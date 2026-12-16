import type {
  CalculatedMarketplaceSummary,
  CheckoutPricingSnapshot,
  RequestedOrderItem,
} from '../utils/orderCalc.ts';

export type CheckoutPaymentMethod = 'cash_on_delivery' | 'bank_transfer';

export interface CheckoutPricingQuery {
  items: RequestedOrderItem[];
  zoneId?: number;
  shopLocations?: Readonly<Record<string, number>>;
  couponCode?: string;
}

export interface CheckoutOrderInput extends CheckoutPricingQuery {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  deliveryAddress: string;
  deliveryTimeSlot: string;
  orderNote: string;
  paymentMethod: CheckoutPaymentMethod;
  userId: number | null;
  idempotencyScope: string;
  idempotencyKey: string | null;
  requestHash: string;
}

export interface CreatedCheckoutOrder {
  orderNumber: string;
  batchNumber: string;
  shopId: number;
  shopName: string;
  shopSlug: string;
  status: 'pending';
  paymentMethod: 'Bank Transfer' | 'Cash on Delivery';
  customerName: string;
  customerPhone: string;
  deliveryZoneName: string;
  deliveryAddress: string;
  deliveryTimeSlot: string;
  subtotal: number;
  discountAmount: number;
  serviceFee: number;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
  items: CalculatedMarketplaceSummary['groups'][number]['items'];
}

export interface CheckoutBatchPayload {
  order: CreatedCheckoutOrder;
  orders: CreatedCheckoutOrder[];
  batchNumber: string;
}

export interface CheckoutBatchResult {
  replayed: boolean;
  payload: CheckoutBatchPayload;
  /** Internal IDs are used for post-commit risk signals and never returned to customers. */
  orderIds: number[];
  settings: Record<string, string>;
}

export type CheckoutSummaryBuilder = (
  snapshot: CheckoutPricingSnapshot
) => CalculatedMarketplaceSummary;

/** Driver-neutral checkout persistence boundary. All writes are atomic. */
export interface CheckoutRepository {
  loadPricingSnapshot(query: CheckoutPricingQuery): Promise<CheckoutPricingSnapshot>;
  createOrderBatch(
    input: CheckoutOrderInput,
    buildSummary: CheckoutSummaryBuilder
  ): Promise<CheckoutBatchResult>;
}

export class CheckoutRepositoryError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'CheckoutRepositoryError';
    this.status = status;
  }
}
