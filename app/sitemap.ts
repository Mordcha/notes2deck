import type { MetadataRoute } from "next";
import { SITE_URL } from "./site";
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/try`, changeFrequency: "monthly", priority: 0.8 },
  ];
}
