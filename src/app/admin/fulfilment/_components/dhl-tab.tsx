'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { DhlDocumentButtons } from './dhl-documents';
import {
  errorMessage,
  type CreatedDhlShipment,
  type DhlBox,
  type DhlQueueItem,
} from './types';

const QUEUE_KEY = ['admin', 'fulfilment', 'dhl-queue'];

const BOX_FIELDS = [
  ['weightKg', 'Weight (kg)', '0.1'],
  ['lengthCm', 'Length (cm)', '1'],
  ['widthCm', 'Width (cm)', '1'],
  ['heightCm', 'Height (cm)', '1'],
] as const satisfies ReadonlyArray<readonly [keyof DhlBox, string, string]>;

interface CreatedRow extends CreatedDhlShipment {
  orderId: string;
  orderNumber: string;
}

function ShipmentDialog({
  item,
  onClose,
  onCreated,
}: {
  item: DhlQueueItem;
  onClose: () => void;
  onCreated: (row: CreatedRow) => void;
}) {
  const queryClient = useQueryClient();
  const [box, setBox] = useState<Record<keyof DhlBox, string>>({
    weightKg: String(item.suggestedBox?.weightKg ?? ''),
    lengthCm: String(item.suggestedBox?.lengthCm ?? ''),
    widthCm: String(item.suggestedBox?.widthCm ?? ''),
    heightCm: String(item.suggestedBox?.heightCm ?? ''),
  });

  const { mutate, isPending, error } = useMutation({
    mutationFn: () =>
      api
        .post<{ data: CreatedDhlShipment }>(`/admin/fulfilment/dhl/${item.orderId}/shipment`, {
          weightKg: Number(box.weightKg),
          lengthCm: Number(box.lengthCm),
          widthCm: Number(box.widthCm),
          heightCm: Number(box.heightCm),
        })
        .then((r) => r.data),
    onSuccess: (data) => {
      onCreated({ ...data, orderId: item.orderId, orderNumber: item.orderNumber });
      queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
      queryClient.invalidateQueries({ queryKey: ['admin', 'fulfilment', 'attention'] });
      onClose();
    },
  });

  const complete = BOX_FIELDS.every(([key]) => Number(box[key]) > 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (complete && !isPending) mutate();
  }

  return (
    <Dialog open onClose={onClose} title={`Create DHL shipment for ${item.orderNumber}`}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-text-secondary">
          Enter the box as it was actually packed at the hub. DHL bills on this weight and size.
          {item.suggestedBox && ' The values below are the checkout estimate.'}
        </p>
        <div className="grid grid-cols-2 gap-3">
          {BOX_FIELDS.map(([key, label, step]) => (
            <div key={key}>
              <label className="block text-sm font-medium text-text-secondary" htmlFor={`dhl-${key}`}>
                {label}
              </label>
              <Input
                id={`dhl-${key}`}
                type="number"
                min={step}
                step={step}
                value={box[key]}
                onChange={(e) => setBox((prev) => ({ ...prev, [key]: e.target.value }))}
                className="mt-1"
              />
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">
            {errorMessage(error)}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!complete || isPending}
            className="rounded-lg bg-hunter-green px-4 py-2 text-sm font-semibold text-white hover:bg-hunter-green-dark disabled:opacity-50"
          >
            {isPending ? 'Creating…' : 'Create DHL shipment'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function DhlTab() {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<DhlQueueItem | null>(null);
  const [created, setCreated] = useState<CreatedRow[]>([]);
  const [adoptNumbers, setAdoptNumbers] = useState<Record<string, string>>({});
  const { mutate: release, variables: releasing, isPending: isReleasing, error: releaseError } = useMutation({
    mutationFn: ({ orderId, trackingNumber }: { orderId: string; trackingNumber?: string }) =>
      api.post(`/admin/fulfilment/dhl/${orderId}/release`, { trackingNumber }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
      queryClient.invalidateQueries({ queryKey: ['admin', 'fulfilment', 'attention'] });
    },
  });
  const { data: queue = [], isLoading, error } = useQuery({
    queryKey: QUEUE_KEY,
    queryFn: () => api.get<{ data: DhlQueueItem[] }>('/admin/fulfilment/dhl/queue').then((r) => r.data),
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        QC-passed international orders. Pack the order, measure the box, then create the DHL shipment.
        DHL collects from the hub and the label and commercial invoice are stored with the order.
      </p>

      {created.length > 0 && (
        <section className="rounded-xl border border-border-dark bg-bg-elevated p-4">
          <h3 className="mb-3 text-sm font-semibold text-text-primary">Created this session</h3>
          <ul className="divide-y divide-border-dark">
            {created.map((row) => (
              <li key={row.orderId} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <p className="text-sm">
                  <Link href={`/admin/orders/${row.orderId}`} className="font-medium text-text-primary hover:text-gold">
                    {row.orderNumber}
                  </Link>
                  <span className="ml-2 text-text-secondary">
                    Tracking <span className="font-mono text-text-primary">{row.trackingNumber}</span>
                  </span>
                </p>
                {row.warning && <p className="text-sm text-amber-300">{row.warning}</p>}
                <DhlDocumentButtons
                  orderId={row.orderId}
                  orderNumber={row.orderNumber}
                  available={{ label: row.labelStored, invoice: row.invoiceStored }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {releaseError && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(releaseError)}
        </div>
      )}
      {isLoading && <div className="h-24 animate-pulse rounded-xl bg-bg-surface/60" />}
      {error && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(error)}
        </div>
      )}
      {!isLoading && !error && queue.length === 0 && (
        <div className="rounded-xl border border-border-dark bg-bg-elevated p-10 text-center text-sm text-text-secondary">
          No international orders waiting for DHL.
        </div>
      )}

      {queue.length > 0 && (
        <ul className="divide-y divide-border-dark rounded-xl border border-border-dark bg-bg-elevated">
          {queue.map((item) => (
            <li key={item.orderId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 text-sm">
                <Link
                  href={`/admin/orders/${item.orderId}`}
                  className="font-medium text-text-primary hover:text-gold"
                >
                  {item.orderNumber}
                </Link>
                <span className="ml-2 text-text-secondary">
                  {item.customerName || 'Customer'} · {[item.city, item.country].filter(Boolean).join(', ')} ·{' '}
                  {item.itemCount} item{item.itemCount === 1 ? '' : 's'}
                </span>
                {item.lastError && <p className="mt-1 text-sm text-red-400">{item.lastError}</p>}
                {item.outcomeUnknown && (
                  <p className="mt-1 text-sm text-amber-300">
                    DHL may already hold a shipment for this order. Check the DHL portal. If it has one,
                    enter its tracking number. If it has none, release this to try again.
                  </p>
                )}
              </div>
              {item.outcomeUnknown ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label={`DHL tracking number for ${item.orderNumber}`}
                    placeholder="DHL tracking number"
                    value={adoptNumbers[item.orderId] ?? ''}
                    onChange={(e) => setAdoptNumbers((prev) => ({ ...prev, [item.orderId]: e.target.value }))}
                    className="h-8 w-44 text-xs"
                  />
                  <button
                    disabled={isReleasing || !(adoptNumbers[item.orderId] ?? '').trim()}
                    onClick={() =>
                      release({ orderId: item.orderId, trackingNumber: adoptNumbers[item.orderId].trim() })
                    }
                    className="rounded-lg bg-hunter-green/10 px-3 py-1.5 text-xs font-semibold text-hunter-green transition-colors hover:bg-hunter-green/20 disabled:opacity-50"
                  >
                    Use this shipment
                  </button>
                  <button
                    disabled={isReleasing && releasing?.orderId === item.orderId}
                    onClick={() => {
                      if (window.confirm('Only release if the DHL portal shows no shipment for this order. Continue?')) {
                        release({ orderId: item.orderId });
                      }
                    }}
                    className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    {isReleasing && releasing?.orderId === item.orderId ? 'Releasing…' : 'No shipment at DHL: release'}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setTarget(item)}
                  className="rounded-lg bg-hunter-green px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-hunter-green-dark"
                >
                  Create DHL shipment
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {target && (
        <ShipmentDialog
          key={target.orderId}
          item={target}
          onClose={() => setTarget(null)}
          onCreated={(row) => setCreated((prev) => [row, ...prev])}
        />
      )}
    </div>
  );
}
