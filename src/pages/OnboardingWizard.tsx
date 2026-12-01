import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  QrCode,
  Store,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createBulkTables,
  createMenuCategory,
  createMenuItem,
  createRestaurant,
  updateRestaurant,
} from '../lib/dataService.ts';
import { isValidWhatsAppNumber } from '../lib/whatsapp.ts';
import { DISH_IMAGE_PRESETS, slugify, type FoodType, type Restaurant } from '../types.ts';
import { SetupBanner } from '../components/SetupBanner.tsx';

interface OnboardingWizardProps {
  onNavigate: (to: string) => void;
}

interface DraftItem {
  name: string;
  price: string;
  category: string;
  food_type: FoodType;
  image_url: string;
}

const DEFAULT_STARTER_ITEMS: DraftItem[] = [
  {
    name: 'Paneer Butter Masala',
    price: '240',
    category: 'Main Course',
    food_type: 'veg',
    image_url: DISH_IMAGE_PRESETS[0].url,
  },
  {
    name: 'Butter Naan',
    price: '45',
    category: 'Breads',
    food_type: 'veg',
    image_url: DISH_IMAGE_PRESETS[1].url,
  },
  {
    name: 'Cold Coffee',
    price: '120',
    category: 'Beverages',
    food_type: 'veg',
    image_url: DISH_IMAGE_PRESETS[2].url,
  },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({ onNavigate }) => {
  const { user, isConfigured } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [createdRestaurant, setCreatedRestaurant] = useState<Restaurant | null>(null);

  // Step 1: Restaurant details
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [openingHours, setOpeningHours] = useState('09:00 AM - 11:00 PM');
  const [description, setDescription] = useState('');

  // Step 2: Starter Menu
  const [draftItems, setDraftItems] = useState<DraftItem[]>(DEFAULT_STARTER_ITEMS);

  // Step 3: Tables
  const [tableCount, setTableCount] = useState(6);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user) {
      setError('Please sign in first.');
      return;
    }
    if (name.trim().length < 2) {
      setError('Please enter your restaurant name.');
      return;
    }
    if (!isValidWhatsAppNumber(whatsappNumber)) {
      setError('Please enter a valid 10-digit WhatsApp number (e.g. 9876543210).');
      return;
    }

    setBusy(true);
    try {
      const rest = await createRestaurant({
        owner_id: user.id,
        name,
        slug: slug || slugify(name),
        whatsapp_number: whatsappNumber,
        contact_number: contactNumber || whatsappNumber,
        address,
        city,
        state: stateName,
        opening_hours: openingHours,
        description,
      });
      setCreatedRestaurant(rest);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create restaurant.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdRestaurant) return;
    setError(null);

    const validItems = draftItems.filter((i) => i.name.trim() && Number(i.price) >= 0);
    if (validItems.length === 0) {
      setStep(3);
      return;
    }

    setBusy(true);
    try {
      const uniqueCategories = Array.from(
        new Set(validItems.map((i) => i.category.trim() || 'Menu'))
      );
      const categoryIdByName = new Map<string, string>();
      for (let idx = 0; idx < uniqueCategories.length; idx++) {
        const catName = uniqueCategories[idx];
        const cat = await createMenuCategory({
          restaurant_id: createdRestaurant.id,
          name: catName,
          display_order: idx + 1,
        });
        categoryIdByName.set(catName, cat.id);
      }

      for (let idx = 0; idx < validItems.length; idx++) {
        const item = validItems[idx];
        const catName = item.category.trim() || 'Menu';
        const catId = categoryIdByName.get(catName);
        if (!catId) continue;
        await createMenuItem({
          restaurant_id: createdRestaurant.id,
          category_id: catId,
          name: item.name.trim(),
          price: Number(item.price) || 0,
          food_type: item.food_type,
          image_url: item.image_url,
          is_available: true,
          is_featured: idx === 0,
          display_order: idx + 1,
        });
      }

      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save menu items.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdRestaurant) return;
    setError(null);
    setBusy(true);
    try {
      const safeCount = Math.max(1, Math.min(50, Number(tableCount) || 4));
      await createBulkTables({
        restaurant_id: createdRestaurant.id,
        restaurant_slug: createdRestaurant.slug,
        startNumber: 1,
        count: safeCount,
      });
      await updateRestaurant(createdRestaurant.id, { onboarding_completed: true });
      onNavigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tables.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-heading text-lg font-bold text-slate-950 leading-none">
                Set Up Your Restaurant
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Go live with QR menus &amp; WhatsApp ordering in 3 quick steps
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Skip to Dashboard
          </button>
        </div>

        {!isConfigured && <SetupBanner />}

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { num: 1, label: 'Restaurant Info', icon: Store },
            { num: 2, label: 'Starter Menu', icon: UtensilsCrossed },
            { num: 3, label: 'Tables & QRs', icon: QrCode },
          ].map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <div
                key={s.num}
                className={`rounded-xl border px-3.5 py-3 flex items-center gap-2.5 ${
                  active
                    ? 'bg-white border-emerald-600 text-slate-950'
                    : done
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-white border-slate-200 text-slate-400'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    done
                      ? 'bg-emerald-700 text-white'
                      : active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                </div>
                <span className="text-xs font-semibold truncate">{s.label}</span>
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          {error && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleStep1} className="space-y-4">
              <div>
                <h2 className="font-heading text-xl font-bold text-slate-950">
                  1. Restaurant Details &amp; WhatsApp Number
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Customer QR orders will open directly to the WhatsApp number you enter here.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Restaurant / Dhaba Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!slugTouched) setSlug(slugify(e.target.value));
                    }}
                    placeholder="e.g. Rajo Dhaba"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Public Menu URL Slug *
                  </label>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="rajo-dhaba"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Preview: /menu/{slug || 'your-restaurant'}?table=1
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    WhatsApp Order Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="9876543210 or +919876543210"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Opening Hours
                  </label>
                  <input
                    type="text"
                    value={openingHours}
                    onChange={(e) => setOpeningHours(e.target.value)}
                    placeholder="09:00 AM - 11:00 PM"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Nagpur"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">State</label>
                  <input
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    placeholder="e.g. Maharashtra"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Contact Phone
                  </label>
                  <input
                    type="tel"
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Full Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Highway Road, Near Main Chowk"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Short Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Authentic North Indian dhaba & family restaurant"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={busy || !isConfigured}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg min-h-[44px]"
                >
                  {busy ? 'Creating...' : 'Save & Continue to Menu'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleStep2} className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-heading text-xl font-bold text-slate-950">
                    2. Add Your First Menu Items
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Edit these starter dishes or add your own—you can manage everything anytime from
                    the dashboard.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraftItems((prev) => [
                      ...prev,
                      {
                        name: '',
                        price: '150',
                        category: 'Main Course',
                        food_type: 'veg',
                        image_url: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Row
                </button>
              </div>

              <div className="space-y-3">
                {draftItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 items-center"
                  >
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => {
                        const copy = [...draftItems];
                        copy[idx] = { ...copy[idx], name: e.target.value };
                        setDraftItems(copy);
                      }}
                      placeholder="Dish name"
                      className="sm:col-span-4 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={item.category}
                      onChange={(e) => {
                        const copy = [...draftItems];
                        copy[idx] = { ...copy[idx], category: e.target.value };
                        setDraftItems(copy);
                      }}
                      placeholder="Category"
                      className="sm:col-span-3 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={item.price}
                      onChange={(e) => {
                        const copy = [...draftItems];
                        copy[idx] = { ...copy[idx], price: e.target.value };
                        setDraftItems(copy);
                      }}
                      placeholder="₹ Price"
                      className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                    />
                    <select
                      value={item.food_type}
                      onChange={(e) => {
                        const copy = [...draftItems];
                        copy[idx] = { ...copy[idx], food_type: e.target.value as FoodType };
                        setDraftItems(copy);
                      }}
                      className="sm:col-span-2 px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="veg">Veg</option>
                      <option value="non_veg">Non-Veg</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftItems((prev) => prev.filter((_, rowIdx) => rowIdx !== idx))
                      }
                      aria-label="Remove item"
                      className="sm:col-span-1 inline-flex items-center justify-center p-2 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Skip menu for now
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg min-h-[44px]"
                >
                  {busy ? 'Saving Menu...' : 'Save Menu & Add Tables'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleStep3} className="space-y-5">
              <div>
                <h2 className="font-heading text-xl font-bold text-slate-950">
                  3. Generate Your Table QR Codes
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Choose how many tables you have. We will create unique QR links (e.g.{' '}
                  <code className="font-mono">
                    /menu/{createdRestaurant?.slug || 'restaurant'}?table=1
                  </code>
                  ) ready to download and print.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Number of Tables (1 to 50)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={tableCount}
                  onChange={(e) => setTableCount(Number(e.target.value))}
                  className="w-40 px-3.5 py-2.5 text-base font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <p className="text-xs text-slate-500 mt-1.5">
                  Creates Table 01 through Table {String(Math.max(1, tableCount)).padStart(2, '0')}.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg min-h-[46px]"
                >
                  {busy ? 'Generating Tables...' : 'Finish & Open Dashboard'}
                  <Check className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
