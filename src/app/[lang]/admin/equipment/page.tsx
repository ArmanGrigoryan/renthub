import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { addMaintenanceAction, createEquipmentAction, createUnitAction, removeMaintenanceAction, setUnitActiveAction, updateEquipmentAction } from "../actions";
import { Flash } from "@/components/Flash";
import { db } from "@/lib/db";
import { addDays } from "@/lib/rules";
import { todayStr } from "@/lib/rental";
import { requireUser } from "@/lib/session";
import { pick } from "@/lib/site";

export const dynamic = "force-dynamic";

const dateOf = (d: Date) => d.toISOString().slice(0, 10);

export default async function EquipmentAdmin({ params, searchParams }: PageProps<"/[lang]/admin/equipment">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await requireUser(lang);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.equipment;
  const owner = user.role === "OWNER";
  const today = todayStr();
  const [items, cats] = await Promise.all([
    db.equipment.findMany({ include: { category: true, units: { orderBy: { code: "asc" }, include: { blocks: { where: { endDate: { gte: new Date(`${today}T00:00:00Z`) } }, orderBy: { startDate: "asc" } } } } }, orderBy: { nameEn: "asc" } }),
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  return (
    <div>
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <Flash sp={sp} errors={d.admin.errors} ok={d.admin.reservations.done} />

      {owner && (
        <form action={createEquipmentAction.bind(null, lang)} className="card mt-6 grid gap-3 md:grid-cols-3" aria-label={t.add}>
          <h2 className="text-lg font-bold md:col-span-3">{t.add}</h2>
          <div><label className="label" htmlFor="ne-name">{t.name}</label><input id="ne-name" name="name" className="field" required minLength={2} maxLength={80} /></div>
          <div><label className="label" htmlFor="ne-cat">{t.category}</label><select id="ne-cat" name="category" className="field">{cats.map((c) => <option key={c.id} value={c.id}>{pick(c, "name", lang)}</option>)}</select></div>
          <div><label className="label" htmlFor="ne-code">{t.unitCode}</label><input id="ne-code" name="unitCode" className="field" required maxLength={12} /></div>
          <div><label className="label" htmlFor="ne-daily">{t.daily}</label><input id="ne-daily" name="daily" type="number" step="0.01" min="0" className="field" required /></div>
          <div><label className="label" htmlFor="ne-dep">{t.deposit}</label><input id="ne-dep" name="deposit" type="number" step="0.01" min="0" className="field" required /></div>
          <div className="md:col-span-3"><label className="label" htmlFor="ne-specs">{t.specs}</label><textarea id="ne-specs" name="specs" rows={3} className="field" maxLength={600} /></div>
          <div><button className="btn" data-testid="btn-create-equipment">{t.create}</button></div>
        </form>
      )}

      <div className="mt-6 grid gap-4">
        {items.map((e) => (
          <section key={e.id} className="card" data-testid="equipment-admin">
            <h2 className="text-lg font-bold">{e.nameEn} <span className="text-sm font-normal text-muted">· {pick(e.category, "name", lang)}</span></h2>
            {owner ? (
              <form action={updateEquipmentAction.bind(null, lang, e.id)} className="mt-2 flex flex-wrap items-end gap-3">
                <div><label className="label" htmlFor={`d-${e.id}`}>{t.daily}</label><input id={`d-${e.id}`} name="daily" type="number" step="0.01" min="0" defaultValue={(e.dailyCents / 100).toFixed(2)} className="field w-32" /></div>
                <div><label className="label" htmlFor={`p-${e.id}`}>{t.deposit}</label><input id={`p-${e.id}`} name="deposit" type="number" step="0.01" min="0" defaultValue={(e.depositCents / 100).toFixed(2)} className="field w-32" /></div>
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="active" defaultChecked={e.active} /> {t.active}</label>
                <button className="btn btn-ghost">{t.save}</button>
                <p className="w-full text-xs text-muted">{t.rateNote}</p>
              </form>
            ) : null}
            <h3 className="mt-4 font-semibold">{t.units}</h3>
            <ul className="mt-2 grid gap-3">
              {e.units.map((u) => (
                <li key={u.id} className="rounded border border-line bg-white p-3" data-testid={`unit-${u.code}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><span className="font-mono font-semibold">{u.code}</span>{!u.active && <span className="ml-2 text-sm text-danger">({t.inactive})</span>}</span>
                    {owner && <form action={setUnitActiveAction.bind(null, lang, u.id, !u.active)}><button className="underline">{u.active ? t.outOfService : t.backInService}</button></form>}
                  </div>
                  {u.blocks.length === 0 ? <p className="mt-1 text-sm text-muted">{t.noBlocks}</p> : (
                    <ul className="mt-1 grid gap-1 text-sm">
                      {u.blocks.map((b) => (
                        <li key={b.id} className="flex flex-wrap items-center justify-between gap-2" data-testid="block-row">
                          <span>{dateOf(b.startDate)} → {dateOf(b.endDate)} · {b.reason}</span>
                          <form action={removeMaintenanceAction.bind(null, lang, b.id)}><button className="underline">{t.remove}</button></form>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form action={addMaintenanceAction.bind(null, lang, u.id)} className="mt-2 flex flex-wrap items-end gap-2" aria-label={`${t.maintenance} ${u.code}`}>
                    <div><label className="label" htmlFor={`f-${u.id}`}>{t.from}</label><input id={`f-${u.id}`} name="from" type="date" min={today} className="field" required /></div>
                    <div><label className="label" htmlFor={`t-${u.id}`}>{t.to}</label><input id={`t-${u.id}`} name="to" type="date" min={today} max={addDays(today, 365)} className="field" required /></div>
                    <div><label className="label" htmlFor={`r-${u.id}`}>{t.reason}</label><input id={`r-${u.id}`} name="reason" className="field w-56" required minLength={3} maxLength={120} /></div>
                    <button className="btn btn-ghost" data-testid={`btn-block-${u.code}`}>{t.addBlock}</button>
                  </form>
                </li>
              ))}
            </ul>
            {owner && (
              <form action={createUnitAction.bind(null, lang, e.id)} className="mt-3 flex flex-wrap items-end gap-2">
                <div><label className="label" htmlFor={`nu-${e.id}`}>{t.code}</label><input id={`nu-${e.id}`} name="code" className="field w-32" required maxLength={12} /></div>
                <button className="btn btn-ghost">{t.addUnit}</button>
              </form>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
