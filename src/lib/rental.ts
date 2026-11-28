import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, cancellationFee, checkMove, checkRange, dayList, isDate, lateDays, lateFeeCents, quote, rentalDays, settleDeposit, slugify, type ResStatus } from "@/lib/rules";

export class RentError extends Error {
  constructor(
    public code: "INVALID" | "NOT_FOUND" | "BAD_DATE" | "PAST" | "TOO_LONG" | "TOO_FAR" | "UNAVAILABLE" | "CONFLICT" | "BAD_STATE" | "BAD_TRANSITION" | "TOO_EARLY" | "DUPLICATE",
    public detail?: string,
  ) {
    super(code);
  }
}

type Tx = Prisma.TransactionClient;
const ACTIVE = ["CONFIRMED", "CHECKED_OUT"] as const;
export const todayStr = () => new Date().toISOString().slice(0, 10);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const ds = (d: Date) => d.toISOString().slice(0, 10);

/** Interactive transaction with a generous timeout: bookings of the same equipment queue behind an advisory lock. */
const inTx = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn, { maxWait: 15_000, timeout: 30_000 });
const lockEquipment = (tx: Tx, equipmentId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"equipment:" + equipmentId}))`;
const log = (tx: Tx, actor: string, action: string, entity: string, entityId?: string, detail?: string) => tx.activityLog.create({ data: { actor, action, entity, entityId, detail } });

/** The database refuses overlapping reservations or blocks with an exclusion constraint; this recognises that error. */
export function isOverlapError(e: unknown) {
  const x = e as { message?: string; meta?: unknown; cause?: { message?: string } };
  return /no_overlap|23P01|exclusion/i.test(`${x?.message ?? ""} ${JSON.stringify(x?.meta ?? {})} ${x?.cause?.message ?? ""}`);
}

export async function getSettings() {
  return (await db.setting.findUnique({ where: { id: 1 } })) ?? { id: 1, cancelFreeDays: 2, cancelFeePct: 50, longRentalDays: 7, longRentalPct: 10 };
}

/** Is this unit free on every day of the range (no active reservation, no maintenance block)? */
async function unitFree(tx: Tx, unitId: string, start: string, end: string, ignoreReservationId?: string) {
  const [res, block] = await Promise.all([
    tx.reservation.count({ where: { unitId, status: { in: [...ACTIVE] }, startDate: { lte: dayDate(end) }, endDate: { gte: dayDate(start) }, ...(ignoreReservationId ? { id: { not: ignoreReservationId } } : {}) } }),
    tx.maintenanceBlock.count({ where: { unitId, startDate: { lte: dayDate(end) }, endDate: { gte: dayDate(start) } } }),
  ]);
  return res === 0 && block === 0;
}

export const reserveInput = z.object({
  customerName: z.string().trim().min(2).max(80),
  customerEmail: z.string().trim().email().max(120),
  customerPhone: z.string().trim().max(30).optional(),
  equipmentId: z.string().optional(),
  unitId: z.string().optional(),
  startDate: z.string(),
  endDate: z.string(),
  addOnIds: z.array(z.string()).max(10).default([]),
  locale: z.enum(["en", "nl", "fr"]).default("en"),
});

/**
 * Reserves equipment for a date range. A customer picks the equipment and gets the first free unit; staff may pick a specific unit.
 * The price is always recomputed here. Overlaps are refused twice: by this check (under a per-equipment lock) and by the database.
 */
export async function reserve(raw: unknown, actor = "customer", today = todayStr()) {
  const p = reserveInput.safeParse(raw);
  if (!p.success) throw new RentError("INVALID");
  const i = p.data;
  if (!i.equipmentId && !i.unitId) throw new RentError("INVALID");
  const range = checkRange(i.startDate, i.endDate, today);
  if (range !== "OK") throw new RentError(range === "ORDER" || range === "BAD_DATE" ? "BAD_DATE" : range);
  const settings = await getSettings();
  const token = randomBytes(18).toString("base64url");
  try {
    return await inTx(async (tx) => {
      let equipmentId = i.equipmentId;
      if (i.unitId) {
        const u = await tx.unit.findUnique({ where: { id: i.unitId } });
        if (!u || !u.active) throw new RentError("NOT_FOUND");
        equipmentId = u.equipmentId;
      }
      const equipment = await tx.equipment.findUnique({ where: { id: equipmentId! }, include: { units: { where: { active: true }, orderBy: { code: "asc" } } } });
      if (!equipment || !equipment.active) throw new RentError("NOT_FOUND");
      await lockEquipment(tx, equipment.id);
      const candidates = i.unitId ? equipment.units.filter((u) => u.id === i.unitId) : equipment.units;
      let chosen: string | null = null;
      for (const u of candidates) {
        if (await unitFree(tx, u.id, i.startDate, i.endDate)) { chosen = u.id; break; }
      }
      if (!chosen) throw new RentError("UNAVAILABLE");
      const addOns = i.addOnIds.length ? await tx.addOn.findMany({ where: { id: { in: [...new Set(i.addOnIds)] }, active: true } }) : [];
      if (addOns.length !== new Set(i.addOnIds).size) throw new RentError("NOT_FOUND");
      const days = rentalDays(i.startDate, i.endDate);
      const q = quote({ days, dailyCents: equipment.dailyCents, depositCents: equipment.depositCents, addOnCents: addOns.map((a) => a.priceCents), longDays: settings.longRentalDays, longPct: settings.longRentalPct });
      const customer = await tx.customer.upsert({ where: { email: i.customerEmail.toLowerCase() }, update: { name: i.customerName, phone: i.customerPhone }, create: { name: i.customerName, email: i.customerEmail.toLowerCase(), phone: i.customerPhone } });
      const r = await tx.reservation.create({
        data: {
          token, unitId: chosen, customerId: customer.id, startDate: dayDate(i.startDate), endDate: dayDate(i.endDate), days,
          dailyCents: equipment.dailyCents, rentalCents: q.rentalCents, addOnsCents: q.addOnsCents, totalCents: q.totalCents, depositCents: q.depositCents, locale: i.locale,
          addOns: { create: addOns.map((a) => ({ addOnId: a.id, priceCents: a.priceCents })) },
        },
      });
      await log(tx, actor, "reservation.created", "Reservation", r.id, `#${r.resNo} ${i.startDate}..${i.endDate}`);
      return r;
    });
  } catch (e) {
    if (isOverlapError(e)) throw new RentError("CONFLICT");
    throw e;
  }
}

async function load(id: { id?: string; token?: string }) {
  const r = await db.reservation.findUnique({ where: id.id ? { id: id.id } : { token: id.token! }, include: { unit: true } });
  if (!r) throw new RentError("NOT_FOUND");
  return r;
}

/** Cancels a confirmed reservation. Free up to `cancelFreeDays` before the start, otherwise a fee; the deposit is released either way. */
export async function cancelReservation(ref: { id?: string; token?: string }, actor: string, today = todayStr()) {
  const r = await load(ref);
  const settings = await getSettings();
  if (checkMove(r.status as ResStatus, "CANCELLED", ds(r.startDate), today) !== "OK") throw new RentError("BAD_STATE");
  const fee = cancellationFee(r.totalCents, ds(r.startDate), today, settings.cancelFreeDays, settings.cancelFeePct);
  await inTx(async (tx) => {
    const res = await tx.reservation.updateMany({ where: { id: r.id, status: "CONFIRMED" }, data: { status: "CANCELLED", cancelFeeCents: fee, depositRefundedCents: r.depositCents } });
    if (res.count === 0) throw new RentError("BAD_STATE");
    await log(tx, actor, "reservation.cancelled", "Reservation", r.id, `#${r.resNo} fee ${fee}`);
  });
  return { feeCents: fee };
}

/** Hands the unit over. Not before the start date. */
export async function checkOut(id: string, actor: string, today = todayStr()) {
  const r = await load({ id });
  const c = checkMove(r.status as ResStatus, "CHECKED_OUT", ds(r.startDate), today);
  if (c !== "OK") throw new RentError(c);
  await inTx(async (tx) => {
    const res = await tx.reservation.updateMany({ where: { id, status: "CONFIRMED" }, data: { status: "CHECKED_OUT", checkedOutAt: new Date() } });
    if (res.count === 0) throw new RentError("BAD_STATE");
    await log(tx, actor, "reservation.checked_out", "Reservation", id, `#${r.resNo} ${r.unit.code}`);
  });
}

export const returnInput = z.object({
  condition: z.enum(["GOOD", "MINOR_DAMAGE", "MAJOR_DAMAGE"]),
  damageCents: z.number().int().min(0).max(1_000_000).default(0),
  notes: z.string().trim().max(300).optional(),
  blockDays: z.number().int().min(1).max(60).default(7),
});

/**
 * Records the return and the unit's condition. Damage and late fees are taken from the deposit; the rest is refunded.
 * A good return releases the unit for future rental at once. Major damage blocks the unit for maintenance.
 */
export async function returnUnit(id: string, raw: unknown, actor: string, today = todayStr()) {
  const p = returnInput.safeParse(raw);
  if (!p.success) throw new RentError("INVALID");
  const i = p.data;
  if (i.condition === "GOOD" && i.damageCents !== 0) throw new RentError("INVALID");
  if (i.condition !== "GOOD" && !i.notes) throw new RentError("INVALID");
  const r = await load({ id });
  const c = checkMove(r.status as ResStatus, "RETURNED", ds(r.startDate), today);
  if (c !== "OK") throw new RentError(c);
  const late = lateDays(ds(r.endDate), today);
  const lateFee = lateFeeCents(late, r.dailyCents);
  const s = settleDeposit(r.depositCents, i.damageCents, lateFee);
  return inTx(async (tx) => {
    const res = await tx.reservation.updateMany({ where: { id, status: "CHECKED_OUT" }, data: { status: "RETURNED", returnedAt: new Date(), depositRetainedCents: s.retainedCents, depositRefundedCents: s.refundedCents, extraDueCents: s.extraDueCents } });
    if (res.count === 0) throw new RentError("BAD_STATE");
    await tx.damageReport.create({ data: { reservationId: id, condition: i.condition, notes: i.notes || null, chargeCents: i.damageCents, lateFeeCents: lateFee } });
    let affected = 0;
    if (i.condition === "MAJOR_DAMAGE") {
      await lockEquipment(tx, r.unit.equipmentId);
      const from = today;
      const to = addDays(today, i.blockDays - 1);
      const exists = await tx.maintenanceBlock.count({ where: { unitId: r.unitId, startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } } });
      if (exists === 0) await tx.maintenanceBlock.create({ data: { unitId: r.unitId, startDate: dayDate(from), endDate: dayDate(to), reason: `Damage: ${i.notes}`.slice(0, 120) } });
      affected = await tx.reservation.count({ where: { unitId: r.unitId, status: "CONFIRMED", startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } } });
    }
    await log(tx, actor, "reservation.returned", "Reservation", id, `#${r.resNo} ${i.condition} late ${late} d, retained ${s.retainedCents}`);
    return { ...s, lateDays: late, lateFeeCents: lateFee, affectedReservations: affected };
  });
}

/** A maintenance block: the unit cannot be rented on these days. Refused if an active reservation already uses any of them. */
export async function addMaintenance(unitId: string, start: string, end: string, reason: string, actor: string, today = todayStr()) {
  const why = reason.trim();
  if (!isDate(start) || !isDate(end) || end < start || start < today || end > addDays(today, 365) || why.length < 3 || why.length > 120) throw new RentError("INVALID");
  try {
    return await inTx(async (tx) => {
      const u = await tx.unit.findUnique({ where: { id: unitId } });
      if (!u) throw new RentError("NOT_FOUND");
      await lockEquipment(tx, u.equipmentId);
      if (!(await unitFree(tx, unitId, start, end))) throw new RentError("CONFLICT");
      const b = await tx.maintenanceBlock.create({ data: { unitId, startDate: dayDate(start), endDate: dayDate(end), reason: why } });
      await log(tx, actor, "maintenance.added", "Unit", unitId, `${start}..${end} ${why}`);
      return b;
    });
  } catch (e) {
    if (isOverlapError(e)) throw new RentError("CONFLICT");
    throw e;
  }
}

export async function removeMaintenance(blockId: string, actor: string) {
  const b = await db.maintenanceBlock.findUnique({ where: { id: blockId } });
  if (!b) throw new RentError("NOT_FOUND");
  await db.$transaction([db.maintenanceBlock.delete({ where: { id: blockId } }), db.activityLog.create({ data: { actor, action: "maintenance.removed", entity: "Unit", entityId: b.unitId } })]);
}

/** For each day: how many units of this equipment are free. */
export async function availabilityGrid(equipmentId: string, from: string, n: number) {
  const to = addDays(from, n - 1);
  const units = await db.unit.findMany({ where: { equipmentId, active: true }, select: { id: true } });
  const ids = units.map((u) => u.id);
  const [res, blocks] = await Promise.all([
    db.reservation.findMany({ where: { unitId: { in: ids }, status: { in: [...ACTIVE] }, startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } }, select: { unitId: true, startDate: true, endDate: true } }),
    db.maintenanceBlock.findMany({ where: { unitId: { in: ids }, startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } }, select: { unitId: true, startDate: true, endDate: true } }),
  ]);
  const busy = [...res, ...blocks];
  return dayList(from, n).map((date) => {
    const taken = new Set(busy.filter((b) => ds(b.startDate) <= date && ds(b.endDate) >= date).map((b) => b.unitId));
    return { date, free: ids.length - taken.size, total: ids.length };
  });
}

export type Cell = "." | "R" | "O" | "M";
/** Admin calendar: one row per unit, one cell per day (R reserved, O out with the customer, M maintenance). */
export async function unitTimeline(from: string, n: number) {
  const to = addDays(from, n - 1);
  const units = await db.unit.findMany({ where: { active: true }, include: { equipment: { select: { nameEn: true } } }, orderBy: { code: "asc" } });
  const [res, blocks] = await Promise.all([
    db.reservation.findMany({ where: { status: { in: [...ACTIVE] }, startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } }, select: { unitId: true, startDate: true, endDate: true, status: true, resNo: true } }),
    db.maintenanceBlock.findMany({ where: { startDate: { lte: dayDate(to) }, endDate: { gte: dayDate(from) } }, select: { unitId: true, startDate: true, endDate: true } }),
  ]);
  const days = dayList(from, n);
  return {
    days,
    rows: units.map((u) => ({
      unit: u,
      cells: days.map((d): { cell: Cell; resNo?: number } => {
        const r = res.find((x) => x.unitId === u.id && ds(x.startDate) <= d && ds(x.endDate) >= d);
        if (r) return { cell: r.status === "CHECKED_OUT" ? "O" : "R", resNo: r.resNo };
        if (blocks.some((b) => b.unitId === u.id && ds(b.startDate) <= d && ds(b.endDate) >= d)) return { cell: "M" };
        return { cell: "." };
      }),
    })),
  };
}

// ---- Equipment management (owner) ----

export const equipmentInput = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).default(""),
  specs: z.string().trim().max(600).default(""),
  categoryId: z.string().min(1),
  dailyCents: z.number().int().min(0).max(1_000_000),
  depositCents: z.number().int().min(0).max(5_000_000),
  unitCode: z.string().trim(),
});
const validCode = (c: string) => /^[A-Z0-9][A-Z0-9-]{1,11}$/.test(c);

export async function createEquipment(raw: unknown, actor: string) {
  const p = equipmentInput.safeParse(raw);
  if (!p.success) throw new RentError("INVALID");
  const i = p.data;
  const code = i.unitCode.toUpperCase();
  if (!validCode(code)) throw new RentError("INVALID");
  if (!(await db.category.findUnique({ where: { id: i.categoryId } }))) throw new RentError("NOT_FOUND");
  if (await db.unit.findUnique({ where: { code } })) throw new RentError("DUPLICATE", code);
  const base = slugify(i.name) || "equipment";
  const slug = (await db.equipment.findUnique({ where: { slug: base } })) ? `${base}-${randomBytes(2).toString("hex")}` : base;
  const desc = i.description || i.name;
  return db.$transaction(async (tx) => {
    const e = await tx.equipment.create({ data: { slug, nameEn: i.name, nameNl: i.name, nameFr: i.name, descEn: desc, descNl: desc, descFr: desc, specs: i.specs, categoryId: i.categoryId, dailyCents: i.dailyCents, depositCents: i.depositCents, units: { create: { code } } } });
    await log(tx, actor, "equipment.created", "Equipment", e.id, `${code} ${i.name}`);
    return e;
  });
}

export const rateInput = z.object({ dailyCents: z.number().int().min(0).max(1_000_000), depositCents: z.number().int().min(0).max(5_000_000), active: z.boolean() });

/** New rates apply to future reservations only: existing ones keep the rate they were booked at. */
export async function updateEquipment(id: string, raw: unknown, actor: string) {
  const p = rateInput.safeParse(raw);
  if (!p.success) throw new RentError("INVALID");
  const e = await db.equipment.findUnique({ where: { id } });
  if (!e) throw new RentError("NOT_FOUND");
  await db.$transaction([db.equipment.update({ where: { id }, data: p.data }), db.activityLog.create({ data: { actor, action: "equipment.updated", entity: "Equipment", entityId: id, detail: `daily ${p.data.dailyCents} deposit ${p.data.depositCents}` } })]);
}

export async function createUnit(equipmentId: string, code: string, actor: string) {
  const c = code.trim().toUpperCase();
  if (!validCode(c)) throw new RentError("INVALID");
  if (!(await db.equipment.findUnique({ where: { id: equipmentId } }))) throw new RentError("NOT_FOUND");
  if (await db.unit.findUnique({ where: { code: c } })) throw new RentError("DUPLICATE", c);
  return db.$transaction(async (tx) => {
    const u = await tx.unit.create({ data: { code: c, equipmentId } });
    await log(tx, actor, "unit.created", "Unit", u.id, c);
    return u;
  });
}

/** A unit with upcoming active reservations cannot be taken out of service. */
export async function setUnitActive(unitId: string, active: boolean, actor: string, today = todayStr()) {
  const u = await db.unit.findUnique({ where: { id: unitId } });
  if (!u) throw new RentError("NOT_FOUND");
  if (!active) {
    const upcoming = await db.reservation.count({ where: { unitId, status: { in: [...ACTIVE] }, endDate: { gte: dayDate(today) } } });
    if (upcoming > 0) throw new RentError("CONFLICT");
  }
  await db.$transaction([db.unit.update({ where: { id: unitId }, data: { active } }), db.activityLog.create({ data: { actor, action: active ? "unit.activated" : "unit.deactivated", entity: "Unit", entityId: unitId, detail: u.code } })]);
}
