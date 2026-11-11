import type { MetadataRoute } from "next";
import { SITE_URL } from "./site";
import { GUIDES } from "./guides/content";

// Last commit date (git log --format=%cs) of the file that renders the URL.
// Homepage uses app/site.ts (FAQ and pricing). /try uses app/try/TryForm.tsx.
// Guide URLs use app/guides/content.tsx.
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const LASTMOD = {
  home: day("2026-11-10"),
  try: day("2026-11-10"),
  guides: day("2026-11-10"),
  terms: day("2026-10-28"),
  privacy: day("2026-11-07"),
  refunds: day("2026-10-28"),
};

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, lastModified: LASTMOD.home, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/try`, lastModified: LASTMOD.try, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/guides`, lastModified: LASTMOD.guides, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/terms`, lastModified: LASTMOD.terms, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, lastModified: LASTMOD.privacy, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/refunds`, lastModified: LASTMOD.refunds, changeFrequency: "yearly", priority: 0.3 },
    ...GUIDES.map((g) => ({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: LASTMOD.guides, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
