import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { addDays, lateDays, lateFeeCents, quote, rentalDays, settleDeposit } from "../src/lib/rules";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL }) });

const cats = [
  { slug: "power-tools", nameEn: "Power tools", nameNl: "Elektrisch gereedschap", nameFr: "Outils électriques" },
  { slug: "garden", nameEn: "Garden", nameNl: "Tuin", nameFr: "Jardin" },
  { slug: "camping", nameEn: "Camping", nameNl: "Kamperen", nameFr: "Camping" },
  { slug: "photo", nameEn: "Photography", nameNl: "Fotografie", nameFr: "Photographie" },
];

type E = { slug: string; cat: number; en: string; nl: string; fr: string; dEn: string; dNl: string; dFr: string; specs: string; daily: number; deposit: number; units: string[] };
const equipment: E[] = [
  { slug: "hammer-drill", cat: 0, en: "Hammer drill 18 V", nl: "Klopboormachine 18 V", fr: "Perceuse à percussion 18 V", dEn: "Cordless hammer drill for brick, concrete and wood.", dNl: "Accu-klopboormachine voor baksteen, beton en hout.", dFr: "Perceuse à percussion sans fil pour brique, béton et bois.", specs: "Voltage: 18 V\nTorque: 60 Nm\nChuck: 13 mm\nIncludes: 2 batteries, charger, case", daily: 2500, deposit: 10000, units: ["DRL-01", "DRL-02", "DRL-03"] },
  { slug: "angle-grinder", cat: 0, en: "Angle grinder 125 mm", nl: "Haakse slijper 125 mm", fr: "Meuleuse d'angle 125 mm", dEn: "Corded grinder for cutting and grinding metal and stone.", dNl: "Slijper met snoer voor metaal en steen.", dFr: "Meuleuse filaire pour métal et pierre.", specs: "Power: 900 W\nDisc: 125 mm\nIncludes: guard, side handle", daily: 1800, deposit: 8000, units: ["GRD-01", "GRD-02"] },
  { slug: "concrete-mixer", cat: 0, en: "Concrete mixer 140 L", nl: "Betonmolen 140 L", fr: "Bétonnière 140 L", dEn: "Electric drum mixer for small building jobs.", dNl: "Elektrische betonmolen voor kleine bouwklussen.", dFr: "Bétonnière électrique pour petits chantiers.", specs: "Drum: 140 L\nPower: 650 W\nWeight: 48 kg", daily: 4500, deposit: 20000, units: ["MIX-01"] },
  { slug: "lawn-mower", cat: 1, en: "Petrol lawn mower", nl: "Benzine grasmaaier", fr: "Tondeuse à essence", dEn: "Self-propelled petrol mower with grass box.", dNl: "Zelfrijdende benzinemaaier met opvangbak.", dFr: "Tondeuse tractée à essence avec bac de ramassage.", specs: "Cutting width: 46 cm\nEngine: 140 cc\nGrass box: 60 L", daily: 3500, deposit: 15000, units: ["MOW-01", "MOW-02"] },
  { slug: "hedge-trimmer", cat: 1, en: "Hedge trimmer", nl: "Heggenschaar", fr: "Taille-haie", dEn: "Cordless hedge trimmer with 60 cm blade.", dNl: "Accu-heggenschaar met 60 cm mes.", dFr: "Taille-haie sans fil avec lame de 60 cm.", specs: "Blade: 60 cm\nBattery: 36 V\nRuntime: about 60 min", daily: 2200, deposit: 9000, units: ["HDG-01", "HDG-02"] },
  { slug: "pressure-washer", cat: 1, en: "Pressure washer", nl: "Hogedrukreiniger", fr: "Nettoyeur haute pression", dEn: "160 bar washer for patios, cars and fences.", dNl: "Reiniger van 160 bar voor terras, auto en schuttingen.", dFr: "Nettoyeur 160 bars pour terrasses, voitures et clôtures.", specs: "Pressure: 160 bar\nPower: 2200 W\nHose: 8 m", daily: 3000, deposit: 12000, units: ["WSH-01", "WSH-02"] },
  { slug: "tent-4p", cat: 2, en: "4-person tent", nl: "Tent voor 4 personen", fr: "Tente 4 personnes", dEn: "Waterproof family tent with two sleeping pods.", dNl: "Waterdichte gezinstent met twee slaapruimtes.", dFr: "Tente familiale imperméable avec deux chambres.", specs: "Capacity: 4 persons\nWeight: 7.5 kg\nWater column: 3000 mm", daily: 1800, deposit: 7000, units: ["TNT-01", "TNT-02", "TNT-03"] },
  { slug: "camera-kit", cat: 3, en: "Mirrorless camera kit", nl: "Systeemcamera-set", fr: "Kit appareil hybride", dEn: "Mirrorless camera with 24-70 mm lens, two batteries and a bag.", dNl: "Systeemcamera met 24-70 mm lens, twee accu's en tas.", dFr: "Appareil hybride avec objectif 24-70 mm, deux batteries et sac.", specs: "Sensor: 24 MP\nLens: 24-70 mm f/2.8\nIncludes: 2 batteries, 64 GB card, bag", daily: 6500, deposit: 40000, units: ["CAM-01"] },
];
const addOns = [
  { en: "Spare battery", nl: "Reserveaccu", fr: "Batterie de rechange", price: 900 },
  { en: "Transport bag", nl: "Transporttas", fr: "Sac de transport", price: 500 },
  { en: "Damage waiver", nl: "Schadeafkoop", fr: "Rachat de franchise", price: 1500 },
];
const people = ["Pieter Janssens", "Amina Bouzid", "Wim De Smet", "Lies Maes", "Noor Hendrickx"];

async function main() {
  await db.activityLog.deleteMany();
  await db.damageReport.deleteMany();
  await db.reservationAddOn.deleteMany();
  await db.reservation.deleteMany();
  await db.maintenanceBlock.deleteMany();
  await db.customer.deleteMany();
  await db.addOn.deleteMany();
  await db.unit.deleteMany();
  await db.equipment.deleteMany();
  await db.category.deleteMany();
  await db.setting.deleteMany();
  await db.user.deleteMany();

  const hash = await bcrypt.hash("demo1234", 10);
  await db.user.create({ data: { email: "owner@renthub.demo", name: "Demo Owner", passwordHash: hash, role: "OWNER" } });
  await db.user.create({ data: { email: "desk@renthub.demo", name: "Demo Front Desk", passwordHash: hash, role: "STAFF" } });
  await db.setting.create({ data: { id: 1 } });

  const categories: Awaited<ReturnType<typeof db.category.create>>[] = [];
  for (const [i, c] of cats.entries()) categories.push(await db.category.create({ data: { ...c, sortOrder: i } }));
  const unit: Record<string, { id: string; daily: number; deposit: number }> = {};
  for (const e of equipment) {
    const row = await db.equipment.create({ data: { slug: e.slug, nameEn: e.en, nameNl: e.nl, nameFr: e.fr, descEn: e.dEn, descNl: e.dNl, descFr: e.dFr, specs: e.specs, categoryId: categories[e.cat].id, dailyCents: e.daily, depositCents: e.deposit } });
    for (const code of e.units) unit[code] = { id: (await db.unit.create({ data: { code, equipmentId: row.id } })).id, daily: e.daily, deposit: e.deposit };
  }
  const ao: Awaited<ReturnType<typeof db.addOn.create>>[] = [];
  for (const a of addOns) ao.push(await db.addOn.create({ data: { nameEn: a.en, nameNl: a.nl, nameFr: a.fr, priceCents: a.price } }));
  const cust: Awaited<ReturnType<typeof db.customer.create>>[] = [];
  for (const [i, n] of people.entries()) cust.push(await db.customer.create({ data: { name: n, email: `demo.renter${i + 1}@example.com` } }));

  const today = new Date().toISOString().slice(0, 10);
  const d = (n: number) => addDays(today, n);
  const dt = (s: string) => new Date(`${s}T00:00:00.000Z`);

  type Spec = { code: string; from: number; to: number; who: number; status: "CONFIRMED" | "CHECKED_OUT" | "RETURNED" | "CANCELLED"; addOnIdx?: number[]; returned?: number; condition?: "GOOD" | "MINOR_DAMAGE" | "MAJOR_DAMAGE"; damage?: number; notes?: string };
  const specs: Spec[] = [
    { code: "DRL-01", from: -14, to: -10, who: 0, status: "RETURNED", returned: -10, condition: "GOOD" },
    { code: "DRL-01", from: -6, to: -4, who: 1, status: "RETURNED", returned: -3, condition: "MINOR_DAMAGE", damage: 2500, notes: "Chuck cover cracked", addOnIdx: [0] },
    { code: "DRL-01", from: -1, to: 2, who: 2, status: "CHECKED_OUT", addOnIdx: [0, 1] },
    { code: "DRL-01", from: 5, to: 7, who: 3, status: "CONFIRMED" },
    { code: "DRL-02", from: 1, to: 3, who: 4, status: "CONFIRMED", addOnIdx: [2] },
    { code: "DRL-02", from: 10, to: 16, who: 0, status: "CONFIRMED" },
    { code: "GRD-01", from: -20, to: -18, who: 3, status: "RETURNED", returned: -18, condition: "MAJOR_DAMAGE", damage: 9000, notes: "Gearbox damaged by a dropped unit" },
    { code: "MOW-01", from: -5, to: -2, who: 1, status: "CHECKED_OUT" },
    { code: "MOW-02", from: 2, to: 3, who: 2, status: "CONFIRMED" },
    { code: "TNT-01", from: 3, to: 9, who: 4, status: "CONFIRMED", addOnIdx: [1] },
    { code: "TNT-02", from: 4, to: 6, who: 0, status: "CANCELLED" },
    { code: "CAM-01", from: 8, to: 9, who: 3, status: "CONFIRMED", addOnIdx: [2] },
    { code: "WSH-01", from: 0 + 1, to: 1 + 1, who: 1, status: "CONFIRMED" },
  ];
  for (const s of specs) {
    const u = unit[s.code];
    const days = rentalDays(d(s.from), d(s.to));
    const lines = (s.addOnIdx ?? []).map((i) => ao[i]);
    const q = quote({ days, dailyCents: u.daily, depositCents: u.deposit, addOnCents: lines.map((l) => l.priceCents) });
    let retained = 0, refunded = 0, extra = 0, lateFee = 0;
    if (s.status === "RETURNED") {
      lateFee = lateFeeCents(lateDays(d(s.to), d(s.returned!)), u.daily);
      const st = settleDeposit(u.deposit, s.damage ?? 0, lateFee);
      [retained, refunded, extra] = [st.retainedCents, st.refundedCents, st.extraDueCents];
    }
    if (s.status === "CANCELLED") refunded = u.deposit;
    const r = await db.reservation.create({
      data: {
        token: randomBytes(18).toString("base64url"), unitId: u.id, customerId: cust[s.who].id, startDate: dt(d(s.from)), endDate: dt(d(s.to)), status: s.status, days,
        dailyCents: u.daily, rentalCents: q.rentalCents, addOnsCents: q.addOnsCents, totalCents: q.totalCents, depositCents: u.deposit,
        checkedOutAt: s.status === "CHECKED_OUT" || s.status === "RETURNED" ? dt(d(s.from)) : null, returnedAt: s.status === "RETURNED" ? dt(d(s.returned!)) : null,
        depositRetainedCents: retained, depositRefundedCents: refunded, extraDueCents: extra,
        addOns: { create: lines.map((l) => ({ addOnId: l.id, priceCents: l.priceCents })) },
      },
    });
    if (s.status === "RETURNED") await db.damageReport.create({ data: { reservationId: r.id, condition: s.condition!, notes: s.notes ?? null, chargeCents: s.damage ?? 0, lateFeeCents: lateFee } });
  }
  await db.maintenanceBlock.create({ data: { unitId: unit["MIX-01"].id, startDate: dt(d(-2)), endDate: dt(d(3)), reason: "Replace drum bearings" } });
  await db.maintenanceBlock.create({ data: { unitId: unit["CAM-01"].id, startDate: dt(d(12)), endDate: dt(d(14)), reason: "Sensor cleaning and firmware update" } });
  console.log(`Seeded: ${cats.length} categories, ${equipment.length} equipment, ${Object.keys(unit).length} units, ${ao.length} add-ons, ${specs.length} reservations, 2 maintenance blocks. Logins: owner@renthub.demo / desk@renthub.demo, password demo1234 (today ${today})`);
}

main().finally(() => db.$disconnect());
