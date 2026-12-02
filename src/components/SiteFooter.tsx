import React from 'react';
import { BrandMark } from './BrandMark.tsx';
import { isSafeHttpUrl, type PublicMenuResponse } from '../types.ts';

interface SiteFooterProps {
  restaurant?: PublicMenuResponse['restaurant'];
  onNavigate: (to: string) => void;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({ restaurant, onNavigate }) => {
  const primaryPhone = restaurant?.contact_number || '9090149595';
  const secondaryPhone = restaurant?.secondary_contact_number || '7770013030';
  const branch = restaurant?.branch_name || 'Hinjawadi Branch';
  const address = restaurant?.address || 'Hinjawadi, Pune, Maharashtra';

  return (
    <footer className="bg-[#2E1638] text-stone-200 mt-20 no-print">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="md:col-span-2 space-y-3">
          <BrandMark logoUrl={restaurant?.logo_url} name={restaurant?.name || 'Café Durga'} darkSurface />
          <p className="text-sm text-purple-100/80 max-w-md leading-relaxed">
            {branch}, {restaurant?.city || 'Pune'}, {restaurant?.state || 'Maharashtra'}. Freshly
            brewed beverages, South Indian classics, Pav Bhaji, Thalis, sandwiches, and Chinese
            favourites served straight to your table.
          </p>
          <p className="text-xs text-purple-200/70">{address}</p>
        </div>

        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#FACC15]">Explore</h3>
          <ul className="space-y-2 text-sm text-purple-100/85">
            <li>
              <button type="button" onClick={() => onNavigate('/')} className="hover:text-white">
                Home
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/menu')} className="hover:text-white">
                Digital Menu
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('/order-history')}
                className="hover:text-white"
              >
                My Order History
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('/reviews')}
                className="hover:text-white"
              >
                Customer Reviews
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('/owner-login')}
                className="hover:text-white"
              >
                Owner Login
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('/manager_login')}
                className="hover:text-white"
              >
                Manager Login
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#FACC15]">Contact &amp; Links</h3>
          <ul className="space-y-2 text-sm text-purple-100/85 tabular-nums">
            <li>
              <a href={`tel:${primaryPhone}`} className="hover:text-white">
                {primaryPhone}
              </a>
            </li>
            {secondaryPhone && (
              <li>
                <a href={`tel:${secondaryPhone}`} className="hover:text-white">
                  {secondaryPhone}
                </a>
              </li>
            )}
            {restaurant?.opening_hours && (
              <li className="text-xs text-purple-200/75">{restaurant.opening_hours}</li>
            )}
            {isSafeHttpUrl(restaurant?.google_maps_url) && (
              <li>
                <a
                  href={restaurant?.google_maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
                >
                  Open in Google Maps
                </a>
              </li>
            )}
            <li className="flex items-center gap-4 pt-1">
              {isSafeHttpUrl(restaurant?.instagram_url) && (
                <a
                  href={restaurant?.instagram_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-purple-100 hover:text-white underline underline-offset-2"
                >
                  Instagram
                </a>
              )}
              {isSafeHttpUrl(restaurant?.facebook_url) && (
                <a
                  href={restaurant?.facebook_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-purple-100 hover:text-white underline underline-offset-2"
                >
                  Facebook
                </a>
              )}
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-purple-200/70">
          <span>
            © {new Date().getFullYear()} {restaurant?.name || 'Café Durga'} — {branch}. All rights
            reserved.
          </span>
          <span>Café Durga – Hinjawadi Branch · Pune, Maharashtra</span>
        </div>
      </div>
    </footer>
  );
};
