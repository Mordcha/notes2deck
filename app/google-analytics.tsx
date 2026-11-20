import Script from "next/script";
import { gaBootstrap, gaMeasurementId, gaSendsHits, gtagSrc } from "@/lib/ga";

/**
 * GA4 tag in the root layout.
 * Preview, local, and any non-production build still render both script tags
 * (the gtag.js src and this bootstrap) so the tag can be checked.
 * They set window['ga-disable-<id>'] and skip gtag('config'), so no hit is sent.
 * Production (VERCEL_ENV=production) calls gtag('config') and does not set the disable flag.
 */
export default function GoogleAnalytics() {
  const id = gaMeasurementId();
  const send = gaSendsHits();
  return (
    <>
      <Script id="ga-bootstrap" strategy="afterInteractive">
        {gaBootstrap(id, send)}
      </Script>
      <Script id="ga-gtag" src={gtagSrc(id)} strategy="afterInteractive" />
    </>
  );
}
