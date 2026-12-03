import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { CartProvider } from './context/CartContext.tsx';
import { evaluateDashboardAccess, type DashboardRoute } from './lib/authRouting.ts';
import { SetupBanner } from './components/SetupBanner.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MenuPage } from './pages/MenuPage.tsx';
import { CartPage } from './pages/CartPage.tsx';
import { OrderTrackingPage } from './pages/OrderTrackingPage.tsx';
import { OrderHistoryPage } from './pages/OrderHistoryPage.tsx';
import { ReviewsPage } from './pages/ReviewsPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { AdminLoginPage } from './pages/AdminLoginPage.tsx';
import { RegisterOwnerPage } from './pages/RegisterOwnerPage.tsx';
import { OwnerLoginPage } from './pages/OwnerLoginPage.tsx';
import { ManagerLoginPage } from './pages/ManagerLoginPage.tsx';
import { OwnerDashboard } from './pages/OwnerDashboard.tsx';
import { ManagerDashboard } from './pages/ManagerDashboard.tsx';
import { AdminPortal } from './pages/AdminPortal.tsx';

interface RouteState {
  pathname: string;
  search: string;
}

interface NavigateOptions {
  replace?: boolean;
}

function getCurrentRoute(): RouteState {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '' };
  }
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

interface ProtectedDashboardRouteProps {
  targetRoute: DashboardRoute;
  onNavigate: (to: string, options?: NavigateOptions) => void;
  children: React.ReactNode;
}

/**
 * Centralized strict RBAC route guard for /admin, /owner, and /manager.
 * - Never renders protected dashboard content while auth state is loading or unauthorized.
 * - Redirects unauthenticated visitors to the matching role login page.
 * - Redirects authenticated users visiting another role's dashboard straight to their own dashboard.
 * - Signs out and redirects users with revoked/inactive access or unassigned ownership.
 */
const ProtectedDashboardRoute: React.FC<ProtectedDashboardRouteProps> = ({
  targetRoute,
  onNavigate,
  children,
}) => {
  const {
    profile,
    memberships,
    cafeDurgaOwnerId,
    loading,
    isConfigured,
    schemaNeedsMigration,
    setAccessError,
    signOut,
  } = useAuth();

  const decision = evaluateDashboardAccess(targetRoute, profile, memberships, cafeDurgaOwnerId);

  useEffect(() => {
    if (loading || !isConfigured || schemaNeedsMigration) return;
    if (decision.status === 'allow') return;

    if (decision.status === 'redirect_own_dashboard') {
      onNavigate(decision.to, { replace: true });
      return;
    }

    if (decision.shouldSignOut) {
      const errToPreserve = decision.error ?? null;
      void signOut().finally(() => {
        if (errToPreserve) {
          setAccessError(errToPreserve);
        }
        onNavigate(decision.to, { replace: true });
      });
      return;
    }

    onNavigate(decision.to, { replace: true });
  }, [loading, isConfigured, schemaNeedsMigration, decision, onNavigate, signOut, setAccessError]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-stone-600">
        Verifying Café Durga access permissions…
      </div>
    );
  }

  if (!isConfigured || schemaNeedsMigration) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-6 max-w-2xl mx-auto space-y-4">
        <SetupBanner reason={!isConfigured ? 'missing-env' : 'missing-schema'} />
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2 rounded-lg bg-[#2E1638] text-white text-sm font-semibold"
        >
          Back to Website
        </button>
      </div>
    );
  }

  if (decision.status !== 'allow') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-sm text-stone-600">
        Redirecting to your authorized portal…
      </div>
    );
  }

  return <>{children}</>;
};

const RouterShell: React.FC = () => {
  const [route, setRoute] = useState<RouteState>(getCurrentRoute);

  const navigate = useCallback((to: string, options?: NavigateOptions) => {
    if (typeof window === 'undefined') return;
    const url = new URL(to, window.location.origin);
    const nextPath = url.pathname || '/';
    const nextSearch = url.search || '';
    if (nextPath !== window.location.pathname || nextSearch !== window.location.search) {
      if (options?.replace) {
        window.history.replaceState({}, '', `${nextPath}${nextSearch}`);
      } else {
        window.history.pushState({}, '', `${nextPath}${nextSearch}`);
      }
    }
    setRoute({ pathname: nextPath, search: nextSearch });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(getCurrentRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const path = route.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(route.search);

  // Customer routes
  if (path === '/') {
    return <HomePage onNavigate={navigate} />;
  }

  if (path === '/menu') {
    return (
      <MenuPage
        restaurantParam={params.get('restaurant')}
        tableParam={params.get('table')}
        initialCategory={params.get('category')}
        onNavigate={navigate}
      />
    );
  }

  if (path === '/cart') {
    return <CartPage onNavigate={navigate} />;
  }

  if (path.startsWith('/order/')) {
    const token = decodeURIComponent(path.slice('/order/'.length));
    return <OrderTrackingPage trackingToken={token} onNavigate={navigate} />;
  }

  if (path === '/order-history') {
    return <OrderHistoryPage onNavigate={navigate} />;
  }

  if (path === '/reviews') {
    return <ReviewsPage onNavigate={navigate} />;
  }

  // Dedicated role authentication & registration routes
  if (path === '/admin_login') {
    return <AdminLoginPage onNavigate={navigate} />;
  }

  if (path === '/regsiter_owner' || path === '/register_owner') {
    return <RegisterOwnerPage onNavigate={navigate} />;
  }

  if (path === '/owner-login') {
    return <OwnerLoginPage onNavigate={navigate} />;
  }

  if (path === '/manager_login') {
    return <ManagerLoginPage onNavigate={navigate} />;
  }

  if (path === '/login') {
    return <LoginPage onNavigate={navigate} />;
  }

  // Centralized strictly protected role dashboards
  if (path === '/owner') {
    return (
      <ProtectedDashboardRoute targetRoute="/owner" onNavigate={navigate}>
        <OwnerDashboard onNavigate={navigate} />
      </ProtectedDashboardRoute>
    );
  }

  if (path === '/manager') {
    return (
      <ProtectedDashboardRoute targetRoute="/manager" onNavigate={navigate}>
        <ManagerDashboard onNavigate={navigate} />
      </ProtectedDashboardRoute>
    );
  }

  if (path === '/admin') {
    return (
      <ProtectedDashboardRoute targetRoute="/admin" onNavigate={navigate}>
        <AdminPortal onNavigate={navigate} />
      </ProtectedDashboardRoute>
    );
  }

  return <HomePage onNavigate={navigate} />;
};

export function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <RouterShell />
      </CartProvider>
    </AuthProvider>
  );
}

export default App;
