import React from 'react';
import type { FoodType } from '../types.ts';

interface VegBadgeProps {
  type: FoodType;
  showLabel?: boolean;
}

export const VegBadge: React.FC<VegBadgeProps> = ({ type, showLabel = false }) => {
  const config =
    type === 'non_veg'
      ? { border: 'border-red-600', fill: 'bg-red-600', label: 'Non-Veg' }
      : type === 'egg'
        ? { border: 'border-amber-600', fill: 'bg-amber-600', label: 'Egg' }
        : { border: 'border-emerald-700', fill: 'bg-emerald-700', label: 'Veg' };

  return (
    <span className="inline-flex items-center gap-1.5" title={config.label}>
      <span
        className={`w-3.5 h-3.5 rounded-[3px] border-[1.5px] ${config.border} inline-flex items-center justify-center shrink-0 bg-white`}
        aria-label={config.label}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${config.fill}`} />
      </span>
      {showLabel && <span className="text-xs text-stone-600 font-medium">{config.label}</span>}
    </span>
  );
};
