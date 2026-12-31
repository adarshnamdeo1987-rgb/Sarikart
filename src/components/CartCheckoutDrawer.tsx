import React, { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  FileDown,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Receipt,
  ScanLine,
  Share2,
  ShoppingBag,
  Smartphone,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { SATNA_STORE_COORDS } from '../data/storeDefaults';
import type {
  CartItem,
  DeliveryType,
  Order,
  OrderPrivateContact,
  PaymentMethod,
  PaymentStatus,
  PincodeDeliveryRule,
  Product,
  StoreSettings,
  UserPrivateInfo,
} from '../types';
import { BarcodeScannerModal } from './BarcodeWidget';
import { InvoiceModal } from './InvoiceModal';
import { downloadPdfBlob, generateInvoicePdf } from '../utils/pdfInvoice';
import {
  computeOrderTotalsWithGst,
  formatPaymentMethodLabel,
  isValidIndianMobile,
  readDefaultGstEnabled,
  sendInvoicePdfOnWhatsApp,
  type WhatsAppPdfSendResult,
} from '../utils/whatsappInvoice';
import {
  COUPON_TIERS,
  getBestEligibleCoupon,
  resolveCouponApplication,
} from '../utils/coupons';
import {
  extractPincodeFromText,
  resolvePincodeDelivery,
} from '../utils/pincodeDelivery';

interface CartCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  products: Product[];
  user: User | null;
  privateInfo: UserPrivateInfo | null;
  storeSettings: StoreSettings;
  pincodeRules?: PincodeDeliveryRule[];
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onScanAddProduct?: (product: Product) => void;
  onSignIn: () => Promise<void>;
  onOrderCreated: (order: Order, emailPreviewHtml?: string) => void;
  isAdmin?: boolean;
  appliedCouponCode?: string;
  onApplyCouponCode?: (code: string) => void;
}

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  open,
  onClose,
  cart,
  products,
  user,
  privateInfo,
  storeSettings,
  pincodeRules = [],
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onScanAddProduct,
  onSignIn,
  onOrderCreated,
  isAdmin = false,
  appliedCouponCode: controlledCouponCode,
  onApplyCouponCode,
}) => {
  const [step, setStep] = useState<'bag' | 'checkout' | 'upi_qr' | 'qr_scan' | 'confirmed'>('bag');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [deliveryPincode, setDeliveryPincode] = useState(
    (privateInfo?.pincode || '485001').replace(/\D/g, '').slice(0, 6)
  );
  const [shippingAddress, setShippingAddress] = useState(
    privateInfo?.addressLine
      ? `${privateInfo.addressLine}, ${privateInfo.city || 'Satna'}, ${privateInfo.state || 'M.P.'} ${privateInfo.pincode || '485001'}`
      : ''
  );
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('SATNA_LOCAL');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_QR');
  const [includeGst, setIncludeGst] = useState<boolean>(readDefaultGstEnabled);
  const [cashCollectedNow, setCashCollectedNow] = useState(false);
  const [utrRef, setUtrRef] = useState('');
  const [showQrPayScanner, setShowQrPayScanner] = useState(false);
  const [showBillingBarcodeScanner, setShowBillingBarcodeScanner] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanFeedback, setScanFeedback] = useState<{
    kind: 'verified' | 'error';
    message: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppPdfSendResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [confirmedContact, setConfirmedContact] = useState<OrderPrivateContact | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [emailPreview, setEmailPreview] = useState<string | null>(null);

  const [internalCouponCode, setInternalCouponCode] = useState('');
  const [couponEntry, setCouponEntry] = useState('');
  const activeCouponCode =
    controlledCouponCode !== undefined ? controlledCouponCode : internalCouponCode;
  const setActiveCouponCode = (nextCode: string) => {
    if (onApplyCouponCode) {
      onApplyCouponCode(nextCode);
    } else {
      setInternalCouponCode(nextCode);
    }
  };

  const subtotalInr = useMemo(
    () => cart.reduce((sum, item) => sum + item.priceInr * item.quantity, 0),
    [cart]
  );
  const couponResolution = useMemo(
    () => resolveCouponApplication(subtotalInr, activeCouponCode),
    [subtotalInr, activeCouponCode]
  );
  const discountInr = couponResolution.discountInr;
  const taxableSubtotalInr = Math.max(0, subtotalInr - discountInr);
  const gstInr = includeGst ? Math.round(taxableSubtotalInr * 0.05) : 0;
  const effectivePincode = deliveryPincode || extractPincodeFromText(shippingAddress);
  const pincodeResult = useMemo(
    () => resolvePincodeDelivery(effectivePincode, subtotalInr, pincodeRules),
    [effectivePincode, subtotalInr, pincodeRules]
  );
  const shippingInr = pincodeResult.valid
    ? pincodeResult.shippingInr
    : deliveryType === 'SATNA_LOCAL' || subtotalInr >= 15000 || subtotalInr === 0
      ? 0
      : 120;
  const totalInr = Math.max(0, taxableSubtotalInr + gstInr + shippingInr);
  const bestEligibleCoupon = useMemo(() => getBestEligibleCoupon(subtotalInr), [subtotalInr]);

  const activeTotalInr = confirmedOrder ? confirmedOrder.totalInr : totalInr;
  const activeInvoiceNumber = confirmedOrder ? confirmedOrder.invoiceNumber : 'INV-SARIKA';

  const upiUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: storeSettings.upiId || '7028984796@upi',
      pn: storeSettings.storeName || 'SARI-KA',
      am: String(activeTotalInr),
      cu: 'INR',
      tn: `Invoice ${activeInvoiceNumber}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [storeSettings.upiId, storeSettings.storeName, activeTotalInr, activeInvoiceNumber]);

  if (!open) return null;

  const syncUserDefaults = () => {
    if (!customerName && user?.displayName) setCustomerName(user.displayName);
    if (!phone && privateInfo?.phone) setPhone(privateInfo.phone);
    if (!shippingAddress && privateInfo?.addressLine) {
      setShippingAddress(
        `${privateInfo.addressLine}, ${privateInfo.city || 'Satna'}, ${privateInfo.state || 'M.P.'} ${privateInfo.pincode || '485001'}`
      );
    }
  };

  const handleVerifyAndAddBarcode = (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (!cleaned) return;
    const norm = cleaned.toLowerCase();
    const match = products.find(
      (p) =>
        (p.barcode || '').trim().toLowerCase() === norm ||
        p.sku.trim().toLowerCase() === norm
    );

    if (!match) {
      setScanFeedback({
        kind: 'error',
        message: `No catalog item found for barcode / SKU "${cleaned}". Check sticker code and try again.`,
      });
      return;
    }

    if (match.stock <= 0) {
      setScanFeedback({
        kind: 'error',
        message: `Verified "${match.name}" (${match.sku}), but current stock is 0.`,
      });
      return;
    }

    onScanAddProduct?.(match);
    setBarcodeInput('');
    setScanFeedback({
      kind: 'verified',
      message: `Verified & added to bill: ${match.name} (${match.category || 'Saree'} · ${match.sku} · ₹${match.priceInr.toLocaleString('en-IN')})`,
    });
  };

  const handleProceedToCheckout = () => {
    syncUserDefaults();
    setError(null);
    setWaResult(null);
    setConfirmedOrder(null);
    setConfirmedContact(null);
    setUtrRef('');
    setStep('checkout');
  };

  const placeOrder = async (
    paidNow: boolean,
    targetStep: 'upi_qr' | 'qr_scan' | 'confirmed'
  ) => {
    if (!user) {
      setError('Please sign in with Google to generate a verified invoice & order.');
      return;
    }
    const cleanName = (customerName || user.displayName || 'Guest').trim();
    const cleanPhone = phone.trim();
    const cleanAddress = shippingAddress.trim();
    if (cleanName.length < 2 || cleanPhone.length < 8 || cleanAddress.length < 6) {
      setError('Please enter recipient name, valid 10-digit phone number, and delivery address.');
      return;
    }
    if (pincodeResult.valid && !pincodeResult.rule.serviceable) {
      setError(`Sorry, delivery is currently unavailable for pincode ${pincodeResult.pincode} (${pincodeResult.rule.zoneName}).`);
      return;
    }
    if (paymentMethod === 'COD' && pincodeResult.valid && !pincodeResult.rule.codAvailable) {
      setError(`Cash on Delivery is unavailable for pincode ${pincodeResult.pincode}. Please choose UPI QR or QR Scan Pay.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    const ts = Date.now();
    const orderId = `ord_${ts}_${Math.random().toString(36).slice(2, 7)}`;
    const orderNumber = `SK-${ts.toString().slice(-6)}`;
    const invoiceNumber = `INV-${orderNumber}`;
    const trackingCode = `TRK_${ts.toString().slice(-7)}`;

    const orderItems = cart.slice(0, 25).map((c) => ({
      productId: c.productId,
      sku: c.sku,
      name: c.name,
      ...(c.color ? { color: c.color } : {}),
      ...(c.size ? { size: c.size } : {}),
      quantity: c.quantity,
      unitPriceInr: c.priceInr,
    }));

    const paymentStatus: PaymentStatus = paidNow ? 'PAID' : 'PENDING';
    const orderDocPayload = {
      orderNumber,
      invoiceNumber,
      userId: user.uid,
      customerName: cleanName.slice(0, 100),
      items: orderItems,
      subtotalInr,
      ...(couponResolution.appliedCode && discountInr > 0
        ? {
            couponCode: couponResolution.appliedCode,
            discountInr,
          }
        : {}),
      gstInr,
      shippingInr,
      totalInr,
      paymentMethod,
      paymentStatus,
      ...(utrRef.trim() ? { utrRef: utrRef.trim().slice(0, 80) } : {}),
      orderStatus: 'PLACED' as const,
      deliveryType: pincodeResult.valid ? pincodeResult.rule.deliveryType : deliveryType,
      courierName: pincodeResult.valid
        ? pincodeResult.rule.courierName.slice(0, 80)
        : deliveryType === 'SATNA_LOCAL'
          ? 'SARI-KA Satna Express'
          : 'Delhivery Handloom Air',
      trackingCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const finalShippingAddr =
      pincodeResult.valid && !cleanAddress.includes(pincodeResult.pincode)
        ? `${cleanAddress} - ${pincodeResult.pincode}`
        : cleanAddress;

    const contactPayload: OrderPrivateContact = {
      userId: user.uid,
      phone: cleanPhone.slice(0, 24),
      email: (user.email || '').slice(0, 160),
      shippingAddress: finalShippingAddr.slice(0, 300),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), orderDocPayload);
      batch.set(doc(db, 'orders', orderId, 'private', 'contact'), contactPayload);
      batch.set(doc(db, 'publicTracking', trackingCode), {
        trackingCode,
        orderNumber,
        orderStatus: 'PLACED',
        deliveryType: orderDocPayload.deliveryType,
        courierName: orderDocPayload.courierName,
        locationLabel: pincodeResult.valid
          ? `${pincodeResult.rule.zoneName} (PIN ${pincodeResult.pincode})`
          : 'SARI-KA Boutique, Jaystambh Chowk, Satna',
        driverLat: SATNA_STORE_COORDS.lat,
        driverLng: SATNA_STORE_COORDS.lng,
        destLat: SATNA_STORE_COORDS.lat + (orderDocPayload.deliveryType === 'SATNA_LOCAL' ? 0.014 : 0.035),
        destLng: SATNA_STORE_COORDS.lng + (orderDocPayload.deliveryType === 'SATNA_LOCAL' ? 0.018 : -0.025),
        etaMinutes: pincodeResult.valid
          ? Math.max(15, Number(pincodeResult.rule.etaMinutes) || 60)
          : orderDocPayload.deliveryType === 'SATNA_LOCAL'
            ? 45
            : 180,
        updatedAt: serverTimestamp(),
      });

      const qtyByProductId: Record<string, number> = {};
      cart.forEach((item) => {
        qtyByProductId[item.productId] = (qtyByProductId[item.productId] || 0) + item.quantity;
      });

      const productChecks = await Promise.all(
        Object.entries(qtyByProductId).map(async ([productId, totalQty]) => {
          const snap = await getDoc(doc(db, 'products', productId));
          return { productId, totalQty, snap };
        })
      );

      for (const { productId, totalQty, snap } of productChecks) {
        if (snap.exists()) {
          const currentStock = Number((snap.data() as Product).stock ?? 0);
          const nextStock = Math.max(0, Math.floor(currentStock - totalQty));
          batch.update(doc(db, 'products', productId), {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      let previewHtml: string | undefined;
      try {
        const token = await user.getIdToken();
        const emailRes = await fetch('/api/notifications/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            recipientEmail: user.email,
            customerName: cleanName,
            orderNumber,
            invoiceNumber,
            totalInr,
            orderStatus: 'PLACED',
            trackingCode,
          }),
        });
        if (emailRes.ok) {
          const data = (await emailRes.json()) as { previewHtml?: string };
          previewHtml = data.previewHtml;
        }
      } catch {
        // Non-blocking email preview
      }

      const finalOrder: Order = {
        id: orderId,
        ...orderDocPayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setConfirmedOrder(finalOrder);
      setConfirmedContact({
        ...contactPayload,
        updatedAt: new Date().toISOString(),
      });
      setEmailPreview(previewHtml || null);
      setStep(targetStep);
      setActiveCouponCode('');
      setCouponEntry('');
      onClearCart();
      onOrderCreated(finalOrder, previewHtml);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'orders/' + orderId);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Unable to generate invoice & order.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const confirmPendingPayment = async (utrOverride?: string) => {
    if (!confirmedOrder) return;
    setSubmitting(true);
    setError(null);
    const cleanUtr = (utrOverride ?? utrRef).trim().slice(0, 80);

    try {
      await updateDoc(doc(db, 'orders', confirmedOrder.id), {
        paymentStatus: 'PAID',
        ...(cleanUtr ? { utrRef: cleanUtr } : {}),
        updatedAt: serverTimestamp(),
      });

      const updatedOrder: Order = {
        ...confirmedOrder,
        paymentStatus: 'PAID',
        ...(cleanUtr ? { utrRef: cleanUtr } : {}),
        updatedAt: new Date().toISOString(),
      };
      setConfirmedOrder(updatedOrder);
      if (cleanUtr) setUtrRef(cleanUtr);
      setStep('confirmed');
      onOrderCreated(updatedOrder);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${confirmedOrder.id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Unable to confirm payment.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleOrderGst = async (enableGst: boolean) => {
    if (!confirmedOrder || !isAdmin) return;
    setSubmitting(true);
    setError(null);
    setWaResult(null);
    const { gstInr: nextGst, totalInr: nextTotal } = computeOrderTotalsWithGst(
      confirmedOrder,
      enableGst
    );
    try {
      await updateDoc(doc(db, 'orders', confirmedOrder.id), {
        gstInr: nextGst,
        totalInr: nextTotal,
        updatedAt: serverTimestamp(),
      });
      const updatedOrder: Order = {
        ...confirmedOrder,
        gstInr: nextGst,
        totalInr: nextTotal,
        updatedAt: new Date().toISOString(),
      };
      setConfirmedOrder(updatedOrder);
      onOrderCreated(updatedOrder);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${confirmedOrder.id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Unable to update GST.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const saveCustomerPhoneForOrder = async (nextPhone: string) => {
    if (!confirmedOrder) return;
    const cleanPhone = nextPhone.trim().slice(0, 24);
    if (cleanPhone.length < 6) return;
    const updatedContact: OrderPrivateContact = {
      userId: confirmedOrder.userId,
      phone: cleanPhone,
      email: confirmedContact?.email || user?.email || '',
      shippingAddress:
        confirmedContact?.shippingAddress || shippingAddress.trim() || 'Satna (M.P.) 485001',
    };
    try {
      await setDoc(doc(db, 'orders', confirmedOrder.id, 'private', 'contact'), {
        ...updatedContact,
        updatedAt: serverTimestamp(),
      });
      setConfirmedContact(updatedContact);
      setPhone(cleanPhone);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${confirmedOrder.id}/private/contact`);
    }
  };

  const handleSendWhatsAppPdf = async (preferShareSheet = false) => {
    if (!confirmedOrder) return;
    const targetNum = (phone || confirmedContact?.phone || '').trim();
    if (!isValidIndianMobile(targetNum)) {
      setError('Please enter a valid 10-digit customer mobile number.');
      return;
    }
    setPdfBusy(true);
    setError(null);
    try {
      if (targetNum !== (confirmedContact?.phone || '').trim()) {
        await saveCustomerPhoneForOrder(targetNum);
      }
      const effectiveContact: OrderPrivateContact = confirmedContact
        ? { ...confirmedContact, phone: targetNum }
        : {
            userId: confirmedOrder.userId,
            phone: targetNum,
            email: user?.email || '',
            shippingAddress: shippingAddress.trim() || 'Satna (M.P.) 485001',
          };
      const res = await sendInvoicePdfOnWhatsApp(
        confirmedOrder,
        storeSettings,
        targetNum,
        effectiveContact,
        { preferShareSheet }
      );
      if (res.mode !== 'cancelled') {
        setWaResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send PDF invoice to mobile.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!confirmedOrder) return;
    setPdfBusy(true);
    setError(null);
    try {
      const { blob, fileName } = await generateInvoicePdf(
        confirmedOrder,
        storeSettings,
        confirmedContact
      );
      downloadPdfBlob(blob, fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF invoice.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleCheckoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (paymentMethod === 'UPI_QR') {
      void placeOrder(false, 'upi_qr');
      return;
    }
    if (paymentMethod === 'QR_SCAN') {
      void placeOrder(false, 'qr_scan');
      return;
    }
    const isPaidNow =
      paymentMethod === 'CARD' || (paymentMethod === 'CASH' && cashCollectedNow);
    void placeOrder(isPaidNow, 'confirmed');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
      <div className="w-full max-w-lg bg-[#FAF8F5] h-full flex flex-col border-l border-[#E5E0D8]">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-[#E5E0D8] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              {step === 'bag'
                ? `Shopping Bag (${cart.reduce((s, i) => s + i.quantity, 0)})`
                : step === 'checkout'
                  ? 'Generate Invoice & Checkout'
                  : step === 'upi_qr'
                    ? 'Invoice Ready · Pay via UPI QR'
                    : step === 'qr_scan'
                      ? 'Invoice Ready · QR Scan Pay'
                      : confirmedOrder?.paymentStatus === 'PAID'
                        ? 'Payment Confirmed · Sales Updated'
                        : 'Invoice Generated · Payment Pending'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (step !== 'bag' && confirmedOrder) {
                setStep('bag');
              }
              onClose();
            }}
            aria-label="Close bag"
            className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          {step === 'bag' && (
            <>
              {onScanAddProduct && (
                <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                      <ScanLine className="w-3.5 h-3.5 text-[#8B1E24]" />
                      <span>Verify Product Barcode &amp; Add to Bill</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowBillingBarcodeScanner(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#8B1E24] text-white text-[11px] font-medium hover:bg-[#6E161B]"
                    >
                      <ScanLine className="w-3 h-3" />
                      Camera Scan
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleVerifyAndAddBarcode(barcodeInput);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="Scan with USB scanner or enter barcode / SKU..."
                      className="flex-1 px-3 py-1.5 border border-[#E5E0D8] text-xs font-mono focus:outline-none focus:border-[#8B1E24]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 border border-[#1C1917] text-[#1C1917] text-xs font-medium hover:bg-[#1C1917] hover:text-white whitespace-nowrap"
                    >
                      Verify &amp; Add
                    </button>
                  </form>
                  {scanFeedback && (
                    <div
                      className={`p-2 text-[11px] border ${
                        scanFeedback.kind === 'verified'
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                          : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                      }`}
                    >
                      {scanFeedback.message}
                    </div>
                  )}
                </div>
              )}

              {cart.length === 0 ? (
                <div className="bg-white border border-[#E5E0D8] p-10 text-center">
                  <p className="font-display text-2xl text-[#1C1917]">Your saree bag is empty</p>
                  <p className="text-sm text-[#57534E] mt-2">
                    Explore our handloom collections or scan a product barcode above for instant POS billing.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.map((item) => {
                    const itemKey = item.variantKey || item.productId;
                    return (
                      <div
                        key={itemKey}
                        className="bg-white border border-[#E5E0D8] p-4 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-[#78716C]">
                            {item.category ? `${item.category} · ` : ''}
                            {item.weave}
                            {item.color ? ` · ${item.color}` : ''}
                            {item.size ? ` · ${item.size}` : ''}
                            {' · '}
                            <span className="font-mono">{item.sku}</span>
                          </p>
                          <p className="text-sm font-semibold text-[#1C1917] truncate">{item.name}</p>
                          <p className="font-mono text-sm text-[#8B1E24] mt-1 tabular-nums">
                            ₹{(item.priceInr * item.quantity).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(itemKey, -1)}
                            aria-label="Decrease quantity"
                            className="w-7 h-7 border border-[#E5E0D8] flex items-center justify-center hover:border-[#8B1E24]"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-xs w-5 text-center tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(itemKey, 1)}
                            aria-label="Increase quantity"
                            className="w-7 h-7 border border-[#E5E0D8] flex items-center justify-center hover:border-[#8B1E24]"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(itemKey)}
                            aria-label="Remove item"
                            className="p-1.5 text-[#78716C] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {cart.length > 0 && (step === 'bag' || step === 'checkout') && (
            <div className="bg-white border border-[#E5E0D8] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                  <Tag className="w-3.5 h-3.5 text-[#8B1E24]" />
                  <span>Purchase Order Coupons</span>
                </div>
                {discountInr > 0 && couponResolution.appliedCode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCouponCode('');
                      setCouponEntry('');
                    }}
                    className="text-[11px] font-medium text-[#8B1E24] underline underline-offset-2"
                  >
                    Remove {couponResolution.appliedCode} (-₹{discountInr})
                  </button>
                ) : bestEligibleCoupon ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCouponCode(bestEligibleCoupon.code);
                      setCouponEntry(bestEligibleCoupon.code);
                    }}
                    className="text-[11px] font-semibold text-[#166534] underline underline-offset-2"
                  >
                    Apply Best (-₹{bestEligibleCoupon.discountInr})
                  </button>
                ) : null}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={couponEntry}
                  onChange={(e) => setCouponEntry(e.target.value.toUpperCase())}
                  placeholder="Enter SARIKA200 or SARIKA500"
                  aria-label="Coupon code"
                  className="flex-1 px-3 py-2 border border-[#E5E0D8] text-xs font-mono uppercase focus:outline-none focus:border-[#8B1E24]"
                />
                <button
                  type="button"
                  onClick={() => setActiveCouponCode(couponEntry.trim())}
                  className="px-3.5 py-2 border border-[#1C1917] text-[#1C1917] text-xs font-medium hover:bg-[#1C1917] hover:text-white whitespace-nowrap"
                >
                  Apply
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {COUPON_TIERS.map((tier) => {
                  const isEligible = subtotalInr >= tier.minPurchaseInr;
                  const isApplied =
                    couponResolution.appliedCode === tier.code && discountInr > 0;
                  const shortfall = Math.max(0, tier.minPurchaseInr - subtotalInr);
                  return (
                    <button
                      key={tier.code}
                      type="button"
                      disabled={!isEligible && !isApplied}
                      onClick={() => {
                        if (isApplied) {
                          setActiveCouponCode('');
                          setCouponEntry('');
                        } else if (isEligible) {
                          setActiveCouponCode(tier.code);
                          setCouponEntry(tier.code);
                        }
                      }}
                      className={`p-2.5 border text-left transition-colors ${
                        isApplied
                          ? 'border-[#166534] bg-[#F0FDF4]'
                          : isEligible
                            ? 'border-[#E5E0D8] bg-[#FAF8F5] hover:border-[#8B1E24]'
                            : 'border-[#E5E0D8] bg-white opacity-65 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#8B1E24]">
                          {tier.code}
                        </span>
                        <span
                          className={`text-[10px] font-medium ${
                            isApplied
                              ? 'text-[#166534]'
                              : isEligible
                                ? 'text-[#1C1917]'
                                : 'text-[#78716C]'
                          }`}
                        >
                          {isApplied
                            ? 'Applied ✓'
                            : isEligible
                              ? `Tap to Save ₹${tier.discountInr}`
                              : `Add ₹${shortfall.toLocaleString('en-IN')} more`}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-[#1C1917] mt-1">
                        {tier.title}
                      </p>
                    </button>
                  );
                })}
              </div>

              {couponResolution.message && (
                <div
                  className={`p-2 text-[11px] border flex flex-wrap items-center justify-between gap-2 ${
                    couponResolution.eligible && discountInr > 0
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                  }`}
                >
                  <span>{couponResolution.message}</span>
                  {couponResolution.upgradeHint && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextCode = subtotalInr >= 3000 ? 'SARIKA500' : 'SARIKA200';
                        setActiveCouponCode(nextCode);
                        setCouponEntry(nextCode);
                      }}
                      className="font-semibold underline"
                    >
                      {subtotalInr >= 3000 ? 'Switch to SARIKA500' : 'Apply SARIKA200'}
                    </button>
                  )}
                </div>
              )}
              {!couponResolution.message && couponResolution.upgradeHint && (
                <p className="text-[11px] text-[#8B1E24]">{couponResolution.upgradeHint}</p>
              )}
            </div>
          )}

          {step === 'checkout' && (
            <form id="checkout-form" onSubmit={handleCheckoutSubmit} className="space-y-4">
              {!user && (
                <div className="bg-white border border-[#E5E0D8] p-4 flex items-center justify-between gap-3">
                  <div className="text-xs text-[#57534E]">
                    Sign in to generate a verified GST invoice & track payment status.
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    className="px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-medium whitespace-nowrap"
                  >
                    Sign In (Google / Email / QR)
                  </button>
                </div>
              )}

              <div className="bg-white border border-[#E5E0D8] p-4 space-y-3">
                <p className="text-xs font-medium text-[#1C1917]">Customer & Delivery Details</p>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Recipient Full Name"
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Customer WhatsApp / Mobile (e.g. 7028984796)"
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
                />
                <textarea
                  required
                  rows={2}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Delivery Address (e.g. Jaystambh Chowk, Satna, M.P. 485001)"
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                />
              </div>

              <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#1C1917] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#8B1E24]" />
                    Pincode-Wise Delivery Check
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    aria-label="Delivery Pincode"
                    value={deliveryPincode}
                    onChange={(e) => {
                      const next = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setDeliveryPincode(next);
                      const lookup = resolvePincodeDelivery(next, subtotalInr, pincodeRules);
                      if (lookup.valid) {
                        setDeliveryType(lookup.rule.deliveryType);
                      }
                    }}
                    placeholder="6-digit PIN"
                    className="w-28 px-2.5 py-1 border border-[#E5E0D8] text-xs font-mono text-[#1C1917] focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
                {pincodeResult.valid && (
                  <div
                    className={`p-2.5 border text-[11px] ${
                      !pincodeResult.rule.serviceable
                        ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                        : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    }`}
                  >
                    {!pincodeResult.rule.serviceable ? (
                      <p className="font-semibold">
                        Delivery unavailable for PIN {pincodeResult.pincode} ({pincodeResult.rule.zoneName}).
                      </p>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="font-semibold flex items-center justify-between">
                          <span>{pincodeResult.rule.zoneName}</span>
                          <span className="font-mono">
                            {shippingInr === 0 ? 'FREE' : `₹${shippingInr}`}
                          </span>
                        </p>
                        <p className="opacity-90">
                          {pincodeResult.rule.courierName} · {pincodeResult.rule.etaLabel} · COD:{' '}
                          {pincodeResult.rule.codAvailable ? 'Available' : 'Prepaid Only'}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <p className="text-xs font-medium text-[#1C1917] pt-1">Dispatch &amp; Delivery Mode</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryType('SATNA_LOCAL');
                      if (!deliveryPincode) setDeliveryPincode('485001');
                    }}
                    className={`p-3 border text-left text-xs ${
                      deliveryType === 'SATNA_LOCAL'
                        ? 'border-[#8B1E24] bg-[#FAF8F5]'
                        : 'border-[#E5E0D8]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#1C1917]">
                      <Truck className="w-3.5 h-3.5 text-[#8B1E24]" />
                      Satna Local Express
                    </div>
                    <p className="text-[#78716C] mt-1">Same-day · 485001</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryType('COURIER')}
                    className={`p-3 border text-left text-xs ${
                      deliveryType === 'COURIER'
                        ? 'border-[#8B1E24] bg-[#FAF8F5]'
                        : 'border-[#E5E0D8]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#1C1917]">
                      <Truck className="w-3.5 h-3.5 text-[#8B1E24]" />
                      Pan-India Courier
                    </div>
                    <p className="text-[#78716C] mt-1">
                      {shippingInr === 0 ? 'Free Delivery' : `₹${shippingInr} insured`}
                    </p>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-[#E5E0D8] p-4 space-y-3">
                <p className="text-xs font-medium text-[#1C1917]">Payment Method (INR)</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('UPI_QR')}
                    className={`p-2.5 border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      paymentMethod === 'UPI_QR'
                        ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24]'
                        : 'border-[#E5E0D8] text-[#57534E]'
                    }`}
                  >
                    <QrCode className="w-4 h-4" />
                    UPI QR Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('QR_SCAN')}
                    className={`p-2.5 border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      paymentMethod === 'QR_SCAN'
                        ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24]'
                        : 'border-[#E5E0D8] text-[#57534E]'
                    }`}
                  >
                    <ScanLine className="w-4 h-4" />
                    QR Scan Pay
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('CASH')}
                    className={`p-2.5 border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      paymentMethod === 'CASH'
                        ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24]'
                        : 'border-[#E5E0D8] text-[#57534E]'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    Cash Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('CARD')}
                    className={`p-2.5 border text-xs font-medium flex items-center justify-center gap-1.5 ${
                      paymentMethod === 'CARD'
                        ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24]'
                        : 'border-[#E5E0D8] text-[#57534E]'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    Card / Bank
                  </button>
                </div>

                {paymentMethod === 'CASH' && (
                  <div className="pt-2 border-t border-[#E5E0D8] space-y-2 text-xs">
                    <p className="text-[#57534E]">Cash Billing Mode</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setCashCollectedNow(false)}
                        className={`px-3 py-2 border text-left ${
                          !cashCollectedNow
                            ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24] font-medium'
                            : 'border-[#E5E0D8] text-[#57534E]'
                        }`}
                      >
                        Send Invoice First (Pay Later)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCashCollectedNow(true)}
                        className={`px-3 py-2 border text-left ${
                          cashCollectedNow
                            ? 'border-[#166534] bg-[#F0FDF4] text-[#166534] font-medium'
                            : 'border-[#E5E0D8] text-[#57534E]'
                        }`}
                      >
                        Cash Received Now
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[#E5E0D8] space-y-2 text-xs">
                  <p className="text-[#57534E]">GST Billing Option</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIncludeGst(true)}
                      className={`px-3 py-2 border text-left ${
                        includeGst
                          ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24] font-medium'
                          : 'border-[#E5E0D8] text-[#57534E]'
                      }`}
                    >
                      Add Handloom GST (5%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncludeGst(false)}
                      className={`px-3 py-2 border text-left ${
                        !includeGst
                          ? 'border-[#166534] bg-[#F0FDF4] text-[#166534] font-medium'
                          : 'border-[#E5E0D8] text-[#57534E]'
                      }`}
                    >
                      Remove GST (0% Bill)
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {(step === 'upi_qr' || step === 'qr_scan') && confirmedOrder && (
            <div className="space-y-4">
              {/* Pre-Payment Invoice Banner */}
              <div className="bg-white border border-[#E5E0D8] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#8B1E24]">
                    <Clock className="w-4 h-4" />
                    <span className="text-xs font-semibold uppercase tracking-wide">
                      Invoice Generated · Awaiting Payment
                    </span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#1C1917]">
                    {confirmedOrder.invoiceNumber}
                  </span>
                </div>
                <p className="text-xs text-[#57534E]">
                  Send the PDF invoice (with Shop Logo, Billing Address, Products, QR &amp;{' '}
                  {confirmedOrder.gstInr > 0 ? '5% GST' : 'No GST'}) to{' '}
                  <strong>{confirmedOrder.customerName}</strong> on WhatsApp, then confirm QR payment below.
                </p>
                <div className="flex items-center border border-[#E5E0D8] bg-[#FAF8F5]">
                  <span className="px-2.5 py-2 text-xs font-mono text-[#78716C] border-r border-[#E5E0D8]">
                    +91
                  </span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Customer 10-digit mobile number"
                    className="flex-1 px-2.5 py-2 bg-white text-xs font-mono text-[#1C1917] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={() => void handleSendWhatsAppPdf(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#166534] text-white text-xs font-medium hover:bg-[#14532D] disabled:opacity-60"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    {pdfBusy ? 'Preparing PDF...' : 'Send PDF to Mobile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInvoiceModal(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    <Receipt className="w-3.5 h-3.5 text-[#8B1E24]" />
                    View / Edit GST / Print
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handleSendWhatsAppPdf(true)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#166534] hover:underline"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share PDF File
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handleDownloadPdf()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Download PDF
                    </button>
                  </div>
                  {isAdmin && confirmedOrder.paymentStatus === 'PENDING' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleOrderGst(confirmedOrder.gstInr === 0)}
                      className="text-xs font-medium text-[#8B1E24] underline underline-offset-2"
                    >
                      {confirmedOrder.gstInr > 0 ? 'Remove GST (0%)' : 'Add GST (5%)'}
                    </button>
                  )}
                </div>
                {waResult && (
                  <div className="p-2.5 bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] text-[#166534] space-y-1.5">
                    <p>
                      {waResult.mode === 'shared_pdf'
                        ? `PDF ${waResult.fileName} shared for +${waResult.targetPhone}.`
                        : waResult.pdfUrl
                          ? `PDF ${waResult.fileName} ready for +${waResult.targetPhone} with direct link.`
                          : `PDF ${waResult.fileName} downloaded for +${waResult.targetPhone}.`}
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={waResult.waChatUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold underline"
                      >
                        Open WhatsApp (+{waResult.targetPhone})
                      </a>
                      <a href={waResult.smsUrl} className="font-semibold underline">
                        Send via SMS
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* QR Payment Card */}
              <div className="bg-white border border-[#E5E0D8] p-6 text-center space-y-4">
                <p className="text-xs font-mono text-[#8B1E24]">
                  {step === 'qr_scan' ? 'QR SCAN PAYMENT TERMINAL · INR' : 'UPI QR PAYMENT GATEWAY · INR'}
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
                  Scan & Pay ₹{confirmedOrder.totalInr.toLocaleString('en-IN')}
                </h3>
                <div className="inline-block p-4 bg-white border border-[#E5E0D8]">
                  <QRCodeSVG value={upiUri} size={172} level="M" />
                </div>
                <div className="text-xs text-[#57534E] space-y-1">
                  <p>
                    Merchant UPI ID: <strong className="font-mono text-[#1C1917]">{storeSettings.upiId}</strong>
                  </p>
                  <p>Supports GPay, PhonePe, Paytm, BHIM & all Indian bank UPI apps.</p>
                </div>

                {step === 'qr_scan' && (
                  <button
                    type="button"
                    onClick={() => setShowQrPayScanner(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#8B1E24] transition-colors"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    Open Camera QR Scanner
                  </button>
                )}

                <div className="text-left space-y-2 pt-3 border-t border-[#E5E0D8]">
                  <label className="block text-xs font-medium text-[#1C1917]">
                    {step === 'qr_scan'
                      ? 'Scanned QR Reference / Transaction ID'
                      : 'UPI Reference / UTR Number (12 digits, optional)'}
                  </label>
                  <input
                    type="text"
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g. 434512890123"
                    className="w-full px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>

                <div className="flex flex-col gap-2 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void confirmPendingPayment()}
                    className="w-full py-2.5 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] disabled:opacity-60"
                  >
                    {submitting ? 'Updating Sales...' : 'Confirm QR Payment & Update Sales'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('confirmed')}
                    className="w-full py-2 border border-[#E5E0D8] text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
                  >
                    Keep Invoice Pending (Confirm Payment Later)
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 'confirmed' && confirmedOrder && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E5E0D8] p-6">
                <div
                  className={`flex items-center gap-2 mb-2 ${
                    confirmedOrder.paymentStatus === 'PAID' ? 'text-[#166534]' : 'text-[#8B1E24]'
                  }`}
                >
                  {confirmedOrder.paymentStatus === 'PAID' ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : (
                    <Clock className="w-5 h-5" />
                  )}
                  <span className="text-xs font-semibold uppercase tracking-wide">
                    {confirmedOrder.paymentStatus === 'PAID'
                      ? 'Payment Confirmed & Recorded in Sales'
                      : 'Invoice Generated · Awaiting Payment Confirmation'}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
                  Thank you, {confirmedOrder.customerName}
                </h3>
                <div className="mt-4 space-y-1.5 text-xs font-mono text-[#57534E] tabular-nums">
                  <p>Order #: {confirmedOrder.orderNumber}</p>
                  <p>Invoice #: {confirmedOrder.invoiceNumber}</p>
                  <p>Tracking Code: {confirmedOrder.trackingCode}</p>
                  <p>Payment Mode: {formatPaymentMethodLabel(confirmedOrder.paymentMethod)}</p>
                  {confirmedOrder.discountInr && confirmedOrder.discountInr > 0 && (
                    <p className="text-[#166534]">
                      Coupon ({confirmedOrder.couponCode || 'COUPON'}): -₹
                      {confirmedOrder.discountInr.toLocaleString('en-IN')}
                    </p>
                  )}
                  <p>
                    Total: ₹{confirmedOrder.totalInr.toLocaleString('en-IN')} ({confirmedOrder.paymentStatus})
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-[#E5E0D8] flex flex-col gap-2">
                  {confirmedOrder.paymentStatus === 'PENDING' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void confirmPendingPayment()}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submitting ? 'Updating Sales...' : 'Confirm QR / Cash Payment & Update Sales'}
                    </button>
                  )}
                  <div className="flex items-center border border-[#E5E0D8] bg-[#FAF8F5]">
                    <span className="px-2.5 py-2 text-xs font-mono text-[#78716C] border-r border-[#E5E0D8] flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5 text-[#8B1E24]" />
                      +91
                    </span>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Customer 10-digit mobile number"
                      className="flex-1 px-2.5 py-2 bg-white text-xs font-mono text-[#1C1917] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={() => void handleSendWhatsAppPdf(false)}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#166534] text-white text-xs font-medium hover:bg-[#14532D] disabled:opacity-60"
                  >
                    <MessageCircle className="w-4 h-4" />
                    {pdfBusy
                      ? 'Generating PDF...'
                      : `Send PDF Invoice to Mobile (${phone || confirmedContact?.phone || 'Enter #'})`}
                  </button>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handleSendWhatsAppPdf(true)}
                      className="inline-flex items-center justify-center gap-1 py-2.5 border border-[#166534] text-xs font-medium text-[#166534] hover:bg-[#F0FDF4]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share PDF
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => void handleDownloadPdf()}
                      className="inline-flex items-center justify-center gap-1 py-2.5 border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowInvoiceModal(true)}
                      className="inline-flex items-center justify-center gap-1 py-2.5 border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                    >
                      <Receipt className="w-3.5 h-3.5 text-[#8B1E24]" />
                      Preview
                    </button>
                  </div>
                  {waResult && (
                    <div className="p-2.5 bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] text-[#166534] space-y-1.5">
                      <p>
                        {waResult.mode === 'shared_pdf'
                          ? `PDF ${waResult.fileName} shared for +${waResult.targetPhone}.`
                          : waResult.pdfUrl
                            ? `PDF ${waResult.fileName} ready for +${waResult.targetPhone} with direct mobile link.`
                            : `PDF ${waResult.fileName} downloaded for +${waResult.targetPhone}.`}
                      </p>
                      <div className="flex flex-wrap items-center gap-3">
                        <a
                          href={waResult.waChatUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold underline"
                        >
                          Open WhatsApp (+{waResult.targetPhone})
                        </a>
                        <a href={waResult.smsUrl} className="font-semibold underline">
                          Send via SMS
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {emailPreview && (
                <div className="bg-white border border-[#E5E0D8] p-4">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#1C1917] mb-2">
                    <Mail className="w-3.5 h-3.5 text-[#8B1E24]" />
                    Automated Email Receipt Dispatched
                  </div>
                  <p className="text-xs text-[#57534E]">
                    Confirmation email & GST invoice summary prepared for{' '}
                    <span className="font-mono">{user?.email}</span>.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Totals */}
        {cart.length > 0 && (step === 'bag' || step === 'checkout') && (
          <div className="p-6 bg-white border-t border-[#E5E0D8] space-y-4">
            <div className="space-y-1 text-xs text-[#57534E] tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono">₹{subtotalInr.toLocaleString('en-IN')}</span>
              </div>
              {discountInr > 0 && (
                <div className="flex justify-between text-[#166534] font-medium">
                  <span>Coupon ({couponResolution.appliedCode})</span>
                  <span className="font-mono">-₹{discountInr.toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span>
                  {includeGst ? 'Handloom GST (5%)' : 'GST (Removed / 0%)'}
                  <button
                    type="button"
                    onClick={() => setIncludeGst((prev) => !prev)}
                    className="ml-2 text-[11px] font-medium text-[#8B1E24] underline underline-offset-2"
                  >
                    {includeGst ? 'Remove GST' : 'Add GST 5%'}
                  </button>
                </span>
                <span className="font-mono">₹{gstInr.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span className="font-mono">
                  {shippingInr === 0 ? 'Complimentary' : `₹${shippingInr}`}
                </span>
              </div>
              <div className="flex justify-between text-base font-semibold text-[#1C1917] pt-2 border-t border-[#E5E0D8]">
                <span>Total (INR)</span>
                <span className="font-mono">₹{totalInr.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {step === 'bag' ? (
              <button
                type="button"
                onClick={handleProceedToCheckout}
                className="w-full py-3 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] transition-colors"
              >
                Proceed to Secure Checkout
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep('bag')}
                  className="px-4 py-3 border border-[#E5E0D8] text-xs font-medium text-[#57534E]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting || !user}
                  className="flex-1 py-3 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD]"
                >
                  {submitting
                    ? 'Generating Invoice...'
                    : paymentMethod === 'UPI_QR'
                      ? 'Generate Invoice & Show UPI QR'
                      : paymentMethod === 'QR_SCAN'
                        ? 'Generate Invoice & Open QR Scan'
                        : paymentMethod === 'CASH'
                          ? cashCollectedNow
                            ? 'Confirm Cash Paid & Generate Invoice'
                            : 'Generate Cash Invoice (Pay Later)'
                          : 'Complete Order & Generate Invoice'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {showQrPayScanner && (
        <BarcodeScannerModal
          title="Scan UPI / Payment Reference"
          subtitle="Scan a payment slip or enter transaction UTR reference."
          submitLabel="Use Reference"
          onDetected={(scanned) => {
            setShowQrPayScanner(false);
            setUtrRef(scanned.slice(0, 80));
          }}
          onClose={() => setShowQrPayScanner(false)}
        />
      )}

      {showBillingBarcodeScanner && (
        <BarcodeScannerModal
          title="Scan Product Barcode for Billing"
          subtitle="Point camera at printed sticker or scan directly using a USB/Bluetooth barcode gun."
          submitLabel="Verify & Add to Bill"
          onDetected={(scanned) => {
            setShowBillingBarcodeScanner(false);
            handleVerifyAndAddBarcode(scanned);
          }}
          onClose={() => setShowBillingBarcodeScanner(false)}
        />
      )}

      {showInvoiceModal && confirmedOrder && (
        <InvoiceModal
          order={confirmedOrder}
          contact={confirmedContact}
          storeSettings={storeSettings}
          onSaveCustomerPhone={saveCustomerPhoneForOrder}
          onConfirmPayment={
            confirmedOrder.paymentStatus === 'PENDING'
              ? async (utr) => {
                  await confirmPendingPayment(utr);
                  setShowInvoiceModal(false);
                }
              : undefined
          }
          onToggleGst={
            isAdmin && confirmedOrder.paymentStatus === 'PENDING'
              ? handleToggleOrderGst
              : undefined
          }
          onClose={() => setShowInvoiceModal(false)}
        />
      )}
    </div>
  );
};
