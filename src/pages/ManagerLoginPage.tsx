import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { dashboardRouteForRole } from '../lib/authRouting.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { CAFE_DURGA_DISPLAY_NAME } from '../types.ts';

interface ManagerLoginPageProps {
  onNavigate: (to: string) => void;
}

export const ManagerLoginPage: React.FC<ManagerLoginPageProps> = ({ onNavigate }) => {
  const {
    profile,
    authorizedDashboard,
    loading,
    isConfigured,
    schemaNeedsMigration,
    authError,
    clearAuthError,
    signInForRole,
    sendPasswordReset,
    signOut,
  } = useAuth();

  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !authorizedDashboard) return;
    if (authorizedDashboard === '/manager') {
      onNavigate('/manager');
    }
  }, [loading, authorizedDashboard, onNavigate]);

  const visibleError = errorMsg ?? authError?.message ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    clearAuthError();

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('Please enter your registered manager email address.');
      return;
    }

    if (mode === 'signin' && !password) {
      setErrorMsg('Please enter both your manager email and password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(cleanEmail, '/manager_login');
        setInfoMsg('Password reset instructions have been sent to your registered manager email.');
        setMode('signin');
      } else {
        const res = await signInForRole(cleanEmail, password, 'manager');
        onNavigate(res.route);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid manager email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-between px-4 py-8">
      <div className="max-w-md w-full mx-auto">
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
                {mode === 'signin' ? 'Café Durga – Manager Login' : 'Reset Manager Password'}
              </h1>
              <p className="text-sm text-stone-600 mt-1">
                {mode === 'signin'
                  ? 'Sign in with your assigned Café Durga manager email and password.'
                  : 'Enter your assigned manager email to receive a password reset link.'}
              </p>
            </div>
          </div>

          {profile && profile.role !== 'manager' && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs text-amber-950">
              <p>
                You are currently signed in as <strong>{profile.full_name || profile.email}</strong>{' '}
                ({profile.role}). Sign out first if you want to sign in with a Manager account.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate(authorizedDashboard ?? dashboardRouteForRole(profile.role))}
                  className="px-3.5 py-2 rounded-lg bg-[#2E1638] text-white font-semibold"
                >
                  Open My Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-3.5 py-2 rounded-lg border border-amber-300 bg-white text-amber-950 font-semibold"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="manager-email"
                className="block text-sm font-medium text-stone-800 mb-1.5"
              >
                Manager Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="manager-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="manager@cafedurga.in"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                />
              </div>
            </div>

            {mode === 'signin' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="manager-password"
                    className="block text-sm font-medium text-stone-800"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setErrorMsg(null);
                      setInfoMsg(null);
                      clearAuthError();
                    }}
                    className="text-xs font-medium text-[#15803D] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="manager-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your manager password"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                  />
                </div>
              </div>
            )}

            {visibleError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
              >
                {visibleError}
              </div>
            )}

            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isConfigured}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white font-semibold text-sm transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Signing In…'
                  : mode === 'signin'
                    ? 'Sign In to Manager Desk'
                    : 'Send Reset Link'}
              </span>
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                  clearAuthError();
                }}
                className="w-full text-center text-xs font-medium text-stone-600 hover:text-stone-900 pt-1"
              >
                Back to Manager Login
              </button>
            )}
          </form>

          <div className="border-t border-stone-100 pt-4 space-y-2 text-xs text-stone-500 leading-relaxed">
            <p>
              Need manager access? Ask the Café Durga Super Admin to assign your verified Supabase
              Auth email inside the <strong>Super Admin Portal → Hotel Staff</strong>.
            </p>
            <div className="flex items-center justify-between pt-1">
              <span>Restaurant Owner?</span>
              <button
                type="button"
                onClick={() => onNavigate('/owner-login')}
                className="font-semibold text-[#2E1638] hover:underline"
              >
                Go to Owner Login
              </button>
            </div>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-stone-400 mt-8">
        {CAFE_DURGA_DISPLAY_NAME} · Manager Desk
      </p>
    </div>
  );
};
