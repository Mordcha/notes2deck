/** In dev, proxy /api/generate to the local Python server (scripts/dev_api.py). On Vercel, api/generate.py is served natively. */
const nextConfig = {
  async rewrites() {
    return process.env.NODE_ENV === "development" || process.env.LOCAL_PY_API === "1"
      ? [{ source: "/api/generate", destination: "http://127.0.0.1:8001/api/generate" }]
      : [];
  },
};
export default nextConfig;
