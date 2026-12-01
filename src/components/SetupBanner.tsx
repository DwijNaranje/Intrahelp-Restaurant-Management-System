import React from 'react';
import { Database } from 'lucide-react';

interface SetupBannerProps {
  compact?: boolean;
}

export const SetupBanner: React.FC<SetupBannerProps> = ({ compact = false }) => {
  return (
    <div
      className={`bg-amber-50 border border-amber-200 rounded-xl ${
        compact ? 'p-4' : 'p-5'
      } text-amber-950`}
    >
      <div className="flex items-start gap-3">
        <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm font-semibold">Supabase connection required to load live data</p>
          <p className="text-xs text-amber-900/90 leading-relaxed">
            Set <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">VITE_SUPABASE_URL</code>{' '}
            and{' '}
            <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
              VITE_SUPABASE_ANON_KEY
            </code>{' '}
            in your environment variables, and run the SQL files in{' '}
            <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
              /supabase/migrations/
            </code>{' '}
            inside your Supabase SQL Editor.
          </p>
        </div>
      </div>
    </div>
  );
};
