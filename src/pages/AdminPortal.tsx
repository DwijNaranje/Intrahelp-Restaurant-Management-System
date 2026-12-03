import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  LogOut,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  adminAssignManager,
  adminAssignOwner,
  adminRemoveOwner,
  adminRevokeManagerAssignment,
  adminToggleRestaurantActive,
  adminUpdateAccountStatus,
  adminUpdateManagerAssignment,
  fetchSuperAdminOverview,
} from '../lib/dataService.ts';
import { EMAIL_REGEX, isAuthorizedSuperAdmin } from '../lib/authRouting.ts';
import {
  CAFE_DURGA_DISPLAY_NAME,
  CAFE_DURGA_SLUG,
  DEFAULT_MANAGER_PERMISSIONS,
  formatDateIN,
  formatDateTimeIN,
  type AdminAuditLog,
  type ManagerPermissions,
  type Profile,
  type Restaurant,
  type RestaurantMember,
} from '../types.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface AdminPortalProps {
  onNavigate: (to: string) => void;
}

type AdminTab = 'staff' | 'branch' | 'audit';

// Operational manager permissions configurable strictly by Super Admin
// (can_manage_managers is always FALSE; only Super Admin manages staff).
const MANAGER_PERMISSION_OPTIONS: Array<{
  key: Exclude<keyof ManagerPermissions, 'can_manage_managers'>;
  label: string;
  desc: string;
}> = [
  {
    key: 'can_manage_orders',
    label: 'View & Manage Orders',
    desc: 'View live incoming orders and kitchen notes',
  },
  {
    key: 'can_update_order_status',
    label: 'Update Order Status',
    desc: 'Accept, prepare, mark ready, or reject orders',
  },
  {
    key: 'can_complete_orders',
    label: 'Complete Orders',
    desc: 'Mark orders as Completed',
  },
  {
    key: 'can_edit_items',
    label: 'Edit Menu Items',
    desc: 'Update dish names and descriptions',
  },
  {
    key: 'can_edit_prices',
    label: 'Edit Menu Prices',
    desc: 'Modify menu item prices (₹)',
  },
  {
    key: 'can_view_analytics',
    label: 'View Analytics',
    desc: 'Access order trends & top dishes',
  },
];

interface AssignedHotelStaffRow {
  key: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  role: 'owner' | 'manager';
  assignedRestaurant: string;
  assignmentActive: boolean;
  accountStatus: Profile['account_status'];
  profile: Profile;
  member: RestaurantMember | null;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ onNavigate }) => {
  const { profile, loading: authLoading, isConfigured, schemaNeedsMigration, signOut } = useAuth();

  const [tab, setTab] = useState<AdminTab>('staff');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [memberships, setMemberships] = useState<RestaurantMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);

  // Owner assignment state (Super Admin ONLY)
  const [ownerEmailDraft, setOwnerEmailDraft] = useState<string>('');
  const [confirmUnlinkOwner, setConfirmUnlinkOwner] = useState<boolean>(false);

  // Manager assignment state (Super Admin ONLY)
  const [mgrEmailDraft, setMgrEmailDraft] = useState<string>('');
  const [mgrNameDraft, setMgrNameDraft] = useState<string>('');
  const [mgrPhoneDraft, setMgrPhoneDraft] = useState<string>('');
  const [mgrPermsDraft, setMgrPermsDraft] = useState<ManagerPermissions>({
    ...DEFAULT_MANAGER_PERMISSIONS,
    can_manage_managers: false,
  });
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [confirmRevokeMemberId, setConfirmRevokeMemberId] = useState<string | null>(null);

  // Staff search filter
  const [staffSearch, setStaffSearch] = useState<string>('');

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
        cafeDurga
          ? data.memberships.filter((m) => m.restaurant_id === cafeDurga.id)
          : data.memberships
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

  const restaurantDisplayName = restaurant
    ? `${restaurant.name}${restaurant.branch_name ? ` – ${restaurant.branch_name}` : ''}`
    : CAFE_DURGA_DISPLAY_NAME;

  const profileById = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const p of profiles) map.set(p.id, p);
    return map;
  }, [profiles]);

  const ownerProfile = useMemo(
    () => (restaurant?.owner_id ? profileById.get(restaurant.owner_id) ?? null : null),
    [restaurant?.owner_id, profileById]
  );

  /**
   * Build the authoritative Hotel Staff list:
   * - Assigned Owner (from restaurants.owner_id / active owner membership)
   * - All assigned Managers (from public.restaurant_members where member_role = 'manager')
   * Strictly backed by real verified auth.users + public.profiles rows.
   */
  const assignedStaffRows = useMemo<AssignedHotelStaffRow[]>(() => {
    const rows: AssignedHotelStaffRow[] = [];
    const seenOwnerIds = new Set<string>();

    if (restaurant && ownerProfile) {
      const ownerMem =
        memberships.find((m) => m.user_id === ownerProfile.id && m.member_role === 'owner') ?? null;
      rows.push({
        key: `owner:${ownerProfile.id}`,
        userId: ownerProfile.id,
        name: ownerMem?.display_name || ownerProfile.full_name || '—',
        email: ownerProfile.email,
        phone: ownerMem?.contact_phone || ownerProfile.phone || '',
        role: 'owner',
        assignedRestaurant: restaurantDisplayName,
        assignmentActive: ownerMem ? ownerMem.is_active : true,
        accountStatus: ownerProfile.account_status,
        profile: ownerProfile,
        member: ownerMem,
      });
      seenOwnerIds.add(ownerProfile.id);
    }

    for (const m of memberships) {
      const p = profileById.get(m.user_id);
      if (!p) continue;
      if (m.member_role === 'owner') {
        if (seenOwnerIds.has(p.id) || !m.is_active) continue;
        rows.push({
          key: `owner:${p.id}`,
          userId: p.id,
          name: m.display_name || p.full_name || '—',
          email: p.email,
          phone: m.contact_phone || p.phone || '',
          role: 'owner',
          assignedRestaurant: restaurantDisplayName,
          assignmentActive: m.is_active,
          accountStatus: p.account_status,
          profile: p,
          member: m,
        });
        seenOwnerIds.add(p.id);
        continue;
      }

      if (m.member_role === 'manager') {
        rows.push({
          key: `mgr:${m.id}`,
          userId: p.id,
          name: m.display_name || p.full_name || '—',
          email: p.email,
          phone: m.contact_phone || p.phone || '',
          role: 'manager',
          assignedRestaurant: restaurantDisplayName,
          assignmentActive: m.is_active,
          accountStatus: p.account_status,
          profile: p,
          member: m,
        });
      }
    }

    return rows;
  }, [restaurant, ownerProfile, memberships, profileById, restaurantDisplayName]);

  const assignedUserIds = useMemo(
    () => new Set(assignedStaffRows.map((row) => row.userId)),
    [assignedStaffRows]
  );

  /**
   * Registered Supabase Auth + public.profiles accounts that are NOT currently
   * assigned as Café Durga Owner or Manager (excludes Super Admin).
   */
  const eligibleUnassignedUsers = useMemo(
    () => profiles.filter((p) => p.role !== 'super_admin' && !assignedUserIds.has(p.id)),
    [profiles, assignedUserIds]
  );

  const filteredAssignedStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return assignedStaffRows;
    return assignedStaffRows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.role.includes(q)
    );
  }, [assignedStaffRows, staffSearch]);

  const filteredEligibleUsers = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return eligibleUnassignedUsers;
    return eligibleUnassignedUsers.filter(
      (p) =>
        (p.full_name || '').toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q)
    );
  }, [eligibleUnassignedUsers, staffSearch]);

  // --- Super Admin-Only Mutations ---

  const handleAssignOwner = async (restaurantId: string, emailOverride?: string) => {
    const email = (emailOverride ?? ownerEmailDraft).trim().toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      showToast('err', 'Enter a valid Supabase Auth email address for the Café Durga Owner.');
      return;
    }
    setBusyId(`assign-owner:${email}`);
    try {
      await adminAssignOwner(restaurantId, email);
      if (!emailOverride) setOwnerEmailDraft('');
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

  const handleAssignManagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant) return;
    const cleanEmail = mgrEmailDraft.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      showToast('err', 'Enter a valid Supabase Auth email address for the manager.');
      return;
    }
    if (mgrNameDraft.trim().length < 2) {
      showToast('err', 'Enter the manager full name (at least 2 characters).');
      return;
    }
    setBusyId('assign-manager-form');
    try {
      await adminAssignManager({
        restaurantId: restaurant.id,
        email: cleanEmail,
        displayName: mgrNameDraft,
        contactPhone: mgrPhoneDraft,
        permissions: { ...mgrPermsDraft, can_manage_managers: false },
        isActive: true,
      });
      setMgrEmailDraft('');
      setMgrNameDraft('');
      setMgrPhoneDraft('');
      setMgrPermsDraft({ ...DEFAULT_MANAGER_PERMISSIONS, can_manage_managers: false });
      await loadAll();
      showToast('ok', `Assigned ${cleanEmail} as a Café Durga Manager.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to assign manager.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickAssignEligibleManager = async (user: Profile) => {
    if (!restaurant) return;
    setBusyId(`quick-mgr:${user.id}`);
    try {
      await adminAssignManager({
        restaurantId: restaurant.id,
        email: user.email,
        displayName: user.full_name || user.email.split('@')[0],
        contactPhone: user.phone || '',
        permissions: { ...DEFAULT_MANAGER_PERMISSIONS, can_manage_managers: false },
        isActive: true,
      });
      await loadAll();
      showToast('ok', `Assigned ${user.email} as a Café Durga Manager.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to assign manager.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleManagerActive = async (member: RestaurantMember) => {
    setBusyId(`toggle-mgr:${member.id}`);
    try {
      await adminUpdateManagerAssignment(member.id, { is_active: !member.is_active });
      await loadAll();
      showToast(
        'ok',
        `${member.display_name || 'Manager'} assignment is now ${!member.is_active ? 'Active' : 'Inactive'}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update manager status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleManagerPermission = async (
    member: RestaurantMember,
    permKey: Exclude<keyof ManagerPermissions, 'can_manage_managers'>
  ) => {
    const currentPerms: ManagerPermissions = {
      ...DEFAULT_MANAGER_PERMISSIONS,
      ...(member.permissions ?? {}),
      can_manage_managers: false,
    };
    const nextPerms: ManagerPermissions = {
      ...currentPerms,
      [permKey]: !currentPerms[permKey],
      can_manage_managers: false,
    };
    setBusyId(`perm:${member.id}:${permKey}`);
    try {
      await adminUpdateManagerAssignment(member.id, { permissions: nextPerms });
      await loadAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to update permission.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeManager = async (memberId: string) => {
    setBusyId(`revoke-mgr:${memberId}`);
    try {
      await adminRevokeManagerAssignment(memberId);
      setConfirmRevokeMemberId(null);
      if (expandedMemberId === memberId) setExpandedMemberId(null);
      await loadAll();
      showToast('ok', 'Manager assignment revoked.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to revoke manager.');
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
            { id: 'staff' as AdminTab, label: 'Hotel Staff', icon: Users },
            { id: 'branch' as AdminTab, label: 'Branch & Owner', icon: Store },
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
              Sole authority for Owner &amp; Manager staff assignments, account status, branch
              operations, and audit logs.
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
            <p className="text-xs text-stone-500">Eligible Unassigned Users</p>
            <p className="font-display text-xl font-bold text-[#2E1638] mt-1 tabular-nums">
              {eligibleUnassignedUsers.length}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading Café Durga staff &amp; administrative data…
          </div>
        ) : (
          <>
            {/* HOTEL STAFF TAB */}
            {tab === 'staff' && (
              <div className="space-y-6">
                {/* Search Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                      Hotel Staff Directory
                    </h2>
                    <p className="text-xs text-stone-600">
                      Only verified Supabase Auth users with matching{' '}
                      <span className="font-mono">public.profiles</span> records are shown. Only
                      Super Admin can assign, replace, activate, deactivate, or revoke Owner and
                      Manager roles.
                    </p>
                  </div>
                  <div className="relative min-w-[240px] flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Search staff or eligible users…"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-stone-300 bg-white text-sm"
                    />
                  </div>
                </div>

                {/* SECTION 1: ASSIGNED HOTEL STAFF TABLE (OWNER + MANAGERS) */}
                <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70">
                    <div>
                      <h3 className="font-semibold text-sm text-[#2E1638]">
                        Assigned Hotel Staff (Owner &amp; Managers)
                      </h3>
                      <p className="text-xs text-stone-500">
                        Active and inactive staff assigned to {restaurantDisplayName}.
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-stone-600 tabular-nums">
                      {filteredAssignedStaff.length} assigned
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                          <th className="p-4 font-medium">Name</th>
                          <th className="p-4 font-medium">Email</th>
                          <th className="p-4 font-medium">Role</th>
                          <th className="p-4 font-medium">Assigned Restaurant</th>
                          <th className="p-4 font-medium">Assignment Status</th>
                          <th className="p-4 font-medium">Account Status</th>
                          <th className="p-4 font-medium text-right">Super Admin Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {filteredAssignedStaff.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-sm text-stone-500">
                              No Owner or Managers are assigned to {restaurantDisplayName} yet.
                              Assign an eligible registered user below.
                            </td>
                          </tr>
                        ) : (
                          filteredAssignedStaff.map((row) => {
                            const isOwnerRow = row.role === 'owner';
                            const mgrMember = !isOwnerRow ? row.member : null;
                            const isExpanded =
                              Boolean(mgrMember) && expandedMemberId === mgrMember?.id;
                            const effectivePerms: ManagerPermissions = {
                              ...DEFAULT_MANAGER_PERMISSIONS,
                              ...(mgrMember?.permissions ?? {}),
                              can_manage_managers: false,
                            };

                            return (
                              <React.Fragment key={row.key}>
                                <tr>
                                  <td className="p-4">
                                    <p className="font-medium text-stone-900">{row.name}</p>
                                    {row.phone && (
                                      <p className="text-[11px] text-stone-400 tabular-nums">
                                        {row.phone}
                                      </p>
                                    )}
                                  </td>
                                  <td className="p-4 text-stone-700">{row.email}</td>
                                  <td className="p-4">
                                    <span
                                      className={`px-2 py-0.5 rounded text-xs font-semibold uppercase border ${
                                        isOwnerRow
                                          ? 'bg-purple-50 border-purple-200 text-[#2E1638]'
                                          : 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                      }`}
                                    >
                                      {row.role}
                                    </span>
                                  </td>
                                  <td className="p-4 text-xs text-stone-700">
                                    {row.assignedRestaurant}
                                  </td>
                                  <td className="p-4">
                                    <span
                                      className={`px-2 py-0.5 rounded text-xs font-semibold border ${
                                        row.assignmentActive
                                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                          : 'bg-stone-100 border-stone-200 text-stone-600'
                                      }`}
                                    >
                                      {row.assignmentActive ? 'Active' : 'Inactive'}
                                    </span>
                                  </td>
                                  <td className="p-4">
                                    <span
                                      className={`px-2 py-0.5 rounded text-xs font-semibold capitalize border ${
                                        row.accountStatus === 'active'
                                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                          : row.accountStatus === 'suspended'
                                            ? 'bg-red-50 border-red-200 text-red-700'
                                            : 'bg-amber-50 border-amber-200 text-amber-800'
                                      }`}
                                    >
                                      {row.accountStatus}
                                    </span>
                                  </td>
                                  <td className="p-4 text-right">
                                    <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                                      {isOwnerRow && restaurant ? (
                                        <>
                                          {confirmUnlinkOwner ? (
                                            <>
                                              <button
                                                type="button"
                                                disabled={busyId === `unlink:${restaurant.id}`}
                                                onClick={() => void handleUnlinkOwner(restaurant.id)}
                                                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold"
                                              >
                                                Confirm Revoke
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setConfirmUnlinkOwner(false)}
                                                className="px-2 py-1 rounded-lg border border-stone-300 text-xs"
                                              >
                                                Cancel
                                              </button>
                                            </>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => setConfirmUnlinkOwner(true)}
                                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                                            >
                                              Revoke Owner
                                            </button>
                                          )}
                                        </>
                                      ) : mgrMember ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedMemberId(isExpanded ? null : mgrMember.id)
                                            }
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold"
                                          >
                                            <SlidersHorizontal className="w-3 h-3" />
                                            Permissions
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busyId === `toggle-mgr:${mgrMember.id}`}
                                            onClick={() => void handleToggleManagerActive(mgrMember)}
                                            className="px-2.5 py-1 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold disabled:opacity-50"
                                          >
                                            {mgrMember.is_active ? 'Deactivate' : 'Activate'}
                                          </button>
                                          {confirmRevokeMemberId === mgrMember.id ? (
                                            <button
                                              type="button"
                                              disabled={busyId === `revoke-mgr:${mgrMember.id}`}
                                              onClick={() => void handleRevokeManager(mgrMember.id)}
                                              className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold"
                                            >
                                              Confirm Revoke
                                            </button>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => setConfirmRevokeMemberId(mgrMember.id)}
                                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                                            >
                                              Revoke
                                            </button>
                                          )}
                                        </>
                                      ) : null}

                                      {/* Account Status Toggle */}
                                      {row.accountStatus !== 'active' ? (
                                        <button
                                          type="button"
                                          disabled={busyId === `acct:${row.userId}`}
                                          onClick={() =>
                                            void handleAccountStatusChange(row.profile, 'active')
                                          }
                                          className="px-2.5 py-1 rounded-lg bg-[#15803D] text-white text-xs font-semibold disabled:opacity-50"
                                        >
                                          Enable Account
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={busyId === `acct:${row.userId}`}
                                          onClick={() =>
                                            void handleAccountStatusChange(row.profile, 'suspended')
                                          }
                                          className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-900 hover:bg-amber-50 text-xs font-semibold disabled:opacity-50"
                                        >
                                          Suspend
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>

                                {isExpanded && mgrMember && (
                                  <tr className="bg-stone-50/70">
                                    <td colSpan={7} className="px-5 py-4">
                                      <div className="space-y-2.5">
                                        <p className="text-xs font-semibold text-[#2E1638]">
                                          Manager Operational Permissions for {row.name} (Super
                                          Admin Controlled)
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                          {MANAGER_PERMISSION_OPTIONS.map((p) => (
                                            <label
                                              key={p.key}
                                              className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-white cursor-pointer text-xs"
                                            >
                                              <input
                                                type="checkbox"
                                                disabled={busyId === `perm:${mgrMember.id}:${p.key}`}
                                                checked={Boolean(effectivePerms[p.key])}
                                                onChange={() =>
                                                  void handleToggleManagerPermission(
                                                    mgrMember,
                                                    p.key
                                                  )
                                                }
                                                className="mt-0.5"
                                              />
                                              <span>
                                                <strong className="block text-stone-800">
                                                  {p.label}
                                                </strong>
                                                <span className="text-stone-500">{p.desc}</span>
                                              </span>
                                            </label>
                                          ))}
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* SECTION 2: ELIGIBLE REGISTERED USERS (UNASSIGNED) */}
                <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 bg-stone-50/70">
                    <div>
                      <h3 className="font-semibold text-sm text-[#2E1638]">
                        Eligible Registered Users (Unassigned)
                      </h3>
                      <p className="text-xs text-stone-500">
                        Verified Supabase Auth users with matching{' '}
                        <span className="font-mono">public.profiles</span> rows who are not
                        currently assigned to {restaurantDisplayName}. Unassigned users cannot open
                        any restaurant dashboard.
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-stone-600 tabular-nums">
                      {filteredEligibleUsers.length} eligible
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                          <th className="p-4 font-medium">Name</th>
                          <th className="p-4 font-medium">Email</th>
                          <th className="p-4 font-medium">Profile Role</th>
                          <th className="p-4 font-medium">Assigned Restaurant</th>
                          <th className="p-4 font-medium">Assignment Status</th>
                          <th className="p-4 font-medium">Account Status</th>
                          <th className="p-4 font-medium text-right">Assign Role</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {filteredEligibleUsers.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-sm text-stone-500">
                              No unassigned registered users found. Create new staff accounts in{' '}
                              <strong>Supabase Dashboard → Authentication → Users</strong> first.
                            </td>
                          </tr>
                        ) : (
                          filteredEligibleUsers.map((u) => {
                            const isAccountActive = u.account_status === 'active';
                            return (
                              <tr key={u.id}>
                                <td className="p-4">
                                  <p className="font-medium text-stone-900">{u.full_name || '—'}</p>
                                  <p className="text-[11px] text-stone-400 tabular-nums">
                                    Joined {formatDateIN(u.created_at)}
                                  </p>
                                </td>
                                <td className="p-4 text-stone-700">{u.email}</td>
                                <td className="p-4 font-mono text-xs text-stone-600">{u.role}</td>
                                <td className="p-4 text-xs text-stone-400">Unassigned</td>
                                <td className="p-4">
                                  <span className="px-2 py-0.5 rounded text-xs font-semibold border bg-stone-100 border-stone-200 text-stone-600">
                                    Unassigned
                                  </span>
                                </td>
                                <td className="p-4">
                                  <span
                                    className={`px-2 py-0.5 rounded text-xs font-semibold capitalize border ${
                                      isAccountActive
                                        ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                                        : u.account_status === 'suspended'
                                          ? 'bg-red-50 border-red-200 text-red-700'
                                          : 'bg-amber-50 border-amber-200 text-amber-800'
                                    }`}
                                  >
                                    {u.account_status}
                                  </span>
                                </td>
                                <td className="p-4 text-right">
                                  <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                                    {restaurant && isAccountActive && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busyId === `assign-owner:${u.email}`}
                                          onClick={() =>
                                            void handleAssignOwner(restaurant.id, u.email)
                                          }
                                          className="px-2.5 py-1 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] text-white text-xs font-semibold disabled:opacity-50"
                                        >
                                          {ownerProfile ? 'Replace Owner' : 'Assign Owner'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busyId === `quick-mgr:${u.id}`}
                                          onClick={() => void handleQuickAssignEligibleManager(u)}
                                          className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold disabled:opacity-50"
                                        >
                                          Assign Manager
                                        </button>
                                      </>
                                    )}
                                    {!isAccountActive ? (
                                      <button
                                        type="button"
                                        disabled={busyId === `acct:${u.id}`}
                                        onClick={() => void handleAccountStatusChange(u, 'active')}
                                        className="px-2.5 py-1 rounded-lg bg-[#15803D] text-white text-xs font-semibold disabled:opacity-50"
                                      >
                                        Activate Account
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={busyId === `acct:${u.id}`}
                                        onClick={() =>
                                          void handleAccountStatusChange(u, 'inactive')
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold disabled:opacity-50"
                                      >
                                        Deactivate
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* SECTION 3: SUPER ADMIN MANAGER ASSIGNMENT WITH CUSTOM PERMISSIONS */}
                {restaurant && (
                  <form
                    onSubmit={handleAssignManagerSubmit}
                    className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5"
                  >
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#15803D]" />
                      <h3 className="font-semibold text-stone-900">
                        Assign Manager with Custom Permissions (Super Admin Only)
                      </h3>
                    </div>
                    <p className="text-xs text-stone-600">
                      Enter the email of an existing verified Supabase Auth user to assign them as a
                      Café Durga Manager with tailored operational permissions.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Verified Supabase Auth Email *
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={mgrEmailDraft}
                          onChange={(e) => setMgrEmailDraft(e.target.value)}
                          placeholder="manager@cafedurga.in"
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Manager Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={mgrNameDraft}
                          onChange={(e) => setMgrNameDraft(e.target.value)}
                          placeholder="e.g., Suresh Patil"
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Phone (Optional)
                        </label>
                        <input
                          type="tel"
                          value={mgrPhoneDraft}
                          onChange={(e) => setMgrPhoneDraft(e.target.value)}
                          placeholder="10-digit mobile"
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-stone-700">Operational Permissions</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {MANAGER_PERMISSION_OPTIONS.map((p) => (
                          <label
                            key={p.key}
                            className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-stone-50/70 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={mgrPermsDraft[p.key]}
                              onChange={(e) =>
                                setMgrPermsDraft((prev) => ({
                                  ...prev,
                                  [p.key]: e.target.checked,
                                  can_manage_managers: false,
                                }))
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
                      disabled={busyId === 'assign-manager-form'}
                      className="px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white text-sm font-semibold"
                    >
                      {busyId === 'assign-manager-form'
                        ? 'Assigning Manager…'
                        : 'Assign Manager Access'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* BRANCH & OWNER TAB */}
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
                          {restaurantDisplayName}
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
                        To assign or replace the Café Durga Owner, first create the user in{' '}
                        <strong>Supabase Dashboard → Authentication → Users</strong>, then enter
                        their verified email address below. Super Admin accounts stay strictly
                        separate from Owner accounts.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="email"
                          value={ownerEmailDraft}
                          onChange={(e) => setOwnerEmailDraft(e.target.value)}
                          placeholder="Verified Supabase Auth user email to assign as Owner…"
                          className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-stone-300 text-sm"
                        />
                        <button
                          type="button"
                          disabled={busyId?.startsWith('assign-owner:')}
                          onClick={() => void handleAssignOwner(restaurant.id)}
                          className="px-4 py-2 rounded-lg bg-[#2E1638] hover:bg-[#3f1f4d] disabled:bg-stone-300 text-white text-xs font-semibold"
                        >
                          {ownerProfile ? 'Replace Owner' : 'Assign Café Durga Owner'}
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
                                Confirm Revoke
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
                              Revoke Owner
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* AUDIT LOGS TAB */}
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
