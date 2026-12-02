import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Receipt, Search } from 'lucide-react';
import { fetchOrdersByTrackingTokens } from '../lib/dataService.ts';
import { isSupabaseConfigured } from '../lib/supabase.ts';
import {
  formatDateTimeIN,
  formatINR,
  ORDER_STATUS_META,
  type OrderHistorySummary,
} from '../types.ts';
import { useCart } from '../context/CartContext.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface OrderHistoryPageProps {
  onNavigate: (to: string) => void;
}

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({ onNavigate }) => {
  const { savedOrderTokens } = useCart();
  const [orders, setOrders] = useState<OrderHistorySummary[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState<string>('');

  const loadHistory = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    const tokens = savedOrderTokens.map((t) => t.tracking_token);
    if (tokens.length === 0) {
      setOrders([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchOrdersByTrackingTokens(tokens);
      setOrders(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load your order history.');
    } finally {
      setLoading(false);
    }
  }, [savedOrderTokens]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualToken.trim();
    if (!cleaned) return;
    const tokenPart = cleaned.includes('/order/')
      ? cleaned.split('/order/')[1].split(/[?#]/)[0]
      : cleaned;
    if (tokenPart) {
      onNavigate(`/order/${encodeURIComponent(tokenPart)}`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader currentPath="/order-history" onNavigate={onNavigate} />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#2E1638]">
            My Order History
          </h1>
          <p className="text-sm text-stone-600">
            Orders placed from this device are privately linked using your secure tracking tokens.
          </p>
        </div>

        {!isSupabaseConfigured && <SetupBanner reason="missing-env" />}

        {/* Tracking Token Lookup */}
        <form
          onSubmit={handleManualLookup}
          className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              placeholder="Have a tracking link or token from another device? Paste it here"
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white text-sm font-semibold shrink-0"
          >
            Track Order
          </button>
        </form>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading your recent orders…
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-stone-100 mx-auto flex items-center justify-center">
              <Receipt className="w-6 h-6 text-stone-500" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                No orders saved on this device yet
              </h2>
              <p className="text-sm text-stone-600 max-w-md mx-auto">
                Once you place a table order at Café Durga, it will appear here with live kitchen
                status and receipt details.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/menu')}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
            >
              Browse Digital Menu
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((ord) => (
              <div
                key={ord.order_id}
                className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-stone-300 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-[#2E1638]">
                      {ord.order_code}
                    </span>
                    <span
                      className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold border ${
                        ORDER_STATUS_META[ord.status].tone
                      }`}
                    >
                      {ORDER_STATUS_META[ord.status].label}
                    </span>
                  </div>
                  <p className="text-sm text-stone-700">
                    {ord.table_name || 'Counter'} · {ord.item_count}{' '}
                    {ord.item_count === 1 ? 'item' : 'items'} · {formatDateTimeIN(ord.created_at)}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <span className="font-display text-xl font-bold text-[#2E1638] tabular-nums">
                    {formatINR(ord.total_amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/order/${ord.tracking_token}`)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                  >
                    <span>View &amp; Track</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
};
