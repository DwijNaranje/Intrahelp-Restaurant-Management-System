import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, Phone, QrCode, Shield, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface AuthPageProps {
  mode: 'login' | 'register' | 'admin-login';
  onNavigate: (to: string) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ mode, onNavigate }) => {
  const { signIn, signUp, sendPasswordReset, isConfigured } = useAuth();
  const [view, setView] = useState<'login' | 'register' | 'admin-login' | 'forgot'>(mode);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isAdminView = view === 'admin-login';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!isConfigured) {
      setError('Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.');
      return;
    }

    setBusy(true);
    try {
      if (view === 'forgot') {
        await sendPasswordReset(email);
        setSuccessMsg('Password reset link sent. Please check your email inbox.');
        return;
      }

      if (view === 'register') {
        if (fullName.trim().length < 2) {
          throw new Error('Please enter your full name.');
        }
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const result = await signUp({
          email,
          password,
          fullName,
          phone,
        });
        if (result.requiresEmailConfirmation) {
          setSuccessMsg(
            'Account created. Please check your email to confirm your address, then sign in.'
          );
          setView('login');
          return;
        }
        onNavigate('/onboarding');
        return;
      }

      const { profile } = await signIn(email, password);
      if (isAdminView) {
        if (profile?.role !== 'super_admin') {
          throw new Error(
            'This account does not have Super Admin privileges. Sign in via the Owner Login instead.'
          );
        }
        onNavigate('/admin');
        return;
      }

      if (profile?.role === 'super_admin') {
        onNavigate('/admin');
      } else {
        onNavigate('/dashboard');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </button>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-emerald-700 text-white flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <span className="font-heading font-bold text-slate-900">Intrahelp</span>
          </div>
        </div>

        {!isConfigured && <SetupBanner compact />}

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            {isAdminView && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                <Shield className="w-4 h-4 text-emerald-700" />
                Platform Administration
              </div>
            )}
            <h1 className="font-heading text-2xl font-bold text-slate-950">
              {view === 'register'
                ? 'Register your restaurant account'
                : view === 'forgot'
                  ? 'Reset your password'
                  : isAdminView
                    ? 'Super Admin Sign In'
                    : 'Restaurant Owner Sign In'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {view === 'register'
                ? 'Create an owner account to set up your digital menu and table QR codes.'
                : view === 'forgot'
                  ? 'Enter your email and we will send you a password reset link.'
                  : isAdminView
                    ? 'Restricted to accounts assigned the super_admin role in Supabase.'
                    : 'Access your menus, table QR codes, orders, and subscription.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {view === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ramesh Verma"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@restaurant.com"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {view !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Password *</label>
                  {view === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccessMsg(null);
                        setView('forgot');
                      }}
                      className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={view === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                {error}
              </div>
            )}

            {successMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors min-h-[46px]"
            >
              {busy
                ? 'Please wait...'
                : view === 'register'
                  ? 'Create Owner Account'
                  : view === 'forgot'
                    ? 'Send Reset Link'
                    : isAdminView
                      ? 'Sign In to Admin Portal'
                      : 'Sign In to Dashboard'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200 text-center text-xs text-slate-600 space-y-2">
            {view === 'register' ? (
              <p>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('login');
                    onNavigate('/login');
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Sign in here
                </button>
              </p>
            ) : view === 'forgot' ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setView('login');
                }}
                className="font-semibold text-emerald-700 hover:underline"
              >
                Back to Sign In
              </button>
            ) : isAdminView ? (
              <p>
                Restaurant owner?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('login');
                    onNavigate('/login');
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Use Owner Sign In
                </button>
              </p>
            ) : (
              <p>
                New to Intrahelp?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('register');
                    onNavigate('/register');
                  }}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Create a restaurant account
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
