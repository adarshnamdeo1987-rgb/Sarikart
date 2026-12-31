import { auth } from '../lib/firebase';
import type { Order, OrderPrivateContact, PaymentMethod, StoreSettings } from '../types';
import { downloadPdfBlob, generateInvoicePdf } from './pdfInvoice';

export const DEFAULT_GST_PREF_KEY = 'sarika_gst_enabled_v1';
export const GST_RATE = 0.05;

export function readDefaultGstEnabled(): boolean {
  try {
    const val = localStorage.getItem(DEFAULT_GST_PREF_KEY);
    if (val === 'false') return false;
  } catch {
    // ignore storage read errors
  }
  return true;
}

export function saveDefaultGstEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(DEFAULT_GST_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage write errors
  }
}

export function computeOrderTotalsWithGst(
  order: Pick<Order, 'subtotalInr' | 'discountInr' | 'shippingInr'>,
  enableGst: boolean
): { gstInr: number; totalInr: number } {
  const safeDiscount = Math.max(0, Math.min(order.subtotalInr, order.discountInr || 0));
  const taxableSubtotal = Math.max(0, order.subtotalInr - safeDiscount);
  const gstInr = enableGst ? Math.round(taxableSubtotal * GST_RATE) : 0;
  const totalInr = taxableSubtotal + gstInr + order.shippingInr;
  return { gstInr, totalInr };
}

export function formatPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'UPI_QR':
      return 'UPI QR Code';
    case 'QR_SCAN':
      return 'QR Scan Payment';
    case 'CASH':
      return 'Cash Payment';
    case 'CARD':
      return 'Card / Bank Transfer';
    case 'COD':
      return 'Cash on Delivery';
    default:
      return method;
  }
}

export function isValidIndianMobile(rawPhone?: string | null): boolean {
  const digits = (rawPhone || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function normalizeIndianPhoneForWhatsApp(
  rawPhone?: string | null,
  fallback?: string
): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) {
    return (fallback || '917028984796').replace(/\D/g, '');
  }
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read generated PDF data.'));
    reader.readAsDataURL(blob);
  });
}

async function publishSharedInvoicePdf(
  blob: Blob,
  fileName: string
): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    const token = await user.getIdToken();
    const pdfBase64 = await blobToBase64(blob);
    const res = await fetch('/api/invoices/share', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ pdfBase64, fileName }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { pdfPath?: string };
    if (!data.pdfPath || typeof window === 'undefined') return null;
    return `${window.location.origin}${data.pdfPath}`;
  } catch {
    return null;
  }
}

function buildDirectMobileMessage(
  order: Order,
  storeSettings: StoreSettings,
  fileName: string,
  pdfUrl?: string | null
): string {
  const storeName = storeSettings.storeName || 'SARI-KA';
  const amountText = `₹${order.totalInr.toLocaleString('en-IN')}`;
  if (pdfUrl) {
    return [
      `Namaste ${order.customerName},`,
      `Your ${storeName} Invoice PDF (${order.invoiceNumber}) is ready.`,
      `Amount: ${amountText} (${order.paymentStatus})`,
      `Download PDF Invoice: ${pdfUrl}`,
    ].join('\n');
  }
  return `Namaste ${order.customerName}, please find your invoice PDF (${fileName}) from ${storeName} · Invoice ${order.invoiceNumber} · Total ${amountText} (${order.paymentStatus}).`;
}

export function getWhatsAppPdfAttachmentChatUrl(
  order: Order,
  storeSettings: StoreSettings,
  customerPhone?: string | null,
  contact?: OrderPrivateContact | null,
  fileName?: string,
  pdfUrl?: string | null
): string {
  const targetPhone = normalizeIndianPhoneForWhatsApp(
    customerPhone || contact?.phone,
    storeSettings.whatsappNumber || storeSettings.phone
  );
  const pdfName =
    fileName ||
    `${(storeSettings.storeName || 'SARIKA').replace(/[^a-zA-Z0-9_-]/g, '')}-Invoice-${order.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`;
  const briefCaption = buildDirectMobileMessage(order, storeSettings, pdfName, pdfUrl);
  return `https://wa.me/${targetPhone}?text=${encodeURIComponent(briefCaption)}`;
}

function openExternalLinkViaAnchor(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export interface WhatsAppPdfSendResult {
  mode: 'shared_pdf' | 'downloaded_and_opened' | 'cancelled';
  fileName: string;
  targetPhone: string;
  waChatUrl: string;
  smsUrl: string;
  pdfUrl: string | null;
}

export async function sendInvoicePdfOnWhatsApp(
  order: Order,
  storeSettings: StoreSettings,
  customerPhone?: string | null,
  contact?: OrderPrivateContact | null,
  options?: { preferShareSheet?: boolean }
): Promise<WhatsAppPdfSendResult> {
  const rawCustomerNumber = (customerPhone || contact?.phone || '').trim();
  if (!isValidIndianMobile(rawCustomerNumber)) {
    throw new Error('Please enter a valid 10-digit customer mobile number first.');
  }

  const { blob, file, fileName } = await generateInvoicePdf(order, storeSettings, contact);
  const targetPhone = normalizeIndianPhoneForWhatsApp(rawCustomerNumber);
  const pdfUrl = await publishSharedInvoicePdf(blob, fileName);
  const message = buildDirectMobileMessage(order, storeSettings, fileName, pdfUrl);
  const waChatUrl = `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
  const smsUrl = `sms:+${targetPhone}?body=${encodeURIComponent(message)}`;

  // Optional native OS file share sheet (when user explicitly clicks "Share PDF File")
  if (
    options?.preferShareSheet &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: `${storeSettings.storeName || 'SARI-KA'} Invoice ${order.invoiceNumber}`,
        text: message,
      });
      return { mode: 'shared_pdf', fileName, targetPhone, waChatUrl, smsUrl, pdfUrl };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { mode: 'cancelled', fileName, targetPhone, waChatUrl, smsUrl, pdfUrl };
      }
    }
  }

  // Always download PDF locally and open the exact customer mobile WhatsApp chat
  // with the direct clickable PDF download URL included in the message.
  downloadPdfBlob(blob, fileName);
  openExternalLinkViaAnchor(waChatUrl);
  return { mode: 'downloaded_and_opened', fileName, targetPhone, waChatUrl, smsUrl, pdfUrl };
}
