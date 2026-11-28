import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { db } from "@/lib/db";
import { alternates, formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]/equipment">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return { title: d.meta.catalogTitle, description: d.meta.catalogDesc, alternates: alternates(lang, "/equipment") };
}

export default async function EquipmentList({ params, searchParams }: PageProps<"/[lang]/equipment">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const category = typeof sp.category === "string" ? sp.category : "";
  const d = await getDictionary(lang);
  const t = d.catalog;
  const [cats, items] = await Promise.all([
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
    db.equipment.findMany({ where: { active: true, ...(category ? { category: { slug: category } } : {}) }, include: { category: true, _count: { select: { units: { where: { active: true } } } } }, orderBy: { nameEn: "asc" } }),
  ]);
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-4xl font-bold">{t.title}</h1>
      <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="category">{t.category}</label>
          <select id="category" name="category" defaultValue={category} className="field"><option value="">{t.all}</option>{cats.map((c) => <option key={c.id} value={c.slug}>{pick(c, "name", lang)}</option>)}</select></div>
        <button className="btn btn-ghost">{t.filter}</button>
      </form>
      {items.length === 0 ? <p className="mt-6">{t.none}</p> : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((e) => (
            <li key={e.id} className="card" data-testid="equipment-card">
              <p className="text-xs uppercase tracking-wide text-muted">{pick(e.category, "name", lang)}</p>
              <h2 className="text-xl font-bold"><Link href={`/${lang}/equipment/${e.slug}`} className="underline">{pick(e, "name", lang)}</Link></h2>
              <p className="mt-1 text-sm text-muted">{pick(e, "desc", lang)}</p>
              <p className="mt-2 font-semibold">{t.perDay.replace("{price}", formatPrice(e.dailyCents, lang))}</p>
              <p className="text-sm">{t.deposit.replace("{price}", formatPrice(e.depositCents, lang))} · {t.units.replace("{n}", String(e._count.units))}</p>
              <Link href={`/${lang}/equipment/${e.slug}`} className="btn btn-ghost mt-3">{t.view}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
