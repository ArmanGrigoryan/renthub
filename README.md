# RentHub

A demo equipment rental website and back office: customers browse equipment, check an availability calendar, see the price and deposit up front and reserve a unit for their dates; staff check units out, record returns and damage, and manage units and maintenance.

All businesses, people and prices are fictional. Deposits are simulated: no payment details are collected and nothing is charged.

## Features

**Public site (EN / NL / FR)**
- Home, equipment list with category filter, equipment page with specifications, daily rate, deposit, a 6-week **availability calendar** (free units per day), optional add-ons and a **live price estimate** (same pricing function the server uses).
- Reservation request: the system assigns the first free unit of that equipment. Private reservation page (`/{lang}/reservation/{token}`) with the price breakdown, deposit status, terms and a **Cancel** button (free until N days before the start, otherwise a fee).
- SEO: per-page metadata and hreflang, sitemap with equipment pages, `robots.txt`, `Product`/`Offer` JSON-LD from real data only. Reservation, admin and login pages are `noindex`.

**Back office (`/{lang}/admin`, login required, roles OWNER / STAFF)**
- Dashboard: utilisation next 14 days, units out, overdue items, returns due in 7 days, revenue estimate this month.
- Calendar: one row per unit for the next 21 days (R reserved, O out, M maintenance).
- Reservations: staff booking of a **specific unit**, check-out (not before the first day), return form (good / minor / major damage, damage charge, notes, maintenance days), cancel.
- Equipment and units: create equipment (owner), rates and deposit (new rates apply to future reservations only), add units, take units out of service (refused while they have upcoming reservations), maintenance blocks (refused over an active reservation). Customers, returns and damage reports, activity log (owner).

**Rules (tested)**
- Dates are inclusive; a booking starts tomorrow or later, lasts at most 30 days and starts within 180 days.
- Overlaps are refused twice: by a check under a per-equipment advisory lock, and by a PostgreSQL **exclusion constraint** (`btree_gist`) on `(unit, daterange)` for active reservations. 8 simultaneous requests for the last unit: exactly one wins.
- 7+ day rentals get 10% off the rental (not the add-ons). Late return = daily rate per extra day. Damage and late fees come out of the deposit first; the rest is refunded and anything above the deposit stays due.
- A good return releases the unit at once; major damage blocks it for maintenance. Prices are always recomputed on the server.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL + Prisma 7 · Auth.js v5 · Zod · Vitest · Playwright. Dictionary i18n with a key-parity check.

## Run locally
```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, DIRECT_URL, AUTH_SECRET
npx prisma migrate deploy
npx prisma db seed          # demo data; also resets it
npm run dev
```
Demo logins (fake): `owner@renthub.demo` (owner), `desk@renthub.demo` (front desk), password `demo1234`.

## Tests
```bash
npx vitest run              # 16 rule unit tests + 20 integration tests (use the configured database)
npm run build && npx playwright test
BASE_URL=https://your-deployment.vercel.app npx playwright test
node scripts/check-i18n.mjs
```

## Deploy
Vercel (Hobby) + Neon (free Postgres). Set `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `NEXT_PUBLIC_SITE_URL`.

## Limitations
No emails, payments or customer accounts; no equipment photos (specifications only); no half-day or hourly rentals; one language-independent specification text per item; polling instead of WebSockets.
