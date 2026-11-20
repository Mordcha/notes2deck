// Google Analytics 4 for notes2deck.com.
// Property 565248765, web stream 16379028320.
// NEXT_PUBLIC_GA_MEASUREMENT_ID overrides the ID. Unset, empty, or invalid values
// use the fallback so a deploy works with no new Vercel env var.

export const GA_MEASUREMENT_ID_FALLBACK = "G-1BHY6BRJN4";

const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,32}$/i;

type GaEnv = {
  NEXT_PUBLIC_GA_MEASUREMENT_ID?: string;
  VERCEL_ENV?: string;
};

export function gaMeasurementId(env?: GaEnv): string {
  const raw = (env ?? process.env).NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ?? "";
  return MEASUREMENT_ID_RE.test(raw) ? raw : GA_MEASUREMENT_ID_FALLBACK;
}

/** Page views are sent only on a Vercel production deployment. */
export function gaSendsHits(env?: GaEnv): boolean {
  return (env ?? process.env).VERCEL_ENV === "production";
}

/**
 * Inline bootstrap. On production this queues gtag('config'), which sends the page view.
 * Everywhere else it sets Google's ga-disable flag and does not call gtag('config'),
 * so loading gtag.js does not send a hit. debug_mode is not used: that flag still sends.
 */
export function gaBootstrap(id: string, send: boolean): string {
  return [
    "window.dataLayer=window.dataLayer||[];",
    "function gtag(){dataLayer.push(arguments);}",
    send ? "" : `window['ga-disable-${id}']=true;`,
    "gtag('js',new Date());",
    send ? `gtag('config','${id}');` : "",
  ].join("");
}

export function gtagSrc(id: string): string {
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
}
