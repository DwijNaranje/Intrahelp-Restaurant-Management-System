import React, { useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import { useCart } from '../context/CartContext.tsx';

interface SiteHeaderProps {
  currentPath: string;
  logoUrl?: string;
  restaurantName?: string;
  onNavigate: (to: string) => void;
}

export const SiteHeader: React.FC<SiteHeaderProps> = ({
  currentPath,
  logoUrl,
  restaurantName = 'Café Durga',
  onNavigate,
}) => {
  const { totalQuantity } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (to: string, hashId?: string) => {
    setMobileOpen(false);
    if (hashId && currentPath === '/') {
      const el = document.getElementById(hashId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    onNavigate(to);
    if (hashId) {
      setTimeout(() => {
        const el = document.getElementById(hashId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  };

  const navLinkClass = (active: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
      active
        ? 'text-[#15803D] border-b-2 border-[#15803D]'
        : 'text-stone-700 hover:text-[#2E1638]'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-[#FAF9F6]/95 backdrop-blur-sm border-b border-stone-200/80 no-print">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand mark (single line) */}
        <button
          type="button"
          onClick={() => handleLink('/')}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] rounded-lg"
        >
          <BrandMark logoUrl={logoUrl} name={restaurantName} />
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => handleLink('/')}
            className={navLinkClass(currentPath === '/')}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => handleLink('/menu')}
            className={navLinkClass(currentPath === '/menu')}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => handleLink('/', 'about-section')}
            className={navLinkClass(false)}
          >
            About Us
          </button>
          <button
            type="button"
            onClick={() => handleLink('/reviews')}
            className={navLinkClass(currentPath === '/reviews')}
          >
            Reviews
          </button>
          <button
            type="button"
            onClick={() => handleLink('/', 'contact-section')}
            className={navLinkClass(false)}
          >
            Contact
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {totalQuantity > 0 && currentPath !== '/cart' ? (
            <button
              type="button"
              onClick={() => handleLink('/cart')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">Cart ({totalQuantity})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleLink('/menu')}
              className="hidden sm:inline-flex items-center px-4 py-2 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              View Menu
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-stone-700 hover:bg-stone-200/70"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-white border-t border-stone-200 px-4 py-3 space-y-1">
          {[
            { label: 'Home', to: '/' },
            { label: 'Digital Menu', to: '/menu' },
            { label: 'Cart & Checkout', to: '/cart' },
            { label: 'My Orders', to: '/order-history' },
            { label: 'Customer Reviews', to: '/reviews' },
            { label: 'Staff Access', to: '/login' },
          ].map((item) => (
            <button
              key={item.to}
              type="button"
              onClick={() => handleLink(item.to)}
              className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                currentPath === item.to
                  ? 'bg-emerald-50 text-[#15803D]'
                  : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
};
