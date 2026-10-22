import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GUIDES, guide } from "../content";
import { GuideBody } from "../ui";
import { SITE_URL } from "../../site";

export const dynamicParams = false;
export function generateStaticParams() { return GUIDES.map((g) => ({ slug: g.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = guide((await params).slug);
  if (!g) return {};
  return {
    title: g.title,
    description: g.description,
    alternates: { canonical: `/guides/${g.slug}` },
    openGraph: { type: "article", title: g.title, description: g.description, url: `${SITE_URL}/guides/${g.slug}` },
  };
}

export default async function Guide({ params }: { params: Promise<{ slug: string }> }) {
  const g = guide((await params).slug);
  if (!g) notFound();
  const related = g.related.map((slug) => guide(slug)).filter((x): x is NonNullable<typeof x> => !!x);
  const ld = [
    { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description,
      mainEntityOfPage: `${SITE_URL}/guides/${g.slug}`, publisher: { "@type": "Organization", name: "Notes2Deck" } },
    ...(g.faq ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] : []),
  ];
  return <main><section><article className="prose">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
    <GuideBody g={g} related={related} />
  </article></section></main>;
}
