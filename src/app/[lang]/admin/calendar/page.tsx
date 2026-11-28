import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { todayStr, unitTimeline } from "@/lib/rental";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const style = { ".": "bg-white text-muted", R: "bg-amber-200 text-amber-950", O: "bg-blue-200 text-blue-950", M: "bg-stone-300 text-stone-900" } as const;

export default async function CalendarPage({ params }: PageProps<"/[lang]/admin/calendar">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const d = await getDictionary(lang);
  const t = d.admin.calendar;
  const today = todayStr();
  const { days, rows } = await unitTimeline(today, 21);
  return (
    <div>
      <AutoRefresh seconds={30} />
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <p className="mt-1 text-sm text-muted">{t.legend}</p>
      <div className="card mt-4 overflow-x-auto">
        <table className="min-w-full border-collapse text-center text-xs" data-testid="calendar">
          <caption className="sr-only">{t.title}</caption>
          <thead><tr><th className="p-1 text-left">{t.unit}</th>{days.map((day) => <th key={day} className="p-1 font-normal" scope="col"><time dateTime={day}>{day.slice(8)}</time></th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.unit.id} data-testid={`cal-${r.unit.code}`}>
                <th scope="row" className="whitespace-nowrap p-1 text-left font-normal"><span className="font-mono">{r.unit.code}</span></th>
                {r.cells.map((c, i) => (
                  <td key={i} className={`border border-line p-1 ${style[c.cell]}`} title={c.resNo ? `#${c.resNo}` : undefined} data-cell={c.cell}>{c.cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
