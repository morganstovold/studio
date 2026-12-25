import { describe, expect, test } from "bun:test";

import type { Doc, DocNode, Picture } from "../db/schema.ts";
import { bringPlan, fromHtml, namesIn, type OldEntry, oldContent, oldPictures } from "./bring.ts";
import { toHtml } from "./doc.ts";

const photo = (id: string, over: Partial<Picture> = {}): Picture => ({
  id,
  width: 2000,
  height: 1500,
  alt: `What ${id} shows`,
  widths: [480, 960, 1600],
  ...over,
});
const text = (value: string, marks?: { type: string; attrs?: Record<string, string> }[]): DocNode => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const kept = new Map(["photo-0001", "photo-0002", "photo-0003"].map((id) => [id, photo(id)]));
const pick = (id: string) => {
  const found = kept.get(id);
  return found ? { ...found, alt: "" } : null;
};

/** Every shape the editor can write. */
const whole: Doc = {
  type: "doc",
  content: [
    p(
      text("Plain words, "),
      text("bold", [{ type: "bold" }]),
      text(" and "),
      text("slanted", [{ type: "italic" }]),
      text("."),
    ),
    p(
      text("A "),
      text("link", [{ type: "bold" }, { type: "link", attrs: { href: "https://example.com/a?b=1&c=2" } }]),
      { type: "hardBreak" },
      text('and a second line with <angle> & "quotes".'),
    ),
    { type: "heading", attrs: { level: 2 }, content: [text("Why homes move")] },
    { type: "heading", attrs: { level: 3 }, content: [text("A smaller heading")] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p(text("One"))] },
        { type: "listItem", content: [p(text("Two"))] },
      ],
    },
    { type: "orderedList", content: [{ type: "listItem", content: [p(text("First"))] }] },
    { type: "blockquote", content: [p(text("Said plainly."))] },
    { type: "horizontalRule" },
    { type: "picture", attrs: { ...photo("photo-0001", { caption: "The finished wall" }) } },
    { type: "picture", attrs: { ...photo("photo-0002"), size: "wide" } },
    { type: "picture", attrs: { ...photo("photo-0003"), size: "full" } },
    {
      type: "split",
      attrs: { picture: { ...photo("photo-0001") }, flip: true },
      content: [p(text("Beside the photo.")), p(text("Two paragraphs."))],
    },
    {
      type: "split",
      attrs: { picture: { ...photo("photo-0002") }, flip: false },
      content: [p(text("Photo on the left."))],
    },
    {
      type: "photos",
      attrs: { pictures: [{ ...photo("photo-0001") }, { ...photo("photo-0002") }, { ...photo("photo-0003") }] },
    },
    {
      type: "photos",
      attrs: {
        compare: true,
        pictures: [{ ...photo("photo-0001", { caption: "Rotted" }) }, { ...photo("photo-0002") }],
      },
    },
    {
      type: "pullQuote",
      attrs: { text: "They finished early.\nWe would hire them again.", name: "A. Client, Novato" },
    },
    {
      type: "note",
      content: [
        p(text("Call before you dig.")),
        { type: "bulletList", content: [{ type: "listItem", content: [p(text("811"))] }] },
      ],
    },
    {
      type: "facts",
      attrs: {
        items: [
          { label: "Location", value: "Novato" },
          { label: "Year", value: "2025" },
        ],
      },
    },
    { type: "action", attrs: { label: "Ask for a quote", href: "/contact/" } },
    { type: "video", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } },
  ],
};

describe("a body carried over from an old site", () => {
  test("every shape the editor writes is read back as the same shape", () => {
    const html = toHtml(whole, "/media");
    const back = fromHtml(html, pick);
    expect(toHtml(back, "/media")).toBe(html);
    expect(back.content?.map((node) => node.type)).toEqual(whole.content!.map((node) => node.type));
  });

  test("a picture takes the kept picture's files and the old page's own words", () => {
    const html =
      '<figure class="wide"><img src="/media/rotted-post-base/1440.webp" srcset="/media/rotted-post-base/480.webp 480w" alt="The decayed foot of a post" width="1440" height="1920"><figcaption>Before the repair</figcaption></figure>';
    const doc = fromHtml(html, (old) =>
      old === "rotted-post-base" ? photo("9c0b1f6e-0000-4000-8000-000000000001", { alt: "" }) : null,
    );
    expect(doc.content).toEqual([
      {
        type: "picture",
        attrs: {
          id: "9c0b1f6e-0000-4000-8000-000000000001",
          width: 2000,
          height: 1500,
          alt: "The decayed foot of a post",
          caption: "Before the repair",
          widths: [480, 960, 1600],
          size: "wide",
        },
      },
    ]);
  });

  test("a picture that was not kept is left out, and its words beside it stay", () => {
    const doc = fromHtml(
      '<div class="split"><figure><img src="/media/gone/480.webp" alt=""></figure><div><p>Still here.</p></div></div><figure><img src="/media/gone/480.webp" alt=""></figure>',
      () => null,
    );
    expect(doc.content).toEqual([p(text("Still here."))]);
  });

  test("nothing that is not one of the known shapes gets through", () => {
    const doc = fromHtml(
      '<script>alert(1)</script><p onclick="x()">Fine <a href="javascript:alert(1)">words</a></p><iframe src="https://evil.example"></iframe><h1>Big</h1><table><tr><td>cell</td></tr></table>',
      pick,
    );
    const html = toHtml(doc, "/media");
    expect(html).not.toContain("script>");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("iframe");
    expect(html).not.toContain("onclick");
    expect(html).toContain("<p>Fine words</p>");
    expect(html).toContain("<h2>Big</h2>");
  });

  test("named and numbered characters become the characters", () => {
    const doc = fromHtml("<p>Smith &amp; Sons &#8212; 5&nbsp;&lt; 6 &#x2019;</p>", pick);
    expect(doc.content).toEqual([p(text("Smith & Sons \u2014 5 < 6 \u2019"))]);
  });

  test("an empty body is one empty paragraph, as a new post is", () => {
    expect(fromHtml("", pick)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(fromHtml("  <p> </p> ", pick)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  test("the pictures a body shows are named once each, in order", () => {
    const html = toHtml(whole, "/media");
    expect(namesIn(html)).toEqual(["photo-0001", "photo-0002", "photo-0003"]);
  });
});

describe("a site's content.json", () => {
  const entry = (slug: string, publishedAt: number, more: Partial<OldEntry> = {}): OldEntry => ({
    slug,
    title: slug,
    publishedAt,
    ...more,
  });
  const logo = { id: "logo-acme", width: 480, height: 62, widths: [120, 480] };
  const file = oldContent({
    note: "Stands in for the database.",
    posts: [entry("newer-post", 1768046400), entry("older-post", 1756728000000)],
    events: [entry("walk", 1760000000, { cover: { ...logo, id: "photo-walk" } })],
    sponsors: [entry("zeta", 1780000000, { logo, position: 0 }), entry("acme", 1780000000, { logo, position: 1 })],
  })!;

  test("is read whichever of its lists it has, and anything else is not one", () => {
    expect(file.albums).toEqual([]);
    expect(file.sponsors).toHaveLength(2);
    expect(oldContent({ name: "package" })).toBeNull();
    expect(oldContent(null)).toBeNull();
    expect(oldContent({ sponsors: [] })).toEqual({ posts: [], albums: [], events: [], sponsors: [] });
  });

  test("is brought oldest first, whether a date is in seconds or thousandths, with sponsors last in their own order", () => {
    const plan = bringPlan(file, { posts: true, events: true, sponsors: true });
    expect(plan.entries.map((one) => `${one.kind} ${one.entry.slug}`)).toEqual([
      "post older-post",
      "event walk",
      "post newer-post",
      "sponsor zeta",
      "sponsor acme",
    ]);
    // A picture two entries share is copied once.
    expect([...plan.pictures.keys()]).toEqual(["photo-walk", "logo-acme"]);
    expect(plan.skipped).toEqual([]);
    expect(oldPictures(file.sponsors[0]!)).toEqual(["logo-acme"]);
  });

  test("leaves out what the site has no page for, with its pictures, and says how many", () => {
    const plan = bringPlan(file, { posts: true });
    expect(plan.entries.map((one) => one.entry.slug)).toEqual(["older-post", "newer-post"]);
    expect(plan.pictures.size).toBe(0);
    expect(plan.skipped).toEqual([
      { kind: "event", count: 1 },
      { kind: "sponsor", count: 2 },
    ]);
  });
});
