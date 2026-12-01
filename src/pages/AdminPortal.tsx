import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  ExternalLink,
  FileText,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Star,
  Store,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  adminManageSubscription,
  adminModerateReview,
  adminSetOwnerStatus,
  adminSetRestaurantActive,
  fetchAdminPortalBundle,
} from '../lib/dataService.ts';
import { SetupBanner } from '../components/SetupBanner.tsx';
import {
  daysUntil,
  formatDateShort,
  formatDateTime,
  formatINR,
  isSubscriptionEffectiveActive,
  type AccountStatus,
  type AdminAuditLog,
  type ContactInquiry,
  type Order,
  type Profile,
  type Restaurant,
  type Review,
  type Subscription,
  type SubscriptionHistory,
} from '../types.ts';

interface AdminPortalProps {
  onNavigate: (to: string) => void;
}

type AdminTab =
  | 'overview'
  | 'owners'
  | 'restaurants'
  | 'subscriptions'
  | 'orders'
  | 'reviews'
  | 'audit';

const ADMIN_TABS: Array<{
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'owners', label: 'Owners', icon: Users },
  { id: 'restaurants', label: 'Restaurants', icon: Store },
  { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
  { id: 'orders', label: 'Platform Orders', icon: ShoppingBag },
  { id: 'reviews', label: 'Reviews', icon: Star },
  { id: 'audit', label: 'Audit Logs', icon: FileText },
];

export const AdminPortal: React.FC<AdminPortalProps> = ({ onNavigate }) => {
  const { user, profile, isConfigured, signOut } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [owners, setOwners] = useState<Profile[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [subHistory, setSubHistory] = useState<SubscriptionHistory[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [inquiries, setInquiries] = useState<ContactInquiry[]>([]);

  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 4500);
  }, []);

  const isSuperAdmin = profile?.role === 'super_admin' && profile?.account_status === 'active';

  const loadAll = useCallback(async () => {
    if (!isConfigured || !isSuperAdmin) return;
    setLoading(true);
    try {
      const bundle = await fetchAdminPortalBundle();
      setOwners(bundle.owners);
      setRestaurants(bundle.restaurants);
      setOrders(bundle.orders);
      setSubscriptions(bundle.subscriptions);
      setSubHistory(bundle.subscriptionHistory);
      setReviews(bundle.reviews);
      setAuditLogs(bundle.auditLogs);
      setInquiries(bundle.inquiries);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [isConfigured, isSuperAdmin, showNotice]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const query = search.trim().toLowerCase();

  const filteredOwners = useMemo(
    () =>
      owners.filter((o) =>
        !query
          ? true
          : `${o.full_name} ${o.email} ${o.phone} ${o.role}`.toLowerCase().includes(query)
      ),
    [owners, query]
  );

  const filteredRestaurants = useMemo(
    () =>
      restaurants.filter((r) =>
        !query
          ? true
          : `${r.name} ${r.slug} ${r.city} ${r.owner?.email ?? ''}`.toLowerCase().includes(query)
      ),
    [restaurants, query]
  );

  const filteredSubscriptions = useMemo(
    () =>
      subscriptions.filter((s) =>
        !query
          ? true
          : `${s.restaurant?.name ?? ''} ${s.owner?.email ?? ''} ${s.status}`
              .toLowerCase()
              .includes(query)
      ),
    [subscriptions, query]
  );

  const filteredOrders = useMemo(
    () =>
      orders.filter((o) =>
        !query
          ? true
          : `${o.order_code} ${o.customer_name} ${o.restaurant?.name ?? ''} ${o.status}`
              .toLowerCase()
              .includes(query)
      ),
    [orders, query]
  );

  const filteredReviews = useMemo(
    () =>
      reviews.filter((r) =>
        !query
          ? true
          : `${r.customer_name} ${r.comment} ${r.restaurant?.name ?? ''}`
              .toLowerCase()
              .includes(query)
      ),
    [reviews, query]
  );

  // Strict RBAC guard (no hardcoded email check!)
  if (isConfigured && user && !isSuperAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-red-700 flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <h1 className="font-heading text-xl font-bold text-slate-950">Super Admin Access Only</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Your account ({profile?.email || user.email}) is registered as{' '}
            <strong>{profile?.role || 'restaurant_owner'}</strong>. Access to the Intrahelp
            platform admin portal requires the <code className="font-mono">super_admin</code> role
            in Supabase.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg"
            >
              Go to Owner Dashboard
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                onNavigate('/admin-login');
              }}
              className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeRestaurantsCount = restaurants.filter((r) => r.is_active).length;
  const activeSubsCount = subscriptions.filter((s) => isSubscriptionEffectiveActive(s)).length;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-slate-950 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center">
              <Shield className="w-4 h-4 text-white" />
            </div>
            <div>
              <p className="font-heading font-bold leading-none">Intrahelp Super Admin</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {profile?.email || 'Platform Control'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                onNavigate('/');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {!isConfigured && <SetupBanner />}

        {notice && (
          <div
            className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Tabs + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {ADMIN_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                  tab === t.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'overview' && (
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search records..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Restaurant Owners',
                  value: String(owners.filter((o) => o.role === 'restaurant_owner').length),
                  sub: `${owners.filter((o) => o.account_status === 'active').length} active accounts`,
                },
                {
                  label: 'Total Restaurants',
                  value: String(restaurants.length),
                  sub: `${activeRestaurantsCount} active · ${restaurants.length - activeRestaurantsCount} paused`,
                },
                {
                  label: 'Active Subscriptions',
                  value: String(activeSubsCount),
                  sub: `${formatINR(activeSubsCount * 5000)} / mo MRR`,
                },
                {
                  label: 'Platform Orders',
                  value: String(orders.length),
                  sub: `${reviews.length} customer reviews`,
                },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                  <p className="font-heading text-2xl font-bold text-slate-950 tabular-nums mt-1">
                    {kpi.value}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums mt-1">{kpi.sub}</p>
                </div>
              ))}
            </div>

            {inquiries.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="font-heading text-sm font-bold text-slate-950">
                    Recent Landing Page Inquiries ({inquiries.length})
                  </h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {inquiries.slice(0, 8).map((inq) => (
                    <div
                      key={inq.id}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {inq.name} · {inq.phone}
                        </p>
                        <p className="text-slate-600">
                          {inq.restaurant_name || 'Restaurant'}
                          {inq.city ? ` (${inq.city})` : ''}
                          {inq.message ? ` — ${inq.message}` : ''}
                        </p>
                      </div>
                      <span className="text-slate-400 tabular-nums">
                        {formatDateTime(inq.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* OWNERS */}
        {tab === 'owners' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3">Owner</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Joined</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOwners.map((owner) => (
                    <tr key={owner.id}>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-950">{owner.full_name || '—'}</p>
                        <p className="text-slate-500">
                          {owner.email}
                          {owner.phone ? ` · ${owner.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">{owner.role}</td>
                      <td className="px-5 py-3.5 capitalize font-semibold text-slate-800">
                        {owner.account_status}
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 tabular-nums">
                        {formatDateShort(owner.created_at)}
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        {owner.id !== user?.id &&
                          (['active', 'inactive', 'suspended'] as AccountStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={owner.account_status === st}
                              onClick={async () => {
                                try {
                                  await adminSetOwnerStatus(owner.id, st);
                                  await loadAll();
                                  showNotice('success', `Updated ${owner.email} to ${st}.`);
                                } catch (err) {
                                  showNotice(
                                    'error',
                                    err instanceof Error ? err.message : 'Action failed.'
                                  );
                                }
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold capitalize rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                            >
                              {st}
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* RESTAURANTS */}
        {tab === 'restaurants' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3">Restaurant</th>
                    <th className="px-5 py-3">Owner</th>
                    <th className="px-5 py-3">WhatsApp</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRestaurants.map((rest) => (
                    <tr key={rest.id}>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-950">{rest.name}</p>
                        <p className="font-mono text-slate-500">
                          /menu/{rest.slug}
                          {rest.city ? ` · ${rest.city}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">{rest.owner?.email || '—'}</td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">
                        {rest.whatsapp_number}
                      </td>
                      <td className="px-5 py-3.5 font-semibold">
                        <span className={rest.is_active ? 'text-emerald-700' : 'text-amber-700'}>
                          {rest.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/menu/${rest.slug}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 rounded"
                        >
                          Menu
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSetRestaurantActive(rest.id, !rest.is_active);
                              await loadAll();
                              showNotice(
                                'success',
                                `${rest.name} marked ${!rest.is_active ? 'active' : 'inactive'}.`
                              );
                            } catch (err) {
                              showNotice(
                                'error',
                                err instanceof Error ? err.message : 'Failed to update restaurant.'
                              );
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded"
                        >
                          {rest.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBSCRIPTIONS */}
        {tab === 'subscriptions' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-5 py-3">Restaurant</th>
                      <th className="px-5 py-3">Plan</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Expiry</th>
                      <th className="px-5 py-3 text-right">Super Admin Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSubscriptions.map((sub) => {
                      const active = isSubscriptionEffectiveActive(sub);
                      return (
                        <tr key={sub.id}>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-950">
                              {sub.restaurant?.name || sub.restaurant_id}
                            </p>
                            <p className="text-slate-500">{sub.owner?.email}</p>
                          </td>
                          <td className="px-5 py-3.5 tabular-nums font-semibold">
                            {formatINR(sub.monthly_amount)}/mo
                          </td>
                          <td className="px-5 py-3.5 capitalize font-semibold">
                            <span className={active ? 'text-emerald-700' : 'text-amber-700'}>
                              {sub.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 tabular-nums text-slate-600">
                            {formatDateShort(sub.expiry_date)} ({Math.max(0, daysUntil(sub.expiry_date))}d)
                          </td>
                          <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                            {(
                              [
                                { action: 'activate', label: 'Activate 30d' },
                                { action: 'extend', label: 'Extend +30d' },
                                { action: 'expire', label: 'Expire' },
                                { action: 'suspend', label: 'Suspend' },
                              ] as const
                            ).map((btn) => (
                              <button
                                key={btn.action}
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminManageSubscription({
                                      subscriptionId: sub.id,
                                      action: btn.action,
                                      days: 30,
                                      notes: `Super Admin ${btn.label}`,
                                    });
                                    await loadAll();
                                    showNotice(
                                      'success',
                                      `Subscription updated (${btn.label}) for ${sub.restaurant?.name}.`
                                    );
                                  } catch (err) {
                                    showNotice(
                                      'error',
                                      err instanceof Error
                                        ? err.message
                                        : 'Subscription update failed.'
                                    );
                                  }
                                }}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded ${
                                  btn.action === 'activate' || btn.action === 'extend'
                                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                {btn.label}
                              </button>
                            ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-heading text-sm font-bold text-slate-950">
                  Subscription Renewal Audit History
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Restaurant</th>
                      <th className="px-5 py-3">Action</th>
                      <th className="px-5 py-3">New Expiry</th>
                      <th className="px-5 py-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {subHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="px-5 py-3 tabular-nums text-slate-500">
                          {formatDateTime(h.created_at)}
                        </td>
                        <td className="px-5 py-3 font-semibold text-slate-900">
                          {h.restaurant?.name || h.restaurant_id}
                        </td>
                        <td className="px-5 py-3 capitalize font-semibold">
                          {h.action.replace('_', ' ')}
                          {h.is_demo && (
                            <span className="ml-1 text-[10px] font-bold text-amber-800">
                              (DEMO)
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 tabular-nums">{formatDateShort(h.new_expiry_date)}</td>
                        <td className="px-5 py-3 text-slate-600">{h.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* PLATFORM ORDERS */}
        {tab === 'orders' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3">Order ID</th>
                    <th className="px-5 py-3">Restaurant</th>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Total</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-5 py-3 font-mono font-semibold text-slate-950">
                        #{o.order_code}
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-800">
                        {o.restaurant?.name || '—'}
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {o.customer_name} · {o.table_name_snapshot || 'Counter'}
                      </td>
                      <td className="px-5 py-3 font-bold tabular-nums">{formatINR(o.total_amount)}</td>
                      <td className="px-5 py-3 capitalize font-semibold">{o.status}</td>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">
                        {formatDateTime(o.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* REVIEWS MODERATION */}
        {tab === 'reviews' && (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {filteredReviews.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No reviews found.</p>
            ) : (
              filteredReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-950">
                      {rev.customer_name} ·{' '}
                      <span className="text-amber-500">{'★'.repeat(rev.rating)}</span> ·{' '}
                      <span className="text-slate-500 font-normal">
                        {rev.restaurant?.name || rev.restaurant_id}
                      </span>
                    </p>
                    {rev.comment && <p className="text-xs text-slate-700">{rev.comment}</p>}
                    <p className="text-[11px] text-slate-400">
                      {formatDateTime(rev.created_at)} ·{' '}
                      {rev.is_published ? 'Published' : 'Hidden'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await adminModerateReview(
                          rev.id,
                          !rev.is_published,
                          !rev.is_published ? 'Approved by Super Admin' : 'Hidden by Super Admin'
                        );
                        await loadAll();
                        showNotice(
                          'success',
                          `Review ${!rev.is_published ? 'published' : 'hidden'}.`
                        );
                      } catch (err) {
                        showNotice(
                          'error',
                          err instanceof Error ? err.message : 'Moderation failed.'
                        );
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                  >
                    {rev.is_published ? 'Hide Review' : 'Publish Review'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-5 py-3">Actor</th>
                    <th className="px-5 py-3">Action</th>
                    <th className="px-5 py-3">Target</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-5 py-3 text-slate-500 tabular-nums">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-5 py-3 font-medium text-slate-800">
                        {log.actor?.email || log.actor_id || 'System'}
                      </td>
                      <td className="px-5 py-3 font-mono font-semibold text-slate-900">
                        {log.action}
                      </td>
                      <td className="px-5 py-3 text-slate-600">{log.target_table}</td>
                      <td className="px-5 py-3 font-mono text-[11px] text-slate-500 max-w-md truncate">
                        {JSON.stringify(log.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
