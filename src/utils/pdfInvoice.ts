import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Order, OrderPrivateContact, StoreSettings } from '../types';

export function formatPaymentMethodLabelPdf(method: Order['paymentMethod']): string {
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

function formatRs(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-IN')}`;
}

export function buildUpiPayUri(order: Order, storeSettings: StoreSettings): string {
  const params = new URLSearchParams({
    pa: storeSettings.upiId || '7028984796@upi',
    pn: storeSettings.storeName || 'SARI-KA',
    am: String(order.totalInr),
    cu: 'INR',
    tn: `Invoice ${order.invoiceNumber}`,
  });
  return `upi://pay?${params.toString()}`;
}

async function loadImageAsPngDataUrl(src?: string): Promise<string | null> {
  if (!src) return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 2500);
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w = img.naturalWidth || 160;
        const h = img.naturalHeight || 160;
        const size = 192;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.fillStyle = '#FAF8F5';
        ctx.fillRect(0, 0, size, size);
        const scale = Math.min((size - 16) / w, (size - 16) / h);
        const drawW = w * scale;
        const drawH = h * scale;
        const dx = (size - drawW) / 2;
        const dy = (size - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        finish(canvas.toDataURL('image/png'));
      } catch {
        finish(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };

    img.src = src;
  });
}

function formatInvoiceDate(createdAt: unknown): string {
  try {
    if (createdAt && typeof createdAt === 'object' && 'toDate' in createdAt) {
      const d = (createdAt as { toDate: () => Date }).toDate();
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
    if (typeof createdAt === 'string' || typeof createdAt === 'number') {
      const d = new Date(createdAt);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      }
    }
  } catch {
    // fallback to today
  }
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export interface GeneratedInvoicePdf {
  blob: Blob;
  file: File;
  fileName: string;
}

export async function generateInvoicePdf(
  order: Order,
  storeSettings: StoreSettings,
  contact?: OrderPrivateContact | null
): Promise<GeneratedInvoicePdf> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const storeName = storeSettings.storeName || 'SARI-KA';
  const hasGst = order.gstInr > 0;
  const upiUri = buildUpiPayUri(order, storeSettings);

  const [logoPng, qrPng] = await Promise.all([
    loadImageAsPngDataUrl(storeSettings.logoUrl || '/app-logo.png'),
    QRCode.toDataURL(upiUri, {
      width: 260,
      margin: 1,
      color: {
        dark: '#1C1917',
        light: '#FFFFFF',
      },
    }).catch(() => null),
  ]);

  // Top crimson border strip
  doc.setFillColor(139, 30, 36);
  doc.rect(0, 0, pageWidth, 3.5, 'F');

  let y = 13;

  // Logo or Monogram Badge (18x18mm)
  if (logoPng) {
    doc.setDrawColor(229, 224, 216);
    doc.setFillColor(250, 248, 245);
    doc.rect(margin, y, 18, 18, 'FD');
    doc.addImage(logoPng, 'PNG', margin + 0.8, y + 0.8, 16.4, 16.4);
  } else {
    doc.setFillColor(139, 30, 36);
    doc.rect(margin, y, 18, 18, 'F');
    doc.setDrawColor(197, 155, 62);
    doc.rect(margin + 1, y + 1, 16, 16, 'S');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    const initials = storeName.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'SK';
    doc.text(initials, margin + 9, y + 11.2, { align: 'center' });
  }

  // Shop Details (left of header)
  const shopTextX = margin + 22;
  const shopMaxWidth = 96;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(139, 30, 36);
  doc.text(
    hasGst ? 'GST TAX INVOICE  |  HSN 5007' : 'RETAIL INVOICE  |  GST REMOVED (0%)',
    shopTextX,
    y + 3
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(28, 25, 23);
  doc.text(storeName, shopTextX, y + 9.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(87, 83, 78);
  const shopAddrLines = doc.splitTextToSize(storeSettings.address || '', shopMaxWidth) as string[];
  doc.text(shopAddrLines, shopTextX, y + 14);
  const shopAddrBottomY = y + 14 + shopAddrLines.length * 3.7;
  doc.text(
    `Phone: +91 ${storeSettings.phone || '7028984796'}  |  UPI: ${storeSettings.upiId || '7028984796@upi'}`,
    shopTextX,
    shopAddrBottomY
  );

  // Invoice Meta (right of header)
  const metaRightX = pageWidth - margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text(`Invoice #: ${order.invoiceNumber}`, metaRightX, y + 3.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(87, 83, 78);
  doc.text(`Order #: ${order.orderNumber}`, metaRightX, y + 8.5, { align: 'right' });
  doc.text(`Date: ${formatInvoiceDate(order.createdAt)}`, metaRightX, y + 13, { align: 'right' });
  doc.text(`Tracking: ${order.trackingCode}`, metaRightX, y + 17.5, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(order.paymentStatus === 'PAID' ? 22 : 139, order.paymentStatus === 'PAID' ? 101 : 30, order.paymentStatus === 'PAID' ? 52 : 36);
  doc.text(
    `${formatPaymentMethodLabelPdf(order.paymentMethod)}  -  ${order.paymentStatus}`,
    metaRightX,
    y + 22,
    { align: 'right' }
  );
  if (order.utrRef) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(87, 83, 78);
    doc.text(`Ref / UTR: ${order.utrRef}`, metaRightX, y + 26.5, { align: 'right' });
  }

  y = Math.max(shopAddrBottomY + 6, y + 30);

  // Divider
  doc.setDrawColor(229, 224, 216);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  // Two-column Billing Address & Shop / Delivery Card
  const colGap = 6;
  const colWidth = (contentWidth - colGap) / 2;
  const billAddrText =
    contact?.shippingAddress || 'Customer Billing / Store Counter Pickup, Satna (M.P.)';
  const billAddrLines = doc.splitTextToSize(billAddrText, colWidth - 8) as string[];
  const shopCardAddrLines = doc.splitTextToSize(storeSettings.address || '', colWidth - 8) as string[];
  const cardHeight = Math.max(
    24 + billAddrLines.length * 3.6 + (contact?.email ? 4 : 0),
    24 + shopCardAddrLines.length * 3.6
  );

  // Left card: Billed To / Bill Address
  doc.setFillColor(250, 248, 245);
  doc.setDrawColor(229, 224, 216);
  doc.rect(margin, y, colWidth, cardHeight, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(139, 30, 36);
  doc.text('BILL TO / BILLING ADDRESS', margin + 4, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text(order.customerName || 'Customer', margin + 4, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(87, 83, 78);
  doc.text(billAddrLines, margin + 4, y + 15.5);
  let billNextY = y + 15.5 + billAddrLines.length * 3.6 + 1;
  if (contact?.phone) {
    doc.text(`Phone / WhatsApp: ${contact.phone}`, margin + 4, billNextY);
    billNextY += 4;
  }
  if (contact?.email) {
    doc.text(`Email: ${contact.email}`, margin + 4, billNextY);
  }

  // Right card: Shop & Dispatch Address
  const rightColX = margin + colWidth + colGap;
  doc.setFillColor(250, 248, 245);
  doc.setDrawColor(229, 224, 216);
  doc.rect(rightColX, y, colWidth, cardHeight, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(139, 30, 36);
  doc.text('SHOP ADDRESS & DISPATCH', rightColX + 4, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text(storeName, rightColX + 4, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(87, 83, 78);
  doc.text(shopCardAddrLines, rightColX + 4, y + 15.5);
  const dispatchY = y + 15.5 + shopCardAddrLines.length * 3.6 + 1;
  doc.text(
    `Mode: ${order.deliveryType === 'SATNA_LOCAL' ? 'Satna Local Express' : 'Pan-India Courier'}`,
    rightColX + 4,
    dispatchY
  );

  y += cardHeight + 7;

  // Items Table Header
  const drawTableHeader = (startY: number) => {
    doc.setFillColor(28, 25, 23);
    doc.rect(margin, startY, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('#', margin + 3, startY + 5.3);
    doc.text('PRODUCT DETAILS (ITEM / SKU / SPECS)', margin + 11, startY + 5.3);
    doc.text('QTY', margin + 122, startY + 5.3, { align: 'right' });
    doc.text('UNIT PRICE', margin + 152, startY + 5.3, { align: 'right' });
    doc.text('AMOUNT', margin + contentWidth - 3, startY + 5.3, { align: 'right' });
    return startY + 8;
  };

  y = drawTableHeader(y);

  // Items Rows
  order.items.forEach((item, index) => {
    const specParts = [item.sku, item.color, item.size].filter(Boolean);
    const titleLines = doc.splitTextToSize(item.name, 98) as string[];
    const specText = specParts.join('  |  ');
    const specLines = specText ? (doc.splitTextToSize(specText, 98) as string[]) : [];
    const rowHeight = Math.max(11, 5 + titleLines.length * 4 + specLines.length * 3.5);

    if (y + rowHeight > pageHeight - 78) {
      doc.addPage();
      y = 16;
      y = drawTableHeader(y);
    }

    if (index % 2 === 1) {
      doc.setFillColor(250, 248, 245);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(229, 224, 216);
    doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(87, 83, 78);
    doc.text(String(index + 1), margin + 3, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(28, 25, 23);
    doc.text(titleLines, margin + 11, y + 5.3);

    if (specLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(120, 113, 108);
      doc.text(specLines, margin + 11, y + 5.3 + titleLines.length * 4);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(28, 25, 23);
    doc.text(String(item.quantity), margin + 122, y + 5.5, { align: 'right' });
    doc.text(formatRs(item.unitPriceInr), margin + 152, y + 5.5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.text(formatRs(item.unitPriceInr * item.quantity), margin + contentWidth - 3, y + 5.5, {
      align: 'right',
    });

    y += rowHeight;
  });

  y += 7;
  if (y > pageHeight - 75) {
    doc.addPage();
    y = 18;
  }

  // Bottom Row: Payment QR Box (Left) + Totals Summary (Right)
  const qrBoxWidth = 96;
  const qrBoxHeight = 40;
  doc.setFillColor(250, 248, 245);
  doc.setDrawColor(229, 224, 216);
  doc.rect(margin, y, qrBoxWidth, qrBoxHeight, 'FD');

  if (qrPng) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(229, 224, 216);
    doc.rect(margin + 3.5, y + 3.5, 33, 33, 'FD');
    doc.addImage(qrPng, 'PNG', margin + 4.5, y + 4.5, 31, 31);
  }

  const qrTextX = margin + 40;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(order.paymentStatus === 'PAID' ? 22 : 139, order.paymentStatus === 'PAID' ? 101 : 30, order.paymentStatus === 'PAID' ? 52 : 36);
  doc.text(
    order.paymentStatus === 'PAID' ? 'PAYMENT CONFIRMED (PAID)' : 'SCAN UPI QR TO PAY',
    qrTextX,
    y + 9
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(28, 25, 23);
  doc.text(formatRs(order.totalInr), qrTextX, y + 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(87, 83, 78);
  doc.text(`UPI ID: ${storeSettings.upiId || '7028984796@upi'}`, qrTextX, y + 21);
  doc.text('GPay | PhonePe | Paytm | BHIM', qrTextX, y + 25.5);
  if (order.utrRef) {
    doc.text(`UTR: ${order.utrRef}`, qrTextX, y + 30);
  } else {
    doc.text(`Ref: ${order.invoiceNumber}`, qrTextX, y + 30);
  }

  // Totals Column (Right)
  const totalsX = margin + qrBoxWidth + 8;
  const totalsRightX = pageWidth - margin;
  let ty = y + 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(87, 83, 78);
  doc.text('Subtotal', totalsX, ty);
  doc.text(formatRs(order.subtotalInr), totalsRightX, ty, { align: 'right' });
  ty += 6;

  if ((order.discountInr ?? 0) > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(22, 101, 52);
    doc.text(`Coupon (${order.couponCode || 'DISCOUNT'})`, totalsX, ty);
    doc.text(`- ${formatRs(order.discountInr ?? 0)}`, totalsRightX, ty, { align: 'right' });
    ty += 6;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(87, 83, 78);
  }

  if (hasGst) {
    doc.text('Handloom GST (5%)', totalsX, ty);
    doc.text(formatRs(order.gstInr), totalsRightX, ty, { align: 'right' });
  } else {
    doc.text('GST (Removed / Exempt)', totalsX, ty);
    doc.text('Rs. 0', totalsRightX, ty, { align: 'right' });
  }
  ty += 6;

  doc.text(
    `Delivery (${order.deliveryType === 'SATNA_LOCAL' ? 'Local' : 'Courier'})`,
    totalsX,
    ty
  );
  doc.text(
    order.shippingInr === 0 ? 'Complimentary' : formatRs(order.shippingInr),
    totalsRightX,
    ty,
    { align: 'right' }
  );
  ty += 4;

  doc.setDrawColor(28, 25, 23);
  doc.line(totalsX, ty, totalsRightX, ty);
  ty += 6.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(139, 30, 36);
  doc.text(
    `Total ${order.paymentStatus === 'PAID' ? 'Paid' : 'Due'} (INR)`,
    totalsX,
    ty
  );
  doc.text(formatRs(order.totalInr), totalsRightX, ty, { align: 'right' });

  // Return Policy Footer
  y = Math.max(y + qrBoxHeight, ty) + 10;
  doc.setDrawColor(229, 224, 216);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(120, 113, 108);
  const policyLines = doc.splitTextToSize(
    storeSettings.returnPolicy ||
      '7-Day Handloom Exchange & Return Guarantee with intact silk-mark tags and original invoice.',
    contentWidth
  ) as string[];
  doc.text(policyLines, margin, y);

  const footerY = y + policyLines.length * 3.4 + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(139, 30, 36);
  doc.text(
    `${storeName}  |  ${storeSettings.address}  |  +91 ${storeSettings.phone}`,
    pageWidth / 2,
    Math.min(pageHeight - 10, footerY),
    { align: 'center' }
  );

  const safeInvoiceNum = (order.invoiceNumber || 'INVOICE').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${storeName.replace(/[^a-zA-Z0-9_-]/g, '') || 'SARIKA'}-Invoice-${safeInvoiceNum}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });

  return { blob, file, fileName };
}

export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
