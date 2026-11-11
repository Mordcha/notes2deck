import { SITE_URL, NAME } from "../site";
import { GUIDES, type Guide } from "./content";

// The site-wide Open Graph image (app/opengraph-image.tsx). socialMeta already points every guide at it.
const OG_IMAGE = `${SITE_URL}/opengraph-image`;

function crumb(name: string, url: string, position: number) {
  return { "@type": "ListItem", position, name, item: url };
}

export function breadcrumbList(items: { name: string; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => crumb(item.name, item.url, i + 1)),
  };
}

function faqPage(faq: [string, string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

export function guideJsonLd(g: Guide) {
  const url = `${SITE_URL}/guides/${g.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: g.title,
      description: g.metaDescription ?? g.description,
      mainEntityOfPage: url,
      url,
      inLanguage: "en",
      image: OG_IMAGE,
      author: { "@type": "Organization", name: NAME },
      publisher: { "@type": "Organization", name: NAME, url: SITE_URL },
    },
    breadcrumbList([
      { name: "Home", url: SITE_URL },
      { name: "Guides", url: `${SITE_URL}/guides` },
      { name: g.title, url },
    ]),
    ...(g.faq ? [faqPage(g.faq)] : []),
  ];
}

export function guidesIndexJsonLd(name: string, description: string) {
  const url = `${SITE_URL}/guides`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name,
      description,
      url,
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: GUIDES.length,
        itemListElement: GUIDES.map((g, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: g.title,
          url: `${SITE_URL}/guides/${g.slug}`,
        })),
      },
    },
    breadcrumbList([
      { name: "Home", url: SITE_URL },
      { name: "Guides", url },
    ]),
  ];
}
