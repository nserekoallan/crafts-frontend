'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useCart } from '@/lib/cart';

export type DutyMode = 'DAP' | 'DDP';

export interface InternationalQuote {
  shipping: number;
  duties: { amount: number; currency: string; mode: DutyMode } | null;
  /** DAP: shipping. DDP: shipping plus duties. */
  total: number;
  currency: string;
  estimatedDelivery: string | null;
  productCode: string;
}

interface QuoteAddress {
  country: string;
  city: string;
  zip: string;
}

const BLOCKED_PREFIX = "These items can't ship outside Uganda yet:";
const QUOTE_STALE_MS = 25 * 60 * 1000;
const TYPING_DELAY_MS = 600;
const NOT_AVAILABLE = 'International delivery is temporarily unavailable';

/** Same rule as the API: the country name or the ISO code. */
export function isUganda(country: string): boolean {
  const normalised = country.trim().toLowerCase();
  return normalised === 'uganda' || normalised === 'ug';
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function estimatedDeliveryLabel(date: string | null): string | null {
  if (!date) return null;
  return new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * DHL delivery and duties for the cart, for addresses outside Uganda. The server recomputes this
 * when the order is placed, so this is only what the customer sees.
 */
export function useInternationalQuote(address: QuoteAddress) {
  const { items } = useCart();
  const country = address.country.trim();
  const city = address.city.trim();
  const zip = address.zip.trim();
  const cartKey = items.map((i) => `${i.id}:${i.quantity}`).join(',');
  const debounced = useDebounced({ country, city, zip, cartKey }, TYPING_DELAY_MS);

  const international = !isUganda(country);
  const complete = international && city !== '' && zip !== '' && items.length > 0;
  const settled =
    debounced.country === country && debounced.city === city && debounced.zip === zip && debounced.cartKey === cartKey;

  const query = useQuery({
    queryKey: ['shipping', 'international-quote', debounced],
    queryFn: () =>
      api
        .post<{ data: InternationalQuote }>('/shipping/international-quote', {
          country: debounced.country,
          city: debounced.city,
          postalCode: debounced.zip,
          items: items.map((i) => ({ productId: i.id, quantity: i.quantity })),
        })
        .then((r) => r.data),
    enabled: complete && settled,
    staleTime: QUOTE_STALE_MS,
    retry: false,
  });

  const message = query.error instanceof ApiError ? query.error.message : query.error ? NOT_AVAILABLE : null;
  const blockedItems = message?.startsWith(BLOCKED_PREFIX) ? message.slice(BLOCKED_PREFIX.length).trim() : null;

  return {
    international,
    quote: complete && settled ? query.data : undefined,
    isLoading: complete && (!settled || query.isFetching),
    error: complete && settled ? message : null,
    blockedItems: complete && settled ? blockedItems : null,
  };
}
