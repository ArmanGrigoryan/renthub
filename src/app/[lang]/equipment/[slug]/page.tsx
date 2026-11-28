import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { ReserveForm } from "./ReserveForm";
import { db } from "@/lib/db";
import { addDays } from "@/lib/rules";
import { availabilityGrid, getSettings, todayStr } from "@/lib/rental";
import { alternates, formatPrice, pick, siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]/equipment/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return {};
  const e = await db.equipment.findFirst({ where: { slug, active: true } });
  if (!e) return {};
  return { title: pick(e, "name", lang), description: pick(e, "desc", lang), alternates: alternates(lang, `/equipment/${slug}`) };
}

const cellClass = (free: number, total: number) => (total === 0 || free === 0 ? "bg-red-100 text-red-900" : free < total ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-900");

export default async function EquipmentPage({ params }: PageProps<"/[lang]/equipment/[slug]">) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  const e = await db.equipment.findFirst({ where: { slug, active: true }, include: { category: true } });
  if (!e) notFound();
  const d = await getDictionary(lang);
  const t = d.equipment;
  const today = todayStr();
  const [grid, addOns, s] = await Promise.all([availabilityGrid(e.id, today, 42), db.addOn.findMany({ where: { active: true }, orderBy: { priceCents: "asc" } }), getSettings()]);
  const offset = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday first
  const specs = e.specs.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i), l.slice(i + 1).trim()] : ["", l]; });
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name: pick(e, "name", lang), description: pick(e, "desc", lang),
    offers: { "@type": "Offer", price: (e.dailyCents / 100).toFixed(2), priceCurrency: "EUR", url: `${siteUrl}/${lang}/equipment/${slug}`, priceSpecification: { "@type": "UnitPriceSpecification", price: (e.dailyCents / 100).toFixed(2), priceCurrency: "EUR", unitText: "DAY" } },
  };
  const wk = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <p><Link className="underline" href={`/${lang}/equipment`}>← {t.back}</Link></p>
      <p className="mt-4 text-xs uppercase tracking-wide text-muted">{pick(e.category, "name", lang)}</p>
      <h1 className="text-4xl font-bold">{pick(e, "name", lang)}</h1>
      <p className="mt-2 text-lg">{pick(e, "desc", lang)}</p>
      <p className="mt-2 text-xl font-semibold">{d.catalog.perDay.replace("{price}", formatPrice(e.dailyCents, lang))} · <span className="text-base font-normal">{d.catalog.deposit.replace("{price}", formatPrice(e.depositCents, lang))}</span></p>

      <h2 className="mt-8 text-xl font-bold">{t.specs}</h2>
      <dl className="card mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {specs.map(([k, v], i) => (<div key={i} className="contents"><dt className="font-semibold">{k}</dt><dd>{v}</dd></div>))}
      </dl>

      <h2 className="mt-8 text-xl font-bold">{t.calendar}</h2>
      <p className="text-sm text-muted">{t.legend}</p>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs" data-testid="availability">
        {wk.map((w) => <div key={w} className="font-semibold text-muted">{w}</div>)}
        {Array.from({ length: offset }, (_, i) => <div key={`o${i}`} />)}
        {grid.map((g) => (
          <div key={g.date} className={`rounded p-1 ${cellClass(g.free, g.total)}`} title={t.freeOf.replace("{n}", String(g.free)).replace("{t}", String(g.total))} data-testid={`day-${g.date}`} data-free={g.free}>
            <div className="font-semibold">{Number(g.date.slice(8))}</div>
            <div>{g.free}/{g.total}</div>
          </div>
        ))}
      </div>

      <h2 className="mt-8 text-xl font-bold">{t.reserveTitle}</h2>
      <ReserveForm lang={lang} equipmentId={e.id} d={t as never} cfg={{ dailyCents: e.dailyCents, depositCents: e.depositCents, addOns: addOns.map((a) => ({ id: a.id, name: pick(a, "name", lang), priceCents: a.priceCents })), longDays: s.longRentalDays, longPct: s.longRentalPct, minDate: addDays(today, 1), maxDate: addDays(today, 180), cancelFreeDays: s.cancelFreeDays, cancelFeePct: s.cancelFeePct }} />
    </div>
  );
}
