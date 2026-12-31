import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileDown,
  MessageCircle,
  Printer,
  QrCode,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Order, OrderPrivateContact, StoreSettings } from '../types';
import { downloadPdfBlob, generateInvoicePdf } from '../utils/pdfInvoice';
import {
  formatPaymentMethodLabel,
  isValidIndianMobile,
  sendInvoicePdfOnWhatsApp,
  type WhatsAppPdfSendResult,
} from '../utils/whatsappInvoice';

interface InvoiceModalProps {
  order: Order;
  contact?: OrderPrivateContact | null;
  storeSettings: StoreSettings;
  onClose: () => void;
  onConfirmPayment?: (utrRef?: string) => Promise<void>;
  onToggleGst?: (enableGst: boolean) => Promise<void>;
  onSaveCustomerPhone?: (nextPhone: string) => Promise<void>;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  order,
  contact,
  storeSettings,
  onClose,
  onConfirmPayment,
  onToggleGst,
  onSaveCustomerPhone,
}) => {
  const [utrInput, setUtrInput] = useState(order.utrRef || '');
  const [customerMobile, setCustomerMobile] = useState(contact?.phone || '');
  const [confirming, setConfirming] = useState(false);
  const [gstUpdating, setGstUpdating] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppPdfSendResult | null>(null);
  const [copiedPdfUrl, setCopiedPdfUrl] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (contact?.phone) {
      setCustomerMobile(contact.phone);
    }
  }, [contact?.phone]);

  const hasGst = order.gstInr > 0;

  const upiUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: storeSettings.upiId || '7028984796@upi',
      pn: storeSettings.storeName || 'SARI-KA',
      am: String(order.totalInr),
      cu: 'INR',
      tn: `Invoice ${order.invoiceNumber}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [storeSettings.upiId, storeSettings.storeName, order.totalInr, order.invoiceNumber]);

  const handleConfirm = async () => {
    if (!onConfirmPayment) return;
    setConfirming(true);
    setActionError(null);
    try {
      await onConfirmPayment(utrInput.trim() || undefined);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setConfirming(false);
    }
  };

  const handleToggleGst = async () => {
    if (!onToggleGst) return;
    setGstUpdating(true);
    setActionError(null);
    setWaResult(null);
    try {
      await onToggleGst(!hasGst);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update GST.');
    } finally {
      setGstUpdating(false);
    }
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    setActionError(null);
    try {
      const { blob, fileName } = await generateInvoicePdf(order, storeSettings, contact);
      downloadPdfBlob(blob, fileName);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate PDF invoice.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleSendDirectToMobile = async (preferShareSheet = false) => {
    const cleanedMobile = customerMobile.trim();
    if (!isValidIndianMobile(cleanedMobile)) {
      setActionError('Please enter a valid 10-digit customer mobile number.');
      return;
    }

    setPdfBusy(true);
    setActionError(null);
    try {
      if (onSaveCustomerPhone && cleanedMobile !== (contact?.phone || '').trim()) {
        await onSaveCustomerPhone(cleanedMobile);
      }
      const effectiveContact: OrderPrivateContact | null = contact
        ? { ...contact, phone: cleanedMobile }
        : {
            userId: order.userId,
            phone: cleanedMobile,
            shippingAddress: 'Store Billing / Satna (M.P.)',
          };
      const res = await sendInvoicePdfOnWhatsApp(
        order,
        storeSettings,
        cleanedMobile,
        effectiveContact,
        { preferShareSheet }
      );
      if (res.mode !== 'cancelled') {
        setWaResult(res);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send PDF to customer mobile.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleCopyPdfLink = async () => {
    if (!waResult?.pdfUrl) return;
    try {
      await navigator.clipboard.writeText(waResult.pdfUrl);
      setCopiedPdfUrl(true);
      window.setTimeout(() => setCopiedPdfUrl(false), 2000);
    } catch {
      setActionError(`Copy PDF link manually: ${waResult.pdfUrl}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-[#E5E0D8] p-6 sm:p-8 my-8">
        <div className="flex flex-col gap-4 border-b border-[#E5E0D8] pb-5 mb-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <img
                src={storeSettings.logoUrl || '/app-logo.png'}
                alt={`${storeSettings.storeName || 'SARI-KA'} Logo`}
                referrerPolicy="no-referrer"
                className="h-14 w-14 object-cover border border-[#E5E0D8] bg-[#FAF8F5] shrink-0"
              />
              <div>
                <p className="text-xs font-mono text-[#8B1E24] mb-0.5">
                  {hasGst ? 'GST TAX INVOICE · HSN 5007' : 'RETAIL INVOICE · NO GST'}
                </p>
                <h2 className="font-display text-3xl font-semibold text-[#1C1917] leading-tight">
                  {storeSettings.storeName || 'SARI-KA'}
                </h2>
                <p className="text-xs text-[#57534E] mt-1 max-w-md">{storeSettings.address}</p>
                <p className="text-xs font-mono text-[#57534E] mt-0.5">
                  Phone: +91 {storeSettings.phone} · UPI: {storeSettings.upiId}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="p-1.5 border border-[#E5E0D8] text-[#57534E] hover:text-[#1C1917] no-print shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Direct-to-Mobile PDF Dispatch Panel */}
          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2.5 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex items-center flex-1 border border-[#E5E0D8] bg-white">
                <span className="px-2.5 py-2 text-xs font-mono text-[#78716C] border-r border-[#E5E0D8] flex items-center gap-1 shrink-0">
                  <Smartphone className="w-3.5 h-3.5 text-[#8B1E24]" />
                  +91
                </span>
                <input
                  type="tel"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="Enter customer 10-digit mobile number"
                  className="flex-1 px-3 py-2 text-xs font-mono text-[#1C1917] focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleSendDirectToMobile(false)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#166534] text-white text-xs font-medium hover:bg-[#14532D] disabled:opacity-60 whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {pdfBusy ? 'Generating PDF...' : 'Send PDF to Mobile'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleSendDirectToMobile(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E0D8] text-[#1C1917] text-xs font-medium hover:border-[#8B1E24] disabled:opacity-60 whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5 text-[#8B1E24]" />
                Share PDF File
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#44403C] disabled:opacity-60 whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E5E0D8] text-[#1C1917] text-xs font-medium hover:border-[#8B1E24] whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 text-[#8B1E24]" />
                Print
              </button>
              {onToggleGst && (
                <button
                  type="button"
                  disabled={gstUpdating}
                  onClick={() => void handleToggleGst()}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-medium whitespace-nowrap ${
                    hasGst
                      ? 'border-[#8B1E24] bg-white text-[#8B1E24] hover:bg-[#FEF2F2]'
                      : 'border-[#166534] bg-[#F0FDF4] text-[#166534] hover:bg-[#DCFCE7]'
                  }`}
                >
                  {gstUpdating
                    ? 'Updating GST...'
                    : hasGst
                      ? 'Remove GST (0%)'
                      : 'Add GST (5%)'}
                </button>
              )}
            </div>
          </div>

          {actionError && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] no-print">
              {actionError}
            </div>
          )}

          {waResult && (
            <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] space-y-2 no-print">
              <p>
                {waResult.mode === 'shared_pdf'
                  ? `Shared PDF invoice (${waResult.fileName}) for +${waResult.targetPhone}.`
                  : waResult.pdfUrl
                    ? `PDF "${waResult.fileName}" ready for +${waResult.targetPhone} with direct mobile download link.`
                    : `PDF "${waResult.fileName}" downloaded — attach this file in WhatsApp for +${waResult.targetPhone}.`}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={waResult.waChatUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1 bg-[#166534] text-white font-medium"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Open WhatsApp (+{waResult.targetPhone})
                </a>
                <a
                  href={waResult.smsUrl}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-white border border-[#166534] text-[#166534] font-medium"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Send via SMS
                </a>
                {waResult.pdfUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyPdfLink()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#166534] text-[#166534] font-medium"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedPdfUrl ? 'Copied Link' : 'Copy PDF Link'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6 text-xs">
          <div>
            <p className="text-[#78716C] mb-1">Billed To (Billing Address)</p>
            <p className="font-semibold text-sm text-[#1C1917]">{order.customerName}</p>
            {contact ? (
              <>
                <p className="text-[#57534E] mt-0.5">{contact.shippingAddress}</p>
                <p className="font-mono text-[#57534E] mt-0.5">Phone: {contact.phone}</p>
                {contact.email && (
                  <p className="font-mono text-[#78716C] mt-0.5">{contact.email}</p>
                )}
              </>
            ) : (
              <p className="text-[#78716C] mt-0.5">Satna Store Counter / Registered Customer</p>
            )}
          </div>
          <div className="sm:text-right font-mono space-y-1 tabular-nums">
            <p>
              <span className="text-[#78716C]">Invoice #: </span>
              <span className="font-semibold text-[#1C1917]">{order.invoiceNumber}</span>
            </p>
            <p>
              <span className="text-[#78716C]">Order #: </span>
              <span>{order.orderNumber}</span>
            </p>
            <p>
              <span className="text-[#78716C]">Payment: </span>
              <span
                className={
                  order.paymentStatus === 'PAID'
                    ? 'font-semibold text-[#166534]'
                    : 'font-semibold text-[#8B1E24]'
                }
              >
                {formatPaymentMethodLabel(order.paymentMethod)} · {order.paymentStatus}
              </span>
            </p>
            {order.utrRef && (
              <p>
                <span className="text-[#78716C]">Ref / UTR: </span>
                <span>{order.utrRef}</span>
              </p>
            )}
            <p>
              <span className="text-[#78716C]">Tracking: </span>
              <span>{order.trackingCode}</span>
            </p>
          </div>
        </div>

        <table className="w-full text-left border-collapse mb-6">
          <thead>
            <tr className="border-y border-[#E5E0D8] text-xs text-[#78716C]">
              <th className="py-2.5 font-medium">Item & SKU</th>
              <th className="py-2.5 font-medium text-right">Qty</th>
              <th className="py-2.5 font-medium text-right">Unit Price</th>
              <th className="py-2.5 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E0D8] text-sm">
            {order.items.map((item, idx) => (
              <tr key={idx}>
                <td className="py-3">
                  <p className="font-medium text-[#1C1917]">{item.name}</p>
                  <p className="text-xs font-mono text-[#78716C]">
                    {item.sku}
                    {item.color ? ` · ${item.color}` : ''}
                    {item.size ? ` · ${item.size}` : ''}
                  </p>
                </td>
                <td className="py-3 text-right font-mono tabular-nums">{item.quantity}</td>
                <td className="py-3 text-right font-mono tabular-nums">
                  ₹{item.unitPriceInr.toLocaleString('en-IN')}
                </td>
                <td className="py-3 text-right font-mono tabular-nums font-medium">
                  ₹{(item.unitPriceInr * item.quantity).toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-t border-[#E5E0D8] pt-4">
          <div className="flex items-center gap-3 p-3 bg-[#FAF8F5] border border-[#E5E0D8]">
            <div className="p-1.5 bg-white border border-[#E5E0D8] shrink-0">
              <QRCodeSVG value={upiUri} size={84} level="M" />
            </div>
            <div className="text-xs space-y-0.5">
              {order.paymentStatus === 'PAID' ? (
                <p className="font-medium text-[#166534] flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Paid ₹{order.totalInr.toLocaleString('en-IN')}
                </p>
              ) : (
                <p className="font-medium text-[#1C1917] flex items-center gap-1">
                  <QrCode className="w-3.5 h-3.5 text-[#8B1E24]" />
                  Scan QR to Pay ₹{order.totalInr.toLocaleString('en-IN')}
                </p>
              )}
              <p className="font-mono text-[11px] text-[#57534E]">{storeSettings.upiId}</p>
              <p className="text-[11px] text-[#78716C]">GPay · PhonePe · Paytm · BHIM</p>
            </div>
          </div>

          <div className="flex-1 max-w-xs space-y-1.5 text-sm tabular-nums ml-auto w-full">
            <div className="flex justify-between text-[#57534E]">
              <span>Subtotal</span>
              <span className="font-mono">₹{order.subtotalInr.toLocaleString('en-IN')}</span>
            </div>
            {(order.discountInr ?? 0) > 0 && (
              <div className="flex justify-between text-[#166534] font-medium">
                <span>Coupon ({order.couponCode || 'COUPON'})</span>
                <span className="font-mono">-₹{(order.discountInr ?? 0).toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="flex justify-between text-[#57534E]">
              <span>{hasGst ? 'Handloom GST (5%)' : 'GST (Removed / 0%)'}</span>
              <span className="font-mono">₹{order.gstInr.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between text-[#57534E]">
              <span>Delivery ({order.deliveryType === 'SATNA_LOCAL' ? 'Satna Local' : 'Courier'})</span>
              <span className="font-mono">
                {order.shippingInr === 0 ? 'Complimentary' : `₹${order.shippingInr.toLocaleString('en-IN')}`}
              </span>
            </div>
            <div className="flex justify-between text-base font-semibold text-[#1C1917] border-t border-[#E5E0D8] pt-2">
              <span>Total {order.paymentStatus === 'PAID' ? 'Paid' : 'Due'} (INR)</span>
              <span className="font-mono">₹{order.totalInr.toLocaleString('en-IN')}</span>
            </div>
          </div>
        </div>

        {order.paymentStatus === 'PENDING' && onConfirmPayment && (
          <div className="mt-5 p-4 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2.5 no-print">
            <p className="text-xs font-medium text-[#1C1917]">
              Customer Paid via QR or Cash? Confirm Payment to Update Sales
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="Optional UPI UTR / Payment Ref"
                className="flex-1 px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-mono focus:outline-none focus:border-[#8B1E24]"
              />
              <button
                type="button"
                disabled={confirming}
                onClick={() => void handleConfirm()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {confirming ? 'Updating Sales...' : 'Confirm Payment & Update Sales'}
              </button>
            </div>
          </div>
        )}

        <p className="mt-6 pt-4 border-t border-[#E5E0D8] text-xs text-[#78716C]">
          {storeSettings.returnPolicy}
        </p>
      </div>
    </div>
  );
};
