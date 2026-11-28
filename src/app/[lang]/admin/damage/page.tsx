import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Damage({ params }: PageProps<"/[lang]/admin/damage">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const d = await getDictionary(lang);
  const t = d.admin.damage;
  const rows = await db.damageReport.findMany({ include: { reservation: { include: { unit: { select: { code: true } }, customer: { select: { name: true } } } } }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <div>
      <h1 className="text-3xl font-bold">{t.title}</h1>
      {rows.length === 0 ? <p className="mt-6 text-muted">{t.empty}</p> : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="damage-table">
            <caption className="sr-only">{t.title}</caption>
            <thead><tr className="border-b border-line"><th className="py-2">#</th><th>{t.unit}</th><th>{t.condition}</th><th className="text-right">{t.charge}</th><th className="text-right">{t.lateFee}</th><th>{t.notes}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line" data-testid="damage-row">
                  <td className="py-2">#{r.reservation.resNo} · {r.reservation.customer.name}</td>
                  <td className="font-mono">{r.reservation.unit.code}</td>
                  <td>{d.admin.reservations.conditions[r.condition]}</td>
                  <td className="text-right">{formatPrice(r.chargeCents, lang)}</td>
                  <td className="text-right">{formatPrice(r.lateFeeCents, lang)}</td>
                  <td>{r.notes ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
