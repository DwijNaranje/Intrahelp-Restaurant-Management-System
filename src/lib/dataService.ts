import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  isSchemaNotInitializedError,
  requireSupabase,
  supabase,
} from './supabase.ts';
import type {
  AdminAuditLog,
  FoodType,
  ManagerPermissions,
  MenuCategory,
  MenuItem,
  Order,
  OrderHistorySummary,
  OrderStatus,
  PlacedOrderResult,
  Profile,
  PublicMenuResponse,
  Restaurant,
  RestaurantMember,
  RestaurantSettings,
  RestaurantTable,
  Review,
  Subscription,
  SubscriptionHistory,
  TrackedOrderDetail,
} from '../types.ts';
import { CAFE_DURGA_SLUG } from '../types.ts';
import { buildTableMenuPath, normalizeWhatsAppNumber } from './whatsapp.ts';

function normalizeError(error: { message?: string; code?: string } | null, fallback: string): Error {
  if (!error) return new Error(fallback);
  if (isSchemaNotInitializedError(error)) {
    return new Error(
      'Database tables are not set up yet. Run 001_cafe_durga_schema.sql through 005_single_restaurant_cafe_durga.sql in your Supabase SQL Editor, then refresh.'
    );
  }
  if (error.code === '23505') {
    return new Error('A record with that unique value already exists.');
  }
  return new Error(error.message || fallback);
}

/**
 * Extracts structured `{ error: string }` payloads returned by Supabase Edge Functions
 * (including non-2xx responses where supabase-js wraps the Response on `error.context`).
 */
export async function extractEdgeFunctionError(
  error: unknown,
  fallback: string
): Promise<string> {
  if (error && typeof error === 'object') {
    const errObj = error as { message?: string; context?: Response };
    if (errObj.context && typeof errObj.context.json === 'function') {
      try {
        const cloned =
          typeof errObj.context.clone === 'function' ? errObj.context.clone() : errObj.context;
        const parsed = (await cloned.json()) as { error?: string; message?: string };
        if (parsed?.error) return parsed.error;
        if (parsed?.message) return parsed.message;
      } catch {
        // Ignore JSON parse failures on non-JSON responses
      }
    }
    if (errObj.message) {
      if (errObj.message.toLowerCase().includes('failed to send a request to the edge function')) {
        return 'Required Supabase Edge Function is not deployed yet. Deploy the Café Durga Edge Functions (register-cafe-durga-owner, manage-cafe-durga-manager, manager-username-login) and retry.';
      }
      return errObj.message;
    }
  }
  return fallback;
}

// ============================================================================
// SINGLE-RESTAURANT OWNER REGISTRATION & MANAGER AUTH HELPERS
// ============================================================================

export async function checkCafeDurgaOwnerExists(): Promise<boolean> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('cafe_durga_owner_exists');
  if (error) {
    throw normalizeError(
      error,
      'Unable to check Café Durga owner status. Ensure migration 005_single_restaurant_cafe_durga.sql has been applied.'
    );
  }
  return Boolean(data);
}

export async function registerCafeDurgaOwner(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
}): Promise<{ ok: true }> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke('register-cafe-durga-owner', {
    body: {
      fullName: params.fullName.trim(),
      email: params.email.trim().toLowerCase(),
      phone: params.phone.trim(),
      password: params.password,
      confirmPassword: params.confirmPassword,
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'Unable to register owner account.'));
  }

  const payload = data as { ok?: boolean; error?: string } | null;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'Unable to register owner account.');
  }
  return { ok: true };
}

export async function invokeManagerUsernameLogin(params: {
  username: string;
  password: string;
}): Promise<{ access_token: string; refresh_token: string }> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke('manager-username-login', {
    body: {
      username: params.username.trim().toLowerCase(),
      password: params.password,
    },
  });

  if (error) {
    throw new Error(
      await extractEdgeFunctionError(error, 'Invalid manager username or password.')
    );
  }

  const payload = data as {
    ok?: boolean;
    access_token?: string;
    refresh_token?: string;
    error?: string;
  } | null;

  if (!payload?.ok || !payload.access_token || !payload.refresh_token) {
    throw new Error(payload?.error || 'Invalid manager username or password.');
  }

  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
  };
}

// ============================================================================
// PUBLIC CUSTOMER RPCs (No Authentication Required)
// ============================================================================

export async function fetchPublicRestaurantMenu(
  slug = CAFE_DURGA_SLUG,
  tableParam: string | null = null
): Promise<PublicMenuResponse> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_public_restaurant_menu', {
    p_slug: slug || CAFE_DURGA_SLUG,
    p_table_param: tableParam || null,
  });
  if (error) throw normalizeError(error, 'Unable to load the Café Durga menu.');
  return data as PublicMenuResponse;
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
    p_restaurant_slug: params.restaurantSlug || CAFE_DURGA_SLUG,
    p_table_param: params.tableParam || null,
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_special_instructions: params.specialInstructions,
    p_items: params.items,
    p_idempotency_key: params.idempotencyKey,
  });
  if (error) throw normalizeError(error, 'Could not place your order.');
  return data as PlacedOrderResult;
}

export async function fetchOrderByTrackingToken(
  trackingToken: string
): Promise<TrackedOrderDetail | null> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('get_order_by_tracking_token', {
    p_tracking_token: trackingToken,
  });
  if (error) throw normalizeError(error, 'Unable to load order tracking information.');
  return (data as TrackedOrderDetail | null) ?? null;
}

export async function fetchOrdersByTrackingTokens(
  tokens: string[]
): Promise<OrderHistorySummary[]> {
  if (!tokens.length || !supabase) return [];
  const { data, error } = await supabase.rpc('get_orders_by_tracking_tokens', {
    p_tokens: tokens.slice(0, 30),
  });
  if (error) throw normalizeError(error, 'Unable to load your order history.');
  return ((data as OrderHistorySummary[]) ?? []).map((o) => ({
    ...o,
    total_amount: Number(o.total_amount),
    item_count: Number(o.item_count),
  }));
}

export async function submitPublicReview(params: {
  trackingToken: string;
  customerName: string;
  rating: number;
  comment: string;
}): Promise<{ id: string; is_published: boolean }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('submit_public_review', {
    p_tracking_token: params.trackingToken,
    p_customer_name: params.customerName,
    p_rating: params.rating,
    p_comment: params.comment,
  });
  if (error) throw normalizeError(error, 'Unable to submit your review.');
  return data as { id: string; is_published: boolean };
}

/**
 * Subscribes a customer on /order/:tracking_token to live status broadcasts
 * without exposing public SELECT access on public.orders.
 */
export function subscribeToOrderTrackingBroadcast(
  trackingToken: string,
  onStatusUpdated: () => void
): () => void {
  if (!supabase || !trackingToken) return () => {};
  const channel: RealtimeChannel = supabase
    .channel(`order-track:${trackingToken}`)
    .on('broadcast', { event: 'status_updated' }, () => {
      onStatusUpdated();
    })
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

async function broadcastOrderStatusUpdate(trackingToken: string): Promise<void> {
  if (!supabase || !trackingToken) return;
  const channel = supabase.channel(`order-track:${trackingToken}`);
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      void supabase?.removeChannel(channel);
      resolve();
    }, 1200);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          .send({
            type: 'broadcast',
            event: 'status_updated',
            payload: { at: Date.now() },
          })
          .finally(() => {
            clearTimeout(timer);
            setTimeout(() => {
              void supabase?.removeChannel(channel);
              resolve();
            }, 150);
          });
      }
    });
  });
}

// ============================================================================
// OWNER & MANAGER SCOPED OPERATIONS (Enforced by RLS & Trusted RPCs)
// ============================================================================

export async function fetchCafeDurgaRestaurant(): Promise<Restaurant | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurants')
    .select('*, subscription:subscriptions(*)')
    .eq('slug', CAFE_DURGA_SLUG)
    .maybeSingle();

  if (error) throw normalizeError(error, 'Failed to load Café Durga workspace.');
  if (!data) return null;

  const row = data as Record<string, unknown>;
  const rawSub = row.subscription;
  const subscription = Array.isArray(rawSub)
    ? ((rawSub[0] as Subscription | undefined) ?? null)
    : ((rawSub as Subscription | null) ?? null);

  return {
    ...(row as unknown as Restaurant),
    subscription,
  };
}

export async function fetchAccessibleRestaurants(): Promise<Restaurant[]> {
  const cafeDurga = await fetchCafeDurgaRestaurant();
  return cafeDurga ? [cafeDurga] : [];
}

export async function fetchRestaurantSettings(
  restaurantId: string
): Promise<RestaurantSettings | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_settings')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (error) throw normalizeError(error, 'Failed to load restaurant settings.');
  return data as RestaurantSettings | null;
}

export async function updateRestaurantDetails(
  restaurantId: string,
  updates: Partial<{
    name: string;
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
  }>
): Promise<Restaurant> {
  const client = requireSupabase();
  const clean: Record<string, unknown> = { ...updates };
  if (typeof updates.whatsapp_number === 'string') {
    clean.whatsapp_number = normalizeWhatsAppNumber(updates.whatsapp_number);
  }
  const { data, error } = await client
    .from('restaurants')
    .update(clean)
    .eq('id', restaurantId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to save restaurant details.');
  return data as Restaurant;
}

export async function updateRestaurantSettings(
  restaurantId: string,
  updates: Partial<{
    whatsapp_order_prefix: string;
    allow_whatsapp_orders: boolean;
    require_customer_phone: boolean;
    allow_walkin_orders: boolean;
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
  if (error || !data) throw normalizeError(error, 'Failed to save ordering settings.');
  return data as RestaurantSettings;
}

// --- Categories & Menu Items ---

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
  is_extras_category?: boolean;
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
      is_extras_category: params.is_extras_category ?? false,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to create category.');
  return data as MenuCategory;
}

export async function updateMenuCategory(
  categoryId: string,
  updates: Partial<{
    name: string;
    description: string;
    display_order: number;
    is_active: boolean;
    is_extras_category: boolean;
  }>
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
  is_extra_charge?: boolean;
  needs_owner_verification?: boolean;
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
      is_extra_charge: params.is_extra_charge ?? false,
      needs_owner_verification: params.needs_owner_verification ?? false,
      verification_note: '',
      display_order: params.display_order ?? 0,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to add menu item.');
  return { ...(data as MenuItem), price: Number((data as MenuItem).price) };
}

export async function ownerUpdateMenuItem(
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
    is_extra_charge: boolean;
    needs_owner_verification: boolean;
    verification_note: string;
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

export async function managerUpdateMenuItem(params: {
  itemId: string;
  isAvailable?: boolean;
  name?: string;
  description?: string;
  price?: number;
}): Promise<MenuItem> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('manager_update_menu_item', {
    p_item_id: params.itemId,
    p_is_available: params.isAvailable ?? null,
    p_name: params.name ?? null,
    p_description: params.description ?? null,
    p_price: params.price ?? null,
  });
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
  const { data, error } = await client
    .from('restaurant_tables')
    .insert({
      restaurant_id: params.restaurant_id,
      table_number: params.table_number,
      table_name: params.table_name.trim(),
      qr_code_url: buildTableMenuPath(params.restaurant_slug, params.table_number, 1),
      qr_version: 1,
      is_active: true,
    })
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to add table.');
  return data as RestaurantTable;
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

export async function deleteTable(tableId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('restaurant_tables').delete().eq('id', tableId);
  if (error) throw normalizeError(error, 'Failed to delete table.');
}

// --- Orders + Live Realtime ---

export async function fetchRestaurantOrders(restaurantId: string): Promise<Order[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('orders')
    .select('*, order_items(*), order_status_history(*)')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw normalizeError(error, 'Failed to load orders.');
  return (data ?? []).map((o) => {
    const ord = o as Order;
    return {
      ...ord,
      subtotal_amount: Number(ord.subtotal_amount),
      extras_amount: Number(ord.extras_amount),
      total_amount: Number(ord.total_amount),
      order_status_history: [...(ord.order_status_history ?? [])].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      ),
    };
  });
}

export async function updateOrderWorkflow(params: {
  orderId: string;
  trackingToken?: string;
  newStatus?: OrderStatus;
  internalNotes?: string;
  historyNote?: string;
}): Promise<Order> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('update_order_workflow', {
    p_order_id: params.orderId,
    p_new_status: params.newStatus ?? null,
    p_internal_notes: params.internalNotes ?? null,
    p_history_note: params.historyNote ?? '',
  });
  if (error || !data) throw normalizeError(error, 'Failed to update order.');
  const updated = data as Order;
  if (params.trackingToken || updated.tracking_token) {
    void broadcastOrderStatusUpdate(params.trackingToken || updated.tracking_token);
  }
  return {
    ...updated,
    subtotal_amount: Number(updated.subtotal_amount),
    extras_amount: Number(updated.extras_amount),
    total_amount: Number(updated.total_amount),
  };
}

export function subscribeToRestaurantOrders(
  restaurantId: string,
  onOrderEvent: () => void
): () => void {
  if (!supabase) return () => {};
  const channel: RealtimeChannel = supabase
    .channel(`staff-orders:${restaurantId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'orders',
        filter: `restaurant_id=eq.${restaurantId}`,
      },
      () => onOrderEvent()
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

// --- Managers & Granular Permissions ---

export async function fetchRestaurantManagers(restaurantId: string): Promise<RestaurantMember[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_members')
    .select('*, profile:profiles(id, full_name, email, username, phone, role, account_status)')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: true });
  if (error) throw normalizeError(error, 'Failed to load restaurant managers.');
  return (data ?? []) as RestaurantMember[];
}

export async function createCafeDurgaManager(params: {
  fullName: string;
  username: string;
  password: string;
  confirmPassword: string;
  phone?: string;
  permissions: ManagerPermissions;
}): Promise<RestaurantMember> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke('manage-cafe-durga-manager', {
    body: {
      action: 'create',
      fullName: params.fullName.trim(),
      username: params.username.trim().toLowerCase(),
      password: params.password,
      confirmPassword: params.confirmPassword,
      phone: (params.phone ?? '').trim(),
      permissions: params.permissions,
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'Unable to create manager account.'));
  }

  const payload = data as { ok?: boolean; member?: RestaurantMember; error?: string } | null;
  if (!payload?.ok || !payload.member) {
    throw new Error(payload?.error || 'Unable to create manager account.');
  }
  return payload.member;
}

export async function resetCafeDurgaManagerPassword(params: {
  memberId: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<void> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke('manage-cafe-durga-manager', {
    body: {
      action: 'reset_password',
      memberId: params.memberId,
      newPassword: params.newPassword,
      confirmPassword: params.confirmPassword,
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'Unable to reset manager password.'));
  }

  const payload = data as { ok?: boolean; error?: string } | null;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'Unable to reset manager password.');
  }
}

export async function toggleCafeDurgaManagerStatus(params: {
  memberId: string;
  isActive: boolean;
}): Promise<RestaurantMember> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke('manage-cafe-durga-manager', {
    body: {
      action: 'toggle_status',
      memberId: params.memberId,
      isActive: params.isActive,
    },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'Unable to update manager status.'));
  }

  const payload = data as { ok?: boolean; member?: RestaurantMember; error?: string } | null;
  if (!payload?.ok || !payload.member) {
    throw new Error(payload?.error || 'Unable to update manager status.');
  }
  return payload.member;
}

export async function updateManagerMember(
  memberId: string,
  updates: Partial<{
    display_name: string;
    contact_phone: string;
    permissions: ManagerPermissions;
    is_active: boolean;
  }>
): Promise<RestaurantMember> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('restaurant_members')
    .update(updates)
    .eq('id', memberId)
    .select('*, profile:profiles(id, full_name, email, username, phone, role, account_status)')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update manager settings.');
  return data as RestaurantMember;
}

export async function revokeManagerMember(memberId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('restaurant_members').delete().eq('id', memberId);
  if (error) throw normalizeError(error, 'Failed to revoke manager access.');
}

// --- Reviews Moderation ---

export async function fetchRestaurantReviews(restaurantId: string): Promise<Review[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reviews')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(250);
  if (error) throw normalizeError(error, 'Failed to load reviews.');
  return (data ?? []) as Review[];
}

export async function moderateRestaurantReview(
  reviewId: string,
  isPublished: boolean,
  moderationNote = ''
): Promise<Review> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('reviews')
    .update({
      is_published: isPublished,
      moderation_note: moderationNote.trim(),
    })
    .eq('id', reviewId)
    .select('*')
    .single();
  if (error || !data) throw normalizeError(error, 'Failed to update review visibility.');
  return data as Review;
}

// --- Subscription & Super Admin ---

export async function fetchSubscriptionDetails(restaurantId: string): Promise<{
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
      .limit(40),
  ]);
  if (subRes.error) throw normalizeError(subRes.error, 'Failed to load subscription.');
  if (histRes.error) throw normalizeError(histRes.error, 'Failed to load subscription history.');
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

export async function fetchSuperAdminOverview(): Promise<{
  profiles: Profile[];
  restaurants: Restaurant[];
  subscriptions: Subscription[];
  auditLogs: AdminAuditLog[];
}> {
  const client = requireSupabase();
  const [profRes, restRes, subRes, logRes] = await Promise.all([
    client.from('profiles').select('*').order('created_at', { ascending: false }),
    client.from('restaurants').select('*, subscription:subscriptions(*)').order('created_at', { ascending: false }),
    client
      .from('subscriptions')
      .select('*, restaurant:restaurants(id, name, branch_name, slug, is_active)')
      .order('created_at', { ascending: false }),
    client.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
  ]);
  if (profRes.error) throw normalizeError(profRes.error, 'Failed to load accounts.');
  if (restRes.error) throw normalizeError(restRes.error, 'Failed to load restaurants.');
  if (subRes.error) throw normalizeError(subRes.error, 'Failed to load subscriptions.');
  if (logRes.error) throw normalizeError(logRes.error, 'Failed to load audit logs.');

  return {
    profiles: (profRes.data ?? []) as Profile[],
    restaurants: (restRes.data ?? []) as Restaurant[],
    subscriptions: (subRes.data ?? []) as Subscription[],
    auditLogs: (logRes.data ?? []) as AdminAuditLog[],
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
  if (error || !data) throw normalizeError(error, 'Failed to update subscription.');
  return data as Subscription;
}

export async function adminAssignOwner(
  restaurantId: string,
  ownerEmail: string
): Promise<Restaurant> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_assign_restaurant_owner', {
    p_restaurant_id: restaurantId,
    p_owner_email: ownerEmail,
  });
  if (error || !data) throw normalizeError(error, 'Failed to assign restaurant owner.');
  return data as Restaurant;
}
