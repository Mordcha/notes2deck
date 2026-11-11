import { PLANS } from "@/lib/plans";
import { DESCRIPTION, FAQ, NAME, SITE_URL } from "./site";

// app/icon.png is the site icon. public/brand/logo-2b-icon.png is a stable crawlable logo file.
const LOGO = `${SITE_URL}/brand/logo-2b-icon.png`;

function offer(name: string, cents: number) {
  return { "@type": "Offer" as const, name, price: (cents / 100).toFixed(2), priceCurrency: "USD" };
}

export function websiteJsonLd() {
  return { "@context": "https://schema.org", "@type": "WebSite" as const, name: NAME, url: SITE_URL };
}

export function organizationJsonLd() {
  return { "@context": "https://schema.org", "@type": "Organization" as const, name: NAME, url: SITE_URL, logo: LOGO };
}

export function homepageJsonLd() {
  return [
    websiteJsonLd(),
    organizationJsonLd(),
    { "@context": "https://schema.org", "@type": "SoftwareApplication", name: NAME, url: SITE_URL, description: DESCRIPTION,
      applicationCategory: "EducationalApplication", operatingSystem: "Web",
      offers: [
        offer("Paste day pass (24 hours, 5 decks)", PLANS.paste_day.amount),
        offer("Paste monthly", PLANS.paste_month.amount),
        offer("Full docs monthly (300 pages)", PLANS.docs_month.amount),
        offer("Page pack, 100 pages", PLANS.pack_100.amount),
        offer("Page pack, 500 pages", PLANS.pack_500.amount),
      ] },
    { "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "HowTo", name: "Turn notes, a PDF, or a Notion page into an Anki deck",
      step: [
        "Paste your notes, or on Full docs upload a PDF, .txt or .md file or import a public Notion page",
        "Choose Cloze or Basic cards",
        "Download the .apkg and import it into Anki",
      ].map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })) },
  ];
}

export function tryAppJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication" as const,
    name: NAME,
    url: `${SITE_URL}/try`,
    applicationCategory: "EducationalApplication",
    operatingSystem: "Web",
    offers: [
      offer("Full docs monthly", PLANS.docs_month.amount),
      offer("Paste monthly", PLANS.paste_month.amount),
      offer("Paste day pass", PLANS.paste_day.amount),
    ],
  };
}
