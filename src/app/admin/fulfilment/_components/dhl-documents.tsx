'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage, type DhlDocuments } from './types';

/** Opens the label or invoice through a short-lived link; nothing is stored in the page. */
export function DhlDocumentButtons({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState<'label' | 'invoice' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(kind: 'label' | 'invoice') {
    setBusy(kind);
    setError(null);
    try {
      const docs = await api
        .get<{ data: DhlDocuments }>(`/admin/fulfilment/dhl/${orderId}/documents`)
        .then((r) => r.data);
      const url = docs[kind];
      if (!url) setError(`No ${kind} was stored for this shipment. Download it from the DHL portal.`);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {(['label', 'invoice'] as const).map((kind) => (
          <button
            key={kind}
            disabled={busy !== null}
            onClick={() => open(kind)}
            className="rounded-lg bg-hunter-green/10 px-3 py-1.5 text-xs font-semibold text-hunter-green transition-colors hover:bg-hunter-green/20 disabled:opacity-50"
          >
            {busy === kind ? 'Opening…' : kind === 'label' ? 'Download label' : 'Download invoice'}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
