import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  Star,
  XCircle,
} from 'lucide-react';
import {
  fetchOrderByTrackingToken,
  submitPublicReview,
  subscribeToOrderTrackingBroadcast,
} from '../lib/dataService.ts';
import { isSupabaseConfigured } from '../lib/supabase.ts';
import { buildWhatsAppOrderMessage, buildWhatsAppUrl } from '../lib/whatsapp.ts';
import {
  formatDateTimeIN,
  formatINR,
  formatTimeIN,
  ORDER_STATUS_META,
  type OrderStatus,
  type TrackedOrderDetail,
} from '../types.ts';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface OrderTrackingPageProps {
  trackingToken: string;
  onNavigate: (to: string) => void;
}

const PROGRESS_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending', label: 'Pending' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
];

export const OrderTrackingPage: React.FC<OrderTrackingPageProps> = ({
  trackingToken,
  onNavigate,
}) => {
  const [order, setOrder] = useState<TrackedOrderDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Review state
  const [rating, setRating] = useState<number>(5);
  const [reviewName, setReviewName] = useState<string>('');
  const [comment, setComment] = useState<string>('');
  const [reviewSubmitting, setReviewSubmitting] = useState<boolean>(false);
  const [reviewSubmitted, setReviewSubmitted] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const loadOrder = useCallback(
    async (silent = false) => {
      if (!isSupabaseConfigured || !trackingToken) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const res = await fetchOrderByTrackingToken(trackingToken);
        setOrder(res);
        if (res && !reviewName) {
          setReviewName(res.customer_name);
        }
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load order details.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [trackingToken, reviewName]
  );

  useEffect(() => {
    void loadOrder(false);
  }, [loadOrder]);

  // Live broadcast subscription + polite 12s refresh fallback while order is active
  useEffect(() => {
    if (!isSupabaseConfigured || !trackingToken) return;
    const unsub = subscribeToOrderTrackingBroadcast(trackingToken, () => {
      void loadOrder(true);
    });
    const timer = window.setInterval(() => {
      if (order && !['completed', 'rejected', 'cancelled'].includes(order.status)) {
        void loadOrder(true);
      }
    }, 12000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [trackingToken, order, loadOrder]);

  const whatsappUrl = useMemo(() => {
    if (!order) return '';
    return buildWhatsAppUrl(order.whatsapp_number, buildWhatsAppOrderMessage(order, '₹'));
  }, [order]);

  const activeStepIndex = useMemo(() => {
    if (!order) return -1;
    return PROGRESS_STEPS.findIndex((s) => s.key === order.status);
  }, [order]);

  const isTerminalNegative = order?.status === 'rejected' || order?.status === 'cancelled';

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setReviewError(null);
    setReviewSubmitting(true);
    try {
      await submitPublicReview({
        trackingToken: order.tracking_token,
        customerName: reviewName.trim() || order.customer_name,
        rating,
        comment: comment.trim(),
      });
      setReviewSubmitted(true);
      setOrder((prev) => (prev ? { ...prev, has_review: true } : prev));
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader currentPath="/order" onNavigate={onNavigate} />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/order-history')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-[#2E1638]"
          >
            <ArrowLeft className="w-4 h-4" />
            My Order History
          </button>

          {order && (
            <button
              type="button"
              onClick={() => void loadOrder(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
          )}
        </div>

        {!isSupabaseConfigured && <SetupBanner reason="missing-env" />}

        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading live order status…
          </div>
        ) : errorMsg ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-800">
            {errorMsg}
          </div>
        ) : !order ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
            <h1 className="font-display text-2xl font-bold text-[#2E1638]">Order Not Found</h1>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              This tracking link may be invalid or from a different device. Check your Order History
              or return to the menu.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/menu')}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-[#15803D] text-white text-sm font-semibold hover:bg-[#166534]"
            >
              View Café Durga Menu
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Status Header Card */}
            <section className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
                    {order.order_code} · {order.table_name || 'Counter'}
                  </p>
                  <h1 className="font-display text-3xl font-bold text-[#2E1638]">
                    {ORDER_STATUS_META[order.status].label}
                  </h1>
                  <p className="text-sm text-stone-600">
                    {ORDER_STATUS_META[order.status].description}
                  </p>
                </div>

                <span
                  className={`inline-flex items-center px-3 py-1 rounded-md text-xs font-semibold border ${
                    ORDER_STATUS_META[order.status].tone
                  }`}
                >
                  {ORDER_STATUS_META[order.status].label}
                </span>
              </div>

              {/* 5-step visual timeline or negative status callout */}
              {isTerminalNegative ? (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3 text-sm text-red-900">
                  <XCircle className="w-5 h-5 text-red-600 shrink-0" />
                  <span>
                    This order was marked <strong>{order.status}</strong>. Please speak with a staff
                    member at Café Durga for assistance.
                  </span>
                </div>
              ) : (
                <div className="pt-2">
                  <div className="grid grid-cols-5 gap-2">
                    {PROGRESS_STEPS.map((step, idx) => {
                      const reached = idx <= activeStepIndex;
                      const current = idx === activeStepIndex;
                      return (
                        <div key={step.key} className="space-y-2">
                          <div
                            className={`h-2 rounded-full transition-colors ${
                              reached ? 'bg-[#15803D]' : 'bg-stone-200'
                            }`}
                          />
                          <p
                            className={`text-xs font-semibold truncate ${
                              current
                                ? 'text-[#2E1638]'
                                : reached
                                  ? 'text-[#15803D]'
                                  : 'text-stone-400'
                            }`}
                          >
                            {step.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Reopen WhatsApp Action */}
              {whatsappUrl && order.status === 'pending' && (
                <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-stone-600">
                    Need to resend your order message to Café Durga&apos;s WhatsApp?
                  </p>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Open WhatsApp Message</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </a>
                </div>
              )}
            </section>

            {/* Receipt & Timeline Grid */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              <section className="md:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                <h2 className="font-semibold text-stone-900">Order Summary</h2>
                <div className="text-xs text-stone-500 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Customer: {order.customer_name}</span>
                  {order.customer_phone && <span>Mobile: {order.customer_phone}</span>}
                  <span>Placed: {formatDateTimeIN(order.created_at)}</span>
                </div>

                <div className="divide-y divide-stone-100 border-t border-stone-100 pt-2">
                  {order.items.map((item, idx) => (
                    <div
                      key={`${item.menu_item_id}-${idx}`}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="text-stone-800">
                        <span className="font-semibold tabular-nums">{item.quantity}×</span>{' '}
                        {item.name}
                        {item.is_extra_charge && (
                          <span className="ml-1.5 text-xs text-stone-500">(Extra)</span>
                        )}
                      </span>
                      <span className="font-medium text-stone-900 tabular-nums">
                        {formatINR(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>

                {order.special_instructions && (
                  <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 text-xs text-stone-700">
                    <strong>Note:</strong> {order.special_instructions}
                  </div>
                )}

                <div className="border-t border-stone-200 pt-3 space-y-1 text-sm">
                  {order.extras_amount > 0 && (
                    <>
                      <div className="flex justify-between text-stone-600">
                        <span>Dishes Subtotal</span>
                        <span className="tabular-nums">{formatINR(order.subtotal_amount)}</span>
                      </div>
                      <div className="flex justify-between text-stone-600">
                        <span>Extras</span>
                        <span className="tabular-nums">{formatINR(order.extras_amount)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center pt-1">
                    <span className="font-semibold text-stone-900">Grand Total</span>
                    <span className="font-display text-xl font-bold text-[#2E1638] tabular-nums">
                      {formatINR(order.total_amount)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="md:col-span-5 bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                <h2 className="font-semibold text-stone-900">Status Updates</h2>
                {order.status_history && order.status_history.length > 0 ? (
                  <ol className="space-y-4">
                    {order.status_history.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-3">
                        <Clock className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-stone-900">
                            {ORDER_STATUS_META[entry.new_status]?.label ?? entry.new_status}
                          </p>
                          <p className="text-xs text-stone-500 tabular-nums">
                            {formatTimeIN(entry.created_at)}
                          </p>
                          {entry.note && (
                            <p className="text-xs text-stone-600 mt-0.5">{entry.note}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-stone-500">Order created at {formatTimeIN(order.created_at)}.</p>
                )}
              </section>
            </div>

            {/* Inline Review Submission for Eligible Orders */}
            {!order.has_review && !reviewSubmitted ? (
              <section className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                    How was your experience at Café Durga?
                  </h2>
                  <p className="text-sm text-stone-600">
                    Share a rating and quick review for order {order.order_code}. Published reviews
                    appear after owner approval.
                  </p>
                </div>

                <form onSubmit={handleReviewSubmit} className="space-y-4 max-w-xl">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        aria-label={`Rate ${star} out of 5 stars`}
                        className="p-1 focus:outline-none"
                      >
                        <Star
                          className={`w-7 h-7 transition-colors ${
                            star <= rating
                              ? 'fill-[#EAB308] text-[#EAB308]'
                              : 'text-stone-300 hover:text-stone-400'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="ml-2 text-sm font-semibold text-stone-700 tabular-nums">
                      {rating} / 5
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Display Name
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={reviewName}
                        onChange={(e) => setReviewName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Your Review (Optional)
                    </label>
                    <textarea
                      rows={3}
                      maxLength={400}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Tell us about the food, cold coffee, service, or ambience..."
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm resize-none"
                    />
                  </div>

                  {reviewError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                      {reviewError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={reviewSubmitting}
                    className="inline-flex items-center px-5 py-2.5 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] disabled:bg-stone-300 text-white text-sm font-semibold"
                  >
                    {reviewSubmitting ? 'Submitting Review…' : 'Submit Review'}
                  </button>
                </form>
              </section>
            ) : (
              <section className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex items-center gap-3 text-sm text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
                <span>
                  Thank you! Your review for {order.order_code} has been recorded and will be visible
                  publicly once approved by the owner.
                </span>
              </section>
            )}
          </div>
        )}
      </main>

      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
};
