import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { locales, siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

// Public pages only: home, catalogue and active product pages. Admin, login and thank-you pages are excluded.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await db.product.findMany({ where: { active: true }, select: { slug: true } });
  const paths = ["", "/catalog", ...products.map((p) => `/catalog/${p.slug}`)];
  return paths.flatMap((p) =>
    locales.map((l) => ({
      url: `${siteUrl}/${l}${p}`,
      changeFrequency: "weekly" as const,
      priority: p === "" ? 1 : p === "/catalog" ? 0.8 : 0.6,
      alternates: { languages: Object.fromEntries(locales.map((x) => [x, `${siteUrl}/${x}${p}`])) },
    })),
  );
}
