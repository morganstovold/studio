/**
 * One app answers on two addresses. The studio address (studio.morgannstovold.com) is the dashboard
 * and the client pages. The main address (morgannstovold.com) is the public page and
 * its enquiry form, and nothing else. Any other address, such as localhost while developing, serves
 * both: the public page at / and the dashboard under /app.
 */
export type Site = "studio" | "public" | "both";

/** The main address, as links shared elsewhere must spell it: a share picture and a canonical link need all of it. */
export const HOME_URL = "https://morgannstovold.com";
/** The picture a text message or a social post shows beside a link to the public pages. 1200 by 630. */
export const SHARE = {
  url: `${HOME_URL}/share.png`,
  alt: "A website your business can be proud of, looked after for you. Morgan Stovold.",
};

/** What a link to a public page carries so that it is shown with its picture, under one address. */
export function shareTags(path: "/" | "/start", title: string, about: string) {
  const url = `${HOME_URL}${path}`;
  return {
    meta: [
      { property: "og:title", content: title },
      { property: "og:description", content: about },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Morgan Stovold" },
      { property: "og:url", content: url },
      { property: "og:image", content: SHARE.url },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: SHARE.alt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: about },
      { name: "twitter:image", content: SHARE.url },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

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
  /^\/(portal|preview|api|assets|_serverFn|_build|@|src|node_modules)(\/|$)|^\/(favicon\.(svg|png|ico)|apple-touch-icon\.png)$/;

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

/**
 * The domain a cookie needs so that both the studio address and the main address see it, or nothing when they share
 * none a browser would accept (while developing, `localhost` and `site.localhost`).
 */
export function sharedDomain(appUrl: string, siteUrl: string): string | undefined {
  const app = new URL(appUrl).hostname;
  const site = new URL(siteUrl).hostname;
  const shared = app === site || app.endsWith(`.${site}`) ? site : site.endsWith(`.${app}`) ? app : undefined;
  return shared?.includes(".") ? shared : undefined;
}

/** A dashboard screen's full address, for emails and redirects. `appUrl` is the studio's own address. */
export function dashUrl(appUrl: string, path: string): string {
  const base = appUrl.replace(/\/$/, "");
  return new URL(base).hostname.startsWith("studio.") ? `${base}${path}` : `${base}${DASH}${path}`;
}
