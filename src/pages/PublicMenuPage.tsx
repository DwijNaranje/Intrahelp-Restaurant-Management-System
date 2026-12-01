import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageSquare,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Star,
  Store,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  fetchPublicMenu,
  placePublicOrder,
  submitPublicReview,
} from '../lib/dataService.ts';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
  generateIdempotencyKey,
} from '../lib/whatsapp.ts';
import {
  formatINR,
  isSafeImageUrl,
  type CartLine,
  type PlacedOrderResult,
  type PublicMenuItem,
  type PublicMenuResponse,
} from '../types.ts';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface PublicMenuPageProps {
  slug: string;
  tableParam: string | null;
  onNavigate: (to: string) => void;
}

const VegIndicator: React.FC<{ foodType: 'veg' | 'non_veg' }> = ({ foodType }) => (
  <span
    aria-label={foodType === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}
    title={foodType === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}
    className={`inline-flex items-center justify-center w-4 h-4 rounded-[3px] border shrink-0 ${
      foodType === 'veg' ? 'border-emerald-700' : 'border-red-700'
    }`}
  >
    <span
      className={`w-2 h-2 rounded-full ${
        foodType === 'veg' ? 'bg-emerald-700' : 'bg-red-700'
      }`}
    />
  </span>
);

export const PublicMenuPage: React.FC<PublicMenuPageProps> = ({
  slug,
  tableParam,
  onNavigate,
}) => {
  const { isConfigured } = useAuth();
  const [menuData, setMenuData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Browse state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [featuredOnly, setFeaturedOnly] = useState(false);

  // Cart & checkout state
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey('ord'));
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Placed order + WhatsApp confirmation state
  const [placedOrder, setPlacedOrder] = useState<{
    result: PlacedOrderResult;
    whatsappMessage: string;
    whatsappUrl: string;
  } | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);

  // Post-order review state
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetchPublicMenu(slug, tableParam)
      .then((res) => {
        if (active) setMenuData(res);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load menu.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, tableParam, isConfigured]);

  const categories = menuData?.categories ?? [];
  const items = menuData?.items ?? [];

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategoryId !== 'all' && item.category_id !== selectedCategoryId) return false;
      if (vegOnly && item.food_type !== 'veg') return false;
      if (featuredOnly && !item.is_featured) return false;
      if (q) {
        const hay = `${item.name} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCategoryId, vegOnly, featuredOnly, searchQuery]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, PublicMenuItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.category_id) ?? [];
      list.push(item);
      map.set(item.category_id, list);
    }
    return categories
      .map((cat) => ({ category: cat, items: map.get(cat.id) ?? [] }))
      .filter((group) => group.items.length > 0);
  }, [categories, filteredItems]);

  const cartLines = useMemo(() => Object.values(cart), [cart]);
  const totalItemCount = useMemo(
    () => cartLines.reduce((sum, line) => sum + line.quantity, 0),
    [cartLines]
  );
  const grandTotal = useMemo(
    () => cartLines.reduce((sum, line) => sum + Number(line.item.price) * line.quantity, 0),
    [cartLines]
  );

  // Rotate idempotency key whenever the cart contents change so a fresh order gets a new key,
  // while repeated clicks on the exact same cart reuse the same key to prevent duplicates.
  const updateCartItem = (item: PublicMenuItem, delta: number) => {
    if (!item.is_available && delta > 0) return;
    setOrderError(null);
    setIdempotencyKey(generateIdempotencyKey('ord'));
    setCart((prev) => {
      const existing = prev[item.id];
      const nextQty = (existing?.quantity ?? 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return {
        ...prev,
        [item.id]: { item, quantity: Math.min(99, nextQty) },
      };
    });
  };

  const removeCartItem = (itemId: string) => {
    setOrderError(null);
    setIdempotencyKey(generateIdempotencyKey('ord'));
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingOrder) return;
    setOrderError(null);

    if (cartLines.length === 0) {
      setOrderError('Your cart is empty.');
      return;
    }

    const cleanName = customerName.trim();
    if (cleanName.length < 2) {
      setOrderError('Please enter your name so the kitchen knows who ordered.');
      return;
    }

    if (menuData?.settings?.require_customer_phone && customerPhone.trim().length < 7) {
      setOrderError('Please enter your mobile number.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const result = await placePublicOrder({
        restaurantSlug: slug,
        tableParam,
        customerName: cleanName,
        customerPhone: customerPhone.trim(),
        specialInstructions: specialInstructions.trim(),
        items: cartLines.map((line) => ({
          menu_item_id: line.item.id,
          quantity: line.quantity,
        })),
        idempotencyKey,
      });

      const whatsappMessage = buildWhatsAppOrderMessage({
        headerPrefix: result.whatsapp_order_prefix,
        restaurantName: result.restaurant_name,
        tableName: result.table_name,
        orderCode: result.order_code,
        customerName: result.customer_name,
        customerPhone: result.customer_phone,
        specialInstructions: result.special_instructions,
        items: result.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: Number(i.unit_price),
          lineTotal: Number(i.line_total),
        })),
        totalAmount: Number(result.total_amount),
        currencySymbol: menuData?.settings?.currency_symbol || '₹',
      });

      const whatsappUrl = buildWhatsAppOrderUrl(result.whatsapp_number, whatsappMessage);

      setPlacedOrder({ result, whatsappMessage, whatsappUrl });
      setCart({});
      setCartOpen(false);
      setIdempotencyKey(generateIdempotencyKey('ord'));

      // Launch WhatsApp safely via synthetic anchor click (works better than window.open in mobile/iframe)
      try {
        const a = document.createElement('a');
        a.href = whatsappUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch {
        // Explicit confirmation button remains visible below
      }
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Failed to place order.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCopyWhatsAppMessage = async () => {
    if (!placedOrder) return;
    try {
      await navigator.clipboard.writeText(placedOrder.whatsappMessage);
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placedOrder || submittingReview) return;
    setReviewError(null);
    setSubmittingReview(true);
    try {
      await submitPublicReview({
        restaurantSlug: slug,
        orderId: placedOrder.result.order_id,
        customerName: placedOrder.result.customer_name,
        rating,
        comment: reviewComment,
      });
      setReviewSubmitted(true);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  // --- Unconfigured Supabase state ---
  if (!isConfigured) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full space-y-4">
          <SetupBanner />
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="w-full py-3 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl"
          >
            Back to Intrahelp Home
          </button>
        </div>
      </div>
    );
  }

  // --- Loading state ---
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2.5">
          <div className="w-8 h-8 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Opening digital menu...</p>
        </div>
      </div>
    );
  }

  // --- Error / Unavailable / Expired states ---
  if (loadError || !menuData || menuData.status !== 'ok' || !menuData.restaurant) {
    const status = menuData?.status;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="font-heading text-xl font-bold text-slate-950">
            {status === 'subscription_expired'
              ? 'Digital Menu Temporarily Paused'
              : status === 'inactive'
                ? 'Restaurant Currently Closed'
                : 'Menu Not Found'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {loadError ||
              (status === 'subscription_expired'
                ? `${menuData?.restaurant?.name || 'This restaurant'}'s digital menu is paused while their subscription is being renewed. Please ask the restaurant staff to take your order.`
                : status === 'inactive'
                  ? `${menuData?.restaurant?.name || 'This restaurant'} is not accepting digital QR orders right now.`
                  : 'We could not find a restaurant menu at this QR link. Please scan the table QR code again or ask staff.')}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg"
          >
            Go to Intrahelp
          </button>
        </div>
      </div>
    );
  }

  const restaurant = menuData.restaurant;
  const settings = menuData.settings;
  const reviewsSummary = menuData.reviews_summary;

  // --- Order Confirmation & WhatsApp Handoff Screen ---
  if (placedOrder) {
    const { result, whatsappMessage, whatsappUrl } = placedOrder;
    return (
      <div className="min-h-screen bg-slate-50 py-8 px-4">
        <div className="max-w-lg mx-auto space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Check className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-mono font-semibold text-emerald-700">
                  ORDER SAVED · #{result.order_code}
                </p>
                <h1 className="font-heading text-xl font-bold text-slate-950 mt-0.5">
                  Send your order in WhatsApp
                </h1>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Your order has been saved for <strong>{result.restaurant_name}</strong> (
                  {result.table_name}). Tap the button below and press <strong>Send</strong> inside
                  WhatsApp so the kitchen receives it immediately.
                </p>
              </div>
            </div>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors min-h-[50px]"
            >
              <MessageSquare className="w-5 h-5" />
              Open WhatsApp &amp; Send Order
              <ExternalLink className="w-4 h-4" />
            </a>

            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
                <span>Order Summary</span>
                <span className="font-mono">#{result.order_code}</span>
              </div>
              <div className="divide-y divide-slate-100">
                {result.items.map((line, i) => (
                  <div key={i} className="py-2 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{line.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {line.quantity} × {formatINR(line.unit_price)}
                      </p>
                    </div>
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatINR(line.line_total)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-base font-bold text-slate-950">
                <span>Total</span>
                <span className="tabular-nums">{formatINR(result.total_amount)}</span>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">WhatsApp Message Text</span>
                <button
                  type="button"
                  onClick={handleCopyWhatsAppMessage}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  {copiedMessage ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Message
                    </>
                  )}
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                {whatsappMessage}
              </pre>
            </div>

            <button
              type="button"
              onClick={() => {
                setPlacedOrder(null);
                setReviewSubmitted(false);
                setReviewComment('');
                setRating(5);
              }}
              className="w-full py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              Order More Items
            </button>
          </div>

          {/* Post-Order Customer Rating & Review */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            {reviewSubmitted ? (
              <div className="text-center py-2 space-y-1.5">
                <p className="font-heading text-base font-bold text-emerald-700">
                  Thank you for your feedback!
                </p>
                <p className="text-xs text-slate-600">
                  Your review helps {restaurant.name} serve you better.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="space-y-4">
                <div>
                  <h2 className="font-heading text-base font-bold text-slate-950">
                    Rate your experience at {restaurant.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Optional — takes 5 seconds
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setRating(starVal)}
                      aria-label={`Rate ${starVal} stars`}
                      className="p-1.5 rounded-lg hover:bg-slate-100 min-w-[44px] min-h-[44px] flex items-center justify-center"
                    >
                      <Star
                        className={`w-7 h-7 ${
                          starVal <= rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>

                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="How was the food and service? (optional)"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />

                {reviewError && <p className="text-xs font-medium text-red-700">{reviewError}</p>}

                <button
                  type="submit"
                  disabled={submittingReview}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl min-h-[44px]"
                >
                  {submittingReview ? 'Submitting...' : 'Submit Review'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- Main Digital Menu Screen ---
  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      {/* Restaurant Hero / Cover */}
      <header className="bg-white border-b border-slate-200">
        {isSafeImageUrl(restaurant.cover_image_url) ? (
          <div className="relative h-36 sm:h-48 w-full bg-slate-900 overflow-hidden">
            <img
              src={restaurant.cover_image_url}
              alt={restaurant.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
          </div>
        ) : (
          <div className="h-3 bg-emerald-700 w-full" />
        )}

        <div className="max-w-2xl mx-auto px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              {isSafeImageUrl(restaurant.logo_url) ? (
                <img
                  src={restaurant.logo_url}
                  alt={`${restaurant.name} logo`}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                  <UtensilsCrossed className="w-6 h-6" />
                </div>
              )}

              <div className="min-w-0">
                <h1 className="font-heading text-xl sm:text-2xl font-bold text-slate-950 leading-tight truncate">
                  {restaurant.name}
                </h1>
                {restaurant.description && (
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5 line-clamp-2">
                    {restaurant.description}
                  </p>
                )}
              </div>
            </div>

            {menuData.table && (
              <div className="shrink-0 bg-slate-900 text-white px-3 py-1.5 rounded-lg text-right">
                <p className="text-[10px] uppercase tracking-wider text-slate-300 leading-none">
                  Ordering For
                </p>
                <p className="text-sm font-bold leading-tight mt-0.5">
                  {menuData.table.table_name}
                </p>
              </div>
            )}
          </div>

          {/* Unboxed Metadata Line (Zero-Pill Discipline) */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
            {restaurant.opening_hours && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {restaurant.opening_hours}
              </span>
            )}
            {(restaurant.city || restaurant.address) && (
              <span className="inline-flex items-center gap-1 truncate max-w-[260px]">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{restaurant.city || restaurant.address}</span>
              </span>
            )}
            {reviewsSummary && reviewsSummary.total_reviews > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800 tabular-nums">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {reviewsSummary.average_rating} ({reviewsSummary.total_reviews})
              </span>
            )}
          </div>

          {menuData.table_inactive && (
            <div className="mt-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              This table QR code is currently marked inactive. Your order will be sent as Walk-in /
              Counter unless staff activates this table.
            </div>
          )}
        </div>
      </header>

      {/* Search & Category Controls */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-2xl mx-auto px-4 py-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-100 border border-transparent focus:bg-white focus:border-emerald-600 rounded-lg focus:outline-none min-h-[42px]"
              />
            </div>
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors min-h-[42px] whitespace-nowrap ${
                vegOnly
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Veg Only
            </button>
            <button
              type="button"
              onClick={() => setFeaturedOnly((f) => !f)}
              className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors min-h-[42px] whitespace-nowrap ${
                featuredOnly
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Bestsellers
            </button>
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                  selectedCategoryId === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All ({items.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                    selectedCategoryId === cat.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Menu Items List */}
      <main className="max-w-2xl mx-auto px-4 py-5 space-y-6">
        {groupedByCategory.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">No dishes match your filter</p>
            <p className="text-xs text-slate-500">
              Try clearing your search or switching categories.
            </p>
          </div>
        ) : (
          groupedByCategory.map(({ category, items: catItems }) => (
            <section key={category.id} className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="font-heading text-base font-bold text-slate-950">
                  {category.name}
                </h2>
                <span className="text-xs text-slate-400 tabular-nums">
                  {catItems.length} {catItems.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {catItems.map((item) => {
                  const qtyInCart = cart[item.id]?.quantity ?? 0;
                  const unavailable = !item.is_available;

                  return (
                    <div
                      key={item.id}
                      className={`p-4 flex items-start justify-between gap-4 ${
                        unavailable ? 'opacity-60 bg-slate-50/70' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <VegIndicator foodType={item.food_type} />
                          <h3 className="text-sm sm:text-base font-semibold text-slate-950 truncate">
                            {item.name}
                          </h3>
                          {item.is_featured && (
                            <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                              · Bestseller
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatINR(item.price)}
                        </p>

                        {item.description && (
                          <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2 shrink-0">
                        {isSafeImageUrl(item.image_url) && (
                          <img
                            src={item.image_url}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-24 h-20 rounded-xl object-cover border border-slate-200 bg-slate-100"
                          />
                        )}

                        {unavailable ? (
                          <span className="px-3 py-1.5 text-xs font-semibold text-slate-500 bg-slate-100 rounded-lg">
                            Unavailable
                          </span>
                        ) : qtyInCart === 0 ? (
                          <button
                            type="button"
                            onClick={() => updateCartItem(item, 1)}
                            className="inline-flex items-center justify-center gap-1 px-4 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg min-h-[40px] min-w-[88px] transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            ADD
                          </button>
                        ) : (
                          <div className="inline-flex items-center bg-emerald-700 text-white rounded-lg overflow-hidden min-h-[40px]">
                            <button
                              type="button"
                              onClick={() => updateCartItem(item, -1)}
                              aria-label={`Decrease quantity of ${item.name}`}
                              className="px-2.5 py-2 hover:bg-emerald-800 min-h-[40px] min-w-[36px] flex items-center justify-center"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2 text-xs font-bold tabular-nums min-w-[24px] text-center">
                              {qtyInCart}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartItem(item, 1)}
                              aria-label={`Increase quantity of ${item.name}`}
                              className="px-2.5 py-2 hover:bg-emerald-800 min-h-[40px] min-w-[36px] flex items-center justify-center"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}

        {/* Recent Customer Reviews Preview */}
        {reviewsSummary && reviewsSummary.recent.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-sm font-bold text-slate-900">Recent Guest Reviews</h2>
              <span className="text-xs font-semibold text-slate-700 tabular-nums">
                ★ {reviewsSummary.average_rating} · {reviewsSummary.total_reviews} reviews
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {reviewsSummary.recent.map((rev) => (
                <div key={rev.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{rev.customer_name}</span>
                    <span className="text-amber-600 font-semibold tabular-nums">
                      {'★'.repeat(rev.rating)}
                    </span>
                  </div>
                  {rev.comment && <p className="text-xs text-slate-600">{rev.comment}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="text-center pt-4 text-xs text-slate-400 flex items-center justify-center gap-1.5">
          <QrCode className="w-3.5 h-3.5" />
          <span>Digital Menu powered by Intrahelp</span>
        </footer>
      </main>

      {/* Bottom Sticky Cart Bar (Compact — respects mobile sticky height cap) */}
      {totalItemCount > 0 && !cartOpen && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-slate-50 via-slate-50/95 to-transparent">
          <div className="max-w-2xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl shadow-lg min-h-[54px] transition-colors"
            >
              <div className="flex items-center gap-2.5 text-left">
                <ShoppingBag className="w-5 h-5 shrink-0" />
                <div>
                  <p className="text-xs font-medium text-emerald-100 leading-none">
                    {totalItemCount} {totalItemCount === 1 ? 'item' : 'items'} selected
                  </p>
                  <p className="text-base font-bold tabular-nums leading-tight mt-0.5">
                    {formatINR(grandTotal)}
                  </p>
                </div>
              </div>
              <span className="text-sm font-semibold whitespace-nowrap">
                View Cart &amp; Order &rarr;
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Slide-Up Cart & WhatsApp Checkout Modal */}
      {cartOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg max-h-[92vh] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-heading text-lg font-bold text-slate-950">Review Your Order</h2>
                <p className="text-xs text-slate-500">
                  {restaurant.name}
                  {menuData.table ? ` · ${menuData.table.table_name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close cart"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePlaceOrder} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Cart Items */}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3.5">
                {cartLines.map(({ item, quantity }) => (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {formatINR(item.price)} each · Subtotal {formatINR(item.price * quantity)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex items-center border border-slate-300 rounded-lg">
                        <button
                          type="button"
                          onClick={() => updateCartItem(item, -1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 text-slate-700 hover:bg-slate-100 min-w-[32px] min-h-[32px] flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 text-xs font-bold tabular-nums">{quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartItem(item, 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 text-slate-700 hover:bg-slate-100 min-w-[32px] min-h-[32px] flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Customer Details */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Your Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Rahul Sharma"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mobile Number {settings?.require_customer_phone ? '*' : '(optional)'}
                  </label>
                  <input
                    type="tel"
                    required={Boolean(settings?.require_customer_phone)}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Special Instructions (optional)
                  </label>
                  <input
                    type="text"
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="e.g. Less spicy, extra butter"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>
              </div>

              {settings?.tax_note && (
                <p className="text-xs text-slate-500">{settings.tax_note}</p>
              )}

              {orderError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {orderError}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between text-base font-bold text-slate-950">
                  <span>Grand Total</span>
                  <span className="tabular-nums">{formatINR(grandTotal)}</span>
                </div>

                <button
                  type="submit"
                  disabled={submittingOrder || settings?.allow_whatsapp_orders === false}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl transition-colors min-h-[50px]"
                >
                  <MessageSquare className="w-5 h-5" />
                  {submittingOrder ? 'Saving Order...' : 'Order on WhatsApp'}
                </button>
                <p className="text-[11px] text-center text-slate-500">
                  Order is saved to the restaurant dashboard first, then opens WhatsApp pre-filled.
                </p>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
