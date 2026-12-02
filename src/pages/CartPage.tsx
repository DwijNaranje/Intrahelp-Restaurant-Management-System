import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { fetchPublicRestaurantMenu, placePublicOrder } from '../lib/dataService.ts';
import { isSchemaNotInitializedError, isSupabaseConfigured } from '../lib/supabase.ts';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  generateIdempotencyKey,
  isValidIndianPhone,
} from '../lib/whatsapp.ts';
import {
  CAFE_DURGA_SLUG,
  formatDateTimeIN,
  formatINR,
  type PlacedOrderResult,
  type PublicMenuResponse,
} from '../types.ts';
import { useCart } from '../context/CartContext.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { VegBadge } from '../components/VegBadge.tsx';

interface CartPageProps {
  onNavigate: (to: string) => void;
}

export const CartPage: React.FC<CartPageProps> = ({ onNavigate }) => {
  const {
    restaurantSlug,
    lockedTable,
    lines,
    subtotalAmount,
    extrasAmount,
    grandTotal,
    hasMainDish,
    setItemQuantity,
    removeItem,
    clearCart,
    saveOrderToken,
  } = useCart();

  const [menuMeta, setMenuMeta] = useState<PublicMenuResponse | null>(null);
  const [loadingMeta, setLoadingMeta] = useState<boolean>(isSupabaseConfigured);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);

  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [specialInstructions, setSpecialInstructions] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrderResult | null>(null);

  const loadMeta = async () => {
    if (!isSupabaseConfigured) {
      setLoadingMeta(false);
      return;
    }
    setLoadingMeta(true);
    try {
      const res = await fetchPublicRestaurantMenu(
        restaurantSlug || CAFE_DURGA_SLUG,
        lockedTable?.tableParam ?? null
      );
      setMenuMeta(res);
      setSchemaMissing(false);
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (isSchemaNotInitializedError(e)) {
        setSchemaMissing(true);
      }
    } finally {
      setLoadingMeta(false);
    }
  };

  useEffect(() => {
    void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantSlug, lockedTable?.tableParam]);

  // Refresh idempotency key whenever cart contents meaningfully change so a subsequent order gets a fresh key
  const cartSignature = useMemo(
    () => lines.map((l) => `${l.item.id}:${l.quantity}`).join('|'),
    [lines]
  );

  useEffect(() => {
    setIdempotencyKey(generateIdempotencyKey());
  }, [cartSignature]);

  const dishLines = useMemo(() => lines.filter((l) => !l.item.is_extra_charge), [lines]);
  const extraLines = useMemo(() => lines.filter((l) => l.item.is_extra_charge), [lines]);

  const settings = menuMeta?.settings;
  const restaurant = menuMeta?.restaurant;
  const currencySymbol = settings?.currency_symbol || '₹';

  const requirePhone = settings?.require_customer_phone ?? true;
  const allowWalkin = settings?.allow_walkin_orders ?? false;
  const allowWhatsapp = settings?.allow_whatsapp_orders ?? true;
  const tableInactive = Boolean(menuMeta?.table_inactive);
  const subscriptionInactive =
    menuMeta?.status === 'subscription_inactive' || menuMeta?.status === 'inactive';

  const missingTableBlock = !lockedTable && !allowWalkin;

  const whatsappPreview = useMemo(() => {
    if (!placedOrder) return null;
    const message = buildWhatsAppOrderMessage(placedOrder, currencySymbol);
    const url = buildWhatsAppUrl(placedOrder.whatsapp_number, message);
    return { message, url };
  }, [placedOrder, currencySymbol]);

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isSupabaseConfigured) {
      setFormError('Supabase is not configured yet. Connect Supabase to submit live orders.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Your cart is empty. Add items from the menu first.');
      return;
    }
    if (!hasMainDish) {
      setFormError('Please add at least one food or beverage item before adding extra charges.');
      return;
    }
    if (missingTableBlock) {
      setFormError('Please scan the QR code on your dining table before placing an order.');
      return;
    }
    if (tableInactive) {
      setFormError('This table QR is currently inactive. Please check with Café Durga staff.');
      return;
    }
    if (subscriptionInactive) {
      setFormError('Ordering is temporarily unavailable for this branch.');
      return;
    }

    const trimmedName = customerName.trim();
    const trimmedPhone = customerPhone.trim();

    if (trimmedName.length < 2) {
      setFormError('Please enter your name (at least 2 characters).');
      return;
    }
    if (requirePhone && !isValidIndianPhone(trimmedPhone)) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (trimmedPhone && !isValidIndianPhone(trimmedPhone)) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await placePublicOrder({
        restaurantSlug: restaurantSlug || CAFE_DURGA_SLUG,
        tableParam: lockedTable?.tableParam ?? null,
        customerName: trimmedName,
        customerPhone: trimmedPhone,
        specialInstructions: specialInstructions.trim(),
        items: lines.map((l) => ({
          menu_item_id: l.item.id,
          quantity: l.quantity,
        })),
        idempotencyKey,
      });

      saveOrderToken({
        tracking_token: result.tracking_token,
        order_code: result.order_code,
        restaurant_name: result.restaurant_name,
        created_at: result.created_at,
      });

      clearCart();
      setPlacedOrder(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to place your order right now.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader
        currentPath="/cart"
        logoUrl={restaurant?.logo_url}
        restaurantName={restaurant?.name || 'Café Durga'}
        onNavigate={onNavigate}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {!isSupabaseConfigured && (
          <div className="mb-6">
            <SetupBanner reason="missing-env" />
          </div>
        )}
        {schemaMissing && (
          <div className="mb-6">
            <SetupBanner reason="missing-schema" onRetry={() => void loadMeta()} />
          </div>
        )}

        {/* Order Placed Success & Explicit WhatsApp Handoff */}
        {placedOrder && whatsappPreview ? (
          <section className="max-w-2xl mx-auto bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#15803D]">
                  Order Saved · {placedOrder.order_code}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                  Tap below to send your order on WhatsApp
                </h1>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Your order has been securely recorded in Café Durga&apos;s kitchen system. Opening
                  WhatsApp pre-fills your order details—please tap <strong>Send</strong> inside
                  WhatsApp to notify the counter immediately.
                </p>
              </div>
            </div>

            {allowWhatsapp && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5 space-y-3">
                <a
                  href={whatsappPreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-base transition-colors"
                >
                  <MessageCircle className="w-5 h-5" />
                  <span>Open WhatsApp &amp; Send Order</span>
                  <ExternalLink className="w-4 h-4 opacity-80" />
                </a>
                <p className="text-xs text-emerald-900/80 text-center">
                  WhatsApp does not send messages automatically. Please press Send in the WhatsApp
                  chat that opens.
                </p>
              </div>
            )}

            <div className="border-t border-stone-200 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-stone-500">Table</span>
                <span className="font-semibold text-stone-900">
                  {placedOrder.table_name || 'Counter / Walk-in'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-stone-500">Customer</span>
                <span className="font-medium text-stone-900">
                  {placedOrder.customer_name}
                  {placedOrder.customer_phone ? ` · ${placedOrder.customer_phone}` : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-stone-500">Placed At</span>
                <span className="text-stone-800 tabular-nums">
                  {formatDateTimeIN(placedOrder.created_at)}
                </span>
              </div>

              <div className="mt-4 pt-4 border-t border-stone-100 space-y-2">
                {placedOrder.items.map((it, idx) => (
                  <div
                    key={`${it.menu_item_id}-${idx}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-stone-800">
                      <span className="font-semibold tabular-nums">{it.quantity}×</span> {it.name}
                      {it.is_extra_charge && (
                        <span className="ml-1.5 text-xs text-stone-500">(Extra)</span>
                      )}
                    </span>
                    <span className="font-medium text-stone-900 tabular-nums">
                      {formatINR(it.line_total)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-stone-200 flex items-center justify-between">
                <span className="font-semibold text-stone-900">Grand Total</span>
                <span className="font-display text-xl font-bold text-[#2E1638] tabular-nums">
                  {formatINR(placedOrder.total_amount)}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate(`/order/${placedOrder.tracking_token}`)}
                className="flex-1 inline-flex items-center justify-center px-5 py-3 rounded-xl bg-[#2E1638] hover:bg-[#3f1f4d] text-white font-semibold text-sm transition-colors"
              >
                Track Live Order Status
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/menu')}
                className="inline-flex items-center justify-center px-5 py-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-semibold text-sm transition-colors"
              >
                Back to Menu
              </button>
            </div>
          </section>
        ) : (
          /* Active Cart & Checkout */
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate('/menu')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-[#2E1638] mb-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Continue browsing menu
                </button>
                <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#2E1638]">
                  Your Order Cart
                </h1>
              </div>

              {lockedTable && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                  <Lock className="w-4 h-4 text-[#15803D]" />
                  <span>
                    Locked to <strong>{lockedTable.tableName}</strong>
                  </span>
                </div>
              )}
            </div>

            {lines.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-stone-100 mx-auto flex items-center justify-center">
                  <ShoppingBag className="w-7 h-7 text-stone-500" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                    Your cart is empty
                  </h2>
                  <p className="text-sm text-stone-600 max-w-md mx-auto">
                    Explore Café Durga&apos;s beverages, South Indian classics, Pav Bhaji, Thalis,
                    and snacks to build your table order.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/menu')}
                  className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-sm transition-colors"
                >
                  Browse Digital Menu
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Cart Items */}
                <div className="lg:col-span-7 space-y-5">
                  <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
                    <div className="px-5 py-4 flex items-center justify-between">
                      <h2 className="font-semibold text-stone-900">
                        Selected Dishes ({dishLines.length})
                      </h2>
                      <button
                        type="button"
                        onClick={clearCart}
                        className="text-xs font-medium text-stone-500 hover:text-red-700"
                      >
                        Clear cart
                      </button>
                    </div>

                    {dishLines.length === 0 ? (
                      <div className="p-5 text-sm text-amber-800 bg-amber-50/70">
                        Add at least one food or beverage dish before checking out with extra
                        charges.
                      </div>
                    ) : (
                      dishLines.map(({ item, quantity }) => (
                        <div
                          key={item.id}
                          className="p-5 flex items-start justify-between gap-4"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2">
                              <VegBadge type={item.food_type} />
                              <h3 className="font-semibold text-stone-900 truncate">
                                {item.name}
                              </h3>
                            </div>
                            <p className="text-xs text-stone-500 tabular-nums">
                              {formatINR(item.price)} each
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="inline-flex items-center border border-stone-300 rounded-lg overflow-hidden bg-[#FAF9F6]">
                              <button
                                type="button"
                                onClick={() => setItemQuantity(item.id, quantity - 1)}
                                aria-label={`Decrease ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-200/70"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center text-sm font-semibold tabular-nums">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => setItemQuantity(item.id, quantity + 1)}
                                aria-label={`Increase ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-200/70"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="w-20 text-right font-semibold text-stone-900 tabular-nums">
                              {formatINR(item.price * quantity)}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              aria-label={`Remove ${item.name}`}
                              className="p-1.5 text-stone-400 hover:text-red-600 rounded-md"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {extraLines.length > 0 && (
                    <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
                      <div className="px-5 py-3.5">
                        <h2 className="font-semibold text-stone-900 text-sm">
                          Extra Charges &amp; Add-ons ({extraLines.length})
                        </h2>
                      </div>
                      {extraLines.map(({ item, quantity }) => (
                        <div
                          key={item.id}
                          className="p-5 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-stone-900 text-sm">{item.name}</p>
                            <p className="text-xs text-stone-500 tabular-nums">
                              {formatINR(item.price)} each
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="inline-flex items-center border border-stone-300 rounded-lg overflow-hidden bg-[#FAF9F6]">
                              <button
                                type="button"
                                onClick={() => setItemQuantity(item.id, quantity - 1)}
                                aria-label={`Decrease ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-200/70"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center text-sm font-semibold tabular-nums">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => setItemQuantity(item.id, quantity + 1)}
                                aria-label={`Increase ${item.name}`}
                                className="w-8 h-8 flex items-center justify-center text-stone-700 hover:bg-stone-200/70"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="w-20 text-right font-semibold text-stone-900 tabular-nums text-sm">
                              {formatINR(item.price * quantity)}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              aria-label={`Remove ${item.name}`}
                              className="p-1.5 text-stone-400 hover:text-red-600 rounded-md"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Column: Checkout Form */}
                <form
                  onSubmit={handlePlaceOrder}
                  className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-6 space-y-5"
                >
                  <h2 className="font-display text-2xl font-bold text-[#2E1638]">
                    Confirm Table &amp; Details
                  </h2>

                  {/* Table Identity Lock Box */}
                  {lockedTable ? (
                    <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <QrCode className="w-5 h-5 text-[#15803D] shrink-0" />
                        <div>
                          <p className="text-xs font-medium text-stone-500">
                            Verified Table (from QR)
                          </p>
                          <p className="text-sm font-semibold text-stone-900">
                            {lockedTable.tableName}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-medium text-stone-500 inline-flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5" />
                        Locked
                      </span>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1.5">
                      <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          {allowWalkin ? 'Walk-in / Counter Order' : 'Table QR Required'}
                        </span>
                      </div>
                      <p className="text-xs text-amber-900/90 leading-relaxed">
                        {allowWalkin
                          ? 'No table QR was scanned. Your order will be recorded as a Walk-in / Counter order.'
                          : 'Please scan the QR code printed on your table at Café Durga to lock your table number before ordering.'}
                      </p>
                    </div>
                  )}

                  {tableInactive && (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-xs text-red-800">
                      This table QR is currently deactivated by the restaurant. Please ask a staff
                      member for assistance.
                    </div>
                  )}

                  {subscriptionInactive && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900">
                      Online ordering is temporarily paused for this restaurant. Please order
                      directly with our counter staff.
                    </div>
                  )}

                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="checkout-name"
                        className="block text-sm font-medium text-stone-800 mb-1.5"
                      >
                        Your Name <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="checkout-name"
                        type="text"
                        required
                        maxLength={80}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g., Rohan Kulkarni"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#15803D] focus:border-transparent"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="checkout-phone"
                        className="block text-sm font-medium text-stone-800 mb-1.5"
                      >
                        Mobile Number {requirePhone && <span className="text-red-600">*</span>}
                      </label>
                      <input
                        id="checkout-phone"
                        type="tel"
                        required={requirePhone}
                        maxLength={15}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="10-digit Indian mobile number"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#15803D] focus:border-transparent"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="checkout-notes"
                        className="block text-sm font-medium text-stone-800 mb-1.5"
                      >
                        Special Instructions (Optional)
                      </label>
                      <textarea
                        id="checkout-notes"
                        rows={2}
                        maxLength={240}
                        value={specialInstructions}
                        onChange={(e) => setSpecialInstructions(e.target.value)}
                        placeholder="Less spicy, extra butter, Jain preparation, etc."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#15803D] focus:border-transparent resize-none"
                      />
                    </div>
                  </div>

                  {/* Bill Breakdown */}
                  <div className="border-t border-stone-200 pt-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between text-stone-600">
                      <span>Dishes Subtotal</span>
                      <span className="tabular-nums font-medium text-stone-900">
                        {formatINR(subtotalAmount)}
                      </span>
                    </div>
                    {extrasAmount > 0 && (
                      <div className="flex items-center justify-between text-stone-600">
                        <span>Extra Charges</span>
                        <span className="tabular-nums font-medium text-stone-900">
                          {formatINR(extrasAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                      <span className="font-semibold text-stone-900">Grand Total</span>
                      <span className="font-display text-2xl font-bold text-[#2E1638] tabular-nums">
                        {formatINR(grandTotal)}
                      </span>
                    </div>
                    {settings?.tax_note && (
                      <p className="text-xs text-stone-500">{settings.tax_note}</p>
                    )}
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                    >
                      {formError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      loadingMeta ||
                      missingTableBlock ||
                      tableInactive ||
                      subscriptionInactive ||
                      !hasMainDish
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:bg-stone-300 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>
                      {submitting ? 'Saving Your Order…' : 'Place Order & Continue to WhatsApp'}
                    </span>
                  </button>

                  <p className="text-[11px] text-stone-500 text-center leading-relaxed">
                    Final prices and availability are verified live from Café Durga&apos;s menu.
                    Payment is settled directly at the restaurant.
                  </p>
                </form>
              </div>
            )}
          </div>
        )}
      </main>

      <SiteFooter restaurant={restaurant} onNavigate={onNavigate} />
    </div>
  );
};
