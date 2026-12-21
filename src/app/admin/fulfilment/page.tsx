'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AttentionTab } from './_components/attention-tab';
import { DhlTab } from './_components/dhl-tab';
import { HandoverTab } from './_components/handover-tab';
import type { AttentionData } from './_components/types';
import { WarehouseProductsTab } from './_components/warehouse-products-tab';

type TabId = 'handover' | 'dhl' | 'attention' | 'products';

export default function AdminFulfilmentPage() {
  const [tab, setTab] = useState<TabId>('handover');

  const { data: attention } = useQuery({
    queryKey: ['admin', 'fulfilment', 'attention'],
    queryFn: () => api.get<{ data: AttentionData }>('/admin/fulfilment/attention').then((r) => r.data),
  });
  const attentionCount = attention
    ? attention.failedOrders.length +
      attention.failedProducts.length +
      attention.overdueRecalls.length +
      attention.failedDhlShipments.length
    : 0;

  const tabs: { id: TabId; label: string }[] = [
    { id: 'handover', label: 'Handover' },
    { id: 'dhl', label: 'DHL' },
    { id: 'attention', label: attentionCount > 0 ? `Needs attention (${attentionCount})` : 'Needs attention' },
    { id: 'products', label: 'Warehouse products' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="mb-2 text-3xl font-bold text-text-primary">Fulfilment</h1>
        <p className="text-text-secondary">Boxleo warehouse, hub handovers, DHL shipments and delivery errors</p>
      </div>

      <div role="tablist" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-lg px-4 py-2 text-sm font-medium transition-colors',
              tab === t.id
                ? 'bg-hunter-green text-white'
                : 'bg-white/[0.05] text-text-secondary hover:bg-white/[0.08]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'handover' && <HandoverTab />}
      {tab === 'dhl' && <DhlTab />}
      {tab === 'attention' && <AttentionTab />}
      {tab === 'products' && <WarehouseProductsTab />}
    </div>
  );
}
