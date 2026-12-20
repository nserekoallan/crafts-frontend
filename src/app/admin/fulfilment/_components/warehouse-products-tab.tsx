'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage, type RegisterResult, type WarehouseProduct } from './types';

const PRODUCTS_KEY = ['admin', 'fulfilment', 'warehouse-products'];
const MAX_BATCH = 150;

export function WarehouseProductsTab() {
  const queryClient = useQueryClient();
  const { data: products = [], isLoading, error } = useQuery({
    queryKey: PRODUCTS_KEY,
    queryFn: () =>
      api.get<{ data: WarehouseProduct[] }>('/admin/fulfilment/warehouse-products').then((r) => r.data),
  });

  const { mutate: register, data: results, isPending, variables, error: registerError } = useMutation({
    mutationFn: (productIds: string[]) =>
      api
        .post<{ data: RegisterResult[] }>('/admin/fulfilment/products/register', { productIds })
        .then((r) => r.data),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: PRODUCTS_KEY });
      queryClient.invalidateQueries({ queryKey: ['admin', 'fulfilment', 'attention'] });
    },
  });

  const unregistered = products.filter((p) => !p.boxleoSyncedAt);
  const nameById = new Map(products.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-secondary">
          Stock for these products is held by Boxleo. Register a product once, then send the stock to the
          Boxleo warehouse in an expedition from the Boxleo dashboard.
        </p>
        {unregistered.length > 0 && (
          <button
            disabled={isPending}
            onClick={() => register(unregistered.slice(0, MAX_BATCH).map((p) => p.id))}
            className="rounded-lg bg-hunter-green px-4 py-2 text-sm font-semibold text-white hover:bg-hunter-green-dark disabled:opacity-50"
          >
            Register {Math.min(unregistered.length, MAX_BATCH)} unregistered
          </button>
        )}
      </div>

      {registerError && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(registerError)}
        </div>
      )}

      {results && (
        <ul className="space-y-1 rounded-xl border border-border-dark bg-bg-elevated p-4 text-sm">
          {results.map((r) => (
            <li key={r.productId} className="flex flex-wrap gap-2">
              <span className="font-medium text-text-primary">{nameById.get(r.productId) ?? r.productId}</span>
              <span className={r.outcome === 'failed' ? 'text-red-400' : 'text-text-secondary'}>
                {r.outcome.replace('_', ' ')}
                {r.error ? `: ${r.error}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      {isLoading && <div className="h-24 animate-pulse rounded-xl bg-bg-surface/60" />}
      {error && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">
          {errorMessage(error)}
        </div>
      )}

      {!isLoading && !error && products.length === 0 && (
        <div className="rounded-xl border border-border-dark bg-bg-elevated p-10 text-center text-sm text-text-secondary">
          No products are set to Boxleo warehouse yet. Change a product&apos;s fulfilment under Products, Edit.
        </div>
      )}

      {products.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border-dark bg-bg-elevated">
          <table className="w-full text-sm">
            <thead className="bg-bg-surface/60 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Boxleo SKU</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3">Last sync</th>
                <th className="px-4 py-3">Error</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-dark">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-medium text-text-primary">{p.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-text-secondary">{p.boxleoSku ?? '-'}</td>
                  <td className="px-4 py-3 text-right text-text-primary">{p.stock}</td>
                  <td className="px-4 py-3 text-text-tertiary">
                    {p.boxleoSyncedAt ? new Date(p.boxleoSyncedAt).toLocaleString() : 'Not registered'}
                  </td>
                  <td className="px-4 py-3 text-red-400">{p.boxleoSyncError ?? ''}</td>
                  <td className="px-4 py-3 text-right">
                    {!p.boxleoSyncedAt && (
                      <button
                        disabled={isPending && variables?.includes(p.id)}
                        onClick={() => register([p.id])}
                        className="rounded-lg bg-hunter-green/10 px-3 py-1.5 text-xs font-semibold text-hunter-green hover:bg-hunter-green/20 disabled:opacity-50"
                      >
                        Register with Boxleo
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
