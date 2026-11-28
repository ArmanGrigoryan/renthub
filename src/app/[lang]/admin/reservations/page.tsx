import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { cancelAction, checkOutAction, returnAction, staffReserveAction } from "../actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Flash } from "@/components/Flash";
import { db } from "@/lib/db";
import { addDays, checkMove, isOverdue, type ResStatus } from "@/lib/rules";
import { todayStr } from "@/lib/rental";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

const STATUSES = ["CONFIRMED", "CHECKED_OUT", "RETURNED", "CANCELLED"] as const;
const dateOf = (d: Date) => d.toISOString().slice(0, 10);

export default async function Reservations({ params, searchParams }: PageProps<"/[lang]/admin/reservations">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const returning = typeof sp.return === "string" ? sp.return : "";
  const d = await getDictionary(lang);
  const t = d.admin.reservations;
  const today = todayStr();
  const money = (c: number) => formatPrice(c, lang);
  const [rows, units] = await Promise.all([
    db.reservation.findMany({ where: status ? { status } : {}, include: { unit: true, customer: true }, orderBy: [{ startDate: "desc" }, { resNo: "desc" }], take: 60 }),
    db.unit.findMany({ where: { active: true }, include: { equipment: { select: { nameEn: true } } }, orderBy: { code: "asc" } }),
  ]);

  const n = (k: string) => (typeof sp[k] === "string" ? Number(sp[k]) : 0);
  let extra: string | undefined;
  if (typeof sp.cancelled === "string") extra = t.cancelled.replace("{fee}", money(n("cancelled")));
  else if (typeof sp.r === "string") {
    extra = t.result.replace("{r}", money(n("r"))).replace("{f}", money(n("f"))).replace("{e}", money(n("e")));
    if (n("late") > 0) extra += ` ${t.late.replace("{n}", String(n("late"))).replace("{fee}", money(n("lf")))}`;
    if (n("aff") > 0) extra += ` ${t.affected.replace("{n}", String(n("aff")))}`;
  } else if (sp.ok) extra = t.done;

  return (
    <div>
      <AutoRefresh seconds={30} />
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <Flash sp={sp} errors={d.admin.errors} ok={t.done} extra={extra} />

      <form action={staffReserveAction.bind(null, lang)} className="card mt-6 flex flex-wrap items-end gap-3" aria-label={t.newTitle}>
        <h2 className="w-full text-lg font-bold">{t.newTitle}</h2>
        <div><label className="label" htmlFor="nr-unit">{t.unit}</label>
          <select id="nr-unit" name="unit" className="field">{units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.equipment.nameEn}</option>)}</select></div>
        <div><label className="label" htmlFor="nr-start">{t.start}</label><input id="nr-start" name="start" type="date" min={addDays(today, 1)} className="field" required /></div>
        <div><label className="label" htmlFor="nr-end">{t.end}</label><input id="nr-end" name="end" type="date" min={addDays(today, 1)} className="field" required /></div>
        <div><label className="label" htmlFor="nr-name">{t.name}</label><input id="nr-name" name="name" className="field w-44" required minLength={2} maxLength={80} /></div>
        <div><label className="label" htmlFor="nr-email">{t.email}</label><input id="nr-email" name="email" type="email" className="field w-52" required maxLength={120} /></div>
        <button className="btn" data-testid="btn-staff-reserve">{t.create}</button>
      </form>

      <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="status">{d.reservation.status}</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="field"><option value="">{t.all}</option>{STATUSES.map((s) => <option key={s} value={s}>{d.reservation.statuses[s]}</option>)}</select></div>
        <button className="btn btn-ghost">{t.filter}</button>
      </form>

      {rows.length === 0 ? <p className="mt-6 text-muted">{t.empty}</p> : (
        <ul className="mt-4 grid gap-3">
          {rows.map((r) => {
            const start = dateOf(r.startDate), end = dateOf(r.endDate);
            const late = isOverdue(end, r.status as ResStatus, today);
            const canOut = r.status === "CONFIRMED" && checkMove("CONFIRMED", "CHECKED_OUT", start, today) === "OK";
            return (
              <li key={r.id} className="card" data-testid="res-row" data-res={r.resNo}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>#{r.resNo} · {r.customer.name} · <span className="font-mono">{r.unit.code}</span></strong>
                  <span className={`rounded px-2 py-0.5 text-sm ${late ? "bg-danger text-white" : "bg-white"}`} data-testid="row-status">{d.reservation.statuses[r.status]}{late ? ` · ${d.admin.dashboard.overdueList}` : ""}</span>
                </div>
                <p className="text-sm text-muted">{t.dates}: {start} → {end} · {t.total}: {money(r.totalCents)} · {t.deposit}: {money(r.depositCents)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {canOut && <form action={checkOutAction.bind(null, lang, r.id)}><button className="btn" data-testid="btn-checkout">{t.checkOut}</button></form>}
                  {r.status === "CHECKED_OUT" && <a className="btn" href={`?return=${r.id}`} data-testid="btn-return">{t.return}</a>}
                  {r.status === "CONFIRMED" && <form action={cancelAction.bind(null, lang, r.id)}><button className="btn btn-ghost" data-testid="btn-cancel">{t.cancel}</button></form>}
                </div>
                {returning === r.id && r.status === "CHECKED_OUT" && (
                  <form action={returnAction.bind(null, lang, r.id)} className="mt-3 flex flex-wrap items-end gap-3 rounded border border-line bg-white p-3" aria-label={t.returnTitle.replace("{no}", String(r.resNo))}>
                    <h3 className="w-full font-bold">{t.returnTitle.replace("{no}", String(r.resNo))}</h3>
                    <div><label className="label" htmlFor="rt-cond">{t.condition}</label>
                      <select id="rt-cond" name="condition" className="field">{(["GOOD", "MINOR_DAMAGE", "MAJOR_DAMAGE"] as const).map((c) => <option key={c} value={c}>{t.conditions[c]}</option>)}</select></div>
                    <div><label className="label" htmlFor="rt-dmg">{t.damage}</label><input id="rt-dmg" name="damage" type="number" step="0.01" min="0" defaultValue="0" className="field w-32" /></div>
                    <div><label className="label" htmlFor="rt-notes">{t.notes}</label><input id="rt-notes" name="notes" className="field w-60" maxLength={300} /></div>
                    <div><label className="label" htmlFor="rt-block">{t.blockDays}</label><input id="rt-block" name="blockDays" type="number" step="1" min="1" max="60" defaultValue="7" className="field w-28" /></div>
                    <button className="btn" data-testid="btn-confirm-return">{t.confirmReturn}</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
