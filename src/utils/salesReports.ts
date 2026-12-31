import { jsPDF } from 'jspdf';
import type { Order, StoreSettings } from '../types';
import { downloadPdfBlob } from './pdfInvoice';

export interface SalesReportSummary {
  label: string;
  periodKey: string;
  orders: Order[];
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  grossSubtotalInr: number;
  totalDiscountInr: number;
  totalGstInr: number;
  totalShippingInr: number;
  totalBilledInr: number;
  collectedRevenueInr: number;
  pendingAmountInr: number;
  byPaymentMethod: Record<string, { count: number; totalInr: number }>;
}

export function extractOrderDate(createdAt: unknown): Date | null {
  if (!createdAt) return null;
  try {
    if (typeof createdAt === 'object' && createdAt !== null && 'toDate' in createdAt) {
      const d = (createdAt as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof createdAt === 'string' || typeof createdAt === 'number') {
      const d = new Date(createdAt);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof createdAt === 'object' && createdAt !== null && 'seconds' in createdAt) {
      const secs = Number((createdAt as { seconds: number }).seconds);
      if (Number.isFinite(secs)) return new Date(secs * 1000);
    }
  } catch {
    return null;
  }
  return null;
}

export function toLocalDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toLocalMonthKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function buildSalesReportSummary(
  orders: Order[],
  mode: 'daily' | 'monthly',
  periodKey: string
): SalesReportSummary {
  const filtered = orders.filter((order) => {
    const dt = extractOrderDate(order.createdAt);
    if (!dt) return false;
    return mode === 'daily'
      ? toLocalDateKey(dt) === periodKey
      : toLocalMonthKey(dt) === periodKey;
  });

  const sorted = [...filtered].sort((a, b) => {
    const ta = extractOrderDate(a.createdAt)?.getTime() || 0;
    const tb = extractOrderDate(b.createdAt)?.getTime() || 0;
    return tb - ta;
  });

  let paidOrders = 0;
  let pendingOrders = 0;
  let grossSubtotalInr = 0;
  let totalDiscountInr = 0;
  let totalGstInr = 0;
  let totalShippingInr = 0;
  let totalBilledInr = 0;
  let collectedRevenueInr = 0;
  let pendingAmountInr = 0;
  const byPaymentMethod: Record<string, { count: number; totalInr: number }> = {};

  for (const order of sorted) {
    grossSubtotalInr += Number(order.subtotalInr) || 0;
    totalDiscountInr += Number(order.discountInr) || 0;
    totalGstInr += Number(order.gstInr) || 0;
    totalShippingInr += Number(order.shippingInr) || 0;
    totalBilledInr += Number(order.totalInr) || 0;

    if (order.paymentStatus === 'PAID') {
      paidOrders += 1;
      collectedRevenueInr += Number(order.totalInr) || 0;
    } else if (order.paymentStatus === 'PENDING') {
      pendingOrders += 1;
      pendingAmountInr += Number(order.totalInr) || 0;
    }

    const method = order.paymentMethod || 'UPI_QR';
    if (!byPaymentMethod[method]) {
      byPaymentMethod[method] = { count: 0, totalInr: 0 };
    }
    byPaymentMethod[method].count += 1;
    byPaymentMethod[method].totalInr += Number(order.totalInr) || 0;
  }

  let label = periodKey;
  if (mode === 'daily') {
    const d = new Date(`${periodKey}T00:00:00`);
    if (!Number.isNaN(d.getTime())) {
      label = d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  } else {
    const d = new Date(`${periodKey}-01T00:00:00`);
    if (!Number.isNaN(d.getTime())) {
      label = d.toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      });
    }
  }

  return {
    label,
    periodKey,
    orders: sorted,
    totalOrders: sorted.length,
    paidOrders,
    pendingOrders,
    grossSubtotalInr,
    totalDiscountInr,
    totalGstInr,
    totalShippingInr,
    totalBilledInr,
    collectedRevenueInr,
    pendingAmountInr,
    byPaymentMethod,
  };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (s.includes(',') || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadSalesReportCsv(
  summary: SalesReportSummary,
  mode: 'daily' | 'monthly',
  storeName: string
): string {
  const header = [
    'Date',
    'Invoice No',
    'Order No',
    'Customer',
    'Items',
    'Subtotal (INR)',
    'Discount (INR)',
    'Coupon',
    'GST (INR)',
    'Shipping (INR)',
    'Total (INR)',
    'Payment Method',
    'Payment Status',
    'Order Status',
    'Delivery Type',
  ];

  const rows = summary.orders.map((order) => {
    const dt = extractOrderDate(order.createdAt);
    const dateStr = dt
      ? dt.toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    const itemSummary = order.items
      .map((it) => `${it.name} x${it.quantity}`)
      .join('; ');
    return [
      dateStr,
      order.invoiceNumber,
      order.orderNumber,
      order.customerName,
      itemSummary,
      order.subtotalInr,
      order.discountInr || 0,
      order.couponCode || '',
      order.gstInr,
      order.shippingInr,
      order.totalInr,
      order.paymentMethod,
      order.paymentStatus,
      order.orderStatus,
      order.deliveryType,
    ]
      .map(csvCell)
      .join(',');
  });

  const footer = [
    '',
    'TOTAL',
    `${summary.totalOrders} orders`,
    '',
    `${summary.paidOrders} paid / ${summary.pendingOrders} pending`,
    summary.grossSubtotalInr,
    summary.totalDiscountInr,
    '',
    summary.totalGstInr,
    summary.totalShippingInr,
    summary.totalBilledInr,
    '',
    `Collected: ${summary.collectedRevenueInr}`,
    `Pending: ${summary.pendingAmountInr}`,
    '',
  ]
    .map(csvCell)
    .join(',');

  const titleLine = `${csvCell(`${storeName || 'SARI-KA'} ${mode === 'daily' ? 'Daily' : 'Monthly'} Sales Report — ${summary.label}`)}`;
  const csvContent = `\uFEFF${titleLine}\n${header.join(',')}\n${rows.join('\n')}\n${footer}\n`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const safeSlug = (storeName || 'sarika').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fileName = `${safeSlug}-${mode}-sales-${summary.periodKey}.csv`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}

export function downloadSalesReportPdf(
  summary: SalesReportSummary,
  mode: 'daily' | 'monthly',
  storeSettings: StoreSettings
): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const pageH = 210;
  const margin = 12;

  // Header band
  doc.setFillColor(139, 30, 36);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(storeSettings.storeName || 'SARI-KA', margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(storeSettings.address || 'Satna (M.P.) 485001', margin, 18);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    `${mode === 'daily' ? 'DAILY' : 'MONTHLY'} SALES REPORT`,
    pageW - margin,
    11,
    { align: 'right' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Period: ${summary.label}`, pageW - margin, 18, { align: 'right' });

  // KPI strip
  let y = 32;
  const kpis = [
    { label: 'Total Orders', value: String(summary.totalOrders) },
    { label: 'Paid Orders', value: String(summary.paidOrders) },
    { label: 'Collected (INR)', value: `Rs. ${Math.round(summary.collectedRevenueInr).toLocaleString('en-IN')}` },
    { label: 'Pending (INR)', value: `Rs. ${Math.round(summary.pendingAmountInr).toLocaleString('en-IN')}` },
    { label: 'Discounts (INR)', value: `Rs. ${Math.round(summary.totalDiscountInr).toLocaleString('en-IN')}` },
    { label: 'GST (INR)', value: `Rs. ${Math.round(summary.totalGstInr).toLocaleString('en-IN')}` },
  ];
  const cardW = (pageW - margin * 2 - 5 * 3) / 6;
  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (cardW + 3);
    doc.setFillColor(250, 248, 245);
    doc.setDrawColor(229, 224, 216);
    doc.rect(x, y, cardW, 16, 'FD');
    doc.setTextColor(120, 113, 108);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text(kpi.label, x + 3, y + 6);
    doc.setTextColor(28, 25, 23);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(kpi.value, x + 3, y + 12.5);
  });

  // Table header
  y += 23;
  const cols = [
    { title: 'Date', x: margin, w: 28 },
    { title: 'Invoice', x: margin + 28, w: 34 },
    { title: 'Customer', x: margin + 62, w: 42 },
    { title: 'Items', x: margin + 104, w: 58 },
    { title: 'Method', x: margin + 162, w: 24 },
    { title: 'Status', x: margin + 186, w: 24 },
    { title: 'Disc.', x: margin + 210, w: 20 },
    { title: 'GST', x: margin + 230, w: 18 },
    { title: 'Total (INR)', x: margin + 248, w: 25 },
  ];

  const drawTableHeader = (currY: number) => {
    doc.setFillColor(28, 25, 23);
    doc.rect(margin, currY, pageW - margin * 2, 7.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    cols.forEach((c) => {
      doc.text(c.title, c.x + 1.5, currY + 5);
    });
  };

  drawTableHeader(y);
  y += 9;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);

  if (summary.orders.length === 0) {
    doc.setTextColor(120, 113, 108);
    doc.text(`No orders recorded for ${summary.label}.`, margin + 2, y + 6);
  } else {
    summary.orders.forEach((order, i) => {
      if (y > pageH - 18) {
        doc.addPage();
        y = 14;
        drawTableHeader(y);
        y += 9;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
      }
      if (i % 2 === 1) {
        doc.setFillColor(250, 248, 245);
        doc.rect(margin, y - 4, pageW - margin * 2, 6.8, 'F');
      }
      doc.setTextColor(28, 25, 23);
      const dt = extractOrderDate(order.createdAt);
      const dtText = dt
        ? dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })
        : '-';
      const itemsText = order.items
        .map((it) => `${it.name} (${it.quantity})`)
        .join(', ')
        .slice(0, 38);

      doc.text(dtText, cols[0].x + 1.5, y);
      doc.text((order.invoiceNumber || '').slice(0, 18), cols[1].x + 1.5, y);
      doc.text((order.customerName || '').slice(0, 22), cols[2].x + 1.5, y);
      doc.text(itemsText, cols[3].x + 1.5, y);
      doc.text(String(order.paymentMethod || '').slice(0, 10), cols[4].x + 1.5, y);
      doc.text(String(order.paymentStatus || ''), cols[5].x + 1.5, y);
      doc.text(String(Math.round(order.discountInr || 0)), cols[6].x + 1.5, y);
      doc.text(String(Math.round(order.gstInr || 0)), cols[7].x + 1.5, y);
      doc.text(Math.round(order.totalInr || 0).toLocaleString('en-IN'), cols[8].x + 1.5, y);
      y += 6.8;
    });
  }

  // Footer summary
  doc.setDrawColor(229, 224, 216);
  doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
  doc.setFontSize(7.5);
  doc.setTextColor(120, 113, 108);
  doc.text(
    `Generated on ${new Date().toLocaleString('en-IN')} · ${storeSettings.storeName || 'SARI-KA'} · +91 ${storeSettings.phone || '7028984796'}`,
    margin,
    pageH - 7
  );
  doc.text(
    `Total Billed: Rs. ${Math.round(summary.totalBilledInr).toLocaleString('en-IN')}`,
    pageW - margin,
    pageH - 7,
    { align: 'right' }
  );

  const safeSlug = (storeSettings.storeName || 'sarika')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  const fileName = `${safeSlug}-${mode}-sales-${summary.periodKey}.pdf`;
  const blob = doc.output('blob');
  downloadPdfBlob(blob, fileName);
  return fileName;
}
