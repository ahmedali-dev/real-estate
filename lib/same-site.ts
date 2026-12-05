import { NextRequest } from "next/server";

/**
 * Same-site check for same-origin write endpoints. The dashboard is served
 * on localhost and on the LAN IP interchangeably (local mode allows both),
 * so a request whose Origin is loopback or a private LAN address is still
 * this site — only a public web origin is rejected. When the browser sends
 * no Origin at all, fall back to its Sec-Fetch-Site signal.
 */
export function sameSiteRequest(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const allowed = new Set<string>([req.nextUrl.origin]);
  for (const value of [process.env.SITE_URL, process.env.NEXTAUTH_URL]) {
    try { if (value) allowed.add(new URL(value).origin); } catch { /* ignore a bad env value */ }
  }
  if (origin) {
    if (allowed.has(origin)) return true;
    try {
      const url = new URL(origin);
      const host = url.hostname;
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(host);
      const parts = host.split(".");
      const ipv4 = parts.length === 4 && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
      const [a, b] = parts.map(Number);
      const privateLan = ipv4 && (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
      if ((loopback || privateLan) && ["http:", "https:"].includes(url.protocol)) return true;
    } catch { /* not a URL — reject below */ }
    return false;
  }
  const site = req.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "same-site";
}
