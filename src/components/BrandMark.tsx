import React from 'react';
import { isSafeHttpUrl } from '../types.ts';

interface BrandMarkProps {
  logoUrl?: string;
  name?: string;
  darkSurface?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  logoUrl,
  name = 'Café Durga',
  darkSurface = false,
}) => {
  const hasCustomLogo = isSafeHttpUrl(logoUrl);

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      {hasCustomLogo ? (
        <img
          src={logoUrl}
          alt={name}
          referrerPolicy="no-referrer"
          className="w-8 h-8 rounded-lg object-cover border border-emerald-700/20"
        />
      ) : (
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="36" height="36" rx="9" fill="#15803D" />
          <circle cx="18" cy="18" r="13" stroke="#FACC15" strokeWidth="1.75" />
          <path
            d="M12.5 14.5H22.5V19.5C22.5 22.2614 20.2614 24.5 17.5 24.5C14.7386 24.5 12.5 22.2614 12.5 19.5V14.5Z"
            fill="#FACC15"
          />
          <path
            d="M22.5 15.8H24.2C25.3 15.8 26.1 16.6 26.1 17.7C26.1 18.8 25.3 19.6 24.2 19.6H22.5"
            stroke="#FACC15"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M15.5 11.8C15.5 10.7 16.3 10.2 16.3 9.3M19 11.8C19 10.7 19.8 10.2 19.8 9.3"
            stroke="#FEF08A"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )}
      <span
        className={`font-display text-lg font-bold tracking-tight whitespace-nowrap ${
          darkSurface ? 'text-white' : 'text-[#2E1638]'
        }`}
      >
        {name}
      </span>
    </span>
  );
};
