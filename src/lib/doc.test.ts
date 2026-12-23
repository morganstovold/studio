import { describe, expect, test } from "bun:test";

import type { Doc, DocNode, Picture } from "../db/schema.ts";
import {
  described,
  describedDoc,
  describedPhotos,
  picturesIn,
  pictureSrc,
  safeHref,
  slugOf,
  summaryOf,
  toHtml,
  toText,
  videoOf,
} from "./doc.ts";

const photo = (over: Partial<Picture> = {}): Picture => ({
  id: "photo-0001",
  width: 2000,
  height: 1500,
  alt: "",
  widths: [480, 960, 1600],
  ...over,
});
const text = (value: string, marks?: { type: string; attrs?: Record<string, string> }[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const doc = (...content: unknown[]) => ({ type: "doc", content }) as unknown as Doc;

describe("a post's words as a page", () => {
  test("only what the editor offers is written, and anything else is left out", () => {
    const html = toHtml(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("Rusty water")] },
        p(text("Call "), text("today", [{ type: "bold" }]), text(" & <ask>")),
        { type: "script", content: [text("alert(1)")] },
        { type: "heading", attrs: { level: 1 }, content: [text("Too big")] },
      ),
      "/media",
    );
    expect(html).toContain("<h2>Rusty water</h2>");
    expect(html).toContain("<strong>today</strong> &amp; &lt;ask&gt;");
    expect(html).not.toContain("script");
    expect(html).not.toContain("<h1");
  });
  test("a link keeps a real address and drops a dangerous one", () => {
    expect(safeHref("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHref("mailto:a@example.com")).toBe("mailto:a@example.com");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    const html = toHtml(doc(p(text("here", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]))), "/media");
    expect(html).not.toContain("javascript");
    expect(html).toContain("here");
  });
  test("a photo is drawn in every size it was saved in, with its words", () => {
    const html = toHtml(
      doc({ type: "picture", attrs: photo({ alt: 'A "new" sink', caption: "Done in a day" }) }),
      "/media",
    );
    expect(html).toContain('alt="A &quot;new&quot; sink"');
    expect(html).toContain("/media/photo-0001/480.webp 480w");
    expect(html).toContain("/media/photo-0001/1600.webp 1600w");
    expect(html).toContain("<figcaption>Done in a day</figcaption>");
    // With no size asked for, the largest saved one.
    expect(pictureSrc("/media", photo())).toBe("/media/photo-0001/1600.webp");
  });
});

describe("a summary nobody wrote", () => {
  const long = doc(
    p(text("Most water heaters last ten to twelve years. Here is what we look for on a service call, and more.")),
    p(text("If the hot tap runs brown and the cold does not, the tank is rusting from the inside out, slowly.")),
  );
  test("ends on a whole sentence when one fits", () => {
    const summary = summaryOf(long);
    expect(summary.endsWith(".")).toBe(true);
    expect(summary.length).toBeLessThanOrEqual(161);
  });
  test("is cut at a word, with a mark, when the first sentence runs long", () => {
    const summary = summaryOf(doc(p(text("word ".repeat(80)))));
    expect(summary.endsWith("…")).toBe(true);
    expect(summary).not.toContain("  ");
  });
  test("a short post is its own summary", () => expect(summaryOf(doc(p(text("Open Monday."))))).toBe("Open Monday."));
});

describe("photos nobody described", () => {
  test("take their caption, then what they belong to; the person's own words always win", () => {
    expect(described(photo({ alt: "Mine" }), "x").alt).toBe("Mine");
    expect(described(photo({ caption: "After" }), "x").alt).toBe("After");
    expect(described(photo(), "Photo from Spring news").alt).toBe("Photo from Spring news");
  });
  test("in an album each is numbered", () => {
    const out = describedPhotos(
      [photo({ id: "photo-000a" }), photo({ id: "photo-000b", alt: "The van" })],
      "Hillcrest repipe",
    );
    expect(out.map((one) => one.alt)).toEqual(["Hillcrest repipe, photo 1 of 2", "The van"]);
  });
  test("in a post the draft itself is not changed", () => {
    const draft = doc(p(text("Hello")), { type: "picture", attrs: photo() });
    expect(picturesIn(describedDoc(draft, "News"))[0]!.alt).toBe("Photo from News");
    expect(picturesIn(draft)[0]!.alt).toBe("");
  });
});

test("a title as an address, and a post as plain words", () => {
  expect(slugOf("Spring Tune-Ups & More!")).toBe("spring-tune-ups-and-more");
  expect(slugOf("Café déjà vu")).toBe("cafe-deja-vu");
  expect(toText(doc(p(text("One")), p(text("two"))))).toBe("One two");
});

describe("sections", () => {
  const pic = (id: string, more: Record<string, unknown> = {}) => ({
    id: `picture-${id}`,
    width: 1600,
    height: 1200,
    alt: `Photo ${id}`,
    widths: [480, 1600],
    ...more,
  });
  const html = (...content: DocNode[]) => toHtml({ type: "doc", content }, "/media");
  const p = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });

  test("a photo says how wide it is", () => {
    expect(html({ type: "picture", attrs: pic("a", { size: "wide" }) })).toStartWith('<figure class="wide"><img');
    expect(html({ type: "picture", attrs: pic("a", { size: "full" }) })).toContain(
      'sizes="(min-width: 76rem) 72rem, 100vw"',
    );
    expect(html({ type: "picture", attrs: pic("a", { size: "huge" }) })).toStartWith("<figure><img");
  });

  test("a photo beside text, and its halves alone", () => {
    const both = html({ type: "split", attrs: { picture: pic("a"), flip: true }, content: [p("Words")] });
    expect(both).toStartWith('<div class="split flip"><figure><img');
    expect(both).toEndWith("</figure><div><p>Words</p></div></div>");
    expect(html({ type: "split", attrs: { picture: null, flip: false }, content: [p("Words")] })).toBe("<p>Words</p>");
    expect(html({ type: "split", attrs: { picture: pic("a") }, content: [{ type: "paragraph" }] })).toStartWith(
      "<figure><img",
    );
  });

  test("photo rows are named by their count", () => {
    const row = (count: number) =>
      html({ type: "photos", attrs: { pictures: Array.from({ length: count }, (_, at) => pic(`n${at}`)) } });
    expect(row(0)).toBe("");
    expect(row(1)).toStartWith("<figure>");
    expect(row(2)).toStartWith('<div class="photos two">');
    expect(row(4)).toStartWith('<div class="photos four">');
    expect(row(6)).toStartWith('<div class="photos grid">');
  });

  test("before and after are labelled", () => {
    const out = html({
      type: "photos",
      attrs: { compare: true, pictures: [pic("a", { caption: "Rusted <through>" }), pic("b")] },
    });
    expect(out).toStartWith('<div class="photos two compare">');
    expect(out).toContain("<figcaption><strong>Before</strong> Rusted &lt;through&gt;</figcaption>");
    expect(out).toContain("<figcaption><strong>After</strong></figcaption>");
  });

  test("a quote, a note, facts and a button", () => {
    expect(html({ type: "pullQuote", attrs: { text: "On time.\nSpotless.", name: "Dana <M>" } })).toBe(
      '<figure class="quote"><blockquote><p>On time.</p><p>Spotless.</p></blockquote><figcaption>Dana &lt;M&gt;</figcaption></figure>',
    );
    expect(html({ type: "pullQuote", attrs: { text: " ", name: "Dana" } })).toBe("");
    expect(html({ type: "note", content: [p("Shut the water off first.")] })).toBe(
      '<div class="note"><p>Shut the water off first.</p></div>',
    );
    expect(
      html({
        type: "facts",
        attrs: { items: [{ label: "Year", value: "2026" }, { label: "Town", value: "" }, "junk", null] },
      }),
    ).toBe('<dl class="facts"><div><dt>Year</dt><dd>2026</dd></div></dl>');
    expect(html({ type: "action", attrs: { label: "Get a quote", href: "/contact/" } })).toBe(
      '<p class="action"><a class="button" href="/contact/">Get a quote</a></p>',
    );
    expect(html({ type: "action", attrs: { label: "Go", href: "javascript:alert(1)" } })).toBe("");
    expect(html({ type: "action", attrs: { label: "", href: "/contact/" } })).toBe("");
  });

  test("only YouTube and Vimeo videos, by their player addresses", () => {
    const src = (url: string) => videoOf(url)?.src ?? null;
    expect(src("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4s")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(src("https://youtu.be/dQw4w9WgXcQ?si=abc")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(src("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(src("https://vimeo.com/channels/staff/123456789")).toBe("https://player.vimeo.com/video/123456789");
    expect(src("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(src('https://www.youtube.com/watch?v=abc"><script>')).toBeNull();
    expect(src("not an address")).toBeNull();
    expect(html({ type: "video", attrs: { url: "https://youtu.be/dQw4w9WgXcQ" } })).toBe(
      '<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="YouTube video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>',
    );
    expect(html({ type: "video", attrs: { url: "https://example.com/video.mp4" } })).toBe("");
  });

  test("pictures and words inside sections are found", () => {
    const doc: Doc = {
      type: "doc",
      content: [
        { type: "split", attrs: { picture: pic("a", { alt: "" }) }, content: [p("Beside")] },
        { type: "photos", attrs: { pictures: [pic("b", { alt: "", caption: "The van" }), pic("c")] } },
        { type: "pullQuote", attrs: { text: "Great work", name: "Dana" } },
        { type: "facts", attrs: { items: [{ label: "Year", value: "2026" }] } },
      ],
    };
    expect(picturesIn(doc).map((one) => one.id)).toEqual(["picture-a", "picture-b", "picture-c"]);
    expect(toText(doc)).toBe("Beside Great work Dana Year 2026");
    const filled = picturesIn(describedDoc(doc, "Our job"));
    expect(filled.map((one) => one.alt)).toEqual(["Photo from Our job", "The van", "Photo c"]);
  });
});
