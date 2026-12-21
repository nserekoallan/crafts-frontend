'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { useCurrency } from '@/lib/currency';
import { estimatedDeliveryLabel, isUganda, useInternationalQuote } from '@/lib/international-quote';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ShippingAddress {
  street: string;
  city: string;
  country: string;
  state: string;
  zip: string;
  phone: string;
  notes: string;
}

export interface SavedAddressOption {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  region: string;
  isDefault: boolean;
}

interface ShippingStepProps {
  initial: ShippingAddress;
  onContinue: (address: ShippingAddress) => void;
  savedAddresses?: SavedAddressOption[];
}

interface FieldErrors {
  street?: string;
  city?: string;
  country?: string;
  zip?: string;
  phone?: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const AFRICAN_COUNTRIES = [
  'Uganda',
  'Kenya',
  'Tanzania',
  'Rwanda',
  'Ethiopia',
  'Nigeria',
  'Ghana',
  'South Africa',
  'Cameroon',
  'Senegal',
  'DR Congo',
  'Mozambique',
  'Zimbabwe',
  'Zambia',
  'Mali',
  'Ivory Coast',
  'Madagascar',
  'Angola',
  'Morocco',
  'Egypt',
  'Tunisia',
  'Algeria',
  'Botswana',
  'Namibia',
  'Malawi',
] as const;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Matches the API's Ugandan phone rule: +256, 256 or 0, then 9 digits. */
const UGANDAN_PHONE = /^(?:\+?256|0)\d{9}$/;

/**
 * Validates the shipping address form and returns field-level errors.
 */
function validateAddress(address: ShippingAddress): FieldErrors {
  const errors: FieldErrors = {};

  if (!address.street.trim()) {
    errors.street = 'Street address is required';
  }
  if (!address.city.trim()) {
    errors.city = 'City is required';
  }
  if (!address.country.trim()) {
    errors.country = 'Country is required';
  }
  if (isUganda(address.country)) {
    if (!address.phone.trim()) {
      errors.phone = 'Phone number is required. The courier will call this number';
    } else if (!UGANDAN_PHONE.test(address.phone.replace(/[\s-]/g, ''))) {
      errors.phone = 'Enter a valid Ugandan number, e.g. 0772 123456';
    }
  } else {
    // DHL needs both to deliver and to contact the customer.
    if (address.country.trim() && !address.zip.trim()) {
      errors.zip = 'Postal code is required for international delivery';
    }
    if (!address.phone.trim()) {
      errors.phone = 'Phone number is required for international delivery';
    } else if (!/^\+?[\d\s-]{7,15}$/.test(address.phone.trim())) {
      errors.phone = 'Enter a valid phone number';
    }
  }

  return errors;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Shipping address form step in the checkout wizard.
 */
export function ShippingStep({ initial, onContinue, savedAddresses }: ShippingStepProps) {
  const [form, setForm] = useState<ShippingAddress>(initial);
  const [selectedSavedId, setSelectedSavedId] = useState<string | 'new' | null>(
    savedAddresses && savedAddresses.length > 0
      ? (savedAddresses.find((a) => a.isDefault)?.id ?? savedAddresses[0].id)
      : null,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const { formatPrice } = useCurrency();
  const dhl = useInternationalQuote(form);
  const dhlBlocking = dhl.international && (dhl.isLoading || !dhl.quote);

  const updateField = useCallback(
    (field: keyof ShippingAddress, value: string) => {
      setForm((prev) => ({ ...prev, [field]: value }));
      if (errors[field as keyof FieldErrors]) {
        setErrors((prev) => ({ ...prev, [field]: undefined }));
      }
    },
    [errors],
  );

  const handleBlur = useCallback(
    (field: keyof ShippingAddress) => {
      setTouched((prev) => ({ ...prev, [field]: true }));
      const fieldErrors = validateAddress(form);
      if (fieldErrors[field as keyof FieldErrors]) {
        setErrors((prev) => ({
          ...prev,
          [field]: fieldErrors[field as keyof FieldErrors],
        }));
      }
    },
    [form],
  );

  const handleSubmit = useCallback(() => {
    const fieldErrors = validateAddress(form);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      setTouched({ street: true, city: true, country: true, zip: true, phone: true });
      return;
    }
    onContinue(form);
  }, [form, onContinue]);

  const inputClasses =
    'h-12 w-full rounded-xl border bg-bg-surface px-4 text-sm text-text-primary placeholder:text-text-tertiary outline-none transition-colors focus:border-gold focus:ring-1 focus:ring-gold/30';

  const errorBorder = 'border-error/60';
  const normalBorder = 'border-border-dark';

  function applySavedAddress(savedId: string) {
    const addr = savedAddresses?.find((a) => a.id === savedId);
    if (!addr) return;
    setForm({
      street: addr.addressLine1 + (addr.addressLine2 ? `, ${addr.addressLine2}` : ''),
      city: addr.city,
      country: 'Uganda',
      state: addr.region,
      zip: '',
      phone: addr.phone,
      notes: '',
    });
  }

  function handleSavedSelect(value: string) {
    setSelectedSavedId(value);
    if (value !== 'new') {
      applySavedAddress(value);
    } else {
      setForm(initial);
    }
  }

  const hasSaved = savedAddresses && savedAddresses.length > 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-gold">
        <MapPin className="h-5 w-5" />
        <h2 className="font-heading text-lg font-bold text-text-primary">
          Shipping Address
        </h2>
      </div>

      {/* Saved address selector — only shown when authenticated with saved addresses */}
      {hasSaved && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-text-secondary">Saved Addresses</p>
          <div className="space-y-2">
            {savedAddresses!.map((addr) => (
              <label
                key={addr.id}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                  selectedSavedId === addr.id
                    ? 'border-gold/40 bg-gold/5'
                    : 'border-border-dark hover:border-border-dark/70'
                }`}
              >
                <input
                  type="radio"
                  name="savedAddress"
                  value={addr.id}
                  checked={selectedSavedId === addr.id}
                  onChange={() => handleSavedSelect(addr.id)}
                  className="mt-0.5 accent-gold"
                />
                <div className="text-sm">
                  <p className="font-semibold text-text-primary">
                    {addr.label}
                    {addr.isDefault && (
                      <span className="ml-2 rounded-full bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold">
                        Default
                      </span>
                    )}
                  </p>
                  <p className="text-text-secondary">{addr.fullName} · {addr.phone}</p>
                  <p className="text-text-tertiary">
                    {addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ''}, {addr.city}, {addr.region}
                  </p>
                </div>
              </label>
            ))}
            <label
              className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors ${
                selectedSavedId === 'new'
                  ? 'border-gold/40 bg-gold/5'
                  : 'border-border-dark hover:border-border-dark/70'
              }`}
            >
              <input
                type="radio"
                name="savedAddress"
                value="new"
                checked={selectedSavedId === 'new'}
                onChange={() => handleSavedSelect('new')}
                className="accent-gold"
              />
              <span className="text-sm font-medium text-text-secondary">Use a new address</span>
            </label>
          </div>
        </div>
      )}

      {/* Street */}
      <div>
        <label
          htmlFor="street"
          className="mb-1.5 block text-sm font-medium text-text-secondary"
        >
          Street Address <span className="text-error">*</span>
        </label>
        <input
          id="street"
          type="text"
          placeholder="123 Market Street"
          value={form.street}
          onChange={(e) => updateField('street', e.target.value)}
          onBlur={() => handleBlur('street')}
          className={`${inputClasses} ${touched.street && errors.street ? errorBorder : normalBorder}`}
        />
        {touched.street && errors.street && (
          <p className="mt-1 text-xs text-error">{errors.street}</p>
        )}
      </div>

      {/* City + Country */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="city"
            className="mb-1.5 block text-sm font-medium text-text-secondary"
          >
            City <span className="text-error">*</span>
          </label>
          <input
            id="city"
            type="text"
            placeholder="Kampala"
            value={form.city}
            onChange={(e) => updateField('city', e.target.value)}
            onBlur={() => handleBlur('city')}
            className={`${inputClasses} ${touched.city && errors.city ? errorBorder : normalBorder}`}
          />
          {touched.city && errors.city && (
            <p className="mt-1 text-xs text-error">{errors.city}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="country"
            className="mb-1.5 block text-sm font-medium text-text-secondary"
          >
            Country <span className="text-error">*</span>
          </label>
          <select
            id="country"
            value={form.country}
            onChange={(e) => updateField('country', e.target.value)}
            onBlur={() => handleBlur('country')}
            className={`${inputClasses} ${touched.country && errors.country ? errorBorder : normalBorder}`}
          >
            {AFRICAN_COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {touched.country && errors.country && (
            <p className="mt-1 text-xs text-error">{errors.country}</p>
          )}
        </div>
      </div>

      {/* State + Zip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="state"
            className="mb-1.5 block text-sm font-medium text-text-secondary"
          >
            State / Region
          </label>
          <input
            id="state"
            type="text"
            placeholder="Central"
            value={form.state}
            onChange={(e) => updateField('state', e.target.value)}
            className={`${inputClasses} ${normalBorder}`}
          />
        </div>

        <div>
          <label
            htmlFor="zip"
            className="mb-1.5 block text-sm font-medium text-text-secondary"
          >
            ZIP / Postal Code
            {!isUganda(form.country) && <span className="text-error"> *</span>}
          </label>
          <input
            id="zip"
            type="text"
            placeholder="00100"
            value={form.zip}
            onChange={(e) => updateField('zip', e.target.value)}
            onBlur={() => handleBlur('zip')}
            className={`${inputClasses} ${touched.zip && errors.zip ? errorBorder : normalBorder}`}
          />
          {!isUganda(form.country) && !(touched.zip && errors.zip) && (
            <p className="mt-1 text-xs text-text-tertiary">DHL uses this to deliver and contact you</p>
          )}
          {touched.zip && errors.zip && <p className="mt-1 text-xs text-error">{errors.zip}</p>}
        </div>
      </div>

      {/* Phone */}
      <div>
        <label
          htmlFor="phone"
          className="mb-1.5 block text-sm font-medium text-text-secondary"
        >
          Phone Number
          <span className="text-error"> *</span>
        </label>
        <input
          id="phone"
          type="tel"
          placeholder="+256 700 123456"
          value={form.phone}
          onChange={(e) => updateField('phone', e.target.value)}
          onBlur={() => handleBlur('phone')}
          className={`${inputClasses} ${touched.phone && errors.phone ? errorBorder : normalBorder}`}
        />
        {!(touched.phone && errors.phone) && (
          <p className="mt-1 text-xs text-text-tertiary">
            {isUganda(form.country)
              ? 'The courier will call this number'
              : 'DHL uses this to deliver and contact you'}
          </p>
        )}
        {touched.phone && errors.phone && (
          <p className="mt-1 text-xs text-error">{errors.phone}</p>
        )}
      </div>

      {/* Notes */}
      <div>
        <label
          htmlFor="notes"
          className="mb-1.5 block text-sm font-medium text-text-secondary"
        >
          Delivery Notes
        </label>
        <textarea
          id="notes"
          rows={3}
          placeholder="Any special instructions for delivery..."
          value={form.notes}
          onChange={(e) => updateField('notes', e.target.value)}
          className={`${inputClasses} ${normalBorder} h-auto py-3`}
        />
      </div>

      {dhl.international && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border-dark bg-bg-elevated p-4 text-sm"
        >
          {!form.city.trim() || !form.zip.trim() ? (
            <p className="text-text-tertiary">
              Enter your city and postal code to see DHL delivery and import duties.
            </p>
          ) : dhl.isLoading ? (
            <p className="text-text-secondary">Calculating DHL delivery…</p>
          ) : dhl.blockedItems ? (
            <div className="text-error">
              <p className="font-medium">These items can&apos;t ship outside Uganda yet:</p>
              <p className="mt-1">{dhl.blockedItems}</p>
              <Link href="/cart" className="mt-2 inline-block font-medium underline underline-offset-2">
                Back to your cart
              </Link>
            </div>
          ) : dhl.error ? (
            <p className="text-error">{dhl.error}</p>
          ) : dhl.quote ? (
            <div className="space-y-1">
              <p className="font-semibold text-text-primary">
                DHL Express delivery: {formatPrice(dhl.quote.shipping)}
                {estimatedDeliveryLabel(dhl.quote.estimatedDelivery) &&
                  ` · arrives around ${estimatedDeliveryLabel(dhl.quote.estimatedDelivery)}`}
              </p>
              {dhl.quote.duties?.mode === 'DDP' && (
                <p className="text-text-secondary">
                  Includes import duties and taxes (about {formatPrice(dhl.quote.duties.amount)})
                </p>
              )}
              {dhl.quote.duties?.mode === 'DAP' && (
                <p className="text-text-secondary">
                  Import duties and taxes of about {formatPrice(dhl.quote.duties.amount)} may be
                  charged by DHL on delivery
                </p>
              )}
              {!dhl.quote.duties && (
                <p className="text-text-secondary">
                  Import duties and taxes may be charged by DHL on delivery.
                </p>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Continue */}
      <button
        onClick={handleSubmit}
        disabled={dhlBlocking}
        className="flex h-12 w-full items-center justify-center rounded-xl bg-gold text-sm font-bold text-bg-primary transition-colors hover:bg-gold-light active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      >
        Continue to Payment
      </button>
    </div>
  );
}
