import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  ExternalLink,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  Star,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createCafeDurgaManager,
  fetchCafeDurgaRestaurant,
  fetchMenuCategories,
  fetchMenuItems,
  fetchRestaurantManagers,
  fetchRestaurantOrders,
  fetchRestaurantReviews,
  managerUpdateMenuItem,
  subscribeToRestaurantOrders,
  toggleCafeDurgaManagerStatus,
  updateOrderWorkflow,
} from '../lib/dataService.ts';
import {
  dashboardRouteForRole,
  hasActiveCafeDurgaMembership,
  validateManagerCreationInput,
} from '../lib/authRouting.ts';
import {
  CAFE_DURGA_DISPLAY_NAME,
  CAFE_DURGA_SLUG,
  DEFAULT_MANAGER_PERMISSIONS,
  formatDateTimeIN,
  formatINR,
  ORDER_STATUS_META,
  type ManagerPermissions,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderStatus,
  type Restaurant,
  type RestaurantMember,
  type Review,
} from '../types.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { VegBadge } from '../components/VegBadge.tsx';
import { AnalyticsPanel } from '../components/AnalyticsPanel.tsx';

interface ManagerDashboardProps {
  onNavigate: (to: string) => void;
}

type ManagerTab = 'orders' | 'menu' | 'reviews' | 'analytics' | 'team';

export const ManagerDashboard: React.FC<ManagerDashboardProps> = ({ onNavigate }) => {
  const { profile, memberships, loading: authLoading, isConfigured, schemaNeedsMigration, signOut } =
    useAuth();

  const [tab, setTab] = useState<ManagerTab>('orders');
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [managers, setManagers] = useState<RestaurantMember[]>([]);

  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Order detail state
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [updatingOrder, setUpdatingOrder] = useState<boolean>(false);

  // Menu inline edit state
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editDesc, setEditDesc] = useState<string>('');
  const [editPrice, setEditPrice] = useState<string>('');

  // Team creation (only when can_manage_managers === true)
  const [newMgrName, setNewMgrName] = useState<string>('');
  const [newMgrUsername, setNewMgrUsername] = useState<string>('');
  const [newMgrPassword, setNewMgrPassword] = useState<string>('');
  const [newMgrConfirmPassword, setNewMgrConfirmPassword] = useState<string>('');
  const [newMgrPhone, setNewMgrPhone] = useState<string>('');

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const isAuthorizedManager =
    profile?.role === 'manager' &&
    profile.account_status === 'active' &&
    hasActiveCafeDurgaMembership(memberships, 'manager');

  const activeMembership = useMemo(
    () =>
      memberships.find(
        (m) =>
          m.is_active &&
          m.member_role === 'manager' &&
          (!m.restaurant?.slug || m.restaurant.slug === CAFE_DURGA_SLUG)
      ) ?? null,
    [memberships]
  );

  const permissions: ManagerPermissions = useMemo(() => {
    return {
      ...DEFAULT_MANAGER_PERMISSIONS,
      ...(activeMembership?.permissions ?? {}),
    };
  }, [activeMembership]);

  const loadWorkspace = useCallback(async () => {
    if (!isConfigured || !isAuthorizedManager) {
      setLoadingData(false);
      return;
    }
    setLoadingData(true);
    try {
      const target = await fetchCafeDurgaRestaurant();
      setRestaurant(target);
      if (!target) {
        setLoadingData(false);
        return;
      }

      const [ordRes, catRes, itemRes, revRes] = await Promise.all([
        fetchRestaurantOrders(target.id),
        fetchMenuCategories(target.id),
        fetchMenuItems(target.id),
        fetchRestaurantReviews(target.id),
      ]);
      setOrders(ordRes);
      setCategories(catRes);
      setItems(itemRes);
      setReviews(revRes);

      if (permissions.can_manage_managers) {
        const mgrRes = await fetchRestaurantManagers(target.id);
        setManagers(mgrRes);
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to load manager workspace.');
    } finally {
      setLoadingData(false);
    }
  }, [isConfigured, isAuthorizedManager, permissions.can_manage_managers, showToast]);

  useEffect(() => {
    if (!authLoading && isAuthorizedManager) {
      void loadWorkspace();
    } else if (!authLoading) {
      setLoadingData(false);
    }
  }, [authLoading, isAuthorizedManager, loadWorkspace]);

  // Realtime order updates
  useEffect(() => {
    if (!restaurant?.id) return;
    return subscribeToRestaurantOrders(restaurant.id, () => {
      void fetchRestaurantOrders(restaurant.id)
        .then((fresh) => setOrders(fresh))
        .catch(() => {});
    });
  }, [restaurant?.id]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => (statusFilter === 'all' ? true : o.status === statusFilter));
  }, [orders, statusFilter]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0] ?? null,
    [orders, selectedOrderId, filteredOrders]
  );

  useEffect(() => {
    if (selectedOrder) setNoteDraft(selectedOrder.internal_notes || '');
  }, [selectedOrder]);

  const filteredItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)
    );
  }, [items, menuSearch]);

  const handleStatusUpdate = async (order: Order, nextStatus: OrderStatus) => {
    if (!permissions.can_manage_orders || !permissions.can_update_order_status) {
      showToast('err', 'Order status updates are disabled for your manager account.');
      return;
    }
    if (nextStatus === 'completed' && !permissions.can_complete_orders) {
      showToast('err', 'Completing orders requires Owner permission (can_complete_orders).');
      return;
    }
    setUpdatingOrder(true);
    try {
      await updateOrderWorkflow({
        orderId: order.id,
        trackingToken: order.tracking_token,
        newStatus: nextStatus,
        internalNotes: noteDraft,
      });
      const fresh = await fetchRestaurantOrders(order.restaurant_id);
      setOrders(fresh);
      showToast('ok', `Order ${order.order_code} updated to ${ORDER_STATUS_META[nextStatus].label}.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setUpdatingOrder(false);
    }
  };

  const handleSaveNote = async (order: Order) => {
    if (!permissions.can_manage_orders) {
      showToast('err', 'Order management permission is disabled for your account.');
      return;
    }
    setUpdatingOrder(true);
    try {
      await updateOrderWorkflow({
        orderId: order.id,
        trackingToken: order.tracking_token,
        internalNotes: noteDraft,
      });
      const fresh = await fetchRestaurantOrders(order.restaurant_id);
      setOrders(fresh);
      showToast('ok', 'Kitchen note saved.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setUpdatingOrder(false);
    }
  };

  const handleToggleAvailable = async (item: MenuItem) => {
    try {
      const updated = await managerUpdateMenuItem({
        itemId: item.id,
        isAvailable: !item.is_available,
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to toggle item availability.');
    }
  };

  const startEditItem = (item: MenuItem) => {
    setEditingItemId(item.id);
    setEditName(item.name);
    setEditDesc(item.description);
    setEditPrice(String(item.price));
  };

  const handleSaveItemEdit = async (item: MenuItem) => {
    try {
      const updated = await managerUpdateMenuItem({
        itemId: item.id,
        name: permissions.can_edit_items ? editName.trim() : undefined,
        description: permissions.can_edit_items ? editDesc.trim() : undefined,
        price: permissions.can_edit_prices ? Number(editPrice) : undefined,
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setEditingItemId(null);
      showToast('ok', `"${updated.name}" updated.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update item.');
    }
  };

  const handleAddPeerManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant || !permissions.can_manage_managers) return;
    const validation = validateManagerCreationInput({
      fullName: newMgrName,
      username: newMgrUsername,
      password: newMgrPassword,
      confirmPassword: newMgrConfirmPassword,
    });
    if (!validation.ok) {
      showToast('err', validation.error);
      return;
    }
    try {
      await createCafeDurgaManager({
        fullName: newMgrName,
        username: validation.username,
        password: newMgrPassword,
        confirmPassword: newMgrConfirmPassword,
        phone: newMgrPhone,
        permissions: { ...DEFAULT_MANAGER_PERMISSIONS },
      });
      const fresh = await fetchRestaurantManagers(restaurant.id);
      setManagers(fresh);
      setNewMgrName('');
      setNewMgrUsername('');
      setNewMgrPassword('');
      setNewMgrConfirmPassword('');
      setNewMgrPhone('');
      showToast('ok', `Team manager @${validation.username} added.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to add manager.');
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-stone-600">
        Loading Manager Dashboard…
      </div>
    );
  }

  if (!isConfigured || schemaNeedsMigration) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-6 max-w-2xl mx-auto">
        <SetupBanner reason={!isConfigured ? 'missing-env' : 'missing-schema'} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">Manager Sign-In Required</h1>
        <p className="text-sm text-stone-600 max-w-md">
          Sign in with your {CAFE_DURGA_DISPLAY_NAME} manager username and password.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/manager_login')}
          className="px-5 py-2.5 rounded-xl bg-[#15803D] text-white text-sm font-semibold"
        >
          Go to Manager Login
        </button>
      </div>
    );
  }

  if (profile.role !== 'manager') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">Manager Portal Only</h1>
        <p className="text-sm text-stone-600 max-w-md">
          You are signed in with the <strong>{profile.role}</strong> role. Please open your own
          dashboard instead.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(dashboardRouteForRole(profile.role))}
            className="px-5 py-2.5 rounded-xl bg-[#2E1638] text-white text-sm font-semibold"
          >
            Open My Dashboard
          </button>
          <button
            type="button"
            onClick={() => {
              void signOut().then(() => onNavigate('/manager_login'));
            }}
            className="px-5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm font-semibold"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthorizedManager) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">Manager Access Inactive</h1>
        <p className="text-sm text-stone-600 max-w-md">
          Your manager access for {CAFE_DURGA_DISPLAY_NAME} is currently inactive or revoked. Please
          contact the Café Durga Owner.
        </p>
        <button
          type="button"
          onClick={() => {
            void signOut().then(() => onNavigate('/manager_login'));
          }}
          className="px-5 py-2.5 rounded-xl bg-[#2E1638] text-white text-sm font-semibold"
        >
          Return to Manager Login
        </button>
      </div>
    );
  }

  const pendingCount = orders.filter((o) => o.status === 'pending').length;

  const navItems: Array<{
    id: ManagerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'orders', label: 'Live Orders', icon: ClipboardList, visible: true },
    { id: 'menu', label: 'Menu Availability', icon: UtensilsCrossed, visible: true },
    { id: 'reviews', label: 'Customer Reviews', icon: Star, visible: true },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: BarChart3,
      visible: permissions.can_view_analytics,
    },
    { id: 'team', label: 'Team Managers', icon: Users, visible: permissions.can_manage_managers },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#2E1638] text-purple-100 shrink-0 flex flex-col">
        <div className="p-5 border-b border-white/10 space-y-2">
          <BrandMark
            logoUrl={restaurant?.logo_url}
            name={restaurant?.name || 'Café Durga'}
            darkSurface
          />
          <p className="text-xs text-purple-200/80">
            Manager Desk · {restaurant?.branch_name || 'Hinjawadi Branch'}
          </p>
        </div>

        <nav className="p-3 flex-1 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems
            .filter((n) => n.visible)
            .map((item) => {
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
                  {item.id === 'orders' && pendingCount > 0 && (
                    <span className="ml-auto text-xs font-bold bg-[#FACC15] text-[#2E1638] px-1.5 py-0.5 rounded tabular-nums">
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3 text-xs">
          <div className="text-purple-200/80 font-mono truncate">
            {profile.username ? `@${profile.username}` : profile.full_name}
          </div>
          <div className="space-y-1">
            <p className="text-purple-200/70 flex items-center gap-1.5 font-semibold">
              <Shield className="w-3.5 h-3.5 text-[#FACC15]" />
              Active Permissions
            </p>
            <ul className="text-[11px] text-purple-100/80 space-y-0.5">
              {permissions.can_manage_orders && <li>• View &amp; Manage Orders</li>}
              {permissions.can_update_order_status && <li>• Update Kitchen Status</li>}
              <li>• Menu Stock Toggle</li>
              {permissions.can_complete_orders && <li>• Complete Orders</li>}
              {permissions.can_edit_items && <li>• Edit Dish Details</li>}
              {permissions.can_edit_prices && <li>• Edit Dish Prices</li>}
              {permissions.can_view_analytics && <li>• View Analytics</li>}
              {permissions.can_manage_managers && <li>• Manage Team</li>}
            </ul>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/menu')}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Menu
            </button>
            <button
              type="button"
              onClick={() => {
                void signOut().then(() => onNavigate('/manager_login'));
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
            className={`p-3.5 rounded-xl border text-sm font-medium ${
              toast.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {toast.text}
          </div>
        )}

        {loadingData ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading live branch data…
          </div>
        ) : !restaurant ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
            <h1 className="font-display text-2xl font-bold text-[#2E1638]">
              No Active Restaurant Assignment
            </h1>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Your account ({profile.email}) is not currently assigned as an active manager for Café
              Durga. Please ask the Restaurant Owner to enable your assignment.
            </p>
          </div>
        ) : (
          <>
            {/* LIVE ORDERS TAB */}
            {tab === 'orders' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Live Kitchen Orders
                    </h1>
                    <p className="text-sm text-stone-600">
                      Incoming table orders update automatically in real time.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm"
                    >
                      <option value="all">All Statuses</option>
                      {(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {ORDER_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void loadWorkspace()}
                      className="p-2 rounded-lg border border-stone-300 bg-white hover:bg-stone-50"
                      aria-label="Refresh orders"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <div className="xl:col-span-5 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
                    {filteredOrders.length === 0 ? (
                      <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-500">
                        No orders in this status.
                      </div>
                    ) : (
                      filteredOrders.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setSelectedOrderId(o.id)}
                          className={`w-full text-left p-4 rounded-xl border transition-colors ${
                            selectedOrder?.id === o.id
                              ? 'bg-white border-[#2E1638] ring-1 ring-[#2E1638]'
                              : 'bg-white border-stone-200 hover:border-stone-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-sm font-bold text-[#2E1638]">
                              {o.order_code}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                ORDER_STATUS_META[o.status].tone
                              }`}
                            >
                              {ORDER_STATUS_META[o.status].label}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-stone-800 mt-1">
                            {o.table_name_snapshot} · {o.customer_name}
                          </p>
                          <div className="flex justify-between mt-2 text-xs text-stone-500">
                            <span className="tabular-nums">{formatDateTimeIN(o.created_at)}</span>
                            <span className="font-semibold text-stone-900 tabular-nums">
                              {formatINR(o.total_amount)}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="xl:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
                    {!selectedOrder ? (
                      <p className="text-sm text-stone-500 py-10 text-center">
                        Select an order to process.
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
                            <p className="text-xs text-stone-600 tabular-nums">
                              {selectedOrder.customer_phone || 'No mobile'} ·{' '}
                              {formatDateTimeIN(selectedOrder.created_at)}
                            </p>
                          </div>
                          <span
                            className={`px-3 py-1 rounded-md text-xs font-semibold border ${
                              ORDER_STATUS_META[selectedOrder.status].tone
                            }`}
                          >
                            {ORDER_STATUS_META[selectedOrder.status].label}
                          </span>
                        </div>

                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                            Kitchen Workflow Actions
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
                            ).map((st) => {
                              const locked =
                                !permissions.can_manage_orders ||
                                !permissions.can_update_order_status ||
                                (st === 'completed' && !permissions.can_complete_orders);
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={updatingOrder || selectedOrder.status === st || locked}
                                  onClick={() => void handleStatusUpdate(selectedOrder, st)}
                                  title={
                                    locked
                                      ? 'Owner permission required for this order action'
                                      : undefined
                                  }
                                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                                    selectedOrder.status === st
                                      ? 'bg-[#2E1638] text-white border-[#2E1638]'
                                      : locked
                                        ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed'
                                        : st === 'rejected' || st === 'cancelled'
                                          ? 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                                          : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-50'
                                  }`}
                                >
                                  {locked && <Lock className="w-3 h-3" />}
                                  {ORDER_STATUS_META[st].label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="divide-y divide-stone-100 border-t border-b border-stone-100 py-2">
                          {(selectedOrder.order_items ?? []).map((it) => (
                            <div
                              key={it.id}
                              className="py-2 flex items-center justify-between text-sm"
                            >
                              <span>
                                <strong className="tabular-nums">{it.quantity}×</strong>{' '}
                                {it.item_name_snapshot}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {formatINR(it.line_total)}
                              </span>
                            </div>
                          ))}
                          <div className="pt-3 flex items-center justify-between font-bold">
                            <span>Grand Total</span>
                            <span className="font-display text-xl text-[#2E1638] tabular-nums">
                              {formatINR(selectedOrder.total_amount)}
                            </span>
                          </div>
                        </div>

                        {selectedOrder.special_instructions && (
                          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950">
                            <strong>Special Instructions:</strong>{' '}
                            {selectedOrder.special_instructions}
                          </div>
                        )}

                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Internal staff note…"
                            className="flex-1 px-3 py-2 rounded-lg border border-stone-300 text-sm"
                          />
                          <button
                            type="button"
                            disabled={updatingOrder}
                            onClick={() => void handleSaveNote(selectedOrder)}
                            className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-xs font-semibold"
                          >
                            Save Note
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* MENU AVAILABILITY TAB */}
            {tab === 'menu' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                      Menu Stock &amp; Permitted Edits
                    </h1>
                    <p className="text-sm text-stone-600">
                      Toggle dish availability immediately. Name or price edits are enabled only
                      when granted by the Owner.
                    </p>
                  </div>
                  <input
                    type="text"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Search dishes…"
                    className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm w-60"
                  />
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
                  {filteredItems.map((it) => {
                    const cat = categories.find((c) => c.id === it.category_id);
                    const isEditing = editingItemId === it.id;
                    const canEditAnything =
                      permissions.can_edit_items || permissions.can_edit_prices;
                    return (
                      <div key={it.id} className="p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <VegBadge type={it.food_type} />
                              <span className="font-semibold text-stone-900">{it.name}</span>
                            </div>
                            <p className="text-xs text-stone-500">
                              {cat?.name ?? 'Menu'} {it.description ? `· ${it.description}` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-semibold text-[#2E1638] tabular-nums w-16 text-right">
                              {formatINR(it.price)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleToggleAvailable(it)}
                              className={`px-3 py-1 rounded-md text-xs font-semibold border ${
                                it.is_available
                                  ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                                  : 'bg-stone-100 text-stone-500 border-stone-200'
                              }`}
                            >
                              {it.is_available ? 'Available' : 'Out of Stock'}
                            </button>
                            {canEditAnything && !isEditing && (
                              <button
                                type="button"
                                onClick={() => startEditItem(it)}
                                className="px-3 py-1 rounded-md border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                            <div className="md:col-span-2">
                              <label className="block text-xs font-medium text-stone-600 mb-1">
                                Name {!permissions.can_edit_items && '(Locked by Owner)'}
                              </label>
                              <input
                                type="text"
                                disabled={!permissions.can_edit_items}
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm disabled:bg-stone-100"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-stone-600 mb-1">
                                Price (₹) {!permissions.can_edit_prices && '(Locked by Owner)'}
                              </label>
                              <input
                                type="number"
                                min={0}
                                disabled={!permissions.can_edit_prices}
                                value={editPrice}
                                onChange={(e) => setEditPrice(e.target.value)}
                                className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm tabular-nums disabled:bg-stone-100"
                              />
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleSaveItemEdit(it)}
                                className="flex-1 px-3 py-1.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                            {permissions.can_edit_items && (
                              <div className="md:col-span-4">
                                <label className="block text-xs font-medium text-stone-600 mb-1">
                                  Description
                                </label>
                                <input
                                  type="text"
                                  value={editDesc}
                                  onChange={(e) => setEditDesc(e.target.value)}
                                  className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* REVIEWS TAB (Read-Only for Manager) */}
            {tab === 'reviews' && (
              <div className="space-y-5">
                <div>
                  <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                    Customer Reviews
                  </h1>
                  <p className="text-sm text-stone-600">
                    Read-only view of guest feedback. Publishing approval is handled by the
                    Restaurant Owner.
                  </p>
                </div>

                {reviews.length === 0 ? (
                  <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
                    No guest reviews recorded yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {reviews.map((r) => (
                      <div
                        key={r.id}
                        className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-4 h-4 ${
                                  s <= r.rating
                                    ? 'fill-[#EAB308] text-[#EAB308]'
                                    : 'text-stone-200'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="text-xs text-stone-500 tabular-nums">
                            {formatDateTimeIN(r.created_at)}
                          </span>
                        </div>
                        {r.comment && <p className="text-sm text-stone-700">{r.comment}</p>}
                        <p className="text-xs font-semibold text-[#2E1638]">
                          — {r.customer_name} {r.is_published ? '(Published)' : '(Pending)'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ANALYTICS TAB (Permission-Gated) */}
            {tab === 'analytics' && permissions.can_view_analytics && (
              <div className="space-y-5">
                <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                  Branch Order Analytics
                </h1>
                <AnalyticsPanel orders={orders} />
              </div>
            )}

            {/* TEAM TAB (Permission-Gated) */}
            {tab === 'team' && permissions.can_manage_managers && (
              <div className="space-y-6">
                <h1 className="font-display text-3xl font-bold text-[#2E1638]">Team Managers</h1>
                <form
                  onSubmit={handleAddPeerManager}
                  className="bg-white border border-stone-200 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newMgrName}
                      onChange={(e) => setNewMgrName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Unique Username *
                    </label>
                    <input
                      type="text"
                      required
                      autoCapitalize="none"
                      value={newMgrUsername}
                      onChange={(e) => setNewMgrUsername(e.target.value)}
                      placeholder="e.g., rohan.desk"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newMgrPassword}
                      onChange={(e) => setNewMgrPassword(e.target.value)}
                      placeholder="Min. 8 chars"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Confirm Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newMgrConfirmPassword}
                      onChange={(e) => setNewMgrConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={newMgrPhone}
                      onChange={(e) => setNewMgrPhone(e.target.value)}
                      placeholder="Phone"
                      className="flex-1 px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#15803D] text-white text-xs font-semibold shrink-0"
                    >
                      Add
                    </button>
                  </div>
                </form>

                <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
                  {managers
                    .filter((m) => m.member_role === 'manager')
                    .map((m) => (
                      <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-sm text-stone-900">
                            {m.display_name || m.profile?.full_name}
                          </p>
                          <p className="text-xs text-stone-500 font-mono">
                            {m.profile?.username ? `@${m.profile.username}` : m.profile?.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={m.user_id === profile.id}
                          onClick={() =>
                            void toggleCafeDurgaManagerStatus({
                              memberId: m.id,
                              isActive: !m.is_active,
                            })
                              .then((updated) =>
                                setManagers((prev) =>
                                  prev.map((row) => (row.id === updated.id ? updated : row))
                                )
                              )
                              .catch((err) =>
                                showToast(
                                  'err',
                                  err instanceof Error ? err.message : 'Unable to update status.'
                                )
                              )
                          }
                          className={`px-3 py-1 rounded-lg text-xs font-semibold border disabled:opacity-50 ${
                            m.is_active
                              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                              : 'bg-stone-100 border-stone-200 text-stone-500'
                          }`}
                        >
                          {m.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
