import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  ClipboardList,
  CreditCard,
  Download,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  Upload,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createCafeDurgaManager,
  createMenuCategory,
  createMenuItem,
  createTable,
  deleteMenuCategory,
  deleteMenuItem,
  deleteTable,
  fetchCafeDurgaRestaurant,
  fetchMenuCategories,
  fetchMenuItems,
  fetchRestaurantManagers,
  fetchRestaurantOrders,
  fetchRestaurantReviews,
  fetchRestaurantSettings,
  fetchSubscriptionDetails,
  fetchTables,
  moderateRestaurantReview,
  ownerUpdateMenuItem,
  resetCafeDurgaManagerPassword,
  revokeManagerMember,
  subscribeToRestaurantOrders,
  toggleCafeDurgaManagerStatus,
  updateManagerMember,
  updateMenuCategory,
  updateOrderWorkflow,
  updateRestaurantDetails,
  updateRestaurantSettings,
  updateTable,
} from '../lib/dataService.ts';
import { validateManagerCreationInput } from '../lib/authRouting.ts';
import { uploadRestaurantImage } from '../lib/supabase.ts';
import {
  downloadTableQrCard,
  generateQrDataUrl,
  getAbsoluteTableUrl,
  isTemporaryPreviewOrigin,
  readSavedQrOrigin,
  resolveQrOrigin,
  saveQrOrigin,
} from '../lib/qr.ts';
import { buildTableMenuPath } from '../lib/whatsapp.ts';
import {
  CAFE_DURGA_DISPLAY_NAME,
  DEFAULT_MANAGER_PERMISSIONS,
  formatDateIN,
  formatDateTimeIN,
  formatINR,
  isSubscriptionActive,
  ORDER_STATUS_META,
  type FoodType,
  type ManagerPermissions,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderStatus,
  type Restaurant,
  type RestaurantMember,
  type RestaurantSettings,
  type RestaurantTable,
  type Review,
  type Subscription,
  type SubscriptionHistory,
} from '../types.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { VegBadge } from '../components/VegBadge.tsx';
import { AnalyticsPanel } from '../components/AnalyticsPanel.tsx';

interface OwnerDashboardProps {
  onNavigate: (to: string) => void;
}

type OwnerTab =
  | 'overview'
  | 'orders'
  | 'analytics'
  | 'restaurant'
  | 'menu'
  | 'tables'
  | 'managers'
  | 'reviews'
  | 'subscription';

const NAV_ITEMS: Array<{ id: OwnerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'orders', label: 'Live Orders', icon: ClipboardList },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'menu', label: 'Menu & Pricing', icon: UtensilsCrossed },
  { id: 'tables', label: 'Tables & QR Codes', icon: QrCode },
  { id: 'managers', label: 'Managers', icon: Users },
  { id: 'reviews', label: 'Reviews', icon: Star },
  { id: 'restaurant', label: 'Restaurant Profile', icon: Store },
  { id: 'subscription', label: 'Subscription', icon: CreditCard },
];

const PERMISSION_LABELS: Array<{ key: keyof ManagerPermissions; label: string; desc: string }> = [
  { key: 'can_manage_orders', label: 'View & Manage Orders', desc: 'View live incoming orders and kitchen notes' },
  { key: 'can_update_order_status', label: 'Update Order Status', desc: 'Accept, prepare, mark ready, or reject orders' },
  { key: 'can_complete_orders', label: 'Complete Orders', desc: 'Mark orders as Completed' },
  { key: 'can_edit_items', label: 'Edit Menu Items', desc: 'Update dish names and descriptions' },
  { key: 'can_edit_prices', label: 'Edit Menu Prices', desc: 'Modify menu item prices (₹)' },
  { key: 'can_view_analytics', label: 'View Analytics', desc: 'Access order trends & top dishes' },
  { key: 'can_manage_managers', label: 'Manage Other Managers', desc: 'Add or toggle other floor managers' },
];

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({ onNavigate }) => {
  const { profile, memberships, loading: authLoading, isConfigured, schemaNeedsMigration, signOut } =
    useAuth();

  const [tab, setTab] = useState<OwnerTab>('overview');
  const [activeRestaurant, setActiveRestaurant] = useState<Restaurant | null>(null);
  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [managers, setManagers] = useState<RestaurantMember[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [subHistory, setSubHistory] = useState<SubscriptionHistory[]>([]);

  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Order filters & detail selection
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderNoteDraft, setOrderNoteDraft] = useState<string>('');
  const [updatingOrder, setUpdatingOrder] = useState<boolean>(false);

  // Restaurant profile form
  const [restForm, setRestForm] = useState<Partial<Restaurant>>({});
  const [settingsForm, setSettingsForm] = useState<Partial<RestaurantSettings>>({});
  const [savingRest, setSavingRest] = useState<boolean>(false);
  const [uploadingAsset, setUploadingAsset] = useState<string | null>(null);

  // Menu state
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState<string>('all');
  const [onlyUnverified, setOnlyUnverified] = useState<boolean>(false);
  const [newCatName, setNewCatName] = useState<string>('');
  const [newCatDesc, setNewCatDesc] = useState<string>('');
  const [newCatExtras, setNewCatExtras] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<Partial<MenuItem> | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Tables & QR state
  const [newTableNumber, setNewTableNumber] = useState<string>('');
  const [newTableName, setNewTableName] = useState<string>('');
  const [qrOrigin, setQrOrigin] = useState<string>(() => readSavedQrOrigin());
  const [qrOriginDraft, setQrOriginDraft] = useState<string>(() => readSavedQrOrigin());
  const [qrPreviews, setQrPreviews] = useState<Record<string, string>>({});
  const [downloadingAllQrs, setDownloadingAllQrs] = useState<boolean>(false);

  // Manager creation & password reset state
  const [mgrUsername, setMgrUsername] = useState<string>('');
  const [mgrPassword, setMgrPassword] = useState<string>('');
  const [mgrConfirmPassword, setMgrConfirmPassword] = useState<string>('');
  const [mgrName, setMgrName] = useState<string>('');
  const [mgrPhone, setMgrPhone] = useState<string>('');
  const [mgrPerms, setMgrPerms] = useState<ManagerPermissions>({ ...DEFAULT_MANAGER_PERMISSIONS });
  const [savingMgr, setSavingMgr] = useState<boolean>(false);
  const [resetTargetMemberId, setResetTargetMemberId] = useState<string | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState<string>('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState<string>('');
  const [resettingPassword, setResettingPassword] = useState<boolean>(false);

  // Review filter
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'published'>('all');

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const isOwnerRole =
    profile?.role === 'owner' ||
    profile?.role === 'super_admin' ||
    memberships.some((m) => m.member_role === 'owner' && m.is_active);

  const loadWorkspace = useCallback(async () => {
    if (!isConfigured || !profile) {
      setLoadingData(false);
      return;
    }
    setLoadingData(true);
    try {
      const target = await fetchCafeDurgaRestaurant();
      setActiveRestaurant(target);
      if (!target) {
        setLoadingData(false);
        return;
      }
      setRestForm(target);

      const [setRes, catRes, itemRes, tabRes, ordRes, mgrRes, revRes, subRes] = await Promise.all([
        fetchRestaurantSettings(target.id),
        fetchMenuCategories(target.id),
        fetchMenuItems(target.id),
        fetchTables(target.id),
        fetchRestaurantOrders(target.id),
        fetchRestaurantManagers(target.id),
        fetchRestaurantReviews(target.id),
        fetchSubscriptionDetails(target.id),
      ]);

      setSettings(setRes);
      if (setRes) setSettingsForm(setRes);
      setCategories(catRes);
      setItems(itemRes);
      setTables(tabRes);
      setOrders(ordRes);
      setManagers(mgrRes);
      setReviews(revRes);
      setSubscription(subRes.subscription);
      setSubHistory(subRes.history);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoadingData(false);
    }
  }, [isConfigured, profile, showToast]);

  useEffect(() => {
    if (!authLoading && profile && isOwnerRole) {
      void loadWorkspace();
    }
  }, [authLoading, profile, isOwnerRole, loadWorkspace]);

  // Realtime live orders subscription
  useEffect(() => {
    if (!activeRestaurant?.id) return;
    const unsub = subscribeToRestaurantOrders(activeRestaurant.id, () => {
      void fetchRestaurantOrders(activeRestaurant.id)
        .then((fresh) => setOrders(fresh))
        .catch(() => {});
    });
    return unsub;
  }, [activeRestaurant?.id]);

  const activeQrOrigin = useMemo(() => resolveQrOrigin(qrOrigin), [qrOrigin]);
  const qrOriginIsTemporary = useMemo(
    () => isTemporaryPreviewOrigin(activeQrOrigin),
    [activeQrOrigin]
  );

  // Generate QR previews whenever tables or target QR domain change
  useEffect(() => {
    if (!activeRestaurant || tables.length === 0) return;
    let cancelled = false;
    const buildAll = async () => {
      const map: Record<string, string> = {};
      for (const t of tables) {
        const url = getAbsoluteTableUrl(
          activeRestaurant.slug,
          t.table_number,
          t.qr_version,
          qrOrigin || undefined
        );
        map[t.id] = await generateQrDataUrl(url, 220);
      }
      if (!cancelled) setQrPreviews(map);
    };
    void buildAll();
    return () => {
      cancelled = true;
    };
  }, [activeRestaurant, tables, qrOrigin]);

  // Derived metrics
  const kpis = useMemo(() => {
    const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
      new Date()
    );
    const todaysOrders = orders.filter(
      (o) =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
          new Date(o.created_at)
        ) === todayKey
    );
    const pendingOrders = orders.filter((o) => o.status === 'pending');
    const completedOrders = orders.filter((o) => o.status === 'completed');
    const validOrders = orders.filter((o) => o.status !== 'rejected' && o.status !== 'cancelled');
    const totalValue = validOrders.reduce((s, o) => s + Number(o.total_amount), 0);
    const avgValue = validOrders.length > 0 ? totalValue / validOrders.length : 0;
    const unverifiedCount = items.filter((i) => i.needs_owner_verification).length;
    const pendingReviews = reviews.filter((r) => !r.is_published).length;

    return {
      totalOrders: orders.length,
      todaysCount: todaysOrders.length,
      pendingCount: pendingOrders.length,
      completedCount: completedOrders.length,
      totalValue,
      avgValue,
      unverifiedCount,
      pendingReviews,
    };
  }, [orders, items, reviews]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_phone.toLowerCase().includes(q) ||
        o.table_name_snapshot.toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, orderSearch]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0] ?? null,
    [orders, selectedOrderId, filteredOrders]
  );

  useEffect(() => {
    if (selectedOrder) {
      setOrderNoteDraft(selectedOrder.internal_notes || '');
    }
  }, [selectedOrder]);

  const filteredMenuItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return items.filter((it) => {
      if (onlyUnverified && !it.needs_owner_verification) return false;
      if (menuCategoryFilter !== 'all' && it.category_id !== menuCategoryFilter) return false;
      if (!q) return true;
      return it.name.toLowerCase().includes(q) || it.description.toLowerCase().includes(q);
    });
  }, [items, onlyUnverified, menuCategoryFilter, menuSearch]);

  const filteredReviews = useMemo(() => {
    if (reviewFilter === 'pending') return reviews.filter((r) => !r.is_published);
    if (reviewFilter === 'published') return reviews.filter((r) => r.is_published);
    return reviews;
  }, [reviews, reviewFilter]);

  // Handlers
  const handleOrderStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    setUpdatingOrder(true);
    try {
      await updateOrderWorkflow({
        orderId: order.id,
        trackingToken: order.tracking_token,
        newStatus: nextStatus,
        internalNotes: orderNoteDraft,
      });
      const fresh = await fetchRestaurantOrders(order.restaurant_id);
      setOrders(fresh);
      showToast('ok', `Order ${order.order_code} marked ${ORDER_STATUS_META[nextStatus].label}.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setUpdatingOrder(false);
    }
  };

  const handleSaveOrderNotes = async (order: Order) => {
    setUpdatingOrder(true);
    try {
      await updateOrderWorkflow({
        orderId: order.id,
        trackingToken: order.tracking_token,
        internalNotes: orderNoteDraft,
      });
      const fresh = await fetchRestaurantOrders(order.restaurant_id);
      setOrders(fresh);
      showToast('ok', 'Internal staff note saved.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setUpdatingOrder(false);
    }
  };

  const handleSaveRestaurantProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    setSavingRest(true);
    try {
      const updated = await updateRestaurantDetails(activeRestaurant.id, {
        name: restForm.name,
        branch_name: restForm.branch_name,
        description: restForm.description,
        logo_url: restForm.logo_url,
        cover_image_url: restForm.cover_image_url,
        address: restForm.address,
        city: restForm.city,
        state: restForm.state,
        pincode: restForm.pincode,
        contact_number: restForm.contact_number,
        secondary_contact_number: restForm.secondary_contact_number,
        whatsapp_number: restForm.whatsapp_number,
        whatsapp_verified: restForm.whatsapp_verified,
        opening_hours: restForm.opening_hours,
        google_maps_url: restForm.google_maps_url,
        instagram_url: restForm.instagram_url,
        facebook_url: restForm.facebook_url,
        hero_heading: restForm.hero_heading,
        hero_subtext: restForm.hero_subtext,
        about_story: restForm.about_story,
        is_active: restForm.is_active,
      });
      const updatedSettings = await updateRestaurantSettings(activeRestaurant.id, {
        whatsapp_order_prefix: settingsForm.whatsapp_order_prefix,
        allow_whatsapp_orders: settingsForm.allow_whatsapp_orders,
        require_customer_phone: settingsForm.require_customer_phone,
        allow_walkin_orders: settingsForm.allow_walkin_orders,
        tax_note: settingsForm.tax_note,
        welcome_message: settingsForm.welcome_message,
      });
      setActiveRestaurant((prev) => (prev ? { ...prev, ...updated } : updated));
      setSettings(updatedSettings);
      showToast('ok', 'Restaurant profile & ordering settings saved.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save restaurant settings.');
    } finally {
      setSavingRest(false);
    }
  };

  const handleAssetUpload = async (
    bucket: 'restaurant-logos' | 'restaurant-covers' | 'menu-items',
    file: File,
    onUrl: (url: string) => void
  ) => {
    if (!activeRestaurant) return;
    setUploadingAsset(bucket);
    try {
      const publicUrl = await uploadRestaurantImage(bucket, activeRestaurant.id, file);
      onUrl(publicUrl);
      showToast('ok', 'Image uploaded cleanly.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant || !newCatName.trim()) return;
    try {
      const created = await createMenuCategory({
        restaurant_id: activeRestaurant.id,
        name: newCatName,
        description: newCatDesc,
        display_order: categories.length + 1,
        is_extras_category: newCatExtras,
      });
      setCategories((prev) => [...prev, created]);
      setNewCatName('');
      setNewCatDesc('');
      setNewCatExtras(false);
      showToast('ok', `Category "${created.name}" created.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create category.');
    }
  };

  const handleMoveCategory = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const current = categories[index];
    const swap = categories[targetIdx];
    try {
      await Promise.all([
        updateMenuCategory(current.id, { display_order: swap.display_order }),
        updateMenuCategory(swap.id, { display_order: current.display_order }),
      ]);
      const fresh = await fetchMenuCategories(current.restaurant_id);
      setCategories(fresh);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to reorder categories.');
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    try {
      await deleteMenuCategory(catId);
      setCategories((prev) => prev.filter((c) => c.id !== catId));
      setItems((prev) => prev.filter((i) => i.category_id !== catId));
      setConfirmDeleteId(null);
      showToast('ok', 'Category deleted.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete category.');
    }
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant || !editingItem) return;
    if (!editingItem.name?.trim() || !editingItem.category_id) {
      showToast('err', 'Dish name and category are required.');
      return;
    }
    try {
      if (editingItem.id) {
        const updated = await ownerUpdateMenuItem(editingItem.id, {
          category_id: editingItem.category_id,
          name: editingItem.name.trim(),
          description: (editingItem.description ?? '').trim(),
          price: Number(editingItem.price ?? 0),
          image_url: editingItem.image_url ?? '',
          food_type: (editingItem.food_type ?? 'veg') as FoodType,
          is_available: editingItem.is_available ?? true,
          is_featured: editingItem.is_featured ?? false,
          is_extra_charge: editingItem.is_extra_charge ?? false,
          needs_owner_verification: editingItem.needs_owner_verification ?? false,
          verification_note: editingItem.needs_owner_verification
            ? editingItem.verification_note ?? ''
            : '',
          display_order: Number(editingItem.display_order ?? 0),
        });
        setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        showToast('ok', `"${updated.name}" updated.`);
      } else {
        const created = await createMenuItem({
          restaurant_id: activeRestaurant.id,
          category_id: editingItem.category_id,
          name: editingItem.name.trim(),
          description: editingItem.description ?? '',
          price: Number(editingItem.price ?? 0),
          image_url: editingItem.image_url ?? '',
          food_type: (editingItem.food_type ?? 'veg') as FoodType,
          is_available: editingItem.is_available ?? true,
          is_featured: editingItem.is_featured ?? false,
          is_extra_charge: editingItem.is_extra_charge ?? false,
          needs_owner_verification: false,
          display_order: items.length + 1,
        });
        setItems((prev) => [...prev, created]);
        showToast('ok', `"${created.name}" added to menu.`);
      }
      setEditingItem(null);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save menu item.');
    }
  };

  const handleQuickVerifyItem = async (item: MenuItem) => {
    try {
      const updated = await ownerUpdateMenuItem(item.id, {
        needs_owner_verification: false,
        verification_note: '',
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      showToast('ok', `"${item.name}" marked verified.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to verify item.');
    }
  };

  const handleToggleItemAvailability = async (item: MenuItem) => {
    try {
      const updated = await ownerUpdateMenuItem(item.id, { is_available: !item.is_available });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update availability.');
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      await deleteMenuItem(itemId);
      setItems((prev) => prev.filter((it) => it.id !== itemId));
      setConfirmDeleteId(null);
      showToast('ok', 'Menu item deleted.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete item.');
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    const num = Number(newTableNumber);
    if (!Number.isInteger(num) || num <= 0) {
      showToast('err', 'Enter a valid positive table number.');
      return;
    }
    const label = newTableName.trim() || `Table ${String(num).padStart(2, '0')}`;
    try {
      const created = await createTable({
        restaurant_id: activeRestaurant.id,
        restaurant_slug: activeRestaurant.slug,
        table_number: num,
        table_name: label,
      });
      setTables((prev) => [...prev, created].sort((a, b) => a.table_number - b.table_number));
      setNewTableNumber('');
      setNewTableName('');
      showToast('ok', `${created.table_name} created with QR code.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to add table.');
    }
  };

  const handleToggleTable = async (t: RestaurantTable) => {
    try {
      const updated = await updateTable(t.id, { is_active: !t.is_active });
      setTables((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update table.');
    }
  };

  const handleRegenerateTableQr = async (t: RestaurantTable) => {
    if (!activeRestaurant) return;
    const nextVersion = (t.qr_version ?? 1) + 1;
    try {
      const updated = await updateTable(t.id, {
        qr_version: nextVersion,
        qr_code_url: buildTableMenuPath(activeRestaurant.slug, t.table_number, nextVersion),
      });
      setTables((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      showToast('ok', `QR regenerated (v${nextVersion}) for ${t.table_name}.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to regenerate QR.');
    }
  };

  const handleDeleteTable = async (tableId: string) => {
    try {
      await deleteTable(tableId);
      setTables((prev) => prev.filter((t) => t.id !== tableId));
      setConfirmDeleteId(null);
      showToast('ok', 'Table deleted.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete table.');
    }
  };

  const handleSaveQrOrigin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = qrOriginDraft.trim();
    if (!trimmed) {
      saveQrOrigin('');
      setQrOrigin('');
      setQrOriginDraft('');
      showToast('ok', 'QR domain reset to current site origin.');
      return;
    }
    const saved = saveQrOrigin(trimmed);
    if (!saved) {
      showToast('err', 'Please enter a valid domain or URL (e.g. https://cafedurga.vercel.app).');
      return;
    }
    setQrOrigin(saved);
    setQrOriginDraft(saved);
    showToast('ok', `All table QR codes updated to ${saved}`);
  };

  const handleDownloadAllQrs = async () => {
    if (!activeRestaurant) return;
    const activeTables = tables.filter((t) => t.is_active);
    if (activeTables.length === 0) return;
    setDownloadingAllQrs(true);
    try {
      for (const t of activeTables) {
        await downloadTableQrCard({
          restaurantName: activeRestaurant.name,
          branchName: activeRestaurant.branch_name,
          tableName: t.table_name,
          tableNumber: t.table_number,
          url: getAbsoluteTableUrl(
            activeRestaurant.slug,
            t.table_number,
            t.qr_version,
            qrOrigin || undefined
          ),
        });
        await new Promise((r) => setTimeout(r, 220));
      }
      showToast('ok', `Downloaded ${activeTables.length} branded table QR cards.`);
    } finally {
      setDownloadingAllQrs(false);
    }
  };

  const handleCreateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;

    const validation = validateManagerCreationInput({
      fullName: mgrName,
      username: mgrUsername,
      password: mgrPassword,
      confirmPassword: mgrConfirmPassword,
    });
    if (!validation.ok) {
      showToast('err', validation.error);
      return;
    }

    setSavingMgr(true);
    try {
      await createCafeDurgaManager({
        fullName: mgrName,
        username: validation.username,
        password: mgrPassword,
        confirmPassword: mgrConfirmPassword,
        phone: mgrPhone,
        permissions: mgrPerms,
      });
      const fresh = await fetchRestaurantManagers(activeRestaurant.id);
      setManagers(fresh);
      setMgrUsername('');
      setMgrPassword('');
      setMgrConfirmPassword('');
      setMgrName('');
      setMgrPhone('');
      setMgrPerms({ ...DEFAULT_MANAGER_PERMISSIONS });
      showToast(
        'ok',
        `Manager @${validation.username} created. They can sign in now at /manager_login.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to create manager.');
    } finally {
      setSavingMgr(false);
    }
  };

  const handleResetManagerPassword = async (member: RestaurantMember) => {
    if (resetNewPassword.length < 8) {
      showToast('err', 'New manager password must be at least 8 characters long.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      showToast('err', 'New password and confirm password do not match.');
      return;
    }
    setResettingPassword(true);
    try {
      await resetCafeDurgaManagerPassword({
        memberId: member.id,
        newPassword: resetNewPassword,
        confirmPassword: resetConfirmPassword,
      });
      setResetTargetMemberId(null);
      setResetNewPassword('');
      setResetConfirmPassword('');
      showToast(
        'ok',
        `Password updated for ${member.display_name || member.profile?.full_name || 'manager'}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to reset manager password.');
    } finally {
      setResettingPassword(false);
    }
  };

  const handleToggleManagerPermission = async (
    member: RestaurantMember,
    permKey: keyof ManagerPermissions
  ) => {
    const currentPerms: ManagerPermissions = {
      ...DEFAULT_MANAGER_PERMISSIONS,
      ...(member.permissions ?? {}),
    };
    const nextPerms: ManagerPermissions = {
      ...currentPerms,
      [permKey]: !currentPerms[permKey],
    };
    try {
      const updated = await updateManagerMember(member.id, { permissions: nextPerms });
      setManagers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update permission.');
    }
  };

  const handleToggleManagerActive = async (member: RestaurantMember) => {
    try {
      const updated = await toggleCafeDurgaManagerStatus({
        memberId: member.id,
        isActive: !member.is_active,
      });
      setManagers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast(
        'ok',
        `${member.display_name || 'Manager'} is now ${updated.is_active ? 'active' : 'inactive'}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update manager status.');
    }
  };

  const handleRevokeManager = async (memberId: string) => {
    try {
      await revokeManagerMember(memberId);
      setManagers((prev) => prev.filter((m) => m.id !== memberId));
      setConfirmDeleteId(null);
      showToast('ok', 'Manager access revoked.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to revoke manager.');
    }
  };

  const handleModerateReview = async (review: Review, publish: boolean) => {
    try {
      const updated = await moderateRestaurantReview(review.id, publish);
      setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showToast('ok', publish ? 'Review approved and published.' : 'Review hidden from public view.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update review.');
    }
  };

  // Auth & Role Guards
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-stone-600">
        Verifying your Owner session…
      </div>
    );
  }

  if (!isConfigured || schemaNeedsMigration) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-6 max-w-2xl mx-auto space-y-4">
        <SetupBanner reason={!isConfigured ? 'missing-env' : 'missing-schema'} />
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-sm font-semibold"
        >
          Back to Website
        </button>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">Owner Sign-In Required</h1>
        <p className="text-sm text-stone-600">
          Please sign in with the {CAFE_DURGA_DISPLAY_NAME} Owner account.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/owner-login')}
          className="px-5 py-2.5 rounded-xl bg-[#2E1638] text-white text-sm font-semibold"
        >
          Go to Owner Login
        </button>
      </div>
    );
  }

  if (!isOwnerRole) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">Owner Access Only</h1>
        <p className="text-sm text-stone-600 max-w-md">
          Your account is assigned the <strong>{profile.role}</strong> role. Please open your
          Manager Dashboard instead.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/manager')}
          className="px-5 py-2.5 rounded-xl bg-[#15803D] text-white text-sm font-semibold"
        >
          Open Manager Dashboard
        </button>
      </div>
    );
  }

  const subActive = isSubscriptionActive(subscription);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#2E1638] text-purple-100 shrink-0 flex flex-col no-print">
        <div className="p-5 border-b border-white/10 space-y-2">
          <BrandMark
            logoUrl={activeRestaurant?.logo_url}
            name={activeRestaurant?.name || 'Café Durga'}
            darkSurface
          />
          <p className="text-xs text-purple-200/80">
            Owner Workspace · {activeRestaurant?.branch_name || 'Hinjawadi Branch'}
          </p>
        </div>

        <nav className="p-3 flex-1 overflow-x-auto lg:overflow-visible flex lg:flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white/15 text-[#FACC15]'
                    : 'text-purple-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
                {item.id === 'orders' && kpis.pendingCount > 0 && (
                  <span className="ml-auto text-xs font-bold bg-[#FACC15] text-[#2E1638] px-1.5 py-0.5 rounded tabular-nums">
                    {kpis.pendingCount}
                  </span>
                )}
                {item.id === 'menu' && kpis.unverifiedCount > 0 && (
                  <span className="ml-auto text-xs font-bold bg-amber-300 text-amber-950 px-1.5 py-0.5 rounded tabular-nums">
                    {kpis.unverifiedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2 text-xs">
          <div className="text-purple-200/80 truncate">{profile.email}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Website
            </button>
            {profile.role === 'super_admin' && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="px-3 py-2 rounded-lg bg-[#FACC15] text-[#2E1638] font-semibold"
              >
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const targetLogin = profile.role === 'super_admin' ? '/admin_login' : '/owner-login';
                void signOut().then(() => onNavigate(targetLogin));
              }}
              aria-label="Sign out"
              className="p-2 rounded-lg bg-white/10 hover:bg-red-500/30 text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-8 space-y-6">
        {toast && (
          <div
            role="status"
            className={`no-print p-3.5 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 ${
              toast.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs underline opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}

        {loadingData ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading Café Durga Owner Dashboard…
          </div>
        ) : !activeRestaurant ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
            <h1 className="font-display text-2xl font-bold text-[#2E1638]">
              No Restaurant Assigned Yet
            </h1>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Ask your Super Admin to assign Café Durga – Hinjawadi Branch to{' '}
              <strong>{profile.email}</strong> inside the Super Admin portal.
            </p>
          </div>
        ) : (
          <>
            {/* OVERVIEW TAB */}
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      {activeRestaurant.name} — {activeRestaurant.branch_name}
                    </h1>
                    <p className="text-sm text-stone-600">
                      Real-time operations, menu verification, table QRs, and order summary.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadWorkspace()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/menu')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                    >
                      View Live Menu
                    </button>
                  </div>
                </div>

                {!subActive && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
                      <span>
                        Subscription status is <strong>{subscription?.status ?? 'pending'}</strong>.
                        Public customer ordering requires manual activation by the Super Admin.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('subscription')}
                      className="text-xs font-semibold underline"
                    >
                      View Subscription
                    </button>
                  </div>
                )}

                {kpis.unverifiedCount > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
                      <span>
                        <strong className="tabular-nums">{kpis.unverifiedCount}</strong> menu items
                        are flagged for owner price/name verification against your printed Café
                        Durga menu.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyUnverified(true);
                        setTab('menu');
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold"
                    >
                      Verify Menu Items
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                  {[
                    { label: 'Total Orders', value: String(kpis.totalOrders) },
                    { label: "Today's Orders", value: String(kpis.todaysCount) },
                    { label: 'Pending Now', value: String(kpis.pendingCount), accent: 'text-amber-700' },
                    { label: 'Completed', value: String(kpis.completedCount), accent: 'text-[#15803D]' },
                    { label: 'Total Value', value: formatINR(kpis.totalValue) },
                    { label: 'Avg Order', value: formatINR(kpis.avgValue) },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="bg-white border border-stone-200 rounded-xl p-4 space-y-1"
                    >
                      <p className="text-xs font-medium text-stone-500">{stat.label}</p>
                      <p
                        className={`font-display text-2xl font-bold tabular-nums ${
                          stat.accent ?? 'text-[#2E1638]'
                        }`}
                      >
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Recent Orders Preview */}
                <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-stone-900">Recent Incoming Orders</h2>
                    <button
                      type="button"
                      onClick={() => setTab('orders')}
                      className="text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      Manage all orders
                    </button>
                  </div>

                  {orders.length === 0 ? (
                    <p className="text-sm text-stone-500 py-8 text-center">
                      No orders placed yet. Scan any table QR code from Tables &amp; QR Codes to
                      test a live order.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                            <th className="pb-2 font-medium">Order ID</th>
                            <th className="pb-2 font-medium">Table</th>
                            <th className="pb-2 font-medium">Customer</th>
                            <th className="pb-2 font-medium">Status</th>
                            <th className="pb-2 font-medium text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {orders.slice(0, 8).map((o) => (
                            <tr
                              key={o.id}
                              onClick={() => {
                                setSelectedOrderId(o.id);
                                setTab('orders');
                              }}
                              className="cursor-pointer hover:bg-stone-50"
                            >
                              <td className="py-3 font-mono font-semibold text-[#2E1638]">
                                {o.order_code}
                              </td>
                              <td className="py-3 text-stone-700">{o.table_name_snapshot}</td>
                              <td className="py-3 text-stone-700">{o.customer_name}</td>
                              <td className="py-3">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold border ${
                                    ORDER_STATUS_META[o.status].tone
                                  }`}
                                >
                                  {ORDER_STATUS_META[o.status].label}
                                </span>
                              </td>
                              <td className="py-3 text-right font-semibold tabular-nums">
                                {formatINR(o.total_amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ORDERS TAB */}
            {tab === 'orders' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="font-display text-3xl font-bold text-[#2E1638]">Live Orders</h1>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Search order ID, name, mobile…"
                      className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm w-60"
                    />
                    <select
                      value={orderStatusFilter}
                      onChange={(e) => setOrderStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm"
                    >
                      <option value="all">All Statuses</option>
                      {(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {ORDER_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* List */}
                  <div className="xl:col-span-5 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
                    {filteredOrders.length === 0 ? (
                      <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-500">
                        No matching orders found.
                      </div>
                    ) : (
                      filteredOrders.map((o) => {
                        const isSelected = selectedOrder?.id === o.id;
                        return (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => setSelectedOrderId(o.id)}
                            className={`w-full text-left p-4 rounded-xl border transition-colors ${
                              isSelected
                                ? 'bg-white border-[#2E1638] ring-1 ring-[#2E1638]'
                                : 'bg-white border-stone-200 hover:border-stone-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-sm font-bold text-[#2E1638]">
                                {o.order_code}
                              </span>
                              <span
                                className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                  ORDER_STATUS_META[o.status].tone
                                }`}
                              >
                                {ORDER_STATUS_META[o.status].label}
                              </span>
                            </div>
                            <p className="text-sm font-medium text-stone-800 mt-1">
                              {o.table_name_snapshot} · {o.customer_name}
                            </p>
                            <div className="flex items-center justify-between mt-2 text-xs text-stone-500">
                              <span className="tabular-nums">{formatDateTimeIN(o.created_at)}</span>
                              <span className="font-semibold text-stone-900 tabular-nums">
                                {formatINR(o.total_amount)}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Detail */}
                  <div className="xl:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
                    {!selectedOrder ? (
                      <p className="text-sm text-stone-500 py-10 text-center">
                        Select an order to view items, customer details, and update status.
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
                          <div>
                            <p className="font-mono text-xs text-stone-500">
                              {selectedOrder.order_code} · {selectedOrder.table_name_snapshot}
                            </p>
                            <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                              {selectedOrder.customer_name}
                            </h2>
                            <p className="text-xs text-stone-600 tabular-nums mt-0.5">
                              {selectedOrder.customer_phone || 'No mobile provided'} ·{' '}
                              {formatDateTimeIN(selectedOrder.created_at)}
                            </p>
                          </div>
                          <span
                            className={`inline-flex px-3 py-1 rounded-md text-xs font-semibold border ${
                              ORDER_STATUS_META[selectedOrder.status].tone
                            }`}
                          >
                            {ORDER_STATUS_META[selectedOrder.status].label}
                          </span>
                        </div>

                        {/* Status Controls */}
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                            Update Order Status
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                'accepted',
                                'preparing',
                                'ready',
                                'completed',
                                'rejected',
                                'cancelled',
                              ] as OrderStatus[]
                            ).map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={updatingOrder || selectedOrder.status === st}
                                onClick={() => void handleOrderStatusChange(selectedOrder, st)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                  selectedOrder.status === st
                                    ? 'bg-[#2E1638] text-white border-[#2E1638]'
                                    : st === 'rejected' || st === 'cancelled'
                                      ? 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                                      : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-50'
                                }`}
                              >
                                {ORDER_STATUS_META[st].label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Items */}
                        <div className="divide-y divide-stone-100 border-t border-b border-stone-100 py-2">
                          {(selectedOrder.order_items ?? []).map((it) => (
                            <div
                              key={it.id}
                              className="py-2 flex items-center justify-between text-sm"
                            >
                              <span>
                                <strong className="tabular-nums">{it.quantity}×</strong>{' '}
                                {it.item_name_snapshot}
                                {it.is_extra_charge && (
                                  <span className="ml-1.5 text-xs text-stone-500">(Extra)</span>
                                )}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {formatINR(it.line_total)}
                              </span>
                            </div>
                          ))}
                          <div className="pt-3 flex items-center justify-between font-bold text-base">
                            <span>Grand Total</span>
                            <span className="font-display text-xl text-[#2E1638] tabular-nums">
                              {formatINR(selectedOrder.total_amount)}
                            </span>
                          </div>
                        </div>

                        {selectedOrder.special_instructions && (
                          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950">
                            <strong>Customer Note:</strong> {selectedOrder.special_instructions}
                          </div>
                        )}

                        {/* Internal Staff Notes */}
                        <div className="space-y-2">
                          <label className="block text-xs font-semibold text-stone-700">
                            Internal Kitchen / Staff Notes (Not visible to customer)
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={orderNoteDraft}
                              onChange={(e) => setOrderNoteDraft(e.target.value)}
                              placeholder="e.g., Table requested bill after dessert"
                              className="flex-1 px-3 py-2 rounded-lg border border-stone-300 text-sm"
                            />
                            <button
                              type="button"
                              disabled={updatingOrder}
                              onClick={() => void handleSaveOrderNotes(selectedOrder)}
                              className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-xs font-semibold"
                            >
                              Save Note
                            </button>
                          </div>
                        </div>

                        {/* Audit History */}
                        {selectedOrder.order_status_history &&
                          selectedOrder.order_status_history.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-stone-100">
                              <p className="text-xs font-semibold text-stone-500">Status History</p>
                              <ul className="space-y-1 text-xs text-stone-600">
                                {selectedOrder.order_status_history.map((h) => (
                                  <li key={h.id} className="flex justify-between gap-2">
                                    <span>
                                      {ORDER_STATUS_META[h.new_status]?.label ?? h.new_status}{' '}
                                      {h.changed_by_name ? `by ${h.changed_by_name}` : ''}
                                    </span>
                                    <span className="tabular-nums text-stone-500">
                                      {formatDateTimeIN(h.created_at)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ANALYTICS TAB */}
            {tab === 'analytics' && (
              <div className="space-y-5">
                <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                  Order Analytics &amp; Popular Dishes
                </h1>
                <AnalyticsPanel orders={orders} />
              </div>
            )}

            {/* MENU MANAGEMENT TAB */}
            {tab === 'menu' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Menu Categories, Dishes &amp; Pricing
                    </h1>
                    <p className="text-sm text-stone-600">
                      Manage all 18 Café Durga sections, prices, photos, extras, and owner
                      verification flags.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingItem({
                        category_id: categories[0]?.id ?? '',
                        name: '',
                        description: '',
                        price: 0,
                        food_type: 'veg',
                        is_available: true,
                        is_featured: false,
                        is_extra_charge: false,
                        needs_owner_verification: false,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Add Dish / Extra
                  </button>
                </div>

                {/* Add/Edit Item Form Drawer */}
                {editingItem && (
                  <form
                    onSubmit={handleSaveMenuItem}
                    className="bg-white border-2 border-[#2E1638] rounded-2xl p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-xl font-bold text-[#2E1638]">
                        {editingItem.id ? `Edit: ${editingItem.name}` : 'Add New Menu Item'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setEditingItem(null)}
                        className="text-xs font-semibold text-stone-500 hover:text-stone-900"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Item Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={editingItem.name ?? ''}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, name: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Category *
                        </label>
                        <select
                          required
                          value={editingItem.category_id ?? ''}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, category_id: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Price (₹) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="1"
                          required
                          value={editingItem.price ?? 0}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, price: Number(e.target.value) }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Description
                        </label>
                        <input
                          type="text"
                          value={editingItem.description ?? ''}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, description: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Food Type
                        </label>
                        <select
                          value={editingItem.food_type ?? 'veg'}
                          onChange={(e) =>
                            setEditingItem((prev) => ({
                              ...prev,
                              food_type: e.target.value as FoodType,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                        >
                          <option value="veg">Veg</option>
                          <option value="egg">Egg</option>
                          <option value="non_veg">Non-Veg</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-5 text-sm">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editingItem.is_available ?? true}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, is_available: e.target.checked }))
                          }
                        />
                        Available
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editingItem.is_featured ?? false}
                          onChange={(e) =>
                            setEditingItem((prev) => ({ ...prev, is_featured: e.target.checked }))
                          }
                        />
                        Featured on Homepage
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editingItem.is_extra_charge ?? false}
                          onChange={(e) =>
                            setEditingItem((prev) => ({
                              ...prev,
                              is_extra_charge: e.target.checked,
                            }))
                          }
                        />
                        Extra Charge Add-on
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={editingItem.needs_owner_verification ?? false}
                          onChange={(e) =>
                            setEditingItem((prev) => ({
                              ...prev,
                              needs_owner_verification: e.target.checked,
                            }))
                          }
                        />
                        Flagged for Verification
                      </label>

                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-stone-50 cursor-pointer text-xs font-semibold">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingAsset === 'menu-items' ? 'Uploading…' : 'Upload Dish Photo'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void handleAssetUpload('menu-items', f, (url) =>
                                setEditingItem((prev) => ({ ...prev, image_url: url }))
                              );
                            }
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingItem(null)}
                        className="px-4 py-2 rounded-lg border border-stone-300 text-sm font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
                      >
                        Save Dish
                      </button>
                    </div>
                  </form>
                )}

                {/* Categories Manager */}
                <details className="bg-white border border-stone-200 rounded-2xl p-5">
                  <summary className="font-semibold text-stone-900 cursor-pointer">
                    Manage Categories ({categories.length})
                  </summary>
                  <div className="mt-4 space-y-4">
                    <form
                      onSubmit={handleCreateCategory}
                      className="flex flex-wrap items-end gap-3 border-b border-stone-100 pb-4"
                    >
                      <div className="flex-1 min-w-[180px]">
                        <label className="block text-xs font-medium text-stone-600 mb-1">
                          New Category Name
                        </label>
                        <input
                          type="text"
                          required
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                          placeholder="e.g., Monsoon Specials"
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                      <div className="flex-1 min-w-[180px]">
                        <label className="block text-xs font-medium text-stone-600 mb-1">
                          Description
                        </label>
                        <input
                          type="text"
                          value={newCatDesc}
                          onChange={(e) => setNewCatDesc(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs py-2">
                        <input
                          type="checkbox"
                          checked={newCatExtras}
                          onChange={(e) => setNewCatExtras(e.target.checked)}
                        />
                        Extras section
                      </label>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-xs font-semibold"
                      >
                        Add Category
                      </button>
                    </form>

                    <div className="divide-y divide-stone-100">
                      {categories.map((cat, idx) => (
                        <div
                          key={cat.id}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div>
                            <span className="font-semibold text-stone-900">{cat.name}</span>
                            {cat.is_extras_category && (
                              <span className="ml-2 text-xs text-stone-500">(Extras)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveCategory(idx, -1)}
                              className="px-2 py-1 text-xs border border-stone-300 rounded disabled:opacity-40"
                            >
                              Up
                            </button>
                            <button
                              type="button"
                              disabled={idx === categories.length - 1}
                              onClick={() => void handleMoveCategory(idx, 1)}
                              className="px-2 py-1 text-xs border border-stone-300 rounded disabled:opacity-40"
                            >
                              Down
                            </button>
                            {confirmDeleteId === `cat:${cat.id}` ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCategory(cat.id)}
                                className="px-2.5 py-1 text-xs rounded bg-red-600 text-white font-semibold"
                              >
                                Confirm Delete
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(`cat:${cat.id}`)}
                                className="p-1.5 text-stone-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>

                {/* Dish Filters & Table */}
                <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Filter dishes by name…"
                      className="px-3 py-2 rounded-lg border border-stone-300 text-sm flex-1 min-w-[200px]"
                    />
                    <select
                      value={menuCategoryFilter}
                      onChange={(e) => setMenuCategoryFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                    >
                      <option value="all">All Categories</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setOnlyUnverified((prev) => !prev)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
                        onlyUnverified
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-amber-50 text-amber-900 border-amber-200'
                      }`}
                    >
                      Needs Verification ({kpis.unverifiedCount})
                    </button>
                  </div>

                  <div className="divide-y divide-stone-100">
                    {filteredMenuItems.map((it) => {
                      const cat = categories.find((c) => c.id === it.category_id);
                      return (
                        <div
                          key={it.id}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <VegBadge type={it.food_type} />
                              <span className="font-semibold text-stone-900">{it.name}</span>
                              {it.is_extra_charge && (
                                <span className="text-[11px] font-semibold text-stone-500">
                                  · Extra Charge
                                </span>
                              )}
                              {it.needs_owner_verification && (
                                <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                                  Needs Price Verification
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-stone-500">
                              {cat?.name ?? 'Uncategorized'}
                              {it.description ? ` · ${it.description}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <span className="font-semibold text-[#2E1638] tabular-nums w-16 text-right">
                              {formatINR(it.price)}
                            </span>

                            {it.needs_owner_verification && (
                              <button
                                type="button"
                                onClick={() => void handleQuickVerifyItem(it)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Verify
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleToggleItemAvailability(it)}
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                                it.is_available
                                  ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                                  : 'bg-stone-100 text-stone-500 border-stone-200'
                              }`}
                            >
                              {it.is_available ? 'Available' : 'Out of Stock'}
                            </button>

                            <button
                              type="button"
                              onClick={() => setEditingItem(it)}
                              className="px-2.5 py-1 rounded-md border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                            >
                              Edit
                            </button>

                            {confirmDeleteId === `item:${it.id}` ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteItem(it.id)}
                                className="px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-semibold"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(`item:${it.id}`)}
                                aria-label={`Delete ${it.name}`}
                                className="p-1.5 text-stone-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TABLES & QR CODES TAB */}
            {tab === 'tables' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Tables &amp; Printable QR Codes
                    </h1>
                    <p className="text-sm text-stone-600">
                      Each QR code locks the dining table number automatically when scanned.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingAllQrs}
                      onClick={() => void handleDownloadAllQrs()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                    >
                      <Download className="w-4 h-4" />
                      {downloadingAllQrs ? 'Downloading…' : 'Download All QR Cards'}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white text-xs font-semibold"
                    >
                      <Printer className="w-4 h-4" />
                      Print QR Sheet
                    </button>
                  </div>
                </div>

                {/* Public Production Domain for Permanent QR Prints */}
                <form
                  onSubmit={handleSaveQrOrigin}
                  className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3 no-print"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#2E1638]">
                        QR Target Domain (Production URL)
                      </h2>
                      <p className="text-xs text-stone-500">
                        Active QR origin:{' '}
                        <span className="font-mono text-stone-800">
                          {activeQrOrigin || 'Current deployment URL'}
                        </span>
                      </p>
                    </div>
                    {qrOrigin && (
                      <button
                        type="button"
                        onClick={() => {
                          saveQrOrigin('');
                          setQrOrigin('');
                          setQrOriginDraft('');
                          showToast('ok', 'QR domain reset to current site origin.');
                        }}
                        className="text-xs text-stone-600 hover:text-stone-900 underline"
                      >
                        Use Current Site Domain
                      </button>
                    )}
                  </div>

                  {qrOriginIsTemporary && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                      You are currently viewing a temporary preview or local URL. Before printing
                      permanent table QR cards, deploy to Vercel or Netlify and enter your live
                      production domain below (for example{' '}
                      <span className="font-mono">https://cafedurga-hinjawadi.vercel.app</span>).
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="text"
                      value={qrOriginDraft}
                      onChange={(e) => setQrOriginDraft(e.target.value)}
                      placeholder="https://your-production-domain.vercel.app"
                      className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-stone-300 text-sm font-mono"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] text-white text-xs font-semibold"
                    >
                      Apply Domain to All QRs
                    </button>
                  </div>
                </form>

                {/* Add Table Form */}
                <form
                  onSubmit={handleAddTable}
                  className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-wrap items-end gap-3 no-print"
                >
                  <div className="w-32">
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Table Number *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={newTableNumber}
                      onChange={(e) => setNewTableNumber(e.target.value)}
                      placeholder="11"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Table Display Name
                    </label>
                    <input
                      type="text"
                      value={newTableName}
                      onChange={(e) => setNewTableName(e.target.value)}
                      placeholder="e.g., Table 11 or Garden Table 01"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#15803D] text-white text-sm font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Add Table
                  </button>
                </form>

                {/* QR Cards Grid (Screen + Print friendly) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {tables.map((t) => {
                    const url = getAbsoluteTableUrl(
                      activeRestaurant.slug,
                      t.table_number,
                      t.qr_version,
                      qrOrigin || undefined
                    );
                    return (
                      <div
                        key={t.id}
                        className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col items-center text-center space-y-3 break-inside-avoid"
                      >
                        <div className="w-full flex items-center justify-between text-xs no-print">
                          <span
                            className={`font-semibold ${
                              t.is_active ? 'text-[#15803D]' : 'text-stone-400'
                            }`}
                          >
                            {t.is_active ? 'Active' : 'Inactive'} · v{t.qr_version}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleToggleTable(t)}
                              className="text-stone-600 hover:text-stone-900 underline"
                            >
                              {t.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            {confirmDeleteId === `table:${t.id}` ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteTable(t.id)}
                                className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(`table:${t.id}`)}
                                className="text-stone-400 hover:text-red-600"
                                aria-label={`Delete ${t.table_name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <p className="font-display text-lg font-bold text-[#2E1638]">
                            {activeRestaurant.name}
                          </p>
                          <p className="text-sm font-semibold text-[#15803D]">{t.table_name}</p>
                        </div>

                        {qrPreviews[t.id] ? (
                          <img
                            src={qrPreviews[t.id]}
                            alt={`QR code for ${t.table_name}`}
                            className="w-44 h-44 border border-stone-200 rounded-xl p-2 bg-white"
                          />
                        ) : (
                          <div className="w-44 h-44 bg-stone-100 rounded-xl flex items-center justify-center text-xs text-stone-400">
                            Generating QR…
                          </div>
                        )}

                        <p className="text-[11px] font-mono text-stone-500 break-all">{url}</p>

                        <div className="w-full flex items-center gap-2 pt-1 no-print">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadTableQrCard({
                                restaurantName: activeRestaurant.name,
                                branchName: activeRestaurant.branch_name,
                                tableName: t.table_name,
                                tableNumber: t.table_number,
                                url,
                              })
                            }
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#15803D] text-white text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download PNG
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRegenerateTableQr(t)}
                            className="px-2.5 py-2 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700"
                            title="Regenerate QR Version"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(
                                buildTableMenuPath(
                                  activeRestaurant.slug,
                                  t.table_number,
                                  t.qr_version
                                )
                              )
                            }
                            className="px-2.5 py-2 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700"
                            title="Test Table Menu"
                          >
                            Test
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MANAGERS & PERMISSIONS TAB */}
            {tab === 'managers' && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                    Managers &amp; Role Permissions
                  </h1>
                  <p className="text-sm text-stone-600">
                    Create manager accounts for {CAFE_DURGA_DISPLAY_NAME} with unique usernames and
                    passwords. Managers sign in exclusively at <span className="font-mono">/manager_login</span>.
                  </p>
                </div>

                {/* Add Manager Form */}
                <form
                  onSubmit={handleCreateManager}
                  className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5"
                >
                  <h2 className="font-semibold text-stone-900">Create New Manager Account</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Manager Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={mgrName}
                        onChange={(e) => setMgrName(e.target.value)}
                        placeholder="e.g., Suresh Patil"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Unique Username *
                      </label>
                      <input
                        type="text"
                        required
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={mgrUsername}
                        onChange={(e) => setMgrUsername(e.target.value)}
                        placeholder="e.g., suresh.floor"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Password *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={mgrPassword}
                        onChange={(e) => setMgrPassword(e.target.value)}
                        placeholder="Min. 8 characters"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Confirm Password *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={mgrConfirmPassword}
                        onChange={(e) => setMgrConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Phone (Optional)
                      </label>
                      <input
                        type="tel"
                        value={mgrPhone}
                        onChange={(e) => setMgrPhone(e.target.value)}
                        placeholder="10-digit mobile"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-stone-700">Granted Permissions</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {PERMISSION_LABELS.map((p) => (
                        <label
                          key={p.key}
                          className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-stone-50/70 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={mgrPerms[p.key]}
                            onChange={(e) =>
                              setMgrPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                            }
                            className="mt-0.5"
                          />
                          <span className="text-xs">
                            <strong className="block text-stone-800">{p.label}</strong>
                            <span className="text-stone-500">{p.desc}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingMgr}
                    className="px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white text-sm font-semibold"
                  >
                    {savingMgr ? 'Creating Manager…' : 'Create Manager Account'}
                  </button>
                </form>

                {/* Managers List */}
                <div className="space-y-3">
                  {managers.filter((m) => m.member_role === 'manager').length === 0 ? (
                    <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-sm text-stone-500">
                      No managers created yet. Add your first Café Durga floor manager above.
                    </div>
                  ) : (
                    managers
                      .filter((m) => m.member_role === 'manager')
                      .map((m) => {
                        const effectivePerms: ManagerPermissions = {
                          ...DEFAULT_MANAGER_PERMISSIONS,
                          ...(m.permissions ?? {}),
                        };
                        const isResetOpen = resetTargetMemberId === m.id;
                        return (
                          <div
                            key={m.id}
                            className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <h3 className="font-semibold text-stone-900">
                                  {m.display_name || m.profile?.full_name || 'Manager'}
                                </h3>
                                <p className="text-xs text-stone-500">
                                  {m.profile?.username ? (
                                    <span className="font-mono font-semibold text-[#15803D]">
                                      @{m.profile.username}
                                    </span>
                                  ) : (
                                    <span>{m.profile?.email}</span>
                                  )}
                                  {m.contact_phone ? ` · ${m.contact_phone}` : ''}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleManagerActive(m)}
                                  className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                                    m.is_active
                                      ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                      : 'bg-stone-100 border-stone-200 text-stone-500'
                                  }`}
                                >
                                  {m.is_active ? 'Active' : 'Inactive'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isResetOpen) {
                                      setResetTargetMemberId(null);
                                      setResetNewPassword('');
                                      setResetConfirmPassword('');
                                    } else {
                                      setResetTargetMemberId(m.id);
                                      setResetNewPassword('');
                                      setResetConfirmPassword('');
                                    }
                                  }}
                                  className="px-3 py-1 rounded-lg border border-stone-300 text-stone-700 text-xs font-semibold hover:bg-stone-50"
                                >
                                  {isResetOpen ? 'Cancel Reset' : 'Reset Password'}
                                </button>
                                {confirmDeleteId === `mgr:${m.id}` ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRevokeManager(m.id)}
                                    className="px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold"
                                  >
                                    Confirm Revoke
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(`mgr:${m.id}`)}
                                    className="px-3 py-1 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50"
                                  >
                                    Revoke Access
                                  </button>
                                )}
                              </div>
                            </div>

                            {isResetOpen && (
                              <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                <div>
                                  <label className="block text-xs font-medium text-stone-700 mb-1">
                                    New Password *
                                  </label>
                                  <input
                                    type="password"
                                    minLength={8}
                                    value={resetNewPassword}
                                    onChange={(e) => setResetNewPassword(e.target.value)}
                                    placeholder="Min. 8 characters"
                                    className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-stone-700 mb-1">
                                    Confirm New Password *
                                  </label>
                                  <input
                                    type="password"
                                    minLength={8}
                                    value={resetConfirmPassword}
                                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                                    placeholder="Re-enter password"
                                    className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm bg-white"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={resettingPassword}
                                  onClick={() => void handleResetManagerPassword(m)}
                                  className="px-4 py-2 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] disabled:bg-stone-300 text-white text-xs font-semibold"
                                >
                                  {resettingPassword ? 'Updating…' : 'Save New Password'}
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                              {PERMISSION_LABELS.map((p) => (
                                <label
                                  key={p.key}
                                  className="flex items-center gap-2 px-3 py-2 rounded-lg border border-stone-200 text-xs cursor-pointer hover:bg-stone-50"
                                >
                                  <input
                                    type="checkbox"
                                    checked={Boolean(effectivePerms[p.key])}
                                    onChange={() => void handleToggleManagerPermission(m, p.key)}
                                  />
                                  <span className="font-medium text-stone-800">{p.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>
            )}

            {/* REVIEWS MODERATION TAB */}
            {tab === 'reviews' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Customer Reviews Moderation
                    </h1>
                    <p className="text-sm text-stone-600">
                      Customer reviews stay pending until you approve and publish them to the
                      website.
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-stone-200 bg-white overflow-hidden">
                    {(['all', 'pending', 'published'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setReviewFilter(f)}
                        className={`px-3.5 py-1.5 text-xs font-semibold capitalize ${
                          reviewFilter === f ? 'bg-[#2E1638] text-white' : 'text-stone-600'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredReviews.length === 0 ? (
                  <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
                    No customer reviews in this filter yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredReviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star
                                  key={s}
                                  className={`w-4 h-4 ${
                                    s <= rev.rating
                                      ? 'fill-[#EAB308] text-[#EAB308]'
                                      : 'text-stone-200'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="font-semibold text-sm text-stone-900">
                              {rev.customer_name}
                            </span>
                            {rev.order_code_snapshot && (
                              <span className="font-mono text-xs text-stone-500">
                                ({rev.order_code_snapshot})
                              </span>
                            )}
                            <span
                              className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                                rev.is_published
                                  ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              {rev.is_published ? 'Published' : 'Pending Approval'}
                            </span>
                          </div>
                          {rev.comment && <p className="text-sm text-stone-700">{rev.comment}</p>}
                          <p className="text-xs text-stone-400 tabular-nums">
                            Submitted {formatDateTimeIN(rev.created_at)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {rev.is_published ? (
                            <button
                              type="button"
                              onClick={() => void handleModerateReview(rev, false)}
                              className="px-3.5 py-2 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                            >
                              Hide Review
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleModerateReview(rev, true)}
                              className="px-3.5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                            >
                              Approve &amp; Publish
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* RESTAURANT PROFILE & SETTINGS TAB */}
            {tab === 'restaurant' && (
              <form onSubmit={handleSaveRestaurantProfile} className="space-y-6 max-w-4xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Restaurant Profile &amp; WhatsApp Ordering
                    </h1>
                    <p className="text-sm text-stone-600">
                      Configure Café Durga&apos;s public branding, contact numbers, and verified
                      WhatsApp order number.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingRest}
                    className="px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white text-sm font-semibold"
                  >
                    {savingRest ? 'Saving Changes…' : 'Save All Changes'}
                  </button>
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                  <h2 className="font-semibold text-stone-900">Branch Identity &amp; Media</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Restaurant Name
                      </label>
                      <input
                        type="text"
                        required
                        value={restForm.name ?? ''}
                        onChange={(e) => setRestForm((p) => ({ ...p, name: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Branch Name
                      </label>
                      <input
                        type="text"
                        value={restForm.branch_name ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, branch_name: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-stone-300 bg-stone-50 cursor-pointer text-xs font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingAsset === 'restaurant-logos' ? 'Uploading Logo…' : 'Upload Logo'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            void handleAssetUpload('restaurant-logos', f, (url) =>
                              setRestForm((p) => ({ ...p, logo_url: url }))
                            );
                          }
                        }}
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-stone-300 bg-stone-50 cursor-pointer text-xs font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingAsset === 'restaurant-covers'
                          ? 'Uploading Cover…'
                          : 'Upload Cover Banner'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            void handleAssetUpload('restaurant-covers', f, (url) =>
                              setRestForm((p) => ({ ...p, cover_image_url: url }))
                            );
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Primary Phone
                      </label>
                      <input
                        type="tel"
                        value={restForm.contact_number ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, contact_number: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Secondary Phone
                      </label>
                      <input
                        type="tel"
                        value={restForm.secondary_contact_number ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({
                            ...p,
                            secondary_contact_number: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        WhatsApp Order Number
                      </label>
                      <input
                        type="tel"
                        value={restForm.whatsapp_number ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, whatsapp_number: e.target.value }))
                        }
                        placeholder="e.g., 919090149595"
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm text-stone-800">
                    <input
                      type="checkbox"
                      checked={Boolean(restForm.whatsapp_verified)}
                      onChange={(e) =>
                        setRestForm((p) => ({ ...p, whatsapp_verified: e.target.checked }))
                      }
                    />
                    <span>I have verified this WhatsApp number for receiving Café Durga orders</span>
                  </label>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Street Address
                      </label>
                      <input
                        type="text"
                        value={restForm.address ?? ''}
                        onChange={(e) => setRestForm((p) => ({ ...p, address: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Opening Hours
                      </label>
                      <input
                        type="text"
                        value={restForm.opening_hours ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, opening_hours: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Google Maps URL
                      </label>
                      <input
                        type="url"
                        value={restForm.google_maps_url ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, google_maps_url: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Instagram URL
                      </label>
                      <input
                        type="url"
                        value={restForm.instagram_url ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, instagram_url: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Facebook URL
                      </label>
                      <input
                        type="url"
                        value={restForm.facebook_url ?? ''}
                        onChange={(e) =>
                          setRestForm((p) => ({ ...p, facebook_url: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      About Café Durga Story
                    </label>
                    <textarea
                      rows={3}
                      value={restForm.about_story ?? ''}
                      onChange={(e) => setRestForm((p) => ({ ...p, about_story: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm resize-none"
                    />
                  </div>
                </div>

                {/* Ordering Rules */}
                {settings && (
                  <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                    <h2 className="font-semibold text-stone-900">Ordering Rules</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          WhatsApp Message Header
                        </label>
                        <input
                          type="text"
                          value={settingsForm.whatsapp_order_prefix ?? ''}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              whatsapp_order_prefix: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Tax / Billing Note
                        </label>
                        <input
                          type="text"
                          value={settingsForm.tax_note ?? ''}
                          onChange={(e) =>
                            setSettingsForm((p) => ({ ...p, tax_note: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-6 text-sm">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsForm.allow_whatsapp_orders)}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              allow_whatsapp_orders: e.target.checked,
                            }))
                          }
                        />
                        Enable WhatsApp Ordering
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsForm.require_customer_phone)}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              require_customer_phone: e.target.checked,
                            }))
                          }
                        />
                        Require Customer Mobile Number
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsForm.allow_walkin_orders)}
                          onChange={(e) =>
                            setSettingsForm((p) => ({
                              ...p,
                              allow_walkin_orders: e.target.checked,
                            }))
                          }
                        />
                        Allow Walk-in Orders (without scanning Table QR)
                      </label>
                    </div>
                  </div>
                )}
              </form>
            )}

            {/* SUBSCRIPTION STATUS TAB */}
            {tab === 'subscription' && (
              <div className="space-y-6 max-w-3xl">
                <div>
                  <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                    Subscription Status
                  </h1>
                  <p className="text-sm text-stone-600">
                    Managed manually by the Café Durga Super Admin. No automatic free trial or
                    online payment collection is enabled.
                  </p>
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-stone-500">Current Plan</p>
                      <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                        {subscription?.plan_name || 'Café Durga Monthly Plan'}
                      </h2>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-md text-xs font-semibold uppercase border ${
                        subActive
                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {subscription?.status ?? 'pending'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-stone-100 pt-4 text-sm">
                    <div>
                      <p className="text-xs text-stone-500">Reference Tariff</p>
                      <p className="font-semibold tabular-nums">
                        {formatINR(subscription?.monthly_amount ?? 5000)} / month
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-stone-500">Start Date</p>
                      <p className="font-semibold tabular-nums">
                        {formatDateIN(subscription?.start_date)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-stone-500">Expiry Date</p>
                      <p className="font-semibold tabular-nums">
                        {formatDateIN(subscription?.expiry_date)}
                      </p>
                    </div>
                  </div>

                  {subscription?.notes && (
                    <p className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-lg p-3">
                      {subscription.notes}
                    </p>
                  )}

                  <div className="flex items-center gap-2 text-xs text-stone-500 pt-1">
                    <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                    <span>
                      To activate, extend, or suspend {CAFE_DURGA_DISPLAY_NAME}&apos;s subscription,
                      contact the Super Admin.
                    </span>
                  </div>
                </div>

                {subHistory.length > 0 && (
                  <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-3">
                    <h3 className="font-semibold text-stone-900">Subscription Activity Log</h3>
                    <div className="divide-y divide-stone-100 text-sm">
                      {subHistory.map((h) => (
                        <div key={h.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <span className="font-semibold capitalize">{h.action}</span>
                            {h.duration_days > 0 && (
                              <span className="text-stone-500 ml-1.5">({h.duration_days} days)</span>
                            )}
                            {h.notes && <p className="text-xs text-stone-500">{h.notes}</p>}
                          </div>
                          <span className="text-xs text-stone-500 tabular-nums">
                            {formatDateTimeIN(h.created_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
