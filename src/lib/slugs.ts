/**
 * Each company's readable name for Studio's own addresses, kept where every link can reach it. Links are written
 * with a company's id; the route swaps in the name as the address is made.
 */
const names = new Map<string, string>();

export function remember(rows: readonly { id: string; slug: string | null }[] | undefined) {
  for (const row of rows ?? []) if (row.slug) names.set(row.id, row.slug);
}

/** The readable name for a company's address, or what was given when it is not known yet. */
export const addressOf = (id: string) => names.get(id) ?? id;

/** The address of a list page on a site, as a site's plan writes it: "/news/" or "/about/team/". */
export const PAGE_PATH = /^\/([a-z0-9-]+\/)+$/;
