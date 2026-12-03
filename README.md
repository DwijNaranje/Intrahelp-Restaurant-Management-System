# Café Durga – Hinjawadi Branch (Restaurant Website & Management System)

A dedicated, production-ready single-restaurant website, table-locked QR digital menu, WhatsApp ordering workflow, live order tracking portal, and role-separated management system built exclusively for **Café Durga – Hinjawadi Branch, Pune, Maharashtra**.

There is **no SaaS billing, monthly subscription, trial, expiry, or payment gate**. Public menu browsing and table ordering depend solely on Café Durga's `restaurants.is_active` status.

---

## 1. Architecture & Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8, Lucide Icons, Recharts, `qrcode`
- **Backend & Database**: Supabase PostgreSQL, Supabase Authentication, Row Level Security (RLS), Supabase Storage, Supabase Realtime
- **Single-Restaurant Architecture**: Exclusively serves **Café Durga – Hinjawadi Branch** (`slug = 'cafe-durga'`). No Supabase Edge Function deployment is required for normal operation.

### Application Routes

| Audience | Route | Purpose |
|---|---|---|
| Customer | `/` | Café Durga – Hinjawadi Branch landing page, featured specialties, hours, location, and published reviews |
| Customer | `/menu` | Full digital menu (supports `?restaurant=cafe-durga&table=1&v=1` QR deep links with locked table numbers) |
| Customer | `/cart` | Cart review, customer name/phone/notes, authoritative database order placement, and WhatsApp handoff |
| Customer | `/order/:tracking_token` | Live order status tracker (`Pending → Accepted → Preparing → Ready → Completed`) via Realtime + polling |
| Customer | `/order-history` | Device-local history of recent orders with quick links back to live status tracking |
| Customer | `/reviews` | Published customer reviews and verified post-order review submission |
| Auth Hub | `/login` | Staff role-selection hub linking to the dedicated role portals |
| Super Admin | `/admin_login` | Dedicated Super Admin email + password login → `/admin` |
| Owner Setup | `/regsiter_owner` (alias `/register_owner`) | Single-owner provisioning status and setup guidance |
| Owner | `/owner-login` | Dedicated Owner email + password login → `/owner` |
| Manager | `/manager_login` | Dedicated Manager email + password login → `/manager` |
| Protected | `/owner` | Café Durga Owner Dashboard (Overview, Live Orders, Analytics, Menu & Pricing, Tables & QR Codes, Reviews, Restaurant Profile) |
| Protected | `/manager` | Permission-scoped Manager Dashboard (`can_manage_orders`, `can_update_order_status`, `can_complete_orders`, `can_edit_items`, `can_edit_prices`, `can_view_analytics`) |
| Protected | `/admin` | Super Admin Portal for Café Durga – Hinjawadi Branch (Hotel Staff directory, Owner & Manager assignment, Branch & Owner controls, Audit Logs) |

---

## 2. Environment Variables

Create a local `.env` file (never commit `.env` to Git; `.gitignore` excludes all `.env*` files except `.env.example`):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

> **Security note**: Only the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the frontend. Never store passwords or service-role keys in frontend code or `.env`.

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

## 4. Supabase Database Migrations

All migrations are **non-destructive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `ON CONFLICT DO NOTHING`). They will **not** drop tables or delete production data.

Run these SQL files in exact order inside **Supabase Dashboard → SQL Editor**:

1. `supabase/migrations/001_cafe_durga_schema.sql` — Core tables, triggers, indexes, and Realtime publication entries.
2. `supabase/migrations/002_cafe_durga_rls_and_rpcs.sql` — RLS policies and `SECURITY DEFINER` RPCs.
3. `supabase/migrations/003_cafe_durga_storage.sql` — Public-read image buckets and tenant-scoped upload policies.
4. `supabase/migrations/004_cafe_durga_seed.sql` — Seeds **Café Durga – Hinjawadi Branch**, 10 tables, and the printed menu (**18 categories, 162 items**).
5. `supabase/migrations/005_single_restaurant_cafe_durga.sql` — Additive single-restaurant lock, single-active-owner unique index, and extended `update_order_workflow()` permission checks.
6. `supabase/migrations/006_remove_subscription_dependency.sql` — Removes subscription gating from `has_active_subscription()`, unblocking public menu loading and ordering whenever `restaurants.is_active = TRUE`, and aligns `owner_assign_manager()` with all 7 granular manager permissions.
7. `supabase/migrations/007_rbac_and_staff_management.sql` — Hardens strict owner/manager/admin RBAC, restores `order_status_history.restaurant_id` in `update_order_workflow()`, fixes ownership transfer & profile trigger handling, and adds audited Super Admin staff account controls.
8. `supabase/migrations/008_super_admin_only_staff_assignment.sql` — Enforces Super Admin-only Owner & Manager assignment across `owner_assign_manager()`, `restaurant_members` RLS policies & triggers, verified `auth.users` + `public.profiles` staff listing, and audited manager update/revocation RPCs.

---

## 5. Account Setup (Super Admin, Owner & Managers)

All staff accounts authenticate using standard **Supabase Auth email + password** sessions enforced by PostgreSQL Row Level Security. **Only Super Admin** can assign, replace, activate, deactivate, or revoke Owner and Manager roles.

### A. Super Admin (`/admin_login` → `/admin`)
- Existing Super Admin account (`dwijnaranje12@gmail.com`) is preserved unchanged.
- Sign in at `/admin_login` → lands on `/admin` to manage the **Hotel Staff** directory (assigned Owner, assigned Managers, and eligible unassigned registered users), toggle branch status, and inspect audit logs.

### B. Owner Setup (`/owner-login` → `/owner`)
1. Create the Owner user with email and strong password in **Supabase Dashboard → Authentication → Users** (mark email as confirmed).
2. Sign in to `/admin_login` as Super Admin → open **Hotel Staff** or **Branch & Owner** → assign that verified email as the Café Durga Owner (`admin_assign_restaurant_owner` RPC).
3. The Owner signs in at `/owner-login` → lands on `/owner`.

### C. Manager Setup (`/admin` → Hotel Staff; `/manager_login` → `/manager`)
1. Create the Manager user with email and strong password in **Supabase Dashboard → Authentication → Users** (mark email as confirmed).
2. Sign in to `/admin_login` as Super Admin → open **Hotel Staff** → assign the verified user as Manager and configure their operational permissions (`owner_assign_manager` RPC, strictly Super Admin-only).
3. Managers sign in at `/manager_login` using their **email + password**.
4. Only Super Admin can toggle manager Active/Inactive status, edit operational permissions, or revoke access inside `/admin` → **Hotel Staff**. Managers can reset passwords via **Forgot password?** on `/manager_login` or in Supabase Auth.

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
3. Ensure migrations `001` through `008` have been applied in Supabase SQL Editor in exact order.
4. Set your permanent domain inside `/owner` → **Tables & QR Codes** before printing table QR tents.
