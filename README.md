# Café Durga – Hinjawadi Branch (Restaurant Website & Management System)

A dedicated, production-ready single-restaurant website, table-locked QR digital menu, WhatsApp ordering workflow, live order tracking portal, and role-separated restaurant management system built exclusively for **Café Durga – Hinjawadi Branch, Pune, Maharashtra**.

---

## 1. Architecture & Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8, Lucide Icons, Recharts, `qrcode`
- **Backend & Database**: Supabase PostgreSQL, Supabase Authentication, Row Level Security (RLS), Supabase Storage, Supabase Realtime, Supabase Edge Functions
- **Single-Restaurant Architecture**: Exclusively serves **Café Durga – Hinjawadi Branch** (`slug = 'cafe-durga'`). Additional restaurant creation is blocked at the database layer, and only one active Owner account can be registered.

### Application Routes

| Audience | Route | Purpose |
|---|---|---|
| Customer | `/` | Café Durga – Hinjawadi Branch landing page, featured specialties, hours, location, and published reviews |
| Customer | `/menu` | Full digital menu (supports `?restaurant=cafe-durga&table=1&v=1` QR deep links with locked table numbers) |
| Customer | `/cart` | Cart review, customer name/phone/notes, authoritative database order placement, and WhatsApp handoff |
| Customer | `/order/:tracking_token` | Live order status tracker (`Pending → Accepted → Preparing → Ready → Completed`) via Realtime + polling |
| Customer | `/order-history` | Device-local history of recent orders with quick links back to live status tracking |
| Customer | `/reviews` | Published customer reviews and verified post-order review submission |
| Auth Hub | `/login` | Clean staff role-selection hub linking to the dedicated role portals |
| Super Admin | `/admin_login` | Dedicated Super Admin email + password login → `/admin` |
| Owner Setup | `/regsiter_owner` (alias `/register_owner`) | One-time single-owner registration for Café Durga – Hinjawadi Branch → `/owner` |
| Owner | `/owner-login` | Dedicated Owner email + password login → `/owner` |
| Manager | `/manager_login` | Dedicated Manager username + password login (server-side lookup) → `/manager` |
| Protected | `/owner` | Café Durga Owner Dashboard (Overview, Live Orders, Analytics, Menu & Pricing, Tables & QR Codes, Managers, Reviews, Restaurant Profile, Subscription) |
| Protected | `/manager` | Permission-scoped Manager Dashboard (`can_manage_orders`, `can_update_order_status`, `can_complete_orders`, `can_edit_items`, `can_edit_prices`, `can_view_analytics`, `can_manage_managers`) |
| Protected | `/admin` | Super Admin Portal for Café Durga – Hinjawadi Branch (Subscription, Branch & Owner, Staff Accounts, Audit Logs) |

---

## 2. Environment Variables

Create a local `.env` file (never commit `.env` to Git; `.gitignore` excludes all `.env*` files except `.env.example`):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

> **Security note**: Only the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the frontend. `SUPABASE_SERVICE_ROLE_KEY` is used strictly inside Supabase Edge Functions (`Deno.env.get`) and is never exposed in client code, `.env`, Vercel, or Netlify.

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

# Run automated verification tests
bun src/lib/authRouting.test.ts

# Build production bundle to dist/
npm run build

# Preview production build locally
npm run preview
```

---

## 4. Supabase Database Migrations & Edge Functions

All migrations are **non-destructive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `ON CONFLICT DO NOTHING`). They will **not** drop tables or delete production data.

### A. Run SQL Migrations in Exact Order (Supabase SQL Editor)

1. `supabase/migrations/001_cafe_durga_schema.sql` — Core tables, triggers, indexes, and Realtime publication entries.
2. `supabase/migrations/002_cafe_durga_rls_and_rpcs.sql` — RLS policies and `SECURITY DEFINER` RPCs.
3. `supabase/migrations/003_cafe_durga_storage.sql` — Public-read image buckets and tenant-scoped upload policies.
4. `supabase/migrations/004_cafe_durga_seed.sql` — Seeds **Café Durga – Hinjawadi Branch**, 10 tables, and the printed menu (**18 categories, 162 items**).
5. `supabase/migrations/005_single_restaurant_cafe_durga.sql` — Additive single-restaurant lock, `profiles.username` column + unique case-insensitive index, atomic `claim_cafe_durga_owner()` & `cafe_durga_owner_exists()` RPCs, single-active-owner unique index, and extended `update_order_workflow()` permission checks (`can_manage_orders`, `can_update_order_status`, `can_complete_orders`).

### B. Deploy Supabase Edge Functions

```bash
# Log in and link your existing Supabase project
supabase login
supabase link --project-ref <your-project-ref>

# Deploy all 3 dedicated Café Durga Edge Functions
supabase functions deploy register-cafe-durga-owner --no-verify-jwt
supabase functions deploy manager-username-login --no-verify-jwt
supabase functions deploy manage-cafe-durga-manager
```

> `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically into Supabase Edge Functions. Optionally set `ALLOWED_ORIGINS` (comma-separated list of your production frontend origins) via `supabase secrets set ALLOWED_ORIGINS=https://your-domain.vercel.app`.

---

## 5. Role Workflows (Super Admin, Owner & Managers)

### A. Super Admin (`/admin_login` → `/admin`)
- Existing Super Admin account (`dwijnaranje12@gmail.com`) is preserved unchanged.
- Sign in at `/admin_login` → lands on `/admin` to manage Café Durga's subscription status, verify branch ownership, inspect staff accounts, and review audit logs.

### B. First-Time Owner Registration (`/regsiter_owner` or `/register_owner` → `/owner`)
1. Open `/regsiter_owner` (or `/register_owner`).
2. Enter Full Name, Email, Phone, Password (min 8 chars), and Confirm Password.
3. Submit — the `register-cafe-durga-owner` Edge Function atomically creates the owner account and locks ownership exclusively to **Café Durga – Hinjawadi Branch**.
4. Once an owner exists, any future visitor to `/regsiter_owner` sees *"Café Durga already has an owner account. Please use Owner Login."*
5. Returning owners sign in at `/owner-login`.

### C. Manager Creation & Username Login (`/owner` → Managers; `/manager_login` → `/manager`)
1. Sign in as the Owner at `/owner-login` → open **Managers**.
2. Create a manager with **Full Name**, **Unique Username**, **Password**, **Confirm Password**, optional **Phone**, and toggle their 7 granular permissions.
3. Share the username and password with the manager.
4. Managers sign in at `/manager_login` using their **username + password**.
5. Owners can activate/deactivate managers (immediately blocking deactivated managers from signing in) or reset a manager's password directly inside `/owner` → **Managers**.

---

## 6. Authoritative Menu & Owner Verification

- **Imported totals**: **18 categories** and **162 items** (**156 regular dishes + 6 extra charges**).
- **Flagged for owner verification (3 items)**:
  1. `Jeera Rice (Half)` — ₹50.00
  2. `Jeera Rice (Full)` — ₹80.00
  3. `Cut Cheese Dosa` — ₹90.00

---

## 7. Deploying to Vercel or Netlify

Both `vercel.json` and `netlify.toml` include SPA fallbacks rewriting all routes (`/admin_login`, `/regsiter_owner`, `/register_owner`, `/owner-login`, `/manager_login`, `/login`, `/owner`, `/manager`, `/admin`, `/menu`, `/cart`, `/order/:tracking_token`, `/order-history`, `/reviews`) to `/index.html` with HTTP 200.

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel or Netlify project environment variables.
2. In **Supabase Dashboard → Authentication → URL Configuration**, add your production domain to **Site URL** and **Redirect URLs** (`https://yourdomain.com/**`).
3. Deploy the 3 Edge Functions and apply migration `005_single_restaurant_cafe_durga.sql`.
4. Set your permanent domain inside `/owner` → **Tables & QR Codes** before printing table QR tents.
