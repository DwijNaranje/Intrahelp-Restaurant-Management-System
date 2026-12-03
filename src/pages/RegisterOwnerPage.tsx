import React, { useEffect, useState } from 'react';
import { ArrowLeft, ShieldAlert, ShieldCheck, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { checkCafeDurgaOwnerExists } from '../lib/dataService.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { CAFE_DURGA_DISPLAY_NAME } from '../types.ts';

interface RegisterOwnerPageProps {
  onNavigate: (to: string) => void;
}

const OWNER_EXISTS_MESSAGE = 'Café Durga already has an owner account. Please use Owner Login.';

export const RegisterOwnerPage: React.FC<RegisterOwnerPageProps> = ({ onNavigate }) => {
  const { authorizedDashboard, loading: authLoading, isConfigured, schemaNeedsMigration } = useAuth();

  const [checkingOwner, setCheckingOwner] = useState<boolean>(isConfigured);
  const [ownerExists, setOwnerExists] = useState<boolean>(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && authorizedDashboard === '/owner') {
      onNavigate('/owner');
    }
  }, [authLoading, authorizedDashboard, onNavigate]);

  useEffect(() => {
    if (!isConfigured) {
      setCheckingOwner(false);
      return;
    }
    let mounted = true;
    setCheckingOwner(true);
    checkCafeDurgaOwnerExists()
      .then((exists) => {
        if (!mounted) return;
        setOwnerExists(exists);
        setCheckError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setCheckError(
          err instanceof Error
            ? err.message
            : 'Unable to check Café Durga owner setup status.'
        );
      })
      .finally(() => {
        if (mounted) setCheckingOwner(false);
      });
    return () => {
      mounted = false;
    };
  }, [isConfigured]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-between px-4 py-8">
      <div className="max-w-lg w-full mx-auto">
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
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                Café Durga – Owner Account Setup
              </h1>
              <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                This system exclusively serves {CAFE_DURGA_DISPLAY_NAME}. Public self-registration
                is disabled to protect restaurant ownership.
              </p>
            </div>
          </div>

          {checkingOwner ? (
            <div className="py-10 text-center text-sm text-stone-500">
              Checking Café Durga owner setup status…
            </div>
          ) : ownerExists ? (
            <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-amber-950">{OWNER_EXISTS_MESSAGE}</p>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    Ownership is locked to {CAFE_DURGA_DISPLAY_NAME}. Sign in using the dedicated
                    Owner Login portal, or contact the Super Admin to transfer ownership.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/owner-login')}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white font-semibold text-sm transition-colors"
              >
                <Store className="w-4 h-4" />
                <span>Go to Owner Login</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {checkError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed"
                >
                  {checkError}
                </div>
              )}

              <div className="p-5 rounded-xl bg-stone-50 border border-stone-200 space-y-3 text-xs text-stone-700 leading-relaxed">
                <div className="flex items-center gap-2 font-semibold text-sm text-[#2E1638]">
                  <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                  <span>How to provision the single Café Durga Owner account</span>
                </div>
                <ol className="list-decimal list-inside space-y-2">
                  <li>
                    Create the Owner user with email and password inside{' '}
                    <strong>Supabase Dashboard → Authentication → Users</strong> (confirm email).
                  </li>
                  <li>
                    Sign in to the <strong>Super Admin Portal</strong> at{' '}
                    <span className="font-mono">/admin_login</span> → <strong>Branch &amp; Owner</strong>{' '}
                    and assign that email as the Café Durga Owner.
                  </li>
                  <li>
                    Sign in at <span className="font-mono">/owner-login</span> with the Owner email
                    and password to open <span className="font-mono">/owner</span>.
                  </li>
                </ol>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/admin_login')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white font-semibold text-sm transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Super Admin Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/owner-login')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-900 font-semibold text-sm transition-colors"
                >
                  <Store className="w-4 h-4" />
                  <span>Owner Login</span>
                </button>
              </div>
            </div>
          )}

          <div className="border-t border-stone-100 pt-4 flex items-center justify-between text-xs text-stone-500">
            <span>Already have an Owner account?</span>
            <button
              type="button"
              onClick={() => onNavigate('/owner-login')}
              className="font-semibold text-[#2E1638] hover:underline"
            >
              Owner Login
            </button>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-stone-400 mt-8">
        {CAFE_DURGA_DISPLAY_NAME} · Protected Owner Setup
      </p>
    </div>
  );
};
