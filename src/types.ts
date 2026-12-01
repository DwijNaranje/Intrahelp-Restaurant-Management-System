export type UserRole = 'super_admin' | 'restaurant_owner';
export type AccountStatus = 'active' | 'inactive' | 'suspended';
export type FoodType = 'veg' | 'non_veg';
export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'rejected'
  | 'cancelled';
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'suspended';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface Restaurant {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string;
  logo_url: string;
  cover_image_url: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  contact_number: string;
  whatsapp_number: string;
  opening_hours: string;
  is_active: boolean;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
  owner?: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone' | 'account_status'>;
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
  quantity: number;
  line_total: number;
  created_at: string;
}

export interface Order {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  table_number_snapshot: number | null;
  table_name_snapshot: string;
  order_code: string;
  idempotency_key: string | null;
  customer_name: string;
  customer_phone: string;
  special_instructions: string;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'slug'>;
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
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'slug'>;
}

export interface Subscription {
  id: string;
  restaurant_id: string;
  owner_id: string;
  plan_name: string;
  monthly_amount: number;
  status: SubscriptionStatus;
  start_date: string | null;
  expiry_date: string | null;
  created_at: string;
  updated_at: string;
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'slug' | 'city' | 'is_active'>;
  owner?: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone'>;
}

export interface SubscriptionHistory {
  id: string;
  subscription_id: string;
  restaurant_id: string;
  owner_id: string;
  action: 'created' | 'activated' | 'extended' | 'expired' | 'suspended' | 'demo_renewal';
  amount: number;
  duration_days: number;
  previous_expiry_date: string | null;
  new_expiry_date: string | null;
  is_demo: boolean;
  idempotency_key: string | null;
  notes: string;
  performed_by: string | null;
  created_at: string;
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'slug'>;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  actor?: Pick<Profile, 'full_name' | 'email'>;
}

export interface ContactInquiry {
  id: string;
  name: string;
  phone: string;
  restaurant_name: string;
  city: string;
  message: string;
  created_at: string;
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  description: string;
  display_order: number;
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
  display_order: number;
}

export interface PublicMenuResponse {
  status: 'ok' | 'not_found' | 'inactive' | 'subscription_expired';
  restaurant?: {
    id?: string;
    name: string;
    slug: string;
    description?: string;
    logo_url?: string;
    cover_image_url?: string;
    address?: string;
    city?: string;
    state?: string;
    contact_number?: string;
    whatsapp_number?: string;
    opening_hours?: string;
  };
  settings?: {
    currency_code: string;
    currency_symbol: string;
    whatsapp_order_prefix: string;
    allow_whatsapp_orders: boolean;
    require_customer_phone: boolean;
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
    recent: Array<{
      id: string;
      customer_name: string;
      rating: number;
      comment: string;
      created_at: string;
    }>;
  };
}

export interface PlacedOrderResult {
  order_id: string;
  order_code: string;
  restaurant_name: string;
  whatsapp_number: string;
  whatsapp_order_prefix: string;
  table_number: number | null;
  table_name: string;
  customer_name: string;
  customer_phone: string;
  special_instructions: string;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  deduplicated?: boolean;
  items: Array<{
    menu_item_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
}

export interface CartLine {
  item: PublicMenuItem;
  quantity: number;
}

export const HERO_IMAGE_URL = '/src/assets/images/hero_qr_dining_1795951569582.jpg';

export const DISH_IMAGE_PRESETS = [
  {
    label: 'Paneer Butter Masala',
    url: '/src/assets/images/dish_paneer_masala_1795951569330.jpg',
  },
  {
    label: 'Butter Naan',
    url: '/src/assets/images/dish_butter_naan_1795951569516.jpg',
  },
  {
    label: 'Cold Coffee',
    url: '/src/assets/images/dish_cold_coffee_1795951570145.jpg',
  },
  {
    label: 'Masala Dosa',
    url: '/src/assets/images/dish_masala_dosa_1795951570907.jpg',
  },
];

export function formatINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'restaurant';
}

export function daysUntil(iso: string | null | undefined): number {
  if (!iso) return 0;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function isSubscriptionEffectiveActive(sub: Subscription | null | undefined): boolean {
  if (!sub) return false;
  if (sub.status !== 'active') return false;
  if (!sub.expiry_date) return true;
  return new Date(sub.expiry_date).getTime() > Date.now();
}

export function isSafeImageUrl(url: string | null | undefined): boolean {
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
