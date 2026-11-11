import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GUIDES, guide } from "../content";
import { GuideBody } from "../ui";
import { socialMeta } from "../../site";
import { guideJsonLd } from "../ld";

export const dynamicParams = false;
export function generateStaticParams() { return GUIDES.map((g) => ({ slug: g.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = guide((await params).slug);
  if (!g) return {};
  return {
    title: g.metaTitle ?? g.title,
    description: g.metaDescription ?? g.description,
    alternates: { canonical: `/guides/${g.slug}` },
    ...socialMeta(`/guides/${g.slug}`, g.metaTitle ?? g.title, g.metaDescription ?? g.description, "article"),
  };
}

export default async function Guide({ params }: { params: Promise<{ slug: string }> }) {
  const g = guide((await params).slug);
  if (!g) notFound();
  const related = g.related.map((slug) => guide(slug)).filter((x): x is NonNullable<typeof x> => !!x);
  const ld = guideJsonLd(g);
  return <main><section><article className="prose">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
    <GuideBody g={g} related={related} />
  </article></section></main>;
}
