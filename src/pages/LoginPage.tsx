import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  ShieldCheck,
  Store,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { dashboardRouteForRole } from '../lib/authRouting.ts';
import { checkCafeDurgaOwnerExists } from '../lib/dataService.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { CAFE_DURGA_DISPLAY_NAME } from '../types.ts';

interface LoginPageProps {
  onNavigate: (to: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate }) => {
  const { profile, authorizedDashboard, loading, isConfigured, schemaNeedsMigration, signOut } =
    useAuth();
  const [ownerExists, setOwnerExists] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    let mounted = true;
    checkCafeDurgaOwnerExists()
      .then((exists) => {
        if (mounted) setOwnerExists(exists);
      })
      .catch(() => {
        if (mounted) setOwnerExists(null);
      });
    return () => {
      mounted = false;
    };
  }, [isConfigured]);

  const portals = [
    {
      title: 'Owner Login',
      route: '/owner-login',
      description: 'Manage live orders, menu & prices, table QR codes, analytics, reviews, and restaurant profile.',
      icon: Store,
      accent: 'text-[#2E1638]',
    },
    {
      title: 'Manager Login',
      route: '/manager_login',
      description: 'Sign in with your assigned Café Durga manager email and password to manage kitchen & floor orders.',
      icon: ClipboardList,
      accent: 'text-[#15803D]',
    },
    {
      title: 'Super Admin Login',
      route: '/admin_login',
      description: 'Protected Café Durga staff assignment (Owner & Managers), account controls, and system audit logs.',
      icon: ShieldCheck,
      accent: 'text-[#2E1638]',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-between px-4 py-8">
      <div className="max-w-2xl w-full mx-auto">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-[#2E1638] mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Café Durga Website
        </button>

        {!isConfigured && (
          <div className="mb-5">
            <SetupBanner reason="missing-env" compact />
          </div>
        )}
        {schemaNeedsMigration && (
          <div className="mb-5">
            <SetupBanner reason="missing-schema" compact />
          </div>
        )}

        <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-3">
            <BrandMark name="Café Durga" />
            <div>
              <p className="text-xs font-medium text-stone-500">{CAFE_DURGA_DISPLAY_NAME}</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638] mt-0.5">
                Staff &amp; Management Access
              </h1>
              <p className="text-sm text-stone-600 mt-1">
                Select your role below to open the dedicated Café Durga sign-in page.
              </p>
            </div>
          </div>

          {!loading && profile && authorizedDashboard && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
              <span>
                Signed in as <strong>{profile.full_name || profile.email}</strong> ({profile.role})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate(authorizedDashboard ?? dashboardRouteForRole(profile.role))}
                  className="px-3.5 py-2 rounded-lg bg-[#15803D] text-white font-semibold"
                >
                  Continue to Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-3 py-2 rounded-lg border border-emerald-300 bg-white text-emerald-900 font-semibold"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            {portals.map((portal) => {
              const Icon = portal.icon;
              return (
                <button
                  key={portal.route}
                  type="button"
                  onClick={() => onNavigate(portal.route)}
                  className="w-full text-left p-4 rounded-xl border border-stone-200 hover:border-[#2E1638] hover:bg-stone-50/70 transition-colors flex items-center justify-between gap-4 group"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center shrink-0">
                      <Icon className={`w-5 h-5 ${portal.accent}`} />
                    </div>
                    <div>
                      <h2 className="font-semibold text-sm text-stone-900">{portal.title}</h2>
                      <p className="text-xs text-stone-600 mt-0.5 leading-relaxed">
                        {portal.description}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-stone-400 group-hover:text-[#2E1638] shrink-0" />
                </button>
              );
            })}

            {ownerExists === false && (
              <button
                type="button"
                onClick={() => onNavigate('/regsiter_owner')}
                className="w-full text-left p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 hover:border-[#15803D] transition-colors flex items-center justify-between gap-4 group"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-emerald-100 flex items-center justify-center shrink-0">
                    <UserPlus className="w-5 h-5 text-[#15803D]" />
                  </div>
                  <div>
                    <h2 className="font-semibold text-sm text-[#15803D]">
                      First-Time Owner Setup Guide
                    </h2>
                    <p className="text-xs text-stone-600 mt-0.5 leading-relaxed">
                      View steps to provision and link the single owner account for{' '}
                      {CAFE_DURGA_DISPLAY_NAME}.
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#15803D] shrink-0" />
              </button>
            )}
          </div>

          <p className="text-xs text-stone-500 border-t border-stone-100 pt-4 leading-relaxed">
            Customers do not need an account to browse the menu, scan a table QR code, place an
            order, or track live kitchen status.
          </p>
        </div>
      </div>

      <p className="text-center text-xs text-stone-400 mt-8">
        {CAFE_DURGA_DISPLAY_NAME} · Dedicated Restaurant Management System
      </p>
    </div>
  );
};
