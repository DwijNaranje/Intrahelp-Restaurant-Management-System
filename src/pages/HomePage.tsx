import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Star,
} from 'lucide-react';
import { fetchPublicRestaurantMenu } from '../lib/dataService.ts';
import { isSchemaNotInitializedError, isSupabaseConfigured } from '../lib/supabase.ts';
import { buildWhatsAppUrl } from '../lib/whatsapp.ts';
import {
  BRAND_IMAGES,
  CAFE_DURGA_SLUG,
  formatDateIN,
  formatINR,
  getCategoryFallbackImage,
  isSafeHttpUrl,
  type PublicMenuResponse,
} from '../types.ts';
import { useCart } from '../context/CartContext.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { VegBadge } from '../components/VegBadge.tsx';

interface HomePageProps {
  onNavigate: (to: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { addItem, lines } = useCart();
  const [menuData, setMenuData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSchemaMissing(false);
    try {
      const res = await fetchPublicRestaurantMenu(CAFE_DURGA_SLUG, null);
      setMenuData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load restaurant details.';
      if (isSchemaNotInitializedError({ message: msg })) {
        setSchemaMissing(true);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const restaurant = menuData?.restaurant;
  const featuredDishes = useMemo(() => {
    const items = (menuData?.items ?? []).filter((i) => !i.is_extra_charge && i.is_available);
    const starred = items.filter((i) => i.is_featured);
    return (starred.length > 0 ? starred : items).slice(0, 6);
  }, [menuData]);

  const categories = useMemo(
    () => (menuData?.categories ?? []).filter((c) => !c.is_extras_category),
    [menuData]
  );

  const approvedReviews = menuData?.reviews_summary?.approved ?? [];
  const avgRating = menuData?.reviews_summary?.average_rating ?? 0;
  const totalReviews = menuData?.reviews_summary?.total_reviews ?? 0;

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    (menuData?.categories ?? []).forEach((c) => map.set(c.id, c.name));
    return map;
  }, [menuData]);

  const qtyById = useMemo(() => {
    const map = new Map<string, number>();
    lines.forEach((l) => map.set(l.item.id, l.quantity));
    return map;
  }, [lines]);

  const heroImage = isSafeHttpUrl(restaurant?.cover_image_url)
    ? restaurant?.cover_image_url
    : BRAND_IMAGES.hero;

  const whatsappContactHref = restaurant?.whatsapp_number
    ? buildWhatsAppUrl(
        restaurant.whatsapp_number,
        `Hello ${restaurant.name || 'Café Durga'} (${restaurant.branch_name || 'Hinjawadi Branch'}), I have a question about dining / menu.`
      )
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader
        currentPath="/"
        logoUrl={restaurant?.logo_url}
        restaurantName={restaurant?.name || 'Café Durga'}
        onNavigate={onNavigate}
      />

      <main className="flex-1">
        {(!isSupabaseConfigured || schemaMissing) && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            <SetupBanner
              reason={schemaMissing ? 'missing-schema' : 'missing-env'}
              onRetry={schemaMissing ? () => void loadData() : undefined}
            />
          </div>
        )}

        {errorMsg && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {errorMsg}
            </div>
          </div>
        )}

        {/* 1. HERO SECTION */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-16 lg:pt-12 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="text-sm font-medium text-[#2E1638] flex items-center gap-2">
                <span>{restaurant?.branch_name || 'Hinjawadi Branch'}</span>
                <span aria-hidden="true" className="text-stone-400">
                  ·
                </span>
                <span className="text-stone-600">
                  {restaurant?.city || 'Pune'}, {restaurant?.state || 'Maharashtra'}
                </span>
              </div>

              <h1
                className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-[#2E1638] leading-[1.08]"
                style={{ textWrap: 'balance' }}
              >
                {restaurant?.hero_heading || 'Good Food. Great Moments.'}
              </h1>

              <p className="text-base sm:text-lg text-stone-600 leading-relaxed max-w-xl">
                {restaurant?.hero_subtext ||
                  'Welcome to Café Durga, Hinjawadi Branch. From our iconic thick cold coffee to sizzling butter pav bhaji, crisp dosas, sandwiches, and hearty thalis—browse our live digital menu and order straight from your table.'}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/menu')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                >
                  Explore Menu
                  <ArrowRight className="w-4 h-4" />
                </button>

                {whatsappContactHref && (
                  <a
                    href={whatsappContactHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#2E1638] bg-white border border-stone-300 hover:border-[#2E1638] rounded-lg transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-4 h-4 text-[#15803D]" />
                    Order on WhatsApp
                  </a>
                )}
              </div>

              <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-stone-600">
                <span>18 freshly curated menu sections</span>
                <span aria-hidden="true">·</span>
                <span>Table QR ordering with zero online payment hassle</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/order-history')}
                  className="font-semibold text-[#15803D] hover:underline"
                >
                  Track My Order
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] sm:min-h-[380px] rounded-2xl overflow-hidden bg-[#2E1638] border border-stone-200">
                <img
                  src={heroImage}
                  alt="Café Durga Hinjawadi signature cold coffee, butter pav bhaji, masala dosa, and grilled sandwich"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-6">
                  <p className="text-xs font-medium text-[#FACC15]">Café Durga Signature Table</p>
                  <p className="text-sm text-white/95 mt-0.5">
                    Freshly prepared Beverages, Pav Bhaji, South Indian &amp; Thalis in Hinjawadi
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. FEATURED DISHES */}
        <section className="bg-white border-y border-stone-200/80 py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                  Popular at Café Durga
                </h2>
                <p className="text-sm text-stone-600">
                  Live dishes fetched directly from our Hinjawadi kitchen menu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/menu')}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#15803D] hover:text-[#166534] whitespace-nowrap shrink-0"
              >
                See Full Digital Menu
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="rounded-xl border border-stone-200 overflow-hidden bg-stone-50 animate-pulse h-80"
                  />
                ))}
              </div>
            ) : featuredDishes.length === 0 ? (
              <div className="rounded-xl border border-stone-200 bg-[#FAF9F6] p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-stone-800">
                  Menu items will appear here once Supabase migrations are applied.
                </p>
                <p className="text-xs text-stone-600">
                  Run <code className="font-mono">001</code>–<code className="font-mono">004</code> in
                  Supabase SQL Editor to load all 18 Café Durga sections.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {featuredDishes.map((dish) => {
                  const catName = categoryNameById.get(dish.category_id) || 'Special';
                  const imgUrl = isSafeHttpUrl(dish.image_url)
                    ? dish.image_url
                    : getCategoryFallbackImage(catName);
                  const inCart = qtyById.get(dish.id) ?? 0;

                  return (
                    <article
                      key={dish.id}
                      className="rounded-xl border border-stone-200 bg-white overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                    >
                      <div className="aspect-[4/3] bg-stone-100 overflow-hidden">
                        <img
                          src={imgUrl}
                          alt={dish.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
                            <span>{catName}</span>
                            <VegBadge type={dish.food_type} />
                          </div>
                          <h3 className="text-base font-semibold text-stone-900 leading-snug">
                            {dish.name}
                          </h3>
                          {dish.description && (
                            <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                              {dish.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-100">
                          <span className="font-mono text-base font-semibold text-stone-900 tabular-nums">
                            {formatINR(dish.price)}
                          </span>
                          <button
                            type="button"
                            onClick={() => addItem(dish, 1)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {inCart > 0 ? `Add More (${inCart})` : 'Add to Cart'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 3. MENU CATEGORIES */}
        {categories.length > 0 && (
          <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                  Browse by Category
                </h2>
                <p className="text-sm text-stone-600">
                  From chilled beverages and snacks to South Indian, Thalis, and Chinese.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onNavigate(`/menu?category=${encodeURIComponent(cat.name)}`)}
                  className="text-left p-4 rounded-xl bg-white border border-stone-200 hover:border-[#2E1638] transition-colors flex flex-col justify-between gap-2 min-h-[88px]"
                >
                  <span className="text-sm font-semibold text-[#2E1638]">{cat.name}</span>
                  <span className="text-xs text-stone-500 line-clamp-2">
                    {cat.description || 'Explore freshly made dishes'}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 4. ABOUT CAFÉ DURGA */}
        <section id="about-section" className="bg-[#2E1638] text-white py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-purple-950">
                <img
                  src={BRAND_IMAGES.beverages}
                  alt="Café Durga Cold Coffee and Masala Chai"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-purple-950">
                <img
                  src={BRAND_IMAGES.southIndian}
                  alt="Crispy Masala Dosa with sambar and chutneys"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-purple-950">
                <img
                  src={BRAND_IMAGES.pavBhaji}
                  alt="Hot Butter Pav Bhaji with toasted pav"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-purple-950">
                <img
                  src={BRAND_IMAGES.thali}
                  alt="Wholesome Café Durga Indian Veg Thali"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <p className="text-xs font-semibold text-[#FACC15]">
                About {restaurant?.name || 'Café Durga'} · {restaurant?.branch_name || 'Hinjawadi Branch'}
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight">
                A Pune Favourite, Freshly Served in Hinjawadi
              </h2>
              <p className="text-sm sm:text-base text-purple-100/85 leading-relaxed">
                {restaurant?.about_story ||
                  'Café Durga brings Pune’s beloved all-day café tradition to Hinjawadi—combining thick signature cold coffee and hot tea with freshly made Pav Bhaji, crispy dosas, sandwiches, hearty thalis, and Indo-Chinese classics in a comfortable space for friends, IT teams, and families.'}
              </p>
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-white/15">
                <div>
                  <p className="text-sm font-semibold text-[#FACC15]">Freshly Prepared</p>
                  <p className="text-xs text-purple-200/80 mt-1">
                    Cooked to order across Veg, Egg &amp; Non-Veg kitchens.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#FACC15]">Table QR Ordering</p>
                  <p className="text-xs text-purple-200/80 mt-1">
                    Scan your table code, browse prices clearly, and send directly on WhatsApp.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#FACC15]">Pay at Counter</p>
                  <p className="text-xs text-purple-200/80 mt-1">
                    Zero online payment fees—settle your bill directly at Café Durga.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. APPROVED CUSTOMER REVIEWS */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                Guest Reviews
              </h2>
              <p className="text-sm text-stone-600 tabular-nums">
                {totalReviews > 0
                  ? `${avgRating} out of 5 average from ${totalReviews} verified guest review${totalReviews === 1 ? '' : 's'}`
                  : 'Verified feedback from guests who dined at Café Durga Hinjawadi.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/reviews')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#15803D] hover:text-[#166534] whitespace-nowrap shrink-0"
            >
              Read All &amp; Leave a Review
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {approvedReviews.length === 0 ? (
            <div className="rounded-xl border border-stone-200 bg-white p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-stone-900">
                  Be the first to share your Café Durga experience
                </p>
                <p className="text-xs text-stone-600 mt-1">
                  After placing a table order, submit a verified star rating and review—approved
                  guest reviews appear right here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/reviews')}
                className="px-4 py-2 text-xs font-semibold text-[#2E1638] border border-stone-300 hover:border-[#2E1638] rounded-lg whitespace-nowrap shrink-0"
              >
                Visit Reviews Page
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {approvedReviews.slice(0, 6).map((rev) => (
                <article
                  key={rev.id}
                  className="rounded-xl border border-stone-200 bg-white p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1" aria-label={`${rev.rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-4 h-4 ${
                            s <= rev.rating
                              ? 'text-[#EAB308] fill-[#EAB308]'
                              : 'text-stone-200 fill-stone-200'
                          }`}
                        />
                      ))}
                    </div>
                    <p className="text-sm text-stone-700 leading-relaxed">
                      {rev.comment || 'Great food and quick service at Café Durga.'}
                    </p>
                  </div>
                  <div className="text-xs text-stone-500 pt-3 border-t border-stone-100 flex items-center justify-between">
                    <span className="font-semibold text-stone-800">{rev.customer_name}</span>
                    <span className="tabular-nums">{formatDateIN(rev.created_at)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* 6. CONTACT & VISIT US */}
        <section id="contact-section" className="max-w-6xl mx-auto px-4 sm:px-6 pb-8">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#2E1638]">
                Visit Café Durga — {restaurant?.branch_name || 'Hinjawadi Branch'}
              </h2>
              <div className="space-y-3 text-sm text-stone-700">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#15803D] shrink-0 mt-1" />
                  <span>
                    {restaurant?.address ||
                      'Hinjawadi, Pune, Maharashtra (Exact branch address configurable in Owner Dashboard)'}
                  </span>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-[#15803D] shrink-0 mt-1" />
                  <span className="tabular-nums">
                    <a
                      href={`tel:${restaurant?.contact_number || '9090145955'}`}
                      className="font-semibold hover:underline"
                    >
                      {restaurant?.contact_number || '9090145955'}
                    </a>
                    {(restaurant?.secondary_contact_number || '7770013030') && (
                      <>
                        {' · '}
                        <a
                          href={`tel:${restaurant?.secondary_contact_number || '7770013030'}`}
                          className="font-semibold hover:underline"
                        >
                          {restaurant?.secondary_contact_number || '7770013030'}
                        </a>
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#15803D] shrink-0 mt-1" />
                  <span>
                    {restaurant?.opening_hours || 'Opening hours configurable in Owner Dashboard'}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/menu')}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg min-h-[44px]"
              >
                Open Digital Menu
                <ArrowRight className="w-4 h-4" />
              </button>
              {whatsappContactHref && (
                <a
                  href={whatsappContactHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#2E1638] bg-[#FAF9F6] border border-stone-300 hover:border-[#2E1638] rounded-lg min-h-[44px]"
                >
                  <MessageCircle className="w-4 h-4 text-[#15803D]" />
                  Message on WhatsApp
                </a>
              )}
              {isSafeHttpUrl(restaurant?.google_maps_url) && (
                <a
                  href={restaurant?.google_maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-stone-700 hover:text-[#2E1638]"
                >
                  Open Directions in Google Maps
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter restaurant={restaurant} onNavigate={onNavigate} />
    </div>
  );
};
