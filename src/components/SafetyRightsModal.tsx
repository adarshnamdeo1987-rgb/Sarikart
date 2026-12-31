import React, { useEffect, useState } from 'react';
import { Award, Lock, Scale, ShieldCheck, X } from 'lucide-react';
import type { StoreSettings } from '../types';

export type SafetyRightsTab = 'rights' | 'privacy' | 'security' | 'terms';

interface SafetyRightsModalProps {
  open: boolean;
  initialTab?: SafetyRightsTab;
  storeSettings: StoreSettings;
  onClose: () => void;
}

export const SafetyRightsModal: React.FC<SafetyRightsModalProps> = ({
  open,
  initialTab = 'rights',
  storeSettings,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SafetyRightsTab>(initialTab);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const tabs: { id: SafetyRightsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'rights', label: 'Consumer & Return Rights', icon: <Scale className="w-3.5 h-3.5" /> },
    { id: 'privacy', label: 'Privacy & Data Rights', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { id: 'security', label: 'Payment & 2FA Security', icon: <Lock className="w-3.5 h-3.5" /> },
    { id: 'terms', label: 'Authenticity & Terms', icon: <Award className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-rights-title"
    >
      <div className="w-full max-w-2xl bg-white border border-[#E5E0D8] p-6 sm:p-8 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E0D8] pb-4">
          <div>
            <p className="text-xs text-[#8B1E24] font-medium">
              {storeSettings.storeName || 'SARI-KA'} · Consumer Protection & Trust Charter
            </p>
            <h3
              id="safety-rights-title"
              className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-0.5"
            >
              Safety, Privacy & Consumer Rights
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety and rights dialog"
            className="p-2 text-[#57534E] hover:text-[#1C1917]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto py-3 border-b border-[#E5E0D8] no-scrollbar">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                  : 'bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:text-[#1C1917]'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="py-5 space-y-4 text-sm text-[#57534E] leading-relaxed">
          {activeTab === 'rights' && (
            <>
              <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D8]">
                <p className="text-xs font-semibold text-[#1C1917] mb-1">
                  7-Day Return & Exchange Guarantee
                </p>
                <p className="text-xs sm:text-sm">{storeSettings.returnPolicy}</p>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm list-disc pl-5">
                <li>
                  <strong className="text-[#1C1917]">Transparent INR Pricing & GST Choice:</strong> All sarees list inclusive or toggleable 5% handloom GST with itemized PDF invoices before and after payment confirmation.
                </li>
                <li>
                  <strong className="text-[#1C1917]">3-Day Refund SLA:</strong> Approved returns for unused, tagged sarees are refunded within 3 business days via original UPI ID or bank transfer.
                </li>
                <li>
                  <strong className="text-[#1C1917]">Satna Grievance & Redressal Officer:</strong> Contact our Satna flagship desk directly at{' '}
                  <span className="font-mono text-[#1C1917]">+91 {storeSettings.phone}</span> or visit{' '}
                  <span className="text-[#1C1917]">{storeSettings.address}</span> for same-day issue resolution.
                </li>
              </ul>
            </>
          )}

          {activeTab === 'privacy' && (
            <ul className="space-y-2.5 text-xs sm:text-sm list-disc pl-5">
              <li>
                <strong className="text-[#1C1917]">Isolated PII Storage:</strong> Your phone number, email, and delivery street address are stored in access-restricted private subcollections (`users/private` and `orders/private`) and never exposed on public order tracking pages.
              </li>
              <li>
                <strong className="text-[#1C1917]">Zero Third-Party Ad Tracking:</strong> {storeSettings.storeName} does not sell customer profiles, WhatsApp numbers, or browsing behavior to ad brokers.
              </li>
              <li>
                <strong className="text-[#1C1917]">24-Hour Expiring Invoice Links:</strong> Hosted PDF invoice links sent to mobile numbers automatically expire after 24 hours and block search engine indexing (`no-store`, `noindex`).
              </li>
              <li>
                <strong className="text-[#1C1917]">Self-Service Export &amp; Erasure:</strong> Customers can download their saved account &amp; order history or immediately clear saved phone and delivery address details anytime in Account Settings.
              </li>
              <li>
                <strong className="text-[#1C1917]">Public Tracking Minimization:</strong> Courier tracking lookups only display live delivery milestone status and area coordinates — never customer names, phone numbers, or street addresses.
              </li>
            </ul>
          )}

          {activeTab === 'security' && (
            <ul className="space-y-2.5 text-xs sm:text-sm list-disc pl-5">
              <li>
                <strong className="text-[#1C1917]">Verified Merchant UPI QR & Cash Confirmation:</strong> All UPI QR codes point directly to verified merchant VPA{' '}
                <span className="font-mono text-[#1C1917]">{storeSettings.upiId}</span>. Orders are marked paid only after boutique confirmation.
              </li>
              <li>
                <strong className="text-[#1C1917]">Two-Factor Authentication (2FA):</strong> Customer and admin accounts support verification-code 2FA in the Account portal alongside verified Google Identity sessions.
              </li>
              <li>
                <strong className="text-[#1C1917]">Role-Based Access Control (RBAC):</strong> Inventory mutations, store logo updates, and order settlement actions are strictly enforced via server-side Firestore security rules.
              </li>
              <li>
                <strong className="text-[#1C1917]">Encrypted Transit & Auditability:</strong> All sessions and checkout payloads transmit over TLS/HTTPS with tamper-evident invoice and SKU numbering.
              </li>
            </ul>
          )}

          {activeTab === 'terms' && (
            <ul className="space-y-2.5 text-xs sm:text-sm list-disc pl-5">
              <li>
                <strong className="text-[#1C1917]">Handloom & Silk Authenticity Pledge:</strong> Every {storeSettings.storeName} saree carries an individual SKU and scannable barcode verifying weave origin, fabric composition, and artisan loom lot.
              </li>
              <li>
                <strong className="text-[#1C1917]">Artisan Fair-Craft Standard:</strong> Handwoven slubs, minor zari variations, and natural dye nuances are hallmarks of authentic pit-loom craftsmanship rather than defects.
              </li>
              <li>
                <strong className="text-[#1C1917]">Delivery & Dispatch Terms:</strong> Satna local orders (`485001`) qualify for same-day boutique courier dispatch; outstation Indian pincodes ship via insured courier within 3–5 business days.
              </li>
              <li>
                <strong className="text-[#1C1917]">Jurisdiction:</strong> All retail transactions and statutory consumer rights are governed under applicable Indian Consumer Protection (E-Commerce) Rules, with primary desk jurisdiction at Satna, Madhya Pradesh.
              </li>
            </ul>
          )}
        </div>

        <div className="pt-4 border-t border-[#E5E0D8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#78716C]">
            Grievance & Boutique Helpdesk: <span className="font-mono text-[#1C1917]">+91 {storeSettings.phone}</span>
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
