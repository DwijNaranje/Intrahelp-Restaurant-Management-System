import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { OnboardingWizard } from './pages/OnboardingWizard.tsx';
import { OwnerDashboard } from './pages/OwnerDashboard.tsx';
import { PublicMenuPage } from './pages/PublicMenuPage.tsx';
import { AdminPortal } from './pages/AdminPortal.tsx';

function parseRoute(pathname: string, search: string) {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);

  const menuMatch = cleanPath.match(/^\/menu\/([^/]+)$/);
  if (menuMatch) {
    return {
      page: 'public-menu' as const,
      slug: decodeURIComponent(menuMatch[1]),
      tableParam: params.get('table'),
    };
  }

  if (cleanPath === '/login') return { page: 'login' as const };
  if (cleanPath === '/register') return { page: 'register' as const };
  if (cleanPath === '/admin-login') return { page: 'admin-login' as const };
  if (cleanPath === '/onboarding') return { page: 'onboarding' as const };
  if (cleanPath === '/dashboard') return { page: 'dashboard' as const };
  if (cleanPath === '/admin') return { page: 'admin' as const };

  return { page: 'landing' as const };
}

const RouterShell: React.FC = () => {
  const { user, profile, loading, isConfigured } = useAuth();
  const [locationState, setLocationState] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  const navigate = useCallback((to: string) => {
    const url = new URL(to, window.location.origin);
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
    setLocationState({ pathname: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const route = parseRoute(locationState.pathname, locationState.search);

  if (route.page === 'public-menu') {
    return (
      <PublicMenuPage
        slug={route.slug}
        tableParam={route.tableParam}
        onNavigate={navigate}
      />
    );
  }

  if (loading && isConfigured && (route.page === 'dashboard' || route.page === 'admin' || route.page === 'onboarding')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Loading your workspace...</p>
        </div>
      </div>
    );
  }

  if (route.page === 'login') {
    return <AuthPage mode="login" onNavigate={navigate} />;
  }

  if (route.page === 'register') {
    return <AuthPage mode="register" onNavigate={navigate} />;
  }

  if (route.page === 'admin-login') {
    return <AuthPage mode="admin-login" onNavigate={navigate} />;
  }

  if (route.page === 'onboarding') {
    if (!user && isConfigured) {
      return <AuthPage mode="login" onNavigate={navigate} />;
    }
    return <OnboardingWizard onNavigate={navigate} />;
  }

  if (route.page === 'dashboard') {
    if (!user && isConfigured) {
      return <AuthPage mode="login" onNavigate={navigate} />;
    }
    if (profile?.role === 'super_admin') {
      return <AdminPortal onNavigate={navigate} />;
    }
    return <OwnerDashboard onNavigate={navigate} />;
  }

  if (route.page === 'admin') {
    if (!user && isConfigured) {
      return <AuthPage mode="admin-login" onNavigate={navigate} />;
    }
    return <AdminPortal onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
};

export default function App() {
  return (
    <AuthProvider>
      <RouterShell />
    </AuthProvider>
  );
}
