export type UserRole = 'super_admin' | 'owner' | 'manager';
export type AccountStatus = 'active' | 'inactive' | 'suspended';
export type FoodType = 'veg' | 'non_veg' | 'egg';
export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled';
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'suspended';

export interface ManagerPermissions {
  can_manage_orders: boolean;
  can_update_order_status: boolean;
  can_edit_prices: boolean;
  can_edit_items: boolean;
  can_complete_orders: boolean;
  can_view_analytics: boolean;
  can_manage_managers: boolean;
}

export const DEFAULT_MANAGER_PERMISSIONS: ManagerPermissions = {
  can_manage_orders: true,
  can_update_order_status: true,
  can_edit_prices: false,
  can_edit_items: false,
  can_complete_orders: false,
  can_view_analytics: false,
  can_manage_managers: false,
};

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  username?: string | null;
  phone: string;
  role: UserRole;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface RestaurantMember {
  id: string;
  restaurant_id: string;
  user_id: string;
  member_role: 'owner' | 'manager';
  display_name: string;
  contact_phone: string;
  permissions: ManagerPermissions;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  profile?: Pick<
    Profile,
    'id' | 'full_name' | 'email' | 'username' | 'phone' | 'role' | 'account_status'
  >;
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'branch_name' | 'slug'>;
}

export interface Restaurant {
  id: string;
  owner_id: string | null;
  name: string;
  slug: string;
  branch_name: string;
  description: string;
  logo_url: string;
  cover_image_url: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  contact_number: string;
  secondary_contact_number: string;
  whatsapp_number: string;
  whatsapp_verified: boolean;
  opening_hours: string;
  google_maps_url: string;
  instagram_url: string;
  facebook_url: string;
  hero_heading: string;
  hero_subtext: string;
  about_story: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  subscription?: Subscription | null;
}

export interface RestaurantSettings {
  id: string;
  restaurant_id: string;
  currency_code: string;
  currency_symbol: string;
  whatsapp_order_prefix: string;
  allow_whatsapp_orders: boolean;
  require_customer_phone: boolean;
  allow_walkin_orders: boolean;
  tax_note: string;
  welcome_message: string;
  created_at?: string;
  updated_at?: string;
}

export interface MenuCategory {
  id: string;
  restaurant_id: string;
  name: string;
  description: string;
  display_order: number;
  is_active: boolean;
  is_extras_category: boolean;
  created_at: string;
  updated_at: string;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string;
  name: string;
  description: string;
  price: number;
  image_url: string;
  food_type: FoodType;
  is_available: boolean;
  is_featured: boolean;
  is_extra_charge: boolean;
  needs_owner_verification: boolean;
  verification_note: string;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface RestaurantTable {
  id: string;
  restaurant_id: string;
  table_number: number;
  table_name: string;
  qr_code_url: string;
  qr_version: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  restaurant_id: string;
  menu_item_id: string | null;
  item_name_snapshot: string;
  unit_price_snapshot: number;
  is_extra_charge: boolean;
  quantity: number;
  line_total: number;
  created_at: string;
}

export interface OrderStatusHistoryEntry {
  id: string;
  order_id: string;
  restaurant_id?: string;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  changed_by?: string | null;
  changed_by_name?: string;
  note?: string;
  created_at: string;
}

export interface Order {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  table_number_snapshot: number | null;
  table_name_snapshot: string;
  order_code: string;
  tracking_token: string;
  idempotency_key: string | null;
  customer_name: string;
  customer_phone: string;
  special_instructions: string;
  internal_notes: string;
  subtotal_amount: number;
  extras_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
  order_status_history?: OrderStatusHistoryEntry[];
}

export interface Review {
  id: string;
  restaurant_id: string;
  order_id: string | null;
  order_code_snapshot: string;
  customer_name: string;
  rating: number;
  comment: string;
  is_published: boolean;
  moderated_by: string | null;
  moderation_note: string;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string;
  restaurant_id: string;
  owner_id: string | null;
  plan_name: string;
  monthly_amount: number;
  status: SubscriptionStatus;
  start_date: string | null;
  expiry_date: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'branch_name' | 'slug' | 'is_active'>;
}

export interface SubscriptionHistory {
  id: string;
  subscription_id: string;
  restaurant_id: string;
  owner_id: string | null;
  action: 'created' | 'activated' | 'extended' | 'expired' | 'suspended' | 'trial_started';
  amount: number;
  duration_days: number;
  previous_expiry_date: string | null;
  new_expiry_date: string | null;
  notes: string;
  performed_by: string | null;
  created_at: string;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  description: string;
  display_order: number;
  is_extras_category: boolean;
}

export interface PublicMenuItem {
  id: string;
  category_id: string;
  name: string;
  description: string;
  price: number;
  image_url: string;
  food_type: FoodType;
  is_available: boolean;
  is_featured: boolean;
  is_extra_charge: boolean;
  needs_owner_verification: boolean;
  display_order: number;
}

export interface PublicApprovedReview {
  id: string;
  customer_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface PublicMenuResponse {
  status: 'ok' | 'not_found' | 'inactive' | 'subscription_inactive';
  restaurant?: {
    name: string;
    branch_name: string;
    slug: string;
    description?: string;
    logo_url?: string;
    cover_image_url?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    contact_number?: string;
    secondary_contact_number?: string;
    whatsapp_number?: string;
    whatsapp_verified?: boolean;
    opening_hours?: string;
    google_maps_url?: string;
    instagram_url?: string;
    facebook_url?: string;
    hero_heading?: string;
    hero_subtext?: string;
    about_story?: string;
  };
  settings?: {
    currency_code: string;
    currency_symbol: string;
    whatsapp_order_prefix: string;
    allow_whatsapp_orders: boolean;
    require_customer_phone: boolean;
    allow_walkin_orders: boolean;
    tax_note: string;
    welcome_message: string;
  };
  table?: {
    id: string;
    table_number: number;
    table_name: string;
  } | null;
  table_inactive?: boolean;
  categories?: PublicMenuCategory[];
  items?: PublicMenuItem[];
  reviews_summary?: {
    average_rating: number;
    total_reviews: number;
    approved: PublicApprovedReview[];
  };
}

export interface PlacedOrderResult {
  order_id: string;
  order_code: string;
  tracking_token: string;
  restaurant_name: string;
  branch_name: string;
  whatsapp_number: string;
  whatsapp_order_prefix: string;
  table_number: number | null;
  table_name: string;
  customer_name: string;
  customer_phone: string;
  special_instructions: string;
  subtotal_amount: number;
  extras_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  deduplicated?: boolean;
  items: Array<{
    menu_item_id: string;
    name: string;
    unit_price: number;
    is_extra_charge: boolean;
    quantity: number;
    line_total: number;
  }>;
}

export interface TrackedOrderDetail extends PlacedOrderResult {
  restaurant_slug: string;
  updated_at: string;
  status_history: OrderStatusHistoryEntry[];
  has_review: boolean;
}

export interface OrderHistorySummary {
  order_id: string;
  order_code: string;
  tracking_token: string;
  restaurant_name: string;
  branch_name: string;
  table_number: number | null;
  table_name: string;
  customer_name: string;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  item_count: number;
  has_review: boolean;
}

export interface CartLine {
  item: PublicMenuItem;
  quantity: number;
}

export const CAFE_DURGA_SLUG = 'cafe-durga';
export const CAFE_DURGA_DISPLAY_NAME = 'Café Durga – Hinjawadi Branch';

export const BRAND_IMAGES = {
  hero: '/src/assets/images/cafe_durga_hero_1796121619073.jpg',
  beverages: '/src/assets/images/cafe_durga_beverages_1796121620461.jpg',
  pavBhaji: '/src/assets/images/cafe_durga_pav_bhaji_1796121620466.jpg',
  southIndian: '/src/assets/images/cafe_durga_south_indian_1796121621133.jpg',
  thali: '/src/assets/images/cafe_durga_thali_1796121623723.jpg',
} as const;

export function getCategoryFallbackImage(categoryName: string): string {
  const lower = categoryName.toLowerCase();
  if (lower.includes('beverage') || lower.includes('special') || lower.includes('pasta') || lower.includes('fries')) {
    return BRAND_IMAGES.beverages;
  }
  if (lower.includes('pav') || lower.includes('snack') || lower.includes('sandwich') || lower.includes('pizza') || lower.includes('burger')) {
    return BRAND_IMAGES.pavBhaji;
  }
  if (lower.includes('south')) {
    return BRAND_IMAGES.southIndian;
  }
  return BRAND_IMAGES.thali;
}

export function formatINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateIN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeIN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatTimeIN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSubscriptionActive(sub: Subscription | null | undefined): boolean {
  if (!sub) return false;
  if (sub.status !== 'active') return false;
  if (!sub.expiry_date) return true;
  return new Date(sub.expiry_date).getTime() > Date.now();
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; tone: string; description: string }
> = {
  pending: {
    label: 'Pending',
    tone: 'text-amber-700 bg-amber-50 border-amber-200',
    description: 'Order recorded — awaiting confirmation from Café Durga staff.',
  },
  accepted: {
    label: 'Accepted',
    tone: 'text-sky-700 bg-sky-50 border-sky-200',
    description: 'Your order has been accepted by the kitchen.',
  },
  preparing: {
    label: 'Preparing',
    tone: 'text-purple-800 bg-purple-50 border-purple-200',
    description: 'Our kitchen is freshly preparing your dishes.',
  },
  ready: {
    label: 'Ready',
    tone: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    description: 'Your order is ready and heading to your table.',
  },
  completed: {
    label: 'Completed',
    tone: 'text-emerald-900 bg-emerald-100/70 border-emerald-300',
    description: 'Order served and completed. Thank you for dining with us!',
  },
  rejected: {
    label: 'Rejected',
    tone: 'text-red-700 bg-red-50 border-red-200',
    description: 'Order could not be fulfilled. Please check with staff.',
  },
  cancelled: {
    label: 'Cancelled',
    tone: 'text-stone-600 bg-stone-100 border-stone-200',
    description: 'This order was cancelled.',
  },
};
