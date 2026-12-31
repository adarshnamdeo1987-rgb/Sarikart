export interface CouponTier {
  code: 'SARIKA200' | 'SARIKA500';
  minPurchaseInr: number;
  discountInr: number;
  title: string;
  subtitle: string;
}

export const COUPON_TIERS: readonly CouponTier[] = [
  {
    code: 'SARIKA200',
    minPurchaseInr: 1500,
    discountInr: 200,
    title: '₹200 OFF on ₹1,500+',
    subtitle: 'Purchase order of ₹1,500 or more',
  },
  {
    code: 'SARIKA500',
    minPurchaseInr: 3000,
    discountInr: 500,
    title: '₹500 OFF on ₹3,000+',
    subtitle: 'Purchase order of ₹3,000 and above',
  },
] as const;

export function normalizeCouponCode(raw?: string | null): 'SARIKA200' | 'SARIKA500' | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned) return null;
  if (
    cleaned === 'SARIKA200' ||
    cleaned === '200' ||
    cleaned === 'RS200' ||
    cleaned === 'SAVE200' ||
    cleaned === 'FLAT200' ||
    cleaned === 'ORDER200'
  ) {
    return 'SARIKA200';
  }
  if (
    cleaned === 'SARIKA500' ||
    cleaned === '500' ||
    cleaned === 'RS500' ||
    cleaned === 'SAVE500' ||
    cleaned === 'FLAT500' ||
    cleaned === 'ORDER500'
  ) {
    return 'SARIKA500';
  }
  return null;
}

export function getBestEligibleCoupon(subtotalInr: number): CouponTier | null {
  if (subtotalInr >= 3000) return COUPON_TIERS[1];
  if (subtotalInr >= 1500) return COUPON_TIERS[0];
  return null;
}

export interface ResolvedCoupon {
  appliedCode: 'SARIKA200' | 'SARIKA500' | null;
  discountInr: number;
  eligible: boolean;
  message: string | null;
  upgradeHint: string | null;
}

export function resolveCouponApplication(
  subtotalInr: number,
  rawCouponInput?: string | null
): ResolvedCoupon {
  const trimmed = (rawCouponInput || '').trim();
  if (!trimmed) {
    return {
      appliedCode: null,
      discountInr: 0,
      eligible: true,
      message: null,
      upgradeHint: null,
    };
  }

  const normalized = normalizeCouponCode(trimmed);
  if (!normalized) {
    return {
      appliedCode: null,
      discountInr: 0,
      eligible: false,
      message: 'Unknown coupon code. Use SARIKA200 (₹200 off ₹1,500+) or SARIKA500 (₹500 off ₹3,000+).',
      upgradeHint: null,
    };
  }

  if (normalized === 'SARIKA500') {
    if (subtotalInr >= 3000) {
      return {
        appliedCode: 'SARIKA500',
        discountInr: 500,
        eligible: true,
        message: 'Coupon SARIKA500 applied — ₹500 OFF unlocked!',
        upgradeHint: null,
      };
    }
    const need = Math.max(1, 3000 - subtotalInr);
    return {
      appliedCode: 'SARIKA500',
      discountInr: 0,
      eligible: false,
      message: `Add ₹${need.toLocaleString('en-IN')} more to unlock ₹500 OFF (SARIKA500).`,
      upgradeHint:
        subtotalInr >= 1500
          ? 'Your order qualifies for SARIKA200 (₹200 OFF) right now.'
          : null,
    };
  }

  // SARIKA200
  if (subtotalInr >= 1500) {
    return {
      appliedCode: 'SARIKA200',
      discountInr: 200,
      eligible: true,
      message: 'Coupon SARIKA200 applied — ₹200 OFF!',
      upgradeHint:
        subtotalInr >= 3000
          ? 'Your order is ₹3,000+ — switch to SARIKA500 for ₹500 OFF!'
          : null,
    };
  }

  const need = Math.max(1, 1500 - subtotalInr);
  return {
    appliedCode: 'SARIKA200',
    discountInr: 0,
    eligible: false,
    message: `Add ₹${need.toLocaleString('en-IN')} more to unlock ₹200 OFF (SARIKA200).`,
    upgradeHint: null,
  };
}
