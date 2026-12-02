# Café Durga — Hinjawadi Branch (Intrahelp Restaurant Management System)

A production-ready restaurant website, table-locked QR digital menu, WhatsApp ordering workflow, live order tracking portal, and multi-role restaurant management suite built for **Café Durga – Hinjawadi Branch, Pune** on the **Intrahelp** multi-tenant SaaS foundation.

---

## 1. Architecture & Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8, Lucide Icons, Recharts, `qrcode`
- **Backend & Database**: Supabase PostgreSQL, Supabase Authentication, Row Level Security (RLS), Supabase Storage, Supabase Realtime
- **Zero Forbidden Infrastructure**: No Firebase, Cloud SQL, Express server, Cashfree, Razorpay, Resend, or online payment gateway dependencies.
- **Pricing Model**: ₹5,000/month per restaurant, manually activated/extended/suspended by the Intrahelp Super Admin (`pending` by default; no automatic 30-day free trial or self-service billing).

### Application Routes

| Audience | Route | Purpose |
|---|---|---|
| Customer | `/` | Café Durga – Hinjawadi Branch landing page, featured specialties, hours, location, and published reviews |
| Customer | `/menu` | Full digital menu (supports `?restaurant=cafe-durga&table=1&v=1` QR deep links with locked table numbers) |
| Customer | `/cart` | Cart review, customer name/phone/notes, authoritative database order placement, and WhatsApp handoff |
| Customer | `/order/:tracking_token` | Live order status tracker (`Pending → Accepted → Preparing → Ready → Completed`) via Realtime + polling |
| Customer | `/order-history` | Device-local history of recent orders with quick links back to live status tracking |
| Customer | `/reviews` | Published customer reviews and verified post-order review submission |
| Management | `/login` | Role-aware sign-in (Owner, Manager, Super Admin) and owner registration |
| Management | `/owner` | Full Owner Dashboard (Overview, Live Orders, Analytics, Menu & Pricing, Tables & QR Codes, Managers, Reviews, Restaurant Profile, Subscription) |
| Management | `/manager` | Permission-scoped Manager Dashboard (`can_complete_orders`, `can_edit_items`, `can_edit_prices`, `can_view_analytics`, `can_manage_managers`) |
| Platform | `/admin` | Intrahelp Super Admin Portal (Restaurants, Subscriptions, Accounts, Platform Overview) |

---

## 2. Environment Variables

Create a local `.env` file (never commit `.env` to Git; `.gitignore` excludes all `.env*` files except `.env.example`):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

> **Security note**: Only the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the frontend. Never put a Supabase `service_role` key in client code, `.env`, Vercel, or Netlify.

---

## 3. Local Development

```bash
# Install dependencies
bun install
# or: npm install

# Run development server (http://localhost:3000)
npm run dev

# Type-check with TypeScript
npm run lint

# Build production bundle to dist/
npm run build

# Preview production build locally
npm run preview
```

---

## 4. Supabase Database Setup (Exact Migration Order)

All migrations are **non-destructive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `ON CONFLICT DO NOTHING`, safe owner-edit preservation). They will **not** drop or reset existing tables or orders.

Open your existing Supabase project → **SQL Editor** and run the 4 files in exact order:

1. `supabase/migrations/001_cafe_durga_schema.sql` — Creates all 14 multi-tenant tables, triggers (profile anti-escalation, delegated manager anti-escalation, order immutable field protection, cross-tenant category checks, pending ₹5,000/month subscription initialization), indexes, and Realtime publication entries.
2. `supabase/migrations/002_cafe_durga_rls_and_rpcs.sql` — Enables RLS on all 14 tables, creates least-privilege policies, revokes default `PUBLIC` execute grants, and creates all `SECURITY DEFINER` public customer, owner, manager, and Super Admin RPCs (`SET search_path = public`).
3. `supabase/migrations/003_cafe_durga_storage.sql` — Creates public-read storage buckets (`restaurant-logos`, `restaurant-banners`, `menu-items`) with strict MIME/size limits and single-level tenant-scoped upload/update/delete policies that block path traversal (`..`).
4. `supabase/migrations/004_cafe_durga_seed.sql` — Seeds **Café Durga – Hinjawadi Branch**, 10 default dining tables (`Table 01`–`Table 10`), and the complete printed menu (**18 categories, 162 items: 156 regular dishes + 6 extra charges**). Never overwrites owner-edited items and keeps the subscription in `pending` until manually activated by the Super Admin.

---

## 5. Account Setup (Super Admin, Owner & Managers)

### A. Super Admin Account (`dwijnaranje12@gmail.com`)
1. Sign up once via `/login` (or Supabase Dashboard → **Authentication → Users**).
2. Promote the account via Supabase **SQL Editor** (only a privileged DBA can promote a Super Admin — self-promotion from the browser is blocked by RLS and triggers):
   ```sql
   UPDATE public.profiles
   SET role = 'super_admin', account_status = 'active'
   WHERE lower(email) = 'dwijnaranje12@gmail.com';
   ```
3. Sign in at `/login` to access `/admin`, inspect **Café Durga – Hinjawadi Branch**, and manually activate its ₹5,000/month subscription when ready to accept customer orders.

### B. Café Durga Owner Account
1. Register the owner account at `/login` (or create the user in Supabase Auth).
2. Link the owner to **Café Durga – Hinjawadi Branch** via `/admin` (or SQL Editor by updating `restaurants.owner_id` and inserting an `owner` row into `restaurant_members`).
3. Sign in at `/login` → automatically routed to `/owner`.

### C. Manager Accounts
1. Inside `/owner` → **Managers** tab, create or assign a manager by email, display name, phone, and toggle individual permissions (`Complete Orders`, `Edit Menu Items`, `Edit Prices`, `View Analytics`, `Manage Team`).
2. Managers sign in at `/login` → automatically routed to `/manager`, where tabs and actions are enforced both in the UI and in Supabase RLS/RPCs.

---

## 6. Authoritative Menu Import & Owner Verification

- **Source**: Uploaded Café Durga – Hinjawadi Branch printed menu card (`Call: 9090149595 / 7770013030`, `Note: Please give us 15 mins for serve you`).
- **Imported totals**: **18 categories** and **162 items** (**156 regular dishes + 6 extra charges**).
- **Flagged for owner verification (3 items)**:
  1. `Jeera Rice (Half)` — ₹50.00 (printed as `Jeera Rice 50 / 80`; confirm Half/Full portion labels)
  2. `Jeera Rice (Full)` — ₹80.00 (printed as `Jeera Rice 50 / 80`; confirm Half/Full portion labels)
  3. `Cut Cheese Dosa` — ₹90.00 (printed as `90.00`, same price as `Cut Dosa 90.00`; confirm intended price)
- Owners can filter **Needs Verification** inside `/owner` → **Menu & Pricing**, review those 3 items, and click **Verify** once confirmed.

---

## 7. WhatsApp & Table QR Domain Configuration

### WhatsApp Ordering
1. Go to `/owner` → **Restaurant Profile**.
2. Confirm the restaurant's active WhatsApp number in international format without `+` (for example `919090149595` or `917770013030`) and check **"I have verified this WhatsApp number for receiving Café Durga orders"**.
3. Save changes. Every customer order is first validated and stored in PostgreSQL via `place_public_order`, and the WhatsApp message (`https://wa.me/<whatsapp_number>?text=...`) is generated exclusively from the saved database order items and authoritative database totals.

### Permanent Table QR Codes
- QR links automatically follow `https://<production-domain>/menu?restaurant=cafe-durga&table=<N>&v=<version>`.
- **Do not print QR cards while using a temporary preview or `localhost` URL.**
- Inside `/owner` → **Tables & QR Codes**, set your deployed Vercel/Netlify/custom domain in **QR Target Domain (Production URL)** and click **Apply Domain to All QRs**. All QR previews, individual PNG downloads, bulk PNG downloads, and print sheets will immediately encode your permanent production domain.

---

## 8. Deploying to Vercel

1. Push the repository to GitHub (`https://github.com/DwijNaranje/Intrahelp-Restaurant-Management-System.git`, branch `main`).
2. In **Vercel** → **Add New Project** → import `DwijNaranje/Intrahelp-Restaurant-Management-System`.
3. Vercel automatically reads `vercel.json`:
   - **Framework Preset**: Vite
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **SPA Rewrite**: All non-asset routes rewrite to `/index.html` so direct visits and page refreshes on `/menu`, `/cart`, `/order/:tracking_token`, `/owner`, `/manager`, and `/admin` return HTTP 200 without 404 errors.
4. Add Environment Variables in Vercel Project Settings:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Click **Deploy**.

---

## 9. Deploying to Netlify

1. Push the repository to GitHub (`main` branch).
2. In **Netlify** → **Add new site** → **Import an existing project** → select `DwijNaranje/Intrahelp-Restaurant-Management-System`.
3. Netlify automatically reads `netlify.toml`:
   - **Build Command**: `npm run build`
   - **Publish Directory**: `dist`
   - **SPA Fallback**: `/* -> /index.html` (`status = 200`)
4. Under **Site configuration → Environment variables**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Click **Deploy site**.

### Connecting a Custom Domain & Updating Supabase Auth URLs
1. Attach your custom domain in Vercel or Netlify (automatic HTTPS/SSL).
2. In **Supabase Dashboard → Authentication → URL Configuration**, add your production domain to **Site URL** and **Redirect URLs** (`https://yourdomain.com/**`).
3. Update **QR Target Domain** in `/owner` → **Tables & QR Codes** before printing table QR tents.

---

## 10. Post-Deployment Verification Checklist

- [ ] Run SQL migrations `001` through `004` in Supabase SQL Editor and confirm 18 categories + 162 menu items exist for `cafe-durga`.
- [ ] Promote Super Admin (`dwijnaranje12@gmail.com`), sign in at `/admin`, and manually activate Café Durga's ₹5,000/month subscription.
- [ ] Open `/`, `/menu?restaurant=cafe-durga&table=1`, `/cart`, `/order-history`, `/reviews`, `/login`, `/owner`, `/manager`, and `/admin` directly and press browser refresh on each (confirm HTTP 200, zero 404s).
- [ ] Verify WhatsApp number in `/owner` → **Restaurant Profile** and review the 3 flagged menu items in **Menu & Pricing**.
- [ ] Place a real test order from `/menu?restaurant=cafe-durga&table=1`, confirm it persists in Supabase, opens WhatsApp with authoritative totals, and updates live in `/owner`, `/manager`, and `/order/:tracking_token`.
- [ ] Configure the live production URL in `/owner` → **Tables & QR Codes**, download a QR card, and scan it with a phone camera.
