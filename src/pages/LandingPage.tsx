import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChefHat,
  ExternalLink,
  MessageSquare,
  QrCode,
  Smartphone,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  fetchFeaturedPublicRestaurant,
  submitContactInquiry,
} from '../lib/dataService.ts';
import { buildTableMenuPath, buildWhatsAppOrderMessage } from '../lib/whatsapp.ts';
import { DISH_IMAGE_PRESETS, HERO_IMAGE_URL } from '../types.ts';

interface LandingPageProps {
  onNavigate: (to: string) => void;
}

const SAMPLE_WHATSAPP_MESSAGE = buildWhatsAppOrderMessage({
  restaurantName: 'Rajo Dhaba',
  tableName: 'Table 04',
  orderCode: 'ORD-1024',
  customerName: 'Rahul Sharma',
  customerPhone: '+91 9876543210',
  items: [
    { name: 'Paneer Butter Masala', quantity: 2, unitPrice: 240, lineTotal: 480 },
    { name: 'Butter Naan', quantity: 4, unitPrice: 45, lineTotal: 180 },
  ],
  totalAmount: 660,
});

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const { user, profile, isConfigured } = useAuth();
  const [featuredRestaurant, setFeaturedRestaurant] = useState<{
    slug: string;
    name: string;
    table_number: number | null;
  } | null>(null);

  const [inquiryName, setInquiryName] = useState('');
  const [inquiryPhone, setInquiryPhone] = useState('');
  const [inquiryRestaurant, setInquiryRestaurant] = useState('');
  const [inquiryCity, setInquiryCity] = useState('');
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [inquiryNotice, setInquiryNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    fetchFeaturedPublicRestaurant()
      .then((res) => setFeaturedRestaurant(res))
      .catch(() => {});
  }, [isConfigured]);

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryName.trim() || !inquiryPhone.trim()) {
      setInquiryNotice({ type: 'error', text: 'Please enter your name and phone number.' });
      return;
    }
    setSubmitting(true);
    setInquiryNotice(null);
    try {
      await submitContactInquiry({
        name: inquiryName,
        phone: inquiryPhone,
        restaurant_name: inquiryRestaurant,
        city: inquiryCity,
        message: inquiryMessage,
      });
      setInquiryName('');
      setInquiryPhone('');
      setInquiryRestaurant('');
      setInquiryCity('');
      setInquiryMessage('');
      setInquiryNotice({
        type: 'success',
        text: 'Thank you. Our onboarding team will contact you shortly.',
      });
    } catch (err) {
      setInquiryNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send inquiry right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const liveDemoPath = featuredRestaurant
    ? buildTableMenuPath(featuredRestaurant.slug, featuredRestaurant.table_number ?? 1)
    : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <span className="font-heading font-bold text-lg tracking-tight text-slate-900 block leading-none">
                Intrahelp
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                QR Menu &amp; WhatsApp Orders
              </span>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-slate-900 transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-slate-900 transition-colors">
              Features
            </a>
            <a href="#pricing" className="hover:text-slate-900 transition-colors">
              Pricing
            </a>
            <a href="#contact" className="hover:text-slate-900 transition-colors">
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onNavigate(profile?.role === 'super_admin' ? '/admin' : '/dashboard')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Open {profile?.role === 'super_admin' ? 'Admin Portal' : 'Dashboard'}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="px-3.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/register')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Start Your Menu
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
                Built for Indian Dhabas · Cafés · Restaurants · Hotels
              </p>

              <h1 className="font-heading text-4xl sm:text-5xl font-bold tracking-tight text-slate-950 leading-[1.12]">
                Ditch printed menus. Take table orders directly on WhatsApp.
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Place a unique QR code on every table. Customers scan with their phone camera,
                browse your digital menu, add dishes to their cart, and send their structured order
                straight to your restaurant WhatsApp—no app download required.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/register')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors min-h-[48px]"
                >
                  Register Your Restaurant
                  <ArrowRight className="w-4 h-4" />
                </button>

                {liveDemoPath ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(liveDemoPath)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[48px]"
                  >
                    Open Live Menu ({featuredRestaurant?.name})
                    <ExternalLink className="w-4 h-4" />
                  </button>
                ) : (
                  <a
                    href="#whatsapp-preview"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[48px]"
                  >
                    See WhatsApp Order Flow
                  </a>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-slate-600">
                <span>Zero printing cost</span>
                <span className="text-slate-300">·</span>
                <span>Table-wise QR codes</span>
                <span className="text-slate-300">·</span>
                <span>Instant menu price updates</span>
                <span className="text-slate-300">·</span>
                <span className="tabular-nums">Flat ₹5,000 / month</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 shadow-sm">
                <img
                  src={HERO_IMAGE_URL}
                  alt="Customer scanning table QR code at a modern Indian restaurant"
                  referrerPolicy="no-referrer"
                  className="w-full h-[320px] sm:h-[400px] object-cover"
                />
                <div className="bg-slate-950/90 text-white px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-emerald-400 font-medium">Table 04 · Live QR Menu</p>
                    <p className="text-sm font-semibold truncate">
                      Scan &rarr; Pick Dishes &rarr; Order on WhatsApp
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-300 shrink-0">
                    /menu/your-dhaba?table=4
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700 mb-2">
              Simple 4-Step Flow
            </p>
            <h2 className="font-heading text-3xl font-bold tracking-tight text-slate-950">
              How Intrahelp works at every table
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: '01',
                icon: Store,
                title: 'Create Your Menu',
                desc: 'Add categories, dishes, prices, veg/non-veg labels, and food photos from your phone or laptop.',
              },
              {
                step: '02',
                icon: QrCode,
                title: 'Print Table QR Codes',
                desc: 'Add tables and download ready-to-print QR standees with your restaurant name and table number.',
              },
              {
                step: '03',
                icon: Smartphone,
                title: 'Customers Scan & Order',
                desc: 'Diners scan the QR, browse on their mobile browser, and tap Order on WhatsApp—no app needed.',
              },
              {
                step: '04',
                icon: MessageSquare,
                title: 'Receive on WhatsApp',
                desc: 'Get itemized orders with table number and total on WhatsApp while every order logs in your dashboard.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <item.icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="font-heading text-lg font-semibold text-slate-900 mb-2">
                    {item.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* WhatsApp Message Preview + Dish Showcase */}
      <section id="whatsapp-preview" className="py-16 bg-white border-y border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
                Crystal-Clear Kitchen Orders
              </p>
              <h2 className="font-heading text-3xl font-bold tracking-tight text-slate-950">
                Every WhatsApp order arrives clean, accurate, and ready for the kitchen.
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                No confusing voice notes or handwriting errors. Intrahelp verifies item availability
                and prices from your database, saves the order under a unique Order ID, and opens
                WhatsApp pre-filled with the exact bill.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                {DISH_IMAGE_PRESETS.map((dish) => (
                  <div
                    key={dish.label}
                    className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={dish.url}
                      alt={dish.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-28 object-cover"
                    />
                    <p className="px-3 py-2 text-xs font-medium text-slate-800 truncate">
                      {dish.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="bg-slate-900 text-slate-100 rounded-2xl p-6 border border-slate-800">
                <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">WhatsApp Order Preview</p>
                      <p className="text-xs text-slate-400">Sent directly to restaurant number</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-emerald-400">#ORD-1024</span>
                </div>
                <pre className="text-xs sm:text-sm font-mono whitespace-pre-wrap leading-relaxed text-emerald-50 bg-slate-950/70 rounded-xl p-4 border border-slate-800 overflow-x-auto">
                  {SAMPLE_WHATSAPP_MESSAGE}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Key Features */}
      <section id="features" className="py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700 mb-2">
              Everything You Need, Nothing You Don&apos;t
            </p>
            <h2 className="font-heading text-3xl font-bold tracking-tight text-slate-950">
              Built for busy restaurant owners—manage from any phone
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                icon: UtensilsCrossed,
                title: 'Multi-Restaurant Support',
                desc: 'Manage one dhaba or ten outlets under a single owner account with separate menus, tables, and WhatsApp numbers.',
              },
              {
                icon: QrCode,
                title: 'Printable Table QR Cards',
                desc: 'Download individual PNG cards, bulk-download all tables, or print an A4 QR sheet in one click.',
              },
              {
                icon: ChefHat,
                title: 'Live Order & Review Tracking',
                desc: 'Every QR order is saved in real time with status tracking (Pending to Completed) plus verified customer ratings.',
              },
            ].map((feat) => (
              <div key={feat.title} className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center mb-4">
                  <feat.icon className="w-5 h-5" />
                </div>
                <h3 className="font-heading text-lg font-semibold text-slate-900 mb-2">
                  {feat.title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Simple Pricing */}
      <section id="pricing" className="py-16 bg-white border-y border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-10">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700 mb-2">
              Transparent Monthly Pricing
            </p>
            <h2 className="font-heading text-3xl font-bold tracking-tight text-slate-950">
              One simple plan per restaurant
            </h2>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 sm:p-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-7 space-y-4">
              <h3 className="font-heading text-2xl font-bold text-slate-950">
                Intrahelp Monthly Restaurant Plan
              </h3>
              <p className="text-sm text-slate-600">
                Everything needed to launch digital QR menus and WhatsApp ordering for your outlet
                with zero per-order commission.
              </p>
              <ul className="space-y-2.5 text-sm text-slate-700 pt-1">
                {[
                  'Unlimited menu categories, dishes & food photos',
                  'Unlimited tables & downloadable printable QR cards',
                  'Direct WhatsApp ordering with Order ID tracking',
                  'Live owner order dashboard & customer reviews',
                  'Zero data deletion if subscription pauses or expires',
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-5 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
              <div>
                <span className="font-heading text-4xl font-bold text-slate-950 tabular-nums">
                  ₹5,000
                </span>
                <span className="text-sm text-slate-500"> / month</span>
                <p className="text-xs text-slate-500 mt-1">Per restaurant · 30-day cycle</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors min-h-[46px]"
              >
                Create Your Restaurant
                <ArrowRight className="w-4 h-4" />
              </button>
              <p className="text-xs text-slate-500">0% commission on customer orders</p>
            </div>
          </div>
        </div>
      </section>

      {/* Contact / Onboarding Inquiry */}
      <section id="contact" className="py-16 lg:py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="font-heading text-2xl font-bold text-slate-950">
                Want help setting up your restaurant menu?
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Leave your details and our team will call you back to get your QR codes ready.
              </p>
            </div>

            <form onSubmit={handleInquirySubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Your Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={inquiryName}
                    onChange={(e) => setInquiryName(e.target.value)}
                    placeholder="e.g. Rajesh Patel"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    WhatsApp / Phone Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={inquiryPhone}
                    onChange={(e) => setInquiryPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Restaurant / Dhaba Name
                  </label>
                  <input
                    type="text"
                    value={inquiryRestaurant}
                    onChange={(e) => setInquiryRestaurant(e.target.value)}
                    placeholder="e.g. Rajo Dhaba"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">City</label>
                  <input
                    type="text"
                    value={inquiryCity}
                    onChange={(e) => setInquiryCity(e.target.value)}
                    placeholder="e.g. Nagpur, Pune, Indore"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Message (optional)
                </label>
                <textarea
                  rows={3}
                  value={inquiryMessage}
                  onChange={(e) => setInquiryMessage(e.target.value)}
                  placeholder="Tell us how many tables or outlets you have..."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {inquiryNotice && (
                <p
                  className={`text-sm font-medium ${
                    inquiryNotice.type === 'success' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {inquiryNotice.text}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors min-h-[44px]"
              >
                {submitting ? 'Sending...' : 'Request Callback'}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-slate-950 text-slate-400 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-white font-semibold">
            <QrCode className="w-4 h-4 text-emerald-400" />
            <span>Intrahelp Restaurant Management System</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="hover:text-white transition-colors"
            >
              Owner Login
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="hover:text-white transition-colors"
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin-login')}
              className="hover:text-white transition-colors"
            >
              Platform Admin
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
