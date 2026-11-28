import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "../dictionaries";
import { alternates } from "@/lib/site";

const text = {
  en: { t: "Privacy notice (placeholder)", p: ["This is a demo website. Replace this text with your real privacy notice before going live.", "Enquiry data (name, email and optional message) is stored only to answer product enquiries. Demo data is wiped when the demo is reset, and demo enquiries can be deleted on request.", "No payment details are collected."] },
  nl: { t: "Privacyverklaring (plaatshouder)", p: ["Dit is een demowebsite. Vervang deze tekst door je echte privacyverklaring voordat je live gaat.", "Aanvraaggegevens (naam, e-mail en optioneel bericht) worden enkel bewaard om productaanvragen te beantwoorden. Demogegevens worden gewist wanneer de demo wordt gereset; demoaanvragen kunnen op verzoek verwijderd worden.", "Er worden geen betaalgegevens verzameld."] },
  fr: { t: "Notice de confidentialité (espace réservé)", p: ["Ceci est un site de démonstration. Remplacez ce texte par votre véritable notice de confidentialité avant la mise en ligne.", "Les données de la demande (nom, e-mail et message facultatif) ne sont conservées que pour répondre aux demandes sur les produits. Les données de démo sont effacées lors de la réinitialisation ; les demandes de démo peuvent être supprimées sur demande.", "Aucune donnée de paiement n'est collectée."] },
};

export async function generateMetadata({ params }: PageProps<"/[lang]/privacy">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: text[lang].t, alternates: alternates(lang, "/privacy"), robots: { index: false, follow: true } };
}

export default async function Privacy({ params }: PageProps<"/[lang]/privacy">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const c = text[lang];
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-4xl font-bold">{c.t}</h1>
      {c.p.map((p) => (
        <p key={p} className="mt-4">{p}</p>
      ))}
    </div>
  );
}
