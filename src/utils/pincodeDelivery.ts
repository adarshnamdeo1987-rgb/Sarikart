import type { PincodeDeliveryRule } from '../types';

export const DEFAULT_PINCODE_RULES: Array<Omit<PincodeDeliveryRule, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'pin_485001_satna_city',
    pincodePrefix: '485001',
    zoneName: 'Satna City (Jaystambh Chowk)',
    deliveryType: 'SATNA_LOCAL',
    courierName: 'SARI-KA Satna Express Rider',
    chargeInr: 0,
    freeAboveInr: 0,
    etaLabel: 'Same Day (45–90 mins)',
    etaMinutes: 60,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_485_satna_district',
    pincodePrefix: '485',
    zoneName: 'Satna District & Maihar',
    deliveryType: 'SATNA_LOCAL',
    courierName: 'SARI-KA Local / Regional Van',
    chargeInr: 50,
    freeAboveInr: 5000,
    etaLabel: 'Next Day (1 Day)',
    etaMinutes: 1440,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_486_rewa_sidhi',
    pincodePrefix: '486',
    zoneName: 'Rewa / Sidhi / Vindhya',
    deliveryType: 'COURIER',
    courierName: 'DTDC Courier',
    chargeInr: 80,
    freeAboveInr: 8000,
    etaLabel: '1–2 Business Days',
    etaMinutes: 2880,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_482_jabalpur',
    pincodePrefix: '482',
    zoneName: 'Jabalpur & Mahakoshal',
    deliveryType: 'COURIER',
    courierName: 'Delhivery Express',
    chargeInr: 90,
    freeAboveInr: 10000,
    etaLabel: '2–3 Business Days',
    etaMinutes: 4320,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_462_bhopal_indore',
    pincodePrefix: '462',
    zoneName: 'Bhopal Metro (M.P.)',
    deliveryType: 'COURIER',
    courierName: 'Delhivery Express',
    chargeInr: 100,
    freeAboveInr: 12000,
    etaLabel: '2–3 Business Days',
    etaMinutes: 4320,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_452_indore',
    pincodePrefix: '452',
    zoneName: 'Indore Metro (M.P.)',
    deliveryType: 'COURIER',
    courierName: 'Delhivery Express',
    chargeInr: 100,
    freeAboveInr: 12000,
    etaLabel: '2–3 Business Days',
    etaMinutes: 4320,
    codAvailable: true,
    serviceable: true,
  },
  {
    id: 'pin_all_india',
    pincodePrefix: '*',
    zoneName: 'Pan-India Insured Courier',
    deliveryType: 'COURIER',
    courierName: 'Delhivery Handloom Air',
    chargeInr: 120,
    freeAboveInr: 15000,
    etaLabel: '4–6 Business Days',
    etaMinutes: 7200,
    codAvailable: false,
    serviceable: true,
  },
];

export interface PincodeLookupResult {
  pincode: string;
  valid: boolean;
  matched: boolean;
  rule: PincodeDeliveryRule;
  shippingInr: number;
  freeApplied: boolean;
  amountLeftForFree: number;
  matchKind: 'EXACT' | 'PREFIX' | 'FALLBACK' | 'DEFAULT';
}

export function extractPincodeFromText(text: string): string {
  const match = /\b([1-9][0-9]{5})\b/.exec(text || '');
  return match ? match[1] : '';
}

export function isValidIndianPincode(raw: string): boolean {
  return /^[1-9][0-9]{5}$/.test((raw || '').trim());
}

export function isValidPincodePrefix(raw: string): boolean {
  const cleaned = (raw || '').trim();
  if (cleaned === '*') return true;
  return /^[1-9][0-9]{0,5}$/.test(cleaned);
}

/**
 * Matches a 6-digit Indian pincode against custom/default delivery rules using
 * longest-prefix specificity: exact 6-digit match > longest prefix > '*' fallback.
 */
export function resolvePincodeDelivery(
  rawPincode: string,
  subtotalInr: number,
  customRules?: PincodeDeliveryRule[]
): PincodeLookupResult {
  const pincode = (rawPincode || '').replace(/\D/g, '').slice(0, 6);
  const rules = customRules && customRules.length > 0 ? customRules : DEFAULT_PINCODE_RULES;

  const fallbackRule =
    rules.find((r) => r.pincodePrefix === '*') ||
    DEFAULT_PINCODE_RULES[DEFAULT_PINCODE_RULES.length - 1];

  let matchedRule: PincodeDeliveryRule | null = null;
  let matchKind: PincodeLookupResult['matchKind'] = 'DEFAULT';

  if (isValidIndianPincode(pincode)) {
    const exact = rules.find((r) => r.pincodePrefix === pincode);
    if (exact) {
      matchedRule = exact;
      matchKind = 'EXACT';
    } else {
      const prefixes = rules
        .filter((r) => r.pincodePrefix !== '*' && pincode.startsWith(r.pincodePrefix))
        .sort((a, b) => b.pincodePrefix.length - a.pincodePrefix.length);
      if (prefixes.length > 0) {
        matchedRule = prefixes[0];
        matchKind = 'PREFIX';
      } else {
        matchedRule = fallbackRule;
        matchKind = 'FALLBACK';
      }
    }
  } else {
    matchedRule = fallbackRule;
  }

  const rule = matchedRule || fallbackRule;
  const freeThreshold = Math.max(0, Number(rule.freeAboveInr) || 0);
  const baseCharge = Math.max(0, Number(rule.chargeInr) || 0);

  let shippingInr = 0;
  let freeApplied = false;
  let amountLeftForFree = 0;

  if (subtotalInr <= 0 || baseCharge === 0) {
    shippingInr = 0;
    freeApplied = baseCharge === 0;
  } else if (freeThreshold > 0 && subtotalInr >= freeThreshold) {
    shippingInr = 0;
    freeApplied = true;
  } else {
    shippingInr = baseCharge;
    if (freeThreshold > 0) {
      amountLeftForFree = Math.max(0, Math.round(freeThreshold - subtotalInr));
    }
  }

  return {
    pincode,
    valid: isValidIndianPincode(pincode),
    matched: matchKind === 'EXACT' || matchKind === 'PREFIX',
    rule,
    shippingInr,
    freeApplied,
    amountLeftForFree,
    matchKind,
  };
}
