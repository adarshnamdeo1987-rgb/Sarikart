import React, { useMemo, useState } from 'react';
import { Calendar, Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { Order, StoreSettings } from '../types';
import {
  buildSalesReportSummary,
  downloadSalesReportCsv,
  downloadSalesReportPdf,
  toLocalDateKey,
  toLocalMonthKey,
} from '../utils/salesReports';

interface SalesReportsPanelProps {
  orders: Order[];
  storeSettings: StoreSettings;
  onNotify: (msg: string) => void;
}

export const SalesReportsPanel: React.FC<SalesReportsPanelProps> = ({
  orders,
  storeSettings,
  onNotify,
}) => {
  const today = useMemo(() => new Date(), []);
  const [dailyDate, setDailyDate] = useState(() => toLocalDateKey(today));
  const [monthlyMonth, setMonthlyMonth] = useState(() => toLocalMonthKey(today));

  const dailySummary = useMemo(
    () => buildSalesReportSummary(orders, 'daily', dailyDate),
    [orders, dailyDate]
  );

  const monthlySummary = useMemo(
    () => buildSalesReportSummary(orders, 'monthly', monthlyMonth),
    [orders, monthlyMonth]
  );

  const handleDownload = (mode: 'daily' | 'monthly', format: 'csv' | 'pdf') => {
    const summary = mode === 'daily' ? dailySummary : monthlySummary;
    const fileName =
      format === 'csv'
        ? downloadSalesReportCsv(summary, mode, storeSettings.storeName || 'SARI-KA')
        : downloadSalesReportPdf(summary, mode, storeSettings);
    onNotify(`Downloaded ${fileName} (${summary.totalOrders} orders).`);
  };

  return (
    <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B1E24]">
            <Download className="w-3.5 h-3.5" />
            Sales Report Downloads
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
            Daily &amp; Monthly Sales Reports
          </h2>
          <p className="text-xs text-[#57534E]">
            Export itemized order ledger, GST, coupon discounts, and payment totals in Excel (CSV) or PDF format.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily Sales Report Card */}
        <div className="border border-[#E5E0D8] bg-[#FAF8F5] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#8B1E24]" />
              <div>
                <h3 className="text-sm font-bold text-[#1C1917]">Daily Sales Report</h3>
                <p className="text-[11px] text-[#78716C]">{dailySummary.label}</p>
              </div>
            </div>
            <input
              type="date"
              aria-label="Select daily sales report date"
              value={dailyDate}
              onChange={(e) => setDailyDate(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-xs font-mono text-[#1C1917] focus:outline-none focus:border-[#8B1E24]"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">Orders</p>
              <p className="font-mono text-base font-bold text-[#1C1917] tabular-nums">
                {dailySummary.totalOrders}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">Collected</p>
              <p className="font-mono text-base font-bold text-[#166534] tabular-nums">
                ₹{Math.round(dailySummary.collectedRevenueInr).toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">Pending</p>
              <p className="font-mono text-base font-bold text-[#8B1E24] tabular-nums">
                ₹{Math.round(dailySummary.pendingAmountInr).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownload('daily', 'csv')}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Daily CSV (Excel)
            </button>
            <button
              type="button"
              onClick={() => handleDownload('daily', 'pdf')}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#8B1E24] text-white text-xs font-semibold hover:bg-[#6E171C]"
            >
              <FileText className="w-3.5 h-3.5" />
              Daily PDF Report
            </button>
          </div>
        </div>

        {/* Monthly Sales Report Card */}
        <div className="border border-[#E5E0D8] bg-[#FAF8F5] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#7E22CE]" />
              <div>
                <h3 className="text-sm font-bold text-[#1C1917]">Monthly Sales Report</h3>
                <p className="text-[11px] text-[#78716C]">{monthlySummary.label}</p>
              </div>
            </div>
            <input
              type="month"
              aria-label="Select monthly sales report month"
              value={monthlyMonth}
              onChange={(e) => setMonthlyMonth(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-xs font-mono text-[#1C1917] focus:outline-none focus:border-[#7E22CE]"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">Orders</p>
              <p className="font-mono text-base font-bold text-[#1C1917] tabular-nums">
                {monthlySummary.totalOrders}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">Collected</p>
              <p className="font-mono text-base font-bold text-[#166534] tabular-nums">
                ₹{Math.round(monthlySummary.collectedRevenueInr).toLocaleString('en-IN')}
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D8] p-2.5">
              <p className="text-[10px] text-[#78716C]">GST / Disc.</p>
              <p className="font-mono text-xs font-bold text-[#1C1917] tabular-nums leading-tight mt-0.5">
                ₹{Math.round(monthlySummary.totalGstInr).toLocaleString('en-IN')} / ₹
                {Math.round(monthlySummary.totalDiscountInr).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownload('monthly', 'csv')}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Monthly CSV (Excel)
            </button>
            <button
              type="button"
              onClick={() => handleDownload('monthly', 'pdf')}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#7E22CE] text-white text-xs font-semibold hover:bg-[#6B21A8]"
            >
              <FileText className="w-3.5 h-3.5" />
              Monthly PDF Report
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
