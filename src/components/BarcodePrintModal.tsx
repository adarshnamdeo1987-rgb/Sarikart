import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Printer, Tag, X } from 'lucide-react';
import type { Product, StoreSettings } from '../types';
import { SvgBarcode } from './BarcodeWidget';
import {
  expandProductsForLabels,
  generateBarcodeLabelsPdf,
  type LabelCopyMode,
} from '../utils/pdfBarcodeLabels';
import { downloadPdfBlob } from '../utils/pdfInvoice';

interface BarcodePrintModalProps {
  open: boolean;
  products: Product[];
  storeSettings: StoreSettings;
  title?: string;
  onClose: () => void;
}

const COPY_OPTIONS: Array<{ value: LabelCopyMode; label: string }> = [
  { value: '1', label: '1 sticker / item' },
  { value: '2', label: '2 stickers / item' },
  { value: '4', label: '4 stickers / item' },
  { value: 'stock', label: 'Match stock qty' },
];

export const BarcodePrintModal: React.FC<BarcodePrintModalProps> = ({
  open,
  products,
  storeSettings,
  title = 'Printable Product Barcode Labels (Code-128B)',
  onClose,
}) => {
  const [copyMode, setCopyMode] = useState<LabelCopyMode>('1');
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-barcodes');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-barcodes');
    };
  }, []);

  const labels = useMemo(
    () => expandProductsForLabels(products, copyMode),
    [products, copyMode]
  );

  const pageCount = Math.max(1, Math.ceil(labels.length / 24));

  if (!open || products.length === 0) return null;

  const handleDownloadPdf = () => {
    const { blob, fileName, labelCount } = generateBarcodeLabelsPdf(
      products,
      storeSettings,
      copyMode
    );
    downloadPdfBlob(blob, fileName);
    setPdfNotice(`Downloaded ${fileName} (${labelCount} sticker${labelCount === 1 ? '' : 's'} on A4 sheet).`);
  };

  const handlePrintSheet = () => {
    document.body.classList.add('printing-barcodes');
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  return createPortal(
    <div className="barcode-print-portal fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="barcode-print-shell w-full max-w-5xl bg-[#FAF8F5] border border-[#E5E0D8] max-h-[92vh] flex flex-col">
        {/* Controls Header (hidden when printing) */}
        <div className="no-print bg-white border-b border-[#E5E0D8] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#8B1E24]" />
              <h2 className="font-display text-2xl font-semibold text-[#1C1917]">{title}</h2>
            </div>
            <p className="text-xs text-[#57534E] mt-0.5 tabular-nums">
              {products.length} product{products.length === 1 ? '' : 's'} selected ·{' '}
              {labels.length} printable sticker{labels.length === 1 ? '' : 's'} · {pageCount} A4{' '}
              {pageCount === 1 ? 'page' : 'pages'} (3×8 grid)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={copyMode}
              onChange={(e) => {
                setCopyMode(e.target.value as LabelCopyMode);
                setPdfNotice(null);
              }}
              aria-label="Stickers per product"
              className="px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917]"
            >
              {COPY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Download A4 Barcode PDF
            </button>

            <button
              type="button"
              onClick={handlePrintSheet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#1C1917] bg-white text-[#1C1917] text-xs font-medium hover:bg-[#1C1917] hover:text-white whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Stickers
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close barcode print modal"
              className="p-2 text-[#57534E] hover:text-[#1C1917]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {pdfNotice && (
          <div className="no-print px-5 py-2.5 bg-[#F0FDF4] border-b border-[#BBF7D0] text-xs text-[#166534]">
            {pdfNotice}
          </div>
        )}

        {/* Printable Sticker Grid */}
        <div className="barcode-print-sheet flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {labels.map((entry, idx) => {
              const p = entry.product;
              const code = p.barcode || p.sku;
              const meta = [
                p.category || 'Saree',
                p.colors?.[0] || p.color || '',
                p.sizes?.[0] || p.size || '',
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={`${p.id}_${idx}`}
                  className="bg-white border border-dashed border-[#D6D3CD] p-3 flex flex-col justify-between break-inside-avoid"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#F2EFE9] pb-1.5 mb-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-[#8B1E24]">
                      {storeSettings.storeName || 'SARI-KA'}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#1C1917] tabular-nums">
                      ₹{Math.round(p.priceInr).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="mb-2">
                    <p className="text-xs font-semibold text-[#1C1917] line-clamp-1">{p.name}</p>
                    <p className="text-[10px] text-[#78716C] line-clamp-1 mt-0.5">{meta}</p>
                  </div>

                  <div className="flex justify-center py-1 bg-white">
                    <SvgBarcode code={code} height={36} />
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono text-[#78716C] pt-1.5 mt-1 border-t border-[#F2EFE9] tabular-nums">
                    <span>SKU: {p.sku}</span>
                    {p.mrpInr && p.mrpInr > p.priceInr ? (
                      <span>MRP ₹{Math.round(p.mrpInr).toLocaleString('en-IN')}</span>
                    ) : (
                      <span>
                        Tag {entry.copyNumber}/{entry.totalCopies}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
