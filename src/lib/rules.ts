// Pure rental rules (no database access) so they are easy to test. Money is integer cents; dates are "YYYY-MM-DD" strings (inclusive ranges).

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d)) && new Date(ms(d)).toISOString().slice(0, 10) === d;

/** Number of rental days, counting both the first and the last day. */
export const rentalDays = (start: string, end: string) => Math.round((ms(end) - ms(start)) / DAY) + 1;

export const MAX_DAYS = 30;
export const MAX_AHEAD = 180;

export type RangeCheck = "OK" | "BAD_DATE" | "ORDER" | "PAST" | "TOO_LONG" | "TOO_FAR";

/** A booking must start tomorrow or later, end on or after the start, last at most 30 days and start within 180 days. */
export function checkRange(start: string, end: string, today: string): RangeCheck {
  if (!isDate(start) || !isDate(end)) return "BAD_DATE";
  if (end < start) return "ORDER";
  if (start <= today) return "PAST";
  if (rentalDays(start, end) > MAX_DAYS) return "TOO_LONG";
  if (start > addDays(today, MAX_AHEAD)) return "TOO_FAR";
  return "OK";
}

/** Inclusive ranges overlap when each starts on or before the day the other ends. */
export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart <= bEnd && bStart <= aEnd;

export type Quote = { days: number; grossCents: number; discountCents: number; rentalCents: number; addOnsCents: number; totalCents: number; depositCents: number };

/**
 * Price of a rental. A long rental (from `longDays` days) gets `longPct` percent off the rental (not the add-ons).
 * Add-ons are flat prices per rental. The deposit is separate: it is held, not part of the total.
 */
export function quote(i: { days: number; dailyCents: number; depositCents: number; addOnCents: number[]; longDays?: number; longPct?: number }): Quote {
  const grossCents = i.days * i.dailyCents;
  const discountCents = i.days >= (i.longDays ?? 7) ? Math.round((grossCents * (i.longPct ?? 10)) / 100) : 0;
  const rentalCents = grossCents - discountCents;
  const addOnsCents = i.addOnCents.reduce((s, c) => s + c, 0);
  return { days: i.days, grossCents, discountCents, rentalCents, addOnsCents, totalCents: rentalCents + addOnsCents, depositCents: i.depositCents };
}

/** Cancelling at least `freeDays` days before the start is free; later costs `feePct` percent of the rental total (add-ons included). */
export function cancellationFee(totalCents: number, start: string, today: string, freeDays: number, feePct: number) {
  const daysBefore = Math.round((ms(start) - ms(today)) / DAY);
  return daysBefore >= freeDays ? 0 : Math.round((totalCents * feePct) / 100);
}

/** Full days a unit came back after the end of the rental (0 when on time or early). */
export const lateDays = (end: string, returned: string) => Math.max(0, Math.round((ms(returned) - ms(end)) / DAY));
/** Each late day costs the daily rate. */
export const lateFeeCents = (late: number, dailyCents: number) => late * dailyCents;

export type Settlement = { retainedCents: number; refundedCents: number; extraDueCents: number };

/** Damage and late fees are taken from the deposit first; whatever is left is refunded, and anything above the deposit is still due. */
export function settleDeposit(depositCents: number, damageCents: number, lateCents: number): Settlement {
  const due = damageCents + lateCents;
  const retainedCents = Math.min(depositCents, due);
  return { retainedCents, refundedCents: depositCents - retainedCents, extraDueCents: due - retainedCents };
}

export type ResStatus = "CONFIRMED" | "CHECKED_OUT" | "RETURNED" | "CANCELLED";
export type MoveCheck = "OK" | "BAD_TRANSITION" | "TOO_EARLY";

/** CONFIRMED -> CHECKED_OUT (not before the start date) -> RETURNED, or CONFIRMED -> CANCELLED. Nothing else. */
export function checkMove(from: ResStatus, to: ResStatus, start: string, today: string): MoveCheck {
  if (from === "CONFIRMED" && to === "CHECKED_OUT") return today >= start ? "OK" : "TOO_EARLY";
  if (from === "CONFIRMED" && to === "CANCELLED") return "OK";
  if (from === "CHECKED_OUT" && to === "RETURNED") return "OK";
  return "BAD_TRANSITION";
}

/** A unit still out after the end date is overdue. */
export const isOverdue = (end: string, status: ResStatus, today: string) => status === "CHECKED_OUT" && end < today;

/** Share of unit-days that are booked, as a whole percentage (0 when there is nothing to book). */
export const utilisationPct = (bookedUnitDays: number, unitDays: number) => (unitDays <= 0 ? 0 : Math.round((bookedUnitDays / unitDays) * 100));

/** Number of days of [a, b] that fall inside [from, to] (all inclusive). */
export function daysInside(a: string, b: string, from: string, to: string) {
  const s = a > from ? a : from;
  const e = b < to ? b : to;
  return e < s ? 0 : rentalDays(s, e);
}

export const dayList = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));

export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
