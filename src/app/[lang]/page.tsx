import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "./dictionaries";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/rental";
import { alternates, formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return { title: d.meta.homeTitle, description: d.meta.homeDesc, alternates: alternates(lang) };
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const d = await getDictionary(lang);
  const h = d.home;
  const [cats, featured, s] = await Promise.all([
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
    db.equipment.findMany({ where: { active: true }, orderBy: { nameEn: "asc" }, take: 4 }),
    getSettings(),
  ]);
  const steps = [[h.step1, h.step1d], [h.step2, h.step2d], [h.step3, h.step3d]];
  const terms = h.terms.replace("{days}", String(s.cancelFreeDays)).replace("{pct}", String(s.cancelFeePct)).replace("{long}", String(s.longRentalDays)).replace("{disc}", String(s.longRentalPct));
  const ld = { "@context": "https://schema.org", "@type": "LocalBusiness", name: "RentHub Demo", description: d.meta.homeDesc };
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <section className="bg-charcoal text-[#f4efe2]">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <p className="text-sm uppercase tracking-widest opacity-80">{h.eyebrow}</p>
          <h1 className="mt-2 max-w-2xl text-5xl font-bold">{h.title}</h1>
          <p className="mt-4 max-w-xl text-lg opacity-90">{h.lead}</p>
          <Link href={`/${lang}/equipment`} className="btn mt-8" style={{ background: "#f0a468", color: "#2b2a22", borderColor: "#f0a468" }}>{h.cta}</Link>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-2xl font-bold">{h.categories}</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cats.map((c) => (
            <li key={c.id}><Link href={`/${lang}/equipment?category=${c.slug}`} className="card block font-semibold hover:bg-white">{pick(c, "name", lang)}</Link></li>
          ))}
        </ul>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((e) => (
            <li key={e.id} className="card">
              <Link href={`/${lang}/equipment/${e.slug}`} className="font-semibold underline">{pick(e, "name", lang)}</Link>
              <p className="mt-1 text-sm text-muted">{d.catalog.perDay.replace("{price}", formatPrice(e.dailyCents, lang))}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-4 md:grid-cols-3">
        {steps.map(([t, p], i) => (
          <div key={t} className="card"><p className="font-display text-3xl text-brass">{i + 1}</p><h2 className="mt-1 text-xl font-bold">{t}</h2><p className="mt-2 text-muted">{p}</p></div>
        ))}
      </section>
      <section className="mx-auto mt-8 max-w-6xl px-4">
        <div className="card"><h2 className="text-xl font-bold">{h.termsTitle}</h2><p className="mt-2">{terms}</p></div>
      </section>
    </div>
  );
}
