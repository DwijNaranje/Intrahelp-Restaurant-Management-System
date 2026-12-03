import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  LogOut,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  UserMinus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  adminAssignOwner,
  adminRemoveOwner,
  adminToggleRestaurantActive,
  adminUpdateAccountStatus,
  fetchSuperAdminOverview,
} from '../lib/dataService.ts';
import { EMAIL_REGEX, isAuthorizedSuperAdmin } from '../lib/authRouting.ts';
import {
  CAFE_DURGA_DISPLAY_NAME,
  CAFE_DURGA_SLUG,
  formatDateIN,
  formatDateTimeIN,
  type AdminAuditLog,
  type Profile,
  type Restaurant,
  type RestaurantMember,
  type UserRole,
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
  const [memberships, setMemberships] = useState<RestaurantMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [ownerEmailDraft, setOwnerEmailDraft] = useState<string>('');
  const [confirmUnlinkOwner, setConfirmUnlinkOwner] = useState<boolean>(false);

  // Staff Accounts filter
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [accountSearch, setAccountSearch] = useState<string>('');

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const canAccess = isAuthorizedSuperAdmin(profile);

  const loadAll = useCallback(async () => {
    if (!isConfigured || !canAccess) {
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
      setMemberships(
        cafeDurga ? data.memberships.filter((m) => m.restaurant_id === cafeDurga.id) : data.memberships
      );
      setAuditLogs(data.auditLogs);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load Super Admin data.');
    } finally {
      setLoading(false);
    }
  }, [isConfigured, canAccess, showToast]);

  useEffect(() => {
    if (!authLoading && canAccess) {
      void loadAll();
    }
  }, [authLoading, canAccess, loadAll]);

  const handleAssignOwner = async (restaurantId: string) => {
    const email = ownerEmailDraft.trim().toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      showToast('err', 'Enter a valid Supabase Auth email address for the Café Durga Owner.');
      return;
    }
    setBusyId(restaurantId);
    try {
      await adminAssignOwner(restaurantId, email);
      setOwnerEmailDraft('');
      setConfirmUnlinkOwner(false);
      await loadAll();
      showToast('ok', `Assigned ${email} as the Café Durga Owner.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to assign owner.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnlinkOwner = async (restaurantId: string) => {
    setBusyId(`unlink:${restaurantId}`);
    try {
      await adminRemoveOwner(restaurantId);
      setConfirmUnlinkOwner(false);
      await loadAll();
      showToast('ok', 'Unlinked the current Café Durga Owner account.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to unlink owner.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleBranchActive = async (rest: Restaurant) => {
    setBusyId(`branch:${rest.id}`);
    try {
      const updated = await adminToggleRestaurantActive(rest.id, !rest.is_active);
      setRestaurant(updated);
      await loadAll();
      showToast(
        'ok',
        updated.is_active
          ? 'Café Durga branch is now active for public menu & ordering.'
          : 'Café Durga branch has been paused.'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update branch status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAccountStatusChange = async (
    target: Profile,
    nextStatus: 'active' | 'inactive' | 'suspended'
  ) => {
    setBusyId(`acct:${target.id}`);
    try {
      await adminUpdateAccountStatus(target.id, nextStatus);
      await loadAll();
      showToast(
        'ok',
        `${target.full_name || target.email} account status updated to ${nextStatus}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setBusyId(null);
    }
  };

  const membershipByUserId = useMemo(() => {
    const map = new Map<string, RestaurantMember>();
    for (const m of memberships) {
      map.set(m.user_id, m);
    }
    return map;
  }, [memberships]);

  const filteredProfiles = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    return profiles.filter((p) => {
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (p.full_name || '').toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, roleFilter, accountSearch]);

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

  if (!canAccess || !profile) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-[#2E1638]" />
        <h1 className="font-display text-2xl font-bold text-[#2E1638]">
          Super Admin Access Required
        </h1>
        <p className="text-sm text-stone-600 max-w-md">
          This control portal is restricted strictly to the active Café Durga Super Admin account.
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
  const activeManagerCount = memberships.filter(
    (m) => m.member_role === 'manager' && m.is_active
  ).length;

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
              onClick={() => onNavigate('/')}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Website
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
            className={`p-3.5 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 ${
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

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#2E1638]">
              {CAFE_DURGA_DISPLAY_NAME} — Super Admin
            </h1>
            <p className="text-sm text-stone-600">
              Dedicated branch oversight, owner assignment, staff account control, and system audit
              trail.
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

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <p className="text-xs text-stone-500">Branch Status</p>
            <p
              className={`font-display text-xl font-bold mt-1 ${
                restaurant?.is_active ? 'text-[#15803D]' : 'text-red-700'
              }`}
            >
              {restaurant?.is_active ? 'Active' : 'Paused'}
            </p>
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <p className="text-xs text-stone-500">Assigned Owner</p>
            <p className="font-display text-xl font-bold text-[#2E1638] mt-1 truncate">
              {ownerProfile ? ownerProfile.full_name || ownerProfile.email : 'Unassigned'}
            </p>
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <p className="text-xs text-stone-500">Active Managers</p>
            <p className="font-display text-xl font-bold text-[#2E1638] mt-1 tabular-nums">
              {activeManagerCount}
            </p>
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <p className="text-xs text-stone-500">Total Staff Accounts</p>
            <p className="font-display text-xl font-bold text-[#2E1638] mt-1 tabular-nums">
              {profiles.length}
            </p>
          </div>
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
                  <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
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
                        <div className="text-xs text-stone-700 mt-2 flex flex-wrap items-center gap-2">
                          <span>
                            Assigned Owner:{' '}
                            <strong>
                              {ownerProfile
                                ? `${ownerProfile.full_name || ownerProfile.email} (${ownerProfile.email})`
                                : 'Not assigned yet — create the Owner user in Supabase Auth and assign their email below'}
                            </strong>
                          </span>
                          {ownerProfile && (
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold capitalize border ${
                                ownerProfile.account_status === 'active'
                                  ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                  : 'bg-red-50 border-red-200 text-red-700'
                              }`}
                            >
                              {ownerProfile.account_status}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-3 py-1 rounded-md text-xs font-semibold uppercase border ${
                            restaurant.is_active
                              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                              : 'bg-red-50 border-red-200 text-red-700'
                          }`}
                        >
                          {restaurant.is_active ? 'Branch Active' : 'Branch Paused'}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === `branch:${restaurant.id}`}
                          onClick={() => void handleToggleBranchActive(restaurant)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-800 disabled:opacity-50"
                        >
                          <Power className="w-3.5 h-3.5" />
                          {restaurant.is_active ? 'Pause Branch' : 'Activate Branch'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-stone-100">
                      <p className="text-xs text-stone-600">
                        To assign or transfer ownership, first create the Owner user in{' '}
                        <strong>Supabase Dashboard → Authentication → Users</strong>, then enter
                        their email address below. Super Admin accounts stay strictly separate from
                        Owner accounts.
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
                          {ownerProfile ? 'Transfer Ownership' : 'Assign Café Durga Owner'}
                        </button>
                        {ownerProfile &&
                          (confirmUnlinkOwner ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === `unlink:${restaurant.id}`}
                                onClick={() => void handleUnlinkOwner(restaurant.id)}
                                className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                              >
                                Confirm Unlink
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmUnlinkOwner(false)}
                                className="px-2.5 py-2 rounded-lg border border-stone-300 text-xs font-medium"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmUnlinkOwner(true)}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                              Unlink Owner
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'accounts' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={accountSearch}
                      onChange={(e) => setAccountSearch(e.target.value)}
                      placeholder="Search by name, email, or phone…"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-stone-300 bg-white text-sm"
                    />
                  </div>
                  <div className="inline-flex rounded-lg border border-stone-200 bg-white overflow-hidden">
                    {(['all', 'super_admin', 'owner', 'manager'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRoleFilter(r)}
                        className={`px-3 py-1.5 text-xs font-semibold ${
                          roleFilter === r ? 'bg-[#2E1638] text-white' : 'text-stone-600'
                        }`}
                      >
                        {r === 'all' ? 'All Roles' : r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-stone-200 rounded-2xl overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                        <th className="p-4 font-medium">Staff Member</th>
                        <th className="p-4 font-medium">Role</th>
                        <th className="p-4 font-medium">Branch Assignment</th>
                        <th className="p-4 font-medium">Account Status</th>
                        <th className="p-4 font-medium">Created</th>
                        <th className="p-4 font-medium text-right">Access Control</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredProfiles.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-sm text-stone-500">
                            No accounts match your filter.
                          </td>
                        </tr>
                      ) : (
                        filteredProfiles.map((p) => {
                          const member = membershipByUserId.get(p.id);
                          const isPrimaryOwner = Boolean(restaurant && restaurant.owner_id === p.id);
                          const isSelfOrAdmin = p.id === profile.id || p.role === 'super_admin';
                          const rowBusy = busyId === `acct:${p.id}`;

                          return (
                            <tr key={p.id}>
                              <td className="p-4">
                                <p className="font-medium text-stone-900">{p.full_name || '—'}</p>
                                <p className="text-xs text-stone-500">{p.email}</p>
                                {p.phone && (
                                  <p className="text-[11px] text-stone-400 tabular-nums">
                                    {p.phone}
                                  </p>
                                )}
                              </td>
                              <td className="p-4 font-mono text-xs">{p.role}</td>
                              <td className="p-4 text-xs">
                                {p.role === 'super_admin' ? (
                                  <span className="text-stone-500">System Super Admin</span>
                                ) : isPrimaryOwner || (member?.member_role === 'owner' && member.is_active) ? (
                                  <span className="px-2 py-0.5 rounded bg-purple-50 border border-purple-200 text-[#2E1638] font-semibold">
                                    Café Durga Owner
                                  </span>
                                ) : member?.member_role === 'manager' ? (
                                  <span
                                    className={`px-2 py-0.5 rounded border font-semibold ${
                                      member.is_active
                                        ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                        : 'bg-stone-100 border-stone-200 text-stone-500'
                                    }`}
                                  >
                                    {member.is_active ? 'Active Manager' : 'Inactive Manager'}
                                  </span>
                                ) : (
                                  <span className="text-stone-400">Unassigned</span>
                                )}
                              </td>
                              <td className="p-4">
                                <span
                                  className={`px-2 py-0.5 rounded text-xs font-semibold capitalize border ${
                                    p.account_status === 'active'
                                      ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                      : p.account_status === 'suspended'
                                        ? 'bg-red-50 border-red-200 text-red-700'
                                        : 'bg-amber-50 border-amber-200 text-amber-800'
                                  }`}
                                >
                                  {p.account_status}
                                </span>
                              </td>
                              <td className="p-4 text-xs text-stone-500 tabular-nums">
                                {formatDateIN(p.created_at)}
                              </td>
                              <td className="p-4 text-right">
                                {isSelfOrAdmin ? (
                                  <span className="text-xs text-stone-400">Protected</span>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    {p.account_status !== 'active' ? (
                                      <button
                                        type="button"
                                        disabled={rowBusy}
                                        onClick={() => void handleAccountStatusChange(p, 'active')}
                                        className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold disabled:opacity-50"
                                      >
                                        Activate
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          disabled={rowBusy}
                                          onClick={() =>
                                            void handleAccountStatusChange(p, 'inactive')
                                          }
                                          className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-900 hover:bg-amber-50 text-xs font-semibold disabled:opacity-50"
                                        >
                                          Deactivate
                                        </button>
                                        <button
                                          type="button"
                                          disabled={rowBusy}
                                          onClick={() =>
                                            void handleAccountStatusChange(p, 'suspended')
                                          }
                                          className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-50"
                                        >
                                          Suspend
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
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
