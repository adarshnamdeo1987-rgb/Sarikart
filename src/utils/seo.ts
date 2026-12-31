import type { AppSection } from '../types';

interface SectionSeoMeta {
  title: string;
  description: string;
  robots: string;
  canonicalPath: string;
}

const DEFAULT_OG_IMAGE_PATH = '/og-image.jpg';

const SECTION_META: Record<AppSection, SectionSeoMeta> = {
  storefront: {
    title: 'SARI-KA — Handmade Sarees Boutique | Satna, M.P.',
    description:
      'Shop handmade Banarasi, Chanderi, Maheshwari, Kanjeevaram sarees, bridal lehengas, suits & kids wear at SARI-KA, Satna with UPI QR checkout.',
    robots: 'index, follow, max-image-preview:large',
    canonicalPath: '/',
  },
  tracking: {
    title: 'Live Order & Courier Tracking | SARI-KA Satna',
    description:
      'Track your handmade saree order and live local courier dispatch from SARI-KA Boutique, Jaystambh Chowk, Satna (M.P.).',
    robots: 'index, follow, max-image-preview:large',
    canonicalPath: '/?app=mobile&tab=tracking',
  },
  feedback: {
    title: 'Customer Reviews & Feedback | SARI-KA Satna',
    description:
      'Read verified customer reviews and share your experience with handwoven sarees and bridal wear from SARI-KA Boutique, Satna.',
    robots: 'index, follow, max-image-preview:large',
    canonicalPath: '/?app=mobile&tab=feedback',
  },
  support: {
    title: 'Boutique Support & Bridal Consultation | SARI-KA Satna',
    description:
      'Chat directly with SARI-KA Satna for saree styling, bridal lehenga sizing, order updates, and exchange support.',
    robots: 'index, follow, max-image-preview:large',
    canonicalPath: '/?app=mobile&tab=support',
  },
  account: {
    title: 'My Account, Orders & GST Invoices | SARI-KA Satna',
    description:
      'View your SARI-KA orders, saved addresses, and downloadable GST invoices securely.',
    robots: 'noindex, nofollow',
    canonicalPath: '/?app=mobile&tab=account',
  },
  admin: {
    title: 'SARI-KA Operations & POS Billing Portal',
    description: 'Internal store management, billing, inventory, and dispatch portal for SARI-KA Satna.',
    robots: 'noindex, nofollow',
    canonicalPath: '/?app=erp',
  },
};

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function syncSectionSeo(section: AppSection): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const meta = SECTION_META[section] || SECTION_META.storefront;
  const origin = window.location.origin;
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const ogImageUrl = `${origin}${DEFAULT_OG_IMAGE_PATH}`;

  document.title = meta.title;
  upsertMetaTag('name', 'description', meta.description);
  upsertMetaTag('name', 'robots', meta.robots);
  upsertCanonicalLink(canonicalUrl);

  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:title', meta.title);
  upsertMetaTag('property', 'og:description', meta.description);
  upsertMetaTag('property', 'og:image', ogImageUrl);
  upsertMetaTag('property', 'og:image:secure_url', ogImageUrl);

  upsertMetaTag('name', 'twitter:title', meta.title);
  upsertMetaTag('name', 'twitter:description', meta.description);
  upsertMetaTag('name', 'twitter:image', ogImageUrl);
}
