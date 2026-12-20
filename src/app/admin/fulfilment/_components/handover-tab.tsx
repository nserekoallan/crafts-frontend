'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { errorMessage, type HandoverQueueItem, type HandoverResult } from './types';

const QUEUE_KEY = ['admin', 'fulfilment', 'handover-queue'];

const MAX_HANDOVER_BATCH = 150;

/**
 * The manifest is built into <body> only for the moment of printing, and the `printing-manifest`
 * class hides every other body child with display:none, so no blank pages follow it. Plain Ctrl+P
 * is unaffected. Cells use textContent, so customer-supplied text can never inject markup.
 */
const PRINT_ONLY_MANIFEST = `
  @media print {
    body.printing-manifest > *:not(#handover-manifest) { display: none !important; }
    body.printing-manifest #handover-manifest { display: block !important; }
    #handover-manifest { color: #000; background: #fff; padding: 24px; font-family: sans-serif; }
    #handover-manifest table { width: 100%; border-collapse: collapse; }
    #handover-manifest th, #handover-manifest td { border: 1px solid #000; padding: 6px; text-align: left; }
  }
`;

const MANIFEST_HEADERS = ['Order #', 'Customer', 'City', 'Phone', 'Parcel label', 'Boxleo signature'];

function buildManifest(rows: HandoverQueueItem[]): HTMLElement {
  const root = document.createElement('div');
  root.id = 'handover-manifest';
  root.style.display = 'none'; // shown only by the print rule above

  const title = document.createElement('h1');
  title.textContent = 'Craft Continent to Boxleo: handover manifest';
  title.style.fontSize = '20px';
  const printedAt = document.createElement('p');
  printedAt.textContent = new Date().toLocaleString();

  const table = document.createElement('table');
  const headRow = table.createTHead().insertRow();
  MANIFEST_HEADERS.forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    headRow.appendChild(th);
  });
  const body = table.createTBody();
  rows.forEach((r) => {
    const tr = body.insertRow();
    [r.orderNumber, r.customerName, r.city ?? '', r.phone ?? '', r.parcelLabel, ''].forEach((text) => {
      tr.insertCell().textContent = text;
    });
  });

  const signatures = document.createElement('p');
  signatures.textContent = 'Hub staff: ____________________    Boxleo driver: ____________________';
  signatures.style.marginTop = '32px';

  root.append(title, printedAt, table, signatures);
  return root;
}

function printManifest(rows: HandoverQueueItem[]): void {
  document.getElementById('handover-manifest')?.remove();
  const manifest = buildManifest(rows);
  const cleanup = () => {
    manifest.remove();
    document.body.classList.remove('printing-manifest');
    window.removeEventListener('afterprint', cleanup);
  };
  document.body.appendChild(manifest);
  document.body.classList.add('printing-manifest');
  window.addEventListener('afterprint', cleanup);
  window.print();
}

export function HandoverTab() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [results, setResults] = useState<HandoverResult[] | null>(null);
  const [handedOver, setHandedOver] = useState<HandoverQueueItem[]>([]);
  const { data: queue = [], isLoading, error } = useQuery({
    queryKey: QUEUE_KEY,
    queryFn: () =>
      api.get<{ data: HandoverQueueItem[] }>('/admin/fulfilment/handover-queue').then((r) => r.data),
  });

  const selectable = queue.filter((q) => q.phoneOk);
  const selectedItems = queue.filter((q) => selected.has(q.orderId));

  const { mutate: handOver, isPending, error: handoverError } = useMutation({
    mutationFn: (orderIds: string[]) =>
      api
        .post<{ data: HandoverResult[] }>('/admin/fulfilment/handover', { orderIds })
        .then((r) => r.data),
    onSuccess: (data, orderIds) => {
      const done = new Set(data.filter((d) => d.outcome === 'handed_over').map((d) => d.orderId));
      setHandedOver(queue.filter((q) => orderIds.includes(q.orderId) && done.has(q.orderId)));
      setResults(data);
      setSelected(new Set());
      setConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
      queryClient.invalidateQueries({ queryKey: ['admin', 'fulfilment', 'attention'] });
    },
    onError: () => setConfirmOpen(false),
  });

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_HANDOVER_BATCH) next.add(id);
      return next;
    });

  const selectableBatch = selectable.slice(0, MAX_HANDOVER_BATCH);
  const allSelected =
    selectableBatch.length > 0 && selectableBatch.every((q) => selected.has(q.orderId));
  const orderNumberById = new Map(queue.map((q) => [q.orderId, q.orderNumber]));
  handedOver.forEach((h) => orderNumberById.set(h.orderId, h.orderNumber));

  return (
    <div className="space-y-4">
      <style>{PRINT_ONLY_MANIFEST}</style>

      <p className="text-sm text-text-secondary">
        QC-passed orders that go to the customer through Boxleo. Hand the parcels to the Boxleo driver,
        then confirm here. At most {MAX_HANDOVER_BATCH} parcels per handover.
      </p>

      {handoverError && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(handoverError)}
        </div>
      )}

      {results && (
        <div className="rounded-xl border border-border-dark bg-bg-elevated p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">Handover results</h3>
            {handedOver.length > 0 && (
              <button
                onClick={() => printManifest(handedOver)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-dark px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
              >
                <Printer className="h-3.5 w-3.5" /> Print manifest
              </button>
            )}
          </div>
          <ul className="space-y-1.5 text-sm">
            {results.map((r) => (
              <li key={r.orderId} className="flex flex-wrap items-baseline gap-2">
                <span className="font-medium text-text-primary">
                  {orderNumberById.get(r.orderId) ?? r.orderId}
                </span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs font-semibold',
                    r.outcome === 'handed_over' && 'bg-emerald-500/15 text-emerald-400',
                    r.outcome === 'failed' && 'bg-red-500/15 text-red-400',
                    r.outcome === 'skipped' && 'bg-amber-500/15 text-amber-400',
                  )}
                >
                  {r.outcome === 'handed_over' ? 'Handed over' : r.outcome === 'failed' ? 'Failed' : 'Skipped'}
                </span>
                {r.error && <span className="text-text-tertiary">{r.error}</span>}
              </li>
            ))}
          </ul>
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
          No parcels waiting for Boxleo.
        </div>
      )}

      {queue.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={selected.size === 0 || isPending}
              onClick={() => setConfirmOpen(true)}
              className="rounded-lg bg-hunter-green px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-hunter-green-dark disabled:opacity-50"
            >
              Hand over {selected.size} parcel{selected.size === 1 ? '' : 's'} to Boxleo
            </button>
            <button
              disabled={selected.size === 0}
              onClick={() => printManifest(selectedItems)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-dark px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              <Printer className="h-4 w-4" /> Print manifest
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border-dark bg-bg-elevated">
            <table className="w-full text-sm">
              <thead className="bg-bg-surface/60 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allSelected}
                      onChange={() =>
                        setSelected(
                          allSelected ? new Set() : new Set(selectableBatch.map((q) => q.orderId)),
                        )
                      }
                      className="h-4 w-4 cursor-pointer rounded accent-gold"
                    />
                  </th>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3 text-center">Items</th>
                  <th className="px-4 py-3">Parcel label</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-dark">
                {queue.map((q) => (
                  <tr key={q.orderId}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${q.orderNumber}`}
                        disabled={!q.phoneOk}
                        checked={selected.has(q.orderId)}
                        onChange={() => toggle(q.orderId)}
                        className="h-4 w-4 cursor-pointer rounded accent-gold disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="px-4 py-3 font-medium text-text-primary">{q.orderNumber}</td>
                    <td className="px-4 py-3 text-text-secondary">{q.customerName}</td>
                    <td className="px-4 py-3 text-text-secondary">{q.city ?? '-'}</td>
                    <td className="px-4 py-3">
                      <span className={q.phoneOk ? 'text-text-secondary' : 'text-red-400'}>
                        {q.phone ?? 'Missing'}
                      </span>
                      {!q.phoneOk && (
                        <span className="ml-2 text-xs text-red-400">Not a valid Ugandan number</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-text-secondary">{q.itemCount}</td>
                    <td className="px-4 py-3 font-mono text-xs text-text-tertiary">{q.parcelLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm handover">
        <p className="mt-3 text-sm text-text-secondary">
          {selected.size === 1 ? 'Has this parcel' : `Have these ${selected.size} parcels`} been physically
          handed to the Boxleo driver?
        </p>
        <p className="mt-2 text-xs text-text-tertiary">
          Confirming sends the orders to Boxleo. Boxleo cannot cancel them from our side.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            onClick={() => setConfirmOpen(false)}
            disabled={isPending}
            className="rounded-lg border border-border-dark px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
          >
            Not yet
          </button>
          <button
            onClick={() => handOver(Array.from(selected))}
            disabled={isPending}
            className="rounded-lg bg-hunter-green px-4 py-2 text-sm font-semibold text-white hover:bg-hunter-green-dark disabled:opacity-50"
          >
            {isPending ? 'Sending…' : 'Yes, handed over'}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
