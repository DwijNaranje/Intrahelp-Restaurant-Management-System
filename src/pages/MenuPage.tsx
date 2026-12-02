import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { fetchPublicRestaurantMenu } from '../lib/dataService.ts';
import { isSchemaNotInitializedError, isSupabaseConfigured } from '../lib/supabase.ts';
import {
  CAFE_DURGA_SLUG,
  formatINR,
  getCategoryFallbackImage,
  isSafeHttpUrl,
  type FoodType,
  type PublicMenuItem,
  type PublicMenuResponse,
} from '../types.ts';
import { useCart } from '../context/CartContext.tsx';
import { SiteHeader } from '../components/SiteHeader.tsx';
import { SiteFooter } from '../components/SiteFooter.tsx';
import { SetupBanner } from '../components/SetupBanner.tsx';
import { VegBadge } from '../components/VegBadge.tsx';

interface MenuPageProps {
  restaurantParam: string | null;
  tableParam: string | null;
  initialCategory: string | null;
  onNavigate: (to: string) => void;
}

export const MenuPage: React.FC<MenuPageProps> = ({
  restaurantParam,
  tableParam,
  initialCategory,
  onNavigate,
}) => {
  const {
    restaurantSlug,
    lockedTable,
    setQrContext,
    lines,
    totalQuantity,
    grandTotal,
    addItem,
    setItemQuantity,
  } = useCart();

  const effectiveSlug = (restaurantParam || restaurantSlug || CAFE_DURGA_SLUG).trim().toLowerCase();
  const effectiveTableParam = tableParam || lockedTable?.tableParam || null;

  const [menuData, setMenuData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [dietFilter, setDietFilter] = useState<'all' | FoodType>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  const loadMenu = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSchemaMissing(false);
    try {
      const data = await fetchPublicRestaurantMenu(effectiveSlug, effectiveTableParam);
      setMenuData(data);
      if (data.status === 'ok') {
        if (tableParam && data.table) {
          setQrContext(effectiveSlug, tableParam, data.table);
        } else if (effectiveTableParam && data.table) {
          setQrContext(effectiveSlug, effectiveTableParam, data.table);
        }
        if (initialCategory && data.categories) {
          const match = data.categories.find(
            (c) => c.name.toLowerCase() === initialCategory.toLowerCase()
          );
          if (match) setSelectedCategoryId(match.id);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load menu.';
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
    void loadMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveSlug, tableParam]);

  const qtyById = useMemo(() => {
    const map = new Map<string, number>();
    lines.forEach((l) => map.set(l.item.id, l.quantity));
    return map;
  }, [lines]);

  const categories = menuData?.categories ?? [];
  const regularCategories = useMemo(
    () => categories.filter((c) => !c.is_extras_category),
    [categories]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (menuData?.items ?? []).filter((item) => {
      if (dietFilter !== 'all' && item.food_type !== dietFilter) return false;
      if (selectedCategoryId !== 'all' && item.category_id !== selectedCategoryId) return false;
      if (q) {
        const hay = `${item.name} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menuData, search, dietFilter, selectedCategoryId]);

  const groupedRegular = useMemo(() => {
    const byCat = new Map<string, PublicMenuItem[]>();
    filteredItems
      .filter((i) => !i.is_extra_charge)
      .forEach((item) => {
        const list = byCat.get(item.category_id) ?? [];
        list.push(item);
        byCat.set(item.category_id, list);
      });

    return categories
      .filter((c) => byCat.has(c.id))
      .map((c) => ({ category: c, items: byCat.get(c.id)! }));
  }, [categories, filteredItems]);

  const extraChargeItems = useMemo(
    () => filteredItems.filter((i) => i.is_extra_charge),
    [filteredItems]
  );

  const resolvedTable = menuData?.table ?? (lockedTable ? {
    id: 'locked',
    table_number: lockedTable.tableNumber ?? 0,
    table_name: lockedTable.tableName,
  } : null);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-stone-900">
      <SiteHeader
        currentPath="/menu"
        logoUrl={menuData?.restaurant?.logo_url}
        restaurantName={menuData?.restaurant?.name || 'Café Durga'}
        onNavigate={onNavigate}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-28 space-y-6">
        {(!isSupabaseConfigured || schemaMissing) && (
          <SetupBanner
            reason={schemaMissing ? 'missing-schema' : 'missing-env'}
            onRetry={schemaMissing ? () => void loadMenu() : undefined}
          />
        )}

        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {menuData?.status === 'inactive' || menuData?.status === 'subscription_inactive' ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center space-y-3">
            <h1 className="font-display text-2xl font-bold text-[#2E1638]">
              {menuData.restaurant?.name || 'Café Durga'} Menu Temporarily Unavailable
            </h1>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Digital table ordering is currently paused for this branch. Please ask a Café Durga
              staff member for assistance.
            </p>
          </div>
        ) : (
          <>
            {/* Top Menu Header + Table Identification Banner */}
            <div className="rounded-2xl bg-[#2E1638] text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  {menuData?.restaurant?.name || 'Café Durga'} Digital Menu
                </h1>
                <p className="text-xs sm:text-sm text-purple-100/85">
                  {menuData?.restaurant?.branch_name || 'Hinjawadi Branch'} · Prices in INR (₹) ·
                  Pay directly at the restaurant
                </p>
              </div>

              {resolvedTable && !menuData?.table_inactive ? (
                <div className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 flex items-center gap-3 shrink-0">
                  <QrCode className="w-5 h-5 text-[#FACC15] shrink-0" />
                  <div>
                    <p className="text-xs text-purple-200">QR Table Identified</p>
                    <p className="text-sm font-semibold text-white">{resolvedTable.table_name}</p>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-400/15 border border-amber-300/35 rounded-xl px-4 py-3 flex items-start gap-3 max-w-md">
                  <AlertTriangle className="w-5 h-5 text-[#FACC15] shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-100 leading-relaxed">
                    <p className="font-semibold text-white">
                      {menuData?.table_inactive
                        ? 'This table QR code is inactive'
                        : 'No table QR scanned yet'}
                    </p>
                    <p>
                      You can browse dishes freely. To place a dine-in order, scan the QR code
                      placed on your table at Café Durga.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Search & Dietary Filter Controls */}
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Cold Coffee, Pav Bhaji, Dosa, Thali..."
                  className="w-full pl-10 pr-9 py-2.5 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 bg-stone-200/70 rounded-lg self-start">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'veg', label: 'Veg' },
                    { id: 'egg', label: 'Egg' },
                    { id: 'non_veg', label: 'Non-Veg' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDietFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      dietFilter === tab.id
                        ? 'bg-white text-[#2E1638] shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Category Navigation Bar */}
            {categories.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                    selectedCategoryId === 'all'
                      ? 'bg-[#2E1638] text-white border-[#2E1638]'
                      : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                  }`}
                >
                  All Sections ({regularCategories.length})
                </button>
                {regularCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                      selectedCategoryId === cat.id
                        ? 'bg-[#2E1638] text-white border-[#2E1638]'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}

            {/* Menu List */}
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="h-32 rounded-xl bg-white border border-stone-200 animate-pulse"
                  />
                ))}
              </div>
            ) : groupedRegular.length === 0 && extraChargeItems.length === 0 ? (
              <div className="rounded-xl border border-stone-200 bg-white p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-stone-800">No matching dishes found</p>
                <p className="text-xs text-stone-500">
                  Try clearing your search or switching the Veg / Non-Veg filter.
                </p>
              </div>
            ) : (
              <div className="space-y-10">
                {groupedRegular.map(({ category, items }) => (
                  <section key={category.id} className="space-y-4">
                    <div className="border-b border-stone-200 pb-2 flex items-baseline justify-between gap-4">
                      <div>
                        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#2E1638]">
                          {category.name}
                        </h2>
                        {category.description && (
                          <p className="text-xs text-stone-500 mt-0.5">{category.description}</p>
                        )}
                      </div>
                      <span className="text-xs text-stone-500 tabular-nums shrink-0">
                        {items.length} item{items.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {items.map((item) => {
                        const qty = qtyById.get(item.id) ?? 0;
                        const imgUrl = isSafeHttpUrl(item.image_url)
                          ? item.image_url
                          : getCategoryFallbackImage(category.name);

                        return (
                          <article
                            key={item.id}
                            className={`rounded-xl border border-stone-200 bg-white p-4 flex gap-4 justify-between ${
                              !item.is_available ? 'opacity-65' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <VegBadge type={item.food_type} />
                                  {!item.is_available && (
                                    <span className="text-xs font-semibold text-red-700">
                                      Currently Out of Stock
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-sm sm:text-base font-semibold text-stone-900">
                                  {item.name}
                                </h3>
                                {item.description && (
                                  <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                                    {item.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-3 pt-1">
                                <span className="font-mono text-sm sm:text-base font-semibold text-stone-900 tabular-nums">
                                  {formatINR(item.price)}
                                </span>

                                {!item.is_available ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="px-3 py-1.5 text-xs font-semibold text-stone-400 bg-stone-100 rounded-lg cursor-not-allowed min-h-[38px]"
                                  >
                                    Unavailable
                                  </button>
                                ) : qty > 0 ? (
                                  <div className="inline-flex items-center gap-2 border border-[#15803D] rounded-lg bg-emerald-50/70 px-1 py-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setItemQuantity(item.id, qty - 1)}
                                      aria-label={`Decrease quantity of ${item.name}`}
                                      className="w-8 h-8 inline-flex items-center justify-center text-[#15803D] hover:bg-emerald-100 rounded-md"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="font-mono text-sm font-semibold text-[#15803D] w-5 text-center tabular-nums">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setItemQuantity(item.id, qty + 1)}
                                      aria-label={`Increase quantity of ${item.name}`}
                                      className="w-8 h-8 inline-flex items-center justify-center text-[#15803D] hover:bg-emerald-100 rounded-md"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => addItem(item, 1)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    Add to Cart
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-lg overflow-hidden bg-stone-100 shrink-0 self-center">
                              <img
                                src={imgUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {/* Separately identifiable Extra Charges & Add-ons */}
                {extraChargeItems.length > 0 && selectedCategoryId === 'all' && (
                  <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-4">
                    <div className="border-b border-stone-200 pb-2">
                      <h2 className="font-display text-xl font-bold text-[#2E1638]">
                        Extra Charges &amp; Add-ons
                      </h2>
                      <p className="text-xs text-stone-500 mt-0.5">
                        Optional add-ons such as extra cheese, chapati, dahi vati, or parcel
                        charges—can be added alongside any food or beverage item.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {extraChargeItems.map((extra) => {
                        const qty = qtyById.get(extra.id) ?? 0;
                        return (
                          <div
                            key={extra.id}
                            className="p-3.5 rounded-xl border border-stone-200 bg-[#FAF9F6] flex flex-col justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-stone-900">
                                  {extra.name}
                                </span>
                                <span className="font-mono text-xs font-semibold text-stone-800 tabular-nums">
                                  {formatINR(extra.price)}
                                </span>
                              </div>
                              {extra.description && (
                                <p className="text-xs text-stone-500 mt-1">{extra.description}</p>
                              )}
                            </div>

                            {!extra.is_available ? (
                              <span className="text-xs text-red-700 font-medium">Unavailable</span>
                            ) : qty > 0 ? (
                              <div className="inline-flex items-center justify-between border border-[#15803D] rounded-lg bg-white px-1 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => setItemQuantity(extra.id, qty - 1)}
                                  className="w-8 h-8 inline-flex items-center justify-center text-[#15803D]"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setItemQuantity(extra.id, qty + 1)}
                                  className="w-8 h-8 inline-flex items-center justify-center text-[#15803D]"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => addItem(extra, 1)}
                                className="w-full py-2 text-xs font-semibold text-[#15803D] bg-white border border-[#15803D]/40 hover:bg-emerald-50 rounded-lg"
                              >
                                + Add Extra
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Slim Sticky Cart Bar (<= 15% mobile viewport cap) */}
      {totalQuantity > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-[#2E1638] text-white border-t border-white/15 px-4 py-3 no-print">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-purple-200 tabular-nums">
                {totalQuantity} item{totalQuantity === 1 ? '' : 's'}
                {resolvedTable ? ` · ${resolvedTable.table_name}` : ''}
              </p>
              <p className="font-mono text-base font-bold text-[#FACC15] tabular-nums">
                {formatINR(grandTotal)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/cart')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg min-h-[44px] whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              Review Cart &amp; Order
            </button>
          </div>
        </div>
      )}

      <SiteFooter restaurant={menuData?.restaurant} onNavigate={onNavigate} />
    </div>
  );
};
