import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext.tsx';
import { CartProvider } from './context/CartContext.tsx';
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

function getCurrentRoute(): RouteState {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '' };
  }
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

const RouterShell: React.FC = () => {
  const [route, setRoute] = useState<RouteState>(getCurrentRoute);

  const navigate = useCallback((to: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(to, window.location.origin);
    const nextPath = url.pathname || '/';
    const nextSearch = url.search || '';
    if (nextPath !== window.location.pathname || nextSearch !== window.location.search) {
      window.history.pushState({}, '', `${nextPath}${nextSearch}`);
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

  // Protected role dashboards
  if (path === '/owner') {
    return <OwnerDashboard onNavigate={navigate} />;
  }

  if (path === '/manager') {
    return <ManagerDashboard onNavigate={navigate} />;
  }

  if (path === '/admin') {
    return <AdminPortal onNavigate={navigate} />;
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
