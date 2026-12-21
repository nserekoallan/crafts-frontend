'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle, CreditCard, Edit2, Loader2, Phone, ShieldCheck, Tag, Truck, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { rememberCheckoutOrder } from '@/lib/order-items';
import { useCurrency } from '@/lib/currency';
import { estimatedDeliveryLabel, useInternationalQuote } from '@/lib/international-quote';
import type { ShippingAddress } from './shipping-step';
import type { PaymentSelection } from './payment-step';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ReviewStepProps {
  shippingAddress: ShippingAddress;
  paymentSelection: PaymentSelection;
  onEditShipping: () => void;
  onEditPayment: () => void;
}

interface OrderResponse {
  data: { id: string; orderNumber: string };
}

interface PaymentInitResponse {
  data: {
    payment: { id: string };
    checkoutUrl?: string;
    requiresRedirect: boolean;
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const METHOD_LABELS: Record<string, string> = {
  mobile_money: 'Mobile Money',
  card: 'Debit / Credit Card',
};

const PROVIDER_LABELS: Record<string, string> = {
  mtn_ug: 'MTN MoMo Uganda',
  airtel_ug: 'Airtel Money Uganda',
  mpesa_ke: 'M-Pesa Kenya',
  mtn_gh: 'MTN Ghana',
};

// Maps frontend method to API-expected values
const METHOD_TO_API: Record<string, string> = {
  mobile_money: 'MOBILE_MONEY',
  card: 'CARD',
};

// Card is always Pesapal; mobile money is Pesapal unless the customer asked for a phone prompt.
function isDusupay(selection: PaymentSelection): boolean {
  return selection.method === 'mobile_money' && selection.channel === 'dusupay';
}

function formatAddress(addr: ShippingAddress): string {
  return [addr.street, addr.city, addr.state, addr.country, addr.zip]
    .filter(Boolean)
    .join(', ');
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ReviewStep({
  shippingAddress,
  paymentSelection,
  onEditShipping,
  onEditPayment,
}: ReviewStepProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { items, subtotal } = useCart();
  const { formatPrice } = useCurrency();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set when DusuPay mobile money STK push succeeds — no redirect, waiting for webhook. */
  const [pushPending, setPushPending] = useState<{ orderId: string; phone: string } | null>(null);
  const [pushTimedOut, setPushTimedOut] = useState(false);
  /** Set when the order is cancelled because the payment failed or expired. */
  const [pushFailed, setPushFailed] = useState(false);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  // Outside Uganda DHL prices delivery; inside it the zone rate applies, using the city as the region.
  const dhl = useInternationalQuote(shippingAddress);
  const shippingRegion = dhl.international ? '' : shippingAddress.city.trim();
  const { data: shippingData } = useQuery({
    queryKey: ['shipping', 'calculate', shippingRegion, items.map((i) => i.id + i.quantity).join(',')],
    queryFn: () =>
      api.post<{ data: { zone: { id: string; name: string } | null; shippingCost: number; breakdown: string } }>(
        '/shipping/calculate',
        {
          region: shippingRegion,
          items: items.map((i) => ({ productId: i.id, quantity: i.quantity })),
        },
      ).then((r) => r.data),
    enabled: shippingRegion.length > 0 && items.length > 0,
    staleTime: 30_000,
  });
  const shippingCost = dhl.international
    ? (dhl.quote?.shipping ?? 0)
    : (shippingData?.shippingCost ?? 0);
  // DDP: we pay the duties through DHL, so the server adds them to the total. DAP: DHL bills the customer.
  const dutiesCharged = dhl.quote?.duties?.mode === 'DDP' ? dhl.quote.duties.amount : 0;
  const cannotPlaceOrder = dhl.international && !dhl.quote;

  // Poll for payment confirmation once the STK push is sent
  useEffect(() => {
    if (!pushPending) return;

    // Bounded: a declined or ignored mobile-money prompt used to leave the user
    // on "Waiting for payment confirmation…" forever. 45 attempts x 4s = 3 min,
    // comfortably longer than a normal STK push.
    //
    // Giving up here is a UI decision only. The payment itself is still settled
    // server-side: payment-reconciliation.service.ts polls DusuPay every 10
    // minutes, and its webhook confirms it too. So the order is
    // never lost — the user simply stops being made to stare at a spinner.
    const MAX_ATTEMPTS = 45;
    let attempts = 0;
    // A response that lands after this attempt is disposed (retry, unmount)
    // must not change the screen.
    let disposed = false;
    let inFlight = false;

    const interval = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      attempts += 1;
      try {
        const res = await api.get<{ data: { status: string } }>(`/orders/${pushPending.orderId}`);
        if (disposed) return;
        const status = res.data.status;
        if (status === 'CANCELLED') {
          // Failed or expired payment: stay here and offer a retry. The cart is
          // still intact because it is only cleared once an order is paid.
          clearInterval(interval);
          setPushFailed(true);
          return;
        }
        if (status !== 'PENDING') {
          // The success page clears the cart. Clearing it here would trip the
          // checkout page's empty-cart redirect to /shop before navigation lands.
          clearInterval(interval);
          router.push(`/orders/${pushPending.orderId}/success`);
          return;
        }
      } catch {
        // keep polling on transient errors
      } finally {
        inFlight = false;
      }

      if (!disposed && attempts >= MAX_ATTEMPTS) {
        clearInterval(interval);
        setPushTimedOut(true);
      }
    }, 4000);

    return () => {
      disposed = true;
      clearInterval(interval);
    };
  }, [pushPending, router]);

  async function handleApplyCoupon() {
    if (!couponInput.trim()) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await api.post<{ data: { valid: boolean; discountAmount?: number; error?: string } }>(
        '/coupons/validate',
        { code: couponInput.trim().toUpperCase(), orderAmount: subtotal },
      );
      if (res.data.valid) {
        setAppliedCoupon({ code: couponInput.trim().toUpperCase(), discountAmount: res.data.discountAmount ?? 0 });
        setCouponInput('');
      } else {
        setCouponError(res.data.error ?? 'Invalid coupon code.');
      }
    } catch (err) {
      // Surface what the server actually said. Swallowing every failure into one
      // generic string is what made a 401 on this endpoint look like a broken
      // coupon rather than a missing @Public() decorator.
      setCouponError(
        err instanceof ApiError ? err.message : 'Failed to validate coupon.',
      );
    } finally {
      setCouponLoading(false);
    }
  }

  const handlePlaceOrder = useCallback(async () => {
    if (isSubmitting || items.length === 0 || cannotPlaceOrder) return;

    setIsSubmitting(true);
    setError(null);

    try {
      // Step 1: Sync localStorage cart to server
      await api.delete('/cart').catch(() => null);
      for (const item of items) {
        await api.post('/cart/items', { productId: item.id, quantity: item.quantity });
      }

      // Step 2: Create order
      const orderRes = await api.post<OrderResponse>('/orders', {
        shippingAddress: {
          street: shippingAddress.street.trim(),
          city: shippingAddress.city.trim(),
          country: shippingAddress.country.trim(),
          state: shippingAddress.state?.trim() || undefined,
          zip: shippingAddress.zip?.trim() || undefined,
          phone: shippingAddress.phone?.trim() || undefined,
        },
        notes: shippingAddress.notes?.trim() || undefined,
        couponCode: appliedCoupon?.code || undefined,
        shippingRegion: shippingRegion || undefined,
        // The server reprices international delivery; this makes it refuse if it differs from what was shown.
        expectedDeliveryTotal: dhl.international ? dhl.quote?.total : undefined,
      });

      const orderId = orderRes.data.id;
      // Lets the success page clear the cart for this order only, once paid.
      rememberCheckoutOrder(orderId);

      // Step 3: Initialize payment
      const paymentBody: Record<string, unknown> = {
        orderId,
        provider: isDusupay(paymentSelection) ? 'DUSUPAY' : 'PESAPAL',
        method: METHOD_TO_API[paymentSelection.method],
      };

      if (isDusupay(paymentSelection)) {
        paymentBody.providerCode = paymentSelection.providerCode;
        paymentBody.msisdn = paymentSelection.msisdn;
      }

      const paymentRes = await api.post<PaymentInitResponse>('/payments/initialize', paymentBody);

      // The cart is NOT cleared here. /payments/initialize only *starts* a
      // payment — the redirect below has not happened yet and the mobile-money
      // prompt has not been answered. Clearing now meant an abandoned or
      // declined payment destroyed the cart with no way back: it lives only in
      // localStorage (cart.tsx), so there is nothing to restore it from.
      // The success page clears it once the order is actually paid.

      // Step 4: Redirect or show push-pending state
      if (paymentRes.data.requiresRedirect && paymentRes.data.checkoutUrl) {
        window.location.href = paymentRes.data.checkoutUrl;
      } else if (isDusupay(paymentSelection)) {
        // DusuPay mobile money STK push — prompt sent to phone
        setPushPending({ orderId, phone: paymentSelection.msisdn ?? '' });
      } else {
        throw new Error('Pesapal did not return a checkout URL');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && dhl.international) {
        // The price moved: fetch the new quote so the totals on screen are current.
        queryClient.invalidateQueries({ queryKey: ['shipping', 'international-quote'] });
      }
      if (err instanceof ApiError) {
        const details = err.body.error?.details?.[0]?.message;
        setError(details ?? err.body.error?.message ?? 'Something went wrong. Please try again.');
      } else {
        setError('Something went wrong. Please try again.');
      }
      setIsSubmitting(false);
    }
  }, [
    isSubmitting,
    items,
    shippingAddress,
    shippingRegion,
    paymentSelection,
    appliedCoupon,
    cannotPlaceOrder,
    dhl.international,
    dhl.quote?.total,
    queryClient,
  ]);

  // ---------------------------------------------------------------------------
  // Push-pending screen
  // ---------------------------------------------------------------------------

  if (pushPending && pushFailed) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-error/10">
          <X className="h-8 w-8 text-error" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold text-text-primary">
            Payment not completed
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            The payment request was declined, expired, or could not be completed by your mobile
            money provider, so this order was cancelled. Your items are still in your cart.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => {
              setPushPending(null);
              setPushFailed(false);
              setPushTimedOut(false);
              setIsSubmitting(false);
            }}
            className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-bg-primary"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={onEditPayment}
            className="rounded-xl border border-border-dark px-5 py-3 text-sm font-medium text-text-primary"
          >
            Use a different number or method
          </button>
        </div>
      </div>
    );
  }

  // Waited long enough without a confirmation. Payment may still land — the
  // server reconciles independently — so point the user at their order rather
  // than implying it failed.
  if (pushPending && pushTimedOut) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gold/10">
          <Phone className="h-8 w-8 text-gold" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold text-text-primary">
            Still waiting for confirmation
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            We haven&apos;t heard back from your mobile money provider yet. If you
            approved the request, the payment can still come through — check your
            order for the latest status.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => router.push(`/orders/${pushPending.orderId}`)}
            className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-bg-primary"
          >
            View my order
          </button>
          <button
            type="button"
            onClick={() => {
              setPushTimedOut(false);
              setPushPending({ ...pushPending });
            }}
            className="rounded-xl border border-border-dark px-5 py-3 text-sm font-medium text-text-primary"
          >
            Keep checking
          </button>
        </div>
      </div>
    );
  }

  if (pushPending) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gold/10">
          <Phone className="h-8 w-8 text-gold" />
        </div>
        <div>
          <h2 className="font-heading text-lg font-bold text-text-primary">
            Check Your Phone
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            A payment request has been sent to{' '}
            <span className="font-semibold text-text-primary">
              {pushPending.phone || 'your mobile number'}
            </span>.
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            Enter your PIN to complete the payment. Your order will be confirmed automatically.
          </p>
        </div>

        <div className="rounded-xl border border-border-dark bg-bg-elevated p-4">
          <div className="flex items-center gap-2 text-xs text-text-tertiary">
            <div className="h-2 w-2 animate-pulse rounded-full bg-gold" />
            Waiting for payment confirmation…
          </div>
        </div>

        <button
          onClick={() => router.push(`/orders`)}
          className="inline-flex items-center gap-2 rounded-xl border border-border-dark px-6 py-3 text-sm font-medium text-text-secondary transition-colors hover:border-border-dark-hover hover:text-text-primary"
        >
          View My Orders
        </button>

        <p className="text-xs text-text-tertiary">
          Once you confirm on your phone, your order status will update automatically.
        </p>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Review screen
  // ---------------------------------------------------------------------------

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-gold">
        <ShieldCheck className="h-5 w-5" />
        <h2 className="font-heading text-lg font-bold text-text-primary">Review Order</h2>
      </div>

      {/* Shipping summary */}
      <div className="rounded-xl border border-border-dark bg-bg-elevated p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-secondary">Shipping Address</h3>
          <button
            onClick={onEditShipping}
            className="flex items-center gap-1 text-xs font-medium text-gold transition-colors hover:text-gold-light"
          >
            <Edit2 className="h-3 w-3" />
            Edit
          </button>
        </div>
        <p className="mt-2 text-sm text-text-primary">{formatAddress(shippingAddress)}</p>
        {shippingAddress.phone && (
          <p className="mt-1 text-xs text-text-tertiary">{shippingAddress.phone}</p>
        )}
        {shippingAddress.notes && (
          <p className="mt-1 text-xs italic text-text-tertiary">
            &ldquo;{shippingAddress.notes}&rdquo;
          </p>
        )}
      </div>

      {/* Payment summary */}
      <div className="rounded-xl border border-border-dark bg-bg-elevated p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-secondary">Payment Method</h3>
          <button
            onClick={onEditPayment}
            className="flex items-center gap-1 text-xs font-medium text-gold transition-colors hover:text-gold-light"
          >
            <Edit2 className="h-3 w-3" />
            Edit
          </button>
        </div>
        <p className="mt-2 text-sm text-text-primary">
          {METHOD_LABELS[paymentSelection.method] ?? paymentSelection.method}
          {isDusupay(paymentSelection) && paymentSelection.providerCode ? (
            <span className="ml-1 text-text-tertiary">
              — {PROVIDER_LABELS[paymentSelection.providerCode] ?? paymentSelection.providerCode}
            </span>
          ) : (
            <span className="ml-1 text-text-tertiary">— Pesapal</span>
          )}
        </p>
        {isDusupay(paymentSelection) && paymentSelection.msisdn && (
          <p className="mt-1 text-xs text-text-tertiary">{paymentSelection.msisdn}</p>
        )}
      </div>

      {/* Items */}
      <div className="rounded-xl border border-border-dark bg-bg-elevated p-4">
        <h3 className="text-sm font-semibold text-text-secondary">
          Items ({items.length})
        </h3>
        <div className="mt-3 divide-y divide-border-dark">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.imageUrl}
                alt={item.name}
                className="h-12 w-12 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-text-primary line-clamp-1">{item.name}</p>
                <p className="text-xs text-text-tertiary">Qty: {item.quantity}</p>
              </div>
              <p className="shrink-0 text-sm font-semibold text-text-primary">
                {formatPrice(item.price * item.quantity)}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 border-t border-border-dark pt-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm text-text-secondary">Subtotal</span>
            <span className="text-sm text-text-primary">{formatPrice(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-sm text-text-secondary">
              <Truck className="h-3.5 w-3.5" />
              {dhl.international
                ? 'DHL Express delivery'
                : `Shipping${shippingData?.zone ? ` (${shippingData.zone.name})` : ''}`}
            </span>
            <span className="text-sm text-text-primary">
              {dhl.international
                ? dhl.quote
                  ? formatPrice(shippingCost)
                  : dhl.isLoading
                    ? 'Calculating…'
                    : 'Unavailable'
                : shippingCost > 0
                  ? formatPrice(shippingCost)
                  : 'Free'}
            </span>
          </div>
          {dhl.international && dhl.quote && (
            <div className="flex items-start justify-between gap-4">
              <span className="text-sm text-text-secondary">Import duties and taxes</span>
              <span className="text-right text-sm text-text-primary">
                {dhl.quote.duties?.mode === 'DDP'
                  ? formatPrice(dutiesCharged)
                  : dhl.quote.duties
                    ? `About ${formatPrice(dhl.quote.duties.amount)}, paid to DHL on delivery`
                    : 'May be charged by DHL on delivery'}
              </span>
            </div>
          )}
          {dhl.international && dhl.quote && estimatedDeliveryLabel(dhl.quote.estimatedDelivery) && (
            <p className="text-xs text-text-tertiary">
              Arrives around {estimatedDeliveryLabel(dhl.quote.estimatedDelivery)}
            </p>
          )}
          {appliedCoupon && (
            <div className="flex items-center justify-between text-emerald-400">
              <span className="flex items-center gap-1 text-sm">
                <Tag className="h-3.5 w-3.5" />
                Coupon ({appliedCoupon.code})
              </span>
              <span className="text-sm font-medium">−{formatPrice(appliedCoupon.discountAmount)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-border-dark pt-2">
            <span className="text-sm font-semibold text-text-primary">Total</span>
            <span className="font-heading font-bold text-gold">
              {formatPrice(Math.max(0, subtotal + shippingCost + dutiesCharged - (appliedCoupon?.discountAmount ?? 0)))}
            </span>
          </div>
        </div>

        {/* Coupon input */}
        <div className="mt-3">
          {appliedCoupon ? (
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
              <div className="flex items-center gap-2 text-sm text-emerald-400">
                <Tag className="h-3.5 w-3.5" />
                <span className="font-mono font-medium">{appliedCoupon.code}</span>
                <span className="text-xs">applied</span>
              </div>
              <button
                onClick={() => setAppliedCoupon(null)}
                className="text-emerald-400/60 hover:text-emerald-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponError(null); }}
                placeholder="Coupon code"
                className="flex-1 rounded-lg border border-border-dark bg-bg-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-gold focus:outline-none font-mono"
                onKeyDown={(e) => e.key === 'Enter' && handleApplyCoupon()}
              />
              <button
                onClick={handleApplyCoupon}
                disabled={couponLoading || !couponInput.trim()}
                className="flex items-center gap-1.5 rounded-lg border border-border-dark px-3 py-2 text-xs font-medium text-text-secondary hover:border-gold/40 hover:text-text-primary disabled:opacity-40 transition-colors"
              >
                {couponLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Apply'}
              </button>
            </div>
          )}
          {couponError && <p className="mt-1 text-xs text-red-400">{couponError}</p>}
        </div>
      </div>

      {/* Payment note */}
      {isDusupay(paymentSelection) ? (
        <div className="flex items-start gap-3 rounded-xl border border-gold/20 bg-gold/5 p-3">
          <Phone className="h-4 w-4 shrink-0 text-gold mt-0.5" />
          <p className="text-xs text-text-secondary">
            After placing your order, you will receive a payment prompt on{' '}
            <span className="font-semibold">{paymentSelection.msisdn}</span>.
            Enter your PIN to complete the payment.
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-xl border border-gold/20 bg-gold/5 p-3">
          <CreditCard className="h-4 w-4 shrink-0 text-gold mt-0.5" />
          <p className="text-xs text-text-secondary">
            After placing your order, you will be taken to Pesapal&rsquo;s secure page to
            {paymentSelection.method === 'mobile_money'
              ? ' pay with MTN or Airtel.'
              : ' pay by card.'}
          </p>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-error/30 bg-error/10 p-3">
          <p className="text-sm text-error">{error}</p>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={onEditPayment}
          disabled={isSubmitting}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border-dark px-6 text-sm font-medium text-text-secondary transition-colors hover:border-border-dark-hover hover:text-text-primary disabled:opacity-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <button
          onClick={handlePlaceOrder}
          disabled={isSubmitting || cannotPlaceOrder}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-bg-primary transition-colors hover:bg-gold-light active:scale-[0.98] disabled:opacity-70"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Processing…
            </>
          ) : (
            <>
              <CheckCircle className="h-4 w-4" />
              Place Order & Pay
            </>
          )}
        </button>
      </div>
    </div>
  );
}
