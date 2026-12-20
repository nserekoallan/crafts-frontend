import { ApiError } from '@/lib/api';

export interface HandoverQueueItem {
  orderId: string;
  orderNumber: string;
  customerName: string;
  city: string | null;
  phone: string | null;
  phoneOk: boolean;
  itemCount: number;
  parcelLabel: string;
}

export interface HandoverResult {
  orderId: string;
  outcome: 'handed_over' | 'failed' | 'skipped';
  error?: string;
}

export interface BoxleoOrderRow {
  id: string;
  kind: 'DIRECT' | 'RECALL' | 'PARCEL';
  orderNo: string;
  boxleoOrderId: string | null;
  status: string | null;
  lastError: string | null;
  attempts: number;
  submittedAt: string | null;
  syncedAt: string | null;
}

export interface AttentionOrderRow extends BoxleoOrderRow {
  orderId: string;
  order: { orderNumber: string };
}

export interface AttentionData {
  failedOrders: AttentionOrderRow[];
  failedProducts: { id: string; name: string; boxleoSyncError: string; boxleoSyncedAt: string | null }[];
  overdueRecalls: AttentionOrderRow[];
}

export interface WarehouseProduct {
  id: string;
  name: string;
  stock: number;
  boxleoSku: string | null;
  boxleoSyncedAt: string | null;
  boxleoSyncError: string | null;
}

export interface RegisterResult {
  productId: string;
  outcome: 'registered' | 'already_registered' | 'failed' | 'skipped';
  sku?: string;
  error?: string;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.body.error?.message ?? 'Request failed';
  return err instanceof Error ? err.message : 'Something went wrong';
}

export const KIND_LABEL: Record<BoxleoOrderRow['kind'], string> = {
  DIRECT: 'Delivery to customer',
  RECALL: 'Stock recall to hub',
  PARCEL: 'Hub parcel to customer',
};
