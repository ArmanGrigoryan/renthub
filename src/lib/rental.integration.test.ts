import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { RentError, addMaintenance, availabilityGrid, cancelReservation, checkOut, createEquipment, createUnit, isOverlapError, removeMaintenance, reserve, returnUnit, setUnitActive, updateEquipment } from "@/lib/rental";

// All test bookings use a fixed "today" far in the future, so they can never touch the demo reservations.
const T = "2040-01-01";
const d = (n: number) => new Date(Date.parse(`${T}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tag = `T${Date.now() % 100000}`;
const emailDomain = "@renthub-test.example";
let category = "";
let counter = 0;
const equipmentIds: string[] = [];

const person = (over: Record<string, unknown> = {}) => ({ customerName: "Test Renter", customerEmail: `renter${emailDomain}`, ...over });
/** New equipment with `units` units (codes TEST-<tag>-<n>-<k>). */
async function equip(units = 1, daily = 4000, deposit = 15000) {
  const n = ++counter;
  const e = await createEquipment({ name: `Test rig ${tag}-${n}`, categoryId: category, dailyCents: daily, depositCents: deposit, unitCode: `T${tag}${n}A` }, "test");
  equipmentIds.push(e.id);
  for (let k = 1; k < units; k++) await createUnit(e.id, `T${tag}${n}${String.fromCharCode(65 + k)}`, "test");
  const us = await db.unit.findMany({ where: { equipmentId: e.id }, orderBy: { code: "asc" } });
  return { id: e.id, units: us.map((u) => u.id), codes: us.map((u) => u.code) };
}
const book = (equipmentId: string, from: number, to: number, over: Record<string, unknown> = {}) => reserve({ ...person(), equipmentId, startDate: d(from), endDate: d(to), ...over }, "test", T);

beforeAll(async () => {
  category = (await db.category.findFirstOrThrow()).id;
  await db.setting.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
});
afterAll(async () => {
  const units = await db.unit.findMany({ where: { equipmentId: { in: equipmentIds } }, select: { id: true } });
  const ids = units.map((u) => u.id);
  await db.reservation.deleteMany({ where: { unitId: { in: ids } } });
  await db.maintenanceBlock.deleteMany({ where: { unitId: { in: ids } } });
  await db.customer.deleteMany({ where: { email: { endsWith: emailDomain } } });
  await db.equipment.deleteMany({ where: { id: { in: equipmentIds } } });
  await db.activityLog.deleteMany({ where: { actor: { in: ["test", "customer"] } } });
  await db.$disconnect();
});

describe("reservations and overlap", () => {
  it("books the first free unit and recomputes the price on the server", async () => {
    const e = await equip(2, 4000, 15000);
    const addOn = await db.addOn.findFirstOrThrow();
    const r = await book(e.id, 10, 12, { addOnIds: [addOn.id], rentalCents: 1, totalCents: 1 }); // client prices are ignored
    expect(r.unitId).toBe(e.units[0]);
    expect([r.days, r.rentalCents, r.addOnsCents, r.totalCents, r.depositCents, r.status]).toEqual([3, 12000, addOn.priceCents, 12000 + addOn.priceCents, 15000, "CONFIRMED"]);
  });
  it("long rentals get the discount", async () => {
    const e = await equip(1, 4000, 0);
    const r = await book(e.id, 20, 26); // 7 days
    expect([r.days, r.rentalCents]).toEqual([7, 25200]);
  });
  it("an overlapping request goes to the next unit; when all units are taken it is refused", async () => {
    const e = await equip(2);
    const a = await book(e.id, 10, 12);
    const b = await book(e.id, 11, 13);
    expect(a.unitId).not.toBe(b.unitId);
    await expect(book(e.id, 12, 14)).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
  it("staff can reserve a specific unit; a taken unit is refused even if another is free", async () => {
    const e = await equip(2);
    await reserve({ ...person(), unitId: e.units[1], startDate: d(30), endDate: d(32) }, "staff", T);
    await expect(reserve({ ...person(), unitId: e.units[1], startDate: d(31), endDate: d(33) }, "staff", T)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    const other = await reserve({ ...person(), unitId: e.units[0], startDate: d(31), endDate: d(33) }, "staff", T);
    expect(other.unitId).toBe(e.units[0]);
  });
  it("back-to-back is fine, sharing a single day is not", async () => {
    const e = await equip(1);
    await book(e.id, 40, 42);
    await expect(book(e.id, 42, 44)).rejects.toMatchObject({ code: "UNAVAILABLE" }); // 42 is shared
    await book(e.id, 43, 45); // starts the day after the first ends
    await book(e.id, 38, 39); // ends the day before the first starts
  });
  it("the database itself refuses overlapping active reservations", async () => {
    const e = await equip(1);
    const first = await book(e.id, 50, 52);
    const customer = await db.customer.findFirstOrThrow({ where: { email: `renter${emailDomain}` } });
    const raw = { unitId: first.unitId, customerId: customer.id, days: 2, dailyCents: 1, rentalCents: 1, addOnsCents: 0, totalCents: 1, depositCents: 0 };
    let err: unknown;
    try {
      await db.reservation.create({ data: { ...raw, token: `raw${tag}${counter}`, startDate: new Date(`${d(51)}T00:00:00Z`), endDate: new Date(`${d(53)}T00:00:00Z`) } });
    } catch (e) {
      err = e;
    }
    expect(isOverlapError(err)).toBe(true);
    expect(await db.reservation.count({ where: { unitId: first.unitId } })).toBe(1);
  });
  it("8 simultaneous requests for the last unit: exactly one wins", async () => {
    const e = await equip(1);
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => book(e.id, 60, 62, { customerEmail: `race${i}${emailDomain}` })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const codes = results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason.code);
    expect(codes.every((c: string) => c === "UNAVAILABLE" || c === "CONFLICT")).toBe(true);
    expect(await db.reservation.count({ where: { unitId: e.units[0] } })).toBe(1);
  });
  it("validates dates, length and add-ons", async () => {
    const e = await equip(1);
    await expect(book(e.id, 0, 2)).rejects.toMatchObject({ code: "PAST" });
    await expect(book(e.id, 5, 3)).rejects.toMatchObject({ code: "BAD_DATE" });
    await expect(book(e.id, 5, 40)).rejects.toMatchObject({ code: "TOO_LONG" });
    await expect(book(e.id, 200, 201)).rejects.toMatchObject({ code: "TOO_FAR" });
    await expect(book(e.id, 5, 6, { addOnIds: ["nope"] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(book(e.id, 5, 6, { customerEmail: "bad" })).rejects.toMatchObject({ code: "INVALID" });
    await expect(reserve({ ...person(), startDate: d(5), endDate: d(6) }, "test", T)).rejects.toMatchObject({ code: "INVALID" });
    expect(await db.reservation.count({ where: { unitId: e.units[0] } })).toBe(0);
  });
});

describe("cancellation", () => {
  it("free until 2 days before the start, then 50% of the total; the deposit is released", async () => {
    const e = await equip(2, 4000, 15000);
    const a = await book(e.id, 10, 11); // total 8000
    const early = await cancelReservation({ id: a.id }, "test", d(8));
    expect(early.feeCents).toBe(0);
    const b = await book(e.id, 10, 11);
    const late = await cancelReservation({ token: b.token }, "customer", d(9));
    expect(late.feeCents).toBe(4000);
    const row = await db.reservation.findUniqueOrThrow({ where: { id: b.id } });
    expect([row.status, row.cancelFeeCents, row.depositRefundedCents]).toEqual(["CANCELLED", 4000, 15000]);
    await expect(cancelReservation({ id: b.id }, "test", d(9))).rejects.toMatchObject({ code: "BAD_STATE" });
  });
  it("a cancelled reservation frees the unit; a checked-out one cannot be cancelled", async () => {
    const e = await equip(1);
    const a = await book(e.id, 10, 12);
    await expect(book(e.id, 10, 12)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await cancelReservation({ id: a.id }, "test", d(1));
    const b = await book(e.id, 10, 12);
    await checkOut(b.id, "test", d(10));
    await expect(cancelReservation({ id: b.id }, "test", d(10))).rejects.toMatchObject({ code: "BAD_STATE" });
  });
});

describe("check-out, return and release", () => {
  it("check-out only from the start date; no skipping to return", async () => {
    const e = await equip(1);
    const r = await book(e.id, 10, 12);
    await expect(returnUnit(r.id, { condition: "GOOD" }, "test", d(11))).rejects.toMatchObject({ code: "BAD_TRANSITION" });
    await expect(checkOut(r.id, "test", d(9))).rejects.toMatchObject({ code: "TOO_EARLY" });
    await checkOut(r.id, "test", d(10));
    await expect(checkOut(r.id, "test", d(10))).rejects.toMatchObject({ code: "BAD_TRANSITION" });
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CHECKED_OUT");
  });
  it("the demo workflow: reserve, reject the conflict, check out, return in good condition, release for the next renter", async () => {
    const e = await equip(1);
    const r = await book(e.id, 10, 12);
    await expect(book(e.id, 11, 13)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await checkOut(r.id, "test", d(10));
    await expect(book(e.id, 11, 13)).rejects.toMatchObject({ code: "UNAVAILABLE" }); // still out
    const res = await returnUnit(r.id, { condition: "GOOD" }, "test", d(12));
    expect(res).toMatchObject({ retainedCents: 0, refundedCents: 15000, extraDueCents: 0, lateDays: 0 });
    const next = await book(e.id, 11, 13); // released
    expect(next.status).toBe("CONFIRMED");
    const report = await db.damageReport.findUniqueOrThrow({ where: { reservationId: r.id } });
    expect(report.condition).toBe("GOOD");
  });
  it("damage and late fees come out of the deposit; anything above it stays due", async () => {
    const e = await equip(1, 4000, 15000);
    const r = await book(e.id, 10, 12);
    await checkOut(r.id, "test", d(10));
    const res = await returnUnit(r.id, { condition: "MINOR_DAMAGE", damageCents: 3000, notes: "Scratched housing" }, "test", d(14)); // 2 days late = 8000
    expect([res.lateDays, res.lateFeeCents, res.retainedCents, res.refundedCents, res.extraDueCents]).toEqual([2, 8000, 11000, 4000, 0]);
    const r2 = await book(e.id, 20, 21);
    await checkOut(r2.id, "test", d(20));
    const big = await returnUnit(r2.id, { condition: "MINOR_DAMAGE", damageCents: 20000, notes: "Motor burnt out" }, "test", d(21));
    expect([big.retainedCents, big.refundedCents, big.extraDueCents]).toEqual([15000, 0, 5000]);
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r2.id } })).extraDueCents).toBe(5000);
  });
  it("damage needs notes, a good return cannot carry a charge", async () => {
    const e = await equip(1);
    const r = await book(e.id, 10, 12);
    await checkOut(r.id, "test", d(10));
    await expect(returnUnit(r.id, { condition: "MINOR_DAMAGE", damageCents: 100 }, "test", d(11))).rejects.toMatchObject({ code: "INVALID" });
    await expect(returnUnit(r.id, { condition: "GOOD", damageCents: 100 }, "test", d(11))).rejects.toMatchObject({ code: "INVALID" });
    expect((await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CHECKED_OUT");
  });
  it("major damage blocks the unit for maintenance until the block ends", async () => {
    const e = await equip(1);
    const r = await book(e.id, 10, 12);
    await checkOut(r.id, "test", d(10));
    await returnUnit(r.id, { condition: "MAJOR_DAMAGE", damageCents: 5000, notes: "Frame bent", blockDays: 5 }, "test", d(12));
    await expect(book(e.id, 13, 14)).rejects.toMatchObject({ code: "UNAVAILABLE" }); // blocked 12..16
    await book(e.id, 17, 18); // free again afterwards
  });
});

describe("maintenance blocks and units", () => {
  it("a block makes the unit unavailable and cannot cover an active reservation", async () => {
    const e = await equip(1);
    const r = await book(e.id, 10, 12);
    await expect(addMaintenance(e.units[0], d(12), d(14), "Service", "test", T)).rejects.toMatchObject({ code: "CONFLICT" });
    const b = await addMaintenance(e.units[0], d(13), d(15), "Blade sharpening", "test", T);
    await expect(book(e.id, 14, 16)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(addMaintenance(e.units[0], d(15), d(17), "Overlapping block", "test", T)).rejects.toMatchObject({ code: "CONFLICT" });
    await removeMaintenance(b.id, "test");
    await book(e.id, 14, 16);
    expect(r.status).toBe("CONFIRMED");
  });
  it("rejects invalid block ranges", async () => {
    const e = await equip(1);
    await expect(addMaintenance(e.units[0], d(5), d(4), "Backwards", "test", T)).rejects.toMatchObject({ code: "INVALID" });
    await expect(addMaintenance(e.units[0], d(-3), d(4), "In the past", "test", T)).rejects.toMatchObject({ code: "INVALID" });
    await expect(addMaintenance(e.units[0], d(5), d(6), "x", "test", T)).rejects.toMatchObject({ code: "INVALID" });
  });
  it("the availability grid counts free units per day", async () => {
    const e = await equip(2);
    await book(e.id, 10, 11);
    await book(e.id, 11, 12);
    await addMaintenance(e.units[0], d(20), d(20), "Check", "test", T);
    const g = await availabilityGrid(e.id, d(9), 13);
    const free = Object.fromEntries(g.map((x) => [x.date, x.free]));
    expect([free[d(9)], free[d(10)], free[d(11)], free[d(12)], free[d(13)], free[d(20)]]).toEqual([2, 1, 0, 1, 2, 1]);
  });
  it("a unit with upcoming reservations cannot be taken out of service", async () => {
    const e = await equip(2);
    const r = await book(e.id, 10, 12);
    await expect(setUnitActive(r.unitId, false, "test", T)).rejects.toMatchObject({ code: "CONFLICT" });
    await setUnitActive(e.units[1], false, "test", T);
    await expect(book(e.id, 10, 12)).rejects.toMatchObject({ code: "UNAVAILABLE" }); // the only other unit is inactive
  });
  it("new rates apply to future reservations only; duplicate unit codes are refused", async () => {
    const e = await equip(1, 4000, 15000);
    const old = await book(e.id, 10, 11);
    await updateEquipment(e.id, { dailyCents: 5000, depositCents: 20000, active: true }, "test");
    const fresh = await book(e.id, 20, 21);
    expect([old.rentalCents, fresh.rentalCents, fresh.depositCents]).toEqual([8000, 10000, 20000]);
    await expect(createUnit(e.id, e.codes[0], "test")).rejects.toBeInstanceOf(RentError);
  });
});
