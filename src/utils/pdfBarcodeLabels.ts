import { jsPDF } from 'jspdf';
import type { Product, StoreSettings } from '../types';
import { encodeCode128B } from './code128';

export type LabelCopyMode = '1' | '2' | '4' | 'stock';

export interface ExpandedLabelItem {
  product: Product;
  copyNumber: number;
  totalCopies: number;
}

export function expandProductsForLabels(
  products: Product[],
  mode: LabelCopyMode
): ExpandedLabelItem[] {
  const result: ExpandedLabelItem[] = [];
  products.forEach((product) => {
    const count =
      mode === 'stock'
        ? Math.max(1, Math.min(24, Math.floor(product.stock || 1)))
        : Number(mode);
    for (let i = 1; i <= count; i++) {
      result.push({ product, copyNumber: i, totalCopies: count });
    }
  });
  return result;
}

export function generateBarcodeLabelsPdf(
  products: Product[],
  storeSettings: StoreSettings,
  copyMode: LabelCopyMode = '1'
): { blob: Blob; fileName: string; labelCount: number } {
  const labels = expandProductsForLabels(products, copyMode);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // A4: 210 x 297 mm -> 3 columns x 8 rows = 24 labels per page
  const marginX = 8;
  const marginY = 10;
  const colGap = 4;
  const rowGap = 3;
  const cols = 3;
  const rows = 8;
  const labelW = (210 - marginX * 2 - colGap * (cols - 1)) / cols; // ~62mm
  const labelH = (297 - marginY * 2 - rowGap * (rows - 1)) / rows; // ~32mm
  const perPage = cols * rows;

  const storeName = (storeSettings.storeName || 'SARI-KA').toUpperCase();

  labels.forEach((entry, index) => {
    if (index > 0 && index % perPage === 0) {
      doc.addPage();
    }

    const posOnPage = index % perPage;
    const col = posOnPage % cols;
    const row = Math.floor(posOnPage / cols);
    const x = marginX + col * (labelW + colGap);
    const y = marginY + row * (labelH + rowGap);
    const p = entry.product;

    // Sticker outline (light cut guide)
    doc.setDrawColor(210, 204, 194);
    doc.setLineWidth(0.25);
    doc.rect(x, y, labelW, labelH);

    // Top store strip
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(139, 30, 36);
    doc.text(storeName, x + 2.5, y + 4.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(28, 25, 23);
    doc.text(`Rs. ${Math.round(p.priceInr).toLocaleString('en-IN')}`, x + labelW - 2.5, y + 4.2, {
      align: 'right',
    });

    // Product title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(28, 25, 23);
    const titleLine = doc.splitTextToSize(p.name, labelW - 5)[0] || p.name;
    doc.text(titleLine, x + 2.5, y + 8.2);

    // Category / Color / Size metadata
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(87, 83, 78);
    const metaParts = [
      p.category || 'Saree',
      p.colors?.[0] || p.color || '',
      p.sizes?.[0] || p.size || '',
    ].filter(Boolean);
    const metaLine = doc.splitTextToSize(metaParts.join(' | '), labelW - 5)[0] || '';
    doc.text(metaLine, x + 2.5, y + 11.4);

    // Genuine scannable Code-128B bars
    const code = p.barcode || p.sku;
    const encoded = encodeCode128B(code);
    const barAreaX = x + 3;
    const barAreaW = labelW - 6;
    const barY = y + 13.2;
    const barH = 12.2;
    const moduleW = barAreaW / encoded.totalModules;

    doc.setFillColor(255, 255, 255);
    doc.rect(barAreaX, barY, barAreaW, barH, 'F');
    doc.setFillColor(18, 18, 18);
    encoded.bars.forEach((b) => {
      doc.rect(barAreaX + b.x * moduleW, barY + 0.5, b.w * moduleW, barH - 1, 'F');
    });

    // Barcode human-readable text & SKU
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(28, 25, 23);
    doc.text(code, x + labelW / 2, y + 28.2, { align: 'center' });

    doc.setFont('courier', 'normal');
    doc.setFontSize(5.4);
    doc.setTextColor(120, 113, 108);
    doc.text(`SKU: ${p.sku}`, x + 2.5, y + 30.8);
    if (p.mrpInr && p.mrpInr > p.priceInr) {
      doc.text(`MRP Rs.${Math.round(p.mrpInr).toLocaleString('en-IN')}`, x + labelW - 2.5, y + 30.8, {
        align: 'right',
      });
    }
  });

  const blob = doc.output('blob');
  const fileName =
    products.length === 1
      ? `${products[0].sku}-barcode-labels.pdf`
      : `SARI-KA-all-product-barcodes-${Date.now().toString().slice(-4)}.pdf`;

  return {
    blob,
    fileName,
    labelCount: labels.length,
  };
}
