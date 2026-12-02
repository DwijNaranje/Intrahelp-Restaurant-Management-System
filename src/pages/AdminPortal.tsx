import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CreditCard,
  ExternalLink,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  adminAssignOwner,
  adminManageSubscription,
  fetchSuperAdminOverview,
} from '../lib/dataService.ts';
import {
  formatDateIN,
  formatDateTimeIN,
  formatINR,
  isSubscriptionActive,
  type AdminAuditLog,
  type Profile,
  type Restaurant,
  type Subscription,
} from '../types.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface AdminPortalProps {
  onNavigate: (to: string) => void;
}

type AdminTab = 'subscriptions' | 'restaurants' | 'accounts' | 'audit';

export const AdminPortal: React.FC<AdminPortalProps> = ({ onNavigate }) => {
  const { profile, loading: authLoading, isConfigured, schemaNeedsMigration, signOut } = useAuth();

  const [tab, setTab] = useState<AdminTab>('subscriptions');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [subDays, setSubDays] = useState<number>(30);
  const [subNotes, setSubNotes] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ownerEmailByRest, setOwnerEmailByRest] = useState<Record<string, string>>({});

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadAll = useCallback(async () => {
    if (!isConfigured || profile?.role !== 'super_admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchSuperAdminOverview();
      setProfiles(data.profiles);
      setRestaurants(data.restaurants);
      setSubscriptions(data.subscriptions);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load Super Admin data.');
    } finally {
      setLoading(false);
    }
  }, [isConfigured, profile?.role, showToast]);

  useEffect(() => {
    if (!authLoading && profile?.role === 'super_admin') {
      void loadAll();
    }
  }, [authLoading, profile?.role, loadAll]);

  const handleSubscriptionAction = async (
    sub: Subscription,
    action: 'activate' | 'extend' | 'expire' | 'suspend'
  ) => {
    setBusyId(sub.id);
    try {
      await adminManageSubscription({
        subscriptionId: sub.id,
        action,
        days: subDays,
        notes: subNotes || `Manual Super Admin action: ${action}`,
      });
      await loadAll();
      showToast('ok', `Subscription updated (${action}).`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update subscription.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignOwner = async (restaurantId: string) => {
    const email = (ownerEmailByRest[restaurantId] ?? '').trim();
    if (!email) {
      showToast('err', 'Enter the registered owner email address.');
      return;
    }
    setBusyId(restaurantId);
    try {
      await adminAssignOwner(restaurantId, email);
      setOwnerEmailByRest((prev) => ({ ...prev, [restaurantId]: '' }));
      await loadAll();
      showToast('ok', `Assigned ${email} as Owner.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to assign owner.');
    } finally {
      setBusyId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-stone-600">
        Verifying Super Admin credentials…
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

  if (!profile || profile.role !== 'super_admin') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-[#2E1638]" />
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">
          Super Admin Access Required
        </h1>
        <p className="text-sm text-stone-600 max-w-md">
          This control panel is restricted strictly to the Intrahelp Super Admin account.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-5 py-2.5 rounded-xl bg-[#2E1638] text-white text-sm font-semibold"
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm font-semibold"
          >
            Back to Website
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#2E1638] text-purple-100 shrink-0 flex flex-col">
        <div className="p-5 border-b border-white/10 space-y-2">
          <BrandMark name="Intrahelp Admin" darkSurface />
          <p className="text-xs text-purple-200/80">Protected Super Admin Control</p>
        </div>

        <nav className="p-3 flex-1 flex lg:flex-col gap-1 overflow-x-auto">
          {[
            { id: 'subscriptions' as AdminTab, label: 'Subscriptions', icon: CreditCard },
            { id: 'restaurants' as AdminTab, label: 'Restaurants & Owners', icon: Store },
            { id: 'accounts' as AdminTab, label: 'User Accounts', icon: Users },
            { id: 'audit' as AdminTab, label: 'Audit Logs', icon: Activity },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-white/15 text-[#FACC15]'
                    : 'text-purple-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2 text-xs">
          <div className="truncate text-purple-200/80">{profile.email}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/owner')}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Owner View
            </button>
            <button
              type="button"
              onClick={() => {
                void signOut().then(() => onNavigate('/login'));
              }}
              aria-label="Sign out"
              className="p-2 rounded-lg bg-white/10 hover:bg-red-500/30 text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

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

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#2E1638]">
              Super Admin Control Center
            </h1>
            <p className="text-sm text-stone-600">
              Manual subscription activation, owner assignment, and full audit trail. Zero
              automatic trials or online payment collection.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-stone-300 bg-white text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading platform overview…
          </div>
        ) : (
          <>
            {tab === 'subscriptions' && (
              <div className="space-y-5">
                <div className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Duration (Days) for Activate / Extend
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={subDays}
                      onChange={(e) => setSubDays(Number(e.target.value) || 30)}
                      className="w-36 px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                  </div>
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Admin Audit Note
                    </label>
                    <input
                      type="text"
                      value={subNotes}
                      onChange={(e) => setSubNotes(e.target.value)}
                      placeholder="e.g., Activated for Café Durga Hinjawadi live pilot"
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  {subscriptions.map((sub) => {
                    const active = isSubscriptionActive(sub);
                    const rest = sub.restaurant;
                    return (
                      <div
                        key={sub.id}
                        className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h2 className="font-display text-xl font-bold text-[#2E1638]">
                              {rest?.name || 'Restaurant'}
                              {rest?.branch_name ? ` — ${rest.branch_name}` : ''}
                            </h2>
                            <p className="text-xs text-stone-500 font-mono">
                              Slug: {rest?.slug || '—'} · Plan: {sub.plan_name} (
                              {formatINR(sub.monthly_amount)}/mo)
                            </p>
                          </div>
                          <span
                            className={`px-3 py-1 rounded-md text-xs font-semibold uppercase border ${
                              active
                                ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {sub.status}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs text-stone-600">
                          <div>
                            Start: <strong className="tabular-nums">{formatDateIN(sub.start_date)}</strong>
                          </div>
                          <div>
                            Expiry: <strong className="tabular-nums">{formatDateIN(sub.expiry_date)}</strong>
                          </div>
                          <div>Notes: {sub.notes || '—'}</div>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100">
                          <button
                            type="button"
                            disabled={busyId === sub.id}
                            onClick={() => void handleSubscriptionAction(sub, 'activate')}
                            className="px-3.5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                          >
                            Activate ({subDays}d)
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sub.id}
                            onClick={() => void handleSubscriptionAction(sub, 'extend')}
                            className="px-3.5 py-2 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] text-white text-xs font-semibold"
                          >
                            Extend (+{subDays}d)
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sub.id}
                            onClick={() => void handleSubscriptionAction(sub, 'expire')}
                            className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
                          >
                            Mark Expired
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sub.id}
                            onClick={() => void handleSubscriptionAction(sub, 'suspend')}
                            className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold"
                          >
                            Suspend
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'restaurants' && (
              <div className="space-y-4">
                {restaurants.map((r) => {
                  const ownerProfile = profiles.find((p) => p.id === r.owner_id);
                  return (
                    <div
                      key={r.id}
                      className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="font-display text-xl font-bold text-[#2E1638]">
                            {r.name} — {r.branch_name}
                          </h2>
                          <p className="text-xs text-stone-500">
                            Slug: <span className="font-mono">{r.slug}</span> · Phones:{' '}
                            {r.contact_number}
                            {r.secondary_contact_number ? `, ${r.secondary_contact_number}` : ''}
                          </p>
                          <p className="text-xs text-stone-700 mt-1">
                            Current Owner:{' '}
                            <strong>
                              {ownerProfile
                                ? `${ownerProfile.full_name || ownerProfile.email} (${ownerProfile.email})`
                                : 'Unassigned'}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-stone-100">
                        <input
                          type="email"
                          value={ownerEmailByRest[r.id] ?? ''}
                          onChange={(e) =>
                            setOwnerEmailByRest((prev) => ({ ...prev, [r.id]: e.target.value }))
                          }
                          placeholder="Registered owner email to assign…"
                          className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleAssignOwner(r.id)}
                          className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-xs font-semibold"
                        >
                          Assign Restaurant Owner
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'accounts' && (
              <div className="bg-white border border-stone-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                      <th className="p-4 font-medium">Name</th>
                      <th className="p-4 font-medium">Email</th>
                      <th className="p-4 font-medium">Role</th>
                      <th className="p-4 font-medium">Status</th>
                      <th className="p-4 font-medium text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {profiles.map((p) => (
                      <tr key={p.id}>
                        <td className="p-4 font-medium text-stone-900">{p.full_name || '—'}</td>
                        <td className="p-4 text-stone-700">{p.email}</td>
                        <td className="p-4 font-mono text-xs">{p.role}</td>
                        <td className="p-4 capitalize text-xs">{p.account_status}</td>
                        <td className="p-4 text-right text-xs text-stone-500 tabular-nums">
                          {formatDateIN(p.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'audit' && (
              <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
                {auditLogs.length === 0 ? (
                  <p className="p-8 text-center text-sm text-stone-500">
                    No Super Admin audit entries recorded yet.
                  </p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-[#2E1638]">{log.action}</span>
                        <span className="text-stone-500 ml-2">on {log.target_table}</span>
                        <pre className="text-[11px] text-stone-600 mt-1 font-mono whitespace-pre-wrap">
                          {JSON.stringify(log.details)}
                        </pre>
                      </div>
                      <span className="text-stone-500 tabular-nums">
                        {formatDateTimeIN(log.created_at)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
