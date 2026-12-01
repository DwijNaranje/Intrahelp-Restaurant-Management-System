import type { RealtimeChannel } from '@supabase/supabase-js';
import { requireSupabase, supabase } from './supabase.ts';
import type {
  AccountStatus,
  AdminAuditLog,
  ContactInquiry,
  FoodType,
  MenuCategory,
  MenuItem,
  Order,
  OrderStatus,
  PlacedOrderResult,
  Profile,
  PublicMenuResponse,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
  Review,
  Subscription,
  SubscriptionHistory,
} from '../types.ts';
import { slugify } from '../types.ts';
import { buildTableMenuPath, normalizeWhatsAppNumber } from './whatsapp.ts';

function normalizeError(error: { message?: string; code?: string } | null, fallback: string): Error {
  if (!error) return new Error(fallback);
  if (error.code === '23505') {
    return new Error('A record with that unique value already exists. Please choose another value.');
  }
  return new Error(error.message || fallback);
}

// ============================================================================
// PUBLIC CUSTOMER RPCs (No Auth Required)
// ============================================================================

export async function fetchPublicMenu(
  slug: string,
  tableParam: string | null
): Promise<PublicMenuResponse> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_public_restaurant_menu', {
    p_slug: slug,
    p_table_param: tableParam || null,
  });
  if (error) throw normalizeError(error, 'Failed to load restaurant menu.');
  return data as PublicMenuResponse;
}

export async function fetchFeaturedPublicRestaurant(): Promise<{
  slug: string;
  name: string;
  table_number: number | null;
} | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_featured_public_restaurant');
  if (error || !data) return null;
  return data as { slug: string; name: string; table_number: number | null };
}

export async function placePublicOrder(params: {
  restaurantSlug: string;
  tableParam: string | null;
  customerName: string;
  customerPhone: string;
  specialInstructions: string;
  items: Array<{ menu_item_id: string; quantity: number }>;
  idempotencyKey: string;
}): Promise<PlacedOrderResult> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('place_public_order', {
    p_restaurant_slug: params.restaurantSlug,
    p_table_param: params.tableParam || null,
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_special_instructions: params.specialInstructions,
    p_items: params.items,
    p_idempotency_key: params.idempotencyKey,
  });
  if (error) throw normalizeError(error, 'Could not submit your order.');
  return data as PlacedOrderResult;
}

export async function submitPublicReview(params: {
  restaurantSlug: string;
  orderId: string | null;
  customerName: string;
  rating: number;
  comment: string;
}): Promise<{ id: string; rating: number; comment: string; customer_name: string }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('submit_public_review', {
    p_restaurant_slug: params.restaurantSlug,
    p_order_id: params.orderId,
    p_customer_name: params.customerName,
    p_rating: params.rating,
    p_comment: params.comment,
  });
  if (error) throw normalizeError(error, 'Could not submit your review.');
  return data as { id: string; rating: number; comment: string; customer_name: string };
}

export async function submitContactInquiry(payload: {
  name: string;
  phone: string;
  restaurant_name: string;
  city: string;
  message: string;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('contact_inquiries').insert({
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    restaurant_name: payload.restaurant_name.trim(),
    city: payload.city.trim(),
    message: payload.message.trim(),
  });
  if (error) throw normalizeError(error, 'Failed to submit inquiry.');
}

// ============================================================================
// RESTAURANT OWNER DATA OPERATIONS (RLS-Scoped)
// ============================================================================

export async function fetchOwnerRestaurants(ownerId: string): Promise<Restaurant[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurants')
    .select('*, subscription:subscriptions(*)')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });

  if (error) throw normalizeError(error, 'Failed to load your restaurants.');

  return (data ?? []).map((row: Record<string, unknown>) => {
    const rawSub = row.subscription;
    const subscription = Array.isArray(rawSub)
      ? ((rawSub[0] as Subscription | undefined) ?? null)
      : ((rawSub as Subscription | null) ?? null);
    return {
      ...(row as unknown as Restaurant),
      subscription,
    };
  });
}

export async function createRestaurant(params: {
  owner_id: string;
  name: string;
  slug?: string;
  description?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  contact_number?: string;
  whatsapp_number: string;
  opening_hours?: string;
  logo_url?: string;
  cover_image_url?: string;
  onboarding_completed?: boolean;
}): Promise<Restaurant> {
  const client = requireSupabase();
  const baseSlug = slugify(params.slug || params.name);
  const candidateSlug = baseSlug;

  const insertPayload = {
    owner_id: params.owner_id,
    name: params.name.trim(),
    slug: candidateSlug,
    description: (params.description ?? '').trim(),
    address: (params.address ?? '').trim(),
    city: (params.city ?? '').trim(),
    state: (params.state ?? '').trim(),
    pincode: (params.pincode ?? '').trim(),
    contact_number: (params.contact_number ?? '').trim(),
    whatsapp_number: normalizeWhatsAppNumber(params.whatsapp_number),
    opening_hours: (params.opening_hours ?? '09:00 AM - 11:00 PM').trim(),
    logo_url: params.logo_url ?? '',
    cover_image_url: params.cover_image_url ?? '',
    onboarding_completed: params.onboarding_completed ?? false,
  };

  let { data, error } = await client
    .from('restaurants')
    .insert(insertPayload)
    .select('*')
    .single();

  if (error?.code === '23505') {
    const uniqueSuffix = Math.random().toString(36).slice(2, 6);
    const retry = await client
      .from('restaurants')
      .insert({ ...insertPayload, slug: `${baseSlug}-${uniqueSuffix}` })
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) throw normalizeError(error, 'Failed to create restaurant.');
  return data as Restaurant;
}

export async function updateRestaurant(
  restaurantId: string,
  updates: Partial<{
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
  }>
): Promise<Restaurant> {
  const client = requireSupabase();
  const cleanUpdates: Record<string, unknown> = { ...updates };
  if (typeof updates.whatsapp_number === 'string') {
    cleanUpdates.whatsapp_number = normalizeWhatsAppNumber(updates.whatsapp_number);
  }
  if (typeof updates.slug === 'string') {
    cleanUpdates.slug = slugify(updates.slug);
  }
  const { data, error } = await client
    .from('restaurants')
    .update(cleanUpdates)
    .eq('id', restaurantId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update restaurant.');
  return data as Restaurant;
}

export async function fetchRestaurantSettings(restaurantId: string): Promise<RestaurantSettings | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_settings')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (error) throw normalizeError(error, 'Failed to load restaurant settings.');
  return data as RestaurantSettings | null;
}

export async function updateRestaurantSettings(
  restaurantId: string,
  updates: Partial<{
    whatsapp_order_prefix: string;
    allow_whatsapp_orders: boolean;
    require_customer_phone: boolean;
    tax_note: string;
    welcome_message: string;
  }>
): Promise<RestaurantSettings> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_settings')
    .update(updates)
    .eq('restaurant_id', restaurantId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to save restaurant settings.');
  return data as RestaurantSettings;
}

// --- Menu Categories ---

export async function fetchMenuCategories(restaurantId: string): Promise<MenuCategory[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_categories')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw normalizeError(error, 'Failed to load menu categories.');
  return (data ?? []) as MenuCategory[];
}

export async function createMenuCategory(params: {
  restaurant_id: string;
  name: string;
  description?: string;
  display_order?: number;
}): Promise<MenuCategory> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_categories')
    .insert({
      restaurant_id: params.restaurant_id,
      name: params.name.trim(),
      description: (params.description ?? '').trim(),
      display_order: params.display_order ?? 0,
      is_active: true,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to create category.');
  return data as MenuCategory;
}

export async function updateMenuCategory(
  categoryId: string,
  updates: Partial<{ name: string; description: string; display_order: number; is_active: boolean }>
): Promise<MenuCategory> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_categories')
    .update(updates)
    .eq('id', categoryId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update category.');
  return data as MenuCategory;
}

export async function deleteMenuCategory(categoryId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('menu_categories').delete().eq('id', categoryId);
  if (error) throw normalizeError(error, 'Failed to delete category.');
}

// --- Menu Items ---

export async function fetchMenuItems(restaurantId: string): Promise<MenuItem[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_items')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw normalizeError(error, 'Failed to load menu items.');
  return (data ?? []).map((item) => ({
    ...(item as MenuItem),
    price: Number((item as MenuItem).price),
  }));
}

export async function createMenuItem(params: {
  restaurant_id: string;
  category_id: string;
  name: string;
  description?: string;
  price: number;
  image_url?: string;
  food_type: FoodType;
  is_available?: boolean;
  is_featured?: boolean;
  display_order?: number;
}): Promise<MenuItem> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_items')
    .insert({
      restaurant_id: params.restaurant_id,
      category_id: params.category_id,
      name: params.name.trim(),
      description: (params.description ?? '').trim(),
      price: Number(params.price),
      image_url: params.image_url ?? '',
      food_type: params.food_type,
      is_available: params.is_available ?? true,
      is_featured: params.is_featured ?? false,
      display_order: params.display_order ?? 0,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to create menu item.');
  return { ...(data as MenuItem), price: Number((data as MenuItem).price) };
}

export async function updateMenuItem(
  itemId: string,
  updates: Partial<{
    category_id: string;
    name: string;
    description: string;
    price: number;
    image_url: string;
    food_type: FoodType;
    is_available: boolean;
    is_featured: boolean;
    display_order: number;
  }>
): Promise<MenuItem> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('menu_items')
    .update(updates)
    .eq('id', itemId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update menu item.');
  return { ...(data as MenuItem), price: Number((data as MenuItem).price) };
}

export async function deleteMenuItem(itemId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('menu_items').delete().eq('id', itemId);
  if (error) throw normalizeError(error, 'Failed to delete menu item.');
}

// --- Tables & QR Codes ---

export async function fetchTables(restaurantId: string): Promise<RestaurantTable[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_tables')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('table_number', { ascending: true });
  if (error) throw normalizeError(error, 'Failed to load tables.');
  return (data ?? []) as RestaurantTable[];
}

export async function createTable(params: {
  restaurant_id: string;
  restaurant_slug: string;
  table_number: number;
  table_name: string;
}): Promise<RestaurantTable> {
  const client = requireSupabase();
  const qrPath = buildTableMenuPath(params.restaurant_slug, params.table_number, 1);
  const { data, error } = await client
    .from('restaurant_tables')
    .insert({
      restaurant_id: params.restaurant_id,
      table_number: params.table_number,
      table_name: params.table_name.trim(),
      qr_code_url: qrPath,
      qr_version: 1,
      is_active: true,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to add table.');
  return data as RestaurantTable;
}

export async function createBulkTables(params: {
  restaurant_id: string;
  restaurant_slug: string;
  startNumber: number;
  count: number;
}): Promise<RestaurantTable[]> {
  const client = requireSupabase();
  const rows = Array.from({ length: params.count }, (_, idx) => {
    const num = params.startNumber + idx;
    const padded = String(num).padStart(2, '0');
    return {
      restaurant_id: params.restaurant_id,
      table_number: num,
      table_name: `Table ${padded}`,
      qr_code_url: buildTableMenuPath(params.restaurant_slug, num, 1),
      qr_version: 1,
      is_active: true,
    };
  });
  const { data, error } = await client.from('restaurant_tables').insert(rows).select('*');
  if (error) throw normalizeError(error, 'Failed to create tables.');
  return (data ?? []) as RestaurantTable[];
}

export async function updateTable(
  tableId: string,
  updates: Partial<{
    table_number: number;
    table_name: string;
    qr_code_url: string;
    qr_version: number;
    is_active: boolean;
  }>
): Promise<RestaurantTable> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_tables')
    .update(updates)
    .eq('id', tableId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update table.');
  return data as RestaurantTable;
}

export async function regenerateTableQr(
  table: RestaurantTable,
  restaurantSlug: string
): Promise<RestaurantTable> {
  const nextVersion = (table.qr_version || 1) + 1;
  const nextPath = buildTableMenuPath(restaurantSlug, table.table_number, nextVersion);
  return updateTable(table.id, { qr_version: nextVersion, qr_code_url: nextPath });
}

export async function deleteTable(tableId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('restaurant_tables').delete().eq('id', tableId);
  if (error) throw normalizeError(error, 'Failed to delete table.');
}

// --- Orders + Supabase Realtime ---

export async function fetchRestaurantOrders(restaurantId: string): Promise<Order[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('orders')
    .select('*, order_items(*)')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw normalizeError(error, 'Failed to load orders.');
  return (data ?? []).map((o) => ({
    ...(o as Order),
    total_amount: Number((o as Order).total_amount),
  }));
}

export async function updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('orders')
    .update({ status })
    .eq('id', orderId)
    .select('*, order_items(*)')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update order status.');
  return { ...(data as Order), total_amount: Number((data as Order).total_amount) };
}

export function subscribeToRestaurantOrders(
  restaurantId: string,
  onOrderChange: () => void
): () => void {
  const client = supabase;
  if (!client) return () => {};
  const channel: RealtimeChannel = client
    .channel(`orders:restaurant:${restaurantId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      },
      () => {
        onOrderChange();
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

// --- Reviews ---

export async function fetchRestaurantReviews(restaurantId: string): Promise<Review[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reviews')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw normalizeError(error, 'Failed to load reviews.');
  return (data ?? []) as Review[];
}

// --- Subscriptions ---

export async function fetchRestaurantSubscription(restaurantId: string): Promise<{
  subscription: Subscription | null;
  history: SubscriptionHistory[];
}> {
  const client = requireSupabase();
  const [subRes, histRes] = await Promise.all([
    client.from('subscriptions').select('*').eq('restaurant_id', restaurantId).maybeSingle(),
    client
      .from('subscription_history')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (subRes.error) throw normalizeError(subRes.error, 'Failed to load subscription.');
  if (histRes.error) throw normalizeError(histRes.error, 'Failed to load renewal history.');

  return {
    subscription: subRes.data
      ? { ...(subRes.data as Subscription), monthly_amount: Number(subRes.data.monthly_amount) }
      : null,
    history: (histRes.data ?? []).map((h) => ({
      ...(h as SubscriptionHistory),
      amount: Number((h as SubscriptionHistory).amount),
    })),
  };
}

export async function requestDemoSubscriptionRenewal(
  restaurantId: string,
  idempotencyKey: string
): Promise<Subscription> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('owner_request_demo_renewal', {
    p_restaurant_id: restaurantId,
    p_idempotency_key: idempotencyKey,
  });
  if (error) throw normalizeError(error, 'Demo renewal failed.');
  return data as Subscription;
}

// ============================================================================
// SUPER ADMIN PORTAL OPERATIONS (Enforced by RLS & SECURITY DEFINER RPCs)
// ============================================================================

export async function fetchAdminPortalBundle(): Promise<{
  owners: Profile[];
  restaurants: Restaurant[];
  orders: Order[];
  subscriptions: Subscription[];
  subscriptionHistory: SubscriptionHistory[];
  reviews: Review[];
  auditLogs: AdminAuditLog[];
  inquiries: ContactInquiry[];
}> {
  const client = requireSupabase();

  const [
    ownersRes,
    restaurantsRes,
    ordersRes,
    subsRes,
    subHistRes,
    reviewsRes,
    logsRes,
    inquiriesRes,
  ] = await Promise.all([
    client.from('profiles').select('*').order('created_at', { ascending: false }),
    client
      .from('restaurants')
      .select('*, owner:profiles(id, full_name, email, phone, account_status), subscription:subscriptions(*)')
      .order('created_at', { ascending: false }),
    client
      .from('orders')
      .select('*, order_items(*), restaurant:restaurants(id, name, slug)')
      .order('created_at', { ascending: false })
      .limit(250),
    client
      .from('subscriptions')
      .select('*, restaurant:restaurants(id, name, slug, city, is_active), owner:profiles(id, full_name, email, phone)')
      .order('created_at', { ascending: false }),
    client
      .from('subscription_history')
      .select('*, restaurant:restaurants(id, name, slug)')
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('reviews')
      .select('*, restaurant:restaurants(id, name, slug)')
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('admin_audit_logs')
      .select('*, actor:profiles(full_name, email)')
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('contact_inquiries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (ownersRes.error) throw normalizeError(ownersRes.error, 'Failed to load owners.');
  if (restaurantsRes.error) throw normalizeError(restaurantsRes.error, 'Failed to load restaurants.');
  if (ordersRes.error) throw normalizeError(ordersRes.error, 'Failed to load orders.');
  if (subsRes.error) throw normalizeError(subsRes.error, 'Failed to load subscriptions.');
  if (subHistRes.error) throw normalizeError(subHistRes.error, 'Failed to load subscription history.');
  if (reviewsRes.error) throw normalizeError(reviewsRes.error, 'Failed to load reviews.');
  if (logsRes.error) throw normalizeError(logsRes.error, 'Failed to load audit logs.');

  const restaurants = (restaurantsRes.data ?? []).map((row: Record<string, unknown>) => {
    const rawSub = row.subscription;
    const subscription = Array.isArray(rawSub)
      ? ((rawSub[0] as Subscription | undefined) ?? null)
      : ((rawSub as Subscription | null) ?? null);
    return {
      ...(row as unknown as Restaurant),
      subscription,
    };
  });

  return {
    owners: (ownersRes.data ?? []) as Profile[],
    restaurants,
    orders: (ordersRes.data ?? []).map((o) => ({
      ...(o as Order),
      total_amount: Number((o as Order).total_amount),
    })),
    subscriptions: (subsRes.data ?? []).map((s) => ({
      ...(s as Subscription),
      monthly_amount: Number((s as Subscription).monthly_amount),
    })),
    subscriptionHistory: (subHistRes.data ?? []).map((h) => ({
      ...(h as SubscriptionHistory),
      amount: Number((h as SubscriptionHistory).amount),
    })),
    reviews: (reviewsRes.data ?? []) as Review[],
    auditLogs: (logsRes.data ?? []) as AdminAuditLog[],
    inquiries: (inquiriesRes.data ?? []) as ContactInquiry[],
  };
}

export async function adminManageSubscription(params: {
  subscriptionId: string;
  action: 'activate' | 'extend' | 'expire' | 'suspend';
  days?: number;
  notes?: string;
}): Promise<Subscription> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_manage_subscription', {
    p_subscription_id: params.subscriptionId,
    p_action: params.action,
    p_days: params.days ?? 30,
    p_notes: params.notes ?? '',
  });
  if (error) throw normalizeError(error, 'Failed to update subscription.');
  return data as Subscription;
}

export async function adminSetOwnerStatus(
  ownerId: string,
  status: AccountStatus
): Promise<Profile> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_set_owner_status', {
    p_owner_id: ownerId,
    p_status: status,
  });
  if (error) throw normalizeError(error, 'Failed to update owner account status.');
  return data as Profile;
}

export async function adminSetRestaurantActive(
  restaurantId: string,
  isActive: boolean,
  note = ''
): Promise<Restaurant> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_set_restaurant_active', {
    p_restaurant_id: restaurantId,
    p_is_active: isActive,
    p_note: note,
  });
  if (error) throw normalizeError(error, 'Failed to update restaurant status.');
  return data as Restaurant;
}

export async function adminModerateReview(
  reviewId: string,
  isPublished: boolean,
  note = ''
): Promise<Review> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_moderate_review', {
    p_review_id: reviewId,
    p_is_published: isPublished,
    p_note: note,
  });
  if (error) throw normalizeError(error, 'Failed to moderate review.');
  return data as Review;
}
