import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GUIDES, guide } from "../content";
import { SITE_URL } from "../../site";
export const dynamicParams = false;
export function generateStaticParams() { return GUIDES.map((g) => ({ slug: g.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = guide((await params).slug); if (!g) return {};
  return { title: g.title, description: g.description, alternates: { canonical: `/guides/${g.slug}` },
    openGraph: { type: "article", title: g.title, description: g.description, url: `${SITE_URL}/guides/${g.slug}` } };
}
export default async function Guide({ params }: { params: Promise<{ slug: string }> }) {
  const g = guide((await params).slug); if (!g) notFound();
  const ld = [{ "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description,
      mainEntityOfPage: `${SITE_URL}/guides/${g.slug}`, publisher: { "@type": "Organization", name: "Notes2Deck" } },
    ...(g.faq ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }] : [])];
  return <main><article className="prose"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
    <p className="small"><a href="/guides">Guides</a></p><h1>{g.title}</h1>{g.body}
    {g.faq && <><h2>FAQ</h2>{g.faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</>}
    <h2>More guides</h2><ul>{GUIDES.filter((x) => x.slug !== g.slug).map((x) => <li key={x.slug}><a href={`/guides/${x.slug}`}>{x.title}</a></li>)}</ul>
  </article></main>;
}
