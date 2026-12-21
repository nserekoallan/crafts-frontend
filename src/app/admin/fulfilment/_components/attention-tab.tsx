'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage, KIND_LABEL, type AttentionData, type AttentionOrderRow } from './types';

const ATTENTION_KEY = ['admin', 'fulfilment', 'attention'];

function OrderRows({
  rows,
  onRetry,
  retryingId,
}: {
  rows: AttentionOrderRow[];
  onRetry?: (id: string) => void;
  retryingId?: string;
}) {
  return (
    <ul className="divide-y divide-border-dark">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0">
            <Link
              href={`/admin/orders/${row.orderId}`}
              className="font-medium text-text-primary hover:text-gold"
            >
              {row.order.orderNumber}
            </Link>
            <span className="ml-2 text-xs text-text-tertiary">
              {KIND_LABEL[row.kind]} · {row.orderNo}
            </span>
            {row.lastError && <p className="mt-1 text-sm text-red-400">{row.lastError}</p>}
            {row.status && <p className="mt-0.5 text-xs text-text-tertiary">Boxleo status: {row.status}</p>}
          </div>
          {onRetry && !row.submittedAt && (
            <button
              disabled={retryingId === row.id}
              onClick={() => onRetry(row.id)}
              className="rounded-lg bg-hunter-green/10 px-3 py-1.5 text-xs font-semibold text-hunter-green hover:bg-hunter-green/20 disabled:opacity-50"
            >
              {retryingId === row.id ? 'Retrying…' : 'Retry'}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="rounded-xl border border-border-dark bg-bg-elevated p-5">
      <h3 className="mb-2 text-sm font-semibold text-text-secondary">
        {title} ({count})
      </h3>
      {children}
    </section>
  );
}

export function AttentionTab() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ATTENTION_KEY,
    queryFn: () => api.get<{ data: AttentionData }>('/admin/fulfilment/attention').then((r) => r.data),
  });

  const { mutate: retry, variables: retryingId, isPending, error: retryError } = useMutation({
    mutationFn: (id: string) => api.post(`/admin/fulfilment/boxleo-orders/${id}/retry`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ATTENTION_KEY }),
  });

  if (isLoading) return <div className="h-24 animate-pulse rounded-xl bg-bg-surface/60" />;
  if (error || !data) {
    return (
      <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
        {errorMessage(error)}
      </div>
    );
  }

  const total =
    data.failedOrders.length +
    data.failedProducts.length +
    data.overdueRecalls.length +
    data.failedDhlShipments.length;

  return (
    <div className="space-y-4">
      {retryError && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(retryError)}
        </div>
      )}

      {total === 0 && (
        <div className="rounded-xl border border-border-dark bg-bg-elevated p-10 text-center text-sm text-text-secondary">
          Nothing needs attention.
        </div>
      )}

      <Section title="Boxleo orders with an error" count={data.failedOrders.length}>
        <OrderRows
          rows={data.failedOrders}
          onRetry={retry}
          retryingId={isPending ? retryingId : undefined}
        />
      </Section>

      <Section title="Products with a Boxleo sync error" count={data.failedProducts.length}>
        <ul className="divide-y divide-border-dark">
          {data.failedProducts.map((p) => (
            <li key={p.id} className="py-3">
              <span className="font-medium text-text-primary">{p.name}</span>
              <p className="mt-1 text-sm text-red-400">{p.boxleoSyncError}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="DHL shipments with an error" count={data.failedDhlShipments.length}>
        <ul className="divide-y divide-border-dark">
          {data.failedDhlShipments.map((row) => (
            <li key={row.id} className="py-3">
              <Link
                href={`/admin/orders/${row.orderId}`}
                className="font-medium text-text-primary hover:text-gold"
              >
                {row.order.orderNumber}
              </Link>
              {row.trackingNumber && (
                <span className="ml-2 font-mono text-xs text-text-tertiary">{row.trackingNumber}</span>
              )}
              <p className="mt-1 text-sm text-red-400">
                {row.lastError ?? 'DHL never answered this request. Check the DHL portal.'}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Stock recalls on the way for more than 3 days" count={data.overdueRecalls.length}>
        <OrderRows rows={data.overdueRecalls} />
      </Section>
    </div>
  );
}
