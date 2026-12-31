import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  CreditCard,
  FileDown,
  Package,
  Radio,
  Receipt,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { extractOrderDate, downloadSalesReportPdf, buildSalesReportSummary, toLocalMonthKey } from '../utils/salesReports';
import type { Order, Product, StoreSettings } from '../types';
import type { AdminTab } from './AdminDashboardView';

interface ErpExecutiveDashboardProps {
  products: Product[];
  orders: Order[];
  storeSettings: StoreSettings;
  availableCatalogs: string[];
  annualTargetInr: number;
  onAnnualTargetChange: (next: number) => void;
  onNavigateTab: (tab: AdminTab) => void;
  onNotify: (msg: string) => void;
}

type PeriodFilter = 'all' | 'year' | 'month' | '30d' | 'today';
type ChannelFilter = 'all' | 'SATNA_LOCAL' | 'COURIER';

const DONUT_COLORS = ['#FF7A18', '#2563EB', '#06B6D4', '#F59E0B', '#64748B', '#22C55E', '#A855F7'];
const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function formatCompactInr(amount: number): string {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)}Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)}L`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}K`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

const RingGauge: React.FC<{ percent: number; color: string; label?: string }> = ({
  percent,
  color,
  label,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 20;
  const c = 2 * Math.PI * r;
  const dash = c - (clamped / 100) * c;
  return (
    <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
      <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={r} fill="none" stroke="#1E293B" strokeWidth="4.5" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={dash}
        />
      </svg>
      <span className="absolute text-[9px] font-mono font-bold text-white">
        {label ?? `${clamped}%`}
      </span>
    </div>
  );
};

export const ErpExecutiveDashboard: React.FC<ErpExecutiveDashboardProps> = ({
  products,
  orders,
  storeSettings,
  availableCatalogs,
  annualTargetInr,
  onAnnualTargetChange,
  onNavigateTab,
  onNotify,
}) => {
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const [catalogFilter, setCatalogFilter] = useState<string>('ALL');

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const filteredOrders = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    return orders.filter((ord) => {
      if (channel !== 'all' && ord.deliveryType !== channel) return false;
      const d = extractOrderDate(ord);
      if (period === 'today' && d && d.getTime() < startOfToday) return false;
      if (period === '30d' && d && d.getTime() < thirtyDaysAgo) return false;
      if (
        period === 'month' &&
        d &&
        (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear())
      ) {
        return false;
      }
      if (period === 'year' && d && d.getFullYear() !== now.getFullYear()) return false;

      if (catalogFilter !== 'ALL') {
        const matchesCatalog = (ord.items || []).some((item) => {
          const prod = productById.get(item.productId);
          return (prod?.category || 'Saree') === catalogFilter;
        });
        if (!matchesCatalog) return false;
      }
      return true;
    });
  }, [orders, period, channel, catalogFilter, productById]);

  const filteredProducts = useMemo(() => {
    if (catalogFilter === 'ALL') return products;
    return products.filter((p) => (p.category || 'Saree') === catalogFilter);
  }, [products, catalogFilter]);

  const bi = useMemo(() => {
    const paidOrders = filteredOrders.filter((o) => o.paymentStatus === 'PAID');
    const pendingOrders = filteredOrders.filter((o) => o.paymentStatus === 'PENDING');
    const returnOrders = filteredOrders.filter(
      (o) => o.orderStatus === 'RETURN_REQUESTED' || o.orderStatus === 'RETURNED'
    );

    const netRevenue = paidOrders.reduce((s, o) => s + (o.totalInr || 0), 0);
    const pendingAmount = pendingOrders.reduce((s, o) => s + (o.totalInr || 0), 0);
    const paidRate = filteredOrders.length
      ? Math.round((paidOrders.length / filteredOrders.length) * 100)
      : 0;
    const avgOrderValue = paidOrders.length ? Math.round(netRevenue / paidOrders.length) : 0;

    let unitsSold = 0;
    const productRevenue = new Map<string, { name: string; revenue: number; units: number }>();
    const catalogRevenue = new Map<string, number>();

    paidOrders.forEach((ord) => {
      (ord.items || []).forEach((item) => {
        const prod = productById.get(item.productId);
        const cat = prod?.category || 'Saree';
        const lineRev = (item.unitPriceInr || 0) * (item.quantity || 1);
        unitsSold += item.quantity || 1;
        catalogRevenue.set(cat, (catalogRevenue.get(cat) || 0) + lineRev);
        const prev = productRevenue.get(item.productId) || {
          name: item.name,
          revenue: 0,
          units: 0,
        };
        productRevenue.set(item.productId, {
          name: item.name,
          revenue: prev.revenue + lineRev,
          units: prev.units + (item.quantity || 1),
        });
      });
    });

    const totalStockUnits = filteredProducts.reduce((s, p) => s + (p.stock || 0), 0);
    const lowStockProducts = filteredProducts.filter((p) => (p.stock || 0) <= 5);
    const healthyStockPct = filteredProducts.length
      ? Math.round(((filteredProducts.length - lowStockProducts.length) / filteredProducts.length) * 100)
      : 100;

    // Catalog stats table (combine real sales revenue + active inventory stats)
    const catalogRows = availableCatalogs
      .map((cat) => {
        const catProds = products.filter((p) => (p.category || 'Saree') === cat);
        const catStock = catProds.reduce((s, p) => s + (p.stock || 0), 0);
        const invValue = catProds.reduce((s, p) => s + (p.priceInr || 0) * (p.stock || 0), 0);
        const rev = catalogRevenue.get(cat) || 0;
        return {
          category: cat,
          skus: catProds.length,
          stock: catStock,
          revenue: rev,
          inventoryValue: invValue,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.inventoryValue - a.inventoryValue);

    const hasRealRev = catalogRows.some((r) => r.revenue > 0);
    const metricTotal = hasRealRev
      ? catalogRows.reduce((s, r) => s + r.revenue, 0)
      : Math.max(1, catalogRows.reduce((s, r) => s + r.inventoryValue, 0));

    const maxBarVal = Math.max(
      1,
      ...catalogRows.map((r) => (hasRealRev ? r.revenue : r.inventoryValue))
    );

    // Price-band mix by category group (Luxury > ₹15k, Mid ₹5k-₹15k, Entry < ₹5k)
    const activeCatalogSubset = catalogRows.slice(0, 4);
    const priceBands = activeCatalogSubset.map((row) => {
      const catProds = products.filter((p) => (p.category || 'Saree') === row.category);
      const total = Math.max(1, catProds.length);
      const luxury = catProds.filter((p) => (p.priceInr || 0) >= 15000).length;
      const mid = catProds.filter((p) => (p.priceInr || 0) >= 5000 && (p.priceInr || 0) < 15000).length;
      const entry = catProds.filter((p) => (p.priceInr || 0) < 5000).length;
      return {
        label: row.category.length > 10 ? row.category.slice(0, 9) + '…' : row.category,
        fullLabel: row.category,
        luxuryPct: catProds.length ? Math.round((luxury / total) * 100) : 0,
        midPct: catProds.length ? Math.round((mid / total) * 100) : 0,
        entryPct: catProds.length ? Math.round((entry / total) * 100) : 0,
      };
    });

    // Monthly revenue trajectory (Jan-Dec of current year)
    const monthlyTotals = Array(12).fill(0) as number[];
    paidOrders.forEach((ord) => {
      const d = extractOrderDate(ord);
      if (d) {
        monthlyTotals[d.getMonth()] += ord.totalInr || 0;
      }
    });
    const peakVal = Math.max(...monthlyTotals, 0);
    const peakIdx = monthlyTotals.indexOf(peakVal);
    const avgMonthly = Math.round(
      monthlyTotals.reduce((a, b) => a + b, 0) / Math.max(1, monthlyTotals.filter((v) => v > 0).length)
    );

    // Payment channel mix
    const channelTotals = new Map<string, number>();
    filteredOrders.forEach((ord) => {
      const key =
        ord.paymentMethod === 'UPI_QR' || ord.paymentMethod === 'QR_SCAN'
          ? 'UPI QR'
          : ord.paymentMethod === 'CASH'
            ? 'Cash Counter'
            : ord.paymentMethod === 'CARD'
              ? 'Card POS'
              : 'COD';
      channelTotals.set(key, (channelTotals.get(key) || 0) + (ord.totalInr || 0));
    });
    const channelSum = Math.max(1, Array.from(channelTotals.values()).reduce((a, b) => a + b, 0));
    const channelRows = ['UPI QR', 'Cash Counter', 'Card POS', 'COD'].map((name) => ({
      name,
      amount: channelTotals.get(name) || 0,
      pct: Math.round(((channelTotals.get(name) || 0) / channelSum) * 100),
    }));

    const topProductEntry =
      Array.from(productRevenue.values()).sort((a, b) => b.revenue - a.revenue)[0] || null;
    const topProductFallback = [...filteredProducts].sort(
      (a, b) => (b.priceInr || 0) - (a.priceInr || 0)
    )[0];

    const targetPct = annualTargetInr > 0 ? Math.min(100, (netRevenue / annualTargetInr) * 100) : 0;

    return {
      paidOrdersCount: paidOrders.length,
      pendingCount: pendingOrders.length,
      returnCount: returnOrders.length,
      netRevenue,
      pendingAmount,
      paidRate,
      avgOrderValue,
      unitsSold,
      totalStockUnits,
      lowStockProducts,
      healthyStockPct,
      catalogRows,
      hasRealRev,
      metricTotal,
      maxBarVal,
      priceBands,
      monthlyTotals,
      peakVal,
      peakIdx,
      avgMonthly,
      channelRows,
      topProductEntry,
      topProductFallback,
      targetPct,
      topCatalog: catalogRows[0],
      topCatalogShare: catalogRows[0]
        ? Math.round(
            (((hasRealRev ? catalogRows[0].revenue : catalogRows[0].inventoryValue) || 0) /
              metricTotal) *
              100
          )
        : 0,
    };
  }, [filteredOrders, filteredProducts, products, availableCatalogs, productById, annualTargetInr]);

  const handleExportPdf = () => {
    const monthKey = toLocalMonthKey(new Date());
    const summary = buildSalesReportSummary(orders, 'monthly', monthKey);
    downloadSalesReportPdf(summary, 'monthly', storeSettings);
    onNotify(`Exported executive sales PDF report (${monthKey}).`);
  };

  // Build SVG Donut arcs
  const donutSlices = useMemo(() => {
    const top = bi.catalogRows.slice(0, 5);
    let offset = 0;
    const r = 46;
    const circ = 2 * Math.PI * r;
    return top.map((row, idx) => {
      const val = bi.hasRealRev ? row.revenue : row.inventoryValue;
      const share = bi.metricTotal > 0 ? val / bi.metricTotal : 0;
      const len = share * circ;
      const slice = {
        ...row,
        val,
        pct: Math.round(share * 1000) / 10,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dasharray: `${len} ${circ}`,
        dashoffset: -offset,
      };
      offset += len;
      return slice;
    });
  }, [bi]);

  // Build SVG Trajectory chart points
  const chartGeom = useMemo(() => {
    const w = 420;
    const h = 150;
    const padX = 20;
    const padY = 18;
    const maxVal = Math.max(1000, ...bi.monthlyTotals);
    const pts = bi.monthlyTotals.map((val, i) => {
      const x = padX + (i / 11) * (w - padX * 2);
      const y = h - padY - (val / maxVal) * (h - padY * 2);
      return { x, y, val, label: MONTHS_SHORT[i] };
    });
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x} ${h - padY} L ${pts[0].x} ${h - padY} Z`;
    return { w, h, pts, linePath, areaPath, maxVal };
  }, [bi.monthlyTotals]);

  const feeThreshold = storeSettings.proSuite?.orderFeeThreshold ?? 1000;
  const freeOrdersLeft = Math.max(0, feeThreshold - orders.length);

  return (
    <div className="bg-[#090E1A] text-[#E2E8F0] border border-[#1E293B] p-4 sm:p-5 space-y-4">
      {/* Top Executive Header & Real Interactive Filter Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-[#1E293B] pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold tracking-wide text-white uppercase">
            {storeSettings.storeName || 'SARI-KA'} Sales &amp; Catalog Intelligence Dashboard
          </h2>
          <p className="text-[11px] text-[#94A3B8] mt-0.5">
            Satna Boutique Operations · Live Orders, Inventory &amp; Revenue Telemetry
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter Period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodFilter)}
            className="bg-[#111827] border border-[#334155] text-[#F8FAFC] text-[11px] font-medium px-2.5 py-2 rounded-sm"
          >
            <option value="all">Period: All Time</option>
            <option value="year">Period: This Year</option>
            <option value="month">Period: This Month</option>
            <option value="30d">Period: Last 30 Days</option>
            <option value="today">Period: Today</option>
          </select>

          <select
            aria-label="Filter Channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as ChannelFilter)}
            className="bg-[#111827] border border-[#334155] text-[#F8FAFC] text-[11px] font-medium px-2.5 py-2 rounded-sm"
          >
            <option value="all">Channel: All Orders</option>
            <option value="SATNA_LOCAL">Channel: Satna Local</option>
            <option value="COURIER">Channel: Pan-India Courier</option>
          </select>

          <select
            aria-label="Filter Catalog"
            value={catalogFilter}
            onChange={(e) => setCatalogFilter(e.target.value)}
            className="bg-[#111827] border border-[#334155] text-[#F8FAFC] text-[11px] font-medium px-2.5 py-2 rounded-sm"
          >
            <option value="ALL">Catalog: All ({availableCatalogs.length})</option>
            {availableCatalogs.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 bg-[#FF7A18] hover:bg-[#EA690C] text-white text-xs font-bold px-3.5 py-2 rounded-sm transition-colors whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Row 1: 7 KPI Ring & Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
        <div className="bg-[#101726] border border-[#1E293B] p-3 flex items-center gap-2.5 min-w-0">
          <RingGauge percent={bi.targetPct} color="#FF7A18" />
          <div className="min-w-0">
            <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Net Revenue</p>
            <p className="font-mono text-sm font-bold text-white truncate">
              {formatCompactInr(bi.netRevenue)}
            </p>
            <p className="text-[9px] text-[#34D399] truncate">
              Target: {formatCompactInr(annualTargetInr)}
            </p>
          </div>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex items-center gap-2.5 min-w-0">
          <RingGauge percent={bi.topCatalogShare} color="#06B6D4" />
          <div className="min-w-0">
            <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Top Catalog</p>
            <p className="font-mono text-sm font-bold text-white truncate">
              {bi.topCatalog?.category || 'Saree'}
            </p>
            <p className="text-[9px] text-[#38BDF8] truncate">#1 Share Leader</p>
          </div>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex items-center gap-2.5 min-w-0">
          <RingGauge
            percent={
              bi.totalStockUnits > 0
                ? Math.min(100, (bi.unitsSold / Math.max(1, bi.unitsSold + bi.totalStockUnits)) * 100)
                : 0
            }
            color="#3B82F6"
            label={`${bi.unitsSold}`}
          />
          <div className="min-w-0">
            <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Units Sold</p>
            <p className="font-mono text-sm font-bold text-white truncate">{bi.unitsSold} pcs</p>
            <p className="text-[9px] text-[#94A3B8] truncate">{bi.totalStockUnits} in stock</p>
          </div>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex items-center gap-2.5 min-w-0">
          <RingGauge percent={bi.paidRate} color="#22C55E" />
          <div className="min-w-0">
            <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Paid Rate</p>
            <p className="font-mono text-sm font-bold text-white truncate">{bi.paidRate}%</p>
            <p className="text-[9px] text-[#34D399] truncate">{bi.paidOrdersCount} paid orders</p>
          </div>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex flex-col justify-center min-w-0">
          <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Avg Order Value</p>
          <p className="font-mono text-lg font-bold text-white truncate mt-0.5">
            {formatCompactInr(bi.avgOrderValue)}
          </p>
          <p className="text-[9px] text-[#34D399] truncate">Paid INR average</p>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex flex-col justify-center min-w-0">
          <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Active SKUs</p>
          <p className="font-mono text-lg font-bold text-white truncate mt-0.5">
            {filteredProducts.length}
          </p>
          <p className="text-[9px] text-[#FBBF24] truncate">
            {bi.lowStockProducts.length} low stock (≤5)
          </p>
        </div>

        <div className="bg-[#101726] border border-[#1E293B] p-3 flex flex-col justify-center min-w-0">
          <p className="text-[9px] font-semibold text-[#94A3B8] uppercase truncate">Pending Dues</p>
          <p className="font-mono text-lg font-bold text-[#FF7A18] truncate mt-0.5">
            {formatCompactInr(bi.pendingAmount)}
          </p>
          <p className="text-[9px] text-[#94A3B8] truncate">{bi.pendingCount} unpaid bills</p>
        </div>
      </div>

      {/* Row 2: 3-Column Analytics Chart Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Horizontal Bar Chart: Catalog Performance */}
        <div className="lg:col-span-4 bg-[#101726] border border-[#1E293B] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wide">
              {bi.hasRealRev ? 'Catalog Revenue Performance (₹)' : 'Catalog Inventory Value (₹)'}
            </h3>
            <span className="text-[10px] font-semibold text-[#FF7A18]">
              {bi.catalogRows.length} Catalogs
            </span>
          </div>

          <div className="space-y-2.5">
            {bi.catalogRows.slice(0, 6).map((row) => {
              const val = bi.hasRealRev ? row.revenue : row.inventoryValue;
              const pct = Math.round((val / bi.maxBarVal) * 100);
              return (
                <div key={row.category} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#CBD5E1] font-medium truncate pr-2">{row.category}</span>
                    <span className="font-mono text-white font-semibold shrink-0">
                      {formatCompactInr(val)}
                    </span>
                  </div>
                  <div className="h-3.5 bg-[#1B2437] relative overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#0284C7] via-[#0EA5E9] to-[#38BDF8] flex items-center justify-end pr-1.5"
                      style={{ width: `${Math.max(val > 0 ? 12 : 0, pct)}%` }}
                    >
                      {pct >= 24 && (
                        <span className="text-[9px] font-mono font-bold text-[#090E1A]">
                          {pct}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Donut Chart: Portfolio Share */}
        <div className="lg:col-span-4 bg-[#101726] border border-[#1E293B] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wide">
              Catalog Share Breakdown
            </h3>
            <span className="text-[10px] text-[#94A3B8]">
              {bi.hasRealRev ? 'By Paid Revenue' : 'By Stock Value'}
            </span>
          </div>

          <div className="flex items-center justify-center gap-4 flex-1">
            <div className="relative w-32 h-32 shrink-0">
              <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="46" fill="none" stroke="#1E293B" strokeWidth="16" />
                {donutSlices.map((s) => (
                  <circle
                    key={s.category}
                    cx="60"
                    cy="60"
                    r="46"
                    fill="none"
                    stroke={s.color}
                    strokeWidth="16"
                    strokeDasharray={s.dasharray}
                    strokeDashoffset={s.dashoffset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                <span className="font-mono text-lg font-bold text-white">
                  {bi.topCatalogShare}%
                </span>
                <span className="text-[9px] font-semibold text-[#FF7A18] truncate max-w-[78px]">
                  {bi.topCatalog?.category || 'Saree'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 min-w-0 flex-1">
              {donutSlices.map((s) => (
                <div key={s.category} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="text-[#CBD5E1] truncate">{s.category}</span>
                  </span>
                  <span className="font-mono text-white font-semibold shrink-0">{s.pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Stacked Bar Chart: Price-Band Mix */}
        <div className="lg:col-span-4 bg-[#101726] border border-[#1E293B] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wide">
              Price-Band Mix Chart (%)
            </h3>
            <span className="text-[10px] text-[#94A3B8]">Catalog Tiers</span>
          </div>

          <div className="flex items-end justify-around gap-3 h-36 pt-2 px-1">
            {bi.priceBands.map((band) => (
              <div key={band.fullLabel} className="flex flex-col items-center gap-1.5 flex-1 h-full justify-end">
                <div className="w-full max-w-[44px] h-28 flex flex-col justify-end overflow-hidden bg-[#1B2437]">
                  {band.luxuryPct > 0 && (
                    <div
                      className="bg-[#FF7A18] flex items-center justify-center text-[9px] font-mono font-bold text-[#090E1A]"
                      style={{ height: `${band.luxuryPct}%` }}
                    >
                      {band.luxuryPct >= 20 ? `${band.luxuryPct}%` : ''}
                    </div>
                  )}
                  {band.midPct > 0 && (
                    <div
                      className="bg-[#2563EB] flex items-center justify-center text-[9px] font-mono font-bold text-white"
                      style={{ height: `${band.midPct}%` }}
                    >
                      {band.midPct >= 20 ? `${band.midPct}%` : ''}
                    </div>
                  )}
                  {band.entryPct > 0 && (
                    <div
                      className="bg-[#06B6D4] flex items-center justify-center text-[9px] font-mono font-bold text-[#090E1A]"
                      style={{ height: `${band.entryPct}%` }}
                    >
                      {band.entryPct >= 20 ? `${band.entryPct}%` : ''}
                    </div>
                  )}
                </div>
                <span className="text-[9px] text-[#94A3B8] truncate max-w-full">
                  {band.label}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-[9px] text-[#CBD5E1] pt-1 border-t border-[#1E293B]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#FF7A18]" />
              Luxury (₹15k+)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
              Mid (₹5k–15k)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#06B6D4]" />
              Entry (&lt;₹5k)
            </span>
          </div>
        </div>
      </div>

      {/* Row 3: Table + Monthly Trajectory + Payment Channels & Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Category Performance Table */}
        <div className="lg:col-span-5 bg-[#101726] border border-[#1E293B] p-4 space-y-2.5 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-white uppercase tracking-wide">
              Catalog Portfolio Performance
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('catalogs')}
              className="text-[10px] font-semibold text-[#FF7A18] hover:underline"
            >
              Manage Catalogs →
            </button>
          </div>
          <table className="w-full text-[11px] text-left">
            <thead className="text-[10px] text-[#64748B] border-b border-[#1E293B] uppercase">
              <tr>
                <th className="py-1.5 pr-2">Category</th>
                <th className="py-1.5 px-2 text-right">SKUs</th>
                <th className="py-1.5 px-2 text-right">Stock</th>
                <th className="py-1.5 px-2 text-right">{bi.hasRealRev ? 'Sales' : 'Inv. Val'}</th>
                <th className="py-1.5 pl-2 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B2437]">
              {bi.catalogRows.map((row, idx) => {
                const val = bi.hasRealRev ? row.revenue : row.inventoryValue;
                const share = bi.metricTotal > 0 ? ((val / bi.metricTotal) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={row.category} className="hover:bg-[#141D30]">
                    <td className="py-1.5 pr-2 font-medium text-[#E2E8F0] whitespace-nowrap">
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1.5"
                        style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                      />
                      {row.category}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-[#94A3B8]">{row.skus}</td>
                    <td
                      className={`py-1.5 px-2 text-right font-mono ${
                        row.stock <= 5 ? 'text-[#FBBF24]' : 'text-[#34D399]'
                      }`}
                    >
                      {row.stock}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-white">
                      {formatCompactInr(val)}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-mono text-[#38BDF8]">{share}%</td>
                  </tr>
                );
              })}
              <tr className="bg-[#141D30] font-bold">
                <td className="py-2 pr-2 text-white">TOTAL PORTFOLIO</td>
                <td className="py-2 px-2 text-right font-mono text-white">{products.length}</td>
                <td className="py-2 px-2 text-right font-mono text-white">
                  {products.reduce((s, p) => s + (p.stock || 0), 0)}
                </td>
                <td className="py-2 px-2 text-right font-mono text-[#FF7A18]">
                  {formatCompactInr(bi.metricTotal)}
                </td>
                <td className="py-2 pl-2 text-right font-mono text-[#34D399]">100.0%</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Monthly Revenue Trajectory */}
        <div className="lg:col-span-4 bg-[#101726] border border-[#1E293B] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wide">
              Monthly Revenue Trajectory
            </h3>
            <span className="text-[10px] font-mono text-[#34D399]">
              Avg: {formatCompactInr(bi.avgMonthly)}/mo
            </span>
          </div>

          <div className="relative">
            {bi.peakVal > 0 && (
              <div className="absolute right-1 top-1 bg-[#22C55E] text-[#052E16] text-[9px] font-mono font-bold px-2 py-0.5">
                PEAK {formatCompactInr(bi.peakVal)} ({MONTHS_SHORT[bi.peakIdx]})
              </div>
            )}
            <svg viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`} className="w-full h-40">
              <defs>
                <linearGradient id="sarikaRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF7A18" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#FF7A18" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0.25, 0.5, 0.75, 1].map((lvl) => (
                <line
                  key={lvl}
                  x1="20"
                  x2={chartGeom.w - 20}
                  y1={chartGeom.h - 18 - lvl * (chartGeom.h - 36)}
                  y2={chartGeom.h - 18 - lvl * (chartGeom.h - 36)}
                  stroke="#1E293B"
                  strokeDasharray="3 3"
                />
              ))}
              <path d={chartGeom.areaPath} fill="url(#sarikaRevGrad)" />
              <path d={chartGeom.linePath} fill="none" stroke="#FF7A18" strokeWidth="2.2" />
              {chartGeom.pts.map((p, idx) => (
                <g key={p.label}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={idx === bi.peakIdx && bi.peakVal > 0 ? 4.5 : 2.8}
                    fill={idx === bi.peakIdx && bi.peakVal > 0 ? '#22C55E' : '#090E1A'}
                    stroke={idx === bi.peakIdx && bi.peakVal > 0 ? '#BBF7D0' : '#FF7A18'}
                    strokeWidth="2"
                  />
                  <text
                    x={p.x}
                    y={chartGeom.h - 4}
                    textAnchor="middle"
                    fill="#64748B"
                    fontSize="8"
                    fontFamily="monospace"
                  >
                    {p.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

        {/* Payment Channels & Intelligence Alerts */}
        <div className="lg:col-span-3 bg-[#101726] border border-[#1E293B] p-4 space-y-3">
          <h3 className="text-xs font-bold text-white uppercase tracking-wide">
            Payment Mix &amp; Live Alerts
          </h3>

          <div className="space-y-2">
            {bi.channelRows.slice(0, 3).map((ch, idx) => (
              <div key={ch.name} className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#CBD5E1]">{ch.name}</span>
                  <span className="font-mono text-[#FF7A18]">
                    {ch.pct}% ({formatCompactInr(ch.amount)})
                  </span>
                </div>
                <div className="h-1.5 bg-[#1B2437]">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(ch.amount > 0 ? 6 : 0, ch.pct)}%`,
                      backgroundColor: idx === 0 ? '#FF7A18' : idx === 1 ? '#38BDF8' : '#3B82F6',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[#1E293B]">
            <button
              type="button"
              onClick={() => onNavigateTab('inventory')}
              className="w-full text-left p-2 border border-[#78350F] bg-[#1C140D] hover:border-[#F59E0B] transition-colors flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-[#FBBF24]">
                  Low Stock SKUs ({bi.lowStockProducts.length})
                </p>
                <p className="text-[9px] text-[#CBD5E1] truncate">
                  Tap to restock &amp; print barcodes
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('orders')}
              className="w-full text-left p-2 border border-[#14532D] bg-[#0B1D14] hover:border-[#22C55E] transition-colors flex items-start gap-2"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-[#4ADE80]">
                  {storeSettings.liveSale?.active ? 'Live Sale Active' : 'Pending Invoices'}
                </p>
                <p className="text-[9px] text-[#CBD5E1] truncate">
                  {bi.pendingCount} unpaid · {bi.returnCount} return requests
                </p>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Row 4: 5 Bottom Executive Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="bg-[#101726] border border-[#1E293B] p-3 space-y-1">
          <div className="flex items-center justify-between text-[9px] font-semibold text-[#94A3B8] uppercase">
            <span>Confirmed Sales Run Rate</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#FF7A18]" />
          </div>
          <p className="font-mono text-base font-bold text-white">
            ₹{bi.netRevenue.toLocaleString('en-IN')}
          </p>
          <div className="h-1 bg-[#1B2437]">
            <div className="h-full bg-[#FF7A18]" style={{ width: `${Math.max(4, bi.targetPct)}%` }} />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('prosuite')}
          className="text-left bg-[#101726] border border-[#1E293B] hover:border-[#38BDF8] p-3 space-y-1 transition-colors"
        >
          <div className="flex items-center justify-between text-[9px] font-semibold text-[#94A3B8] uppercase">
            <span>Order Processing Fee</span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#38BDF8]" />
          </div>
          <p className="font-mono text-base font-bold text-white">
            {freeOrdersLeft > 0 ? `${freeOrdersLeft} Free Left` : '0.5% Active'}
          </p>
          <p className="text-[9px] text-[#38BDF8]">After {feeThreshold}/yr · &lt;₹100 exempt</p>
        </button>

        <div className="bg-[#101726] border border-[#1E293B] p-3 space-y-1">
          <div className="flex items-center justify-between text-[9px] font-semibold text-[#94A3B8] uppercase">
            <span>Top Selling Product</span>
            <Award className="w-3.5 h-3.5 text-[#FBBF24]" />
          </div>
          <p className="text-xs font-bold text-[#FBBF24] truncate">
            {bi.topProductEntry?.name || bi.topProductFallback?.name || 'Add products'}
          </p>
          <p className="text-[9px] text-[#94A3B8] font-mono truncate">
            {bi.topProductEntry
              ? `${formatCompactInr(bi.topProductEntry.revenue)} · ${bi.topProductEntry.units} sold`
              : bi.topProductFallback
                ? `₹${bi.topProductFallback.priceInr.toLocaleString('en-IN')} · ${bi.topProductFallback.stock} in stock`
                : 'No data yet'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('catalogs')}
          className="text-left bg-[#101726] border border-[#1E293B] hover:border-[#22C55E] p-3 space-y-1 transition-colors"
        >
          <div className="flex items-center justify-between text-[9px] font-semibold text-[#94A3B8] uppercase">
            <span>Top Performing Catalog</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#22C55E]" />
          </div>
          <p className="text-xs font-bold text-[#4ADE80] truncate">
            {bi.topCatalog?.category || 'Saree'}
          </p>
          <p className="text-[9px] text-[#94A3B8] font-mono">
            {bi.topCatalogShare}% share · {bi.topCatalog?.skus || 0} SKUs
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('inventory')}
          className="text-left bg-[#101726] border border-[#1E293B] hover:border-[#06B6D4] p-3 space-y-1 transition-colors"
        >
          <div className="flex items-center justify-between text-[9px] font-semibold text-[#94A3B8] uppercase">
            <span>Inventory Health</span>
            <Package className="w-3.5 h-3.5 text-[#06B6D4]" />
          </div>
          <p className="font-mono text-base font-bold text-[#38BDF8]">
            {bi.healthyStockPct >= 75 ? 'Optimal' : 'Restock'} ({bi.healthyStockPct}%)
          </p>
          <p className="text-[9px] text-[#94A3B8]">{bi.lowStockProducts.length} SKUs need reorder</p>
        </button>
      </div>

      {/* Quick Action Command Strip (Launches every active ERP module) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E293B]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('billing')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B2437] border border-[#334155] text-[11px] font-medium text-white hover:border-[#FF7A18]"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#FF7A18]" />
            POS Counter Billing
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('inventory')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B2437] border border-[#334155] text-[11px] font-medium text-white hover:border-[#38BDF8]"
          >
            <Package className="w-3.5 h-3.5 text-[#38BDF8]" />
            Add Products &amp; Barcodes
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('catalogs')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B2437] border border-[#334155] text-[11px] font-medium text-white hover:border-[#22C55E]"
          >
            <Radio className="w-3.5 h-3.5 text-[#22C55E]" />
            Launch Live Sale
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('orders')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B2437] border border-[#334155] text-[11px] font-medium text-white hover:border-[#FBBF24]"
          >
            <Receipt className="w-3.5 h-3.5 text-[#FBBF24]" />
            Orders &amp; GST Invoices
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-[10px] text-[#94A3B8]">
          Annual Target (₹):
          <input
            type="number"
            min={10000}
            step={50000}
            value={annualTargetInr}
            onChange={(e) => {
              const next = Math.max(10000, Number(e.target.value) || 500000);
              onAnnualTargetChange(next);
            }}
            className="w-28 px-2 py-1 bg-[#111827] border border-[#334155] font-mono text-[11px] text-white"
          />
        </label>
      </div>
    </div>
  );
};
