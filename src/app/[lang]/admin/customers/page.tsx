import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Customers({ params }: PageProps<"/[lang]/admin/customers">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const d = await getDictionary(lang);
  const t = d.admin.customers;
  const rows = await db.customer.findMany({ include: { reservations: { include: { unit: { select: { code: true } } }, orderBy: { startDate: "desc" }, take: 5 } }, orderBy: { name: "asc" }, take: 100 });
  return (
    <div>
      <h1 className="text-3xl font-bold">{t.title}</h1>
      {rows.length === 0 ? <p className="mt-6 text-muted">{t.empty}</p> : (
        <ul className="mt-4 grid gap-3">
          {rows.map((c) => (
            <li key={c.id} className="card">
              <strong>{c.name}</strong> <span className="text-sm text-muted">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
              <p className="mt-1 text-sm text-muted">{t.reservations}: {c.reservations.map((r) => `#${r.resNo} ${r.unit.code} (${d.reservation.statuses[r.status]}, ${formatPrice(r.totalCents, lang)})`).join("; ") || "—"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
