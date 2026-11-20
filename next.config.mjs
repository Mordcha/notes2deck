/** In dev (or LOCAL_PY_API=1 at build time), proxy the Python routes to scripts/dev_api.py on :8001.
 *  On Vercel, api/generate.py and api/extract.py are served natively. */
const local = process.env.NODE_ENV === "development" || process.env.LOCAL_PY_API === "1";

// Browser PUTs for study-guide uploads go straight to this account's R2 endpoint (lib/r2.ts). Only when R2 is configured.
const r2Account = (process.env.R2_ACCOUNT_ID || "").trim();
const r2Connect = /^[0-9a-f]{32}$/i.test(r2Account) ? ` https://${r2Account}.r2.cloudflarestorage.com` : "";

// GA4 hosts only: gtag.js, the collect endpoint, and its image-beacon fallback.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://va.vercel-scripts.com https://js.stripe.com https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.analytics.google.com",
  "font-src 'self' data:",
  `connect-src 'self' https://challenges.cloudflare.com https://vitals.vercel-insights.com https://va.vercel-scripts.com https://api.stripe.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com${r2Connect}`,
  "frame-src https://challenges.cloudflare.com https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig = {
  // Browser source maps would ship server code to anyone who loads the site.
  productionBrowserSourceMaps: false,
  // Sentry is initialized in instrumentation.ts. Do not wrap this config with
  // withSentryConfig: that plugin uploads source maps and fails closed without
  // SENTRY_AUTH_TOKEN, which this project does not have.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return local
      ? ["/api/generate", "/api/extract"].map((p) => ({ source: p, destination: `http://127.0.0.1:8001${p}` }))
      : [];
  },
};
export default nextConfig;
