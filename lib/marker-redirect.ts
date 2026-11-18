// Google crawled "/$" and "/&" out of React's streaming markers. Those two paths
// are not pages. Exact match only, so ordinary URLs are left alone.

export function markerRedirect(pathname: string): "/" | null {
  if (pathname === "/$" || pathname === "/&") return "/";
  return null;
}
