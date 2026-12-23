import { describe, expect, test } from "bun:test";

import { type Activity, follow, newest, nothing, partsDone, percent, type Progress, STEPS } from "./activity.ts";
import { agreementLines, fillAgreement, pricesTyped, STARTER, valuesFor } from "./agreement.ts";
import { contactsIn, datedness, judge, readingText, sizeOf } from "./audit.ts";
import { dressed, weaknesses } from "./design.ts";
import { deal, dealt, DIRECTIONS, type Made } from "./directions.ts";
import { titleCase } from "./format.ts";
import { dashUrl, inward, outward, siteOf } from "./hosts.ts";
import { intakeNote, pictureType, readIntake, webAddress } from "./intake.ts";
import { csvLine, irsReader } from "./irs.ts";
import { KIT_GUIDE, withKit, withoutKit } from "./kit.ts";
import { faultsIn } from "./look.ts";
import { asksToStop, footer, mailTemplates, nextStep, plainDraft, slugOf } from "./outreach.ts";
import { packOf } from "./pack.ts";
import { BUSINESS, categoryFor, type Place, plainName, sift } from "./places.ts";
import { dueToday, eachMonth, savedEachMonth, slugFrom, slugProblem, standard, termsOf } from "./plans.ts";
import { canDecline, ROAD, stageOf, stepsDone } from "./portal.ts";
import {
  applyChange,
  applyEdits,
  colorsIn,
  pagesWorthReading,
  photoCredit,
  type PictureInfo,
  picturesIn,
  pictureSize,
  readAnswer,
  renderPrototype,
  tidy,
} from "./prototype.ts";
import { assess, isQuiet, type Scorable, score } from "./score.ts";
import { hostingNow, registeredIn, registryUrl, signalsOf } from "./signals.ts";

const now = new Date("2026-12-17T12:00:00");
const page = (html: string, over = {}) => ({ url: "https://example.org/", status: 200, ms: 300, html, ...over });
const good = `<html><head><title>Benicia Youth Sailing</title><meta name="viewport" content="width=device-width"><meta name="description" content="Free sailing lessons for young people in Benicia."></head><body><a href="/donate">Donate</a><a href="/volunteer">Volunteer</a><a href="/contact">Contact</a><p>We teach young people to sail every summer.</p><footer>© 2019-2026 BYS</footer></body></html>`;

const signsOn = (html: string) => signalsOf(page(html), now);

describe("other signs on a front page", () => {
  test("recent dates count, history and plans far ahead do not", () => {
    expect(signsOn("<p>Open house on October 4, 2026</p>").life).toBe("Mentions October 2026");
    expect(signsOn("<p>Founded May 1, 1974. Newsletter 3/12/2014.</p>")).toEqual({ lastYear: 2014 });
    expect(signsOn("<p>Our 2040 plan. Call 707-746-2026 or pay $2,026.</p>")).toEqual({});
    expect(signsOn("<p>We are hiring</p>").life).toBe("Says they are hiring");
  });
  test("ad code is noticed", () =>
    expect(signsOn(`<script>gtag('config','AW-123456789');fbq('init','1')</script>`).spends).toEqual([
      "Google Ads",
      "Facebook ads",
    ]));
  test("the web company is named, but not the tool it was built with", () => {
    expect(signsOn(`<footer>Website by <a href="https://x.com">Sity Designs</a></footer>`).madeBy).toBe("Sity Designs");
    expect(signsOn(`<footer>Icons Designed By <a href="https://x.com">Ann Lee</a></footer>`).madeBy).toBeUndefined();
    expect(signsOn(`<footer>Site designed by <a href="https://wix.com">Wix.com</a></footer>`).madeBy).toBeUndefined();
  });
  test("the registry is asked about the main address only", () => {
    expect(registryUrl("shop.ralphs-pugh.com")).toBe("https://rdap.verisign.com/com/v1/domain/ralphs-pugh.com");
    expect(registryUrl("ci.benicia.ca.us")).toBeUndefined();
    expect(registryUrl(null)).toBeUndefined();
    expect(registeredIn({ events: [{ eventAction: "registration", eventDate: "1996-12-26T05:00:00Z" }] })).toBe(1996);
    expect(registeredIn({ errorCode: 404 })).toBeUndefined();
  });
  test("an email address written out without a link is found", () => {
    expect(contactsIn("<p>Write to info@oldshop.com</p>").email).toBe("info@oldshop.com");
    expect(contactsIn("<p>you@example.com</p>").email).toBeUndefined();
  });
});

describe("website check", () => {
  test("a good site has no gap", () => expect(judge(page(good), "charity", now).gap).toBe(0));
  test("problems add up and are named", () => {
    const result = judge(
      page(
        good
          .replace(/<meta name="viewport"[^>]*>/, "")
          .replace("Donate", "Shop")
          .replace("/donate", "/shop")
          .replace("2026", "2017"),
        { url: "http://example.org/" },
      ),
      "charity",
      now,
    );
    expect(result.checks.filter((c) => !c.ok).map((c) => c.key)).toEqual(["secure", "mobile", "donate", "fresh"]);
    expect(result.gap).toBe(20);
  });
  test("a dead site scores close to no site", () =>
    expect(judge(page("", { status: 0 }), "charity", now).gap).toBe(33));
  test("businesses are not asked for a donate link", () =>
    expect(judge(page(good), "business", now).checks.some((c) => c.key === "donate")).toBe(false));
  test("finds published contacts", () =>
    expect(contactsIn('<a href="mailto:Info@x.org?subject=a">a</a><a href="tel:+17075551234">b</a>')).toEqual({
      email: "info@x.org",
      phone: "17075551234",
    }));
});

const OLD = `<html><head><title>Estenson Electric</title><meta name="generator" content="Microsoft FrontPage 5.0"></head><body><center><font size="2">Serving Solano County since 1974.</font></center><a href="careers.htm">Careers</a><a href="team.htm">Our team</a> Call 707-555-1234. Copyright 2009. We wire homes, shops and factories across the county and have done so for a long time. Commercial and residential work, large and small, with a crew of licensed electricians.</body></html>`;

describe("age and size of a website", () => {
  test("an old site shows its age", () => {
    const { points, signs } = datedness(OLD, now);
    expect(points).toBe(10);
    expect(signs.join(" ")).toContain("FrontPage");
    expect(signs.join(" ")).toContain("2009");
  });
  test("a recent site does not", () => expect(datedness(good, now)).toEqual({ points: 0, signs: [] }));
  test("staff, a team and a long history mean established", () => expect(sizeOf(OLD, {}, now).is).toBe("established"));
  test("nothing to go on means tiny, and chains are large", () => {
    expect(sizeOf("<p>Cuts by Ann</p>", { solo: true }, now).is).toBe("tiny");
    expect(sizeOf('<a href="/x">Store locator</a>', {}, now).is).toBe("large");
  });
  test("a domain for sale is not a website", () => {
    const sale = judge(
      page("<body>This domain is for sale. Contact the owner to buy it today.</body>"),
      "business",
      now,
    );
    expect(sale).toMatchObject({ loads: false, parked: true });
  });
});

describe("score", () => {
  const business: Scorable = {
    kind: "business",
    category: "Home and trades",
    revenue: null,
    ntee: null,
    filedThrough: null,
    websiteStatus: "found",
    email: "a@b.com",
    phone: "707",
    contactName: "Ann",
    introducedBy: null,
    confidence: 0.95,
    audit: { ...judge(page(OLD, { url: "http://example.org/" }), "business", now) },
  };
  const charity: Scorable = { ...business, kind: "charity", category: null, ntee: "O50", filedThrough: 202512 };
  const old = (signals: object): Scorable => ({ ...business, audit: { ...business.audit!, signals } });
  test("an established business with a very old site is the best lead", () => {
    const best = assess(business, now);
    expect(best.fit).toBe("good");
    expect(best.score).toBeGreaterThan(90);
    const none = assess({ ...business, websiteStatus: "none", audit: null }, now);
    const modern = assess({ ...business, audit: judge(page(good), "business", now) }, now);
    expect(best.score).toBeGreaterThan(none.score);
    expect(modern.fit).not.toBe("good");
  });
  test("tiny, huge, parked and dead are set aside, unless someone introduced them", () => {
    const tiny = { ...business.audit!, size: { is: "tiny" as const, signs: [] } };
    expect(assess({ ...business, audit: tiny }, now).fit).toBe("small");
    expect(assess({ ...business, audit: tiny, introducedBy: "Joe" }, now).fit).toBe("good");
    expect(assess({ ...business, audit: judge(page("", { status: 0 }), "business", now) }, now).fit).toBe("gone");
    expect(assess({ ...charity, audit: null, revenue: 40_000 }, now).fit).toBe("small");
    expect(assess({ ...charity, audit: null, revenue: 400_000 }, now).fit).toBe("unsure");
    expect(assess({ ...charity, audit: null, revenue: 40_000_000 }, now).fit).toBe("large");
  });
  test("ad code and a long history add to the score, and their absence costs nothing", () => {
    const plain: Scorable = {
      ...business,
      audit: { ...business.audit!, gap: 3, dated: { points: 4, signs: [] }, size: { is: "small", signs: [] } },
    };
    const extra: Scorable = { ...plain, audit: { ...plain.audit!, signals: { spends: ["Google Ads"], since: 1999 } } };
    expect(score(extra, now).total).toBe(score(plain, now).total + 11);
    expect(score(plain, now).extras).toEqual([]);
    expect(score({ ...extra, audit: { ...business.audit!, signals: extra.audit!.signals! } }, now).total).toBeLessThan(
      101,
    );
  });
  test("an old site with nothing recent is flagged, not hidden", () => {
    expect(isQuiet(old({ lastYear: 2012 }), now)).toBe(true);
    expect(isQuiet(old({ lastYear: 2023 }), now)).toBe(false);
    expect(isQuiet(old({ life: "Mentions 2026" }), now)).toBe(false);
    expect(isQuiet(old({}), now)).toBe(false);
    expect(assess(old({ lastYear: 2012 }), now).fit).toBe("good");
  });
  test("only strong, graded leads are shown", () => {
    const listed: Scorable = { ...business, placeId: "1", ein: null };
    const ungraded: Scorable = { ...listed, audit: null };
    expect(assess(listed, now).fit).toBe("good");
    expect(assess(ungraded, now).fit).toBe("unsure");
    expect(assess({ ...ungraded, solo: true }, now).fit).toBe("small");
    expect(assess({ ...ungraded, confidence: 0.6 }, now).fit).toBe("weak");
    expect(assess({ ...ungraded, email: null, phone: null }, now).fit).toBe("weak");
    expect(assess({ ...ungraded, websiteStatus: "none" }, now).fit).toBe("none");
    const slightly = { ...business.audit!, gap: 3, dated: { points: 4, signs: [] } };
    expect(assess({ ...listed, audit: { ...slightly, size: { is: "small", signs: [] } } }, now).fit).toBe("weak");
    expect(assess({ ...listed, audit: { ...slightly, size: { is: "established", signs: [] } } }, now).fit).toBe("good");
    expect(assess({ ...ungraded, placeId: null }, now).fit).toBe("good");
  });
  test("Claude's reading wins over the simple rules", () => {
    const review = { summary: "", points: [], look: "modern" as const, size: "established" as const, sizeWhy: "" };
    expect(assess({ ...business, audit: { ...business.audit!, gap: 0, review } }, now).fit).toBe("modern");
  });
  test("never above each part's limit", () => {
    for (const category of [...Object.keys(BUSINESS), null])
      for (const revenue of [null, 1, 9e4, 3e6, 9e9]) {
        const { parts } = score({ ...business, category, revenue }, now);
        expect(parts.reduce((sum, part) => sum + part.of, 0)).toBe(100);
        for (const part of parts) expect(part.points).toBeLessThanOrEqual(part.of);
      }
  });
});

describe("IRS list", () => {
  const header = "EIN,NAME,ICO,STREET,CITY,STATE,ZIP,SUBSECTION,FOUNDATION,TAX_PERIOD,ASSET_AMT,REVENUE_AMT,NTEE_CD";
  const read = irsReader(header, new Set(["BENICIA"]));
  test("keeps public charities in the wanted cities", () => {
    expect(read("123456789,GOOD WORKS,,1 MAIN ST,BENICIA,CA,94510-1234,03,15,202506,100,250000,P20")).toEqual({
      ein: "123456789",
      name: "GOOD WORKS",
      address: "1 MAIN ST, BENICIA, CA 94510",
      city: "BENICIA",
      state: "CA",
      ntee: "P20",
      revenue: 250000,
      assets: 100,
      filedThrough: 202506,
    });
    expect(read("1,X,,A,OAKLAND,CA,94601,03,15,,,,")).toBeUndefined();
    expect(read("1,PRIVATE,,A,BENICIA,CA,94510,03,04,,,,")).toBeUndefined();
    expect(read("1,CLUB,,A,BENICIA,CA,94510,07,00,,,,")).toBeUndefined();
  });
  test("reads quoted commas", () => expect(csvLine('1,"A, ""B""",2')).toEqual(["1", 'A, "B"', "2"]));
  test("a changed file fails loudly", () => expect(() => irsReader("A,B", new Set())).toThrow("EIN"));
});

describe("outreach", () => {
  test("the next step comes from where the company's outreach stands", () => {
    const company = { outreach: "queued", touches: 0, nextTouchAt: null, email: "a@b.example", design: null };
    const at = 1_000;
    // Not being won by outreach: made by hand, an enquiry, a client.
    expect(nextStep({ ...company, outreach: null }, at)).toBeNull();
    expect(nextStep({ ...company, outreach: "replied" }, at)).toBeNull();
    expect(nextStep(company, at)).toMatchObject({ kind: "todo", label: "Send the first email, or make a design" });
    expect(nextStep({ ...company, design: 2 }, at)?.label).toBe("Send the first email");
    expect(nextStep({ ...company, design: 1 }, at)?.label).toBe("Share the design");
    expect(nextStep({ ...company, email: null }, at)?.label).toBe("Find an email, or call");
    const contacted = { ...company, outreach: "contacted", touches: 1 };
    expect(nextStep({ ...contacted, nextTouchAt: 2_000 }, at)).toMatchObject({
      kind: "waiting",
      label: "Waiting for a reply",
      at: 2_000,
    });
    expect(nextStep({ ...contacted, nextTouchAt: 500 }, at)).toMatchObject({
      kind: "todo",
      label: "Follow up",
      rank: 0,
    });
    expect(nextStep({ ...contacted, touches: 3, nextTouchAt: 500 }, at)?.kind).toBe("waiting");
    expect(nextStep({ ...company, outreach: "not_now" }, at)).toMatchObject({ kind: "aside", label: "Set aside" });
  });
  test("hears a no, but not in our own quoted text", () => {
    expect(asksToStop("No thanks, we have someone.")).toBe(true);
    expect(asksToStop("Please don’t email us again")).toBe(true);
    expect(
      asksToStop("Sounds great!\n\nOn Mon, Dec 14, 2026 Morgan wrote:\n> Reply “no thanks” and I won't write"),
    ).toBe(false);
  });
  test("signs with a phone and website only when they are set", () => {
    expect(footer("PO Box 1")).toMatch(/^\nPO Box 1\n\nNot interested/);
    expect(footer("PO Box 1", ["(707) 555-0123", " ", "x.com"])).toContain("\n(707) 555-0123\nx.com\nPO Box 1\n");
  });
  test("mentions a design only if there is one", () => {
    const d = {
      name: "X",
      contactName: null,
      introducedBy: null,
      websiteStatus: "none",
      audit: null,
      senderName: "Morgan",
      touch: 0,
    };
    const without = plainDraft({ ...d, conceptUrl: null });
    expect(without.body).not.toContain("made a preview");
    expect(without.body).toContain("There's no charge, and nothing to decide");
    expect(without.body).toContain("I would like to design a free preview of what one could look like.");
    expect(without.body).toContain("Would you like me to make one?");
    const mail = plainDraft({ ...d, conceptUrl: "https://c", about: "I live in Benicia." }).body;
    expect(mail).toContain(
      "My name is Morgan, and I build websites for local businesses and nonprofits. I live in Benicia.",
    );
    expect(mail).toContain("If you like it, reply and we can talk about making it your real site.");
    // With no website of their own there are no words or photos to have used.
    expect(mail).not.toContain("already on your site");
    const own = plainDraft({ ...d, websiteStatus: "live", conceptUrl: "https://c", about: "Websites pay for school." });
    expect(own.body).toContain("My name is Morgan. Websites pay for school.");
    expect(own.body).toContain("using the words and photos already on your site");
    expect(own.subject).toBe("A preview I made for X");
    expect(mail.startsWith("Hi,")).toBe(true);
    expect(mail).toContain("I went ahead and made a preview");
    expect(mail).toContain("only a preview, so anything in it can change");
    expect(mail).not.toMatch(/noticed|Not secure|look after/);
    expect(plainDraft({ ...d, conceptUrl: "https://c" }).body).toContain("https://c");
  });
});

describe("names and addresses", () => {
  test("title case", () => expect(titleCase("FRIENDS OF THE BENICIA PTA")).toBe("Friends of the Benicia PTA"));
  test("your own sites are reserved", () => {
    for (const name of ["studio", "ringdown", "jobs", "mail", "www"]) expect(slugProblem(name)).toContain("reserved");
    expect(slugProblem("a.b")).toBeDefined();
    expect(slugProblem(slugFrom("Joe's Plumbing, Inc."))).toBeUndefined();
  });
});

describe("design checks", () => {
  const pictures = [1, 2, 3, 4, 5].map((n) => ({ n, kind: n === 1 ? "logo" : "stock" }));
  const strong = `<style>@media (max-width:600px){}.top{background:url(image-2)}</style><body><section class="top"><h1>Stone, set by hand</h1></section><section><img src="image-3"><img src="image-4"><img src="image-5"></section></body>`;
  test("a page with photos and few words passes", () => expect(weaknesses(strong, pictures)).toEqual([]));
  test("a wall of text is sent back with what to do", () => {
    const wall = `<style></style><body><section><h1>Care</h1><p>${"word ".repeat(700)}</p></section><section><img src="image-9">🙂</section></body>`;
    const said = weaknesses(wall, pictures).join("\n");
    for (const part of ["image-9", "Only 0 photos", "Cut it to 450", "Shorten", "emoji", "phones"])
      expect(said).toContain(part);
  });
  test("a page whose first screen has no photo is sent back", () =>
    expect(weaknesses(strong.replace('class="top"', ""), pictures).join()).toContain("The opening has no photo"));
  test("a drawing that would turn black is caught", () =>
    expect(
      weaknesses(
        `${strong}<style>.line path{fill:none;stroke:red}</style><svg><use href="#a"/></svg>`,
        pictures,
      ).join(),
    ).toContain("solid black"));
  test("nobody is asked for photos that do not exist", () =>
    expect(weaknesses("<style>@media print{}</style><body><section>Hi</section></body>", [])).toEqual([]));
  test("a company's name reads cleanly in an address", () => {
    expect(slugOf("Benjamin's Boxing & Fit")).toBe("benjamins-boxing-and-fit");
    expect(slugOf("Bradford A. Heath D.D.S.")).toBe("bradford-a-heath-dds");
    expect(slugOf("  Café Olé!  ")).toBe("cafe-ole");
    expect(slugOf("???")).toBe("company");
  });
  test("a template is only offered when it has something to link to", () => {
    const d = { company: "X", senderName: "Morgan Stovold", contactName: "Myk Lee" };
    expect(mailTemplates({ ...d, portalUrl: null, previewUrl: null, agreementWaiting: true })).toEqual([]);
    const all = mailTemplates({
      ...d,
      portalUrl: "https://s/p/t",
      previewUrl: "https://s/c/t",
      agreementWaiting: true,
    });
    expect(all.map((one) => one.key)).toEqual(["preview", "portal", "agreement"]);
    expect(all[2]!.body).toBe(
      "Hi Myk,\n\nThe agreement for X is ready on your page:\n\nhttps://s/p/t\n\nYou can read it there and download a copy, so take your time and go over it with anyone you like. When you are ready, you sign by typing your name on the page. If you would rather sign on paper, send me the signed copy and I will record it.\n\nNothing is owed until it is signed.\n\nMorgan",
    );
  });
  test("sample photos in use are credited by name", () => {
    const one = { type: "image/jpeg", alt: "", width: 1, height: 1, from: "" };
    const all: PictureInfo[] = [
      { ...one, n: 1, kind: "photo" },
      { ...one, n: 2, kind: "stock", by: "<Ann>", source: "Pexels" },
      { ...one, n: 3, kind: "stock", by: "Bo", source: "Pexels" },
    ];
    expect(photoCredit(all[1]!)).toBe("Sample photo by <Ann> on Pexels");
    expect(photoCredit(all[0]!)).toBe("");
    const shown = renderPrototype('<body><img src="image-1"><img class="a" src="image-2"></body>', {
      by: "M",
      name: "J",
      base: "/c/t",
      pictures: all,
    });
    expect(shown).toContain('<img title="Sample photo by &lt;Ann&gt; on Pexels" class="a" src="/c/t/i/2">');
    expect(shown).toContain('<img src="/c/t/i/1">');
    expect(shown).not.toMatch(/Bo|may not be copied/);
  });
});

describe("prototypes", () => {
  test("nothing that runs or loads from elsewhere survives", () => {
    const dirty = `<!doctype html><html><head><base href="//x"><meta http-equiv="refresh" content="0"><link rel="stylesheet" href="https://evil.example/a.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><style>a > b{color:red}</style></head><body onload="x()"><script>alert(1)</script><iframe src="//x"></iframe><a href="javascript:alert(1)">a</a><img src="https://evil.example/p.gif"><img src="image-2" onerror=x()><p>only = fine</p></body></html>`;
    const clean = tidy(dirty);
    for (const bad of ["<script", "onload", "onerror", "javascript:", "evil.example", "iframe", "<base", "http-equiv"])
      expect(clean).not.toContain(bad);
    for (const kept of ["fonts.googleapis.com", "a > b{color:red}", 'src="image-2"', "only = fine"])
      expect(clean).toContain(kept);
  });
  test("what is measured on the drawn page becomes instructions", () => {
    const fine = {
      height: 4000,
      sideways: 0,
      missing: [],
      edge: [],
      tall: [],
      opening: 0.9,
      headline: true,
      overlaps: [],
      cut: [],
      faint: [],
      blown: [],
      sliced: [],
      empty: [],
    };
    expect(faultsIn(fine, "On a tablet", false)).toEqual([]);
    expect(faultsIn({ ...fine, opening: 0.2, empty: ["a"] }, "On a phone", true)).toEqual([]);
    expect(faultsIn({ ...fine, lopsided: ["Call us"] }, "On a phone", true)[0]).toContain("off-center");
    expect(faultsIn({ ...fine, opening: 0.2, sideways: 40, edge: ["43"] }, "On a tablet", false).join(" ")).toMatch(
      /40 pixels sideways.*"43".*20% of the opening/,
    );
  });
  test("a page that opens inside its header still counts as having a photo there", () => {
    const pictures = [1, 2].map((n) => ({ n, kind: "photo" }));
    const markup = `<style>@media print{}</style><body><header><h1>Hi</h1><img src="image-1"></header><section><img src="image-2"></section></body>`;
    expect(weaknesses(markup, pictures)).toEqual([]);
    expect(weaknesses(markup.replace('<img src="image-1">', ""), pictures).join()).toContain(
      "The opening has no photo",
    );
  });
  test("a size written on a picture cannot undo its crop", () => {
    const markup = '<img src="image-1" alt="width = fun" width="960" height=1440 class="a"><svg width="20"></svg>';
    expect(tidy(markup)).toBe('<img src="image-1" alt="width = fun" class="a"><svg width="20"></svg>');
  });
  test("every page says it is a concept, with the name made safe", () => {
    const html = renderPrototype(
      '<!doctype html><html><head></head><body class="a"><img src="image-1"><i style="background:url(image-3)"></i></body></html>',
      {
        by: "S",
        name: "<b>Joe</b>",
        base: "/c/t",
      },
    );
    expect(html).toContain("not the official website of &lt;b&gt;Joe");
    expect(html).toContain("noindex");
    expect(html).toContain('src="/c/t/i/1"');
    expect(html).toContain('url("/c/t/i/3")');
  });
  test("reads the page and the notes, and refuses half a page", () => {
    const markup = "<!doctype html><html><body>Hi</body></html>";
    expect(readAnswer(`Here:\n${markup}\n<notes>{"summary":"Bold","missing":["Hours"]}</notes>`)).toEqual({
      html: markup,
      summary: "Bold",
      missing: ["Hours"],
    });
    expect(readAnswer(`${markup}<notes>{oops</notes>`)?.html).toBe(markup);
    expect(readAnswer("<!doctype html><html><body>Hi")).toBeUndefined();
  });
  test("a change applies fully or not at all", () => {
    const html = "<html><body><p>one</p><p>two</p></body></html>";
    expect(applyEdits(html, [{ find: "one", replace: "$& 1" }])).toEqual({ html: html.replace("one", "$$& 1") });
    expect(applyEdits(html, [{ find: "<p>", replace: "" }])).toHaveProperty("problem");
    expect(applyEdits(html, [{ find: "three", replace: "" }])).toHaveProperty("problem");
  });
  test("picks the pages, pictures and colors worth using", () => {
    const html = `<a href="/about">About</a><a href="/services/a">A</a><a href="/services/b">B</a><a href="/contact#x">Contact</a><a href="https://other.com/about">x</a><a href="/menu.pdf">m</a><img src="/spacer.gif"><img src="photo.jpg" alt="Shop"><img class="logo" src="/l.png"><img src="data:," srcset="/s.jpg 400w, /b.jpg 1600w, /h.jpg 4000w">`;
    expect(pagesWorthReading(html, "https://www.a.com/", 4).map((u) => new URL(u).pathname)).toEqual([
      "/about",
      "/services/a",
      "/contact",
      "/services/b",
    ]);
    expect(picturesIn(html, "https://a.com/x/").map((p) => p.url)).toEqual([
      "https://a.com/l.png",
      "https://a.com/x/photo.jpg",
      "https://a.com/b.jpg",
    ]);
    expect(colorsIn("a{color:#fff;background:#C00}b{color:rgb(204, 0, 0)}i{color:#123456}")).toEqual([
      "#cc0000",
      "#123456",
    ]);
  });
  test("knows a picture by its bytes", () => {
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
    png.set([0, 0, 2, 0, 0, 0, 1, 0], 16);
    expect(pictureSize(png)).toEqual({ type: "image/png", width: 512, height: 256 });
    expect(pictureSize(new TextEncoder().encode("<html>not a picture at all</html>"))).toBeUndefined();
  });
});

const PARTY = {
  studio: "S",
  studioAddress: "A",
  studioEmail: "e@x",
  client: "Good Works",
  clientAddress: "",
  clientContact: "",
  version: "v1",
};

test("the agreement fills in both sides and the price", () => {
  const { text, missing, unknown } = fillAgreement(STARTER.body, valuesFor(PARTY, "managed"));
  for (const part of ["Good Works", "$149 a month", "$250", "12 pages"]) expect(text).toContain(part);
  expect([missing, unknown]).toEqual([[], []]);
  expect(text).not.toContain("{{");
  expect(pricesTyped(STARTER.body)).toBe(false);
});

test("the sections on guarantees and liability stand out, and nothing else does", () => {
  const strong = agreementLines(STARTER.body).filter((l) => l.strong && l.text);
  expect(strong.map((l) => l.text.slice(0, 16))).toEqual([
    "12. No guarantee",
    "The website and ",
    "13. Limits on li",
    "Neither side is ",
  ]);
});

test("a price agreed with one client fills the agreement and adds up", () => {
  const terms = { ...standard("starter"), price: 2500, setup: 0, freeMonths: 2 };
  expect(termsOf(terms)).toBe("Starter, $25 a month, with the first 2 months free, no setup fee");
  expect([dueToday(terms), eachMonth(terms), savedEachMonth(terms)]).toEqual([0, 2500, 1400]);
  const { text } = fillAgreement(STARTER.body, valuesFor(PARTY, terms));
  expect(text).toContain("Setup is $0, paid once.");
  expect(text).toContain("The plan is $25 a month, with the first 2 months free,");
  expect(text).toContain("it is not refunded once that work has begun");
  expect(text).toContain("The first term is three months. After that the agreement continues month to month.");
});

test("a year paid at once costs ten months", () => {
  const year = standard("essential", true);
  expect(termsOf(year)).toBe("Essential, $790 a year, $250 setup");
  expect([dueToday(year), eachMonth(year), savedEachMonth(year)]).toEqual([104000, 6583, 1317]);
  const { text } = fillAgreement(STARTER.body, valuesFor(PARTY, year));
  expect(text).toContain("The first term is one year. After that the agreement continues year to year.");
});

test("fields with no value or an unknown name are reported, and values are never read as fields", () => {
  const values = valuesFor({ ...PARTY, client: "{{studio}}" }, "managed");
  const { text, missing, unknown } = fillAgreement("{{ Client }} at {{client_address}} {{nonsense}}", values);
  expect(text).toBe("{{studio}} at [Client address] {{nonsense}}");
  expect(missing).toEqual(["client address"]);
  expect(unknown).toEqual(["nonsense"]);
  expect(pricesTyped("We charge $5")).toBe(true);
});

const place = (over: Partial<Place>): Place => ({
  id: "1",
  names: { primary: "Joe's Plumbing" },
  taxonomy: { hierarchy: ["services_and_business", "home_service", "plumbing"] },
  confidence: 0.9,
  operating_status: "open",
  websites: ["http://www.joes.com/contact?x=1"],
  phones: ["+17075551234"],
  addresses: [{ freeform: "1 Main St", locality: "Benicia", postcode: "94510-1", region: "US-CA" }],
  ...over,
});
const sifted = (over: Partial<Place>) => sift([place(over)], "benicia", "ca", false);
const placeAt = (n: number) => place({ id: `${n}`, addresses: [{ freeform: `${n} Main St`, locality: "Benicia" }] });

describe("businesses", () => {
  test("an independent business becomes a lead", () =>
    expect(sifted({}).keep[0]).toMatchObject({
      name: "Joe's Plumbing",
      category: "Home and trades",
      host: "joes.com",
      website: "http://www.joes.com",
      phone: "(707) 555-1234",
      address: "1 Main St, benicia, CA 94510",
    }));
  test("chains, public places, closed ones and other towns stay out", () => {
    expect(sifted({ brand: { names: { primary: "Roto" } } }).skipped.chains).toBe(1);
    expect(sifted({ names: { primary: "State Farm: Ann" } }).skipped.chains).toBe(1);
    expect(sifted({ operating_status: "permanently_closed" }).keep).toEqual([]);
    expect(sifted({ websites: ["https://benicia.ca.us"] }).skipped.notClients).toBe(1);
    expect(sifted({ addresses: [{ locality: "Napa" }] }).keep).toEqual([]);
    expect(categoryFor(["services_and_business", "financial_service", "atm"])).toBeUndefined();
  });
  test("a page on Facebook is not a website of their own", () => {
    const facebook = place({ websites: ["https://facebook.com/joes"] });
    expect(sift([facebook], "Benicia", "CA", false).skipped.noWebsite).toBe(1);
    expect(sifted({ websites: ["https://tinyurl.com/joes"] }).skipped.noWebsite).toBe(1);
    expect(sift([facebook], "Benicia", "CA", true).keep[0]).toMatchObject({ website: null, host: null });
  });
  test("one website is one lead, and many addresses on it is a chain", () => {
    expect(sift([placeAt(1), placeAt(2)], "Benicia", "CA", false).keep).toMatchObject([{ places: 2 }]);
    expect(sift([1, 2, 3, 4].map(placeAt), "Benicia", "CA", false).keep).toEqual([]);
  });
  test("the same name matches across lists", () =>
    expect(plainName("The Benicia Ballet, Inc.")).toBe(plainName("BENICIA BALLET")));
});

const following = (...said: Progress[]) =>
  said.reduce<Activity>((state, one, i) => follow(state, one, i * 1000), nothing(0));

describe("following a design as it is made", () => {
  test("each step closes the one before and keeps its notes", () => {
    const after = following(
      { step: "Planning" },
      { thought: "Hm" },
      { note: { text: "An idea" } },
      { step: "Finding photos" },
    );
    expect(after.thought).toBe("");
    expect(after.stages).toEqual([
      { title: "Planning", since: 0, until: 3000, notes: [{ text: "An idea" }] },
      { title: "Finding photos", since: 3000, notes: [] },
    ]);
  });
  test("progress only grows, and never claims to be done", () => {
    const start = following({ plan: [STEPS.plan, STEPS.build, STEPS.check] }, { step: STEPS.plan });
    const later = [1, 60, 3600].map((s) => percent(start, s * 1000));
    expect(later).toEqual(later.toSorted((a, b) => a - b));
    const built = follow(follow(start, { parts: ["opening", "close"] }, 0), { step: STEPS.build }, 60_000);
    expect(percent(built, 60_000)).toBeGreaterThanOrEqual(later[2]! - 5);
    const drawn = follow(built, { html: '<section data-section="a"></section><footer data-section="f">' }, 61_000);
    expect(partsDone(drawn.html)).toBe(1);
    expect(percent(drawn, 61_000)).toBeGreaterThan(percent(built, 61_000));
    expect(percent(follow(drawn, { step: STEPS.check }, 62_000), 1e9)).toBeLessThan(100);
  });
  test("notes after the page are not part of it", () =>
    expect(following({ html: "<p>a</p></ht" }, { html: "ml><notes>" }, { html: "more" }).html).toBe("<p>a</p></html>"));
  test("shows the newest thought without its markings", () => {
    expect(newest("First.\n\n**Choosing the opening**\n\n")).toBe("First.\nChoosing the opening");
    expect(newest("")).toBe("");
  });
});

describe("the shared layouts", () => {
  const markup = "<!doctype html><html><head><style>:root{--a:1}</style></head><body><p>one</p></body></html>";
  test("are added once, and a change never touches them", () => {
    const made = withKit(markup);
    expect(withKit(made)).toBe(made);
    expect(withoutKit(made)).toBe(markup);
    expect(applyEdits(made, [{ find: "<p>one", replace: "<p>two" }])).toEqual({
      html: made.replace("<p>one", "<p>two"),
    });
    expect(applyEdits(made, [{ find: ".wrap{", replace: "" }])).toHaveProperty("problem");
  });
  test("a section outside the layouts is named", () => {
    const loose = markup.replace(
      "<p>one</p>",
      '<section class="part"></section><section class="x" data-section="story">',
    );
    expect(weaknesses(withKit(loose), []).join()).toContain("not built from a layout: story.");
  });
  test("styles that pull a layout apart are sent back", () => {
    const bad = withKit(markup.replace("--a:1}", "--a:1}.x{margin-top:-4rem}.y{position:absolute}"));
    expect(weaknesses(bad, []).join()).toMatch(/margin-top:-4rem; position:absolute/);
    expect(weaknesses(withKit(markup), []).join()).not.toContain("tested layouts");
  });
});

describe("directions", () => {
  const care = "Home care senior Bay Area Home Companions";
  test("the same site and attempt is dealt the same three", () => {
    expect(deal("a 0", "roofing", []).map((d) => d.key)).toEqual(deal("a 0", "roofing", []).map((d) => d.key));
    expect(new Set(deal("a 0", "roofing", []).map((d) => d.key)).size).toBe(3);
  });
  test("starting over deals again", () => {
    const hands = new Set(
      Array.from({ length: 12 }, (_, i) =>
        deal(`a ${i}`, "roofing", [])
          .map((d) => d.key)
          .join(),
      ),
    );
    expect(hands.size).toBeGreaterThan(6);
  });
  test("a loud direction is never dealt to a business that needs calm", () => {
    for (let i = 0; i < 60; i++)
      for (const d of deal(`s ${i}`, care, [])) expect(["poster", "night", "workshop", "block"]).not.toContain(d.key);
  });
  test("directions of the sites made last are left out", () => {
    const recent: Made[] = ["magazine", "grid", "heritage"].map((direction) => ({
      direction,
      display: "Fraunces",
      text: "Karla",
      brand: "#123456",
    }));
    for (let i = 0; i < 60; i++)
      for (const d of deal(`s ${i}`, "roofing", recent)) expect(["magazine", "grid", "heritage"]).not.toContain(d.key);
    const text = dealt("s 1", "roofing", recent);
    expect(text).toContain("SITES THE STUDIO MADE RECENTLY");
    // Type the last sites used is not offered again.
    expect(text.split("SITES THE STUDIO")[0]).not.toContain("Fraunces");
  });
  test("every direction names settings the layouts know", () => {
    expect(new Set(DIRECTIONS.map((d) => d.key)).size).toBe(DIRECTIONS.length);
    for (const d of DIRECTIONS) expect(d.display.length).toBeGreaterThanOrEqual(6);
  });
});

describe("the real build", () => {
  const look = {
    header: "center",
    top: "dark",
    heads: "aside",
    rhythm: "tight",
    lines: "bars",
    photos: "mono",
    buttons: "caps",
    motion: "none",
  } as const;
  const markup = withKit(
    `<!doctype html><html lang="en"><head><title>A</title><link href="https://fonts.googleapis.com/css2?family=Bitter&amp;display=swap" rel="stylesheet"><style>:root{--brand:#123;--display:"Bitter",serif}.x{color:red}</style></head><body class="old"><div class="strip"><div class="wrap"><span>Since 1980</span></div></div><header class="top"><div class="wrap"><a class="name" href="#top"><img src="image-1" alt="A"></a></div></header><main id="top"><section class="split open" data-section="opening" data-pattern="split"><div class="words"><h1>Stone</h1></div><img src="image-2" alt=""></section><section class="part" id="work" data-section="work" data-pattern="list"><div class="wrap"><h2>Work</h2></div></section></main><footer class="foot on-dark" data-section="footer"><div class="wrap">x</div></footer><div class="callbar"><a class="button" href="tel:1">Call</a></div></body></html>`,
  );
  test("a page carries the look its brief chose", () => {
    const html = dressed(markup, look);
    expect(html).toContain('<body data-header="center" data-top="dark" data-heads="aside"');
    expect(html).not.toContain('class="old"');
    expect(dressed(markup, undefined)).toBe(markup);
    // A small change keeps it.
    const changed = applyEdits(html, [{ find: "<h1>Stone</h1>", replace: "<h1>Brick</h1>" }]);
    expect("html" in changed && changed.html).toContain('data-lines="bars"');
  });
  test("a prototype comes apart into theme, frame, sections and pictures", () => {
    const one = { type: "image/jpeg", alt: "", width: 800, height: 600, from: "https://a.example/1.jpg" };
    const pack = packOf({
      html: dressed(markup, look),
      name: "A",
      version: 2,
      pictures: [
        { ...one, n: 1, kind: "logo" },
        { ...one, n: 2, kind: "stock", by: "Ann", source: "Pixabay" },
        { ...one, n: 3, kind: "photo" },
      ],
      missing: ["License number"],
    });
    expect(pack.theme.variables).toEqual({ "--brand": "#123", "--display": '"Bitter",serif' });
    expect(pack.theme.css).toBe(".x{color:red}");
    expect(pack.theme.fonts).toBe("https://fonts.googleapis.com/css2?family=Bitter&display=swap");
    expect(pack.theme.look).toMatchObject({ header: "center", photos: "mono" });
    expect(pack.sections.map((s) => `${s.name}:${s.pattern}`)).toEqual(["opening:split", "work:list"]);
    expect(pack.frame.header).toContain("image-1");
    expect(pack.frame.strip).toContain("Since 1980");
    expect(pack.frame.footer).toContain("foot");
    expect(pack.frame.callbar).toContain("Call");
    expect(pack.pictures.map((p) => [p.n, p.usedIn.join(), p.replace])).toEqual([
      [1, "header", false],
      [2, "opening", true],
    ]);
    expect(pack.layouts).toContain("@layer kit");
    expect(pack.layouts).toContain("data-heads=aside");
  });
});

describe("an unfinished build", () => {
  const study = {
    at: 1,
    url: null,
    pages: [],
    colors: [],
    spent: [{ step: "a", model: "Opus", cents: 1, read: 1, written: 1 }],
  };
  const step = { step: "b", model: "Opus", cents: 2, read: 1, written: 1 };
  test("is recorded with the reason, and cleared once it is finished", async () => {
    const { studyAfter, whyStopped } = await import("../server/prototypes.server.ts");
    const why = whyStopped(new Error("400 You have reached your specified API usage limits."));
    expect(why).toContain("spending limit");
    const left = studyAfter(study, [step], false, { version: 2, why });
    expect(left.unfinished).toEqual({ version: 2, why });
    expect(left.spent).toEqual([step]);
    const done = studyAfter(left, [step], true, undefined);
    expect(done.unfinished).toBeUndefined();
    expect(done.spent).toHaveLength(2);
  });
});

describe("a contact form", () => {
  test("is a layout the designer can use, and the build pack says where it posts", () => {
    expect(KIT_GUIDE).toContain("- contact:");
    const markup = `<html><head><style>.x{}</style></head><body><section class="part" data-section="contact" data-pattern="contact"><div class="wrap contact"><form class="form"></form></div></section></body></html>`;
    const pack = packOf({ html: markup, name: "A", version: 1, brief: undefined, pictures: [], missing: [] });
    expect(pack.form?.action).toBe("/api/submissions/SITE_KEY");
    expect(
      packOf({
        html: markup.replace(/<form[\s\S]*<\/form>/, ""),
        name: "A",
        version: 1,
        brief: undefined,
        pictures: [],
        missing: [],
      }).form,
    ).toBeUndefined();
  });
});

describe("pictures behind thumbnails", () => {
  test("the big picture is taken and its thumbnail left out", () => {
    const html = `<a href="big_one.JPG"><img src="thumb_one.jpg" alt="Stone fireplace"></a><img src="other.jpg">`;
    expect(picturesIn(html, "https://a.com/")).toEqual([
      { url: "https://a.com/big_one.JPG", alt: "Stone fireplace", logo: false },
      { url: "https://a.com/other.jpg", alt: "", logo: false },
    ]);
  });
  test("index.html is not read as a second front page", () => {
    const html = `<a href="/index.html">Home</a><a href="/about.html">About</a>`;
    expect(pagesWorthReading(html, "https://a.com/")).toEqual(["https://a.com/about.html"]);
  });
});

const runsOn = (html: string) => signalsOf({ url: "https://a.com/", status: 200, ms: 1, html }).platform;

describe("what a website runs on", () => {
  test("the service is read from the code", () => {
    expect(runsOn(`<img src="https://static.wixstatic.com/media/a.jpg">`)).toBe("Wix");
    expect(runsOn(`<link href="/wp-content/themes/x/style.css">`)).toBe("WordPress");
    expect(runsOn(`<img src="/~media/elements/shared/javascript_disabled.gif">`)).toBe("Homestead");
    expect(runsOn(`<p>Hand written</p>`)).toBeUndefined();
  });
  test("the price is only given where one is known", () => {
    expect(hostingNow("Wix")).toBe("Wix, from about $17 a month ($204 a year)");
    expect(hostingNow("WordPress")).toBe("WordPress. What they pay depends on who hosts it.");
    expect(hostingNow(undefined)).toBeUndefined();
  });
});

test("a table is read a row to a line, with empty cells kept in place", () => {
  const html = `<p>Schedule</p><table><tr><td><table>
    <tr><th>Class</th><th>Mon</th><th>Tue</th><th>Wed</th></tr>
    <tr><td>Youth</td><td>4:00 PM</td><td>&#8203;</td><td>4:00&nbsp;PM</td></tr>
    <tr><td>Fitness</td><td></td><td><b>6:00 PM</b></td><td></td></tr>
  </table></td></tr></table><p>Call us</p>`;
  expect(readingText(html)).toBe(
    "Schedule\nClass | Mon | Tue | Wed\nYouth | 4:00 PM | - | 4:00 PM\nFitness | - | 6:00 PM | -\nCall us",
  );
  expect(readingText("<p>No table <b>here</b></p>")).toBe("No table here");
});

const section = (name: string, html: string, after?: string) => ({ name, html, after });

test("a whole section can be replaced, moved, added and taken out", () => {
  const markup = `<!doctype html><html><head></head><body><main id="top"><section data-section="a" data-pattern="list"><div><section>inner</section></div></section><section data-section="b" data-pattern="quote">B</section></main></body></html>`;
  const moved = applyChange(
    markup,
    [section("b", `<section data-section="b" data-pattern="quote">B2</section>`, "top")],
    [],
  );
  expect("html" in moved && moved.html).toContain(
    `<main id="top">\n<section data-section="b" data-pattern="quote">B2</section><section data-section="a"`,
  );
  const out = applyChange(markup, [section("a", "")], []);
  expect("html" in out && out.html).not.toContain("inner");
  expect("html" in out && out.html).toContain(">B</section>");
  const added = applyChange(
    markup,
    [section("c", `<section data-section="c" data-pattern="list">C</section>`, "a")],
    [{ find: ">B<", replace: ">B3<" }],
  );
  expect("html" in added && added.html).toContain(
    `inner</section></div></section>\n<section data-section="c" data-pattern="list">C</section><section data-section="b" data-pattern="quote">B3<`,
  );
  expect(applyChange(markup, [section("c", `<section data-section="c">C</section>`)], [])).toHaveProperty("problem");
  expect(applyChange(markup, [section("a", `<section>no name</section>`)], [])).toHaveProperty("problem");
});

describe("the judges' score", () => {
  test("it is worked out from what they found", async () => {
    const { scoreOf } = await import("./prototype.ts");
    expect(scoreOf([])).toBe(10);
    expect(scoreOf([{ weight: "taste" }, { weight: "taste" }])).toBe(9);
    expect(scoreOf([{ weight: "weakness" }, { weight: "taste" }])).toBe(8);
    expect(scoreOf([{ weight: "fault" }, { weight: "weakness" }])).toBe(5);
    expect(scoreOf(Array.from({ length: 6 }, () => ({ weight: "fault" as const })))).toBe(1);
  });
});

describe("the client's page", () => {
  const none = { prototype: false, approved: false, sent: false, signed: false, paying: false, sites: [] };
  test("follows a client from a first design to a live site", () => {
    expect(stageOf(none)).toBe("waiting");
    expect(stageOf({ ...none, prototype: true })).toBe("design");
    expect(stageOf({ ...none, prototype: true, approved: true })).toBe("price");
    expect(stageOf({ ...none, prototype: true, approved: true, sent: true })).toBe("agreement");
    expect(stageOf({ ...none, prototype: true, sent: true })).toBe("agreement");
    expect(stageOf({ ...none, prototype: true, signed: true })).toBe("payment");
    expect(stageOf({ ...none, signed: true, paying: true })).toBe("building");
    expect(stageOf({ ...none, signed: true, paying: true, sites: [{ status: "building" }] })).toBe("building");
    expect(stageOf({ ...none, signed: true, paying: true, sites: [{ status: "live" }] })).toBe("live");
  });
  test("a paying client stays a client when a new agreement is sent", () => {
    expect(stageOf({ ...none, sent: true, signed: true, paying: true })).toBe("building");
  });
  test("a preview put up before they say yes leaves them looking at the design, not being built for", () => {
    expect(stageOf({ ...none, prototype: true, sites: [{ status: "review" }] })).toBe("design");
    expect(stageOf({ ...none, prototype: true, approved: true, sites: [{ status: "review" }] })).toBe("price");
    expect(stageOf({ ...none, sites: [{ status: "planning" }] })).toBe("waiting");
  });
  test("a no closes the page until it is reopened, but never after signing", () => {
    expect(stageOf({ ...none, prototype: true, approved: true, declined: true })).toBe("declined");
    expect(stageOf({ ...none, prototype: true, signed: true, declined: true })).toBe("payment");
    expect(stageOf({ ...none, signed: true, paying: true, declined: true })).toBe("building");
    expect([canDecline("design"), canDecline("agreement"), canDecline("payment"), canDecline("live")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(stepsDone("declined")).toBe(0);
  });
  test("counts the steps behind them", () => {
    expect(stepsDone("waiting")).toBe(0);
    expect(stepsDone("design")).toBe(0);
    expect(stepsDone("price")).toBe(1);
    expect(stepsDone("payment")).toBe(3);
    expect(stepsDone("live")).toBe(ROAD.length);
  });
});

describe("the enquiry form", () => {
  const typed: Record<string, string> = {
    business: "  Harbor Street Bakery ",
    contact: "Ana",
    email: "Ana@Example.com",
    website: "harborstreetbakery.com/",
    wants: "Show the menu.",
  };
  const read = (over: Record<string, unknown> = {}) => readIntake((name) => ({ ...typed, ...over })[name]);

  test("a filled form is tidied and accepted", () => {
    const result = read();
    if (!("intake" in result)) throw new Error("refused");
    expect(result.intake).toMatchObject({
      business: "Harbor Street Bakery",
      kind: "business",
      email: "ana@example.com",
      website: "https://harborstreetbakery.com",
    });
    expect(intakeNote(result.intake, 2)).toContain("They sent 2 photos.");
    expect(intakeNote(result.intake, 0)).not.toContain("photo");
  });

  test("each missing or wrong part is named", () => {
    expect(read({ business: " " })).toEqual({ problem: "Tell us the name of your business." });
    expect(read({ email: "ana at example" })).toEqual({ problem: "That email address does not look right." });
    expect(read({ website: "javascript:alert(1)" })).toEqual({ problem: "That website address does not look right." });
    expect(read({ wants: "" })).toEqual({ problem: "Tell us a little about the site you want." });
    // A file where words belong counts as empty.
    expect(read({ contact: new Blob(["x"]) })).toEqual({ problem: "Tell us your name." });
  });

  test("no website is fine, and only web addresses pass", () => {
    expect("intake" in read({ website: "" })).toBe(true);
    expect(webAddress("http://example.org/shop")).toBe("http://example.org/shop");
    expect(webAddress("ftp://example.org")).toBe("");
    expect(webAddress("localhost")).toBe("");
  });

  test("a picture is known by its bytes, not its name", () => {
    expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(pictureType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(pictureType(new TextEncoder().encode("RIFFxxxxWEBPVP8 "))).toBe("image/webp");
    expect(pictureType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(pictureType(new Uint8Array())).toBeNull();
  });
});

describe("one app on two addresses", () => {
  test("each address is told apart, and anything else serves both", () => {
    expect(siteOf("studio.morgannstovold.com", "morgannstovold.com")).toBe("studio");
    expect(siteOf("studio.localhost:1440", "site.localhost:1440")).toBe("studio");
    expect(siteOf("morgannstovold.com", "morgannstovold.com")).toBe("public");
    expect(siteOf("WWW.morgannstovold.com", "morgannstovold.com")).toBe("public");
    expect(siteOf("localhost:1440", "site.localhost:1440")).toBe("both");
    expect(siteOf("ringdown.morgannstovold.com", "morgannstovold.com")).toBe("both");
  });

  test("the studio address shows the dashboard without /app, and client pages stay where they are", () => {
    for (const [shown, known] of [
      ["/", "/app"],
      ["/companies", "/app/companies"],
      ["/companies/abc", "/app/companies/abc"],
      ["/prototypes", "/app/prototypes"],
      ["/people", "/app/people"],
    ] as const) {
      expect(inward(shown)).toBe(known);
      expect(outward(known)).toBe(shown);
    }
    for (const kept of [
      "/portal/token",
      "/preview/name",
      "/c/token",
      "/api/intake",
      "/_serverFn/x",
      "/assets/a.js",
      "/favicon.svg",
    ]) {
      expect(inward(kept)).toBe(kept);
      expect(outward(kept)).toBe(kept);
    }
    // An address that already has /app is not given a second one.
    expect(inward("/app/companies")).toBe("/app/companies");
    expect(outward("/application")).toBe("/application");
  });

  test("links in emails match the address they will open on", () => {
    expect(dashUrl("https://studio.morgannstovold.com", "/intake")).toBe("https://studio.morgannstovold.com/intake");
    expect(dashUrl("http://localhost:1440/", "/intake")).toBe("http://localhost:1440/app/intake");
  });

  test("an enquiry for something other than a website says so first", () => {
    const base = { business: "B", contact: "C", email: "c@example.com", wants: "A booking tool." };
    const read = (need: string) => readIntake((name) => ({ ...base, need })[name as keyof typeof base | "need"]);
    const app = read("An app or tool");
    const web = read("A website");
    if (!("intake" in app) || !("intake" in web)) throw new Error("refused");
    expect(app.intake.wants).toBe("Looking for: An app or tool\n\nA booking tool.");
    expect(web.intake.wants).toBe("A booking tool.");
  });
});
