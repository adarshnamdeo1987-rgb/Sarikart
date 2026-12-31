export type UserRole = 'customer' | 'staff' | 'admin';

export type ErpPermission =
  | 'analytics'
  | 'billing'
  | 'inventory'
  | 'products'
  | 'orders'
  | 'courier'
  | 'feedback'
  | 'campaigns'
  | 'rights'
  | 'branding';

export type OrderStatus =
  | 'PLACED'
  | 'PACKED'
  | 'DISPATCHED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RETURN_REQUESTED'
  | 'RETURNED';

export type PaymentMethod = 'UPI_QR' | 'QR_SCAN' | 'CASH' | 'CARD' | 'COD';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUNDED';
export type DeliveryType = 'SATNA_LOCAL' | 'COURIER';

export interface PincodeDeliveryRule {
  id: string;
  pincodePrefix: string; // Exact 6-digit pincode (e.g. '485001'), prefix (e.g. '485'), or '*' fallback
  zoneName: string;
  deliveryType: DeliveryType;
  courierName: string;
  chargeInr: number;
  freeAboveInr: number; // 0 means never free by threshold (or always free when chargeInr === 0)
  etaLabel: string;
  etaMinutes: number;
  codAvailable: boolean;
  serviceable: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveSaleConfig {
  active: boolean;
  title: string;
  discountLabel: string;
  couponCode?: string;
  targetCatalog?: string;
  endsAtIso?: string;
  bannerNote?: string;
}

export interface WhatsAppAutomationConfig {
  enabled: boolean;
  day1: string;
  day2: string;
  timeIst: string;
  includeNewProducts: boolean;
  includeExistingHighlights: boolean;
  templateNote?: string;
  lastBroadcastIso?: string;
}

export interface StoreNotification {
  id: string;
  type: 'NEW_PRODUCT' | 'WEEKLY_HIGHLIGHT' | 'LIVE_SALE';
  title: string;
  message: string;
  productId?: string;
  productName?: string;
  category?: string;
  priceInr?: number;
  imageUrl?: string;
  createdAt?: unknown;
}

export interface WhatsAppSubscriber {
  id: string;
  phone: string;
  name?: string;
  optedIn: boolean;
  source: 'storefront' | 'checkout' | 'admin';
  createdAt?: unknown;
}

export type AddonStatus = 'AVAILABLE' | 'REQUESTED' | 'ACTIVE';

export interface LogisticsProvider {
  id: string;
  name: string;
  trackingUrlTemplate?: string;
  enabled: boolean;
  isDefault?: boolean;
}

export interface ProSuiteConfig {
  planLabel: string;
  unlimitedProductsEnabled: boolean;
  maxStaffLimit: number;
  orderFeeThreshold: number;
  orderFeePercent: number;
  orderFeeMinOrderInr: number;
  referAndEarn: {
    enabled: boolean;
    rewardInr: number;
    friendDiscountInr: number;
    minOrderInr: number;
    headline: string;
    shareNote: string;
  };
  freeDomain: {
    domainName: string;
    status: 'NOT_CLAIMED' | 'CLAIMED' | 'CONNECTED';
    note?: string;
  };
  onboardingManager: {
    enabled: boolean;
    name: string;
    phone: string;
    email?: string;
    hours?: string;
  };
  baatAi: {
    enabled: boolean;
    workspaceUrl?: string;
    phoneNumber?: string;
    webhookLabel?: string;
    autoReplyNote?: string;
  };
  storeSetup: {
    status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
    completedSteps: number;
    totalSteps: number;
    note?: string;
  };
  premiumSupport: {
    enabled: boolean;
    whatsappGroupUrl?: string;
    supportPhone: string;
    callHours?: string;
    badgeText?: string;
  };
  logisticsProviders: LogisticsProvider[];
  addons: {
    logoDesign: AddonStatus;
    onlineStoreSetup: AddonStatus;
    appPublishing: AddonStatus;
    nativeApps: AddonStatus;
  };
}

export interface StorePage {
  id: string;
  slug: string;
  title: string;
  type: 'PAGE' | 'BLOG';
  excerpt: string;
  content: string;
  coverImage?: string;
  author?: string;
  published: boolean;
  featured: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSettings {
  storeName: string;
  tagline: string;
  address: string;
  phone: string;
  upiId: string;
  logoUrl: string;
  returnPolicy: string;
  instagramHandle: string;
  whatsappNumber: string;
  catalogs?: string[];
  catalogImages?: Record<string, string>;
  liveSale?: LiveSaleConfig;
  whatsappAutomation?: WhatsAppAutomationConfig;
  proSuite?: ProSuiteConfig;
  updatedAt?: unknown;
}

export type ProductCategory =
  | 'Saree'
  | 'Bridal Saree'
  | 'Bridal Lehenga'
  | 'Kurti'
  | 'Plazo'
  | 'Salwar Suit'
  | 'Kids Wear';

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category?: string;
  weave: string;
  origin?: string;
  fabric?: string;
  color?: string;
  colors?: string[];
  size?: string;
  sizes?: string[];
  description?: string;
  priceInr: number;
  mrpInr?: number;
  stock: number;
  imageUrl?: string;
  galleryImages?: string[];
  videoUrl?: string;
  featured?: boolean;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  variantKey?: string;
  productId: string;
  sku: string;
  name: string;
  category?: string;
  weave: string;
  color?: string;
  size?: string;
  priceInr: number;
  quantity: number;
  imageUrl?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  permissions?: ErpPermission[];
  twoFactorEnabled: boolean;
  loyaltyPoints?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminRecord {
  uid: string;
  displayName: string;
  email?: string;
  role: 'admin' | 'staff';
  permissions: ErpPermission[];
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email?: string;
  phone?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  pincode?: string;
  updatedAt?: unknown;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  color?: string;
  size?: string;
  quantity: number;
  unitPriceInr: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  invoiceNumber: string;
  userId: string;
  customerName: string;
  items: OrderItem[];
  subtotalInr: number;
  couponCode?: string;
  discountInr?: number;
  gstInr: number;
  shippingInr: number;
  totalInr: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  utrRef?: string;
  orderStatus: OrderStatus;
  deliveryType: DeliveryType;
  courierName?: string;
  trackingCode: string;
  returnReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderPrivateContact {
  userId: string;
  phone: string;
  email?: string;
  shippingAddress: string;
  updatedAt?: unknown;
}

export interface PublicTracking {
  trackingCode: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  deliveryType: DeliveryType;
  courierName?: string;
  locationLabel?: string;
  driverLat: number;
  driverLng: number;
  destLat?: number;
  destLng?: number;
  etaMinutes?: number;
  updatedAt?: unknown;
}

export interface Campaign {
  id: string;
  name: string;
  subject: string;
  templateType: 'FESTIVE_LAUNCH' | 'ORDER_RECEIPT' | 'CART_REMINDER' | 'VIP_LOOM';
  bodyHtml: string;
  scheduledAt?: string;
  status: 'DRAFT' | 'SCHEDULED' | 'SENT';
  recipientCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type FeedbackCategory =
  | 'Product Quality'
  | 'Courier & Delivery'
  | 'Billing & Support'
  | 'Overall Experience';

export interface CustomerFeedback {
  id: string;
  userId: string;
  customerName: string;
  rating: number;
  category: FeedbackCategory;
  productName?: string;
  orderNumber?: string;
  comment: string;
  adminReply?: string;
  featured: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportThread {
  id: string;
  customerId: string;
  customerName: string;
  subject: string;
  status: 'OPEN' | 'RESOLVED';
  lastMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'customer' | 'admin';
  text: string;
  createdAt?: unknown;
}

export type AdminApiSecretProvider =
  | 'WhatsApp Business'
  | 'Baat.ai'
  | 'Delhivery / Courier'
  | 'Payment Gateway'
  | 'Google Maps'
  | 'SMS / OTP'
  | 'Other';

export interface AdminApiSecret {
  id: string;
  name: string;
  provider: AdminApiSecretProvider;
  keyValue: string;
  lastFour: string;
  note?: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QrAccessPass {
  id: string;
  label: string;
  email: string;
  targetRole: UserRole;
  workspace: AppWorkspaceMode;
  active: boolean;
  expiresAtIso: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppSection =
  | 'storefront'
  | 'tracking'
  | 'feedback'
  | 'account'
  | 'admin'
  | 'support';

export type AppWorkspaceMode = 'customer' | 'erp';
