import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { addDays, daysInside, isOverdue, lateDays, utilisationPct, type ResStatus } from "@/lib/rules";
import { todayStr } from "@/lib/rental";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

const dateOf = (d: Date) => d.toISOString().slice(0, 10);

export default async function Dashboard({ params, searchParams }: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.dashboard;
  const today = todayStr();
  const horizon = addDays(today, 13);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [yy, mm] = today.split("-").map(Number);
  const monthEnd = mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, "0")}-01`;

  const [units, active, monthRes] = await Promise.all([
    db.unit.findMany({ where: { active: true, equipment: { active: true } }, select: { id: true } }),
    db.reservation.findMany({ where: { status: { in: ["CONFIRMED", "CHECKED_OUT"] } }, include: { unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { endDate: "asc" } }),
    db.reservation.findMany({ where: { status: { in: ["CONFIRMED", "CHECKED_OUT", "RETURNED"] }, startDate: { gte: new Date(`${monthStart}T00:00:00Z`), lt: new Date(`${monthEnd}T00:00:00Z`) } }, select: { totalCents: true } }),
  ]);
  const unitIds = new Set(units.map((u) => u.id));
  const booked = active.filter((r) => unitIds.has(r.unitId)).reduce((n, r) => n + daysInside(dateOf(r.startDate), dateOf(r.endDate), today, horizon), 0);
  const maintenance = await db.maintenanceBlock.findMany({ where: { unitId: { in: [...unitIds] }, startDate: { lte: new Date(`${horizon}T00:00:00Z`) }, endDate: { gte: new Date(`${today}T00:00:00Z`) } } });
  const blocked = maintenance.reduce((n, b) => n + daysInside(dateOf(b.startDate), dateOf(b.endDate), today, horizon), 0);
  const util = utilisationPct(booked, units.length * 14 - blocked);
  const out = active.filter((r) => r.status === "CHECKED_OUT");
  const overdue = out.filter((r) => isOverdue(dateOf(r.endDate), r.status as ResStatus, today));
  const upcoming = out.filter((r) => dateOf(r.endDate) >= today && dateOf(r.endDate) <= addDays(today, 7));
  const revenue = monthRes.reduce((n, r) => n + r.totalCents, 0);
  const stats: [string, string, string][] = [
    [t.utilisation, `${util}%`, "stat-util"],
    [t.out, String(out.length), "stat-out"],
    [t.overdue, String(overdue.length), "stat-overdue"],
    [t.revenue, formatPrice(revenue, lang), "stat-revenue"],
    [t.unitsTotal, String(units.length), "stat-units"],
  ];
  return (
    <div>
      <AutoRefresh seconds={20} />
      <h1 className="text-3xl font-bold">{t.title}</h1>
      {sp.forbidden && <p className="err mt-3" role="alert">{d.admin.forbidden}</p>}
      <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.map(([label, value, id]) => (
          <div key={id} className="card"><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-3xl font-bold" data-testid={id}>{value}</dd></div>
        ))}
      </dl>

      <h2 className="mt-8 text-xl font-bold">{t.overdueList}</h2>
      {overdue.length === 0 ? <p className="mt-2 text-muted">{t.none}</p> : (
        <ul className="mt-2 grid gap-2" data-testid="overdue-list">
          {overdue.map((r) => (
            <li key={r.id} className="card flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span><span className="font-mono">{r.unit.code}</span> · {r.customer.name} · #{r.resNo}</span>
              <strong className="text-danger">{t.daysLate.replace("{n}", String(lateDays(dateOf(r.endDate), today)))}</strong>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 text-xl font-bold">{t.upcoming}</h2>
      {upcoming.length === 0 ? <p className="mt-2 text-muted">{t.none}</p> : (
        <ul className="mt-2 grid gap-2" data-testid="upcoming-list">
          {upcoming.map((r) => (
            <li key={r.id} className="card flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span><span className="font-mono">{r.unit.code}</span> · {r.customer.name} · #{r.resNo}</span>
              <strong>{t.due} {dateOf(r.endDate)}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
