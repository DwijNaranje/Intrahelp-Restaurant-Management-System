import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MessageSquareQuote, Star } from 'lucide-react';
import {
  fetchOrdersByTrackingTokens,
  fetchPublicRestaurantMenu,
  submitPublicReview,
} from '../lib/dataService.ts';
import { isSchemaNotInitializedError, isSupabaseConfigured } from '../lib/supabase.ts';
import {
  CAFE_DURGA_SLUG,
  formatDateIN,
  type OrderHistorySummary,
  type PublicMenuResponse,
} from '../types.ts';
import { useCart } from '../context/CartContext.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface ReviewsPageProps {
  onNavigate: (to: string) => void;
}

export const ReviewsPage: React.FC<ReviewsPageProps> = ({ onNavigate }) => {
  const { savedOrderTokens } = useCart();
  const [menuData, setMenuData] = useState<PublicMenuResponse | null>(null);
  const [eligibleOrders, setEligibleOrders] = useState<OrderHistorySummary[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);

  const [selectedToken, setSelectedToken] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitSuccess, setSubmitSuccess] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [menuRes, historyRes] = await Promise.all([
        fetchPublicRestaurantMenu(CAFE_DURGA_SLUG, null),
        savedOrderTokens.length > 0
          ? fetchOrdersByTrackingTokens(savedOrderTokens.map((t) => t.tracking_token))
          : Promise.resolve([]),
      ]);
      setMenuData(menuRes);
      const reviewable = historyRes.filter((o) => !o.has_review);
      setEligibleOrders(reviewable);
      if (reviewable.length > 0 && !selectedToken) {
        setSelectedToken(reviewable[0].tracking_token);
        setCustomerName(reviewable[0].customer_name);
      }
      setSchemaMissing(false);
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (isSchemaNotInitializedError(e)) setSchemaMissing(true);
    } finally {
      setLoading(false);
    }
  }, [savedOrderTokens, selectedToken]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const handleSelectOrder = (token: string) => {
    setSelectedToken(token);
    const match = eligibleOrders.find((o) => o.tracking_token === token);
    if (match) setCustomerName(match.customer_name);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedToken) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await submitPublicReview({
        trackingToken: selectedToken,
        customerName: customerName.trim(),
        rating,
        comment: comment.trim(),
      });
      setSubmitSuccess(true);
      setComment('');
      setEligibleOrders((prev) => prev.filter((o) => o.tracking_token !== selectedToken));
      setSelectedToken('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setSubmitting(false);
    }
  };

  const summary = menuData?.reviews_summary;
  const approvedReviews = summary?.approved ?? [];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader
        currentPath="/reviews"
        logoUrl={menuData?.restaurant?.logo_url}
        restaurantName={menuData?.restaurant?.name || 'Café Durga'}
        onNavigate={onNavigate}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        {!isSupabaseConfigured && <SetupBanner reason="missing-env" />}
        {schemaMissing && (
          <SetupBanner reason="missing-schema" onRetry={() => void loadReviews()} />
        )}

        {/* Header & Rating Summary */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-b border-stone-200 pb-8">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#15803D]">
              Verified Dining Feedback
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#2E1638]">
              Guest Reviews — Café Durga
            </h1>
            <p className="text-sm text-stone-600 max-w-xl">
              Every review is tied to a real Café Durga order and reviewed by our team before
              publication.
            </p>
          </div>

          {summary && summary.total_reviews > 0 && (
            <div className="bg-white border border-stone-200 rounded-2xl px-6 py-4 flex items-center gap-4 shrink-0">
              <div className="font-display text-4xl font-bold text-[#2E1638] tabular-nums">
                {Number(summary.average_rating).toFixed(1)}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`w-4 h-4 ${
                        s <= Math.round(Number(summary.average_rating))
                          ? 'fill-[#EAB308] text-[#EAB308]'
                          : 'text-stone-300'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-xs text-stone-500 tabular-nums">
                  Based on {summary.total_reviews}{' '}
                  {summary.total_reviews === 1 ? 'approved review' : 'approved reviews'}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Eligible Order Review Submission */}
        {submitSuccess && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex items-center gap-3 text-sm text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
            <span>
              Thank you for sharing your review! It has been sent to the Café Durga owner for
              approval.
            </span>
          </div>
        )}

        {eligibleOrders.length > 0 && (
          <section className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                Write a Review for Your Recent Order
              </h2>
              <p className="text-sm text-stone-600">
                Select one of your recent Café Durga orders below to leave verified feedback.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 max-w-xl">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Eligible Order
                </label>
                <select
                  value={selectedToken}
                  onChange={(e) => handleSelectOrder(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm"
                >
                  {eligibleOrders.map((ord) => (
                    <option key={ord.tracking_token} value={ord.tracking_token}>
                      {ord.order_code} · {ord.table_name || 'Counter'} ·{' '}
                      {formatDateIN(ord.created_at)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Your Rating</label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setRating(s)}
                      aria-label={`Rate ${s} stars`}
                      className="p-1"
                    >
                      <Star
                        className={`w-7 h-7 ${
                          s <= rating ? 'fill-[#EAB308] text-[#EAB308]' : 'text-stone-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Your Name</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Review Comment
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share what you enjoyed most at Café Durga..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm resize-none"
                />
              </div>

              {submitError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !selectedToken}
                className="inline-flex items-center px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 text-white text-sm font-semibold"
              >
                {submitting ? 'Submitting…' : 'Submit Verified Review'}
              </button>
            </form>
          </section>
        )}

        {/* Approved Reviews List */}
        {loading ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            Loading approved guest reviews…
          </div>
        ) : approvedReviews.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-3">
            <MessageSquareQuote className="w-8 h-8 text-stone-400 mx-auto" />
            <h2 className="font-display text-2xl font-bold text-[#2E1638]">
              No published reviews yet
            </h2>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Be the first guest to dine at Café Durga – Hinjawadi Branch and share your review from
              your order confirmation page.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/menu')}
              className="inline-flex items-center px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
            >
              Explore Menu
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {approvedReviews.map((rev) => (
              <article
                key={rev.id}
                className="bg-white border border-stone-200 rounded-2xl p-6 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= rev.rating ? 'fill-[#EAB308] text-[#EAB308]' : 'text-stone-200'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-stone-500 tabular-nums">
                    {formatDateIN(rev.created_at)}
                  </span>
                </div>
                {rev.comment && (
                  <p className="text-sm text-stone-700 leading-relaxed">{rev.comment}</p>
                )}
                <p className="text-xs font-semibold text-[#2E1638] pt-1">— {rev.customer_name}</p>
              </article>
            ))}
          </div>
        )}
      </main>

      <SiteFooter restaurant={menuData?.restaurant} onNavigate={onNavigate} />
    </div>
  );
};
