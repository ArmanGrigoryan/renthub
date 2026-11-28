"use server";

import { redirect } from "next/navigation";
import { RentError, reserve } from "@/lib/rental";

export type ReserveState = { error?: string } | null;

export async function submitReservation(lang: string, equipmentId: string, _prev: ReserveState, fd: FormData): Promise<ReserveState> {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  let token: string;
  try {
    const r = await reserve({
      customerName: s("name"), customerEmail: s("email"), customerPhone: s("phone") || undefined, equipmentId,
      startDate: s("start"), endDate: s("end"), addOnIds: fd.getAll("addon").map(String),
      locale: lang === "nl" || lang === "fr" ? lang : "en",
    });
    token = r.token;
  } catch (e) {
    if (e instanceof RentError) return { error: e.code };
    throw e;
  }
  redirect(`/${lang === "nl" || lang === "fr" ? lang : "en"}/reservation/${token}?new=1`);
}
