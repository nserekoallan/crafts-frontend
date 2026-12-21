'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from './types';

type Kind = 'label' | 'invoice';

interface DhlDocumentButtonsProps {
  orderId: string;
  orderNumber: string;
  available: Record<Kind, boolean>;
}

const BUTTON_LABEL: Record<Kind, string> = {
  label: 'Download label',
  invoice: 'Download invoice',
};

/** Fetches the PDF with the admin token and saves it; the file is never linked publicly. */
export function DhlDocumentButtons({ orderId, orderNumber, available }: DhlDocumentButtonsProps) {
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(kind: Kind) {
    setBusy(kind);
    setError(null);
    try {
      const blob = await api.download(`/admin/fulfilment/dhl/${orderId}/documents/${kind}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${orderNumber}-${kind}.pdf`;
      link.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {(['label', 'invoice'] as const)
          .filter((kind) => available[kind])
          .map((kind) => (
            <button
              key={kind}
              disabled={busy !== null}
              onClick={() => download(kind)}
              className="rounded-lg bg-hunter-green/10 px-3 py-1.5 text-xs font-semibold text-hunter-green transition-colors hover:bg-hunter-green/20 disabled:opacity-50"
            >
              {busy === kind ? 'Downloading…' : BUTTON_LABEL[kind]}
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
