"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, type Role } from "@/lib/session";
import { RentError, addMaintenance, cancelReservation, checkOut, createEquipment, createUnit, removeMaintenance, reserve, returnUnit, setUnitActive, updateEquipment } from "@/lib/rental";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string) => Number(fd.get(k));
const cents = (fd: FormData, k: string) => Math.round(Number(fd.get(k)) * 100);

/** Runs a service call; a RentError becomes a code in the URL so the page shows a translated message. `qs` adds result details on success. */
async function run<T>(lang: string, path: string, roles: Role[] | undefined, fn: (actor: string) => Promise<T>, qs?: (r: T) => string) {
  const user = await requireUser(lang, roles);
  let result: T;
  try {
    result = await fn(user.email);
  } catch (e) {
    if (e instanceof RentError) redirect(`/${lang}/admin${path}?err=${e.code}${e.detail ? `&sku=${encodeURIComponent(e.detail)}` : ""}`);
    throw e;
  }
  revalidatePath(`/${lang}`, "layout");
  redirect(`/${lang}/admin${path}?ok=1${qs ? `&${qs(result)}` : ""}`);
}

export async function staffReserveAction(lang: string, fd: FormData) {
  await run(lang, "/reservations", undefined, (a) => reserve({ customerName: str(fd, "name"), customerEmail: str(fd, "email"), unitId: str(fd, "unit"), startDate: str(fd, "start"), endDate: str(fd, "end"), locale: lang === "nl" || lang === "fr" ? lang : "en" }, a));
}

export async function checkOutAction(lang: string, id: string) {
  await run(lang, "/reservations", undefined, (a) => checkOut(id, a));
}

export async function cancelAction(lang: string, id: string) {
  await run(lang, "/reservations", undefined, (a) => cancelReservation({ id }, a), (r) => `cancelled=${r.feeCents}`);
}

export async function returnAction(lang: string, id: string, fd: FormData) {
  await run(lang, "/reservations", undefined, (a) => returnUnit(id, { condition: str(fd, "condition"), damageCents: cents(fd, "damage") || 0, notes: str(fd, "notes") || undefined, blockDays: num(fd, "blockDays") || 7 }, a),
    (r) => `r=${r.retainedCents}&f=${r.refundedCents}&e=${r.extraDueCents}&late=${r.lateDays}&lf=${r.lateFeeCents}&aff=${r.affectedReservations}`);
}

export async function addMaintenanceAction(lang: string, unitId: string, fd: FormData) {
  await run(lang, "/equipment", undefined, (a) => addMaintenance(unitId, str(fd, "from"), str(fd, "to"), str(fd, "reason"), a));
}

export async function removeMaintenanceAction(lang: string, blockId: string) {
  await run(lang, "/equipment", undefined, (a) => removeMaintenance(blockId, a));
}

// ---- Owner only ----

export async function createEquipmentAction(lang: string, fd: FormData) {
  await run(lang, "/equipment", ["OWNER"], (a) => createEquipment({ name: str(fd, "name"), categoryId: str(fd, "category"), unitCode: str(fd, "unitCode"), dailyCents: cents(fd, "daily"), depositCents: cents(fd, "deposit"), specs: str(fd, "specs") }, a));
}

export async function updateEquipmentAction(lang: string, id: string, fd: FormData) {
  await run(lang, "/equipment", ["OWNER"], (a) => updateEquipment(id, { dailyCents: cents(fd, "daily"), depositCents: cents(fd, "deposit"), active: fd.get("active") === "on" }, a));
}

export async function createUnitAction(lang: string, equipmentId: string, fd: FormData) {
  await run(lang, "/equipment", ["OWNER"], (a) => createUnit(equipmentId, str(fd, "code"), a));
}

export async function setUnitActiveAction(lang: string, unitId: string, active: boolean) {
  await run(lang, "/equipment", ["OWNER"], (a) => setUnitActive(unitId, active, a));
}
