import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CreditCard,
  Download,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  Star,
  Store,
  Table2,
  Trash2,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createBulkTables,
  createMenuCategory,
  createMenuItem,
  createRestaurant,
  createTable,
  deleteMenuCategory,
  deleteMenuItem,
  deleteTable,
  fetchMenuCategories,
  fetchMenuItems,
  fetchOwnerRestaurants,
  fetchRestaurantOrders,
  fetchRestaurantReviews,
  fetchRestaurantSettings,
  fetchRestaurantSubscription,
  fetchTables,
  regenerateTableQr,
  requestDemoSubscriptionRenewal,
  subscribeToRestaurantOrders,
  updateMenuCategory,
  updateMenuItem,
  updateOrderStatus,
  updateRestaurant,
  updateRestaurantSettings,
  updateTable,
} from '../lib/dataService.ts';
import { uploadRestaurantImage } from '../lib/supabase.ts';
import {
  buildTableMenuPath,
  generateIdempotencyKey,
  isValidWhatsAppNumber,
} from '../lib/whatsapp.ts';
import { generateLabeledQrCardPng, triggerFileDownload } from '../lib/qr.ts';
import { QrCard } from '../components/QrCard.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import {
  DISH_IMAGE_PRESETS,
  daysUntil,
  formatDateShort,
  formatDateTime,
  formatINR,
  isSafeImageUrl,
  isSubscriptionEffectiveActive,
  slugify,
  type FoodType,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderStatus,
  type Restaurant,
  type RestaurantSettings,
  type RestaurantTable,
  type Review,
  type Subscription,
  type SubscriptionHistory,
} from '../types.ts';

interface OwnerDashboardProps {
  onNavigate: (to: string) => void;
}

type NavSection =
  | 'overview'
  | 'restaurants'
  | 'menu'
  | 'tables'
  | 'qr'
  | 'orders'
  | 'reviews'
  | 'settings'
  | 'subscription';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'restaurants', label: 'My Restaurants', icon: Store },
  { id: 'menu', label: 'Menu Management', icon: UtensilsCrossed },
  { id: 'tables', label: 'Table Management', icon: Table2 },
  { id: 'qr', label: 'QR Codes', icon: QrCode },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'reviews', label: 'Reviews', icon: Star },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'subscription', label: 'Subscription', icon: CreditCard },
];

const ORDER_STATUS_STYLE: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  accepted: 'bg-sky-50 text-sky-800 border-sky-200',
  preparing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  ready: 'bg-teal-50 text-teal-800 border-teal-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-red-50 text-red-800 border-red-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({ onNavigate }) => {
  const { user, profile, isConfigured, signOut, updateOwnProfile, updatePassword } = useAuth();

  const [section, setSection] = useState<NavSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string>('');
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);

  // Scoped restaurant data
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [subHistory, setSubHistory] = useState<SubscriptionHistory[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Toast / status banner
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const activeRestaurant = useMemo(
    () => restaurants.find((r) => r.id === selectedRestaurantId) ?? restaurants[0] ?? null,
    [restaurants, selectedRestaurantId]
  );

  // Load owner's restaurants
  const loadRestaurants = useCallback(async () => {
    if (!user || !isConfigured) {
      setLoadingRestaurants(false);
      return;
    }
    setLoadingRestaurants(true);
    try {
      const list = await fetchOwnerRestaurants(user.id);
      setRestaurants(list);
      if (list.length > 0) {
        setSelectedRestaurantId((curr) =>
          curr && list.some((r) => r.id === curr) ? curr : list[0].id
        );
      } else {
        setSelectedRestaurantId('');
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to load restaurants.');
    } finally {
      setLoadingRestaurants(false);
    }
  }, [user, isConfigured, showNotice]);

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

  // Load selected restaurant's operational data
  const loadRestaurantBundle = useCallback(
    async (restId: string) => {
      if (!restId || !isConfigured) return;
      setLoadingData(true);
      try {
        const [cats, menuItems, tbls, ords, revs, restSettings, subRes] = await Promise.all([
          fetchMenuCategories(restId),
          fetchMenuItems(restId),
          fetchTables(restId),
          fetchRestaurantOrders(restId),
          fetchRestaurantReviews(restId),
          fetchRestaurantSettings(restId),
          fetchRestaurantSubscription(restId),
        ]);
        setCategories(cats);
        setItems(menuItems);
        setTables(tbls);
        setOrders(ords);
        setReviews(revs);
        setSettings(restSettings);
        setSubscription(subRes.subscription);
        setSubHistory(subRes.history);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Failed to load restaurant data.');
      } finally {
        setLoadingData(false);
      }
    },
    [isConfigured, showNotice]
  );

  useEffect(() => {
    if (activeRestaurant?.id) {
      void loadRestaurantBundle(activeRestaurant.id);
    }
  }, [activeRestaurant?.id, loadRestaurantBundle]);

  // Supabase Realtime subscription for live incoming orders
  useEffect(() => {
    if (!activeRestaurant?.id || !isConfigured) return;
    const unsubscribe = subscribeToRestaurantOrders(activeRestaurant.id, () => {
      fetchRestaurantOrders(activeRestaurant.id)
        .then((nextOrders) => setOrders(nextOrders))
        .catch(() => {});
    });
    return unsubscribe;
  }, [activeRestaurant?.id, isConfigured]);

  // --- Restaurant Form State (Create / Edit) ---
  const [newRestOpen, setNewRestOpen] = useState(false);
  const [newRestForm, setNewRestForm] = useState({
    name: '',
    slug: '',
    whatsapp_number: '',
    contact_number: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    opening_hours: '09:00 AM - 11:00 PM',
    description: '',
  });
  const [editRestForm, setEditRestForm] = useState({
    name: '',
    slug: '',
    whatsapp_number: '',
    contact_number: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    opening_hours: '',
    description: '',
  });
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'cover' | 'item' | null>(null);

  useEffect(() => {
    if (!activeRestaurant) return;
    setEditRestForm({
      name: activeRestaurant.name,
      slug: activeRestaurant.slug,
      whatsapp_number: activeRestaurant.whatsapp_number,
      contact_number: activeRestaurant.contact_number,
      address: activeRestaurant.address,
      city: activeRestaurant.city,
      state: activeRestaurant.state,
      pincode: activeRestaurant.pincode,
      opening_hours: activeRestaurant.opening_hours,
      description: activeRestaurant.description,
    });
  }, [activeRestaurant]);

  // --- Menu Category & Item Forms ---
  const [newCatName, setNewCatName] = useState('');
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState({
    category_id: '',
    name: '',
    description: '',
    price: '',
    food_type: 'veg' as FoodType,
    image_url: '',
    is_available: true,
    is_featured: false,
  });

  // --- Table Forms ---
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableName, setNewTableName] = useState('');
  const [bulkTableCount, setBulkTableCount] = useState('5');
  const [bulkDownloadingQrs, setBulkDownloadingQrs] = useState(false);

  // --- Orders Filter ---
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderDateFilter, setOrderDateFilter] = useState('');

  // --- Settings & Profile Forms ---
  const [settingsForm, setSettingsForm] = useState({
    whatsapp_order_prefix: 'NEW ORDER - INTRAHELP',
    allow_whatsapp_orders: true,
    require_customer_phone: false,
    tax_note: '',
    welcome_message: '',
  });
  const [profileForm, setProfileForm] = useState({
    full_name: profile?.full_name ?? '',
    phone: profile?.phone ?? '',
  });
  const [newPassword, setNewPassword] = useState('');

  // --- Demo Renewal Idempotency Ref ---
  const [demoRenewing, setDemoRenewing] = useState(false);
  const demoRenewalKeyRef = useRef<string>(generateIdempotencyKey('demo_sub'));

  useEffect(() => {
    if (!settings) return;
    setSettingsForm({
      whatsapp_order_prefix: settings.whatsapp_order_prefix,
      allow_whatsapp_orders: settings.allow_whatsapp_orders,
      require_customer_phone: settings.require_customer_phone,
      tax_note: settings.tax_note,
      welcome_message: settings.welcome_message,
    });
  }, [settings]);

  useEffect(() => {
    if (!profile) return;
    setProfileForm({
      full_name: profile.full_name,
      phone: profile.phone,
    });
  }, [profile]);

  // --- Derived KPIs ---
  const todayOrders = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return orders.filter((o) => o.created_at.slice(0, 10) === today);
  }, [orders]);

  const avgRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    return Math.round((sum / reviews.length) * 10) / 10;
  }, [reviews]);

  const ordersChartData = useMemo(() => {
    const days: Array<{ label: string; key: string; orders: number; revenue: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      days.push({ label, key, orders: 0, revenue: 0 });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));
    for (const ord of orders) {
      const key = ord.created_at.slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket && ord.status !== 'cancelled' && ord.status !== 'rejected') {
        bucket.orders += 1;
        bucket.revenue += Number(ord.total_amount);
      }
    }
    return days;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((ord) => {
      if (orderStatusFilter !== 'all' && ord.status !== orderStatusFilter) return false;
      if (orderDateFilter && ord.created_at.slice(0, 10) !== orderDateFilter) return false;
      if (q) {
        const hay = `${ord.order_code} ${ord.customer_name} ${ord.customer_phone} ${ord.table_name_snapshot}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, orderStatusFilter, orderSearch, orderDateFilter]);

  const subActive = isSubscriptionEffectiveActive(subscription);
  const subDaysLeft = daysUntil(subscription?.expiry_date);

  // --- Action Handlers ---

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!isValidWhatsAppNumber(newRestForm.whatsapp_number)) {
      showNotice('error', 'Please enter a valid 10-digit WhatsApp number.');
      return;
    }
    try {
      const created = await createRestaurant({
        owner_id: user.id,
        ...newRestForm,
        onboarding_completed: true,
      });
      setNewRestOpen(false);
      setNewRestForm({
        name: '',
        slug: '',
        whatsapp_number: '',
        contact_number: '',
        address: '',
        city: '',
        state: '',
        pincode: '',
        opening_hours: '09:00 AM - 11:00 PM',
        description: '',
      });
      await loadRestaurants();
      setSelectedRestaurantId(created.id);
      showNotice('success', `${created.name} created with a 30-day active cycle.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to create restaurant.');
    }
  };

  const handleSaveRestaurantDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    if (!isValidWhatsAppNumber(editRestForm.whatsapp_number)) {
      showNotice('error', 'Please enter a valid WhatsApp number.');
      return;
    }
    try {
      await updateRestaurant(activeRestaurant.id, editRestForm);
      await loadRestaurants();
      showNotice('success', 'Restaurant details updated.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update restaurant.');
    }
  };

  const handleUploadBrandAsset = async (type: 'logo' | 'cover', file: File | undefined) => {
    if (!file || !activeRestaurant) return;
    setUploadingAsset(type);
    try {
      const bucket = type === 'logo' ? 'restaurant-logos' : 'restaurant-covers';
      const url = await uploadRestaurantImage(bucket, activeRestaurant.id, file);
      await updateRestaurant(
        activeRestaurant.id,
        type === 'logo' ? { logo_url: url } : { cover_image_url: url }
      );
      await loadRestaurants();
      showNotice('success', `${type === 'logo' ? 'Logo' : 'Cover image'} uploaded.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant || !newCatName.trim()) return;
    try {
      const cat = await createMenuCategory({
        restaurant_id: activeRestaurant.id,
        name: newCatName,
        display_order: categories.length + 1,
      });
      setCategories((prev) => [...prev, cat]);
      setNewCatName('');
      showNotice('success', `Category "${cat.name}" added.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not add category.');
    }
  };

  const handleMoveCategory = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const copy = [...categories];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setCategories(copy);
    try {
      await Promise.all(
        copy.map((c, idx) => updateMenuCategory(c.id, { display_order: idx + 1 }))
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to reorder categories.');
    }
  };

  const openItemModal = (item?: MenuItem) => {
    if (item) {
      setEditingItemId(item.id);
      setItemForm({
        category_id: item.category_id,
        name: item.name,
        description: item.description,
        price: String(item.price),
        food_type: item.food_type,
        image_url: item.image_url,
        is_available: item.is_available,
        is_featured: item.is_featured,
      });
    } else {
      setEditingItemId(null);
      setItemForm({
        category_id: categories[0]?.id ?? '',
        name: '',
        description: '',
        price: '',
        food_type: 'veg',
        image_url: '',
        is_available: true,
        is_featured: false,
      });
    }
    setItemModalOpen(true);
  };

  const handleUploadMenuItemImage = async (file: File | undefined) => {
    if (!file || !activeRestaurant) return;
    setUploadingAsset('item');
    try {
      const url = await uploadRestaurantImage('menu-items', activeRestaurant.id, file);
      setItemForm((prev) => ({ ...prev, image_url: url }));
      showNotice('success', 'Dish photo uploaded to Supabase Storage.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Dish photo upload failed.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    if (!itemForm.category_id) {
      showNotice('error', 'Create or choose a menu category first.');
      return;
    }
    const numericPrice = Number(itemForm.price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      showNotice('error', 'Enter a valid price.');
      return;
    }
    try {
      if (editingItemId) {
        const updated = await updateMenuItem(editingItemId, {
          category_id: itemForm.category_id,
          name: itemForm.name,
          description: itemForm.description,
          price: numericPrice,
          food_type: itemForm.food_type,
          image_url: itemForm.image_url,
          is_available: itemForm.is_available,
          is_featured: itemForm.is_featured,
        });
        setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
        showNotice('success', `"${updated.name}" updated.`);
      } else {
        const created = await createMenuItem({
          restaurant_id: activeRestaurant.id,
          category_id: itemForm.category_id,
          name: itemForm.name,
          description: itemForm.description,
          price: numericPrice,
          food_type: itemForm.food_type,
          image_url: itemForm.image_url,
          is_available: itemForm.is_available,
          is_featured: itemForm.is_featured,
          display_order: items.length + 1,
        });
        setItems((prev) => [...prev, created]);
        showNotice('success', `"${created.name}" added to menu.`);
      }
      setItemModalOpen(false);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to save menu item.');
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    const nextNum =
      Number(newTableNumber) ||
      (tables.reduce((max, t) => Math.max(max, t.table_number), 0) + 1);
    const label = newTableName.trim() || `Table ${String(nextNum).padStart(2, '0')}`;
    try {
      const created = await createTable({
        restaurant_id: activeRestaurant.id,
        restaurant_slug: activeRestaurant.slug,
        table_number: nextNum,
        table_name: label,
      });
      setTables((prev) => [...prev, created].sort((a, b) => a.table_number - b.table_number));
      setNewTableNumber('');
      setNewTableName('');
      showNotice('success', `${created.table_name} added.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to add table.');
    }
  };

  const handleBulkAddTables = async () => {
    if (!activeRestaurant) return;
    const count = Math.max(1, Math.min(30, Number(bulkTableCount) || 5));
    const startNumber = tables.reduce((max, t) => Math.max(max, t.table_number), 0) + 1;
    try {
      const added = await createBulkTables({
        restaurant_id: activeRestaurant.id,
        restaurant_slug: activeRestaurant.slug,
        startNumber,
        count,
      });
      setTables((prev) => [...prev, ...added].sort((a, b) => a.table_number - b.table_number));
      showNotice('success', `Added ${added.length} tables.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Bulk table creation failed.');
    }
  };

  const handleDownloadAllQrs = async () => {
    if (!activeRestaurant || tables.length === 0) return;
    setBulkDownloadingQrs(true);
    try {
      for (const tbl of tables.filter((t) => t.is_active)) {
        const path = buildTableMenuPath(activeRestaurant.slug, tbl.table_number, tbl.qr_version);
        const fullUrl = `${window.location.origin}${path}`;
        const png = await generateLabeledQrCardPng({
          restaurantName: activeRestaurant.name,
          tableName: tbl.table_name,
          url: fullUrl,
        });
        const safeFile = `${activeRestaurant.slug}-${tbl.table_name}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-');
        triggerFileDownload(png, `${safeFile}-qr.png`);
        await new Promise((r) => setTimeout(r, 180));
      }
      showNotice('success', 'Downloaded QR PNG cards for all active tables.');
    } finally {
      setBulkDownloadingQrs(false);
    }
  };

  const handleOrderStatusChange = async (orderId: string, nextStatus: OrderStatus) => {
    try {
      const updated = await updateOrderStatus(orderId, nextStatus);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showNotice('success', `Order #${updated.order_code} marked ${nextStatus}.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update order status.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestaurant) return;
    try {
      const updated = await updateRestaurantSettings(activeRestaurant.id, settingsForm);
      setSettings(updated);
      showNotice('success', 'Restaurant ordering settings saved.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateOwnProfile(profileForm);
      showNotice('success', 'Account profile updated.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update profile.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showNotice('error', 'New password must be at least 6 characters.');
      return;
    }
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      showNotice('success', 'Password updated successfully.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update password.');
    }
  };

  const handleDemoRenewal = async () => {
    if (!activeRestaurant || demoRenewing) return;
    setDemoRenewing(true);
    try {
      await requestDemoSubscriptionRenewal(activeRestaurant.id, demoRenewalKeyRef.current);
      demoRenewalKeyRef.current = generateIdempotencyKey('demo_sub');
      await loadRestaurantBundle(activeRestaurant.id);
      await loadRestaurants();
      showNotice('success', 'DEMO ONLY: Subscription extended by 30 days (no real payment processed).');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Demo renewal failed.');
    } finally {
      setDemoRenewing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <p className="font-heading font-bold text-slate-950 leading-none">Intrahelp</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Owner Console</p>
          </div>
        </div>

        {/* Restaurant Switcher */}
        {restaurants.length > 0 && (
          <div className="p-4 border-b border-slate-100">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Active Restaurant
            </label>
            <select
              value={activeRestaurant?.id ?? ''}
              onChange={(e) => setSelectedRestaurantId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {profile?.full_name || user?.email || 'Restaurant Owner'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{profile?.email || user?.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await signOut();
              onNavigate('/');
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="p-2 -ml-2 text-slate-700 rounded-lg"
          >
            <MenuIcon className="w-5 h-5" />
          </button>
          <span className="font-heading font-bold text-slate-950 truncate">
            {activeRestaurant?.name || 'Intrahelp'}
          </span>
        </div>
        {activeRestaurant && (
          <button
            type="button"
            onClick={() =>
              onNavigate(buildTableMenuPath(activeRestaurant.slug, tables[0]?.table_number ?? 1))
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg shrink-0"
          >
            Live Menu
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </header>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 flex no-print">
          <div className="w-72 bg-white h-full flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-heading font-bold text-slate-950">Intrahelp Menu</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-2 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {restaurants.length > 0 && (
              <div className="p-4 border-b border-slate-100">
                <select
                  value={activeRestaurant?.id ?? ''}
                  onChange={(e) => setSelectedRestaurantId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    section === item.id
                      ? 'bg-emerald-50 text-emerald-800 font-semibold'
                      : 'text-slate-600'
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  onNavigate('/');
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        {!isConfigured && <SetupBanner />}

        {notice && (
          <div
            className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 no-print ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Subscription Expired Warning Banner (Preserves all data) */}
        {activeRestaurant && subscription && !subActive && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
            <div>
              <p className="text-sm font-bold text-amber-950">
                Subscription {subscription.status} for {activeRestaurant.name}
              </p>
              <p className="text-xs text-amber-900 mt-0.5">
                Public QR ordering is paused until renewed. All your menu items, tables, QR codes,
                and order history are safely preserved.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSection('subscription')}
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-800 hover:bg-amber-900 rounded-lg shrink-0"
            >
              View Subscription
            </button>
          </div>
        )}

        {/* Empty State if Owner Has No Restaurants Yet */}
        {!loadingRestaurants && restaurants.length === 0 && isConfigured ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
              <Store className="w-6 h-6" />
            </div>
            <h2 className="font-heading text-xl font-bold text-slate-950">
              Add your first restaurant
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Launch your digital menu, table QR codes, and direct WhatsApp ordering in minutes.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/onboarding')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Start Restaurant Setup
            </button>
          </div>
        ) : (
          <>
            {/* Top Context Bar */}
            {activeRestaurant && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 no-print">
                <div>
                  <h1 className="font-heading text-2xl font-bold text-slate-950">
                    {NAV_ITEMS.find((n) => n.id === section)?.label}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {activeRestaurant.name} ·{' '}
                    <span className="font-mono">/menu/{activeRestaurant.slug}</span> ·{' '}
                    {subActive ? `Subscription active (${subDaysLeft}d left)` : 'Subscription paused'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadRestaurantBundle(activeRestaurant.id)}
                    disabled={loadingData}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        buildTableMenuPath(activeRestaurant.slug, tables[0]?.table_number ?? 1)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    Preview Public Menu
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* 1. OVERVIEW */}
            {section === 'overview' && activeRestaurant && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    {
                      label: "Today's Orders",
                      value: String(todayOrders.length),
                      sub: formatINR(todayOrders.reduce((s, o) => s + o.total_amount, 0)),
                    },
                    {
                      label: 'Total Orders',
                      value: String(orders.length),
                      sub: formatINR(
                        orders
                          .filter((o) => o.status !== 'cancelled' && o.status !== 'rejected')
                          .reduce((s, o) => s + o.total_amount, 0)
                      ),
                    },
                    {
                      label: 'Active Menu Items',
                      value: String(items.filter((i) => i.is_available).length),
                      sub: `${categories.length} categories`,
                    },
                    {
                      label: 'Tables & Rating',
                      value: `${tables.filter((t) => t.is_active).length} tables`,
                      sub: reviews.length > 0 ? `★ ${avgRating} (${reviews.length})` : 'No reviews yet',
                    },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5"
                    >
                      <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                      <p className="font-heading text-2xl font-bold text-slate-950 tabular-nums mt-1">
                        {kpi.value}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums mt-1">{kpi.sub}</p>
                    </div>
                  ))}
                </div>

                {/* 7-Day Orders Chart */}
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-emerald-700" />
                      <h2 className="font-heading text-sm font-bold text-slate-950">
                        Last 7 Days Order Volume
                      </h2>
                    </div>
                    <span className="text-xs text-slate-500">Live Supabase orders</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={ordersChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Bar dataKey="orders" fill="#15803d" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Recent Orders Snapshot */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-heading text-sm font-bold text-slate-950">Recent Orders</h2>
                    <button
                      type="button"
                      onClick={() => setSection('orders')}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      View all orders &rarr;
                    </button>
                  </div>
                  {orders.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No orders received yet. Share or print your table QR codes to start receiving
                      WhatsApp orders.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {orders.slice(0, 5).map((ord) => (
                        <div
                          key={ord.id}
                          className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">
                              #{ord.order_code} · {ord.customer_name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {ord.table_name_snapshot || 'Counter'} · {formatDateTime(ord.created_at)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-bold text-slate-950 tabular-nums">
                              {formatINR(ord.total_amount)}
                            </p>
                            <span
                              className={`inline-block mt-0.5 px-2 py-0.5 text-[11px] font-semibold rounded border capitalize ${ORDER_STATUS_STYLE[ord.status]}`}
                            >
                              {ord.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 2. MY RESTAURANTS */}
            {section === 'restaurants' && activeRestaurant && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-600">
                    You manage <strong className="tabular-nums">{restaurants.length}</strong>{' '}
                    {restaurants.length === 1 ? 'restaurant' : 'restaurants'}. Each outlet has its
                    own menu, tables, QR codes, and subscription.
                  </p>
                  <button
                    type="button"
                    onClick={() => setNewRestOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <Plus className="w-4 h-4" />
                    Add New Restaurant
                  </button>
                </div>

                {/* Restaurant Cards List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {restaurants.map((rest) => {
                    const isSelected = rest.id === activeRestaurant.id;
                    return (
                      <div
                        key={rest.id}
                        className={`bg-white rounded-xl p-5 border transition-colors ${
                          isSelected ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-heading text-base font-bold text-slate-950 truncate">
                              {rest.name}
                            </h3>
                            <p className="text-xs font-mono text-slate-500 mt-0.5">
                              /menu/{rest.slug}
                            </p>
                            <p className="text-xs text-slate-600 mt-1.5">
                              WhatsApp: <span className="font-mono">{rest.whatsapp_number}</span>
                              {rest.city ? ` · ${rest.city}` : ''}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              rest.is_active ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {rest.is_active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedRestaurantId(rest.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                              isSelected
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {isSelected ? 'Currently Selected' : 'Manage This Outlet'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateRestaurant(rest.id, { is_active: !rest.is_active });
                                await loadRestaurants();
                                showNotice(
                                  'success',
                                  `${rest.name} ${!rest.is_active ? 'activated' : 'deactivated'}.`
                                );
                              } catch (err) {
                                showNotice(
                                  'error',
                                  err instanceof Error ? err.message : 'Status update failed.'
                                );
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                          >
                            {rest.is_active ? 'Pause Outlet' : 'Activate Outlet'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Branding Assets (Logo & Cover Upload to Supabase Storage) */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <h2 className="font-heading text-base font-bold text-slate-950">
                    Restaurant Branding &amp; Photos — {activeRestaurant.name}
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-slate-700">
                        Restaurant Logo (PNG/JPG/WebP, max 2MB)
                      </p>
                      <div className="flex items-center gap-4">
                        {isSafeImageUrl(activeRestaurant.logo_url) ? (
                          <img
                            src={activeRestaurant.logo_url}
                            alt="Restaurant logo"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                            <Store className="w-6 h-6" />
                          </div>
                        )}
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingAsset === 'logo' ? 'Uploading...' : 'Upload Logo'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => handleUploadBrandAsset('logo', e.target.files?.[0])}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-slate-700">
                        Menu Cover Image (PNG/JPG/WebP, max 5MB)
                      </p>
                      <div className="flex items-center gap-4">
                        {isSafeImageUrl(activeRestaurant.cover_image_url) ? (
                          <img
                            src={activeRestaurant.cover_image_url}
                            alt="Cover banner"
                            referrerPolicy="no-referrer"
                            className="w-28 h-16 rounded-xl object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-28 h-16 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                            No cover
                          </div>
                        )}
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingAsset === 'cover' ? 'Uploading...' : 'Upload Cover'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => handleUploadBrandAsset('cover', e.target.files?.[0])}
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Edit Restaurant Form */}
                  <form
                    onSubmit={handleSaveRestaurantDetails}
                    className="pt-5 border-t border-slate-200 space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Restaurant Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={editRestForm.name}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, name: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          URL Slug *
                        </label>
                        <input
                          type="text"
                          required
                          value={editRestForm.slug}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, slug: slugify(e.target.value) }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          WhatsApp Order Number *
                        </label>
                        <input
                          type="tel"
                          required
                          value={editRestForm.whatsapp_number}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, whatsapp_number: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Opening Hours
                        </label>
                        <input
                          type="text"
                          value={editRestForm.opening_hours}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, opening_hours: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          City
                        </label>
                        <input
                          type="text"
                          value={editRestForm.city}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, city: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          State
                        </label>
                        <input
                          type="text"
                          value={editRestForm.state}
                          onChange={(e) =>
                            setEditRestForm((p) => ({ ...p, state: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={editRestForm.address}
                        onChange={(e) =>
                          setEditRestForm((p) => ({ ...p, address: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={editRestForm.description}
                        onChange={(e) =>
                          setEditRestForm((p) => ({ ...p, description: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="submit"
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Save Restaurant Changes
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* 3. MENU MANAGEMENT */}
            {section === 'menu' && activeRestaurant && (
              <div className="space-y-6">
                {/* Categories Bar */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="font-heading text-base font-bold text-slate-950">
                      Menu Categories ({categories.length})
                    </h2>
                    <form onSubmit={handleAddCategory} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        placeholder="New category (e.g. Starters)"
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Category
                      </button>
                    </form>
                  </div>

                  {categories.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Add at least one category before adding menu items.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {categories.map((cat, idx) => (
                        <div
                          key={cat.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-semibold text-slate-900 truncate">{cat.name}</span>
                            <span className="text-xs text-slate-400 tabular-nums">
                              ({items.filter((i) => i.category_id === cat.id).length} items)
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveCategory(idx, -1)}
                              aria-label="Move category up"
                              className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === categories.length - 1}
                              onClick={() => handleMoveCategory(idx, 1)}
                              aria-label="Move category down"
                              className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteMenuCategory(cat.id);
                                  setCategories((p) => p.filter((c) => c.id !== cat.id));
                                  setItems((p) => p.filter((i) => i.category_id !== cat.id));
                                  showNotice('success', `Deleted category "${cat.name}".`);
                                } catch (err) {
                                  showNotice(
                                    'error',
                                    err instanceof Error ? err.message : 'Delete failed.'
                                  );
                                }
                              }}
                              aria-label={`Delete category ${cat.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Menu Items */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-heading text-base font-bold text-slate-950">
                      Dishes &amp; Items ({items.length})
                    </h2>
                    <button
                      type="button"
                      disabled={categories.length === 0}
                      onClick={() => openItemModal()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-lg"
                    >
                      <Plus className="w-4 h-4" />
                      Add Dish
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      No dishes yet. Click &ldquo;Add Dish&rdquo; to populate your QR menu.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {items.map((item) => {
                        const catName =
                          categories.find((c) => c.id === item.category_id)?.name ?? 'Menu';
                        return (
                          <div
                            key={item.id}
                            className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {isSafeImageUrl(item.image_url) ? (
                                <img
                                  src={item.image_url}
                                  alt={item.name}
                                  referrerPolicy="no-referrer"
                                  className="w-14 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-14 h-12 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                  <UtensilsCrossed className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-950 truncate">
                                  {item.name}
                                  {item.is_featured && (
                                    <span className="text-xs font-medium text-amber-700 ml-1.5">
                                      · Bestseller
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {catName} · {item.food_type === 'veg' ? 'Veg' : 'Non-Veg'} ·{' '}
                                  <strong className="text-slate-900 tabular-nums">
                                    {formatINR(item.price)}
                                  </strong>
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await updateMenuItem(item.id, {
                                    is_available: !item.is_available,
                                  });
                                  setItems((p) =>
                                    p.map((it) => (it.id === updated.id ? updated : it))
                                  );
                                }}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                                  item.is_available
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {item.is_available ? 'Available' : 'Sold Out'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openItemModal(item)}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteMenuItem(item.id);
                                  setItems((p) => p.filter((it) => it.id !== item.id));
                                  showNotice('success', `Deleted "${item.name}".`);
                                }}
                                aria-label={`Delete ${item.name}`}
                                className="p-2 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. TABLE MANAGEMENT */}
            {section === 'tables' && activeRestaurant && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <form
                    onSubmit={handleAddTable}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                  >
                    <h2 className="font-heading text-sm font-bold text-slate-950">
                      Add Single Table
                    </h2>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="number"
                        min={1}
                        value={newTableNumber}
                        onChange={(e) => setNewTableNumber(e.target.value)}
                        placeholder={`Next # (${tables.reduce((m, t) => Math.max(m, t.table_number), 0) + 1})`}
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                      <input
                        type="text"
                        value={newTableName}
                        onChange={(e) => setNewTableName(e.target.value)}
                        placeholder="Label (e.g. Table 04, Garden 1)"
                        className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Table
                    </button>
                  </form>

                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <h2 className="font-heading text-sm font-bold text-slate-950">
                      Quick Bulk Add Tables
                    </h2>
                    <p className="text-xs text-slate-500">
                      Automatically generate consecutive numbered tables with QR links.
                    </p>
                    <div className="flex items-center gap-2.5">
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={bulkTableCount}
                        onChange={(e) => setBulkTableCount(e.target.value)}
                        className="w-24 px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleBulkAddTables}
                        className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                      >
                        Add {bulkTableCount || 0} Tables
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="font-heading text-sm font-bold text-slate-950">
                      All Tables ({tables.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('qr')}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Go to QR Codes &rarr;
                    </button>
                  </div>
                  {tables.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500">
                      No tables created yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {tables.map((tbl) => {
                        const path = buildTableMenuPath(
                          activeRestaurant.slug,
                          tbl.table_number,
                          tbl.qr_version
                        );
                        return (
                          <div
                            key={tbl.id}
                            className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-sm font-semibold text-slate-950">
                                {tbl.table_name}{' '}
                                <span className="text-xs font-normal text-slate-400 tabular-nums">
                                  (#{tbl.table_number})
                                </span>
                              </p>
                              <p className="text-xs font-mono text-slate-500">{path}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await updateTable(tbl.id, {
                                    is_active: !tbl.is_active,
                                  });
                                  setTables((p) =>
                                    p.map((t) => (t.id === updated.id ? updated : t))
                                  );
                                }}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                                  tbl.is_active
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {tbl.is_active ? 'Active' : 'Inactive'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onNavigate(path)}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                              >
                                Open Link
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteTable(tbl.id);
                                  setTables((p) => p.filter((t) => t.id !== tbl.id));
                                  showNotice('success', `Removed ${tbl.table_name}.`);
                                }}
                                aria-label={`Delete ${tbl.table_name}`}
                                className="p-2 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. QR CODES */}
            {section === 'qr' && activeRestaurant && (
              <div className="space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Printable Table QR Standees
                    </p>
                    <p className="text-xs text-slate-500">
                      Each QR encodes your restaurant slug and table number automatically.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={tables.length === 0 || bulkDownloadingQrs}
                      onClick={handleDownloadAllQrs}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {bulkDownloadingQrs ? 'Downloading...' : 'Download All PNGs'}
                    </button>
                    <button
                      type="button"
                      disabled={tables.length === 0}
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print QR Sheet
                    </button>
                  </div>
                </div>

                {tables.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                    <p className="text-sm font-semibold text-slate-800">
                      No tables found to generate QR codes
                    </p>
                    <button
                      type="button"
                      onClick={() => setSection('tables')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                    >
                      Add Tables First
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {tables
                      .filter((t) => t.is_active)
                      .map((tbl) => {
                        const path = buildTableMenuPath(
                          activeRestaurant.slug,
                          tbl.table_number,
                          tbl.qr_version
                        );
                        return (
                          <QrCard
                            key={tbl.id}
                            restaurantName={activeRestaurant.name}
                            tableName={tbl.table_name}
                            tableNumber={tbl.table_number}
                            qrVersion={tbl.qr_version}
                            menuPath={path}
                            onPreviewMenu={onNavigate}
                            onRegenerate={async () => {
                              try {
                                const updated = await regenerateTableQr(tbl, activeRestaurant.slug);
                                setTables((p) =>
                                  p.map((t) => (t.id === updated.id ? updated : t))
                                );
                                showNotice(
                                  'success',
                                  `Regenerated QR code for ${updated.table_name} (v${updated.qr_version}).`
                                );
                              } catch (err) {
                                showNotice(
                                  'error',
                                  err instanceof Error ? err.message : 'Regeneration failed.'
                                );
                              }
                            }}
                          />
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* 6. ORDERS */}
            {section === 'orders' && activeRestaurant && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="Search by Order ID, customer, phone, or table..."
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <input
                      type="date"
                      value={orderDateFilter}
                      onChange={(e) => setOrderDateFilter(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                      [
                        'all',
                        'pending',
                        'accepted',
                        'preparing',
                        'ready',
                        'completed',
                        'rejected',
                      ] as const
                    ).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderStatusFilter(st)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize shrink-0 ${
                          orderStatusFilter === st
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredOrders.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                    No matching orders found.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-sm font-bold text-slate-950">
                                #{ord.order_code}
                              </span>
                              <span
                                className={`px-2 py-0.5 text-[11px] font-semibold rounded border capitalize ${ORDER_STATUS_STYLE[ord.status]}`}
                              >
                                {ord.status}
                              </span>
                              <span className="text-xs font-semibold text-slate-700">
                                · {ord.table_name_snapshot || 'Counter'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1">
                              {ord.customer_name}
                              {ord.customer_phone ? ` · ${ord.customer_phone}` : ''} ·{' '}
                              {formatDateTime(ord.created_at)}
                            </p>
                          </div>
                          <p className="font-heading text-lg font-bold text-slate-950 tabular-nums">
                            {formatINR(ord.total_amount)}
                          </p>
                        </div>

                        {ord.order_items && ord.order_items.length > 0 && (
                          <div className="bg-slate-50 rounded-lg p-3 space-y-1 text-xs">
                            {ord.order_items.map((line) => (
                              <div
                                key={line.id}
                                className="flex items-center justify-between gap-2 text-slate-700"
                              >
                                <span>
                                  {line.quantity} × {line.item_name_snapshot}
                                </span>
                                <span className="font-semibold tabular-nums">
                                  {formatINR(line.line_total)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {ord.special_instructions && (
                          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            Note: {ord.special_instructions}
                          </p>
                        )}

                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                          {(
                            [
                              'accepted',
                              'preparing',
                              'ready',
                              'completed',
                              'rejected',
                            ] as OrderStatus[]
                          ).map((nextStatus) => (
                            <button
                              key={nextStatus}
                              type="button"
                              disabled={ord.status === nextStatus}
                              onClick={() => handleOrderStatusChange(ord.id, nextStatus)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors ${
                                ord.status === nextStatus
                                  ? 'bg-slate-200 text-slate-500 cursor-default'
                                  : nextStatus === 'rejected'
                                    ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                    : nextStatus === 'completed'
                                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                      : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                              }`}
                            >
                              {nextStatus}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 7. REVIEWS */}
            {section === 'reviews' && activeRestaurant && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Average Rating</p>
                    <p className="font-heading text-3xl font-bold text-slate-950 tabular-nums mt-0.5">
                      {reviews.length > 0 ? `${avgRating} / 5` : 'No ratings yet'}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-slate-600 tabular-nums">
                    {reviews.length} total {reviews.length === 1 ? 'review' : 'reviews'}
                  </p>
                </div>

                {reviews.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                    Customer reviews submitted after placing QR orders will appear here.
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {reviews.map((rev) => (
                      <div key={rev.id} className="p-5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-sm font-semibold text-slate-950">
                              {rev.customer_name}
                            </span>
                            {rev.order_code_snapshot && (
                              <span className="text-xs font-mono text-slate-400 ml-2">
                                #{rev.order_code_snapshot}
                              </span>
                            )}
                          </div>
                          <span className="text-amber-500 font-bold text-sm">
                            {'★'.repeat(rev.rating)}
                            <span className="text-slate-200">{'★'.repeat(5 - rev.rating)}</span>
                          </span>
                        </div>
                        {rev.comment && (
                          <p className="text-sm text-slate-700 leading-relaxed">{rev.comment}</p>
                        )}
                        <p className="text-xs text-slate-400">
                          {formatDateTime(rev.created_at)} ·{' '}
                          {rev.is_published ? 'Visible on menu' : 'Hidden by admin'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 8. SETTINGS */}
            {section === 'settings' && activeRestaurant && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <h2 className="font-heading text-base font-bold text-slate-950">
                    WhatsApp Ordering Preferences
                  </h2>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp Order Header Text
                    </label>
                    <input
                      type="text"
                      value={settingsForm.whatsapp_order_prefix}
                      onChange={(e) =>
                        setSettingsForm((p) => ({ ...p, whatsapp_order_prefix: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.allow_whatsapp_orders}
                      onChange={(e) =>
                        setSettingsForm((p) => ({
                          ...p,
                          allow_whatsapp_orders: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    Accept customer orders on WhatsApp
                  </label>

                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.require_customer_phone}
                      onChange={(e) =>
                        setSettingsForm((p) => ({
                          ...p,
                          require_customer_phone: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    Require customer mobile number before checkout
                  </label>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tax / Billing Note (shown in cart)
                    </label>
                    <input
                      type="text"
                      value={settingsForm.tax_note}
                      onChange={(e) =>
                        setSettingsForm((p) => ({ ...p, tax_note: e.target.value }))
                      }
                      placeholder="e.g. Prices inclusive of all taxes"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <button
                    type="submit"
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    Save Ordering Settings
                  </button>
                </form>

                <div className="space-y-6">
                  <form
                    onSubmit={handleSaveProfile}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                  >
                    <h2 className="font-heading text-base font-bold text-slate-950">
                      Owner Account Profile
                    </h2>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={profileForm.full_name}
                        onChange={(e) =>
                          setProfileForm((p) => ({ ...p, full_name: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={profileForm.phone}
                        onChange={(e) =>
                          setProfileForm((p) => ({ ...p, phone: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                    >
                      Update Profile
                    </button>
                  </form>

                  <form
                    onSubmit={handleChangePassword}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                  >
                    <h2 className="font-heading text-base font-bold text-slate-950">
                      Change Password
                    </h2>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        New Password (min 6 chars)
                      </label>
                      <input
                        type="password"
                        minLength={6}
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                    >
                      Update Password
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* 9. SUBSCRIPTION */}
            {section === 'subscription' && activeRestaurant && (
              <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                        {subscription?.plan_name || 'Intrahelp Monthly Restaurant Plan'}
                      </p>
                      <h2 className="font-heading text-2xl font-bold text-slate-950 mt-1 tabular-nums">
                        {formatINR(subscription?.monthly_amount ?? 5000)}{' '}
                        <span className="text-sm font-normal text-slate-500">
                          / month · per restaurant
                        </span>
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        30-day billing cycle. If expired, public QR ordering pauses cleanly with
                        zero data deletion.
                      </p>
                    </div>
                    <span
                      className={`px-3 py-1 text-xs font-bold rounded-lg uppercase tracking-wider ${
                        subActive
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-50 text-amber-900 border border-amber-200'
                      }`}
                    >
                      {subActive ? 'Active' : subscription?.status || 'Inactive'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
                    <div>
                      <p className="text-xs text-slate-500">Cycle Start Date</p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {formatDateShort(subscription?.start_date)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Expiry Date</p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {formatDateShort(subscription?.expiry_date)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Days Remaining</p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {subActive ? `${Math.max(0, subDaysLeft)} days` : '0 days'}
                      </p>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-slate-900">
                        Renewal &amp; Super Admin Activation
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Contact the Intrahelp Super Admin to activate or extend your ₹5,000/month
                        plan. For sandbox testing only, you can run a clearly marked simulated
                        30-day renewal below (no real money is charged).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={demoRenewing}
                      onClick={handleDemoRenewal}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg shrink-0"
                    >
                      {demoRenewing ? 'Processing...' : 'DEMO ONLY: Extend +30 Days'}
                    </button>
                  </div>
                </div>

                {/* Subscription History */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h3 className="font-heading text-sm font-bold text-slate-950">
                      Subscription Renewal History
                    </h3>
                  </div>
                  {subHistory.length === 0 ? (
                    <p className="p-6 text-center text-sm text-slate-500">No history logged yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 uppercase">
                          <tr>
                            <th className="px-5 py-3">Date</th>
                            <th className="px-5 py-3">Action</th>
                            <th className="px-5 py-3">Duration</th>
                            <th className="px-5 py-3">New Expiry</th>
                            <th className="px-5 py-3">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {subHistory.map((h) => (
                            <tr key={h.id}>
                              <td className="px-5 py-3 text-slate-600 tabular-nums">
                                {formatDateTime(h.created_at)}
                              </td>
                              <td className="px-5 py-3 font-semibold text-slate-900 capitalize">
                                {h.action.replace('_', ' ')}
                                {h.is_demo && (
                                  <span className="ml-1.5 text-[10px] font-bold text-amber-800">
                                    (DEMO)
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3 tabular-nums text-slate-700">
                                {h.duration_days}d
                              </td>
                              <td className="px-5 py-3 tabular-nums text-slate-700">
                                {formatDateShort(h.new_expiry_date)}
                              </td>
                              <td className="px-5 py-3 text-slate-600">{h.notes || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Modal: Add New Restaurant */}
      {newRestOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-heading text-lg font-bold text-slate-950">Add New Restaurant</h2>
              <button type="button" onClick={() => setNewRestOpen(false)} aria-label="Close">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleCreateRestaurant} className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Name *</label>
                  <input
                    type="text"
                    required
                    value={newRestForm.name}
                    onChange={(e) =>
                      setNewRestForm((p) => ({
                        ...p,
                        name: e.target.value,
                        slug: slugify(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    URL Slug *
                  </label>
                  <input
                    type="text"
                    required
                    value={newRestForm.slug}
                    onChange={(e) =>
                      setNewRestForm((p) => ({ ...p, slug: slugify(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    WhatsApp Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={newRestForm.whatsapp_number}
                    onChange={(e) =>
                      setNewRestForm((p) => ({ ...p, whatsapp_number: e.target.value }))
                    }
                    placeholder="9876543210"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={newRestForm.city}
                    onChange={(e) => setNewRestForm((p) => ({ ...p, city: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Opening Hours
                </label>
                <input
                  type="text"
                  value={newRestForm.opening_hours}
                  onChange={(e) =>
                    setNewRestForm((p) => ({ ...p, opening_hours: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={newRestForm.address}
                  onChange={(e) => setNewRestForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNewRestOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  Create Restaurant
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Menu Item */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-heading text-lg font-bold text-slate-950">
                {editingItemId ? 'Edit Dish' : 'Add New Dish'}
              </h2>
              <button type="button" onClick={() => setItemModalOpen(false)} aria-label="Close">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveMenuItem} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dish Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={itemForm.name}
                    onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Paneer Tikka"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category *
                  </label>
                  <select
                    required
                    value={itemForm.category_id}
                    onChange={(e) => setItemForm((p) => ({ ...p, category_id: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Price (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.5"
                    value={itemForm.price}
                    onChange={(e) => setItemForm((p) => ({ ...p, price: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
                  <select
                    value={itemForm.food_type}
                    onChange={(e) =>
                      setItemForm((p) => ({ ...p, food_type: e.target.value as FoodType }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="veg">Veg</option>
                    <option value="non_veg">Non-Veg</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={itemForm.description}
                  onChange={(e) => setItemForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Short description of ingredients or serving size"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Dish Image Upload + Quick Presets */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Food Photo (Supabase Storage or Quick Sample)
                </label>
                <div className="flex items-center gap-3">
                  {isSafeImageUrl(itemForm.image_url) && (
                    <img
                      src={itemForm.image_url}
                      alt="Dish preview"
                      referrerPolicy="no-referrer"
                      className="w-16 h-12 rounded-lg object-cover border border-slate-200"
                    />
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingAsset === 'item' ? 'Uploading...' : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleUploadMenuItemImage(e.target.files?.[0])}
                    />
                  </label>
                  {itemForm.image_url && (
                    <button
                      type="button"
                      onClick={() => setItemForm((p) => ({ ...p, image_url: '' }))}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {DISH_IMAGE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setItemForm((p) => ({ ...p, image_url: preset.url }))}
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={itemForm.is_available}
                    onChange={(e) =>
                      setItemForm((p) => ({ ...p, is_available: e.target.checked }))
                    }
                  />
                  Available now
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={itemForm.is_featured}
                    onChange={(e) =>
                      setItemForm((p) => ({ ...p, is_featured: e.target.checked }))
                    }
                  />
                  Mark as Bestseller
                </label>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  <Check className="w-3.5 h-3.5" />
                  {editingItemId ? 'Save Dish' : 'Add Dish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
