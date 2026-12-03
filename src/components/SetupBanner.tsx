import React from 'react';
import { Database, RefreshCw } from 'lucide-react';

interface SetupBannerProps {
  reason?: 'missing-env' | 'missing-schema';
  compact?: boolean;
  onRetry?: () => void;
}

export const SetupBanner: React.FC<SetupBannerProps> = ({
  reason = 'missing-env',
  compact = false,
  onRetry,
}) => {
  const isSchema = reason === 'missing-schema';

  return (
    <div
      className={`bg-amber-50 border border-amber-200 rounded-xl ${
        compact ? 'p-4' : 'p-5'
      } text-amber-950`}
    >
      <div className="flex items-start gap-3">
        <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm font-semibold">
            {isSchema
              ? 'Supabase is connected — run the Café Durga SQL migrations to load live data'
              : 'Connect your Supabase project to activate live menu, orders & dashboards'}
          </p>
          {isSchema ? (
            <div className="text-xs text-amber-900 leading-relaxed space-y-1.5">
              <p>
                Run these 8 non-destructive SQL files in exact order inside your Supabase Dashboard
                → <strong>SQL Editor</strong>:
              </p>
              <ol className="list-decimal list-inside font-mono text-[11px] space-y-0.5">
                <li>supabase/migrations/001_cafe_durga_schema.sql</li>
                <li>supabase/migrations/002_cafe_durga_rls_and_rpcs.sql</li>
                <li>supabase/migrations/003_cafe_durga_storage.sql</li>
                <li>supabase/migrations/004_cafe_durga_seed.sql</li>
                <li>supabase/migrations/005_single_restaurant_cafe_durga.sql</li>
                <li>supabase/migrations/006_remove_subscription_dependency.sql</li>
                <li>supabase/migrations/007_rbac_and_staff_management.sql</li>
                <li>supabase/migrations/008_super_admin_only_staff_assignment.sql</li>
              </ol>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-900 text-white text-xs font-semibold hover:bg-amber-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Connection
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-amber-900 leading-relaxed">
              Configure <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">VITE_SUPABASE_URL</code>{' '}
              and <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code>{' '}
              in your environment variables, then execute the migrations in{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">/supabase/migrations/</code>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
