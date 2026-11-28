import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { addDays, cancellationFee } from "@/lib/rules";
import { RentError, cancelReservation, getSettings, todayStr } from "@/lib/rental";
import { formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ReservationPage({ params, searchParams }: PageProps<"/[lang]/reservation/[token]">) {
  const { lang, token } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.reservation;
  const r = await db.reservation.findUnique({ where: { token }, include: { unit: { include: { equipment: true } }, customer: true, addOns: { include: { addOn: true } } } });
  if (!r) notFound();
  const s = await getSettings();
  const today = todayStr();
  const start = r.startDate.toISOString().slice(0, 10);
  const end = r.endDate.toISOString().slice(0, 10);
  const money = (c: number) => formatPrice(c, lang);
  const fee = cancellationFee(r.totalCents, start, today, s.cancelFreeDays, s.cancelFeePct);
  const lastFree = addDays(start, -s.cancelFreeDays);

  async function cancel() {
    "use server";
    try {
      await cancelReservation({ token }, "customer");
    } catch (e) {
      if (!(e instanceof RentError)) throw e;
    }
    redirect(`/${lang}/reservation/${token}`);
  }

  const deposit = r.status === "CONFIRMED" || r.status === "CHECKED_OUT" ? t.depositHeld
    : r.status === "CANCELLED" ? t.depositReleased
    : t.depositSettled.replace("{r}", money(r.depositRetainedCents)).replace("{f}", money(r.depositRefundedCents));
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <AutoRefresh seconds={15} />
      <h1 className="text-4xl font-bold">{t.title}</h1>
      {sp.new && <p className="mt-3 text-lg text-ok" role="status">{t.thanks}</p>}
      <div className="card mt-6 grid gap-1">
        <p><strong>{t.no} #{r.resNo}</strong> · <span data-testid="res-status">{t.statuses[r.status]}</span></p>
        <p>{t.equipment}: {pick(r.unit.equipment, "name", lang)} · {t.unit}: <span className="font-mono">{r.unit.code}</span></p>
        <p>{t.dates}: <time dateTime={start}>{start}</time> → <time dateTime={end}>{end}</time> ({t.days.replace("{n}", String(r.days))})</p>
      </div>
      <div className="card mt-4">
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
          <dt>{t.rental}</dt><dd>{money(r.rentalCents)}</dd>
          {r.addOns.map((a) => (<div key={a.id} className="contents"><dt>{pick(a.addOn, "name", lang)}</dt><dd>{money(a.priceCents)}</dd></div>))}
          <dt className="font-bold">{t.total}</dt><dd className="font-bold" data-testid="res-total">{money(r.totalCents)}</dd>
          <dt>{t.deposit}: {money(r.depositCents)}</dt><dd className="text-right text-sm" data-testid="res-deposit">{deposit}</dd>
          {r.cancelFeeCents > 0 && (<><dt>{t.cancelFee}</dt><dd>{money(r.cancelFeeCents)}</dd></>)}
          {r.extraDueCents > 0 && (<><dt className="text-danger">{t.extraDue.replace("{n}", "")}</dt><dd className="text-danger">{money(r.extraDueCents)}</dd></>)}
        </dl>
      </div>
      {r.status === "CONFIRMED" && (
        <form action={cancel} className="mt-6">
          <p className="mb-2 text-sm">{fee === 0 ? t.cancelFree.replace("{date}", lastFree) : t.cancelFeeNote.replace("{fee}", money(fee))}</p>
          <button className="btn btn-danger" data-testid="cancel">{t.cancel}</button>
        </form>
      )}
      <p className="mt-6 text-sm text-muted">{t.pickup}</p>
      <p className="mt-1 text-sm text-muted">{t.keep} <span className="break-all font-mono">/{lang}/reservation/{token}</span></p>
      <p className="mt-1 text-sm text-muted">{t.demoNote}</p>
    </div>
  );
}
