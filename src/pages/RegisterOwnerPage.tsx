import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Mail, Phone, ShieldAlert, User, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { validateOwnerRegistrationInput } from '../lib/authRouting.ts';
import { checkCafeDurgaOwnerExists, registerCafeDurgaOwner } from '../lib/dataService.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { CAFE_DURGA_DISPLAY_NAME } from '../types.ts';

interface RegisterOwnerPageProps {
  onNavigate: (to: string) => void;
}

const OWNER_EXISTS_MESSAGE = 'Café Durga already has an owner account. Please use Owner Login.';

export const RegisterOwnerPage: React.FC<RegisterOwnerPageProps> = ({ onNavigate }) => {
  const {
    profile,
    loading: authLoading,
    isConfigured,
    schemaNeedsMigration,
    signInForRole,
    clearAuthError,
  } = useAuth();

  const [checkingOwner, setCheckingOwner] = useState<boolean>(isConfigured);
  const [ownerExists, setOwnerExists] = useState<boolean>(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && profile?.role === 'owner') {
      onNavigate('/owner');
    }
  }, [authLoading, profile, onNavigate]);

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
            : 'Unable to check Café Durga owner registration status.'
        );
      })
      .finally(() => {
        if (mounted) setCheckingOwner(false);
      });
    return () => {
      mounted = false;
    };
  }, [isConfigured]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    clearAuthError();

    const validation = validateOwnerRegistrationInput({
      fullName,
      email,
      phone,
      password,
      confirmPassword,
    });
    if (!validation.ok) {
      setErrorMsg(validation.error);
      return;
    }

    setSubmitting(true);
    try {
      await registerCafeDurgaOwner({
        fullName,
        email,
        phone,
        password,
        confirmPassword,
      });

      setSuccessMsg('Owner account registered for Café Durga – Hinjawadi Branch. Signing you in…');
      const res = await signInForRole(email, password, 'owner');
      onNavigate(res.route);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to register owner account.';
      if (msg.toLowerCase().includes('already has an owner')) {
        setOwnerExists(true);
        setErrorMsg(OWNER_EXISTS_MESSAGE);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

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
                Café Durga – Owner Registration
              </h1>
              <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                Owner registration is exclusively for {CAFE_DURGA_DISPLAY_NAME}. Only one owner
                account can be registered.
              </p>
            </div>
          </div>

          {checkingOwner ? (
            <div className="py-10 text-center text-sm text-stone-500">
              Checking Café Durga owner registration availability…
            </div>
          ) : ownerExists ? (
            <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-amber-950">{OWNER_EXISTS_MESSAGE}</p>
                  <p className="text-xs text-amber-900/90 leading-relaxed">
                    Additional owner sign-ups are permanently locked for {CAFE_DURGA_DISPLAY_NAME}.
                    To transfer ownership, contact the Super Admin.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/owner-login')}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white font-semibold text-sm transition-colors"
              >
                Go to Owner Login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {checkError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed"
                >
                  {checkError}
                </div>
              )}

              <div>
                <label
                  htmlFor="owner-reg-name"
                  className="block text-sm font-medium text-stone-800 mb-1.5"
                >
                  Full Name *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="owner-reg-name"
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Café Durga Owner Name"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="owner-reg-email"
                    className="block text-sm font-medium text-stone-800 mb-1.5"
                  >
                    Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="owner-reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@cafedurga.in"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="owner-reg-phone"
                    className="block text-sm font-medium text-stone-800 mb-1.5"
                  >
                    Phone Number *
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="owner-reg-phone"
                      type="tel"
                      required
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9090149595"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="owner-reg-password"
                    className="block text-sm font-medium text-stone-800 mb-1.5"
                  >
                    Password *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="owner-reg-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 characters"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="owner-reg-confirm"
                    className="block text-sm font-medium text-stone-800 mb-1.5"
                  >
                    Confirm Password *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="owner-reg-confirm"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                    />
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
                >
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isConfigured}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white font-semibold text-sm transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>{submitting ? 'Registering Owner…' : 'Register Café Durga Owner Account'}</span>
              </button>
            </form>
          )}

          <div className="border-t border-stone-100 pt-4 flex items-center justify-between text-xs text-stone-500">
            <span>Already registered as the owner?</span>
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
        {CAFE_DURGA_DISPLAY_NAME} · Single-Owner Registration
      </p>
    </div>
  );
};
