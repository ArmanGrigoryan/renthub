"use client";

import { useActionState, useState } from "react";
import { quote } from "@/lib/rules";
import { formatPrice, type Lang } from "@/lib/site";
import { submitReservation, type ReserveState } from "./actions";

type Dict = Record<string, string> & { errors: Record<string, string> };
type Cfg = { dailyCents: number; depositCents: number; addOns: { id: string; name: string; priceCents: number }[]; longDays: number; longPct: number; minDate: string; maxDate: string; cancelFreeDays: number; cancelFeePct: number };

const DAY = 86_400_000;

export function ReserveForm({ lang, equipmentId, d, cfg }: { lang: Lang; equipmentId: string; d: Dict; cfg: Cfg }) {
  const [state, action, pending] = useActionState<ReserveState, FormData>(submitReservation.bind(null, lang, equipmentId), null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const days = start && end && end >= start ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY) + 1 : 0;
  // The same pure function the server uses. The server recomputes the price; this is only a preview.
  const q = days > 0 ? quote({ days, dailyCents: cfg.dailyCents, depositCents: cfg.depositCents, addOnCents: cfg.addOns.filter((a) => picked.includes(a.id)).map((a) => a.priceCents), longDays: cfg.longDays, longPct: cfg.longPct }) : null;
  const msg = state?.error ? (d.errors[state.error] ?? d.errors.generic) : null;
  const money = (c: number) => formatPrice(c, lang);
  return (
    <form action={action} className="card grid gap-4 md:grid-cols-2">
      <div><label className="label" htmlFor="start">{d.start}</label><input id="start" name="start" type="date" min={cfg.minDate} max={cfg.maxDate} className="field" required value={start} onChange={(e) => { setStart(e.target.value); if (end && e.target.value > end) setEnd(e.target.value); }} /></div>
      <div><label className="label" htmlFor="end">{d.end}</label><input id="end" name="end" type="date" min={start || cfg.minDate} className="field" required value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      {cfg.addOns.length > 0 && (
        <fieldset className="md:col-span-2">
          <legend className="label">{d.addOns}</legend>
          <div className="flex flex-wrap gap-3">
            {cfg.addOns.map((a) => (
              <label key={a.id} className="flex min-h-11 items-center gap-2 rounded border border-line bg-white px-3">
                <input type="checkbox" name="addon" value={a.id} checked={picked.includes(a.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, a.id] : p.filter((x) => x !== a.id)))} />
                {a.name} · {money(a.priceCents)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="rounded border border-line bg-white p-4 md:col-span-2" aria-live="polite" data-testid="estimate">
        <h3 className="font-bold">{d.estimate}</h3>
        {!q ? <p className="text-muted">{d.chooseDates}</p> : (
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            <dt>{d.days}</dt><dd data-testid="est-days">{q.days}</dd>
            <dt>{d.rental}</dt><dd>{money(q.grossCents)}</dd>
            {q.discountCents > 0 && (<><dt>{d.discount}</dt><dd data-testid="est-discount">−{money(q.discountCents)}</dd></>)}
            {q.addOnsCents > 0 && (<><dt>{d.addOnsTotal}</dt><dd>{money(q.addOnsCents)}</dd></>)}
            <dt className="font-bold">{d.total}</dt><dd className="font-bold" data-testid="est-total">{money(q.totalCents)}</dd>
            <dt>{d.deposit}</dt><dd data-testid="est-deposit">{money(q.depositCents)}</dd>
          </dl>
        )}
        <p className="mt-2 text-sm text-muted">{d.depositNote}</p>
        <p className="mt-1 text-sm text-muted">{d.terms.replace("{days}", String(cfg.cancelFreeDays)).replace("{pct}", String(cfg.cancelFeePct)).replace("{rate}", money(cfg.dailyCents))}</p>
      </div>
      <div><label className="label" htmlFor="name">{d.name}</label><input id="name" name="name" autoComplete="name" className="field" required minLength={2} maxLength={80} /></div>
      <div><label className="label" htmlFor="email">{d.email}</label><input id="email" name="email" type="email" autoComplete="email" className="field" required maxLength={120} /></div>
      <div><label className="label" htmlFor="phone">{d.phone}</label><input id="phone" name="phone" type="tel" autoComplete="tel" className="field" maxLength={30} /></div>
      {msg && <p className="err md:col-span-2" role="alert" data-testid="reserve-error">{msg}</p>}
      <button className="btn w-fit" disabled={pending}>{pending ? d.submitting : d.submit}</button>
    </form>
  );
}
