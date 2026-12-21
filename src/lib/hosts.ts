/**
 * One app answers on two addresses. The studio address (studio.morgannstovold.com) is the dashboard,
 * the client pages and the prototypes. The main address (morgannstovold.com) is the public page and
 * its enquiry form, and nothing else. Any other address, such as localhost while developing, serves
 * both: the public page at / and the dashboard under /app.
 */
export type Site = "studio" | "public" | "both";

const hostOnly = (host: string) => host.toLowerCase().replace(/:\d+$/, "");

/** `publicHost` is the main address's host name, without a port. */
export function siteOf(host: string, publicHost: string): Site {
  const name = hostOnly(host);
  if (name.startsWith("studio.")) return "studio";
  return name === hostOnly(publicHost) || name === `www.${hostOnly(publicHost)}` ? "public" : "both";
}

/** Inside the app every dashboard screen lives under this, whatever the address bar shows. */
export const DASH = "/app";
/** Addresses on the studio address that are not dashboard screens. */
const OWN =
  /^\/(p|portal|preview|c|api|assets|_serverFn|_build|@|src|node_modules)(\/|$)|^\/(favicon\.(svg|png|ico)|apple-touch-icon\.png)$/;

/** What the address bar shows on the studio address, as the app knows it: /companies is /app/companies. */
export function inward(pathname: string): string {
  if (OWN.test(pathname) || pathname === DASH || pathname.startsWith(`${DASH}/`)) return pathname;
  return pathname === "/" ? DASH : `${DASH}${pathname}`;
}

/** The reverse: the app's /app/companies is shown as /companies on the studio address. */
export function outward(pathname: string): string {
  if (pathname === DASH) return "/";
  return pathname.startsWith(`${DASH}/`) ? pathname.slice(DASH.length) : pathname;
}

/** A dashboard screen's full address, for emails and redirects. `appUrl` is the studio's own address. */
export function dashUrl(appUrl: string, path: string): string {
  const base = appUrl.replace(/\/$/, "");
  return new URL(base).hostname.startsWith("studio.") ? `${base}${path}` : `${base}${DASH}${path}`;
}
