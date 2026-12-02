import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { resolveDashboardRoute } from '../lib/authRouting.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface LoginPageProps {
  onNavigate: (to: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate }) => {
  const {
    profile,
    memberships,
    loading,
    isConfigured,
    schemaNeedsMigration,
    authError,
    clearAuthError,
    signIn,
    sendPasswordReset,
  } = useAuth();

  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !profile) return;
    const resolution = resolveDashboardRoute(profile, memberships);
    if (resolution.ok) {
      onNavigate(resolution.route);
    } else {
      setErrorMsg(resolution.error.message);
    }
  }, [loading, profile, memberships, onNavigate]);

  const visibleError = errorMsg ?? authError?.message ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    clearAuthError();
    setSubmitting(true);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(email);
        setInfoMsg('Password reset instructions have been sent to your email address.');
        setMode('signin');
      } else {
        const res = await signIn(email, password);
        const resolution = resolveDashboardRoute(res.profile, res.memberships);
        if (!resolution.ok) {
          setErrorMsg(resolution.error.message);
          return;
        }
        onNavigate(resolution.route);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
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
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                {mode === 'signin' ? 'Staff & Management Login' : 'Reset Password'}
              </h1>
              <p className="text-sm text-stone-600 mt-1">
                {mode === 'signin'
                  ? 'Sign in with your Owner, Manager, or Super Admin credentials.'
                  : 'Enter your registered email to receive a password reset link.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-stone-800 mb-1.5"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@cafedurga.in"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                />
              </div>
            </div>

            {mode === 'signin' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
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
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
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
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] disabled:bg-stone-300 text-white font-semibold text-sm transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Please wait…'
                  : mode === 'signin'
                    ? 'Sign In to Dashboard'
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
                Back to Sign In
              </button>
            )}
          </form>

          <p className="text-xs text-stone-500 border-t border-stone-100 pt-4 leading-relaxed">
            Manager accounts are provisioned directly by the Restaurant Owner inside the Owner
            Dashboard. Customers do not need an account to browse the menu or place table orders.
          </p>
        </div>
      </div>

      <p className="text-center text-xs text-stone-400 mt-8">
        Café Durga – Hinjawadi Branch · Powered by Intrahelp
      </p>
    </div>
  );
};
