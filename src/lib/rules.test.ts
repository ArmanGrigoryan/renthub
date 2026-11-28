import { describe, expect, it } from "vitest";
import { addDays, cancellationFee, checkMove, checkRange, dayList, daysInside, isDate, isOverdue, lateDays, lateFeeCents, overlaps, quote, rentalDays, settleDeposit, slugify, utilisationPct, validEmail } from "./rules";

describe("dates", () => {
  it("counts inclusive days, across month, year and leap-day boundaries", () => {
    expect(rentalDays("2030-03-10", "2030-03-10")).toBe(1);
    expect(rentalDays("2030-03-10", "2030-03-12")).toBe(3);
    expect(rentalDays("2030-01-30", "2030-02-02")).toBe(4);
    expect(rentalDays("2030-12-30", "2031-01-02")).toBe(4);
    expect(rentalDays("2032-02-28", "2032-03-01")).toBe(3); // leap year
    expect(addDays("2030-12-31", 1)).toBe("2031-01-01");
  });
  it("validates real calendar dates only", () => {
    expect(isDate("2030-02-30")).toBe(false);
    expect(isDate("2030-2-3")).toBe(false);
    expect(isDate("2032-02-29")).toBe(true);
    expect(dayList("2030-01-30", 3)).toEqual(["2030-01-30", "2030-01-31", "2030-02-01"]);
  });
  it("range rules: past, order, length, how far ahead", () => {
    const today = "2030-06-01";
    expect(checkRange("2030-06-02", "2030-06-04", today)).toBe("OK");
    expect(checkRange("2030-06-01", "2030-06-04", today)).toBe("PAST");
    expect(checkRange("2030-06-05", "2030-06-04", today)).toBe("ORDER");
    expect(checkRange("2030-06-02", "2030-07-02", today)).toBe("TOO_LONG"); // 31 days
    expect(checkRange("2030-13-02", "2030-07-02", today)).toBe("BAD_DATE");
  });
  it("30 days is allowed; 180 days ahead is allowed, 181 is not", () => {
    const today = "2030-06-01";
    expect(checkRange("2030-06-02", "2030-07-01", today)).toBe("OK"); // 2 June .. 1 July = 30 days
    expect(checkRange(addDays(today, 180), addDays(today, 181), today)).toBe("OK");
    expect(checkRange(addDays(today, 181), addDays(today, 182), today)).toBe("TOO_FAR");
  });
});

describe("overlap", () => {
  it("inclusive ranges: touching on one day overlaps, next-day start does not", () => {
    expect(overlaps("2030-01-01", "2030-01-05", "2030-01-05", "2030-01-08")).toBe(true);
    expect(overlaps("2030-01-01", "2030-01-05", "2030-01-06", "2030-01-08")).toBe(false);
    expect(overlaps("2030-01-03", "2030-01-04", "2030-01-01", "2030-01-10")).toBe(true);
    expect(overlaps("2030-01-10", "2030-01-12", "2030-01-01", "2030-01-09")).toBe(false);
  });
  it("counts days of a range inside a window", () => {
    expect(daysInside("2030-01-01", "2030-01-10", "2030-01-05", "2030-01-07")).toBe(3);
    expect(daysInside("2030-01-01", "2030-01-03", "2030-01-05", "2030-01-07")).toBe(0);
    expect(daysInside("2030-01-06", "2030-01-20", "2030-01-05", "2030-01-07")).toBe(2);
  });
});

describe("quote", () => {
  it("3 days at 40.00 plus add-ons; deposit is separate", () => {
    const q = quote({ days: 3, dailyCents: 4000, depositCents: 15000, addOnCents: [500, 1250] });
    expect(q).toEqual({ days: 3, grossCents: 12000, discountCents: 0, rentalCents: 12000, addOnsCents: 1750, totalCents: 13750, depositCents: 15000 });
  });
  it("7 days or more get 10% off the rental, not the add-ons", () => {
    const q = quote({ days: 7, dailyCents: 4000, depositCents: 15000, addOnCents: [1000] });
    expect([q.grossCents, q.discountCents, q.rentalCents, q.totalCents]).toEqual([28000, 2800, 25200, 26200]);
    expect(quote({ days: 6, dailyCents: 4000, depositCents: 0, addOnCents: [] }).discountCents).toBe(0);
  });
  it("rounds the discount to whole cents", () => {
    const q = quote({ days: 7, dailyCents: 3333, depositCents: 0, addOnCents: [] });
    expect(q.discountCents).toBe(Math.round((7 * 3333 * 10) / 100));
    expect(q.rentalCents + q.discountCents).toBe(q.grossCents);
  });
});

describe("cancellation, late returns and the deposit", () => {
  it("free cancellation up to 2 days before the start; later costs 50%", () => {
    expect(cancellationFee(13750, "2030-06-10", "2030-06-08", 2, 50)).toBe(0);
    expect(cancellationFee(13750, "2030-06-10", "2030-06-09", 2, 50)).toBe(6875);
    expect(cancellationFee(13751, "2030-06-10", "2030-06-10", 2, 50)).toBe(Math.round(13751 / 2));
  });
  it("late days and fees", () => {
    expect(lateDays("2030-06-10", "2030-06-10")).toBe(0);
    expect(lateDays("2030-06-10", "2030-06-09")).toBe(0);
    expect(lateDays("2030-06-10", "2030-06-13")).toBe(3);
    expect(lateFeeCents(3, 4000)).toBe(12000);
  });
  it("damage and late fees come out of the deposit first", () => {
    expect(settleDeposit(15000, 0, 0)).toEqual({ retainedCents: 0, refundedCents: 15000, extraDueCents: 0 });
    expect(settleDeposit(15000, 4000, 4000)).toEqual({ retainedCents: 8000, refundedCents: 7000, extraDueCents: 0 });
    expect(settleDeposit(15000, 20000, 0)).toEqual({ retainedCents: 15000, refundedCents: 0, extraDueCents: 5000 });
  });
});

describe("workflow", () => {
  it("check-out only from the start date; return only after check-out; cancel only before", () => {
    expect(checkMove("CONFIRMED", "CHECKED_OUT", "2030-06-10", "2030-06-09")).toBe("TOO_EARLY");
    expect(checkMove("CONFIRMED", "CHECKED_OUT", "2030-06-10", "2030-06-10")).toBe("OK");
    expect(checkMove("CHECKED_OUT", "RETURNED", "2030-06-10", "2030-06-12")).toBe("OK");
    expect(checkMove("CONFIRMED", "RETURNED", "2030-06-10", "2030-06-12")).toBe("BAD_TRANSITION");
    expect(checkMove("CHECKED_OUT", "CANCELLED", "2030-06-10", "2030-06-12")).toBe("BAD_TRANSITION");
    expect(checkMove("RETURNED", "CHECKED_OUT", "2030-06-10", "2030-06-12")).toBe("BAD_TRANSITION");
    expect(checkMove("CANCELLED", "CONFIRMED", "2030-06-10", "2030-06-12")).toBe("BAD_TRANSITION");
  });
  it("overdue means still out after the end date", () => {
    expect(isOverdue("2030-06-10", "CHECKED_OUT", "2030-06-11")).toBe(true);
    expect(isOverdue("2030-06-10", "CHECKED_OUT", "2030-06-10")).toBe(false);
    expect(isOverdue("2030-06-10", "RETURNED", "2030-06-20")).toBe(false);
    expect(isOverdue("2030-06-10", "CONFIRMED", "2030-06-20")).toBe(false);
  });
});

describe("utilisation and helpers", () => {
  it("utilisation as a whole percentage", () => {
    expect(utilisationPct(7, 28)).toBe(25);
    expect(utilisationPct(0, 0)).toBe(0);
    expect(utilisationPct(1, 3)).toBe(33);
  });
  it("email and slug helpers", () => {
    expect(validEmail("a@b.co")).toBe(true);
    expect(validEmail("a@b")).toBe(false);
    expect(slugify("Hammer Drill 18 V!")).toBe("hammer-drill-18-v");
  });
});
