import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ExternalLink,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { adminAssignOwner, fetchSuperAdminOverview } from '../lib/dataService.ts';
import {
  CAFE_DURGA_DISPLAY_NAME,
  CAFE_DURGA_SLUG,
  formatDateIN,
  formatDateTimeIN,
  type AdminAuditLog,
  type Profile,
  type Restaurant,
} from '../types.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface AdminPortalProps {
  onNavigate: (to: string) => void;
}

type AdminTab = 'branch' | 'accounts' | 'audit';

export const AdminPortal: React.FC<AdminPortalProps> = ({ onNavigate }) => {
  const { profile, loading: authLoading, isConfigured, schemaNeedsMigration, signOut } = useAuth();

  const [tab, setTab] = useState<AdminTab>('branch');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [ownerEmailDraft, setOwnerEmailDraft] = useState<string>('');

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
      const cafeDurga =
        data.restaurants.find((r) => r.slug === CAFE_DURGA_SLUG) ?? data.restaurants[0] ?? null;

      setProfiles(data.profiles);
      setRestaurant(cafeDurga);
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

  const handleAssignOwner = async (restaurantId: string) => {
    const email = ownerEmailDraft.trim();
    if (!email) {
      showToast('err', 'Enter the Supabase Auth email address for the Café Durga Owner.');
      return;
    }
    setBusyId(restaurantId);
    try {
      await adminAssignOwner(restaurantId, email);
      setOwnerEmailDraft('');
      await loadAll();
      showToast('ok', `Assigned ${email} as the Café Durga Owner.`);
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
          This control portal is restricted strictly to the Café Durga Super Admin account.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/admin_login')}
            className="px-5 py-2.5 rounded-xl bg-[#2E1638] text-white text-sm font-semibold"
          >
            Go to Super Admin Login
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

  const ownerProfile = restaurant ? profiles.find((p) => p.id === restaurant.owner_id) : undefined;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#2E1638] text-purple-100 shrink-0 flex flex-col">
        <div className="p-5 border-b border-white/10 space-y-2">
          <BrandMark name="Café Durga" darkSurface />
          <p className="text-xs text-purple-200/80">Super Admin · Hinjawadi Branch</p>
        </div>

        <nav className="p-3 flex-1 flex lg:flex-col gap-1 overflow-x-auto">
          {[
            { id: 'branch' as AdminTab, label: 'Branch & Owner', icon: Store },
            { id: 'accounts' as AdminTab, label: 'Staff Accounts', icon: Users },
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
                void signOut().then(() => onNavigate('/admin_login'));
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
              {CAFE_DURGA_DISPLAY_NAME} — Super Admin
            </h1>
            <p className="text-sm text-stone-600">
              Dedicated branch oversight, owner assignment, staff accounts, and system audit trail.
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
            Loading Café Durga administrative data…
          </div>
        ) : (
          <>
            {tab === 'branch' && (
              <div className="space-y-4">
                {!restaurant ? (
                  <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-sm text-stone-500">
                    Café Durga restaurant record was not found.
                  </div>
                ) : (
                  <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="font-display text-xl font-bold text-[#2E1638]">
                          {CAFE_DURGA_DISPLAY_NAME}
                        </h2>
                        <p className="text-xs text-stone-500 mt-1">
                          Phones: <span className="tabular-nums">{restaurant.contact_number}</span>
                          {restaurant.secondary_contact_number
                            ? `, ${restaurant.secondary_contact_number}`
                            : ''}{' '}
                          · Address: {restaurant.address}, {restaurant.city}
                        </p>
                        <p className="text-xs text-stone-700 mt-2">
                          Assigned Owner:{' '}
                          <strong>
                            {ownerProfile
                              ? `${ownerProfile.full_name || ownerProfile.email} (${ownerProfile.email})`
                              : 'Not assigned yet — create the Owner user in Supabase Auth and assign their email below'}
                          </strong>
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-md text-xs font-semibold uppercase border ${
                          restaurant.is_active
                            ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                            : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                      >
                        {restaurant.is_active ? 'Branch Active' : 'Branch Inactive'}
                      </span>
                    </div>

                    <div className="space-y-2 pt-3 border-t border-stone-100">
                      <p className="text-xs text-stone-600">
                        To assign or transfer ownership, first create the Owner user in{' '}
                        <strong>Supabase Dashboard → Authentication → Users</strong>, then enter
                        their email address below.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="email"
                          value={ownerEmailDraft}
                          onChange={(e) => setOwnerEmailDraft(e.target.value)}
                          placeholder="Existing Supabase Auth user email to assign as Owner…"
                          className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                        <button
                          type="button"
                          disabled={busyId === restaurant.id}
                          onClick={() => void handleAssignOwner(restaurant.id)}
                          className="px-4 py-2 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] disabled:bg-stone-300 text-white text-xs font-semibold"
                        >
                          Assign Café Durga Owner
                        </button>
                      </div>
                    </div>
                  </div>
                )}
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
                    <div
                      key={log.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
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
