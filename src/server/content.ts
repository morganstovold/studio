/**
 * What the client page calls to sign in, manage people, and write posts, albums, events and sponsors. Each function starts from the
 * page's token and asks who is there (see members.server.ts), so it reaches that one company only.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { Doc, Picture } from "../db/schema.ts";
import * as content from "./content.server.ts";
import { owner, visitor } from "./guard.ts";
import * as members from "./members.server.ts";

const token = z.string().regex(/^[\w-]{43}$/);
const id = z.string().max(64);
const kind = z.enum(["post", "album", "event", "sponsor"]);
const email = z.email().max(200);

export const askCode = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, email }))
  .handler(({ data }) => members.requestCode(data.token, data.email));

export const enterCode = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, email, code: z.string().min(6).max(12) }))
  .handler(({ data }) => members.verifyCode(data.token, data.email, data.code));

export const leave = createServerFn({ method: "POST" })
  .middleware([visitor])
  .handler(() => members.signOut());

/** From Studio's own screens: marks this browser as you before a client's page is opened. */
export const openAsStudio = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ companyId: id }))
  .handler(({ data }) => members.enterAsStudio(data.companyId));

/** A site's page in Studio, Content tab: the kinds the site has and every entry of each. */
export const getSiteContent = createServerFn({ method: "GET" })
  .middleware([owner])
  .validator(z.object({ siteId: id }))
  .handler(({ data }) => content.studioContent(data.siteId));

/** The address of a site's editor, for you: makes the client's page link if there is none and marks this browser as you. */
export const openSiteEditor = createServerFn({ method: "POST" })
  .middleware([owner])
  .validator(z.object({ siteId: id }))
  .handler(({ data }) => content.studioEditor(data.siteId));

/** Everything the content screens show: who is here, what the site has for them to write, people and what they did. */
export const getContent = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token }))
  .handler(async ({ data }) => {
    const who = await members.actor(data.token, "content");
    const [site, entries, people, activity] = await Promise.all([
      content.contentSite(who.company.id),
      content.listEntries(who.company.id),
      members.members(who.company.id),
      members.recentActivity(who.company.id),
    ]);
    return {
      company: who.company.name,
      me: { name: who.name, role: who.role, personId: who.personId },
      site: site && {
        posts: !!site.content.posts,
        albums: !!site.content.albums,
        events: !!site.content.events,
        sponsors: !!site.content.sponsors,
        origin: site.origin,
      },
      ...entries,
      people,
      activity,
    };
  });

export const newEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind }))
  .handler(async ({ data }) => ({
    id: await content.createEntry(await members.actor(data.token, "content"), data.kind),
  }));

export const getEntry = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id }))
  .handler(async ({ data }) => {
    const who = await members.actor(data.token, "content");
    return { ...(await content.getEntry(who, data.kind, data.id)), me: { name: who.name, role: who.role } };
  });

const picture = z.custom<Picture>((value) => typeof value === "object" && value !== null);
const draft = z.object({
  title: z.string().max(300),
  summary: z.string().max(600),
  doc: z.custom<Doc>((value) => (value as Doc | null)?.type === "doc"),
  cover: picture.nullable(),
  author: z.string().max(200).nullish(),
  town: z.string().max(200).nullish(),
  year: z.string().max(40).nullish(),
  kind: z.string().max(200).nullish(),
  photos: z.array(picture).max(300).optional(),
  startsOn: z.string().max(10).nullish(),
  endsOn: z.string().max(10).nullish(),
  time: z.string().max(200).nullish(),
  place: z.string().max(300).nullish(),
  address: z.string().max(400).nullish(),
  link: z.string().max(1000).nullish(),
  linkLabel: z.string().max(100).nullish(),
  tier: z.string().max(200).nullish(),
  note: z.string().max(300).nullish(),
});

export const saveEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id, draft }))
  .handler(async ({ data }) =>
    content.saveEntry(await members.actor(data.token, "content"), data.kind, data.id, data.draft),
  );

export const publishEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id, at: z.number().int().positive().optional() }))
  .handler(async ({ data }) =>
    content.publishEntry(await members.actor(data.token, "content"), data.kind, data.id, data.at),
  );

export const unpublishEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id }))
  .handler(async ({ data }) => content.unpublishEntry(await members.actor(data.token, "content"), data.kind, data.id));

export const removeEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id }))
  .handler(async ({ data }) => content.removeEntry(await members.actor(data.token, "content"), data.kind, data.id));

export const orderAlbums = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, ids: z.array(id).max(500) }))
  .handler(async ({ data }) => content.orderAlbums(await members.actor(data.token, "content"), data.ids));

export const orderSponsors = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, ids: z.array(id).max(500) }))
  .handler(async ({ data }) => content.orderSponsors(await members.actor(data.token, "content"), data.ids));

export const getVersions = createServerFn({ method: "GET" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id }))
  .handler(async ({ data }) => content.listVersions(await members.actor(data.token, "content"), data.kind, data.id));

export const restoreVersion = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, id, versionId: id }))
  .handler(async ({ data }) =>
    content.restoreVersion(await members.actor(data.token, "content"), data.kind, data.id, data.versionId),
  );

export const setMember = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, name: z.string().trim().min(2).max(120), email, role: z.enum(["owner", "editor"]) }))
  .handler(async ({ data }) => members.setMember(await members.actor(data.token, "owner"), data));

export const removeMember = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, personId: id }))
  .handler(async ({ data }) => members.removeMember(await members.actor(data.token, "owner"), data.personId));

/** One photo, sent as a form with `token` and `file`. Answers with what a post or an album stores for it. */
export const addPicture = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator((form: FormData) => {
    if (!(form instanceof FormData)) throw new Error("No photo was sent.");
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("No photo was sent.");
    return { token: token.parse(form.get("token")), file };
  })
  .handler(async ({ data }) => content.addPicture(await members.actor(data.token, "content"), data.file));

// ── Bringing in an old site's articles, projects, events and sponsors. Studio's own person only: content.server.ts says why and how.

const oldPicture = z.object({
  id: z.string().max(80),
  width: z.number().positive().max(20000),
  height: z.number().positive().max(20000),
  widths: z.array(z.number().int().positive()).min(1).max(8),
  alt: z.string().max(1000).optional(),
  caption: z.string().max(1000).optional(),
});
const oldEntry = z.object({
  slug: z.string().max(80),
  title: z.string().max(300),
  summary: z.string().max(2000).nullish(),
  body: z.string().max(400_000).nullish(),
  cover: oldPicture.nullish(),
  author: z.string().max(200).nullish(),
  town: z.string().max(200).nullish(),
  year: z.string().max(40).nullish(),
  kind: z.string().max(200).nullish(),
  position: z.number().int().nullish(),
  photos: z.array(oldPicture).max(300).nullish(),
  startsOn: z.string().max(10).nullish(),
  endsOn: z.string().max(10).nullish(),
  time: z.string().max(200).nullish(),
  place: z.string().max(300).nullish(),
  address: z.string().max(400).nullish(),
  link: z.string().max(1000).nullish(),
  linkLabel: z.string().max(100).nullish(),
  logo: oldPicture.nullish(),
  tier: z.string().max(200).nullish(),
  note: z.string().max(300).nullish(),
  publishedAt: z.number().int().positive(),
});

export const bringPicture = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, picture: oldPicture }))
  .handler(async ({ data }) => content.bringPicture(await members.actor(data.token, "content"), data.picture));

export const bringEntry = createServerFn({ method: "POST" })
  .middleware([visitor])
  .validator(z.object({ token, kind, entry: oldEntry, kept: z.record(z.string().max(80), picture) }))
  .handler(async ({ data }) =>
    content.bringEntry(await members.actor(data.token, "content"), data.kind, data.entry, data.kept),
  );
