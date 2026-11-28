# PROJECT_STATUS – 13 RentHub

**Status:** complete except the limitations below.

## Links
- Repo: https://github.com/ArmanGrigoryan/renthub (branch `main`)
- Live demo: https://renthub-xi.vercel.app (Vercel Hobby + Neon free Postgres)
- Demo logins (fake): `owner@renthub.demo` (owner), `desk@renthub.demo` (front desk), password `demo1234`

## Architecture
Same foundation as 01-12, new domain: Category, Equipment (rate, deposit, specs), Unit, AddOn, MaintenanceBlock, Customer, Reservation (price snapshot, deposit settlement), ReservationAddOn, DamageReport, Setting. Pure rules in `src/lib/rules.ts` (inclusive day counting, range checks, overlap, quote with long-rental discount, cancellation fee, late days/fee, deposit settlement, workflow, overdue, utilisation); `src/lib/rental.ts` is the service layer (per-equipment advisory lock, first-free-unit assignment, guarded status changes, returns with damage and maintenance blocks). Raw SQL in the migration adds the `btree_gist` exclusion constraints for reservations and maintenance blocks plus CHECK constraints.

## Verified (actually run)
- `npx vitest run`: 36 passed (16 rules; 20 integration: server-side price recomputation, long-rental discount, next-unit assignment and refusal when full, staff unit pick, back-to-back vs shared day, database exclusion constraint refuses an overlap, 8 simultaneous requests -> exactly one wins, date/length/add-on validation, free vs 50% cancellation with deposit release, cancelled unit is bookable again, check-out timing, the demo workflow reserve/conflict/check-out/return/release, damage + late fee settlement incl. amount above the deposit, damage needs notes, major damage blocks the unit, maintenance conflict rules, availability grid, unit out of service refused with upcoming reservations, rate change affects only future bookings).
- Playwright e2e locally: 6 passed (EN/NL/FR, catalogue, sitemap/robots/404; login guard and role limits; owner creates equipment, live estimate 120.00 / 252.00 with discount, reservation, overlap rejected with a clear message, calendar shows the day full, back-to-back allowed; maintenance block refused over a booking and shown on the public calendar and admin calendar; early cancellation free, late cancellation fee 40.00; check-out, return, release, overdue list, damage + late fee settlement 100.00 retained / 50.00 refunded, damage report).
- Playwright e2e against the production URL: 6 passed.
- `npm run build`, `npx tsc --noEmit`, `npx eslint src prisma` clean; `node scripts/check-i18n.mjs` ok.
- Reservation dates for the "time passes" steps in e2e are moved with SQL (a check-out cannot happen before the first day, and bookings must start tomorrow or later).

## Known limitations
- No emails/payments/customer accounts; deposits are simulated. No equipment photos. No hourly or half-day rentals.
- Major damage creates the maintenance block even if confirmed reservations already fall inside it; staff get a warning with the count and must reassign them manually.
- Staff cannot edit add-ons, categories or settings (cancellation/discount rules) from the UI; they are set in the database/seed.
- Accessibility audit / Lighthouse not run; layouts not screenshot-reviewed.
- Demo and production share one Neon database; `npx prisma db seed` resets it.

## Next action
Project 14 (StayManager).
