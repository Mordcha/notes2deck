/** In dev (or LOCAL_PY_API=1 at build time), proxy the Python routes to scripts/dev_api.py on :8001.
 *  On Vercel, api/generate.py and api/extract.py are served natively. */
const local = process.env.NODE_ENV === "development" || process.env.LOCAL_PY_API === "1";
const nextConfig = {
  // Browser source maps would ship server code to anyone who loads the site.
  productionBrowserSourceMaps: false,
  async rewrites() {
    return local
      ? ["/api/generate", "/api/extract"].map((p) => ({ source: p, destination: `http://127.0.0.1:8001${p}` }))
      : [];
  },
};
export default nextConfig;
